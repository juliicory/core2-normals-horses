// Depth estimation using ZoeDepth's DPT backbone (ONNX, main process only).
//
// Model:  assets/models/zoedepth.onnx
//   Exported from model.core.core (the raw DPT encoder-decoder inside ZoeDepth).
//   Generate it once with:  python scripts/export-zoedepth.py
//
// Input:  384×384, CHW float32, normalised with mean=std=0.5
//         i.e. pixel = (rgb_0_1 - 0.5) / 0.5  →  range [-1, 1]
//
// Output: 384×384 inverse-depth map (higher = closer).
//         We resize back to the original image resolution and normalise to [0,1].

const ort  = require('onnxruntime-node');
const path = require('path');
const fs   = require('fs');

const MODEL_PATH = path.join(__dirname, 'assets', 'models', 'zoedepth.onnx');
const MODEL_SIZE = 384;           // fixed input resolution used at export time
const MEAN       = [0.5, 0.5, 0.5];
const STD        = [0.5, 0.5, 0.5];

// Lazy-loaded session — created once and reused across calls.
let _session = null;

async function _getSession() {
  if (!_session) {
    if (!fs.existsSync(MODEL_PATH)) {
      throw new Error(
        `ZoeDepth model not found at ${MODEL_PATH}.\n` +
        `Run:  python scripts/export-zoedepth.py`
      );
    }
    console.log('[ZoeDepth] Loading model:', MODEL_PATH);
    _session = await ort.InferenceSession.create(MODEL_PATH);
  }
  return _session;
}

// Bilinear resize — Float32Array in HWC layout (channels last).
function _bilinearResize(src, srcW, srcH, dstW, dstH, channels) {
  const dst    = new Float32Array(dstW * dstH * channels);
  const xScale = srcW / dstW;
  const yScale = srcH / dstH;

  for (let dy = 0; dy < dstH; dy++) {
    for (let dx = 0; dx < dstW; dx++) {
      const sx = (dx + 0.5) * xScale - 0.5;
      const sy = (dy + 0.5) * yScale - 0.5;
      const x0 = Math.max(0, Math.floor(sx));
      const y0 = Math.max(0, Math.floor(sy));
      const x1 = Math.min(srcW - 1, x0 + 1);
      const y1 = Math.min(srcH - 1, y0 + 1);
      const fx  = sx - x0;
      const fy  = sy - y0;

      for (let c = 0; c < channels; c++) {
        const v00 = src[(y0 * srcW + x0) * channels + c];
        const v10 = src[(y0 * srcW + x1) * channels + c];
        const v01 = src[(y1 * srcW + x0) * channels + c];
        const v11 = src[(y1 * srcW + x1) * channels + c];
        dst[(dy * dstW + dx) * channels + c] =
          v00 * (1 - fx) * (1 - fy) +
          v10 *      fx  * (1 - fy) +
          v01 * (1 - fx) *      fy  +
          v11 *      fx  *      fy;
      }
    }
  }
  return dst;
}

// rgbFloat32 — Float32Array HWC, each channel in [0, 1].
// Returns Float32Array length width*height, values [0, 1] where 1 = closest.
async function runDepth(rgbFloat32, width, height) {
  const session = await _getSession();

  // ── Resize to model input resolution ─────────────────────────────────────
  const resized = _bilinearResize(rgbFloat32, width, height, MODEL_SIZE, MODEL_SIZE, 3);

  // ── Normalise and convert HWC → CHW ──────────────────────────────────────
  const chw = new Float32Array(3 * MODEL_SIZE * MODEL_SIZE);
  for (let y = 0; y < MODEL_SIZE; y++) {
    for (let x = 0; x < MODEL_SIZE; x++) {
      for (let c = 0; c < 3; c++) {
        const val = resized[(y * MODEL_SIZE + x) * 3 + c];
        chw[c * MODEL_SIZE * MODEL_SIZE + y * MODEL_SIZE + x] =
          (val - MEAN[c]) / STD[c];
      }
    }
  }

  // ── Run inference ─────────────────────────────────────────────────────────
  const inputName  = session.inputNames[0];
  const outputName = session.outputNames[0];
  const tensor = new ort.Tensor('float32', chw, [1, 3, MODEL_SIZE, MODEL_SIZE]);
  const result = await session.run({ [inputName]: tensor });
  const raw    = result[outputName].data;  // Float32Array, shape [H,W] or [1,H,W]

  // Extract MODEL_SIZE² depth values (handles both [H,W] and [1,H,W] shapes).
  const N = MODEL_SIZE * MODEL_SIZE;
  const depthModel = new Float32Array(N);
  const offset = raw.length - N;
  for (let i = 0; i < N; i++) depthModel[i] = raw[offset + i];

  // ── Resize depth map back to original image dimensions ────────────────────
  const depthFull = _bilinearResize(depthModel, MODEL_SIZE, MODEL_SIZE, width, height, 1);

  // ── Normalise to [0, 1] ───────────────────────────────────────────────────
  let min = Infinity, max = -Infinity;
  for (let i = 0; i < depthFull.length; i++) {
    if (depthFull[i] < min) min = depthFull[i];
    if (depthFull[i] > max) max = depthFull[i];
  }
  const range = max - min || 1;
  const normalized = new Float32Array(depthFull.length);
  for (let i = 0; i < depthFull.length; i++) {
    normalized[i] = (depthFull[i] - min) / range;
  }

  return normalized;
}

module.exports = { runDepth };
