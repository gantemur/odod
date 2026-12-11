import assert from 'node:assert/strict';
import test from 'node:test';
import { rasterRegion, rasterizeBody } from '../src/body-renderer.js';
import {
  bodyProjection, bodyVisibility, coversRay, DARK_DISC, LIT_DISC, markerUnoccluded,
  OUTSIDE_DISC, prepareBodies, shadeRay, UNSHADED_DISC,
} from '../src/geometry/bodies.js';
import { projections, stereographicRay } from '../src/geometry/projection.js';
import { add, cross, DEG, dot, EAST, fromHorizon, makeCamera, NORTH, scale, unit, UP } from '../src/geometry/sphere.js';
import {
  allSkyView, directionAt, focusBody, formatAngle, initialView, MIN_FOV, pan, pixelOf, viewport, zoom,
} from '../src/geometry/view.js';
import { createSyntheticProvider, DAY_MS, START_MS, toJulianUT } from '../src/provider.js';
import { pickPoint } from '../src/renderer.js';
import { DEFAULT_OBSERVER, Simulation } from '../src/simulation.js';

const prep = (overrides = {}) => prepareBodies([{ id: 'fixture', direction: UP, angularRadiusDeg: 5, ...overrides }])[0];
const separation = (a, b) => Math.atan2(Math.hypot(...cross(a, b)), dot(a, b));
const angleView = (projectionId, camera, fov) => ({ ...initialView(), projectionId, camera, fov });
function near(a, b, limit = 1e-12) {
  assert.ok(Math.abs(a - b) <= limit, `${a} vs ${b}`);
}

test('body validation covers disjoint IDs, unit tangents, optional fields and depth order', () => {
  const base = { id: 'b', direction: UP, angularRadiusDeg: 0.25 };
  const body = prep({ phaseAngleDeg: 60, illuminatedFraction: 0.75, brightLimb: EAST, magnitude: null });
  assert.equal(body.illuminatedFraction, 0.75);
  assert.equal(body.magnitude, null);
  assert.equal(body.distance, null);
  const absent = prep();
  assert.equal(absent.phaseAngleDeg, null);
  assert.equal(absent.illuminatedFraction, null);
  assert.equal(absent.brightLimb, null);
  assert.deepEqual(prepareBodies([
    { ...base, id: 'near', distance: 1 }, { ...base, id: 'unknown' }, { ...base, id: 'far', distance: 2 },
  ]).map(b => b.id), ['unknown', 'far', 'near']);

  for (const override of [
    { id: 4 }, { id: '' }, { direction: [0, 0, 2] }, { direction: [NaN, 0, 0] },
    { angularRadiusDeg: null }, { angularRadiusDeg: 0 }, { angularRadiusDeg: 90 },
    { phaseAngleDeg: -0.1 }, { phaseAngleDeg: 181 }, { illuminatedFraction: 2 }, { magnitude: Infinity },
    { brightLimb: UP }, { brightLimb: [0, 0, 0] }, { distance: 0 }, { distance: -2 },
    { phaseAngleDeg: 60, illuminatedFraction: 0.11 }, { selfLuminous: true, phaseAngleDeg: 0 },
  ]) assert.throws(() => prep(override), RangeError);
  assert.throws(() => prepareBodies([base, base]), RangeError);
  assert.throws(() => prepareBodies([base], new Set(['b'])), RangeError);
});

test('mock body identity and tangent persist through consistent time and observer transforms', () => {
  const provider = createSyntheticProvider(22);
  const out = new Float64Array(66);
  const start = provider.sample(toJulianUT(START_MS), DEFAULT_OBSERVER, out).bodies;
  assert.equal(start.length, 3);
  assert.equal(start[0].angularRadiusDeg, 0.25);
  assert.ok(start[0].direction[2] > 0.5);
  assert.equal(start[0].selfLuminous, true);
  assert.equal(start[0].phaseAngleDeg, null);
  assert.equal(start[0].brightLimb, null);
  for (const observer of [{ latDeg: -90, lonDeg: 180, heightM: 0 }, { latDeg: 90, lonDeg: 81, heightM: 900 }]) {
    const next = provider.sample(toJulianUT(START_MS + DAY_MS / 2), observer, out).bodies;
    assert.deepEqual(next.map(b => b.id), start.map(b => b.id));
    for (let i = 0; i < next.length; i++) {
      const body = next[i];
      assert.equal(body.magnitude, null);
      const [east, north, up] = start[i].direction;
      const longitude = (observer.lonDeg + 144) * DEG;
      const radial = up * Math.cos(longitude) + east * Math.sin(longitude);
      const expected = [
        east * Math.cos(longitude) - up * Math.sin(longitude),
        -Math.sign(observer.latDeg) * radial,
        Math.sign(observer.latDeg) * north,
      ];
      near(separation(body.direction, expected), 0);
      near(Math.hypot(...body.direction), 1);
      if (body.brightLimb) {
        near(dot(body.brightLimb, body.direction), 0);
        near(Math.hypot(...body.brightLimb), 1);
        assert.notEqual(body.phaseAngleDeg, start[i].phaseAngleDeg);
      }
    }
  }
});

test('finite-distance parallel-light shading separates full, quarter, new, crescent and gibbous', () => {
  const p = fraction => [Math.sin(8 * DEG * fraction), 0, Math.cos(8 * DEG * fraction)];
  const phase = phaseAngleDeg => prep({ angularRadiusDeg: 8, phaseAngleDeg, brightLimb: EAST });
  assert.equal(shadeRay(phase(0), p(-0.95)), LIT_DISC);
  assert.equal(shadeRay(phase(180), p(0.95)), DARK_DISC);
  assert.equal(shadeRay(phase(90), p(-0.5)), DARK_DISC);
  assert.equal(shadeRay(phase(90), p(0.5)), LIT_DISC);
  assert.equal(shadeRay(phase(122), p(0)), DARK_DISC);
  assert.equal(shadeRay(phase(122), p(0.9)), LIT_DISC);
  assert.equal(shadeRay(phase(59), p(0)), LIT_DISC);
  assert.equal(shadeRay(phase(59), p(-0.95)), DARK_DISC);
  assert.equal(shadeRay(phase(59), p(1.02)), OUTSIDE_DISC);
  assert.equal(shadeRay(prep({ selfLuminous: true }), UP), LIT_DISC);
  assert.equal(shadeRay(prep({ phaseAngleDeg: 90 }), UP), UNSHADED_DISC);
  assert.equal(shadeRay(prep({ phaseAngleDeg: 0 }), UP), LIT_DISC);
  assert.equal(shadeRay(prep({ phaseAngleDeg: 180 }), UP), DARK_DISC);
  assert.equal(shadeRay(prep({ illuminatedFraction: 0 }), UP), UNSHADED_DISC);
});

test('phase agrees with independently reconstructed surface normals at three radii', t => {
  let comparisons = 0;
  let smallestMargin = 1;
  const direction = fromHorizon(55 * DEG, 47 * DEG);
  const tangent = unit(cross(UP, direction));
  const other = cross(direction, tangent);
  for (const angularRadiusDeg of [0.00001, 0.25, 20]) {
    for (const phaseAngleDeg of [0, 34, 90, 126, 180]) {
      const b = prep({ direction, angularRadiusDeg, phaseAngleDeg, brightLimb: tangent });
      const light = add(scale(direction, -Math.cos(phaseAngleDeg * DEG)), scale(tangent, Math.sin(phaseAngleDeg * DEG)));
      for (let i = 1; i < 48; i++) {
        for (let j = 0; j < 63; j++) {
          const theta = angularRadiusDeg * DEG * i / 48;
          const phi = (j + 0.37) * 2 * Math.PI / 63;
          const bearing = add(scale(tangent, Math.cos(phi)), scale(other, Math.sin(phi)));
          const q = add(scale(direction, Math.cos(theta)), scale(bearing, Math.sin(theta)));
          const radius = Math.sin(angularRadiusDeg * DEG);
          const tNear = Math.cos(theta) - Math.sqrt(radius ** 2 - Math.sin(theta) ** 2);
          const normal = scale(add(scale(q, tNear), scale(direction, -1)), 1 / radius);
          const lightDot = dot(normal, light);
          smallestMargin = Math.min(smallestMargin, Math.abs(lightDot));
          assert.equal(shadeRay(b, q), lightDot >= 0 ? LIT_DISC : DARK_DISC);
          comparisons++;
        }
      }
    }
  }
  t.diagnostic(`${comparisons} phase rays agreed; smallest oracle |normal·light| ${smallestMargin.toExponential(6)}`);
});

test('all projections preserve known disc diameters and bright-limb orientation under roll', () => {
  const radius = 2 * DEG;
  const rolls = [0, 71, 155];
  const laws = [Math.tan(radius), 2 * Math.tan(radius / 2), radius,
    Math.sin(radius), 2 * Math.sin(radius / 2)];
  for (const [i, id] of Object.keys(projections).entries()) {
    const body = prep({ angularRadiusDeg: 2, phaseAngleDeg: 90, brightLimb: EAST });
    for (const roll of rolls) {
      const camera = makeCamera(UP, [Math.sin(roll * DEG), Math.cos(roll * DEG), 0]);
      const view = angleView(id, camera, 38 * DEG);
      const port = viewport(view, 500, 300);
      const q = sign => [sign * Math.sin(radius), 0, Math.cos(radius)];
      const points = [-1, 1].map(sign => pixelOf(view, port, q(sign)));
      near(Math.hypot(points[0][0] - points[1][0], points[0][1] - points[1][1]), 2 * laws[i] * port.scale, 5e-12);
      const projected = pixelOf(view, port, [Math.sin(radius / 2), 0, Math.cos(radius / 2)]);
      const ray = directionAt(view, port, ...projected);
      assert.equal(shadeRay(body, ray), LIT_DISC);
      const offAxis = angleView(id, makeCamera(fromHorizon(70 * DEG, 45 * DEG), EAST), 90 * DEG);
      const offPort = viewport(offAxis, 500, 300);
      const bright = pixelOf(offAxis, offPort, [Math.sin(radius / 2), 0, Math.cos(radius / 2)]);
      const dark = pixelOf(offAxis, offPort, [-Math.sin(radius / 2), 0, Math.cos(radius / 2)]);
      assert.equal(shadeRay(body, directionAt(offAxis, offPort, ...bright)), LIT_DISC);
      assert.equal(shadeRay(body, directionAt(offAxis, offPort, ...dark)), DARK_DISC);
    }
  }
});

test('bounds enclose independent angular support across horizons, limbs and open antipodes', t => {
  const front = makeCamera(fromHorizon(31 * DEG, 355 * DEG), EAST);
  const horizon = makeCamera(NORTH, UP);
  const fixtures = [
    [front, front.f, 11],
    [front, fromHorizon(26 * DEG, 39 * DEG), 6],
    [front, fromHorizon(-3 * DEG, 5 * DEG), 8],
    [horizon, fromHorizon(2 * DEG, 90 * DEG), 18],
    [horizon, [0, -1, 0], 24],
    [makeCamera(UP, EAST), UP, 65],
  ];
  let checked = 0;
  let visible = 0;
  for (const id of Object.keys(projections)) {
    for (const [camera, direction, angularRadiusDeg] of fixtures) {
      const cap = { gnomonic: 165, orthographic: 180 }[id] ?? 340;
      const view = angleView(id, camera, cap * DEG);
      const port = viewport(view, 197, 112);
      const body = prep({ direction, angularRadiusDeg });
      const bounds = bodyProjection(body, view, port);
      for (let y = 0.23; y < port.height; y += 2.09) {
        for (let x = 0.61; x < port.width; x += 2.11) {
          const q = directionAt(view, port, x, y);
          if (!q) continue;
          const expected = q[2] >= 0 && separation(q, direction) <= angularRadiusDeg * DEG;
          assert.equal(coversRay(body, q), expected);
          if (expected) {
            assert.ok(bounds && x >= bounds.left && x <= bounds.right && y >= bounds.top && y <= bounds.bottom,
              `Missing visible cap ray ${id}, ${angularRadiusDeg}°, ${x}, ${y}`);
            visible++;
          }
          checked++;
        }
      }
    }
  }
  t.diagnostic(`${checked} valid pixel rays checked; ${visible} cap hits all inside conservative bounds`);
});

test('visibility handles offscreen centre, a horizon straddle, and a disc covering the viewport', () => {
  const view = angleView('gnomonic', makeCamera(NORTH, UP), 12 * DEG);
  const port = viewport(view, 500, 500);
  const off = prep({ direction: fromHorizon(2 * DEG, 8 * DEG), angularRadiusDeg: 4 });
  assert.ok(pixelOf(view, port, off.direction)[0] > port.width);
  assert.equal(bodyVisibility(off, view, port), 'partial');
  const fringe = prep({ direction: fromHorizon(-1 * DEG, 0), angularRadiusDeg: 2 });
  assert.equal(bodyVisibility(fringe, view, port), 'partial');
  assert.equal(shadeRay(fringe, NORTH), UNSHADED_DISC);
  assert.equal(shadeRay(fringe, fringe.direction), OUTSIDE_DISC);
  const invisible = prep({ direction: fromHorizon(-4 * DEG, 0), angularRadiusDeg: 2 });
  assert.equal(bodyVisibility(invisible, view, port), 'below');
  assert.equal(bodyVisibility(prep({ direction: fromHorizon(5 * DEG, 70 * DEG) }), view, port), 'outside');
  const camera = makeCamera(UP, NORTH);
  const narrow = angleView('stereographic', camera, 3 * DEG);
  const big = prep({ angularRadiusDeg: 50 });
  assert.equal(bodyVisibility(big, narrow, viewport(narrow, 700, 500)), 'partial');
  const far = prep({ direction: [0, -1, 0], angularRadiusDeg: 25 });
  const wide = angleView('equidistant', makeCamera(NORTH, UP), 340 * DEG);
  const panorama = viewport(wide, 940, 460);
  assert.equal(bodyVisibility(far, wide, panorama), 'partial');
  assert.equal(directionAt(wide, panorama, panorama.cx, panorama.cy)[1], 1);
  assert.equal(coversRay(far, directionAt(wide, panorama, panorama.cx, panorama.cy)), false);
});

test('local raster antialiases a resolved limb and limits the work for a wide-field marker', t => {
  const camera = makeCamera(UP, NORTH);
  const view = angleView('gnomonic', camera, 22 * DEG);
  const port = viewport(view, 330, 280);
  const body = prep({ angularRadiusDeg: 3, phaseAngleDeg: 90, brightLimb: EAST });
  const bounds = bodyProjection(body, view, port);
  assert.equal(bounds.marker, false);
  let maxError = 0;
  for (const dpr of [1, 2.5]) {
    const region = rasterRegion(bounds, port, port.width * dpr, port.height * dpr);
    const pixels = new Uint8ClampedArray(region.w * region.h * 4);
    rasterizeBody(bounds.inView, view, port, region, new Int8Array(region.w * region.h), pixels, region.w);
    let alphaArea = 0;
    let edgeSamples = 0;
    for (let i = 3; i < pixels.length; i += 4) {
      alphaArea += pixels[i] / 255;
      if (pixels[i] > 0 && pixels[i] < 255) edgeSamples++;
    }
    const projectedArea = Math.PI * (port.scale * Math.tan(body.radius)) ** 2;
    const actual = alphaArea * (region.width * region.height) / (region.w * region.h);
    maxError = Math.max(maxError, Math.abs(actual / projectedArea - 1));
    assert.ok(edgeSamples > 0);
  }
  assert.ok(maxError < 0.006);
  t.diagnostic(`maximum relative silhouette area sampling error ${(100 * maxError).toFixed(4)}%`);

  const wide = angleView('stereographic', camera, 110 * DEG);
  const widePort = viewport(wide, 902, 530);
  const tiny = prep({ angularRadiusDeg: 0.06 });
  const small = bodyProjection(tiny, wide, widePort);
  const work = rasterRegion(small, widePort, 2255, 1325);
  assert.equal(small.marker, true);
  assert.ok(work.w * work.h < 100);
  const q = directionAt(wide, widePort, widePort.cx + 4, widePort.cy);
  assert.equal(coversRay(tiny, q), false);
});

test('overlapping discs pick nearer opaque surfaces and star and enlarged-marker hits stay distinct', () => {
  const view = angleView('gnomonic', makeCamera(UP, NORTH), 60 * DEG);
  const port = viewport(view, 600, 400);
  const near = { id: 'near', angularRadiusDeg: 1, direction: UP, distance: 1, phaseAngleDeg: 180 };
  const far = { ...near, id: 'far', distance: 2, angularRadiusDeg: 2, phaseAngleDeg: 0 };
  const marker = { ...near, id: 'marker', distance: 3, angularRadiusDeg: 0.05 };
  const catalogue = [{ id: 'star', magnitude: 1 }, { id: 'other', magnitude: 1 }];
  const directions = Float64Array.from([...UP, ...unit(add(UP, scale(EAST, 0.05)))]);
  const bodies = prepareBodies([near, marker, far]);
  assert.equal(markerUnoccluded(bodies, 0), false);
  const scene = { catalogue, directions, bodies };
  assert.equal(pickPoint(scene, view, port, port.cx, port.cy), 'near');
  const p = pixelOf(view, port, unit(add(UP, scale(EAST, 0.026))));
  assert.equal(pickPoint(scene, view, port, ...p), 'far');
  const exposed = pixelOf(view, port, directions.subarray(3, 6));
  assert.equal(pickPoint(scene, view, port, ...exposed), 'other');
  assert.equal(pickPoint({ catalogue, directions }, view, port, port.cx, port.cy), 'star');
  const lone = prepareBodies([marker]);
  assert.equal(pickPoint({ catalogue: [], directions: new Float64Array(), bodies: lone },
    view, port, port.cx + 4, port.cy), 'marker');
  assert.equal(coversRay(lone[0], directionAt(view, port, port.cx + 4, port.cy)), false);
});

test('selected body retains its ID across location, clock and view updates and distinguishes below from partial', () => {
  const sim = new Simulation(createSyntheticProvider(24));
  sim.select('B-A');
  const initial = initialView();
  assert.equal(sim.selection(initial, viewport(initial, 900, 550)).kind, 'body');
  assert.equal(sim.selection(initial, viewport(initial, 900, 550)).status, 'visible');
  sim.setObserver({ ...DEFAULT_OBSERVER, lonDeg: 180 }, 0);
  assert.equal(sim.selection(initial, viewport(initial, 900, 550)).status, 'below');
  const before = sim.bodyIndex.get('B-A').direction;
  sim.setTime(START_MS + DAY_MS);
  assert.equal(sim.selected, 'B-A');
  assert.ok(separation(before, sim.bodyIndex.get('B-A').direction) > 0.5);
  sim.setObserver(DEFAULT_OBSERVER, 0);
  sim.setTime(START_MS);
  const body = sim.bodyIndex.get('B-A');
  const narrow = focusBody(initial, body, true);
  near(separation(narrow.camera.f, body.direction), 0);
  assert.ok(narrow.fov < DEG);
  assert.equal(sim.selection(narrow, viewport(narrow, 860, 490)).status, 'visible');
  const tooNarrow = { ...narrow, fov: MIN_FOV };
  assert.equal(sim.selection(tooNarrow, viewport(tooNarrow, 860, 490)).status, 'partial');
});

test('narrow projection round trips, anchor pan and zoom, and all-sky transitions retain a proper frame', () => {
  assert.equal(formatAngle(MIN_FOV), '3′');
  assert.equal(formatAngle(2.1 * DEG / 3600), '2.1″');
  assert.equal(formatAngle(0.024 * DEG), '1.44′');
  const body = prep({ angularRadiusDeg: 0.005 });
  const sky = allSkyView();
  assert.equal(focusBody(sky, prep({ direction: [0, 0, -1] }), true), sky);
  const centered = focusBody(sky, body, true);
  assert.equal(centered.allSky, false);
  assert.equal(centered.fov, MIN_FOV);
  assert.deepEqual(centered.camera.r, sky.camera.r);

  const width = 671;
  const height = 393;
  for (const id of Object.keys(projections)) {
    const view = angleView(id, makeCamera(fromHorizon(21 * DEG, 131 * DEG), EAST), 0.16 * DEG);
    const port = viewport(view, width, height);
    const anchor = [311, 249];
    const ray = directionAt(view, port, ...anchor);
    const point = pixelOf(view, port, ray);
    near(Math.hypot(point[0] - anchor[0], point[1] - anchor[1]), 0, 2e-9);
    const b = [351, 256];
    const panned = pan(view, width, height, anchor, b);
    const zoomed = zoom(panned, width, height, 0.12, b);
    assert.equal(zoomed.fov, MIN_FOV);
    near(separation(directionAt(zoomed, viewport(zoomed, width, height), ...b), ray), 0);
    near(dot(cross(zoomed.camera.r, zoomed.camera.u), zoomed.camera.f), -1);
  }
});

test('rational stereographic rays match the angular inverse and remain finite near the antipode', () => {
  const out = new Float64Array(3);
  for (const rho of [0, 1e-15, 0.001, 0.25, 2, 10, 2000]) {
    const theta = 2 * Math.atan(rho / 2);
    for (let i = 0; i < 64; i++) {
      const bearing = i * Math.PI / 32;
      const x = Math.cos(bearing);
      const y = Math.sin(bearing);
      assert.equal(stereographicRay(rho * x, rho * y, out), out);
      near(separation(out, [Math.sin(theta) * x, Math.sin(theta) * y, Math.cos(theta)]), 0, 4e-16);
      near(Math.hypot(...out), 1, 5e-16);
    }
  }
  assert.equal(stereographicRay(1e200, 0, out), out);
  near(out[0] / 4e-200, 1);
  assert.equal(out[2], -1);
  assert.equal(stereographicRay(Infinity, 0, out), null);
  assert.equal(stereographicRay(NaN, 0, out), null);
});
