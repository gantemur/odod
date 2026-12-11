import assert from 'node:assert/strict';
import test from 'node:test';
import { BackgroundRays } from '../src/background.js';
import { projections } from '../src/geometry/projection.js';
import { fromHorizon, DEG, makeCamera, NORTH, UP } from '../src/geometry/sphere.js';
import { allSkyView, directionAt, initialView, viewport, zoom } from '../src/geometry/view.js';
import { canvasSize, surfaceAt } from '../src/renderer.js';

function referenceColour(view, direction, x, y, width, height) {
  if (!direction || (view.allSky && direction[2] < 0)) return [7, 15, 23, 255];
  if (direction[2] < 0) {
    const light = 1 + direction[2];
    return [11 + 5 * light, 22 + 8 * light, 29 + 9 * light, 255];
  }
  const haze = (1 - direction[2]) ** 2;
  const glow = Math.max(0, 1 - Math.hypot(x / width - 0.61, y / height - 0.37));
  return [8 + 12 * haze + 4 * glow, 22 + 22 * haze + 6 * glow, 36 + 27 * haze + 12 * glow, 255];
}

function compare(cache, view, port) {
  const { width, height } = cache;
  const rgba = new Uint8ClampedArray(width * height * 4);
  cache.fill(view, rgba);
  const labels = new Set();
  let horizon = 0;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const px = (x + 0.5) * port.width / width;
      const py = (y + 0.5) * port.height / height;
      const sample = directionAt(view, port, px, py);
      const index = y * width + x;
      assert.equal(Boolean(cache.valid[index]), Boolean(sample));
      const offset = index * 3;
      const [a, b, c] = cache.rays.subarray(offset, offset + 3);
      const actualZ = a * view.camera.r[2] + b * view.camera.u[2] + c * view.camera.f[2];
      const classified = !cache.valid[index] || (view.allSky && actualZ < 0) ? 'outside'
        : actualZ < 0 ? 'ground' : 'sky';

      if (sample && Math.abs(sample[2]) <= 8 * Number.EPSILON) horizon++;
      assert.equal(classified, surfaceAt(view, port, px, py), `sample ${x}, ${y}`);
      const expected = new Uint8ClampedArray(referenceColour(view, sample, x, y, width, height));
      for (let component = 0; component < 4; component++) assert.equal(rgba[4 * index + component], expected[component]);
      labels.add(classified);
    }
  }
  return { labels, horizon, count: width * height };
}

test('all five cached inverse maps match reference classification and RGBA through rotations', t => {
  const cameras = [
    makeCamera(NORTH, UP),
    makeCamera(fromHorizon(31 * DEG, 202 * DEG), UP),
    makeCamera(fromHorizon(-48 * DEG, 12 * DEG), NORTH),
    makeCamera(UP, NORTH),
  ];
  const seen = new Set();
  let count = 0;
  let horizon = 0;
  for (const projectionId of Object.keys(projections)) {
    const cache = new BackgroundRays();
    for (const [i, camera] of cameras.entries()) {
      const fov = { gnomonic: 170, orthographic: 180 }[projectionId] ?? 340;
      const view = { ...initialView(), camera, projectionId, fov: fov * DEG };
      const port = viewport(view, 97, 51);
      assert.equal(cache.update(port), i === 0);
      const result = compare(cache, view, port);
      result.labels.forEach(label => seen.add(label));
      count += result.count;
      horizon += result.horizon;
    }
  }
  assert.deepEqual([...seen].sort(), ['ground', 'outside', 'sky']);
  assert.ok(horizon > 0);
  t.diagnostic(`${count} classifications and RGBA values agreed, including ${horizon} samples near the horizon`);
});

test('cache keys include projection, scale, sample geometry and centre, and reuse backing arrays when possible', () => {
  const cache = new BackgroundRays();
  const view = initialView();
  const port = viewport(view, 902, 530);
  assert.equal(cache.update(port), true);
  const { rays, valid, glow, width, height } = cache;
  assert.deepEqual([width, height], [380, 223]);
  assert.equal(cache.update(viewport(view, 902, 530)), false);
  assert.deepEqual(canvasSize(902, 530, 3), { width: 2255, height: 1325 });
  assert.equal(cache.update(viewport(view, 902, 530)), false);
  assert.equal(cache.update(viewport(zoom(view, 902, 530, 0.82), 902, 530)), true);
  assert.equal(cache.rays, rays);
  assert.equal(cache.valid, valid);
  assert.equal(cache.glow, glow);
  assert.equal(cache.update({ ...port, projection: projections.equidistant }), true);
  assert.equal(cache.update({ ...port, cx: port.cx + 1 }), true);
  assert.equal(cache.update(viewport(view, 530, 902)), true);
  assert.notEqual(cache.rays, rays);
  assert.deepEqual([cache.width, cache.height], [223, 380]);
});

test('all-sky masking can change without rebuilding equivalent rays, including across resizing and zoom', () => {
  const view = allSkyView();
  const cache = new BackgroundRays();
  const port = viewport(view, 45, 91);
  assert.equal(cache.update(port), true);
  const sky = compare(cache, view, port);
  assert.deepEqual([...sky.labels].sort(), ['outside', 'sky']);
  assert.equal(cache.update(port), false);
  assert.ok(compare(cache, { ...view, allSky: false }, port).labels.has('ground'));
  const narrowPort = viewport(view, 91, 31);
  assert.equal(cache.update(narrowPort), true);
  assert.ok(compare(cache, view, narrowPort).labels.has('outside'));
  const zoomed = zoom(view, 91, 31, 0.8);
  const after = viewport(zoomed, 91, 31);
  assert.equal(cache.update(after), true);
  assert.ok(compare(cache, zoomed, after).labels.has('sky'));
});
