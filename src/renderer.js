import { BodyRenderer } from './body-renderer.js';
import { bodyProjection, coversRay, markerUnoccluded } from './geometry/bodies.js';
import { BackgroundRays } from './background.js';
import { traceCurve } from './geometry/curves.js';
import { clamp } from './geometry/sphere.js';
import { directionAt, pixelOf, viewport } from './geometry/view.js';
import { cardinals, grid, horizon } from './scene.js';

export function canvasSize(width, height, devicePixelRatio = 1) {
  const dpr = clamp(Number.isFinite(devicePixelRatio) ? devicePixelRatio : 1, 1, 2.5);
  return {
    width: Math.max(1, Math.round(width * dpr)),
    height: Math.max(1, Math.round(height * dpr)),
  };
}

export function surfaceAt(view, port, x, y) {
  const direction = directionAt(view, port, x, y);
  if (!direction || (view.allSky && direction[2] < 0)) return 'outside';
  return direction[2] < 0 ? 'ground' : 'sky';
}

// The array form is used by the fixed ENU geometry fixtures.
export function projectPoints(scene, view, port) {
  const visible = [];
  const catalogue = scene.catalogue ?? scene;
  const packed = scene.directions;
  const reusable = [0, 0, 0];
  for (let i = 0; i < catalogue.length; i++) {
    const object = catalogue[i];
    let direction = object.direction;
    if (packed) {
      const index = i * 3;
      if (packed[index + 2] < 0) continue;
      reusable[0] = packed[index];
      reusable[1] = packed[index + 1];
      reusable[2] = packed[index + 2];
      direction = reusable;
    }
    if (direction[2] < 0) continue;
    const xy = pixelOf(view, port, direction);
    if (xy && xy[0] >= 0 && xy[0] <= port.width && xy[1] >= 0 && xy[1] <= port.height) {
      visible.push({ object, x: xy[0], y: xy[1] });
    }
  }
  return visible;
}

export function pickPoint(scene, view, port, x, y) {
  if (x < 0 || x > port.width || y < 0 || y > port.height) return null;
  const bodies = scene.bodies ?? [];
  const ray = bodies.length && directionAt(view, port, x, y);
  if (ray) {
    for (let i = bodies.length - 1; i >= 0; i--) {
      if (coversRay(bodies[i], ray)) return bodies[i].id;
    }
  }

  let result = null;
  let best = 11;
  for (const [i, body] of bodies.entries()) {
    const item = bodyProjection(body, view, port);
    if (item?.marker && markerUnoccluded(bodies, i)) {
      const distance = Math.hypot(x - item.center[0], y - item.center[1]);
      if (distance < Math.min(6, best)) {
        result = body.id;
        best = distance;
      }
    }
  }

  for (const point of projectPoints(scene, view, port)) {
    const distance = Math.hypot(x - point.x, y - point.y);
    if (distance >= best) continue;
    const q = bodies.length && directionAt(view, port, point.x, point.y);
    if (q && bodies.some(body => coversRay(body, q))) continue;
    best = distance;
    result = point.object.id;
  }
  return result;
}

function pointStyle(object) {
  const brightness = 10 ** (-0.2 * object.magnitude);
  const opacity = Math.min(1, 0.27 + 1.05 * brightness);
  return {
    radius: 0.38 + 2.35 * brightness,
    halo: brightness > 0.43 ? `rgba(155,210,251,${brightness * 0.13})` : null,
    fill: object.colour ?? `rgba(220,238,255,${opacity})`,
    alpha: object.colour ? opacity : 1,
  };
}

export class Renderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.context = canvas.getContext('2d', { alpha: false });
    this.background = canvas.ownerDocument.createElement('canvas');
    this.backgroundContext = this.background.getContext('2d');
    this.rays = new BackgroundRays();
    this.bodyRenderer = new BodyRenderer(canvas.ownerDocument);
  }

  resize(width, height, dpr) {
    const backing = canvasSize(width, height, dpr);
    if (this.canvas.width !== backing.width) this.canvas.width = backing.width;
    if (this.canvas.height !== backing.height) this.canvas.height = backing.height;
    this.width = width;
    this.height = height;
    this.context.setTransform(backing.width / width, 0, 0, backing.height / height, 0, 0);
  }

  paintBackground(view, port) {
    const rebuilt = this.rays.update(port);
    const { width, height } = this.rays;
    if (!this.image || this.image.width !== width || this.image.height !== height) {
      this.background.width = width;
      this.background.height = height;
      this.image = this.backgroundContext.createImageData(width, height);
    }
    if (rebuilt || this.backgroundView !== view) {
      this.rays.fill(view, this.image.data);
      this.backgroundContext.putImageData(this.image, 0, 0);
      this.backgroundView = view;
    }
    this.context.drawImage(this.background, 0, 0, port.width, port.height);
  }

  strokeCurve(curve, view, port) {
    const ctx = this.context;
    ctx.beginPath();
    let last;
    for (const [a, b] of traceCurve(curve, view, port)) {
      if (!last || Math.hypot(last[0] - a[0], last[1] - a[1]) > 1e-6) ctx.moveTo(...a);
      ctx.lineTo(...b);
      last = b;
    }
    ctx.stroke();
  }

  draw(view, scene, options, metrics) {
    const { width, height, context: ctx } = this;
    if (!width || !height) return;
    const start = metrics && performance.now();
    const port = viewport(view, width, height);
    this.paintBackground(view, port);
    const backdrop = metrics && performance.now();
    const visible = projectPoints(scene, view, port);
    const projected = metrics && performance.now();

    if (options.grid) {
      ctx.strokeStyle = '#779bb849';
      ctx.lineWidth = 0.7;
      for (const curve of grid) this.strokeCurve(curve, view, port);
    }
    ctx.strokeStyle = '#9ac3cd91';
    ctx.lineWidth = 1;
    this.strokeCurve(horizon, view, port);

    if (this.catalogue !== scene.catalogue) {
      this.catalogue = scene.catalogue;
      this.styles = new Map(scene.catalogue.map(object => [object.id, pointStyle(object)]));
    }
    let selected;
    for (const point of visible) {
      const { object, x, y } = point;
      if (object.id === options.selected) selected = point;
      const { radius, halo, fill, alpha } = this.styles.get(object.id);
      if (halo) {
        ctx.fillStyle = halo;
        ctx.beginPath();
        ctx.arc(x, y, radius + 2.2, 0, 2 * Math.PI);
        ctx.fill();
      }
      ctx.fillStyle = fill;
      if (alpha !== 1) ctx.globalAlpha = alpha;
      ctx.beginPath();
      ctx.arc(x, y, radius, 0, 2 * Math.PI);
      ctx.fill();
      if (alpha !== 1) ctx.globalAlpha = 1;
    }
    if (selected) {
      ctx.strokeStyle = '#f1c994';
      ctx.beginPath();
      ctx.arc(selected.x, selected.y, 7, 0, 2 * Math.PI);
      ctx.stroke();
    }

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '600 12px system-ui, sans-serif';
    ctx.fillStyle = '#d3e5e9';
    for (const { key, direction } of cardinals) {
      const xy = pixelOf(view, port, direction);
      if (!xy) continue;
      let [x, y] = xy;
      if (view.allSky) {
        const dx = x - port.cx;
        const dy = y - port.cy;
        const r = Math.hypot(dx, dy);
        x += 13 * dx / r;
        y += 13 * dy / r;
      } else {
        y += 13;
      }
      if (x > 12 && x < width - 12 && y > 8 && y < height - 8) ctx.fillText(options.labels[key], x, y);
    }

    const beforeBodies = metrics && performance.now();
    if (scene.bodies?.length) this.bodyRenderer.draw(ctx, this.canvas, view, port, scene.bodies, options.selected);

    if (metrics) {
      const done = performance.now();
      Object.assign(metrics, {
        background: backdrop - start,
        projection: projected - backdrop,
        drawing: beforeBodies - projected,
        bodies: done - beforeBodies,
        total: done - start,
        visible: visible.length,
      });
    }
  }

}
