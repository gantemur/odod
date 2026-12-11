import { alignmentFor, cameraFromPose, devicePose, PoseFilter, readScreenAngle } from './geometry/orientation.js';

export const SOURCE_CHOICE_MS = 300;
export const FIRST_SAMPLE_MS = 2800;
export const STALE_MS = 2500;
export const PERMISSION_TIMEOUT_MS = 15000;
const rank = { relative: 1, flagged: 2, absolute: 3 };

function sampleFrom(event, received, origin) {
  const pose = devicePose(event.alpha, event.beta, event.gamma);
  if (!pose || (event.type === 'deviceorientationabsolute' && event.absolute !== true)) return null;
  const source = event.type === 'deviceorientationabsolute' ? 'absolute'
    : event.absolute === true ? 'flagged' : 'relative';
  let time = Number.isFinite(event.timeStamp) && event.timeStamp > 0 ? event.timeStamp : received;
  if (time >= 1e12) time -= origin;
  if (!Number.isFinite(time) || time < 0 || received - time > STALE_MS || time - received > 50) return null;
  return { pose, time, received, source };
}

function compassFrom(event) {
  const heading = event.webkitCompassHeading;
  const accuracy = event.webkitCompassAccuracy;
  if (!Number.isFinite(heading) || heading < 0 || heading > 360 ||
      (Number.isFinite(accuracy) && accuracy < 0)) return null;
  return {
    heading: Math.round(heading) % 360,
    accuracy: Number.isFinite(accuracy) && accuracy <= 180 ? Math.round(accuracy) : null,
  };
}

export class PhonePointing {
  constructor(environment, onChange) {
    this.environment = environment;
    this.onChange = onChange;
    this.filter = new PoseFilter();
    this.enabled = false;
    this.phase = 'idle';
    this.generation = 0;
    this.cleanups = [];
    this.onOrientation = event => this.receive(event);
    this.onScreen = () => this.updateScreen();
    this.onHide = () => this.disable('hidden');
    this.onVisibility = () => {
      if (environment.document.hidden) this.onHide();
    };
  }

  get holdsZoomCentre() {
    return this.enabled && !this.aligning;
  }

  get fresh() {
    return this.phase === 'live' && this.environment.performance.now() - this.filter.received < STALE_MS;
  }

  async enable() {
    if (this.enabled) return;
    const env = this.environment;
    if (!env.isSecureContext || typeof env.DeviceOrientationEvent !== 'function' || this.denied ||
        env.document.hidden || this.permissionPending) {
      this.phase = !env.isSecureContext ? 'insecure' : this.denied ? 'denied'
        : env.document.hidden ? 'hidden' : this.permissionPending ? 'permissionPending' : 'unavailable';
      this.onChange();
      return;
    }
    this.enabled = true;
    const generation = ++this.generation;
    this.listen(env.document, 'visibilitychange', this.onVisibility);
    this.listen(env, 'pagehide', this.onHide);

    if (typeof env.DeviceOrientationEvent.requestPermission === 'function' && !this.permissionGranted) {
      this.phase = 'permission';
      this.permissionPending = true;
      try {
        // Call directly from the enabling click. Legacy methods can ignore the optional argument.
        const pending = env.DeviceOrientationEvent.requestPermission(true);
        this.permissionTimer = env.setTimeout(() => this.disable('permissionPending'), PERMISSION_TIMEOUT_MS);
        this.onChange();
        const result = await pending;
        this.denied = result === 'denied';
        this.permissionGranted = result === 'granted';
      } catch (error) {
        this.denied = error?.name === 'NotAllowedError';
      } finally {
        this.permissionPending = false;
      }
      if (generation !== this.generation) {
        if (!this.enabled && this.phase === 'permissionPending') {
          this.phase = this.denied ? 'denied' : 'manual';
          this.onChange();
        }
        return;
      }
      env.clearTimeout(this.permissionTimer);
      if (!this.permissionGranted) {
        this.disable(this.denied ? 'denied' : 'unavailable');
        return;
      }
    }
    this.subscribe();
  }

  listen(target, event, handler) {
    if (!target?.addEventListener) return;
    target.addEventListener(event, handler);
    this.cleanups.push(() => target.removeEventListener(event, handler));
  }

  subscribe() {
    const env = this.environment;
    this.phase = 'waiting';
    this.candidates = new Map();
    this.awaitingPreferred = true;
    this.screen = this.readScreen();
    this.listen(env, 'deviceorientationabsolute', this.onOrientation);
    this.listen(env, 'deviceorientation', this.onOrientation);
    this.listen(env.screen?.orientation, 'change', this.onScreen);
    this.listen(env, 'orientationchange', this.onScreen);
    this.choiceTimer = env.setTimeout(() => {
      this.awaitingPreferred = false;
      const best = this.candidates.get('flagged') ?? this.candidates.get('relative');
      if (best) this.accept(best);
      this.candidates.clear();
    }, SOURCE_CHOICE_MS);
    this.firstTimer = env.setTimeout(() => this.disable(this.sawInvalid ? 'noValues' : 'timeout'), FIRST_SAMPLE_MS);
    this.onChange();
  }

  readScreen() {
    const env = this.environment;
    return readScreenAngle(env.screen?.orientation?.angle, env.orientation);
  }

  updateScreen() {
    const screen = this.readScreen();
    if (screen.angle === this.screen.angle && screen.source === this.screen.source) return;
    this.screen = screen;
    this.requestPose();
  }

  receive(event) {
    const { performance } = this.environment;
    const sample = sampleFrom(event, performance.now(), performance.timeOrigin);
    if (!sample) {
      this.sawInvalid = true;
      return;
    }
    const current = this.filter.source;
    if (current && rank[sample.source] < rank[current]) return;
    sample.compass = compassFrom(event);
    if (!current && this.awaitingPreferred && sample.source !== 'absolute') {
      const previous = this.candidates.get(sample.source);
      if (!previous || sample.time > previous.time) this.candidates.set(sample.source, sample);
      return;
    }
    this.accept(sample);
  }

  accept(sample) {
    const previous = this.filter.source;
    if (!this.filter.push(sample.pose, sample.time, sample.source, sample.received)) return;
    if (!previous) {
      this.environment.clearTimeout(this.firstTimer);
      this.environment.clearTimeout(this.choiceTimer);
      this.awaitingPreferred = false;
      this.candidates.clear();
      this.aligning = sample.source === 'relative';
    } else if (previous !== sample.source) {
      // A different reference invalidates the calibration. Hold the current view.
      this.alignment = null;
      this.aligning = true;
      this.changedReference = true;
    }
    const screen = this.readScreen();
    const changed = previous !== sample.source || this.screen.source !== screen.source ||
      this.compass?.heading !== sample.compass?.heading || this.compass?.accuracy !== sample.compass?.accuracy;
    this.compass = sample.compass;
    this.screen = screen;
    const wasLive = this.phase === 'live';
    this.phase = 'live';
    if (!wasLive) this.watchdog();
    this.requestPose(wasLive && this.aligning && !changed);
  }

  watchdog() {
    const clock = this.environment;
    const check = () => {
      const remaining = STALE_MS - (clock.performance.now() - this.filter.received);
      if (remaining > 0) {
        this.staleTimer = clock.setTimeout(check, remaining);
      } else if (this.phase === 'live') {
        this.phase = 'stale';
        this.dirty = false;
        this.onChange();
      }
    };
    check();
  }

  requestPose(quiet = false) {
    this.dirty = this.fresh && !this.aligning;
    if (!quiet) this.onChange();
  }

  consumeCamera() {
    if (!this.fresh || this.aligning || (!this.dirty && !this.filter.settling)) return null;
    const previous = this.filter.pose;
    this.filter.advance(this.environment.performance.now());
    if (this.filter.settling) this.onChange();
    if (!this.dirty && previous === this.filter.pose) return null;
    this.dirty = false;
    return cameraFromPose(this.filter.pose, this.screen.angle, this.alignment);
  }

  align(camera) {
    if (!this.fresh) return;
    if (this.aligning) {
      this.alignment = alignmentFor(camera, this.filter.raw, this.screen.angle);
      this.filter.setSmoothing(this.filter.smooth);
      this.changedReference = false;
      this.aligning = false;
    } else {
      this.aligning = true;
    }
    this.requestPose();
  }

  clearAlignment() {
    if (!this.fresh) return;
    this.alignment = null;
    this.changedReference = false;
    this.aligning = this.filter.source === 'relative';
    this.requestPose();
  }

  setSmoothing(enabled) {
    this.filter.setSmoothing(enabled);
    this.requestPose();
  }

  manualNavigation() {
    if (this.enabled && !this.aligning) this.disable('manual');
  }

  disable(reason = 'manual') {
    this.generation++;
    this.enabled = false;
    this.phase = reason;
    for (const cleanup of this.cleanups.splice(0)) cleanup();
    for (const timer of [this.firstTimer, this.choiceTimer, this.permissionTimer, this.staleTimer]) {
      this.environment.clearTimeout(timer);
    }
    this.candidates?.clear();
    this.filter.reset();
    this.sawInvalid = false;
    this.screen = this.compass = this.alignment = null;
    this.aligning = this.dirty = this.changedReference = false;
    this.onChange();
  }
}
