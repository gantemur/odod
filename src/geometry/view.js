import { clamp, DEG, fromHorizon, fromView, makeCamera, NORTH, toView, transport, UP } from './sphere.js';
import { angleAt, project, projections, radiusAt, unproject } from './projection.js';

export const MIN_FOV = 0.05 * DEG;
const MAX_FOV = {
  gnomonic: 170 * DEG,
  stereographic: 340 * DEG,
  equidistant: 340 * DEG,
  orthographic: 180 * DEG,
  'equal-area': 340 * DEG,
};
export const SKY_FIT = 0.86;

export function initialView() {
  return {
    camera: makeCamera(fromHorizon(34 * DEG, 0), UP),
    projectionId: 'stereographic',
    fov: 110 * DEG,
    allSky: false,
  };
}

export function allSkyView() {
  return { camera: makeCamera(UP, NORTH), projectionId: 'equidistant', fov: Math.PI, allSky: true };
}

export function changeProjection(view, projectionId) {
  if (!Object.hasOwn(projections, projectionId)) return view;
  if (projectionId === view.projectionId) return view;
  return {
    ...view, projectionId, allSky: false,
    fov: clamp(view.fov, MIN_FOV, MAX_FOV[projectionId]),
  };
}

export function viewport(view, width, height) {
  const projection = projections[view.projectionId];
  const shortRadius = Math.min(width, height) / 2;
  return {
    width, height, cx: width / 2, cy: height / 2, projection,
    scale: shortRadius * (view.allSky ? SKY_FIT : 1) / radiusAt(projection, view.fov / 2),
  };
}

export function directionAt(view, port, x, y) {
  const s = unproject(port.projection, [(x - port.cx) / port.scale, (port.cy - y) / port.scale]);
  return s && fromView(view.camera, s);
}

export function pixelOf(view, port, direction) {
  const xy = project(port.projection, toView(view.camera, direction));
  return xy && [port.cx + xy[0] * port.scale, port.cy - xy[1] * port.scale];
}

export function isVisible(view, port, direction, aboveHorizon = view.allSky) {
  if (aboveHorizon && direction[2] < 0) return false;
  const xy = pixelOf(view, port, direction);
  return Boolean(xy && xy[0] >= 0 && xy[0] <= port.width && xy[1] >= 0 && xy[1] <= port.height);
}

function navigate(view) {
  if (!view.allSky) return view;
  const projection = projections[view.projectionId];
  return {
    ...view, allSky: false,
    fov: 2 * angleAt(projection, radiusAt(projection, view.fov / 2) / SKY_FIT),
  };
}

function virtualDirection(view, port, [x, y]) {
  const length = Math.min(port.width, port.height) / 2;
  const gain = 2 * Math.tan(view.fov / 4) / length;
  return fromView(view.camera, unproject(projections.stereographic, [
    (x - port.cx) * gain, (port.cy - y) * gain,
  ]));
}

export function pan(view, width, height, start, end) {
  if (start[0] === end[0] && start[1] === end[1]) return view;
  const next = navigate(view);
  const port = viewport(next, width, height);
  const a = directionAt(next, port, ...start);
  const b = directionAt(next, port, ...end);
  const before = a && b ? a : virtualDirection(next, port, start);
  const after = a && b ? b : virtualDirection(next, port, end);
  return { ...next, camera: transport(next.camera, after, before) };
}

export function zoom(view, width, height, factor, anchor = [width / 2, height / 2]) {
  if (!Number.isFinite(factor) || factor <= 0 || factor === 1) return view;
  const next = navigate(view);
  const fov = clamp(next.fov * factor, MIN_FOV, MAX_FOV[next.projectionId]);
  if (fov === next.fov) return next;
  const resized = { ...next, fov };
  if (anchor[0] === width / 2 && anchor[1] === height / 2) return resized;
  const before = directionAt(next, viewport(next, width, height), ...anchor);
  const after = directionAt(resized, viewport(resized, width, height), ...anchor);
  return before && after
    ? { ...resized, camera: transport(resized.camera, after, before) }
    : resized;
}

export function focusBody(view, body, fit = false) {
  if (!body || body.direction[2] <= -body.sinRadius) return view;
  const next = centreDirection(view, body.direction);
  return {
    ...next,
    fov: fit ? clamp(body.radius * 3.6, MIN_FOV, MAX_FOV[next.projectionId]) : next.fov,
  };
}

export function formatAngle(angle) {
  const deg = angle / DEG;
  if (deg >= 1) return `${Number(deg.toFixed(deg < 10 ? 2 : 1))}°`;
  if (deg >= 1 / 60) return `${Number((deg * 60).toFixed(2))}′`;
  return `${Number((deg * 3600).toPrecision(3))}″`;
}


export function centreDirection(view, direction) {
  const next = navigate(view);
  return { ...next, camera: transport(next.camera, next.camera.f, direction) };
}


export function pointingView(view, camera) {
  return { ...navigate(view), camera };
}
