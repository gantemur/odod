import { tangentAxes } from './geometry/bodies.js';
import { add, DEG, dot, fromHorizon, scale, TAU } from './geometry/sphere.js';
import { syntheticSamples } from './scene.js';
import { mockFrames, skySamples, syntheticFigures } from './synthetic-layers.js';

export const DAY_MS = 86_400_000;
export const START_MS = Date.UTC(2026, 0, 1);
export const MIN_MS = Date.UTC(1900, 0, 1);
export const MAX_MS = Date.UTC(2101, 0, 1) - 1;
export const toJulianUT = milliseconds => 2440587.5 + milliseconds / DAY_MS;

export function normalizeObserver({ latDeg, lonDeg, heightM }) {
  if (!Number.isFinite(latDeg) || Math.abs(latDeg) > 90 ||
      !Number.isFinite(lonDeg) || !Number.isFinite(heightM)) {
    throw new RangeError('Invalid observer coordinates');
  }
  const longitude = lonDeg % 360;
  const lon = longitude < -180 ? longitude + 360 : longitude >= 180 ? longitude - 360 : longitude;
  return { latDeg, lonDeg: lon || 0, heightM };
}

// The fixed synthetic axes are x at the reference meridian, y to its east, and z north.
export function mockObserverBasis(jdUT, observer) {
  if (!Number.isFinite(jdUT) || jdUT < toJulianUT(MIN_MS) || jdUT > toJulianUT(MAX_MS)) {
    throw new RangeError('Date outside the synthetic range');
  }
  const { latDeg, lonDeg } = normalizeObserver(observer);
  const spin = ((jdUT - toJulianUT(START_MS)) / 1.25) % 1;
  const longitude = lonDeg * DEG + TAU * spin;
  const latitude = latDeg * DEG;
  const a = Math.cos(longitude);
  const b = Math.sin(longitude);
  const p = Math.sin(latitude);
  const q = Math.cos(latitude);
  return {
    east: [-b, a, 0],
    north: [-p * a, -p * b, q],
    up: [q * a, q * b, p],
  };
}

const mockToInertial = ([e, n, u]) => [u, e, n];
const demoBodies = [
  { id: 'B-A', angularRadiusDeg: 0.25, altitude: 36, azimuth: -14, distance: 2, selfLuminous: true },
  { id: 'B-B', angularRadiusDeg: 0.12, altitude: 38, azimuth: 13, distance: 1, phase: 112 },
  { id: 'B-C', angularRadiusDeg: 0.06, altitude: 18, azimuth: 27, distance: 1.5, phase: 58 },
].map(spec => {
  const direction = mockToInertial(fromHorizon(spec.altitude * DEG, spec.azimuth * DEG));
  return { ...spec, direction, axes: tangentAxes(direction) };
});

function demoBodySnapshot(jdUT, basis) {
  const angle = TAU * (((jdUT - toJulianUT(START_MS)) / 2.5) % 1);
  const transform = v => [dot(basis.east, v), dot(basis.north, v), dot(basis.up, v)];
  return demoBodies.map(({ id, angularRadiusDeg, distance, selfLuminous, phase, direction, axes }) => {
    const [a, b] = axes;
    return {
      id, angularRadiusDeg, distance, direction: transform(direction),
      magnitude: null, selfLuminous: selfLuminous ?? false,
      phaseAngleDeg: phase === undefined ? null : phase + 45 * Math.sin(angle),
      brightLimb: phase === undefined ? null : transform(add(scale(a, Math.cos(angle)), scale(b, Math.sin(angle)))),
    };
  });
}

export function createSyntheticProvider(count = 1000, seed = 0x0d0d) {
  return syntheticProvider(syntheticSamples(count, seed), false);
}

export function createSyntheticSkyProvider(count = 1000, seed = 0x0d0d) {
  return syntheticProvider(skySamples(syntheticSamples(count, seed)), true);
}

function syntheticProvider(samples, layers) {
  const catalogue = Object.freeze(samples.map(({ direction, ...metadata }) => Object.freeze(metadata)));
  const inertial = Float64Array.from(samples.flatMap(({ direction }) => direction));

  return {
    catalogue,
    ...(layers && { figures: syntheticFigures }),
    sample(jdUT, observer, out) {
      if (!(out instanceof Float64Array) || out.length !== inertial.length) {
        throw new RangeError('Expected a Float64Array with three components per catalogue object');
      }
      const basis = mockObserverBasis(jdUT, observer);
      const { east: e, north: n, up: u } = basis;
      for (let i = 0; i < inertial.length; i += 3) {
        const x = inertial[i];
        const y = inertial[i + 1];
        const z = inertial[i + 2];
        out[i] = e[0] * x + e[1] * y;
        out[i + 1] = n[0] * x + n[1] * y + n[2] * z;
        out[i + 2] = u[0] * x + u[1] * y + u[2] * z;
      }
      return {
        directions: out, bodies: demoBodySnapshot(jdUT, basis),
        ...(layers && { frames: mockFrames(basis) }),
      };
    },
  };
}
