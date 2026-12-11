import assert from 'node:assert/strict';
import test from 'node:test';
import { attachInteraction } from '../src/interaction.js';
import {
  alignmentFor, cameraFromPose, devicePose, PoseFilter, readScreenAngle, SETTLE_DEG, SMOOTH_MS,
} from '../src/geometry/orientation.js';
import { cross, DEG, dot, EAST, makeCamera, NORTH, toHorizon, UP } from '../src/geometry/sphere.js';
import { allSkyView, initialView, pointingView, viewport } from '../src/geometry/view.js';
import { FIRST_SAMPLE_MS, PERMISSION_TIMEOUT_MS, PhonePointing, SOURCE_CHOICE_MS, STALE_MS } from '../src/pointing.js';
import { createSyntheticSkyProvider } from '../src/provider.js';
import { Simulation } from '../src/simulation.js';

const west = [-1, 0, 0];
const south = [0, -1, 0];
const down = [0, 0, -1];
const separation = (a, b) => Math.atan2(Math.hypot(...cross(a, b)), dot(a, b));
const near = (a, b, limit = 1e-12) => assert.ok(Math.abs(a - b) <= limit, `${a} vs ${b}`);
const vector = (a, b, limit = 1e-12) => a.forEach((x, i) => near(x, b[i], limit));
const angle = camera => toHorizon(camera.f).azimuth / DEG;
const camera = (a, b, c, s = 0) => cameraFromPose(devicePose(a, b, c), s);

test('known physical poses give independent portrait ENU axes', () => {
  const cases = [
    [[0, 0, 0], down, EAST, NORTH],
    [[0, 90, 0], NORTH, EAST, UP],
    [[90, 90, 0], west, NORTH, UP],
    [[270, 90, 0], EAST, south, UP],
    [[180, 90, 0], south, west, UP],
    [[0, -90, 0], south, EAST, down],
    [[0, 180, 0], UP, EAST, south],
    [[0, 0, 90], west, down, NORTH],
  ];
  for (const [angles, f, r, u] of cases) {
    const result = camera(...angles);
    vector(result.f, f);
    vector(result.r, r);
    vector(result.u, u);
  }
});

test('landscape and upside-down orientations change only display axes with the inverse screen sign', () => {
  for (const [s, r, u] of [[0, EAST, UP], [90, down, EAST], [180, west, down], [270, UP, west]]) {
    const frame = camera(0, 90, 0, s);
    vector(frame.f, NORTH);
    vector(frame.r, r);
    vector(frame.u, u);
  }
  assert.deepEqual(readScreenAngle(90, -90), { angle: 90, source: 'screen' });
  assert.deepEqual(readScreenAngle(null, -90), { angle: 270, source: 'legacy' });
  assert.deepEqual(readScreenAngle(16, 180), { angle: 180, source: 'legacy' });
  assert.deepEqual(readScreenAngle(NaN, null), { angle: 0, source: 'unknown' });
  assert.deepEqual(readScreenAngle(undefined, '90'), { angle: 0, source: 'unknown' });
});

const matrixVector = (m, v) => m.map(row => row.reduce((value, a, i) => value + a * v[i], 0));
const mz = t => [[Math.cos(t), -Math.sin(t), 0], [Math.sin(t), Math.cos(t), 0], [0, 0, 1]];
const mx = t => [[1, 0, 0], [0, Math.cos(t), -Math.sin(t)], [0, Math.sin(t), Math.cos(t)]];
const my = t => [[Math.cos(t), 0, Math.sin(t)], [0, 1, 0], [-Math.sin(t), 0, Math.cos(t)]];

test('quaternion axes match independent Z-X-Y matrix products with arbitrary roll and keep handedness', t => {
  let error = 0;
  let orthogonality = 0;
  for (let i = 0; i < 1024; i++) {
    const alpha = (i * 37.8123) % 360;
    const beta = (i * 9.721) % 360 - 180;
    const gamma = (i * 13.891) % 180 - 90;
    const screen = i % 4 * 90;
    const frame = camera(alpha, beta, gamma, screen);
    const ref = vector => [mz(-screen * DEG), my(gamma * DEG), mx(beta * DEG), mz(alpha * DEG)]
      .reduce((v, m) => matrixVector(m, v), vector);
    for (const [actual, reference] of [[frame.r, EAST], [frame.u, NORTH], [frame.f, down]]) {
      error = Math.max(error, separation(actual, ref(reference)));
      orthogonality = Math.max(orthogonality, Math.abs(Math.hypot(...actual) - 1));
    }
    orthogonality = Math.max(orthogonality, Math.abs(dot(frame.r, frame.u)), Math.abs(dot(frame.r, frame.f)),
      Math.abs(dot(frame.u, frame.f)), Math.abs(dot(cross(frame.r, frame.u), frame.f) + 1));
  }
  assert.ok(error < 2e-15);
  assert.ok(orthogonality < 2e-15);
  t.diagnostic(`1024 poses; maximum axis angular error ${error.toExponential(4)} rad; maximum basis defect ${orthogonality.toExponential(4)}`);
});

test('calibration recovers a full target pose and composes across landscape without heading jumps', () => {
  const poses = [[174, 104, 17, 90], [0, 180, -75, 270], [280, 89, 89, 180]];
  const targets = [makeCamera(UP, NORTH), makeCamera(down, south), makeCamera(west, [0.3, 0.5, 0.8])];
  for (const [a, b, c, s] of poses) {
    const src = devicePose(a, b, c);
    for (const target of targets) {
      const correction = alignmentFor(target, src, s);
      const aligned = cameraFromPose(src, s, correction);
      vector(aligned.f, target.f);
      vector(aligned.r, target.r);
      vector(aligned.u, target.u);
      const rotated = cameraFromPose(src, (s + 90) % 360, correction);
      vector(rotated.f, target.f);
      near(dot(rotated.r, target.u), -1);
      near(dot(rotated.u, target.r), 1);
    }
  }
});

test('samples reject missing, nonfinite and out-of-range angles and reset filtering after gaps or reference changes', () => {
  for (const args of [[null, 0, 0], [0, null, 0], [0, 0, null], [undefined, 1, 2], ['0', 0, 0],
    [NaN, 0, 0], [0, Infinity, 0], [361, 0, 0], [0, 181, 0], [0, 0, 90.1]]) {
    assert.equal(devicePose(...args), null);
  }
  const filter = new PoseFilter();
  assert.equal(filter.push(null, 1, 'relative'), false);
  assert.equal(filter.push(devicePose(0, 90, 0), NaN, 'relative'), false);
  assert.equal(filter.push(devicePose(359, 90, 0), 5, 'relative'), true);
  assert.equal(filter.push(devicePose(1, 90, 0), 5, 'relative'), false);
  assert.equal(filter.push(devicePose(1, 90, 0), 4, 'relative'), false);
  assert.equal(filter.push(devicePose(1, 90, 0), 45, 'relative'), true);
  filter.advance(85);
  const heading = angle(cameraFromPose(filter.pose, 0));
  assert.ok(heading < 1 || heading > 359);
  filter.push(devicePose(112, 90, 0), 1000, 'relative');
  near(angle(cameraFromPose(filter.pose, 0)), 248);
  filter.push(devicePose(33, 90, 0), 1010, 'flagged');
  near(angle(cameraFromPose(filter.pose, 0)), 327);
  filter.setSmoothing(false);
  filter.push(devicePose(12, 90, 0), 1020, 'flagged');
  near(angle(cameraFromPose(filter.pose, 0)), 348);
  filter.reset();
  assert.equal(filter.raw, null);
});

test('through zenith the filtered camera remains continuous with an inverted and rolled display', () => {
  const filter = new PoseFilter();
  let last;
  for (let i = 0; i <= 200; i++) {
    filter.push(devicePose(188, 155 + 0.25 * i > 180 ? -205 + 0.25 * i : 155 + 0.25 * i, 29), i * 15, 'flagged');
    const frame = cameraFromPose(filter.pose, 270);
    if (last) {
      assert.ok(separation(frame.f, last.f) < 0.01);
      assert.ok(separation(frame.u, last.u) < 0.01);
    }
    last = frame;
  }
  const pitchOnly = new PoseFilter();
  let maxUp = -1;
  for (let i = 0; i <= 100; i++) {
    const pitch = i <= 50 ? 175 + i * 0.1 : -185 + i * 0.1;
    pitchOnly.push(devicePose(0, pitch, 0), i * 16, 'relative');
    maxUp = Math.max(maxUp, cameraFromPose(pitchOnly.pose, 0).f[2]);
  }
  assert.ok(maxUp > 0.999999);
});

test('a 60-degree synthetic step and a reproducible two-frequency noisy trace quantify smoothing', t => {
  const step = new PoseFilter();
  step.push(devicePose(0, 90, 0), 0, 'relative');
  const stepAt = 10;
  let p90;
  let at120;
  for (let time = stepAt; time <= 600; time += 10) {
    step.push(devicePose(300, 90, 0), time, 'relative');
    const heading = angle(cameraFromPose(step.pose, 0));
    const elapsed = time - stepAt;
    if (!elapsed) near(heading, 0);
    if (elapsed === 120) at120 = heading;
    if (heading >= 54 && p90 === undefined) p90 = elapsed;
  }
  near(at120, 60 * (1 - Math.exp(-1)), 1e-9);
  assert.equal(p90, 280);
  const noise = new PoseFilter();
  const squared = [0, 0];
  let n = 0;
  for (let i = 0; i < 720; i++) {
    const seconds = i / 60;
    const perturbation = 3 * Math.sin(2 * Math.PI * 8 * seconds) + 1.5 * Math.sin(2 * Math.PI * 13 * seconds);
    const pose = devicePose(280 + perturbation, 90, 0);
    noise.push(pose, seconds * 1000, 'flagged');
    if (i >= 60) {
      squared[0] += perturbation ** 2;
      squared[1] += (angle(cameraFromPose(noise.pose, 0)) - 80) ** 2;
      n++;
    }
  }
  const [raw, filtered] = squared.map(sum => Math.sqrt(sum / n));
  assert.ok(filtered < raw / 3);
  t.diagnostic(`10 ms step sampling from target arrival: ${at120.toFixed(3)}° at 120 ms, 90% at ${p90} ms. 60 Hz noisy trace RMS: ${raw.toFixed(3)}° raw, ${filtered.toFixed(3)}° filtered`);
});

test('one final 150-degree sample settles exactly under sparse and irregular frame schedules', t => {
  const target = devicePose(210, 90, 0);
  const forward = cameraFromPose(target, 0).f;
  const limit = SMOOTH_MS * Math.log(150 / SETTLE_DEG);
  let maximumError = 0;
  for (const intervals of [[1], [1000 / 60], [7, 42, 16, 67, 11], [400, 800]]) {
    const filter = new PoseFilter();
    filter.push(devicePose(0, 90, 0), 100, 'flagged');
    filter.push(target, 125, 'flagged');
    near(separation(cameraFromPose(filter.pose, 0).f, forward) / DEG, 150);
    let elapsed = 0;
    let i = 0;
    while (filter.settling) {
      const dt = intervals[i++ % intervals.length];
      elapsed += dt;
      assert.ok(elapsed <= limit + dt);
      filter.advance(125 + elapsed);
      const residual = separation(cameraFromPose(filter.pose, 0).f, forward) / DEG;
      if (filter.settling) {
        const expected = 150 * Math.exp(-elapsed / SMOOTH_MS);
        maximumError = Math.max(maximumError, Math.abs(residual - expected));
        assert.ok(residual > SETTLE_DEG);
      }
    }
    assert.ok(elapsed >= limit);
    assert.equal(filter.pose, filter.raw);
    assert.deepEqual(filter.raw, target.map(component => -component));
  }
  assert.ok(maximumError < 2e-8, maximumError);
  t.diagnostic(`150° sparse step: analytic 0.01° crossing ${limit.toFixed(3)} ms; maximum pre-snap residual error ${maximumError.toExponential(4)}°`);
});

test('causal target changes use ingress time independently of event timestamps and frame cadence', () => {
  const yaw = heading => devicePose((360 - heading) % 360, 90, 0);
  const expectedFirst = 110 * (1 - Math.exp(-40 / SMOOTH_MS));
  const expectedSecond = 25 + (expectedFirst - 25) * Math.exp(-60 / SMOOTH_MS);
  for (const frames of [[], [12, 34], [10, 10, 13, 20, 26, 47, 49, 50, 50, 57]]) {
    const filter = new PoseFilter();
    filter.push(yaw(0), 4, 'flagged', 8);
    for (const time of frames.filter(time => time <= 10)) filter.advance(time);
    filter.push(yaw(110), 9, 'flagged', 10);
    near(angle(cameraFromPose(filter.pose, 0)), 0);
    for (const time of frames.filter(time => time > 10 && time <= 50)) filter.advance(time);
    assert.equal(filter.push(yaw(170), 9, 'flagged', 49), false);
    assert.equal(filter.push(yaw(170), 7, 'flagged', 50), false);
    filter.push(yaw(25), 15, 'flagged', 50);
    near(angle(cameraFromPose(filter.pose, 0)), expectedFirst, 1e-10);
    for (const time of frames.filter(time => time > 50)) filter.advance(time);
    filter.advance(54); // A frame timestamp older than the filter clock cannot rewind it.
    filter.advance(110);
    near(angle(cameraFromPose(filter.pose, 0)), expectedSecond, 1e-10);
    const settledAt110 = filter.pose;
    filter.advance(110);
    assert.equal(filter.pose, settledAt110);
    filter.push(yaw(150), 600, 'flagged', 111);
    near(angle(cameraFromPose(filter.pose, 0)), 150);
    filter.push(yaw(90), 610, 'flagged', 680);
    near(angle(cameraFromPose(filter.pose, 0)), 90);
    assert.equal(filter.settling, false);
  }
});

function event(type, properties) {
  const value = new Event(type, { cancelable: true });
  for (const [key, attribute] of Object.entries(properties)) Object.defineProperty(value, key, { value: attribute });
  return value;
}

class FakeWindow extends EventTarget {
  constructor() {
    super();
    this.isSecureContext = true;
    this.DeviceOrientationEvent = class {};
    this.document = Object.assign(new EventTarget(), { hidden: false });
    this.screen = { orientation: Object.assign(new EventTarget(), { angle: 0 }) };
    this.now = 100;
    this.performance = { now: () => this.now, timeOrigin: 1760000000000 };
    this.tasks = new Map();
    this.listeners = new Map();
    this.nextId = 0;
  }

  addEventListener(name, handler) {
    super.addEventListener(name, handler);
    this.listeners.set(name, (this.listeners.get(name) ?? 0) + 1);
  }

  removeEventListener(name, handler) {
    super.removeEventListener(name, handler);
    this.listeners.set(name, this.listeners.get(name) - 1);
  }

  setTimeout(fn, due) {
    const id = ++this.nextId;
    this.tasks.set(id, { time: this.now + due, fn });
    return id;
  }

  clearTimeout(id) {
    this.tasks.delete(id);
  }

  tick(duration) {
    const until = this.now + duration;
    while (true) {
      const next = [...this.tasks].sort((a, b) => a[1].time - b[1].time)[0];
      if (!next || next[1].time > until) break;
      this.now = next[1].time;
      this.tasks.delete(next[0]);
      next[1].fn();
    }
    this.now = until;
  }

  pose(type, data = {}) {
    this.dispatchEvent(event(type, { alpha: 0, beta: 90, gamma: 0, absolute: type.endsWith('absolute'), timeStamp: this.now, ...data }));
  }
}

function pointingFrames(env) {
  // Mirrors the viewer's one-pending-frame invalidation, with a manual frame clock.
  let queued = false;
  let camera;
  const tracker = new PhonePointing(env, () => { queued = true; });
  return {
    tracker,
    get queued() { return queued; },
    get camera() { return camera; },
    draw() {
      assert.equal(queued, true);
      queued = false;
      const next = tracker.consumeCamera();
      if (next) camera = next;
      return next;
    },
  };
}

test('a final event schedules only the frames needed to settle, then freshness expires from ingress', async t => {
  const env = new FakeWindow();
  const frames = pointingFrames(env);
  const { tracker } = frames;
  await tracker.enable();
  env.pose('deviceorientationabsolute');
  vector(frames.draw().f, NORTH);
  assert.equal(frames.queued, false);
  env.tick(20);
  const stamp = env.now + 30;
  env.pose('deviceorientationabsolute', { alpha: 250, timeStamp: stamp - 1 });
  env.pose('deviceorientationabsolute', { alpha: 210, timeStamp: stamp });
  const ingress = env.now;
  assert.equal(tracker.filter.received, ingress);
  env.tick(5);
  env.pose('deviceorientationabsolute', { alpha: 18, timeStamp: stamp });
  env.pose('deviceorientationabsolute', { alpha: 19, timeStamp: stamp - 2 });
  assert.equal(tracker.filter.received, ingress);
  let draws = 0;
  while (frames.queued && draws < 100) {
    env.tick(16);
    assert.ok(frames.draw());
    draws++;
  }
  assert.equal(draws, 72);
  assert.equal(frames.queued, false);
  near(angle(frames.camera), 150);
  assert.equal(tracker.fresh, true);
  env.tick(ingress + STALE_MS - env.now - 1);
  assert.equal(frames.queued, false);
  env.tick(1);
  assert.equal(tracker.phase, 'stale');
  assert.equal(frames.draw(), null);
  assert.equal(frames.queued, false);
  near(angle(frames.camera), 150);
  env.pose('deviceorientationabsolute', { alpha: 35 });
  near(angle(frames.draw()), 325);
  assert.equal(frames.queued, false);
  t.diagnostic(`${draws} coalesced frames after the terminal burst at 16 ms spacing, then idle until ingress freshness expired`);
});

test('a buffered source becomes stale at the original ingress deadline', async () => {
  const env = new FakeWindow();
  const frames = pointingFrames(env);
  const { tracker } = frames;
  await tracker.enable();
  env.pose('deviceorientation', { absolute: true });
  assert.equal(tracker.phase, 'waiting');
  env.tick(SOURCE_CHOICE_MS);
  vector(frames.draw().f, NORTH);
  env.tick(STALE_MS - SOURCE_CHOICE_MS - 1);
  assert.equal(tracker.fresh, true);
  assert.equal(frames.queued, false);
  env.tick(1);
  assert.equal(tracker.phase, 'stale');
  assert.equal(frames.draw(), null);
  assert.equal(frames.queued, false);
});

test('pending settling stops on alignment, smoothing bypass, manual exit, hide and stale frames', async () => {
  for (const stop of ['align', 'bypass', 'manual', 'hidden', 'stale']) {
    const env = new FakeWindow();
    const frames = pointingFrames(env);
    const { tracker } = frames;
    await tracker.enable();
    env.pose('deviceorientationabsolute');
    frames.draw();
    env.tick(20);
    env.pose('deviceorientationabsolute', { alpha: 269 });
    env.tick(32);
    const held = frames.draw();
    assert.equal(frames.queued, true);
    assert.ok(angle(held) > 10 && angle(held) < 60);
    if (stop === 'align') tracker.align(held);
    if (stop === 'bypass') tracker.setSmoothing(false);
    if (stop === 'manual') tracker.manualNavigation();
    if (stop === 'hidden') env.dispatchEvent(new Event('pagehide'));
    if (stop === 'stale') env.tick(STALE_MS);
    const next = frames.draw();
    if (stop === 'bypass') near(angle(next), 91);
    else assert.equal(next, null, stop);
    assert.equal(frames.queued, false, stop);
    if (stop === 'align') {
      // Alignment uses a new raw pose even if the displayed blend had not reached it.
      env.tick(30);
      env.pose('deviceorientationabsolute', { alpha: 230 });
      assert.equal(frames.queued, false);
      tracker.align(held);
      const aligned = frames.draw();
      vector(aligned.f, held.f);
      vector(aligned.r, held.r);
      vector(aligned.u, held.u);
      assert.equal(frames.queued, false);
    }
    if (stop === 'manual' || stop === 'hidden') {
      await tracker.enable();
      env.pose('deviceorientationabsolute', { alpha: 45 });
      near(angle(frames.draw()), 315);
      assert.equal(frames.queued, false);
    }
  }
});

test('prefers dedicated earth events during acquisition and accepts only the selected source afterwards', async () => {
  const env = new FakeWindow();
  const tracker = new PhonePointing(env, () => {});
  await tracker.enable();
  env.pose('deviceorientation', { alpha: 60, webkitCompassHeading: 290, webkitCompassAccuracy: 10 });
  env.tick(50);
  env.pose('deviceorientation', { absolute: true, alpha: 180 });
  assert.equal(tracker.consumeCamera(), null);
  env.tick(50);
  env.pose('deviceorientationabsolute', { webkitCompassHeading: 27, webkitCompassAccuracy: 12 });
  assert.equal(tracker.phase, 'live');
  assert.equal(tracker.filter.source, 'absolute');
  assert.deepEqual(tracker.compass, { heading: 27, accuracy: 12 });
  vector(tracker.consumeCamera().f, NORTH);
  assert.equal(tracker.consumeCamera(), null);
  env.tick(16);
  env.pose('deviceorientation', { absolute: true, alpha: 90 });
  assert.equal(tracker.consumeCamera(), null);
  env.screen.orientation.angle = 90;
  env.screen.orientation.dispatchEvent(new Event('change'));
  const screen = tracker.consumeCamera();
  vector(screen.f, NORTH);
  vector(screen.u, EAST);
  tracker.disable();
  assert.equal(env.listeners.get('deviceorientation'), 0);
  assert.equal(env.listeners.get('deviceorientationabsolute'), 0);
  assert.equal(env.tasks.size, 0);
});

test('relative alignment holds the chart, recalibrates on reference upgrade and handles stale/invalid data', async () => {
  const env = new FakeWindow();
  const tracker = new PhonePointing(env, () => {});
  const target = initialView().camera;
  await tracker.enable();
  env.pose('deviceorientation', { webkitCompassHeading: 78, webkitCompassAccuracy: -1 });
  env.tick(SOURCE_CHOICE_MS);
  assert.equal(tracker.aligning, true);
  assert.equal(tracker.compass, null);
  assert.equal(tracker.consumeCamera(), null);
  tracker.manualNavigation();
  assert.equal(tracker.enabled, true);
  tracker.align(target);
  vector(tracker.consumeCamera().f, target.f);
  env.tick(16);
  env.pose('deviceorientation', { alpha: 40, timeStamp: 100 });
  assert.equal(tracker.consumeCamera(), null);
  env.pose('deviceorientation', { alpha: 40, timeStamp: env.performance.timeOrigin + env.now });
  vector(tracker.consumeCamera().f, target.f);
  env.tick(30);
  assert.ok(separation(tracker.consumeCamera().f, target.f) > 0.1);

  env.tick(30);
  env.pose('deviceorientation', { absolute: true, alpha: 80 });
  assert.equal(tracker.filter.source, 'flagged');
  assert.equal(tracker.alignment, null);
  assert.equal(tracker.changedReference, true);
  assert.equal(tracker.consumeCamera(), null);
  tracker.clearAlignment();
  assert.ok(tracker.consumeCamera());
  env.tick(STALE_MS);
  assert.equal(tracker.phase, 'stale');
  assert.equal(tracker.consumeCamera(), null);
  env.tick(15);
  env.pose('deviceorientation', { absolute: true, beta: null });
  assert.equal(tracker.phase, 'stale');
  env.pose('deviceorientation', { absolute: true, alpha: 120 });
  near(angle(tracker.consumeCamera()), 240);
  tracker.manualNavigation();
  assert.equal(tracker.enabled, false);
  assert.equal(tracker.phase, 'manual');
});

test('permission is explicit, denied once, and stale promise results cannot restart hidden sessions', async () => {
  const env = new FakeWindow();
  const calls = [];
  env.DeviceOrientationEvent.requestPermission = async absolute => {
    calls.push(absolute);
    return 'denied';
  };
  const tracker = new PhonePointing(env, () => {});
  assert.deepEqual(calls, []);
  assert.equal(env.listeners.get('deviceorientation'), undefined);
  await tracker.enable();
  await tracker.enable();
  assert.deepEqual(calls, [true]);
  assert.equal(tracker.phase, 'denied');
  assert.equal(env.listeners.get('deviceorientation'), undefined);

  const freshEnv = new FakeWindow();
  let resolve;
  freshEnv.DeviceOrientationEvent.requestPermission = () => new Promise(r => { resolve = r; });
  const fresh = new PhonePointing(freshEnv, () => {});
  const pending = fresh.enable();
  assert.equal(fresh.phase, 'permission');
  freshEnv.document.hidden = true;
  freshEnv.document.dispatchEvent(new Event('visibilitychange'));
  assert.equal(fresh.enabled, false);
  assert.equal(freshEnv.tasks.size, 0);
  resolve('granted');
  await pending;
  assert.equal(fresh.phase, 'hidden');
  assert.equal(freshEnv.listeners.get('deviceorientation'), undefined);
  freshEnv.document.hidden = false;
  await fresh.enable();
  assert.equal(fresh.phase, 'waiting');
  assert.equal(freshEnv.listeners.get('deviceorientation'), 1);
  freshEnv.dispatchEvent(new Event('pagehide'));
  assert.equal(freshEnv.listeners.get('deviceorientation'), 0);
});

test('permission, unavailable and insecure outcomes leave manual mode and clean up timers', async () => {
  for (const [override, expected] of [[{ isSecureContext: false }, 'insecure'],
    [{ DeviceOrientationEvent: undefined }, 'unavailable']]) {
    const env = Object.assign(new FakeWindow(), override);
    const tracker = new PhonePointing(env, () => {});
    await tracker.enable();
    assert.equal(tracker.phase, expected);
    assert.equal(tracker.enabled, false);
    assert.equal(env.tasks.size, 0);
  }

  const env = new FakeWindow();
  const tracker = new PhonePointing(env, () => {});
  await tracker.enable();
  env.tick(FIRST_SAMPLE_MS);
  assert.equal(tracker.phase, 'timeout');
  await tracker.enable();
  env.pose('deviceorientation', { gamma: null });
  env.tick(FIRST_SAMPLE_MS);
  assert.equal(tracker.phase, 'noValues');
  assert.equal(env.listeners.get('deviceorientation'), 0);

  env.DeviceOrientationEvent.requestPermission = () => new Promise(() => {});
  void tracker.enable();
  env.tick(PERMISSION_TIMEOUT_MS);
  assert.equal(tracker.phase, 'permissionPending');
  assert.equal(tracker.enabled, false);
  assert.equal(env.tasks.size, 0);
});

test('orientation updates coalesce, preserve simulation data and centre zoom until a manual gesture', async () => {
  const provider = createSyntheticSkyProvider(2);
  let providerSamples = 0;
  const simulation = new Simulation({
    ...provider, sample: (...args) => { providerSamples++; return provider.sample(...args); },
  });
  const snapshot = simulation.snapshot;
  const env = new FakeWindow();
  const tracker = new PhonePointing(env, () => {});
  await tracker.enable();
  let view = allSkyView();
  const previousScale = viewport(view, 500, 400).scale;
  for (const a of [0, 5, 6, 8]) {
    env.tick(15);
    env.pose('deviceorientationabsolute', { alpha: a });
  }
  view = pointingView(view, tracker.consumeCamera());
  assert.equal(view.allSky, false);
  near(viewport(view, 500, 400).scale, previousScale);
  assert.equal(tracker.consumeCamera(), null);
  assert.equal(simulation.snapshot, snapshot);
  assert.equal(providerSamples, 1);
  const canvas = Object.assign(new EventTarget(), {
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 500, height: 400 }),
    setPointerCapture: () => {}, focus: () => {},
  });
  attachInteraction(canvas, {
    readView: () => view, setView: next => { view = next; }, pick: () => {},
    reset: () => {}, allSky: () => {},
    manualNavigation: () => tracker.manualNavigation(), holdsZoomCentre: () => tracker.holdsZoomCentre,
  });
  const original = view.camera;
  canvas.dispatchEvent(event('wheel', { clientX: 160, clientY: 55, deltaY: -50, deltaMode: 0 }));
  assert.equal(view.camera, original);
  canvas.dispatchEvent(event('pointerdown', { pointerId: 1, button: 0, clientX: 240, clientY: 195 }));
  canvas.dispatchEvent(event('pointerdown', { pointerId: 2, button: 0, clientX: 260, clientY: 205 }));
  canvas.dispatchEvent(event('pointermove', { pointerId: 1, clientX: 196, clientY: 174 }));
  assert.equal(view.camera, original);
  assert.equal(tracker.enabled, true);
  canvas.dispatchEvent(event('pointercancel', { pointerId: 1 }));
  canvas.dispatchEvent(event('pointermove', { pointerId: 2, clientX: 305, clientY: 206 }));
  assert.equal(view.camera, original);
  assert.equal(tracker.enabled, true);
  canvas.dispatchEvent(event('pointercancel', { pointerId: 2 }));
  canvas.dispatchEvent(event('pointerdown', { pointerId: 2, button: 0, clientX: 240, clientY: 190 }));
  canvas.dispatchEvent(event('pointermove', { pointerId: 2, clientX: 253, clientY: 210 }));
  assert.notEqual(view.camera, original);
  assert.equal(tracker.phase, 'manual');
  assert.equal(tracker.consumeCamera(), null);
  assert.equal(providerSamples, 1);
});
