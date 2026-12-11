import { add, clamp, cross, DEG, EAST, makeCamera, NORTH, scale, UP } from './sphere.js';

export const SMOOTH_MS = 120;
export const SETTLE_DEG = 0.01;
const SETTLE_HALF_ANGLE = SETTLE_DEG * DEG / 2;
const SETTLE_COSINE = Math.cos(SETTLE_HALF_ANGLE);
const RESET_GAP_MS = 550;

const qdot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3];
const normalize = q => {
  const length = Math.hypot(...q);
  return q.map(value => value / length);
};

function axisRotation(axis, radians) {
  const half = radians / 2;
  const s = Math.sin(half);
  return [axis[0] * s, axis[1] * s, axis[2] * s, Math.cos(half)];
}

// Active rotations of column vectors. Applying b, then a, gives a ⊗ b.
export function compose(a, b) {
  const [x, y, z, w] = a;
  const [i, j, k, t] = b;
  return [
    w * i + x * t + y * k - z * j,
    w * j - x * k + y * t + z * i,
    w * k + x * j - y * i + z * t,
    w * t - x * i - y * j - z * k,
  ];
}

const inverse = ([x, y, z, w]) => [-x, -y, -z, w];

export function devicePose(alpha, beta, gamma) {
  if (![alpha, beta, gamma].every(Number.isFinite) ||
      alpha < 0 || alpha > 360 || Math.abs(beta) > 180 || Math.abs(gamma) > 90) return null;
  return normalize(compose(compose(axisRotation(UP, alpha * DEG), axisRotation(EAST, beta * DEG)),
    axisRotation(NORTH, gamma * DEG)));
}

export function rotateVector([x, y, z, w], v) {
  const q = [x, y, z];
  const twice = scale(cross(q, v), 2);
  return add(v, add(scale(twice, w), cross(q, twice)));
}

function quaternionFromCamera({ r, u, f }) {
  // The camera basis is the proper rotation [r u -f].
  const [xx, yx, zx] = r;
  const [xy, yy, zy] = u;
  const [xz, yz, zz] = scale(f, -1);
  const trace = xx + yy + zz;
  if (trace > 0) {
    const s = 2 * Math.sqrt(1 + trace);
    return normalize([(zy - yz) / s, (xz - zx) / s, (yx - xy) / s, s / 4]);
  }
  if (xx >= yy && xx >= zz) {
    const s = 2 * Math.sqrt(1 + xx - yy - zz);
    return normalize([s / 4, (xy + yx) / s, (xz + zx) / s, (zy - yz) / s]);
  }
  if (yy >= zz) {
    const s = 2 * Math.sqrt(1 + yy - xx - zz);
    return normalize([(xy + yx) / s, s / 4, (yz + zy) / s, (xz - zx) / s]);
  }
  const s = 2 * Math.sqrt(1 + zz - xx - yy);
  return normalize([(xz + zx) / s, (yz + zy) / s, s / 4, (yx - xy) / s]);
}

export function readScreenAngle(screen, legacy) {
  const valid = angle => Number.isFinite(angle) && angle % 90 === 0;
  if (valid(screen)) return { angle: ((screen % 360) + 360) % 360, source: 'screen' };
  if (valid(legacy)) return { angle: ((legacy % 360) + 360) % 360, source: 'legacy' };
  return { angle: 0, source: 'unknown' };
}

function screenPose(pose, angle) {
  // The screen angle describes physical CCW rotation from natural orientation.
  // Expressing the rendered axes in natural device coordinates uses its inverse.
  return compose(pose, axisRotation(UP, -angle * DEG));
}

export function alignmentFor(camera, sensor, screenAngle) {
  return normalize(compose(quaternionFromCamera(camera), inverse(screenPose(sensor, screenAngle))));
}

export function cameraFromPose(sensor, screenAngle, alignment = null) {
  const screen = screenPose(sensor, screenAngle);
  const pose = alignment ? compose(alignment, screen) : screen;
  return makeCamera(scale(rotateVector(pose, UP), -1), rotateVector(pose, NORTH));
}

function interpolate(a, b, theta, residual) {
  const sine = Math.sin(theta);
  const scaleA = Math.sin(residual) / sine;
  const scaleB = Math.sin(theta - residual) / sine;
  return normalize(a.map((value, i) => scaleA * value + scaleB * b[i]));
}

export class PoseFilter {
  constructor() {
    this.smooth = true;
    this.reset();
  }

  reset() {
    this.sampleTime = this.received = this.evolvedAt = -Infinity;
    this.source = null;
    this.raw = null;
    this.pose = null;
  }

  get settling() {
    return this.pose !== this.raw;
  }

  setSmoothing(enabled) {
    this.smooth = enabled;
    this.pose = this.raw;
  }

  advance(time) {
    if (!Number.isFinite(time) || time <= this.evolvedAt) return;
    const dt = time - this.evolvedAt;
    this.evolvedAt = time;
    if (!this.settling) return;
    const theta = Math.acos(clamp(qdot(this.pose, this.raw), 0, 1));
    const residual = theta * Math.exp(-dt / SMOOTH_MS);
    this.pose = residual <= SETTLE_HALF_ANGLE ? this.raw : interpolate(this.pose, this.raw, theta, residual);
  }

  push(q, time, source, received = time) {
    if (!q || !Number.isFinite(time) || !Number.isFinite(received) || time <= this.sampleTime) return false;
    const continuous = this.smooth && this.source === source && time - this.sampleTime <= RESET_GAP_MS &&
      received - this.received <= RESET_GAP_MS;
    // Order samples by event time. Install each target at ingress, after evolving toward the previous target.
    if (continuous) this.advance(received);
    const next = this.pose && qdot(this.pose, q) < 0 ? q.map(value => -value) : q;
    if (!continuous || qdot(this.pose, next) >= SETTLE_COSINE) this.pose = next;
    this.raw = next;
    this.source = source;
    this.sampleTime = time;
    this.received = Math.max(this.received, received);
    this.evolvedAt = Math.max(this.evolvedAt, received);
    return true;
  }
}
