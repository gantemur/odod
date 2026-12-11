import { bodyProjection, LIT_DISC, markerUnoccluded, OUTSIDE_DISC, shadeRay, UNSHADED_DISC } from './geometry/bodies.js';
import { projections, stereographicRay, unproject } from './geometry/projection.js';
import { dot, toView, UP } from './geometry/sphere.js';

const MAX_RASTER_SIDE = 384;
const DARK = [24, 29, 44];
const LIT = [209, 226, 247];
const GLOWING = [255, 221, 149];
const UNKNOWN = [119, 139, 162];

export function rasterRegion(bounds, port, backingWidth, backingHeight) {
  const sx = backingWidth / port.width;
  const sy = backingHeight / port.height;
  const left = Math.max(0, Math.floor(bounds.left * sx) - 1);
  const top = Math.max(0, Math.floor(bounds.top * sy) - 1);
  const right = Math.min(backingWidth, Math.ceil(bounds.right * sx) + 1);
  const bottom = Math.min(backingHeight, Math.ceil(bounds.bottom * sy) + 1);
  const width = right - left;
  const height = bottom - top;
  const scalar = Math.min(1, MAX_RASTER_SIDE / Math.max(width, height));
  return {
    x: left / sx, y: top / sy, width: width / sx, height: height / sy,
    w: Math.max(1, Math.ceil(width * scalar)), h: Math.max(1, Math.ceil(height * scalar)),
  };
}

export function rasterizeBody(body, view, port, region, classes, pixels, stride) {
  const horizon = toView(view.camera, UP);
  const { w, h } = region;
  const x0 = (region.x - port.cx) / port.scale;
  const y0 = (port.cy - region.y) / port.scale;
  const dx = region.width / w / port.scale;
  const dy = region.height / h / port.scale;
  const reused = [0, 0, 0];
  const inverse = port.projection === projections.stereographic
    ? (x, y) => stereographicRay(x, y, reused)
    : (x, y) => unproject(port.projection, [x, y]);
  const colour = classification => classification === LIT_DISC
    ? (body.selfLuminous ? GLOWING : LIT)
    : classification === UNSHADED_DISC ? UNKNOWN : DARK;
  const sample = (x, y) => {
    const q = inverse(x0 + x * dx, y0 - y * dy);
    return q ? shadeRay(body, q, dot(q, horizon) >= 0) : OUTSIDE_DISC;
  };

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) classes[y * w + x] = sample(x + 0.5, y + 0.5);
  }

  const tiny = w <= 8 && h <= 8;
  const samples = tiny ? 4 : 2;
  const area = samples * samples;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      const value = classes[i];
      const dest = 4 * (y * stride + x);
      const edge = tiny ||
        (x > 0 && value !== classes[i - 1]) || (x + 1 < w && value !== classes[i + 1]) ||
        (y > 0 && value !== classes[i - w]) || (y + 1 < h && value !== classes[i + w]);

      if (!edge) {
        const rgb = colour(value);
        pixels[dest] = rgb[0];
        pixels[dest + 1] = rgb[1];
        pixels[dest + 2] = rgb[2];
        pixels[dest + 3] = value === OUTSIDE_DISC ? 0 : 255;
        continue;
      }

      let count = 0;
      let red = 0;
      let green = 0;
      let blue = 0;
      for (let j = 0; j < samples; j++) {
        for (let k = 0; k < samples; k++) {
          const hit = sample(x + (k + 0.5) / samples, y + (j + 0.5) / samples);
          if (hit === OUTSIDE_DISC) continue;
          const rgb = colour(hit);
          red += rgb[0];
          green += rgb[1];
          blue += rgb[2];
          count++;
        }
      }
      pixels[dest] = count ? red / count : 0;
      pixels[dest + 1] = count ? green / count : 0;
      pixels[dest + 2] = count ? blue / count : 0;
      pixels[dest + 3] = 255 * count / area;
    }
  }
}

export class BodyRenderer {
  constructor(document) {
    this.bitmap = document.createElement('canvas');
    this.context = this.bitmap.getContext('2d');
  }

  ensureCapacity(w, h) {
    if (this.image && this.image.width >= w && this.image.height >= h) return;
    this.bitmap.width = Math.max(this.image?.width ?? 0, Math.ceil(w / 16) * 16);
    this.bitmap.height = Math.max(this.image?.height ?? 0, Math.ceil(h / 16) * 16);
    this.image = this.context.createImageData(this.bitmap.width, this.bitmap.height);
    this.classes = new Int8Array(this.bitmap.width * this.bitmap.height);
  }

  draw(ctx, canvas, view, port, bodies, selected) {
    const markers = [];
    for (const [i, body] of bodies.entries()) {
      if (body.direction[2] <= -body.sinRadius) continue;
      const bounds = bodyProjection(body, view, port);
      if (!bounds) continue;
      const region = rasterRegion(bounds, port, canvas.width, canvas.height);
      this.ensureCapacity(region.w, region.h);
      rasterizeBody(bounds.inView, view, port, region, this.classes, this.image.data, this.image.width);
      this.context.putImageData(this.image, 0, 0, 0, 0, region.w, region.h);
      ctx.drawImage(this.bitmap, 0, 0, region.w, region.h, region.x, region.y, region.width, region.height);
      if (bounds.marker && markerUnoccluded(bodies, i)) markers.push({ body, center: bounds.center });
    }
    for (const { body, center: [x, y] } of markers) {
      ctx.strokeStyle = body.id === selected ? '#f3c98d' : '#89c0be';
      ctx.lineWidth = 1;
      ctx.beginPath();
      const r = 5;
      ctx.moveTo(x, y - r);
      ctx.lineTo(x + r, y);
      ctx.lineTo(x, y + r);
      ctx.lineTo(x - r, y);
      ctx.closePath();
      ctx.stroke();
    }
  }
}
