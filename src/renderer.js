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

export function projectPoints(scene, view, port) {
  const visible = [];
  for (const object of scene) {
    if (object.direction[2] < 0) continue;
    const xy = pixelOf(view, port, object.direction);
    if (xy && xy[0] >= 0 && xy[0] <= port.width && xy[1] >= 0 && xy[1] <= port.height) {
      visible.push({ object, x: xy[0], y: xy[1] });
    }
  }
  return visible;
}

export class Renderer {
  constructor(canvas, scene) {
    this.canvas = canvas;
    this.context = canvas.getContext('2d', { alpha: false });
    this.background = canvas.ownerDocument.createElement('canvas');
    this.backgroundContext = this.background.getContext('2d');
    this.scene = scene;
    this.visible = [];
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
    const { width, height } = port;
    const cached = this.backgroundView;
    if (!cached || cached.view !== view || cached.width !== width || cached.height !== height) {
      const reduction = Math.min(1, 380 / Math.max(width, height));
      const w = Math.max(1, Math.round(width * reduction));
      const h = Math.max(1, Math.round(height * reduction));
      this.background.width = w;
      this.background.height = h;
      const image = this.backgroundContext.createImageData(w, h);
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const px = (x + 0.5) * width / w;
          const py = (y + 0.5) * height / h;
          const direction = directionAt(view, port, px, py);
          const i = 4 * (y * w + x);
          if (!direction || (view.allSky && direction[2] < 0)) {
            image.data[i] = 7;
            image.data[i + 1] = 15;
            image.data[i + 2] = 23;
          } else if (direction[2] < 0) {
            const light = 1 + direction[2];
            image.data[i] = 11 + 5 * light;
            image.data[i + 1] = 22 + 8 * light;
            image.data[i + 2] = 29 + 9 * light;
          } else {
            const haze = (1 - direction[2]) ** 2;
            const glow = Math.max(0, 1 - Math.hypot(x / w - 0.61, y / h - 0.37));
            image.data[i] = 8 + 12 * haze + 4 * glow;
            image.data[i + 1] = 22 + 22 * haze + 6 * glow;
            image.data[i + 2] = 36 + 27 * haze + 12 * glow;
          }
          image.data[i + 3] = 255;
        }
      }
      this.backgroundContext.putImageData(image, 0, 0);
      this.backgroundView = { view, width, height };
    }
    this.context.drawImage(this.background, 0, 0, width, height);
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

  draw(view, options, metrics) {
    const { width, height, context: ctx } = this;
    if (!width || !height) return;
    const start = metrics && performance.now();
    const port = viewport(view, width, height);
    this.paintBackground(view, port);
    const backdrop = metrics && performance.now();
    this.visible = projectPoints(this.scene, view, port);
    const projected = metrics && performance.now();

    if (options.grid) {
      ctx.strokeStyle = '#779bb849';
      ctx.lineWidth = 0.7;
      for (const curve of grid) this.strokeCurve(curve, view, port);
    }
    ctx.strokeStyle = '#9ac3cd91';
    ctx.lineWidth = 1;
    this.strokeCurve(horizon, view, port);

    const selected = this.visible.find(item => item.object.id === options.selected);
    for (const { object, x, y } of this.visible) {
      const flux = 10 ** (-0.4 * object.magnitude);
      const brightness = Math.sqrt(flux);
      const radius = 0.38 + 2.35 * brightness;
      if (brightness > 0.43) {
        ctx.fillStyle = `rgba(155,210,251,${brightness * 0.13})`;
        ctx.beginPath();
        ctx.arc(x, y, radius + 2.2, 0, 2 * Math.PI);
        ctx.fill();
      }
      ctx.fillStyle = `rgba(220,238,255,${Math.min(1, 0.27 + 1.05 * brightness)})`;
      ctx.beginPath();
      ctx.arc(x, y, radius, 0, 2 * Math.PI);
      ctx.fill();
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

    if (metrics) {
      const done = performance.now();
      Object.assign(metrics, {
        background: backdrop - start,
        projection: projected - backdrop,
        drawing: done - projected,
        total: done - start,
        visible: this.visible.length,
      });
    }
  }

  pick(x, y) {
    let result;
    let best = 11;
    for (const point of this.visible) {
      const distance = Math.hypot(x - point.x, y - point.y);
      if (distance < best) {
        best = distance;
        result = point.object;
      }
    }
    return result;
  }
}
