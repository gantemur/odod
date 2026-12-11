import assert from 'node:assert/strict';
import test from 'node:test';
import { circle, clipLine, greatArc, pointOn, traceCurve } from '../src/geometry/curves.js';
import { projections } from '../src/geometry/projection.js';
import { cross, DEG, dot, EAST, fromHorizon, makeCamera, NORTH, scale, UP } from '../src/geometry/sphere.js';
import {
  allSkyView, changeProjection, directionAt, initialView, isVisible, MIN_FOV, pan,
  pixelOf, SKY_FIT, viewport, zoom,
} from '../src/geometry/view.js';
import { canvasSize, projectPoints, surfaceAt } from '../src/renderer.js';
import { horizon, knownDirections } from '../src/scene.js';

function near(a, b, tolerance = 1e-12) {
  assert.ok(Math.abs(a - b) <= tolerance, `${a} vs ${b}`);
}
function vector(a, b, tolerance = 1e-12) {
  assert.ok(a && b);
  near(Math.hypot(...a.map((x, i) => x - b[i])), 0, tolerance);
}

test('CSS pixels, projection scale and device backing sizes are separate', () => {
  const view = initialView();
  const port = viewport(view, 900, 500);
  vector(pixelOf(view, port, view.camera.f), [450, 250]);
  vector(directionAt(view, port, 450, 250), view.camera.f);
  const a = directionAt(view, port, 332, 74);
  vector(pixelOf(view, port, a), [332, 74]);
  near(dot(directionAt(view, port, 450, 0), view.camera.f), Math.cos(view.fov / 2));
  near(dot(directionAt(view, viewport(view, 320, 760), 0, 380), view.camera.f), Math.cos(view.fov / 2));
  assert.deepEqual(canvasSize(333.25, 201.4, 2), { width: 667, height: 403 });
  assert.deepEqual(canvasSize(333, 201, 4), { width: 833, height: 503 });
  assert.deepEqual(canvasSize(333, 201, 0.1), { width: 333, height: 201 });
  assert.deepEqual(canvasSize(333, 201, Infinity), { width: 333, height: 201 });
});

test('all-sky has west at right and fits the horizon in portrait and landscape', () => {
  const view = allSkyView();
  for (const [width, height] of [[900, 500], [340, 690]]) {
    const port = viewport(view, width, height);
    const radius = SKY_FIT * Math.min(width, height) / 2;
    vector(pixelOf(view, port, NORTH), [port.cx, port.cy - radius]);
    vector(pixelOf(view, port, EAST), [port.cx - radius, port.cy]);
    vector(pixelOf(view, port, UP), [port.cx, port.cy]);
    vector(directionAt(view, port, port.cx, port.cy - radius), NORTH);
    assert.equal(surfaceAt(view, port, port.cx - radius - 2, port.cy), 'outside');
    assert.equal(surfaceAt(view, port, port.cx - radius + 2, port.cy), 'sky');
    assert.equal(isVisible(view, port, fromHorizon(-5 * DEG, 0)), false);
    assert.equal(isVisible(view, port, NORTH), true);
    assert.ok(traceCurve(horizon, view, port).length > 0);
  }
});

test('visibility separates sky, ground, invalid projection rays and viewport', () => {
  const view = {
    ...initialView(), camera: makeCamera(NORTH, UP), projectionId: 'orthographic', fov: Math.PI,
  };
  const port = viewport(view, 800, 400);
  assert.equal(surfaceAt(view, port, 400, 120), 'sky');
  assert.equal(surfaceAt(view, port, 400, 280), 'ground');
  assert.equal(surfaceAt(view, port, 0, 0), 'outside');
  assert.equal(directionAt(view, port, 0, 0), null);
  const below = fromHorizon(-15 * DEG, 45 * DEG);
  assert.equal(isVisible(view, port, below), true);
  assert.equal(isVisible(view, port, below, true), false);
  assert.equal(isVisible(view, port, [0, -1, 0]), false);
  assert.equal(isVisible({ ...view, fov: MIN_FOV }, viewport({ ...view, fov: MIN_FOV }, 800, 400), EAST), false);
  assert.ok(projectPoints(knownDirections, view, port).every(p => p.object.direction[2] >= 0));
});

test('pan and wheel zoom keep a valid picked ray under the pointer', () => {
  const width = 700;
  const height = 420;
  const from = [500, 190];
  const to = [440, 248];
  const view = initialView();
  const direction = directionAt(view, viewport(view, width, height), ...from);
  const panned = pan(view, width, height, from, to);
  vector(directionAt(panned, viewport(panned, width, height), ...to), direction);
  const zoomed = zoom(panned, width, height, 0.63, to);
  vector(directionAt(zoomed, viewport(zoomed, width, height), ...to), direction);
  const ortho = { ...changeProjection(view, 'orthographic'), fov: Math.PI };
  assert.equal(directionAt(ortho, viewport(ortho, width, height), 0, 0), null);
  assert.equal(zoom(ortho, width, height, 0.92, [0, 0]).camera, ortho.camera);
  const fallback = pan(ortho, width, height, [0, 0], [10, 4]);
  assert.ok(fallback.camera.f.every(Number.isFinite));
  assert.ok(dot(fallback.camera.f, ortho.camera.f) < 1);
});

test('projection switches preserve centre and legal angular zoom and clamp wider fields', () => {
  const view = initialView();
  for (const id of Object.keys(projections)) {
    const switched = changeProjection(view, id);
    assert.equal(switched.camera, view.camera);
    assert.equal(switched.fov, view.fov);
  }
  const wide = zoom(view, 800, 600, 100);
  near(wide.fov, 340 * DEG);
  near(changeProjection(wide, 'gnomonic').fov, 170 * DEG);
  near(changeProjection(wide, 'orthographic').fov, 180 * DEG);
  assert.equal(zoom(view, 800, 600, 0.0001).fov, MIN_FOV);
  assert.equal(zoom(view, 800, 600, -1), view);
  assert.equal(changeProjection(view, 'invalid'), view);
  const sky = allSkyView();
  const skyPort = viewport(sky, 800, 600);
  const rotated = pan(sky, 800, 600, [410, 310], [411, 310]);
  assert.equal(rotated.allSky, false);
  near(viewport(rotated, 800, 600).scale, skyPort.scale);
});

test('12,000 successive rotations, zooms and switches retain a finite orthonormal camera', t => {
  let view = initialView();
  const ids = Object.keys(projections);
  let maxDefect = 0;
  for (let i = 0; i < 12000; i++) {
    if (i % 7 === 0) view = changeProjection(view, ids[(i / 7) % ids.length]);
    view = pan(view, 740, 490, [372, 249], [372 + 26 * Math.cos(i / 3), 249 + 19 * Math.sin(i / 5)]);
    if (i % 3 === 0) view = zoom(view, 740, 490, Math.exp(0.38 * Math.sin(i / 23)), [408, 222]);
    const { r, u, f } = view.camera;
    for (const v of [r, u, f]) assert.ok(v.every(Number.isFinite));
    assert.ok(view.fov >= MIN_FOV && Number.isFinite(view.fov));
    maxDefect = Math.max(maxDefect, Math.abs(dot(r, u)), Math.abs(dot(r, f)), Math.abs(dot(u, f)),
      ...[r, u, f].map(v => Math.abs(Math.hypot(...v) - 1)));
    vector(cross(r, u), scale(f, -1));
  }
  assert.ok(maxDefect < 2e-14);
  t.diagnostic(`maximum norm or orthogonality defect ${maxDefect.toExponential(9)}`);
});

test('rectangle clips a segment even with both ends outside', () => {
  assert.deepEqual(clipLine([-4, 2], [12, 2], 8, 4), [[0, 2], [8, 2]]);
  assert.equal(clipLine([-4, -2], [12, -2], 8, 4), null);
});

test('arc clipping recovers a viewport crossing and a front-cap crossing', () => {
  const view = { ...initialView(), camera: makeCamera(NORTH, UP), projectionId: 'gnomonic', fov: 50 * DEG };
  const port = viewport(view, 400, 400);
  const arc = greatArc(fromHorizon(0, -55 * DEG), fromHorizon(0, 55 * DEG));
  assert.ok(arc);
  assert.equal(isVisible(view, port, pointOn(arc, arc.start)), false);
  assert.equal(isVisible(view, port, pointOn(arc, arc.end)), false);
  const segments = traceCurve(arc, view, port);
  assert.ok(segments.length > 2);
  near(segments[0][0][0], 0);
  near(segments.at(-1)[1][0], 400);
  for (const line of segments) for (const [, y] of line) near(y, 200);

  const behindToBehind = circle([0, 0, 0], NORTH, EAST, -120 * DEG, 120 * DEG);
  assert.equal(pixelOf(view, port, pointOn(behindToBehind, behindToBehind.start)), null);
  assert.equal(pixelOf(view, port, pointOn(behindToBehind, behindToBehind.end)), null);
  assert.ok(traceCurve(behindToBehind, view, port).length > 2);
});

test('horizon clip recovers a crossing with two endpoints below the horizon', () => {
  const view = allSkyView();
  const port = viewport(view, 700, 700);
  const arc = circle([0, 0, 0], UP, NORTH, -105 * DEG, 105 * DEG);
  assert.ok(pointOn(arc, arc.start)[2] < 0 && pointOn(arc, arc.end)[2] < 0);
  const clipped = traceCurve(arc, view, port);
  assert.ok(clipped.length > 2);
  for (const line of clipped) for (const point of line) {
    assert.ok(directionAt(view, port, ...point)[2] >= -1e-12);
  }
});

test('open antipodes leave separate paths and orthographic rejects rear arcs', () => {
  const wide = { ...initialView(), camera: makeCamera(NORTH, UP), fov: 340 * DEG };
  const arc = circle([0, 0, 0], NORTH, EAST, 150 * DEG, 210 * DEG);
  for (const id of ['stereographic', 'equidistant', 'equal-area']) {
    const view = { ...wide, projectionId: id };
    const port = viewport(view, 960, 480);
    const lines = traceCurve(arc, view, port);
    assert.ok(lines.some(([a]) => a[0] < port.cx), id);
    assert.ok(lines.some(([a]) => a[0] > port.cx), id);
    assert.ok(lines.every(([a, b]) => (a[0] - port.cx) * (b[0] - port.cx) > 0), id);
  }
  const ortho = { ...wide, projectionId: 'orthographic', fov: Math.PI };
  assert.deepEqual(traceCurve(arc, ortho, viewport(ortho, 960, 480)), []);
  assert.equal(greatArc(EAST, [-1, 0, 0]), null);
});

test('a rotated camera still rejects its exact antipode', () => {
  const view = { ...initialView(), camera: makeCamera([1.25, -2.6, 0.8], UP) };
  const port = viewport(view, 800, 600);
  assert.equal(pixelOf(view, port, scale(view.camera.f, -1)), null);
});
