import { pointDirection } from './catalogue.js';
import { circle, greatArc } from './geometry/curves.js';
import { cross, DEG, dot, EAST, NORTH, scale, UP } from './geometry/sphere.js';

export function compileFigures(figures, index) {
  const connections = new Map();
  const labels = [];
  for (const figure of figures ?? []) {
    for (const edge of figure.edges ?? []) {
      if (!Array.isArray(edge) || edge.length !== 2) continue;
      const a = index.get(edge[0]);
      const b = index.get(edge[1]);
      if (a === undefined || b === undefined || a === b) continue;
      const key = a < b ? `${a}/${b}` : `${b}/${a}`;
      if (!connections.has(key)) connections.set(key, [a, b]);
    }
    const anchor = index.get(figure.anchorId);
    if (anchor !== undefined && figure.name) labels.push({ anchor, name: figure.name });
  }
  return { connections: [...connections.values()], labels };
}

export function figureArcs(connections, directions) {
  const curves = [];
  for (const [a, b] of connections) {
    const start = pointDirection(directions, a);
    const end = pointDirection(directions, b);
    if (!start || !end) continue;
    const arc = greatArc(start, end);
    if (arc) curves.push(arc);
  }
  return curves;
}

// Columns are the ENU images of the reference frame's x, y and z unit axes.
export function frameValid(frame) {
  if (!frame || frame.length !== 3 || !frame.every(axis => axis?.length === 3)) return false;
  const [a, b, c] = frame;
  const tolerance = 1e-10;
  return frame.every(axis => Math.abs(Math.hypot(...axis) - 1) <= tolerance) &&
    Math.abs(dot(a, b)) <= tolerance && Math.abs(dot(a, c)) <= tolerance &&
    Math.abs(dot(b, c)) <= tolerance && Math.abs(dot(cross(a, b), c) - 1) <= tolerance;
}

export function toENU(frame, [x, y, z]) {
  return frame[0].map((component, i) => x * component + y * frame[1][i] + z * frame[2][i]);
}

const origin = [0, 0, 0];
const referenceCircles = [
  ...[-60, -30, 30, 60].map(deg => {
    const h = deg * DEG;
    return circle(scale(UP, Math.sin(h)), scale(EAST, Math.cos(h)), scale(NORTH, Math.cos(h)));
  }),
  circle(origin, EAST, NORTH),
  ...Array.from({ length: 6 }, (_, i) => {
    const angle = i * 30 * DEG;
    return circle(origin, [Math.cos(angle), Math.sin(angle), 0], UP);
  }),
];

export function referenceGrid(frame) {
  if (!frameValid(frame)) return [];
  return referenceCircles.map(({ center, a, b }) => circle(toENU(frame, center), toENU(frame, a), toENU(frame, b)));
}

export function referencePlane(frame) {
  return frameValid(frame) ? [circle(origin, frame[0], frame[1])] : [];
}
