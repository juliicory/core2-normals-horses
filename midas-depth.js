// Runs in the Electron main process (Node.js).
// Supports MiDaS v3.1 (DPT models) and v2.1 small, selected by which file exists.
//
// model-large.onnx  →  DPT model (e.g. dpt_beit_large_512.onnx from MiDaS-master/weights)
//                       Normalization: mean/std = [0.5, 0.5, 0.5]  (per model_loader.py)
//                       Input resolution: 512×512
//
// model-small.onnx  →  MiDaS v2.1 small (fallback, already in repo)
//                       Normalization: ImageNet mean/std
//                       Input resolution: 256×256

const ort  = require('onnxruntime-node');
const path = require('path');
const fs   = require('fs');

const MODEL_LARGE = path.join(__dirname, 'model-large.onnx');
const MODEL_SMALL = path.join(__dirname, 'model-small.onnx');

const USE_LARGE  = fs.existsSync(MODEL_LARGE);
const MODEL_PATH = USE_LARGE ? MODEL_LARGE : MODEL_SMALL;
const MODEL_SIZE = USE_LARGE ? 512 : 256;

// Normalization per MiDaS model_loader.py:
//   DPT models (dpt_*):    mean = std = 0.5
//   MiDaS v2.1 (midas_*):  ImageNet stats
const MEAN = USE_LARGE ? [0.5, 0.5, 0.5]             : [0.485, 0.456, 0.406];
const STD  = USE_LARGE ? [0.5, 0.5, 0.5]             : [0.229, 0.224, 0.225];

// Lazy-loaded session — created once and reused.
let _session = null;

async function _getSession() {
  if (!_session) {
    console.log('[MiDaS] Loading model:', MODEL_PATH, `(${MODEL_SIZE}×${MODEL_SIZE})`);
    _session = await ort.InferenceSession.create(MODEL_PATH);
  }
  return _session;
}

// Bilinear resize for a flat Float32Array in HWC layout (channels last).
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
      const fx = sx - x0;
      const fy = sy - y0;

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

// rgbFloat32 — Float32Array of HWC RGB pixels, each channel normalised 0-1.
// Returns Float32Array of length width*height, values 0-1 where 1 = closest.
async function runMidasDepth(rgbFloat32, width, height) {
  const session = await _getSession();

  // ── Resize input to model resolution ─────────────────────────────────────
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
  const raw    = result[outputName].data;  // Float32Array, shape [1,H,W] or [H,W]

  // Extract the MODEL_SIZE² depth values (handles both [H,W] and [1,H,W]).
  const N = MODEL_SIZE * MODEL_SIZE;
  const depthModel = new Float32Array(N);
  const offset = raw.length - N;
  for (let i = 0; i < N; i++) depthModel[i] = raw[offset + i];

  // ── Resize depth back to original dimensions (single channel) ────────────
  const depthFull = _bilinearResize(depthModel, MODEL_SIZE, MODEL_SIZE, width, height, 1);

  // ── Normalise to 0-1 ─────────────────────────────────────────────────────
  // MiDaS outputs inverse depth: higher value = closer to camera.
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

module.exports = { runMidasDepth };
