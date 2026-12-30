// Runs the pothole detector on the phone. The photo never leaves the device.
/* global ort */
const SIZE = 416;
export const THRESHOLD = 0.25; // set from the validation split, see training/evaluate.py
let session;

export async function load(onProgress) {
  if (session) return session;
  const r = await fetch('model/pothole.onnx');
  if (!r.ok) throw new Error('model ' + r.status);
  const total = +r.headers.get('content-length') || 0, rd = r.body.getReader(), parts = [];
  let got = 0;
  for (;;) { const { done, value } = await rd.read(); if (done) break; parts.push(value); got += value.length; onProgress?.(got, total); }
  ort.env.wasm.numThreads = 1;
  ort.env.wasm.wasmPaths = new URL('vendor/', document.baseURI).href;
  session = await ort.InferenceSession.create(await new Blob(parts).arrayBuffer(), { executionProviders: ['wasm'] });
  return session;
}

export function decode(d, r, threshold) {
  const c = [];
  for (let i = 0; i < d.length; i += 6) {
    const s = d[i + 4] * d[i + 5];
    if (s >= threshold) c.push({ x: (d[i] - d[i + 2] / 2) / r, y: (d[i + 1] - d[i + 3] / 2) / r, w: d[i + 2] / r, h: d[i + 3] / r, score: s });
  }
  c.sort((a, b) => b.score - a.score);
  const keep = [];
  for (const b of c) if (!keep.some(k => overlap(k, b) > 0.45)) keep.push(b);
  return keep;
}
function overlap(a, b) {
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x), h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  if (w <= 0 || h <= 0) return 0;
  return w * h / (a.w * a.h + b.w * b.h - w * h);
}

/** src: canvas. Returns boxes in canvas pixels. */
export async function detect(src, onProgress, threshold = THRESHOLD) {
  const s = await load(onProgress);
  const r = Math.min(SIZE / src.width, SIZE / src.height), c = document.createElement('canvas');
  c.width = c.height = SIZE;
  const g = c.getContext('2d', { willReadFrequently: true });
  g.fillStyle = 'rgb(114,114,114)'; g.fillRect(0, 0, SIZE, SIZE);
  g.imageSmoothingQuality = 'high';
  g.drawImage(src, 0, 0, Math.round(src.width * r), Math.round(src.height * r));
  const px = g.getImageData(0, 0, SIZE, SIZE).data, n = SIZE * SIZE, x = new Float32Array(3 * n);
  for (let i = 0; i < n; i++) { x[i] = px[i * 4 + 2]; x[n + i] = px[i * 4 + 1]; x[2 * n + i] = px[i * 4]; } // BGR, 0-255
  const out = await s.run({ images: new ort.Tensor('float32', x, [1, 3, SIZE, SIZE]) });
  return decode(out.output.data, r, threshold).map(b => {
    const X = Math.max(0, b.x), Y = Math.max(0, b.y);
    return { ...b, x: X, y: Y, w: Math.min(src.width, b.x + b.w) - X, h: Math.min(src.height, b.y + b.h) - Y };
  });
}
