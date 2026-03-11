# Run with: python scripts/export-zoedepth.py

import subprocess
import sys
import os

# ── 1. Install dependencies ───────────────────────────────────────────────────
subprocess.check_call([
    sys.executable, "-m", "pip", "install",
    "torch", "torchvision", "timm==0.6.7", "huggingface_hub", "onnx", "onnxscript"
])

import torch

# ── 2. Load ZoeDepth ZoeD_N (pretrained, NYU — best for general indoor/outdoor)
print("\nLoading ZoeDepth ZoeD_N from torch.hub (downloads ~500 MB on first run)...")
model = torch.hub.load("isl-org/ZoeDepth", "ZoeD_N", pretrained=True)
model.eval()
print("Model loaded.")

# ── 3. Extract the pure DPT neural network (model.core.core) ─────────────────
# MidasCore.forward() runs numpy-based Resize preprocessing which breaks ONNX
# tracing when dynamic_axes makes shape values symbolic.  model.core.core is
# the raw DPT encoder-decoder with no numpy ops — fully traceable.
# We do our own resizing to 384×384 in JavaScript before passing to the model.
dpt = model.core.core
dpt.eval()

# Fixed 384×384 input — no dynamic axes, avoids all shape-arithmetic issues.
# Input must be ImageNet-normalised RGB float32.
dummy = torch.randn(1, 3, 384, 384)

# ── 4. Export to ONNX ─────────────────────────────────────────────────────────
out_path = os.path.join(os.path.dirname(__file__), "..", "assets", "models", "zoedepth.onnx")
out_path = os.path.normpath(out_path)

print(f"\nExporting to {out_path} ...")
with torch.no_grad():
    torch.onnx.export(
        dpt,
        dummy,
        out_path,
        opset_version=14,
        input_names=["input"],
        output_names=["depth"],
        dynamo=False,
    )

# ── 5. Report file size ───────────────────────────────────────────────────────
size_mb = os.path.getsize(out_path) / (1024 * 1024)
print(f"\nDone. {out_path}")
print(f"File size: {size_mb:.1f} MB")
