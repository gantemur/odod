import { unproject } from './geometry/projection.js';

export class BackgroundRays {
  update(port) {
    const { projection, width, height, scale, cx, cy } = port;
    if (projection === this.projection && width === this.cssWidth && height === this.cssHeight &&
        scale === this.scale && cx === this.cx && cy === this.cy) return false;

    const reduction = Math.min(1, 380 / Math.max(width, height));
    const w = Math.max(1, Math.round(width * reduction));
    const h = Math.max(1, Math.round(height * reduction));
    if (w !== this.width || h !== this.height) {
      this.width = w;
      this.height = h;
      this.rays = new Float64Array(3 * w * h);
      this.valid = new Uint8Array(w * h);
      this.glow = new Float64Array(w * h);
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          this.glow[y * w + x] = Math.max(0, 1 - Math.hypot(x / w - 0.61, y / h - 0.37));
        }
      }
    }

    for (let y = 0; y < h; y++) {
      const Y = (cy - (y + 0.5) * height / h) / scale;
      for (let x = 0; x < w; x++) {
        const X = ((x + 0.5) * width / w - cx) / scale;
        const ray = unproject(projection, [X, Y]);
        const index = y * w + x;
        this.valid[index] = ray ? 1 : 0;
        if (ray) this.rays.set(ray, index * 3);
      }
    }
    Object.assign(this, { projection, cssWidth: width, cssHeight: height, scale, cx, cy });
    return true;
  }

  fill(view, pixels) {
    const { f, r, u } = view.camera;
    const { rays, valid, glow } = this;
    for (let i = 0, j = 0, k = 0; i < valid.length; i++, j += 3, k += 4) {
      const z = r[2] * rays[j] + u[2] * rays[j + 1] + f[2] * rays[j + 2];
      if (!valid[i] || (view.allSky && z < 0)) {
        pixels[k] = 7;
        pixels[k + 1] = 15;
        pixels[k + 2] = 23;
      } else if (z < 0) {
        const light = 1 + z;
        pixels[k] = 11 + 5 * light;
        pixels[k + 1] = 22 + 8 * light;
        pixels[k + 2] = 29 + 9 * light;
      } else {
        const haze = (1 - z) ** 2;
        pixels[k] = 8 + 12 * haze + 4 * glow[i];
        pixels[k + 1] = 22 + 22 * haze + 6 * glow[i];
        pixels[k + 2] = 36 + 27 * haze + 12 * glow[i];
      }
      pixels[k + 3] = 255;
    }
  }
}
