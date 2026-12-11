import assert from 'node:assert/strict';
import test from 'node:test';
import { DEG, EAST, makeCamera, NORTH, UP } from '../src/geometry/sphere.js';
import { initialView, pan, viewport, zoom } from '../src/geometry/view.js';
import {
  createSyntheticProvider, DAY_MS, MAX_MS, MIN_MS, mockObserverBasis, normalizeObserver,
  START_MS, toJulianUT,
} from '../src/provider.js';
import { pickPoint, projectPoints } from '../src/renderer.js';
import { DEFAULT_OBSERVER, parseUTC, readObserver, Simulation, STEP_MS } from '../src/simulation.js';
import { syntheticSamples } from '../src/scene.js';

function near(actual, expected, tolerance = 1e-12) {
  assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} vs ${expected}`);
}

function vector(actual, expected) {
  assert.equal(actual.length, expected.length);
  actual.forEach((value, i) => near(value, expected[i]));
}

test('synthetic provider keeps catalogue order, separate metadata and the supplied output buffer', () => {
  const provider = createSyntheticProvider(64, 8121);
  const fixtures = syntheticSamples(64, 8121);
  const buffer = new Float64Array(3 * fixtures.length);
  assert.deepEqual(provider.catalogue, fixtures.map(({ id, magnitude }) => ({ id, magnitude })));
  assert.equal(new Set(provider.catalogue.map(item => item.id)).size, fixtures.length);
  const result = provider.sample(toJulianUT(START_MS), DEFAULT_OBSERVER, buffer);
  assert.equal(result.directions, buffer);
  const expected = fixtures.flatMap(({ direction: [x, y, z] }) => [y, z, x]);
  vector(buffer, expected);
  const next = provider.sample(toJulianUT(START_MS + DAY_MS), DEFAULT_OBSERVER, buffer);
  assert.equal(next.directions, result.directions);
  assert.notDeepEqual([...buffer], expected);
  assert.deepEqual(provider.catalogue, createSyntheticProvider(64, 8121).catalogue);
  for (const wrong of [new Float64Array(3), new Float64Array(buffer.length + 3), [], new Float32Array(buffer.length)]) {
    assert.throws(() => provider.sample(toJulianUT(START_MS), DEFAULT_OBSERVER, wrong), RangeError);
  }
});

test('synthetic orientation rotates by one quarter after 7.5 hours and composes with east longitude', () => {
  const reference = toJulianUT(START_MS);
  const zero = mockObserverBasis(reference, DEFAULT_OBSERVER);
  vector(zero.east, [0, 1, 0]);
  vector(zero.north, [0, 0, 1]);
  vector(zero.up, [1, 0, 0]);
  const quarter = mockObserverBasis(reference + 0.3125, DEFAULT_OBSERVER);
  const east90 = mockObserverBasis(reference, { ...DEFAULT_OBSERVER, lonDeg: 90 });
  const northPole = mockObserverBasis(reference, { ...DEFAULT_OBSERVER, latDeg: 90 });
  vector(quarter.east, [-1, 0, 0]);
  vector(quarter.north, [0, 0, 1]);
  vector(quarter.up, [0, 1, 0]);
  vector(east90.east, quarter.east);
  vector(east90.up, quarter.up);
  vector(northPole.east, [0, 1, 0]);
  vector(northPole.north, [-1, 0, 0]);
  vector(northPole.up, [0, 0, 1]);
  vector(mockObserverBasis(reference - 1.25, DEFAULT_OBSERVER).up, zero.up);
});

test('validates observer and extreme date inputs and preserves unit ENU vectors at both poles', () => {
  const provider = createSyntheticProvider(8);
  const out = new Float64Array(24);
  for (const time of [MIN_MS, MAX_MS]) {
    for (const latDeg of [-90, 0, 90]) {
      for (const lonDeg of [-180, 180, 1e12]) {
        const observer = { latDeg, lonDeg, heightM: 1900 };
        provider.sample(toJulianUT(time), observer, out);
        for (let i = 0; i < out.length; i += 3) near(Math.hypot(...out.subarray(i, i + 3)), 1);
      }
    }
  }
  assert.deepEqual(normalizeObserver({ latDeg: 90, lonDeg: 540, heightM: -8 }), { latDeg: 90, lonDeg: -180, heightM: -8 });
  assert.deepEqual(readObserver(' -0,5 ', '+540.25'), { latDeg: -0.5, lonDeg: -179.75, heightM: 0 });
  for (const observer of [
    { ...DEFAULT_OBSERVER, latDeg: -90.001 },
    { ...DEFAULT_OBSERVER, latDeg: 91 },
    { ...DEFAULT_OBSERVER, latDeg: NaN },
    { ...DEFAULT_OBSERVER, lonDeg: Infinity },
    { ...DEFAULT_OBSERVER, heightM: undefined },
  ]) assert.throws(() => provider.sample(toJulianUT(START_MS), observer, out), RangeError);
  for (const invalid of ['', 'abc', 'Infinity', '0x30', '1,2.6', '1e3']) {
    assert.throws(() => readObserver(invalid, '0'), RangeError);
    assert.throws(() => readObserver('0', invalid), RangeError);
  }
  for (const invalid of [NaN, Infinity, toJulianUT(MIN_MS - DAY_MS), toJulianUT(MAX_MS + DAY_MS)]) {
    assert.throws(() => provider.sample(invalid, DEFAULT_OBSERVER, out), RangeError);
  }
});

test('parses civil forms as UTC, round-trips leap days and rejects rolled or local date inputs', () => {
  assert.equal(parseUTC('2026-01-01', '00:00'), START_MS);
  assert.equal(parseUTC('2024-02-29', '13:01:59'), Date.UTC(2024, 1, 29, 13, 1, 59));
  assert.equal(parseUTC('1900-01-01', '00:00'), MIN_MS);
  assert.equal(parseUTC('2100-12-31', '23:59:59'), MAX_MS - 999);
  for (const [date, time] of [
    ['2101-01-01', '00:00'], ['1899-12-31', '23:59'], ['2026-02-29', '12:00'],
    ['2026-01-01', '24:00'], ['2026-01-01', '00:00:60'], ['2026-01-01', '10:00-05:00'],
    ['2026-01-01', ''], ['2026/01/01', '00:00'], ['2026-01-01', '00:00:00Z'],
  ]) assert.equal(parseUTC(date, time), null);
});

function trackedProvider() {
  const calls = [];
  const catalogue = [{ id: 'F-1', magnitude: 1.2 }];
  const provider = {
    catalogue,
    sample(jd, observer, out) {
      calls.push({ jd, observer, out });
      const direction = observer.lonDeg === 90 ? [0, 0, -1] : observer.lonDeg === -90 ? EAST : UP;
      out.set(direction);
      return { directions: out };
    },
  };
  return { calls, provider };
}

test('play, reverse, pause, step, date edit and now use elapsed time and exact synchronized samples', () => {
  const { provider, calls } = trackedProvider();
  const sim = new Simulation(provider);
  assert.equal(sim.rate, 0);
  assert.equal(sim.timeMs, START_MS);
  assert.equal(sim.advance(123456), false);
  assert.equal(calls.length, 1);
  sim.setRate(60, 200);
  sim.advance(1450);
  assert.equal(sim.timeMs, START_MS + 75_000);
  sim.setRate(-60, 1700);
  assert.equal(sim.timeMs, START_MS + 90_000);
  sim.advance(2100);
  assert.equal(sim.timeMs, START_MS + 66_000);
  sim.setRate(0, 2200);
  assert.equal(sim.timeMs, START_MS + 60_000);
  assert.equal(sim.advance(12200), false);
  const date = sim.timeMs;
  sim.step(STEP_MS, 12201);
  sim.step(-STEP_MS, 12800);
  assert.equal(sim.timeMs, date);
  sim.setRate(360, 13000);
  sim.setTime(START_MS - DAY_MS);
  assert.equal(sim.rate, 0);
  assert.equal(calls.at(-1).jd, toJulianUT(START_MS - DAY_MS));
  sim.setNow(START_MS + 7_616);
  assert.equal(sim.timeMs, START_MS + 7_616);
  assert.equal(calls.at(-1).jd, toJulianUT(sim.timeMs));
  assert.ok(calls.every(({ out }) => out === sim.directions));
  assert.throws(() => sim.setTime(MIN_MS - 1), RangeError);
  assert.throws(() => sim.setNow(NaN), RangeError);
});

test('playback stops at both edges and active location changes sample exactly once at the new instant', () => {
  const { calls, provider } = trackedProvider();
  const sim = new Simulation(provider);
  sim.setTime(MIN_MS + 1000);
  sim.setRate(-360, 100);
  sim.advance(200);
  assert.equal(sim.timeMs, MIN_MS);
  assert.equal(sim.rate, 0);
  sim.setTime(MAX_MS - 1000);
  sim.setRate(360, 300);
  sim.advance(400);
  assert.equal(sim.timeMs, MAX_MS);
  assert.equal(sim.rate, 0);
  sim.setTime(START_MS);
  sim.setRate(360, 500);
  const count = calls.length;
  sim.setObserver({ latDeg: -71, lonDeg: 181, heightM: 95 }, 650);
  assert.equal(calls.length, count + 1);
  assert.equal(calls.at(-1).jd, toJulianUT(START_MS + 54_000));
  assert.deepEqual(calls.at(-1).observer, { latDeg: -71, lonDeg: -179, heightM: 95 });
  sim.setObserver({ latDeg: -71, lonDeg: -179, heightM: 95 }, 650);
  assert.equal(calls.length, count + 1);
  assert.throws(() => sim.advance(Infinity), RangeError);
});

test('selection follows stable IDs, exposes hidden states and does not resample for camera changes', () => {
  const { calls, provider } = trackedProvider();
  const sim = new Simulation(provider);
  const view = { ...initialView(), camera: makeCamera(UP, NORTH) };
  const shape = v => viewport(v, 700, 500);
  sim.select(pickPoint(sim.snapshot, view, shape(view), 350, 250));
  assert.equal(sim.selected, 'F-1');
  assert.equal(sim.selection(view, shape(view)).status, 'visible');
  assert.equal(sim.selection(view, shape(view)).azimuth, null);
  const moved = pan(view, 700, 500, [350, 250], [450, 150]);
  assert.equal(pickPoint(sim.snapshot, moved, shape(moved), 350, 250), null);
  assert.equal(pickPoint(sim.snapshot, moved, shape(moved), 450, 150), 'F-1');
  const tilted = { ...zoom(view, 700, 500, 0.2), camera: makeCamera(NORTH, UP) };
  assert.equal(sim.selection(tilted, shape(tilted)).status, 'outside');
  assert.equal(calls.length, 1);
  sim.setObserver({ ...DEFAULT_OBSERVER, lonDeg: 90 }, 0);
  assert.equal(sim.selection(view, shape(view)).status, 'below');
  assert.equal(projectPoints(sim.snapshot, view, shape(view)).length, 0);
  assert.equal(pickPoint(sim.snapshot, view, shape(view), 350, 250), null);
  sim.setTime(START_MS + DAY_MS);
  assert.equal(sim.selected, 'F-1');
  near(sim.selection(view, shape(view)).altitude, -90 * DEG);
  sim.setObserver(DEFAULT_OBSERVER, 0);
  assert.equal(sim.selection(view, shape(view)).status, 'visible');
  sim.select('missing');
  assert.equal(sim.selection(view, shape(view)), null);
});
