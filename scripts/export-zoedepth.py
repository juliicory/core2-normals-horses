# Run with: python scripts/export-zoedepth.py

import subprocess
import sys
import os

# ── 1. Install dependencies ───────────────────────────────────────────────────
subprocess.check_call([
    sys.executable, "-m", "pip", "install",
    "torch", "torchvision", "timm==0.6.7", "huggingface_hub", "onnx",
])

import torch

# ── 2. Patch torch.Tensor.unflatten ──────────────────────────────────────────
# timm 0.6.7's DPT reassemble stage calls
#   x.unflatten(2, torch.Size([patch_h, patch_w]))
# where patch_h / patch_w can arrive as torch.Tensor objects on newer PyTorch
# builds (e.g. when computed via shape arithmetic that returns a Tensor).
# PyTorch 2.x raises TypeError for tensor-typed sizes.  We intercept every
# call and coerce the elements to plain Python ints before dispatching.
_orig_unflatten = torch.Tensor.unflatten

def _safe_unflatten(self, dim, sizes):
    if isinstance(sizes, (list, tuple, torch.Size)):
        sizes = tuple(
            int(s.item()) if isinstance(s, torch.Tensor) else int(s)
            for s in sizes
        )
    return _orig_unflatten(self, dim, sizes)

torch.Tensor.unflatten = _safe_unflatten
print("Patched torch.Tensor.unflatten to accept Tensor-typed sizes.")

# ── 3. Load ZoeDepth ZoeD_N ───────────────────────────────────────────────────
print("\nLoading ZoeDepth ZoeD_N from torch.hub (downloads ~500 MB on first run)...")
model = torch.hub.load("isl-org/ZoeDepth", "ZoeD_N", pretrained=True)
model.eval()
print("Model loaded.")

# ── 4. Extract the pure DPT encoder-decoder (no numpy preprocessing) ─────────
dpt = model.core.core
dpt.eval()

dummy = torch.randn(1, 3, 384, 384)

# Warm-up run to trigger any lazy init and verify forward works.
print("\nWarm-up forward pass ...")
with torch.no_grad():
    out = dpt(dummy)
print(f"Forward OK — output shape: {out.shape if hasattr(out, 'shape') else [o.shape for o in out]}")

# ── 5. Export to ONNX ─────────────────────────────────────────────────────────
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

# ── 6. Report file size ───────────────────────────────────────────────────────
size_mb = os.path.getsize(out_path) / (1024 * 1024)
print(f"\nDone. {out_path}")
print(f"File size: {size_mb:.1f} MB")
