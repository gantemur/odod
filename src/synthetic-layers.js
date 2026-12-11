import { DEG, fromHorizon } from './geometry/sphere.js';

const name = (en, mn) => Object.freeze({ en, mn });

const points = [
  ['F-L1', 24, -34, 2.1, -0.15, name('Lumen Reed', 'Гэрэл зэгс')],
  ['F-L2', 39, -32, 2.7, 0.62],
  ['F-L3', 44, -53, 3.7, null],
  ['F-L4', 32, -63, 2.8, 1.4],
  ['F-L5', 19, -52, 3.4, -0.23],
  ['F-G1', 47, 41, 2.4, 0.21, name('Glass Pin', 'Шилэн зүү')],
  ['F-G2', 57, 62, 3.1, 1.25],
  ['F-G3', 44, 74, 3.9, 0.55],
  ['F-G4', 38, 93, 2.9, -0.14],
  ['F-C1', 18, 43, 4.2, 1.5, name('Copper Knot', 'Зэс зангилаа')],
  ['F-C2', 10, 47, 3.2, 0.89],
  ['F-C3', 5, 65, 3.5, 0.74],
  ['F-C4', -9, 72, 2.2, 0.36, name('Copper Tip', 'Зэс үзүүр')],
];

export function skySamples(seeded) {
  return [
    ...seeded.map((sample, i) => ({ ...sample, bv: i % 5 === 0 ? null : -0.3 + (i * 37 % 113) / 112 * 2.1 })),
    ...points.map(([id, altitude, azimuth, magnitude, bv, label]) => {
      const [e, n, u] = fromHorizon(altitude * DEG, azimuth * DEG);
      return { id, direction: [u, e, n], magnitude, bv, ...(label && { name: label }) };
    }),
  ];
}

function figure(id, label, anchorId, edges) {
  return Object.freeze({ id, name: label, anchorId, edges: Object.freeze(edges.map(edge => Object.freeze(edge))) });
}

export const syntheticFigures = Object.freeze([
  figure('G-L', name('Lantern Weave', 'Дэнлүүний сүлжээ'), 'F-L3', [
    ['F-L1', 'F-L2'], ['F-L2', 'F-L3'], ['F-L3', 'F-L4'], ['F-L4', 'F-L5'],
    ['F-L5', 'F-L1'], ['F-L2', 'F-L4'],
  ]),
  figure('G-G', name('Glass Ridge', 'Шилэн нуруу'), 'F-G2', [
    ['F-G1', 'F-G2'], ['F-G2', 'F-G3'], ['F-G3', 'F-G4'],
  ]),
  figure('G-C', name('Copper Fold', 'Зэс нугалаа'), 'F-C2', [
    ['F-C1', 'F-C2'], ['F-C2', 'F-C3'], ['F-C3', 'F-C4'], ['F-C1', 'F-C3'],
  ]),
]);

export function mockFrames({ east, north, up }) {
  const equatorial = [0, 1, 2].map(i => [east[i], north[i], up[i]]);
  const [x, y, z] = equatorial;
  const a = Math.cos(31 * DEG);
  const b = Math.sin(31 * DEG);
  const tilted = [x, y.map((component, i) => a * component + b * z[i]),
    z.map((component, i) => a * component - b * y[i])];
  return { equatorial, tilted };
}
