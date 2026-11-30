// Colour maths shared by the browser tool and the Node tests.
// All "linear" values are linear-light sRGB in 0..1 (values above 1 are allowed after calibration).

// Reflectance assigned to the white paper after calibration.
export const PAPER_TARGET = 0.8;

export function srgbToLinear(v) {
  const c = v / 255;
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

export function luminance([r, g, b]) {
  return 0.2126729 * r + 0.7151522 * g + 0.072175 * b;
}

const D65 = [0.95047, 1.0, 1.08883];

function labF(t) {
  return t > 216 / 24389 ? Math.cbrt(t) : ((24389 / 27) * t + 16) / 116;
}

// Linear sRGB -> CIE L*a*b* (D65).
export function linearToLab([r, g, b]) {
  const x = 0.4124564 * r + 0.3575761 * g + 0.1804375 * b;
  const y = 0.2126729 * r + 0.7151522 * g + 0.072175 * b;
  const z = 0.0193339 * r + 0.119192 * g + 0.9503041 * b;
  const fx = labF(x / D65[0]);
  const fy = labF(y / D65[1]);
  const fz = labF(z / D65[2]);
  return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
}

export function chroma([, a, b]) {
  return Math.hypot(a, b);
}

// Hue angle in degrees, 0..360. For skin, higher means more yellow (warm), lower more pink (cool).
export function hueDeg([, a, b]) {
  const h = (Math.atan2(b, a) * 180) / Math.PI;
  return h < 0 ? h + 360 : h;
}

// CIE76 colour difference.
export function deltaE(p, q) {
  return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
}

// White-reference correction: per-channel gains that turn the paper into a neutral grey of
// PAPER_TARGET reflectance. Fixes white balance and exposure in one step.
export function calibrate(rgb, paper) {
  return rgb.map((v, i) => (v * PAPER_TARGET) / paper[i]);
}

// Mean linear colour of a pixel sample after dropping the darkest and brightest quarters
// (shadows, stray hairs, specular highlights). `pixels` is an array of linear [r, g, b].
export function robustMean(pixels) {
  if (pixels.length === 0) return null;
  const sorted = pixels.map((p) => ({ p, y: luminance(p) })).sort((u, v) => u.y - v.y);
  const from = Math.floor(sorted.length * 0.25);
  const to = Math.max(from + 1, Math.ceil(sorted.length * 0.75));
  const sum = [0, 0, 0];
  for (let i = from; i < to; i++) {
    sum[0] += sorted[i].p[0];
    sum[1] += sorted[i].p[1];
    sum[2] += sorted[i].p[2];
  }
  const n = to - from;
  return [sum[0] / n, sum[1] / n, sum[2] / n];
}
