export const TAU = 2 * Math.PI;
export const DEG = Math.PI / 180;
export const EAST = Object.freeze([1, 0, 0]);
export const NORTH = Object.freeze([0, 1, 0]);
export const UP = Object.freeze([0, 0, 1]);

export const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a, b) => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
export const scale = (v, k) => [v[0] * k, v[1] * k, v[2] * k];
export const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));

export function unit(v) {
  const length = Math.hypot(...v);
  return length > 0 && Number.isFinite(length) ? v.map(x => x / length) : null;
}

export function fromHorizon(altitude, azimuth) {
  if (!Number.isFinite(azimuth) || !Number.isFinite(altitude) ||
      Math.abs(altitude) > Math.PI / 2) return null;
  if (Math.abs(altitude) === Math.PI / 2) return [0, 0, Math.sign(altitude)];
  const horizontal = Math.cos(altitude);
  return [horizontal * Math.sin(azimuth), horizontal * Math.cos(azimuth), Math.sin(altitude)];
}

export function toHorizon(direction) {
  const s = unit(direction);
  if (!s) return null;
  const horizontal = Math.hypot(s[0], s[1]);
  const azimuth = Math.atan2(s[0], s[1]);
  return {
    altitude: Math.atan2(s[2], horizontal),
    azimuth: horizontal <= 8 * Number.EPSILON ? null : (azimuth + TAU) % TAU,
  };
}

export function makeCamera(forward, upHint) {
  const f = unit(forward);
  if (!f) return null;
  const r = unit(cross(f, upHint));
  return r && { f, r, u: cross(r, f) };
}

export const toView = (camera, s) => [dot(s, camera.r), dot(s, camera.u), dot(s, camera.f)];
export const fromView = (camera, [x, y, z]) =>
  add(add(scale(camera.r, x), scale(camera.u, y)), scale(camera.f, z));

// Rotate the whole frame by the shortest rotation taking 'from' to 'to'.
export function transport(camera, from, to) {
  const axis = cross(from, to);
  const scalar = 1 + clamp(dot(from, to), -1, 1);
  const length = Math.hypot(...axis, scalar);
  let q, w;
  if (length <= 8 * Number.EPSILON) {
    const reference = Math.abs(from[2]) < 0.8 ? UP : EAST;
    q = unit(cross(from, reference));
    w = 0;
  } else {
    q = scale(axis, 1 / length);
    w = scalar / length;
  }
  const rotate = v => {
    const twice = scale(cross(q, v), 2);
    return add(v, add(scale(twice, w), cross(q, twice)));
  };
  return makeCamera(rotate(camera.f), rotate(camera.u));
}
