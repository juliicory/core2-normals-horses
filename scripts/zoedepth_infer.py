# scripts/zoedepth_infer.py
# Usage: python scripts/zoedepth_infer.py <input_image> <output_depth.bin>
#
# Output format (little-endian):
#   4 bytes  uint32  width
#   4 bytes  uint32  height
#   W*H*4 bytes  float32  depth values normalised to [0, 1] (1 = closest)
#   row-major, no padding

import sys
import os
import struct
import subprocess

def install(pkgs):
    subprocess.check_call([sys.executable, '-m', 'pip', 'install', '--quiet'] + pkgs)

try:
    import torch
except ImportError:
    install(['torch', 'torchvision'])
    import torch

try:
    from PIL import Image
except ImportError:
    install(['Pillow'])
    from PIL import Image

try:
    import numpy as np
except ImportError:
    install(['numpy'])
    import numpy as np

def _best_device():
    """Return the best available device: cuda > directml > cpu."""
    if torch.cuda.is_available():
        return 'cuda'
    try:
        import torch_directml
        return torch_directml.device()
    except ImportError:
        pass
    return 'cpu'


def main():
    if len(sys.argv) != 3:
        print(f'Usage: {sys.argv[0]} <input_image> <output_depth.bin>', file=sys.stderr)
        sys.exit(1)

    input_path  = sys.argv[1]
    output_path = sys.argv[2]

    print('[ZoeDepth] Loading model (downloads ~500 MB on first run)…', file=sys.stderr)
    model = torch.hub.load('isl-org/ZoeDepth', 'ZoeD_N', pretrained=True, verbose=False)
    model.eval()

    device = _best_device()
    model = model.to(device)
    print(f'[ZoeDepth] Running on {device}', file=sys.stderr)

    img = Image.open(input_path).convert('RGB')
    width, height = img.size

    with torch.no_grad():
        depth = model.infer_pil(img)   # numpy float32, shape (H, W), metric metres

    # Normalise to [0, 1] — invert so nearer = higher value (matches normal-map convention)
    d_min = float(depth.min())
    d_max = float(depth.max())
    d_range = d_max - d_min if d_max != d_min else 1.0
    depth_norm = ((depth - d_min) / d_range).astype('float32')

    print(f'[ZoeDepth] Depth range: {d_min:.2f}m – {d_max:.2f}m', file=sys.stderr)

    # Write binary: uint32 width, uint32 height, float32[W*H]
    with open(output_path, 'wb') as f:
        f.write(struct.pack('<II', width, height))
        f.write(depth_norm.tobytes())

    print(f'[ZoeDepth] Done → {output_path}', file=sys.stderr)

if __name__ == '__main__':
    main()
