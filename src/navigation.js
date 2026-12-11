import { clamp, cross, TAU } from './geometry/sphere.js';
import { allSkyView, initialView, pan, pointingView } from './geometry/view.js';

const HALF_PI = Math.PI / 2;

function groundAngles({ f, r }) {
  const horizontal = Math.hypot(f[0], f[1]);
  // At a pole the horizontal right axis determines how the chart is turned.
  return {
    azimuth: horizontal > 1e-15 ? Math.atan2(f[0], f[1]) : Math.atan2(-r[1], r[0]),
    altitude: Math.atan2(f[2], horizontal),
  };
}

export function groundView(view, { azimuth, altitude } = groundAngles(view.camera)) {
  azimuth %= TAU;
  if (azimuth < 0) azimuth += TAU;
  altitude = clamp(altitude, -HALF_PI, HALF_PI);
  const east = Math.sin(azimuth);
  const north = Math.cos(azimuth);
  const horizontal = Math.abs(altitude) === HALF_PI ? 0 : Math.cos(altitude);
  const f = [horizontal * east, horizontal * north, Math.sin(altitude)];
  const r = [north, -east, 0];
  return { ...view, camera: { f, r, u: cross(r, f) }, ground: { azimuth, altitude } };
}

function freeView(view) {
  if (!view.ground) return view;
  const { ground, ...free } = view;
  return free;
}

export function groundPan(view, width, height, start, end) {
  const shortSide = Math.min(width, height);
  const dx = end[0] - start[0];
  const dy = end[1] - start[1];
  if (!(shortSide > 0) || (!dx && !dy)) return view;
  const next = pointingView(view, view.camera);
  const { azimuth, altitude } = next.ground ?? groundAngles(next.camera);
  const gain = next.fov / shortSide;
  return groundView(next, { azimuth: azimuth - dx * gain, altitude: altitude + dy * gain });
}

export class Navigation {
  constructor() {
    this.mode = 'ground';
    this.view = groundView(initialView());
    this.overviewReturn = null;
    this.sensor = false;
  }

  get ground() { return this.mode === 'ground' && !this.sensor; }

  manualFrame(view) {
    return this.mode === 'ground' ? groundView(view) : freeView(view);
  }

  replace(next) {
    if (next === this.view) return;
    if (!next.allSky) {
      this.overviewReturn = null;
      if (this.ground && !next.ground) next = groundView(next);
    }
    this.view = next;
  }

  select(mode) {
    if (!['ground', 'free'].includes(mode) || this.mode === mode) return;
    this.mode = mode;
    if (!this.sensor && !this.view.allSky) this.view = this.manualFrame(this.view);
  }

  reset() { this.replace(this.manualFrame(initialView())); }

  toggleOverview() {
    if (this.view.allSky) {
      this.replace(this.manualFrame(this.overviewReturn ?? initialView()));
    } else {
      this.overviewReturn = this.view;
      this.replace(allSkyView());
    }
  }

  point(camera) {
    this.sensor = true;
    this.replace(pointingView(freeView(this.view), camera));
  }

  resumeManual(aligning = false) {
    if (!this.sensor && !(aligning && this.view.allSky)) return;
    this.sensor = false;
    this.replace(this.manualFrame(pointingView(this.view, this.view.camera)));
  }

  focus(view) { this.replace(this.manualFrame(view)); }

  pan(view, width, height, start, end) {
    return (this.ground ? groundPan : pan)(view, width, height, start, end);
  }
}
