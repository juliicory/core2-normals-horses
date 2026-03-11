// Runs in the browser renderer context — no Node.js APIs.
// Exposed as window.generateNormalMap for use by renderer.js.

// precomputedDepthMap — optional Float32Array (or plain Array) of length
//   depthWidth * depthHeight, values 0-1 where 1 = closest.  When provided,
//   Step 1 (layer-based depth) is skipped and this map is used directly,
//   bilinear-upscaled to image dimensions if sizes differ.
// depthWidth / depthHeight — dimensions of precomputedDepthMap; 0 means
//   assume the map already matches the image dimensions.
function generateNormalMap(imageElement, _sceneAnalysis,
                           precomputedDepthMap = null,
                           depthWidth = 0, depthHeight = 0) {
  const width  = imageElement.naturalWidth;
  const height = imageElement.naturalHeight;

  const canvas = document.createElement('canvas');
  canvas.width  = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');

  // ── Step 1: Build float depth map ──────────────────────────────────────────
  const depth = new Float32Array(width * height);

  if (precomputedDepthMap) {
    // Use MiDaS output directly, upscaling if dimensions differ.
    const srcW = depthWidth  || width;
    const srcH = depthHeight || height;
    const src  = precomputedDepthMap instanceof Float32Array
      ? precomputedDepthMap
      : new Float32Array(precomputedDepthMap);

    if (srcW === width && srcH === height) {
      depth.set(src);
    } else {
      // Bilinear upscale (single channel).
      const xScale = srcW / width;
      const yScale = srcH / height;
      for (let row = 0; row < height; row++) {
        for (let col = 0; col < width; col++) {
          const sx = (col + 0.5) * xScale - 0.5;
          const sy = (row + 0.5) * yScale - 0.5;
          const x0 = Math.max(0, Math.floor(sx));
          const y0 = Math.max(0, Math.floor(sy));
          const x1 = Math.min(srcW - 1, x0 + 1);
          const y1 = Math.min(srcH - 1, y0 + 1);
          const fx = sx - x0, fy = sy - y0;
          depth[row * width + col] =
            src[y0 * srcW + x0] * (1 - fx) * (1 - fy) +
            src[y0 * srcW + x1] *      fx  * (1 - fy) +
            src[y1 * srcW + x0] * (1 - fx) *      fy  +
            src[y1 * srcW + x1] *      fx  *      fy;
        }
      }
    }
  } else {
    // Fallback: flat mid-depth when no precomputed map is available.
    depth.fill(0.5);
  }

  // ── Step 2: 3×3 Gaussian blur ───────────────────────────────────────────────
  const gaussKernel = [1, 2, 1,
                       2, 4, 2,
                       1, 2, 1];

  const blurred = new Float32Array(width * height);

  for (let row = 0; row < height; row++) {
    for (let col = 0; col < width; col++) {
      let sum = 0, totalWeight = 0, ki = 0;
      for (let ky = -1; ky <= 1; ky++) {
        for (let kx = -1; kx <= 1; kx++) {
          const ny = row + ky, nx = col + kx;
          if (ny >= 0 && ny < height && nx >= 0 && nx < width) {
            const kw = gaussKernel[ki];
            sum         += depth[ny * width + nx] * kw;
            totalWeight += kw;
          }
          ki++;
        }
      }
      blurred[row * width + col] = sum / totalWeight;
    }
  }

  // ── Steps 3–6: Sobel → normalise → encode RGBA ─────────────────────────────
  const sobelX = [-1,  0,  1,
                  -2,  0,  2,
                  -1,  0,  1];

  const sobelY = [-1, -2, -1,
                   0,  0,  0,
                   1,  2,  1];

  const dZ = 0.3;
  const imageData = ctx.createImageData(width, height);
  const pixels    = imageData.data;

  for (let row = 0; row < height; row++) {
    for (let col = 0; col < width; col++) {
      let gx = 0, gy = 0, ki = 0;
      for (let ky = -1; ky <= 1; ky++) {
        for (let kx = -1; kx <= 1; kx++) {
          // Clamp at borders instead of skipping, so edge pixels stay consistent.
          const sy  = Math.max(0, Math.min(height - 1, row + ky));
          const sx  = Math.max(0, Math.min(width  - 1, col + kx));
          const val = blurred[sy * width + sx];
          gx += val * sobelX[ki];
          gy += val * sobelY[ki];
          ki++;
        }
      }

      const len = Math.sqrt(gx * gx + gy * gy + dZ * dZ);
      const nx  = gx / len;
      const ny  = gy / len;
      const nz  = dZ / len;

      const idx       = (row * width + col) * 4;
      pixels[idx]     = Math.round((nx * 0.5 + 0.5) * 255);
      pixels[idx + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      pixels[idx + 2] = Math.round((nz * 0.5 + 0.5) * 255);
      pixels[idx + 3] = 255;
    }
  }

  // ── Step 7: Write pixels and return data URL ────────────────────────────────
  ctx.putImageData(imageData, 0, 0);
  return canvas.toDataURL('image/png');
}

window.generateNormalMap = generateNormalMap;
