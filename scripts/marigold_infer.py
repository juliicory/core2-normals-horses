# Run with: python scripts/marigold_infer.py <input_path> <output_path>
# Requires: pip install diffusers transformers accelerate torch torchvision pillow

import sys
import os
import subprocess

# ── Auto-install diffusers if missing ─────────────────────────────────────────
try:
    from diffusers import MarigoldNormalsPipeline
except ImportError:
    print("Installing dependencies...", file=sys.stderr)
    subprocess.check_call([
        sys.executable, "-m", "pip", "install",
        "diffusers", "transformers", "accelerate", "pillow"
    ])
    from diffusers import MarigoldNormalsPipeline

import torch
import numpy as np
from PIL import Image


def _best_device():
    """Return the best available device: cuda > directml > cpu."""
    if torch.cuda.is_available():
        return "cuda"
    try:
        import torch_directml
        return torch_directml.device()
    except ImportError:
        pass
    return "cpu"


def main():
    if len(sys.argv) < 3:
        print("Usage: marigold_infer.py <input_path> <output_path>", file=sys.stderr)
        sys.exit(1)

    input_path  = sys.argv[1]
    output_path = sys.argv[2]

    device = _best_device()
    on_gpu  = str(device) not in ("cpu",)
    dtype  = torch.float16 if on_gpu else torch.float32

    print(f"Loading Marigold LCM normals pipeline on {device} ({dtype})...", file=sys.stderr)

    pipe = MarigoldNormalsPipeline.from_pretrained(
        "prs-eth/marigold-normals-lcm-v0-1",
        torch_dtype=dtype,
        variant="fp16" if dtype == torch.float16 else None,
    ).to(device)

    print("Running inference...", file=sys.stderr)

    image = Image.open(input_path).convert("RGB")

    with torch.no_grad():
        result = pipe(image, num_inference_steps=1, ensemble_size=1)

    # result.prediction: numpy (1, H, W, 3), values in [-1, 1]
    # Convert to standard OpenGL normal map: R=+X, G=+Y, B=+Z in [0, 255]
    normals      = result.prediction[0]                              # (H, W, 3)
    normals_u8   = ((normals + 1.0) / 2.0 * 255.0).clip(0, 255).astype(np.uint8)

    Image.fromarray(normals_u8).save(output_path, format="PNG")

    # Print output path to stdout — main.js reads this to confirm success
    print(output_path)
    print("Done.", file=sys.stderr)


if __name__ == "__main__":
    main()
