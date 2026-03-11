// Main-process depth analysis using MiDaS only — no cloud API required.

const { nativeImage } = require('electron');
const { runMidasDepth } = require('./midas-depth');

// dataURL — data URL of the image (renderer already has this, no file path needed).
// Returns { depthMap (plain Array), depthWidth, depthHeight }.
async function analyzeWithMidas(dataURL) {
  const img            = nativeImage.createFromDataURL(dataURL);
  const { width, height } = img.getSize();

  if (width === 0 || height === 0) {
    throw new Error('Failed to decode image — unsupported format or empty data URL.');
  }

  const bitmap = img.getBitmap();  // BGRA buffer

  // Convert BGRA → RGB Float32 (0-1)
  const rgbFloat32 = new Float32Array(width * height * 3);
  for (let i = 0; i < width * height; i++) {
    rgbFloat32[i * 3 + 0] = bitmap[i * 4 + 2] / 255;  // R
    rgbFloat32[i * 3 + 1] = bitmap[i * 4 + 1] / 255;  // G
    rgbFloat32[i * 3 + 2] = bitmap[i * 4 + 0] / 255;  // B
  }

  const depthMap = await runMidasDepth(rgbFloat32, width, height);

  return {
    depthMap:    Array.from(depthMap),  // plain Array survives IPC serialisation
    depthWidth:  width,
    depthHeight: height,
  };
}

module.exports = { analyzeWithMidas };
