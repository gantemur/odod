import { add, clamp, cross, DEG, dot, EAST, scale, toView, unit, UP } from './sphere.js';
import { circle, traceCurve } from './curves.js';
import { radiusAt } from './projection.js';
import { directionAt, pixelOf } from './view.js';

export const OUTSIDE_DISC = -1;
export const DARK_DISC = 0;
export const LIT_DISC = 1;
export const UNSHADED_DISC = 2;
export const DISC_MARKER_SIZE = 3.5;

const VECTOR_TOLERANCE = 1e-10;
const LIMB_EPSILON = 8 * Number.EPSILON;

function checkedUnit(v, label) {
  if (!v || v.length !== 3 || !(Math.abs(Math.hypot(...v) - 1) <= VECTOR_TOLERANCE)) {
    throw new RangeError(label + ' must be a unit vector');
  }
  return unit(v);
}

function optionalNumber(value, min, max, label) {
  if (value == null) return null;
  if (!Number.isFinite(value) || value < min || value > max) {
    throw new RangeError('Invalid ' + label);
  }
  return value;
}

export function prepareBodies(records, starIds = new Set()) {
  const ids = new Set();
  const bodies = records.map(record => {
    const { id, selfLuminous = false } = record;
    if (typeof id !== 'string' || !id || ids.has(id) || starIds.has(id)) {
      throw new RangeError('A body must have a unique ID');
    }
    ids.add(id);
    const direction = checkedUnit(record.direction, 'Body direction');
    const angularRadiusDeg = optionalNumber(record.angularRadiusDeg, 1e-6, 89.999999, 'angular radius');
    if (angularRadiusDeg === null) throw new RangeError('Missing angular radius');
    const magnitude = optionalNumber(record.magnitude, -Infinity, Infinity, 'magnitude');
    const phaseAngleDeg = optionalNumber(record.phaseAngleDeg, 0, 180, 'phase angle');
    const distance = optionalNumber(record.distance, 0, Infinity, 'distance');
    if (distance === 0) throw new RangeError('Distance must be positive');
    let illuminatedFraction = optionalNumber(record.illuminatedFraction, 0, 1, 'illuminated fraction');
    if (typeof selfLuminous !== 'boolean' || (selfLuminous && (phaseAngleDeg !== null || illuminatedFraction !== null))) {
      throw new RangeError('Invalid emission and phase combination');
    }
    let brightLimb = null;
    if (record.brightLimb != null) {
      const tangent = checkedUnit(record.brightLimb, 'Bright limb');
      const radial = dot(direction, tangent);
      if (Math.abs(radial) > VECTOR_TOLERANCE) throw new RangeError('Bright limb must be tangent');
      brightLimb = unit(add(tangent, scale(direction, -radial)));
    }
    const phase = phaseAngleDeg === null ? null : phaseAngleDeg * DEG;
    const cosPhase = phase === null ? null : Math.cos(phase);
    if (cosPhase !== null) {
      const fraction = (1 + cosPhase) / 2;
      if (illuminatedFraction !== null && Math.abs(illuminatedFraction - fraction) > 1e-6) {
        throw new RangeError('Phase angle and conventional illuminated fraction disagree');
      }
      illuminatedFraction ??= fraction;
    }
    const radius = angularRadiusDeg * DEG;
    return {
      ...record, direction, angularRadiusDeg, magnitude, phaseAngleDeg, illuminatedFraction,
      brightLimb, distance, selfLuminous, radius, sinRadius: Math.sin(radius),
      cosPhase, sinPhase: phase === null ? null : Math.sin(phase),
    };
  });
  // Far to near. Missing distances are behind known distances, with stable input order for ties.
  return bodies.sort((a, b) => a.distance === b.distance ? 0 :
    (b.distance ?? Infinity) - (a.distance ?? Infinity));
}

export function tangentAxes(c) {
  const axis = Math.abs(c[2]) < 0.9 ? UP : EAST;
  const first = unit(cross(axis, c));
  return [first, cross(c, first)];
}

export function bodyLimb(body) {
  const [a, b] = tangentAxes(body.direction);
  return circle(scale(body.direction, Math.cos(body.radius)), scale(a, body.sinRadius), scale(b, body.sinRadius));
}

function transverseSquared(c, q) {
  const x = c[1] * q[2] - c[2] * q[1];
  const y = c[2] * q[0] - c[0] * q[2];
  const z = c[0] * q[1] - c[1] * q[0];
  return x * x + y * y + z * z;
}

export function coversRay(body, q) {
  return q[2] >= 0 && dot(q, body.direction) > 0 &&
    transverseSquared(body.direction, q) <= (body.sinRadius + LIMB_EPSILON) ** 2;
}

export function shadeRay(body, q, above = q[2] >= 0) {
  const c = body.direction;
  const d = dot(q, c);
  if (!above || d <= 0) return OUTSIDE_DISC;
  const p2 = transverseSquared(c, q);
  const R = body.sinRadius;
  if (p2 > (R + LIMB_EPSILON) ** 2) return OUTSIDE_DISC;
  if (body.selfLuminous || body.phaseAngleDeg === 0) return LIT_DISC;
  if (body.phaseAngleDeg === 180) return DARK_DISC;
  if (body.phaseAngleDeg === null || body.brightLimb === null) return UNSHADED_DISC;

  const root = Math.sqrt(Math.max(0, R * R - p2));
  const t = d - root;
  // Multiplying n·ell by R removes subtraction of nearly equal unit vectors at small radii.
  const illumination = body.cosPhase * (p2 + d * root) + body.sinPhase * t * dot(q, body.brightLimb);
  return illumination >= 0 ? LIT_DISC : DARK_DISC;
}

function bearingDifference(a, b) {
  return Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));
}

function radialBounds(angle, spread, low, high) {
  let min = Math.min(Math.cos(angle - spread), Math.cos(angle + spread));
  let max = Math.max(Math.cos(angle - spread), Math.cos(angle + spread));
  if (bearingDifference(angle, 0) <= spread) max = 1;
  if (bearingDifference(angle, Math.PI) <= spread) min = -1;
  return [min * (min < 0 ? high : low), max * (max > 0 ? high : low)];
}

export function bodyProjection(body, view, port) {
  const direction = toView(view.camera, body.direction);
  const transverse = Math.hypot(direction[0], direction[1]);
  const theta = Math.atan2(transverse, direction[2]);
  const { projection, cx, cy, scale: pixelScale, width, height } = port;
  const start = Math.max(0, theta - body.radius - LIMB_EPSILON);
  const end = theta + body.radius + LIMB_EPSILON;
  const least = radiusAt(projection, start);
  if (least === null) return null;
  const most = radiusAt(projection, end) ?? projection.radiusLimit;
  const corner = Math.hypot(Math.max(cx, width - cx), Math.max(cy, height - cy));
  const low = least * pixelScale;
  const high = Math.min(most * pixelScale, corner + 1);
  if (low > high) return null;

  const phi = Math.atan2(direction[1], direction[0]);
  const ratio = (body.sinRadius + LIMB_EPSILON) / transverse;
  const spread = ratio >= 1 ? Math.PI : Math.asin(ratio);
  const [minX, maxX] = radialBounds(phi, spread, low, high);
  const [minY, maxY] = radialBounds(phi - Math.PI / 2, spread, low, high);
  const left = cx + minX;
  const right = cx + maxX;
  const top = cy - maxY;
  const bottom = cy - minY;
  if (right < 0 || left > width || bottom < 0 || top > height) return null;
  const center = pixelOf(view, port, body.direction);
  const whole = end <= projection.limit && most * pixelScale <= corner + 1 &&
    left >= 0 && right <= width && top >= 0 && bottom <= height &&
    body.direction[2] >= body.sinRadius;
  const marker = whole && Boolean(center) && Math.max(right - left, bottom - top) <= DISC_MARKER_SIZE;

  return {
    left, right, top, bottom, whole, center, marker,
    inView: {
      ...body, direction,
      brightLimb: body.brightLimb && toView(view.camera, body.brightLimb),
    },
  };
}

export function bodyVisibility(body, view, port) {
  if (body.direction[2] <= -body.sinRadius) return 'below';
  const projected = bodyProjection(body, view, port);
  if (!projected) return 'outside';
  if (projected.whole) return 'visible';
  const { center, left, right, top, bottom } = projected;
  if (center && body.direction[2] >= 0 && center[0] >= 0 && center[0] <= port.width &&
      center[1] >= 0 && center[1] <= port.height) return 'partial';

  const limb = bodyLimb(body);
  if (traceCurve(limb, view, port, true).length) return 'partial';
  // If the body limb lies outside the chart, the disc can still contain unprojected chart rays.
  const xs = [clamp(left, 0, port.width), port.cx, clamp(right, 0, port.width)];
  const ys = [clamp(top, 0, port.height), port.cy, clamp(bottom, 0, port.height)];
  for (const y of ys) {
    for (const x of xs) {
      const q = directionAt(view, port, x, y);
      if (q && coversRay(body, q)) return 'partial';
    }
  }
  return 'outside';
}

export function markerUnoccluded(bodies, index) {
  const direction = bodies[index].direction;
  for (let i = index + 1; i < bodies.length; i++) {
    if (coversRay(bodies[i], direction)) return false;
  }
  return true;
}
