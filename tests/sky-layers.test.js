import assert from 'node:assert/strict';
import test from 'node:test';
import { localName, passesMagnitude, pointDirection, pointIndex, searchCatalogue, starColour } from '../src/catalogue.js';
import { prepareBodies } from '../src/geometry/bodies.js';
import { pointOn, traceCurve } from '../src/geometry/curves.js';
import { projections } from '../src/geometry/projection.js';
import { DEG, dot, EAST, fromHorizon, makeCamera, NORTH, UP } from '../src/geometry/sphere.js';
import { allSkyView, centreDirection, directionAt, initialView, pixelOf, viewport } from '../src/geometry/view.js';
import { placeLabels } from '../src/labels.js';
import { createSyntheticSkyProvider, DAY_MS, mockObserverBasis, START_MS, toJulianUT } from '../src/provider.js';
import { pickPoint, projectPoints, Renderer } from '../src/renderer.js';
import { DEFAULT_OBSERVER, Simulation } from '../src/simulation.js';
import { compileFigures, figureArcs, frameValid, referenceGrid, referencePlane, toENU } from '../src/sky-layers.js';
import { mockFrames } from '../src/synthetic-layers.js';

const zero = [0, 0, 0];
const above = fromHorizon(34 * DEG, 0);
const below = fromHorizon(-30 * DEG, 30 * DEG);
const viewNorth = id => ({ ...initialView(), projectionId: id, camera: makeCamera(NORTH, UP), fov: 50 * DEG });
const near = (a, b, tolerance = 1e-12) => assert.ok(Math.abs(a - b) <= tolerance, `${a} vs ${b}`);
const pack = vectors => Float64Array.from(vectors.flat());

test('full synthetic catalogue preserves IDs and packed order over clock and observer changes', () => {
  const provider = createSyntheticSkyProvider(41, 721);
  const app = new Simulation(provider);
  const catalogue = app.snapshot.catalogue;
  assert.equal(catalogue.length, 54);
  assert.ok(Object.isFrozen(catalogue));
  assert.ok(catalogue.every(Object.isFrozen));
  assert.equal(new Set(catalogue.map(star => star.id)).size, 54);
  assert.equal(catalogue[0].id, 'D-00001');
  assert.equal(catalogue[0].bv, null);
  assert.ok(Number.isFinite(catalogue[1].bv));
  assert.equal(catalogue[41].name.en, 'Lumen Reed');
  assert.equal(catalogue[41].id, 'F-L1');
  const index = pointIndex(catalogue);
  const first = [...pointDirection(app.snapshot.directions, index.get('F-L1'))];
  const expected = fromHorizon(24 * DEG, -34 * DEG);
  first.forEach((component, i) => near(component, expected[i]));
  assert.equal(pointDirection(app.snapshot.directions, index.get('missing')), null);
  assert.equal(pointDirection(app.snapshot.directions, 54), null);
  assert.ok(app.directionFor('F-C4')[2] < 0);
  assert.equal(app.snapshot.figures.length, 3);
  assert.equal(app.snapshot.figures.flatMap(group => group.edges).length, 13);
  const buffer = app.snapshot.directions;
  app.setTime(START_MS + DAY_MS);
  app.setObserver({ latDeg: 89, lonDeg: 177, heightM: 0 }, 0);
  assert.equal(app.snapshot.catalogue, catalogue);
  assert.equal(app.snapshot.directions, buffer);
  assert.equal(app.snapshot.figures, provider.figures);
  assert.notDeepEqual([...app.directionFor('F-L1')], first);
  assert.ok(frameValid(app.snapshot.frames.equatorial));
  assert.ok(frameValid(app.snapshot.frames.tilted));
});

test('search ranks exact IDs and names, finds aliases and caps results deterministically', () => {
  const simulation = new Simulation(createSyntheticSkyProvider(50));
  const { catalogue, bodies } = simulation.snapshot;
  const search = (query, locale = 'en', limit) =>
    searchCatalogue(catalogue, bodies, query, locale, 'Demo body', limit);
  assert.equal(search('  ｆ－ｌ１ ')[0].id, 'F-L1');
  assert.equal(search('lUmEn REED')[0].name, 'Lumen Reed');
  assert.equal(search('lumen', 'mn')[0].name, 'Гэрэл зэгс');
  assert.equal(search('ЗЭС ЗАНГИЛАА')[0].id, 'F-C1');
  assert.equal(search('copper tip')[0].id, 'F-C4');
  assert.equal(search('d-00049')[0].id, 'D-00049');
  assert.equal(search('b-b')[0].id, 'B-B');
  assert.equal(search('demo body b-b')[0].id, 'B-B');
  assert.deepEqual(search('a no-match value'), []);
  assert.equal(search('d-00').length, 10);
  assert.equal(search('d-00', 'en', 3).length, 3);
  assert.ok(search('').every(item => !item.id.startsWith('D-')));
  assert.deepEqual(search('d-00'), search('d-00'));
  const order = searchCatalogue([{ id: 'K2', name: 'K' }, { id: 'K', name: 'Other' }],
    [], 'k', 'en', '');
  assert.deepEqual(order.map(m => m.id), ['K', 'K2']);
});

test('missing names and colours use neutral fallbacks and zero B–V is a valid value', () => {
  assert.equal(localName(null, 'mn'), '');
  assert.equal(localName({ mn: ' ', en: 'Glass Pin' }, 'mn'), 'Glass Pin');
  assert.equal(localName({ fi: 'Nimi' }, 'mn'), 'Nimi');
  assert.equal(localName('  B-é  ', 'en'), 'B-é');
  for (const value of [NaN, null, undefined, Infinity, '0']) assert.equal(starColour(value), null);
  assert.match(starColour(0), /^rgb\([0-9,]+\)$/);
  assert.notEqual(starColour(-0.3), starColour(1.6));
  assert.equal(starColour(800), starColour(1.8));
});

test('filters preserve a selected ID, block hidden star picks and leave opaque bodies pickable', () => {
  const view = initialView();
  const port = viewport(view, 500, 400);
  const catalogue = Object.freeze([{ id: 'faint', magnitude: 5.4 }, { id: 'under', magnitude: 6.1 }]);
  const provider = {
    catalogue,
    sample(jd, loc, out) {
      out.set(pack([above, below]));
      return { directions: out };
    },
  };
  const sim = new Simulation(provider);
  sim.select('faint');
  assert.equal(passesMagnitude(catalogue[0], 5.4), true);
  assert.equal(sim.selection(view, port, 5.4).status, 'visible');
  assert.equal(sim.selection(view, port, 3).status, 'filtered');
  assert.equal(sim.selected, 'faint');
  assert.equal(sim.inspect('under', view, port, 3).status, 'below');
  assert.equal(sim.inspect('under', view, port, 3).filtered, true);
  assert.equal(projectPoints(sim.snapshot, view, port, 3).length, 0);
  assert.equal(pickPoint(sim.snapshot, view, port, port.cx, port.cy, 3), null);
  assert.equal(pickPoint(sim.snapshot, view, port, port.cx, port.cy, 5.4), 'faint');
  sim.snapshot.bodies = prepareBodies([{ id: 'disc', direction: above, angularRadiusDeg: 2, phaseAngleDeg: 180 }]);
  assert.equal(sim.selection(view, port, 6).status, 'occluded');
  assert.equal(pickPoint(sim.snapshot, view, port, port.cx, port.cy, 3), 'disc');
  const zenith = allSkyView();
  const centered = centreDirection(zenith, above);
  assert.equal(centered.allSky, false);
  near(dot(centered.camera.f, above), 1);
  near(viewport(centered, 500, 400).scale, viewport(zenith, 500, 400).scale);
});

test('figure compilation keeps first edges, skips invalid endpoints and does not read magnitude', () => {
  const catalogue = ['A', 'B', 'C', 'D', 'E', 'F', 'G'].map(id => ({ id, magnitude: 6.5 }));
  const definitions = [
    { id: '1', name: 'First', anchorId: 'A', edges: [
      ['A', 'B'], ['B', 'A'], ['A', 'A'], ['A', 'missing'], ['A', 'C'], ['A', 'D'],
      ['A', 'E'], ['A', 'F'], ['A', 'G'], null, ['C'], ['B', 'C', 'F'],
    ] },
    { id: '2', name: 'Second', anchorId: 'missing', edges: [['A', 'B']] },
  ];
  const links = compileFigures(definitions, pointIndex(catalogue));
  assert.deepEqual(links.connections, [[0, 1], [0, 2], [0, 3], [0, 4], [0, 5], [0, 6]]);
  assert.deepEqual(links.labels, [{ anchor: 0, name: 'First' }]);
  const directions = pack([NORTH, EAST, NORTH, [0, -1, 0], [NaN, 1, 0], zero, UP]);
  const arcs = figureArcs(links.connections, directions);
  assert.equal(arcs.length, 2);
  near(arcs[0].end, Math.PI / 2);
  near(dot(pointOn(arcs[0], arcs[0].end), EAST), 1);
  near(dot(pointOn(arcs[1], arcs[1].end), UP), 1);
  assert.equal(figureArcs([[0, 99]], directions).length, 0);
});

test('figure crossings survive offscreen endpoints, horizon clipping and each projection domain', t => {
  let crossingSegments = 0;
  for (const id of Object.keys(projections)) {
    const view = viewNorth(id);
    const port = viewport(view, 420, 400);
    const vectors = [fromHorizon(0, -70 * DEG), fromHorizon(0, 70 * DEG),
      fromHorizon(-16 * DEG, -5 * DEG), fromHorizon(15 * DEG, 8 * DEG)];
    assert.ok(pixelOf(view, port, vectors[0])[0] < 0);
    assert.ok(pixelOf(view, port, vectors[1])[0] > port.width);
    const [crossing, horizonCrossing] = figureArcs([[0, 1], [2, 3]], pack(vectors));
    const segments = traceCurve(crossing, view, port, true);
    assert.ok(segments.length >= 2);
    crossingSegments += segments.length;
    near(segments[0][0][0], 0);
    near(segments.at(-1)[1][0], port.width);
    for (const line of segments) for (const [, y] of line) near(y, port.cy);
    const visible = traceCurve(horizonCrossing, view, port, true);
    assert.ok(visible.length >= 2);
    for (const line of visible) for (const p of line) assert.ok(directionAt(view, port, ...p)[2] >= -1e-12);
  }
  t.diagnostic(`${crossingSegments} clipped segments across five projections`);
});

test('shortest figure arcs crossing an open antipode produce disconnected pieces', () => {
  const directions = pack([fromHorizon(0, 150 * DEG), fromHorizon(0, 210 * DEG)]);
  const [arc] = figureArcs([[0, 1]], directions);
  near(arc.end, 60 * DEG);
  for (const projectionId of Object.keys(projections)) {
    const max = { gnomonic: 170, orthographic: 180 }[projectionId] ?? 340;
    const view = { ...viewNorth(projectionId), fov: max * DEG };
    const port = viewport(view, 960, 480);
    const paths = traceCurve(arc, view, port, true);
    if (max <= 180) {
      assert.deepEqual(paths, []);
    } else {
      assert.ok(paths.some(([a]) => a[0] < port.cx));
      assert.ok(paths.some(([a]) => a[0] > port.cx));
      assert.ok(paths.every(([a, b]) => (a[0] - port.cx) * (b[0] - port.cx) > 0));
    }
  }
});

test('mock grids use proper reference axes and preserve polar angles under camera roll', t => {
  const ref = toJulianUT(START_MS);
  const origin = mockFrames(mockObserverBasis(ref, DEFAULT_OBSERVER));
  near(dot(origin.equatorial[0], UP), 1);
  near(dot(origin.equatorial[1], EAST), 1);
  near(dot(origin.equatorial[2], NORTH), 1);
  near(dot(origin.tilted[2], origin.equatorial[2]), Math.cos(31 * DEG));
  assert.equal(frameValid([NORTH, EAST, UP]), false);
  assert.deepEqual(referenceGrid([[0, 0, 1], EAST, UP]), []);
  assert.deepEqual(referencePlane(), []);

  let error = 0;
  for (const latDeg of [-90, 90]) {
    for (const lonDeg of [-170, 80]) {
      const frames = mockFrames(mockObserverBasis(ref + 0.3125, { latDeg, lonDeg, heightM: 1 }));
      for (const frame of Object.values(frames)) {
        assert.ok(frameValid(frame));
        const grids = referenceGrid(frame);
        assert.equal(grids.length, 11);
        const plane = referencePlane(frame)[0];
        const a = toENU(frame, [0.6, 0.8, 0]);
        near(Math.hypot(...a), 1);
        near(dot(a, frame[2]), 0);
        for (const t of [0, 0.31, 2.3, 5.7]) {
          near(dot(pointOn(grids[0], t), frame[2]), Math.sin(-60 * DEG));
          near(dot(pointOn(plane, t), frame[2]), 0);
          near(dot(pointOn(grids[6], t), frame[2]), Math.sin(t));
        }
      }
      const upright = { ...allSkyView(), fov: Math.PI };
      const rolled = { ...upright, camera: makeCamera(UP, [0.6, 0.8, 0]) };
      const u = viewport(upright, 580, 580);
      const r = viewport(rolled, 580, 580);
      for (const circle of referenceGrid(frames.equatorial)) {
        for (const angle of [0, 1.2, 2.9, 4.2, 5.9]) {
          const q = pointOn(circle, angle);
          const a = pixelOf(upright, u, q);
          const b = pixelOf(rolled, r, q);
          if (!a || !b) continue;
          error = Math.max(error, Math.abs(Math.hypot(a[0] - 290, a[1] - 290) - Math.hypot(b[0] - 290, b[1] - 290)));
        }
      }
    }
  }
  assert.ok(error < 1e-10);
  t.diagnostic(`maximum radial difference under roll ${error.toExponential(4)} CSS pixels`);
});

test('label placement protects priorities, stable ties, margins and text measurement', () => {
  const candidates = [
    { text: 'priority left', x: 3, y: 22, priority: 50 },
    { text: 'N', x: 65, y: 28, priority: 100, fixed: true },
    { text: 'named', x: 65, y: 28, priority: 20 },
    { text: 'picked', x: 65, y: 28, priority: 80 },
    { text: 'too wide for the chart', x: 65, y: 28, priority: 5 },
  ];
  const measured = item => 7 * item.text.length;
  const output = placeLabels(candidates, 135, 70, measured, 4);
  assert.deepEqual(output.slice(0, 2).map(item => item.text), ['N', 'picked']);
  assert.deepEqual(output, placeLabels(candidates, 135, 70, measured, 4));
  assert.ok(output.every(({ rectangle: r }) => r.left >= 3 && r.top >= 3 && r.right <= 132 && r.bottom <= 67));
  assert.ok(!output.some(item => item.text === 'too wide for the chart'));
  for (const [index, { rectangle: a }] of output.entries()) {
    for (const { rectangle: b } of output.slice(index + 1)) {
      assert.ok(a.right + 3 <= b.left || b.right + 3 <= a.left || a.bottom + 3 <= b.top || b.bottom + 3 <= a.top);
    }
  }
  assert.equal(placeLabels(candidates, 135, 70, measured, 1).length, 1);
});

function recordingCanvas() {
  const calls = { strokes: [], labels: [] };
  const noop = () => {};
  const context = {
    setTransform: noop, drawImage: noop, beginPath: noop, moveTo: noop, lineTo: noop, arc: noop,
    fill: noop, strokeText: noop, putImageData: noop,
    createImageData: (width, height) => ({ width, height, data: new Uint8ClampedArray(width * height * 4) }),
    measureText: value => ({ width: value.length * 7 }),
    stroke() { calls.strokes.push(this.strokeStyle); },
    fillText(text) { calls.labels.push(text); },
  };
  const canvas = { width: 0, height: 0, getContext: () => context };
  canvas.ownerDocument = { createElement: () => ({ ...canvas }) };
  return { canvas, calls };
}

test('renderer switches layer strokes independently and keeps filtered vertices in line geometry', () => {
  const { canvas, calls } = recordingCanvas();
  const renderer = new Renderer(canvas);
  renderer.resize(420, 270, 1);
  const catalogue = [
    { id: 'S-1', name: 'Bright', magnitude: 2.1 },
    { id: 'S-2', name: 'Faint', magnitude: 5.8 },
  ];
  const directions = pack([above, fromHorizon(24 * DEG, 9 * DEG)]);
  const scene = { catalogue, directions, frames: mockFrames(mockObserverBasis(toJulianUT(START_MS), DEFAULT_OBSERVER)),
    figures: [{ id: 'A', name: 'Weft', anchorId: 'S-1', edges: [['S-1', 'S-2']] }] };
  const view = initialView();
  const labels = { north: 'N', east: 'E', south: 'S', west: 'W' };
  renderer.draw(view, scene, { labels, names: true, magnitudeLimit: 3, selected: 'S-1' });
  assert.ok(calls.labels.includes('Bright'));
  assert.ok(!calls.labels.includes('Faint'));
  assert.ok(!calls.labels.includes('Weft'));
  assert.deepEqual(calls.strokes, ['#9ac3cd91', '#f1c994']);
  calls.labels.length = calls.strokes.length = 0;
  renderer.draw(view, scene, {
    labels, names: true, grid: true, lines: true, equatorial: true, tilted: true, magnitudeLimit: 3, selected: 'S-1',
  });
  assert.ok(calls.labels.includes('Weft'));
  assert.ok(!calls.labels.includes('Faint'));
  assert.equal(renderer.lineArcs.length, 1);
  assert.deepEqual(calls.strokes, ['#779bb849', '#9ac3cd91', '#a28dce61', '#e4bc81a8', '#78bdb6a8', '#f1c994']);
  const reused = renderer.lineArcs;
  renderer.draw(centreDirection(view, UP), scene, { labels, lines: true });
  assert.equal(renderer.lineArcs, reused);
});
