import { circle } from './geometry/curves.js';
import { DEG, EAST, fromHorizon, NORTH, TAU, UP } from './geometry/sphere.js';

function randomGenerator(seed) {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(1664525, state) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

export const knownDirections = Object.freeze([
  { id: 'D-N', direction: NORTH, magnitude: 2 },
  { id: 'D-E', direction: EAST, magnitude: 2 },
  { id: 'D-Z', direction: UP, magnitude: 1 },
  { id: 'D-NE', direction: fromHorizon(45 * DEG, 45 * DEG), magnitude: 1.3 },
  { id: 'D-B', direction: fromHorizon(-30 * DEG, 135 * DEG), magnitude: 1 },
]);

export function syntheticSamples(count = 1000, seed = 0x0d0d) {
  const random = randomGenerator(seed);
  return Array.from({ length: count }, (_, i) => {
    const z = 2 * random() - 1;
    const azimuth = TAU * random();
    const horizontal = Math.sqrt((1 - z) * (1 + z));
    return {
      id: `D-${String(i + 1).padStart(5, '0')}`,
      direction: [horizontal * Math.sin(azimuth), horizontal * Math.cos(azimuth), z],
      magnitude: 0.3 + 6.2 * random() ** 0.38,
    };
  });
}

export function syntheticScene(count, seed) {
  return [...knownDirections, ...syntheticSamples(count, seed)];
}

export const cardinals = [
  { key: 'north', direction: NORTH }, { key: 'east', direction: EAST },
  { key: 'south', direction: [0, -1, 0] }, { key: 'west', direction: [-1, 0, 0] },
];
export const horizon = circle([0, 0, 0], NORTH, EAST);
export const grid = [
  ...[15, 30, 45, 60, 75].map(degrees => {
    const h = degrees * DEG;
    return circle([0, 0, Math.sin(h)], [0, Math.cos(h), 0], [Math.cos(h), 0, 0]);
  }),
  ...Array.from({ length: 12 }, (_, i) =>
    circle([0, 0, 0], fromHorizon(0, i * 30 * DEG), UP, 0, Math.PI / 2)),
];
