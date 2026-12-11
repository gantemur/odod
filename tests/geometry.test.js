import assert from 'node:assert/strict';
import test from 'node:test';
import {
  cross, DEG, dot, EAST, fromHorizon, fromView, makeCamera, NORTH, scale, TAU,
  toHorizon, toView, transport, UP,
} from '../src/geometry/sphere.js';
import { angleAt, LIMB_TOLERANCE, project, projections, radiusAt, unproject } from '../src/geometry/projection.js';
import { syntheticScene } from '../src/scene.js';

const vectorError = (actual, expected) => Math.hypot(...actual.map((x, i) => x - expected[i]));
function near(actual, expected, tolerance = 1e-13) {
  assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} vs ${expected}`);
}
function vector(actual, expected, tolerance = 1e-13) {
  assert.ok(actual);
  assert.ok(vectorError(actual, expected) <= tolerance, `${actual} vs ${expected}`);
}

test('ENU cardinals, elevations, negative azimuth and an oblique direction', () => {
  for (const [angle, expected] of [[0, NORTH], [90, EAST], [180, [0, -1, 0]], [270, [-1, 0, 0]]]) {
    vector(fromHorizon(0, angle * DEG), expected);
    near(toHorizon(expected).azimuth, angle * DEG);
  }
  vector(fromHorizon(30 * DEG, 60 * DEG), [3 / 4, Math.sqrt(3) / 4, 1 / 2]);
  vector(fromHorizon(-30 * DEG, -60 * DEG), [-3 / 4, Math.sqrt(3) / 4, -1 / 2]);
  const converted = toHorizon([-3 / 4, Math.sqrt(3) / 4, -1 / 2]);
  near(converted.altitude, -30 * DEG);
  near(converted.azimuth, 300 * DEG);
  vector(fromHorizon(Math.PI / 2, 1), UP, 0);
  vector(fromHorizon(-Math.PI / 2, 2), [0, 0, -1], 0);
  assert.deepEqual(toHorizon(UP), { altitude: Math.PI / 2, azimuth: null });
  assert.deepEqual(toHorizon([0, 0, -1]), { altitude: -Math.PI / 2, azimuth: null });
  assert.equal(fromHorizon(Math.PI, 0), null);
  assert.equal(fromHorizon(0, Infinity), null);
  assert.equal(toHorizon([0, 0, 0]), null);
});

test('camera is right-handed with minus-forward, including the inside zenith chart', () => {
  const horizon = makeCamera(NORTH, UP);
  vector(horizon.r, EAST);
  vector(cross(horizon.r, horizon.u), scale(horizon.f, -1));
  const zenith = makeCamera(UP, NORTH);
  vector(zenith.r, [-1, 0, 0]);
  vector(toView(zenith, EAST), [-1, 0, 0]);
  vector(toView(zenith, NORTH), [0, 1, 0]);
  const tilted = makeCamera([1, 2, 3], [-0.3, -0.4, 1]);
  const known = fromHorizon(-25 * DEG, 102 * DEG);
  vector(fromView(tilted, toView(tilted, known)), known);
  vector(fromView(horizon, [1, 0, 0]), EAST);
  assert.equal(makeCamera(UP, UP), null);
});

test('camera transport follows a proper rotation through zenith and through an exact half turn', () => {
  let camera = makeCamera([0, Math.sin(0.02), Math.cos(0.02)], UP);
  const original = camera;
  camera = transport(camera, original.f, UP);
  camera = transport(camera, UP, [0, -Math.sin(0.02), Math.cos(0.02)]);
  vector(camera.f, [0, -Math.sin(0.02), Math.cos(0.02)]);
  assert.ok(dot(camera.u, original.u) > 0.99);
  assert.ok(dot(camera.r, original.r) > 0.99);
  const half = transport(original, original.f, scale(original.f, -1));
  vector(half.f, scale(original.f, -1));
  vector(cross(half.r, half.u), scale(half.f, -1));
});

const fixtures = [
  [15, [0.2679491924311227, 0.2633049951747917, 0.2617993877991494, 0.2588190451025208, 0.2610523844401032]],
  [30, [1 / Math.sqrt(3), 4 - 2 * Math.sqrt(3), Math.PI / 6, 0.5, Math.sqrt(2 - Math.sqrt(3))]],
  [45, [1, 2 * (Math.sqrt(2) - 1), Math.PI / 4, Math.SQRT1_2, Math.sqrt(2 - Math.SQRT2)]],
  [60, [Math.sqrt(3), 2 / Math.sqrt(3), Math.PI / 3, Math.sqrt(3) / 2, 1]],
  [75, [3.732050807568877, 1.5346539759579208, 1.3089969389957472, 0.9659258262890683, 1.2175228580174413]],
  [120, [null, 2 * Math.sqrt(3), 2 * Math.PI / 3, null, Math.sqrt(3)]],
  [150, [null, 4 + 2 * Math.sqrt(3), 5 * Math.PI / 6, null, Math.sqrt(2 + Math.sqrt(3))]],
];
const entries = Object.entries(projections);

for (const [index, [id, projection]] of entries.entries()) {
  test(`${id} matches independent radii and a known off-axis bearing`, () => {
    for (const [degrees, expected] of fixtures) {
      const radius = expected[index];
      const theta = degrees * DEG;
      const direction = [-0.6 * Math.sin(theta), 0.8 * Math.sin(theta), Math.cos(theta)];
      if (radius === null) {
        assert.equal(project(projection, direction), null);
        assert.equal(radiusAt(projection, theta), null);
      } else {
        near(radiusAt(projection, theta), radius);
        near(angleAt(projection, radius), theta);
        vector(project(projection, direction), [-0.6 * radius, 0.8 * radius]);
        vector(unproject(projection, [-0.6 * radius, 0.8 * radius]), direction);
      }
    }
  });

  test(`${id} centre, antipode, invalid inputs and finite near-centre coordinates`, () => {
    assert.deepEqual(project(projection, [0, 0, 1]), [0, 0]);
    assert.deepEqual(unproject(projection, [0, 0]), [0, 0, 1]);
    for (const invalid of [[0, 0, -1], [0, 0, 0], [0, NaN, 0], [Infinity, 0, 1]]) {
      assert.equal(project(projection, invalid), null);
    }
    assert.equal(unproject(projection, [NaN, 0]), null);
    assert.equal(unproject(projection, [0, Infinity]), null);
    assert.equal(angleAt(projection, -1), null);
    assert.equal(radiusAt(projection, NaN), null);
    const centre = [1e-14, -1e-14, 1];
    vector(project(projection, centre), centre.slice(0, 2), 1e-26);
    vector(unproject(projection, centre.slice(0, 2)), centre, 1e-26);
  });

  test(`${id} seeded interior round trips`, t => {
    let maximum = 0;
    let count = 0;
    const camera = makeCamera([1, 2, 3], UP);
    for (const object of syntheticScene(8192, 712311).slice(5)) {
      const direction = object.direction;
      const view = toView(camera, direction);
      const theta = Math.atan2(Math.hypot(view[0], view[1]), view[2]);
      if (theta > projection.limit - 0.01) continue;
      const restored = fromView(camera, unproject(projection, project(projection, view)));
      maximum = Math.max(maximum, vectorError(restored, direction));
      count++;
    }
    assert.ok(count > 3800);
    assert.ok(maximum <= 1e-10, `maximum vector error ${maximum}`);
    t.diagnostic(`${count} unit vectors, maximum Euclidean error ${maximum.toExponential(9)}`);
  });
}

test('gnomonic rejects the limb and rear, with a stable positive grazing inverse', () => {
  const p = projections.gnomonic;
  assert.equal(project(p, [1, 0, 0]), null);
  assert.equal(project(p, [1, 0, -1e-14]), null);
  assert.equal(radiusAt(p, Math.PI / 2), null);
  vector(project(p, [1, 0, 1e-15]), [1e15, 0], 0.2);
  const nearLimb = unproject(p, [1e150, 0]);
  assert.ok(nearLimb[2] > 0);
  near(nearLimb[2] / 1e-150, 1);
});

test('orthographic includes its limb and tolerates only roundoff beyond it', () => {
  const p = projections.orthographic;
  assert.deepEqual(project(p, [1, 0, 0]), [1, 0]);
  assert.deepEqual(unproject(p, [1, 0]), [1, 0, 0]);
  assert.deepEqual(unproject(p, [1 + LIMB_TOLERANCE / 2, 0]), [1, 0, 0]);
  assert.equal(unproject(p, [1 + 2 * LIMB_TOLERANCE, 0]), null);
  assert.ok(project(p, [1, 0, -LIMB_TOLERANCE / 2]));
  assert.equal(project(p, [1, 0, -2 * LIMB_TOLERANCE]), null);
  assert.equal(radiusAt(p, Math.PI / 2 + 1e-10), null);
  const z = 1e-5;
  vector(unproject(p, project(p, [Math.sqrt(1 - z * z), 0, z])),
    [Math.sqrt(1 - z * z), 0, z], 2e-11);
});

test('open antipodal projections preserve approach bearing and exclude endpoint radii', () => {
  for (const id of ['stereographic', 'equidistant', 'equal-area']) {
    const p = projections[id];
    assert.equal(radiusAt(p, Math.PI), null);
    assert.equal(angleAt(p, p.radiusLimit), null);
    const approach = [6e-10, -8e-10, -1];
    const image = project(p, approach);
    const restored = unproject(p, image);
    assert.ok(restored[0] > 0 && restored[1] < 0 && restored[2] < 0);
    near(Math.atan2(restored[1], restored[0]), Math.atan2(approach[1], approach[0]));
    vector(restored, approach, id === 'equal-area' ? 8e-8 : 1e-14);
  }
  for (const azimuth of Array.from({ length: 256 }, (_, i) => i * TAU / 256)) {
    for (const id of ['equidistant', 'equal-area']) {
      const p = projections[id];
      const image = project(p, [1e-14 * Math.cos(azimuth), 1e-14 * Math.sin(azimuth), -1]);
      assert.ok(unproject(p, image), `${id} bearing ${azimuth}`);
    }
  }
});

test('synthetic samples are deterministic, unit length, evenly spread and identified', () => {
  const a = syntheticScene(10000, 733);
  assert.deepEqual(a, syntheticScene(10000, 733));
  assert.equal(new Set(a.map(s => s.id)).size, a.length);
  const zBins = Array(10).fill(0);
  const azimuthBins = Array(10).fill(0);
  for (const { direction, magnitude } of a.slice(5)) {
    near(Math.hypot(...direction), 1);
    const { azimuth } = toHorizon(direction);
    zBins[Math.min(9, Math.floor((direction[2] + 1) * 5))]++;
    azimuthBins[Math.floor(azimuth / TAU * 10)]++;
    assert.ok(magnitude >= 0.3 && magnitude <= 6.5);
  }
  for (const count of [...zBins, ...azimuthBins]) assert.ok(count >= 890 && count <= 1110, count);
  vector(a.find(s => s.id === 'D-Z').direction, UP, 0);
});
