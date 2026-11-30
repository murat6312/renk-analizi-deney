// Measures skin, hair, iris and white-paper colour in one photo. Runs entirely in the browser.
import { FaceLandmarker, FilesetResolver, ImageSegmenter } from '/vendor/tasks-vision/vision_bundle.mjs';
import { calibrate, linearToLab, luminance, robustMean, srgbToLinear } from '/lib/color.js';

const MODELS = 'https://storage.googleapis.com/mediapipe-models';
const FACE_MODEL = `${MODELS}/face_landmarker/face_landmarker/float16/1/face_landmarker.task`;
const SEGMENT_MODEL = `${MODELS}/image_segmenter/selfie_multiclass_256x256/float32/latest/selfie_multiclass_256x256.tflite`;

const MAX_SIDE = 1600;

// Face mesh landmark indices.
const LM = { top: 10, chin: 152, sideA: 234, sideB: 454, cheekA: 205, cheekB: 425, forehead: 151 };
const IRISES = [
  [468, 469, 470, 471, 472],
  [473, 474, 475, 476, 477],
];

const LINEAR = Float32Array.from({ length: 256 }, (_, v) => srgbToLinear(v));

let face;
let segmenter;
let hairClass = 1;
let faceSkinClass = 3;

export async function loadModels() {
  const fileset = await FilesetResolver.forVisionTasks('/vendor/tasks-vision/wasm');
  face = await FaceLandmarker.createFromOptions(fileset, {
    baseOptions: { modelAssetPath: FACE_MODEL, delegate: 'CPU' },
    runningMode: 'IMAGE',
    numFaces: 1,
  });
  segmenter = await ImageSegmenter.createFromOptions(fileset, {
    baseOptions: { modelAssetPath: SEGMENT_MODEL, delegate: 'CPU' },
    runningMode: 'IMAGE',
    outputCategoryMask: true,
    outputConfidenceMasks: false,
  });
  const labels = segmenter.getLabels();
  if (labels.includes('hair')) hairClass = labels.indexOf('hair');
  if (labels.includes('face-skin')) faceSkinClass = labels.indexOf('face-skin');
}

const dist = (p, q) => Math.hypot(p.x - q.x, p.y - q.y);

// Returns { ok: true, raw, cal, paper, canvas, overlay } or { ok: false, reason, canvas }.
export function analyzePhoto(bitmap) {
  const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
  const W = Math.round(bitmap.width * scale);
  const H = Math.round(bitmap.height * scale);
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(bitmap, 0, 0, W, H);
  const data = ctx.getImageData(0, 0, W, H).data;

  const landmarks = face.detect(canvas).faceLandmarks[0];
  if (!landmarks) return { ok: false, reason: 'no-face', canvas };
  const pt = (i) => ({ x: landmarks[i].x * W, y: landmarks[i].y * H });
  const faceW = dist(pt(LM.sideA), pt(LM.sideB));
  const faceH = dist(pt(LM.top), pt(LM.chin));
  const chin = pt(LM.chin);

  const segmented = segmenter.segment(canvas);
  const mask = segmented.categoryMask;
  const classes = Uint8Array.from(mask.getAsUint8Array());
  const mw = mask.width;
  const mh = mask.height;
  segmented.close();
  const classAt = (x, y) => classes[Math.floor((y * mh) / H) * mw + Math.floor((x * mw) / W)];

  const inside = (x, y) => x >= 0 && y >= 0 && x < W && y < H;
  const linearAt = (x, y) => {
    const i = (y * W + x) * 4;
    return [LINEAR[data[i]], LINEAR[data[i + 1]], LINEAR[data[i + 2]]];
  };
  const clippedAt = (x, y) => {
    const i = (y * W + x) * 4;
    return data[i] >= 250 || data[i + 1] >= 250 || data[i + 2] >= 250;
  };

  // Pixels in a disc (or ring) around a point, optionally limited to one segmentation class.
  const disc = (center, rOuter, { rInner = 0, band = Infinity, onlyClass = null } = {}) => {
    const pixels = [];
    const r = Math.ceil(rOuter);
    for (let dy = -r; dy <= r; dy++) {
      if (Math.abs(dy) > band) continue;
      for (let dx = -r; dx <= r; dx++) {
        const d = Math.hypot(dx, dy);
        const x = Math.round(center.x + dx);
        const y = Math.round(center.y + dy);
        if (d > rOuter || d < rInner || !inside(x, y)) continue;
        if (onlyClass !== null && classAt(x, y) !== onlyClass) continue;
        pixels.push(linearAt(x, y));
      }
    }
    return pixels;
  };

  // Skin: both cheeks and the forehead, face-skin pixels only (skips fringes and headscarves).
  const skinSpots = [LM.cheekA, LM.cheekB, LM.forehead].map(pt);
  const skinRadius = 0.07 * faceW;
  const skinPixels = skinSpots.flatMap((c) => disc(c, skinRadius, { onlyClass: faceSkinClass }));
  if (skinPixels.length < 200) return { ok: false, reason: 'no-skin', canvas };
  const skin = robustMean(skinPixels);

  // Hair: every hair-class pixel on a coarse grid.
  const hairPixels = [];
  const stride = Math.max(1, Math.round(Math.max(W, H) / 400));
  for (let y = 0; y < H; y += stride) {
    for (let x = 0; x < W; x += stride) {
      if (classAt(x, y) === hairClass) hairPixels.push(linearAt(x, y));
    }
  }
  const hair = hairPixels.length >= 150 ? robustMean(hairPixels) : null;

  // Iris: a ring around the pupil, left and right sectors only (the eyelids cover top and bottom).
  const irisRings = IRISES.map(([c, ...edge]) => {
    const center = pt(c);
    return { center, r: edge.reduce((s, i) => s + dist(center, pt(i)), 0) / edge.length };
  });
  const irisPixels = irisRings.flatMap(({ center, r }) => disc(center, 0.9 * r, { rInner: 0.45 * r, band: 0.5 * r }));
  const iris = irisPixels.length >= 40 ? robustMean(irisPixels) : null;

  // Paper: held flat against the chest. Take the brightest even, unclipped patch below the chin.
  const zone = {
    x0: Math.max(0, Math.round(chin.x - 0.6 * faceW)),
    x1: Math.min(W, Math.round(chin.x + 0.6 * faceW)),
    y0: Math.max(0, Math.round(chin.y + 0.45 * faceH)),
    y1: Math.min(H, Math.round(chin.y + 1.5 * faceH)),
  };
  const win = Math.max(8, Math.round(0.18 * faceW));
  const overlay = { skinSpots, skinRadius, irisRings, zone, paperRect: null };
  if (zone.y1 - zone.y0 < win || zone.x1 - zone.x0 < win) return { ok: false, reason: 'no-chest', canvas, overlay };

  let paper = null;
  let paperY = 0;
  const step = Math.max(4, Math.round(win / 2));
  for (let y0 = zone.y0; y0 + win <= zone.y1; y0 += step) {
    for (let x0 = zone.x0; x0 + win <= zone.x1; x0 += step) {
      const sum = [0, 0, 0];
      let n = 0;
      let clipped = 0;
      let sumY = 0;
      let sumY2 = 0;
      for (let y = y0; y < y0 + win; y += 2) {
        for (let x = x0; x < x0 + win; x += 2) {
          const p = linearAt(x, y);
          const lum = luminance(p);
          sum[0] += p[0];
          sum[1] += p[1];
          sum[2] += p[2];
          sumY += lum;
          sumY2 += lum * lum;
          n++;
          if (clippedAt(x, y)) clipped++;
        }
      }
      const meanY = sumY / n;
      const spread = Math.sqrt(Math.max(0, sumY2 / n - meanY * meanY));
      if (clipped / n > 0.02 || spread / meanY > 0.06 || meanY <= paperY) continue;
      paperY = meanY;
      paper = sum.map((v) => v / n);
      overlay.paperRect = { x: x0, y: y0, size: win };
    }
  }
  if (!paper) return { ok: false, reason: 'no-paper', canvas, overlay };
  if (paperY < 1.15 * luminance(skin)) return { ok: false, reason: 'paper-dark', canvas, overlay };

  const lab = (rgb) => (rgb ? linearToLab(rgb) : null);
  const calLab = (rgb) => (rgb ? linearToLab(calibrate(rgb, paper)) : null);
  return {
    ok: true,
    raw: { skin: lab(skin), hair: lab(hair), iris: lab(iris) },
    cal: { skin: calLab(skin), hair: calLab(hair), iris: calLab(iris) },
    paper,
    canvas,
    overlay,
  };
}
