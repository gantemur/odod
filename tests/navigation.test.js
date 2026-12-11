import assert from 'node:assert/strict';
import { test } from 'node:test';
import { attachInteraction } from '../src/interaction.js';
import { DEG, cross, dot, makeCamera, NORTH, UP } from '../src/geometry/sphere.js';
import { centreDirection, changeProjection, directionAt, focusBody, initialView, pan, viewport, zoom } from '../src/geometry/view.js';
import { groundPan, groundView, Navigation } from '../src/navigation.js';
import { createSyntheticSkyProvider, MAX_MS } from '../src/provider.js';
import { Simulation, UPDATE_MS } from '../src/simulation.js';

const tolerance = 1e-12;
function near(actual, expected, limit = tolerance) {
  assert.ok(Math.abs(actual - expected) < limit, `${actual} versus ${expected}`);
}

function vector(actual, expected) { actual.forEach((value, i) => near(value, expected[i])); }

function upright(view) {
  const { f, u, r } = view.camera;
  near(r[2], 0);
  for (const axis of [f, u, r]) near(Math.hypot(...axis), 1);
  near(dot(r, f), 0);
  near(dot(r, u), 0);
  near(dot(f, u), 0);
  vector(cross(r, u), f.map(component => -component));
}

test('ground starts north at 34° and agrees with independently known east and polar bases', () => {
  const navigation = new Navigation();
  assert.equal(navigation.mode, 'ground');
  const start = navigation.view;
  near(start.ground.altitude, 34 * DEG);
  near(start.ground.azimuth, 0);
  near(start.fov, 110 * DEG);
  vector(start.camera.r, [1, 0, 0]);
  for (const [azimuth, altitude, f, r, u] of [
    [Math.PI / 2, 0, [1, 0, 0], [0, -1, 0], UP],
    [Math.PI, Math.PI / 2, UP, [-1, 0, 0], NORTH],
    [0, -Math.PI / 2, [0, 0, -1], [1, 0, 0], NORTH],
  ]) {
    const view = groundView(start, { azimuth, altitude });
    vector(view.camera.f, f);
    vector(view.camera.r, r);
    vector(view.camera.u, u);
    upright(view);
  }
});

test('ground dragging wraps yaw, clamps pitch and remains upright over thousands of projection and zoom changes', () => {
  let view = groundView(initialView(), { azimuth: 0, altitude: 0 });
  view = groundPan(view, 800, 600, [1, 2], [61, 62]);
  near(view.ground.azimuth / DEG, 349);
  near(view.ground.altitude / DEG, 11);
  view = groundPan(view, 800, 600, [0, 0], [0, 800]);
  vector(view.camera.f, UP);
  const turned = groundPan(view, 800, 600, [0, 0], [100, 800]);
  vector(turned.camera.f, UP);
  assert.notDeepEqual(turned.camera.r, view.camera.r);
  const below = groundPan(turned, 800, 600, [0, 800], [0, -800]);
  vector(below.camera.f, [0, 0, -1]);
  near(below.ground.azimuth, turned.ground.azimuth);
  const projections = ['gnomonic', 'stereographic', 'orthographic', 'equal-area', 'equidistant'];
  view = below;
  for (let i = 0; i < 4000; i++) {
    view = changeProjection(view, projections[i % projections.length]);
    view = zoom(view, 900, 600, i % 32 < 16 ? 0.3 : 4);
    view = groundPan(view, 900, 600, [-50, -250], [200 * Math.sin(i), 300 * Math.cos(i)]);
    upright(view);
    assert.ok(view.ground.azimuth >= 0 && view.ground.azimuth < 2 * Math.PI);
    vector(directionAt(view, viewport(view, 900, 600), 450, 300), view.camera.f);
  }
  const narrow = zoom(groundView(initialView()), 800, 600, 1e-8);
  near(groundPan(narrow, 800, 600, [0, 0], [0, 60]).ground.altitude - narrow.ground.altitude, 0.005 * DEG);
});

test('free transport is preserved, converting a rolled pole preserves forward, and overview restores the held view', () => {
  const nav = new Navigation();
  const initialCamera = nav.view.camera;
  nav.select('free');
  assert.equal(nav.view.camera, initialCamera);
  const before = nav.view;
  const a = [171, 82];
  const b = [260, 176];
  const next = nav.pan(before, 800, 600, a, b);
  assert.deepEqual(next, pan(before, 800, 600, a, b));
  vector(directionAt(next, viewport(next, 800, 600), ...b), directionAt(before, viewport(before, 800, 600), ...a));
  for (const f of [UP, [0, 0, -1], [0, 0.6, 0.8]]) {
    nav.select('free');
    const rolled = makeCamera(f, [1, 0, 0]);
    nav.replace({ ...nav.view, camera: rolled });
    nav.select('ground');
    upright(nav.view);
    vector(nav.view.camera.f, rolled.f);
    if (Math.abs(f[2]) === 1) vector(nav.view.camera.r, rolled.r);
  }
  const held = nav.view;
  nav.toggleOverview();
  assert.equal(nav.view.allSky, true);
  vector(nav.view.camera.u, NORTH);
  nav.select('free');
  nav.toggleOverview();
  assert.equal(nav.view.camera, held.camera);
  assert.equal(nav.view.fov, held.fov);
  assert.equal(nav.view.ground, undefined);
  nav.reset();
  assert.equal(nav.mode, 'free');
  nav.toggleOverview();
  nav.resumeManual(true);
  assert.equal(nav.view.allSky, false);
  vector(nav.view.camera.f, UP);
});

test('sensor owns roll through projection changes and preferred ground returns before the first manual drag', () => {
  const nav = new Navigation();
  const rolled = makeCamera([0, 0.6, 0.8], [1, 0, 0]);
  nav.point(rolled);
  assert.equal(nav.view.camera, rolled);
  nav.replace(changeProjection(nav.view, 'equal-area'));
  assert.equal(nav.view.camera, rolled);
  nav.select('free');
  nav.resumeManual();
  assert.equal(nav.view.camera, rolled);
  nav.select('ground');
  nav.point(rolled);
  const canvas = Object.assign(new EventTarget(), {
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 800, height: 600 }),
    setPointerCapture() {}, focus() {},
  });
  attachInteraction(canvas, {
    readView: () => nav.view, setView: value => nav.replace(value), pick() {}, reset() {}, allSky() {},
    manualNavigation: () => nav.resumeManual(),
    groundMode: () => nav.ground, panView: (...args) => nav.pan(...args),
  });
  function fire(type, props) { canvas.dispatchEvent(Object.assign(new Event(type, { cancelable: true }), props)); }
  fire('pointerdown', { button: 0, pointerId: 1, clientX: 222, clientY: 170 });
  fire('pointermove', { pointerId: 1, clientX: 282, clientY: 170 });
  upright(nav.view);
  const expectedAltitude = Math.asin(0.8);
  near(nav.view.ground.altitude, expectedAltitude);
  near(nav.view.ground.azimuth / DEG, 349);
  fire('pointerup', { pointerId: 1, clientX: 282, clientY: 170 });
  const current = nav.view;
  fire('wheel', { deltaY: -100, deltaMode: 0, clientX: 5, clientY: 5 });
  vector(nav.view.camera.f, current.camera.f);
  assert.ok(nav.view.fov < current.fov);
  fire('pointerdown', { button: 0, pointerId: 1, clientX: 200, clientY: 200 });
  fire('pointerdown', { button: 0, pointerId: 2, clientX: 240, clientY: 200 });
  fire('pointermove', { pointerId: 2, clientX: 291, clientY: 215 });
  const pinched = nav.view;
  upright(pinched);
  fire('pointerup', { pointerId: 2, clientX: 291, clientY: 215 });
  fire('pointermove', { pointerId: 1, clientX: 299, clientY: 220 });
  assert.equal(nav.view, pinched);
});

test('body and catalogue focus keep the desired direction and manual mode', () => {
  const nav = new Navigation();
  const target = [0.6, 0, 0.8];
  nav.focus(centreDirection(nav.view, target));
  vector(nav.view.camera.f, target);
  assert.ok(nav.view.ground);
  const body = { direction: NORTH, radius: 0.001 * DEG, sinRadius: Math.sin(0.001 * DEG) };
  nav.focus(focusBody(nav.view, body, true));
  near(nav.view.fov / DEG, 0.05);
  vector(nav.view.camera.f, NORTH);
  upright(nav.view);
});

test('variable cadence keeps the rate clock monotonic and camera motion independent of sampling', () => {
  const synthetic = createSyntheticSkyProvider();
  let calls = 0;
  const provider = { ...synthetic, sample(...args) { calls++; return synthetic.sample(...args); } };
  const sim = new Simulation(provider);
  near(UPDATE_MS, 1000 / 30);
  const nav = new Navigation();
  const camera = nav.view.camera;
  const observer = sim.observer;
  const start = sim.timeMs;
  sim.setRate(3600, 1000);
  for (const tick of [1040, 1090, 1350, 1600]) sim.advance(tick);
  assert.equal(sim.timeMs, start + 600 * 3600);
  assert.equal(nav.view.camera, camera);
  assert.equal(sim.observer, observer);
  sim.setRate(-3600, 1600);
  sim.advance(1800);
  assert.equal(sim.timeMs, start + 400 * 3600);
  sim.setRate(0, 1800);
  const sampled = calls;
  nav.point(camera);
  nav.resumeManual();
  nav.toggleOverview();
  sim.advance(2800);
  assert.equal(calls, sampled);
  sim.setTime(MAX_MS - 20);
  sim.setRate(3600, 3000);
  sim.advance(4000);
  assert.equal(sim.timeMs, MAX_MS);
  assert.equal(sim.rate, 0);
});
