import { add, cross, DEG, dot, scale, TAU, unit, UP } from './sphere.js';
import { angleAt } from './projection.js';
import { pixelOf } from './view.js';

export function circle(center, a, b, start = 0, end = TAU) {
  return { center, a, b, start, end };
}

export function pointOn(curve, t) {
  return add(curve.center, add(scale(curve.a, Math.cos(t)), scale(curve.b, Math.sin(t))));
}

export function greatArc(start, end) {
  const a = unit(start);
  const last = unit(end);
  if (!a || !last) return null;
  const normal = cross(a, last);
  const sine = Math.hypot(...normal);
  if (sine <= 8 * Number.EPSILON) return null;
  const b = cross(scale(normal, 1 / sine), a);
  return circle([0, 0, 0], a, b, 0, Math.atan2(sine, dot(a, last)));
}

// The visible parts of a circular arc satisfy one linear inequality on the sphere.
function planeIntervals(curve, intervals, normal, threshold) {
  const a = dot(curve.a, normal);
  const b = dot(curve.b, normal);
  const c = threshold - dot(curve.center, normal);
  const amplitude = Math.hypot(a, b);
  const epsilon = 8 * Number.EPSILON;
  if (amplitude <= epsilon) return c <= epsilon ? intervals : [];
  if (c <= -amplitude) return intervals;
  if (c >= amplitude) return [];
  const angle = Math.atan2(b, a);
  const halfSpan = Math.acos(c / amplitude);
  const parts = [];
  for (const [start, end] of intervals) {
    const first = Math.ceil((start - angle - halfSpan) / TAU);
    const last = Math.floor((end - angle + halfSpan) / TAU);
    for (let i = first; i <= last; i++) {
      const mid = angle + i * TAU;
      const lo = Math.max(start, mid - halfSpan);
      const hi = Math.min(end, mid + halfSpan);
      if (hi > lo) parts.push([lo, hi]);
    }
  }
  return parts;
}

export function clipLine(a, b, width, height) {
  const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
  let start = 0;
  let end = 1;
  for (const [p, q] of [[-dx, a[0]], [dx, width - a[0]], [-dy, a[1]], [dy, height - a[1]]]) {
    if (p === 0) {
      if (q < 0) return null;
      continue;
    }
    const t = q / p;
    if (p < 0) start = Math.max(start, t);
    else end = Math.min(end, t);
    if (start > end) return null;
  }
  return [[a[0] + start * dx, a[1] + start * dy], [a[0] + end * dx, a[1] + end * dy]];
}

export function traceCurve(curve, view, port, aboveHorizon = view.allSky) {
  const cornerRadius = Math.hypot(port.cx, port.cy) / port.scale;
  const cornerAngle = angleAt(port.projection, cornerRadius);
  const edge = port.projection.limit - (port.projection.inclusive ? 0 : 1e-7);
  const cap = Math.min(edge, cornerAngle === null ? edge : cornerAngle + 1e-9);
  let intervals = planeIntervals(curve, [[curve.start, curve.end]], view.camera.f, Math.cos(cap));
  if (aboveHorizon) intervals = planeIntervals(curve, intervals, UP, 0);

  const segments = [];
  const sample = t => pixelOf(view, port, pointOn(curve, t));
  function subdivide(lo, a, hi, b, depth) {
    const mid = (lo + hi) / 2;
    const m = sample(mid);
    if (a && b && m) {
      const error = Math.hypot(m[0] - (a[0] + b[0]) / 2, m[1] - (a[1] + b[1]) / 2);
      if (hi - lo <= 4 * DEG && error <= 0.25) {
        const clipped = clipLine(a, b, port.width, port.height);
        if (clipped) segments.push(clipped);
        return;
      }
    }
    if (depth >= 20 || hi - lo < 1e-12) return;
    if (!a && !m && !b) return;
    subdivide(lo, a, mid, m, depth + 1);
    subdivide(mid, m, hi, b, depth + 1);
  }

  for (const [start, end] of intervals) {
    subdivide(start, sample(start), end, sample(end), 0);
  }
  return segments;
}
