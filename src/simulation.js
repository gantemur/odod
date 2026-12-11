import { passesMagnitude, pointDirection, pointIndex } from './catalogue.js';
import { bodyVisibility, coversRay, prepareBodies } from './geometry/bodies.js';
import { clamp, toHorizon } from './geometry/sphere.js';
import { isVisible } from './geometry/view.js';
import { MAX_MS, MIN_MS, normalizeObserver, START_MS, toJulianUT } from './provider.js';

export const DEFAULT_OBSERVER = Object.freeze({ latDeg: 0, lonDeg: 0, heightM: 0 });
export const STEP_MS = 15 * 60 * 1000;
export const UPDATE_MS = 1000 / 30;

export function parseUTC(date, time) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{2}:\d{2}(:\d{2})?$/.test(time)) return null;
  const iso = `${date}T${time.length === 5 ? time + ':00' : time}.000Z`;
  const value = Date.parse(iso);
  return Number.isFinite(value) && value >= MIN_MS && value <= MAX_MS &&
    new Date(value).toISOString() === iso ? value : null;
}

export function readObserver(latitude, longitude, heightM = 0) {
  const decimal = /^[+-]?(?:\d+(?:[.,]\d*)?|[.,]\d+)$/;
  if (!decimal.test(latitude.trim()) || !decimal.test(longitude.trim())) {
    throw new RangeError('Enter two decimal coordinates');
  }
  return normalizeObserver({
    latDeg: Number(latitude.replace(',', '.')),
    lonDeg: Number(longitude.replace(',', '.')),
    heightM,
  });
}

export class Simulation {
  constructor(provider, { timeMs = START_MS, observer = DEFAULT_OBSERVER } = {}) {
    this.provider = provider;
    this.timeMs = this.validTime(timeMs);
    this.observer = normalizeObserver(observer);
    this.rate = 0;
    this.anchorMs = this.timeMs;
    this.anchorTick = 0;
    this.directions = new Float64Array(provider.catalogue.length * 3);
    this.index = pointIndex(provider.catalogue);
    this.starIds = new Set(this.index.keys());
    this.selected = null;
    this.sample();
  }

  validTime(timeMs) {
    if (!Number.isFinite(timeMs) || timeMs < MIN_MS || timeMs > MAX_MS) {
      throw new RangeError('UTC date outside the supported range');
    }
    return timeMs;
  }

  sample() {
    const jdUT = toJulianUT(this.timeMs);
    if (this.sampledJD === jdUT && this.sampledObserver === this.observer) return false;
    const sampled = this.provider.sample(jdUT, this.observer, this.directions);
    const bodies = prepareBodies(sampled.bodies ?? [], this.starIds);
    this.snapshot = { ...sampled, bodies, catalogue: this.provider.catalogue, figures: this.provider.figures };
    this.bodyIndex = new Map(bodies.map(body => [body.id, body]));
    this.sampledJD = jdUT;
    this.sampledObserver = this.observer;
    return true;
  }

  readClock(tick) {
    if (this.rate === 0) return;
    if (!Number.isFinite(tick)) throw new RangeError('Invalid monotonic clock');
    this.timeMs = clamp(this.anchorMs + Math.max(0, tick - this.anchorTick) * this.rate, MIN_MS, MAX_MS);
    if (this.timeMs === (this.rate > 0 ? MAX_MS : MIN_MS)) this.rate = 0;
  }

  advance(tick) {
    this.readClock(tick);
    return this.sample();
  }

  setRate(rate, tick) {
    if (!Number.isFinite(rate) || !Number.isFinite(tick)) throw new RangeError('Invalid playback rate or clock');
    this.readClock(tick);
    this.anchorMs = this.timeMs;
    this.anchorTick = tick;
    this.rate = rate;
    this.sample();
  }

  setTime(timeMs) {
    this.timeMs = this.validTime(timeMs);
    this.rate = 0;
    this.sample();
  }

  setNow(nowMs) {
    this.setTime(clamp(nowMs, MIN_MS, MAX_MS));
  }

  step(deltaMs, tick) {
    if (!Number.isFinite(deltaMs) || !Number.isFinite(tick)) throw new RangeError('Invalid time step or clock');
    this.readClock(tick);
    this.setTime(clamp(this.timeMs + deltaMs, MIN_MS, MAX_MS));
  }

  setObserver(observer, tick) {
    const next = normalizeObserver(observer);
    this.readClock(tick);
    const old = this.observer;
    if (old.latDeg !== next.latDeg || old.lonDeg !== next.lonDeg || old.heightM !== next.heightM) {
      this.observer = next;
    }
    this.sample();
  }

  select(id) {
    this.selected = this.index.has(id) || this.bodyIndex.has(id) ? id : null;
  }

  directionFor(id) {
    return this.bodyIndex.get(id)?.direction ?? pointDirection(this.directions, this.index.get(id));
  }

  inspect(id, view, port, magnitudeLimit = Infinity) {
    const body = this.bodyIndex.get(id);
    if (body) {
      return { object: body, kind: 'body', status: bodyVisibility(body, view, port), ...toHorizon(body.direction) };
    }
    const index = this.index.get(id);
    if (index === undefined) return null;
    const { catalogue, directions } = this.snapshot;
    const object = catalogue[index];
    const direction = pointDirection(directions, index);
    const filtered = !passesMagnitude(object, magnitudeLimit);
    const status = direction[2] < 0 ? 'below'
      : filtered ? 'filtered' : !isVisible(view, port, direction) ? 'outside'
        : this.snapshot.bodies.some(body => coversRay(body, direction)) ? 'occluded' : 'visible';
    return { object, status, filtered, ...toHorizon(direction) };
  }

  selection(view, port, magnitudeLimit = Infinity) {
    return this.inspect(this.selected, view, port, magnitudeLimit);
  }
}
