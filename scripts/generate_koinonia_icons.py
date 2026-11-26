#!/usr/bin/env python3
"""
Generate pure full-size (97% canvas) 32-bit RGBA transparent cutout PWA icons
for Koinonia Church App (مدرسة كينونيا للشمامسة والألحان).
Zero square boxes, zero maskable padding, 100% pure transparent corners (Alpha = 0).
"""

from pathlib import Path
import shutil
import numpy as np
from PIL import Image, ImageEnhance

ROOT_DIR = Path(__file__).resolve().parent.parent
PUBLIC_DIR = ROOT_DIR / "public"
ASSETS_DIR = ROOT_DIR / "assets"
SOURCE_MASTER = ASSETS_DIR / "icon-source.png"
PUBLIC_ICON = PUBLIC_DIR / "icon.png"


def load_source_emblem() -> Image.Image:
    ASSETS_DIR.mkdir(parents=True, exist_ok=True)
    if not SOURCE_MASTER.exists():
        if not PUBLIC_ICON.exists():
            raise FileNotFoundError(f"Missing source logo at {PUBLIC_ICON}")
        shutil.copy2(PUBLIC_ICON, SOURCE_MASTER)

    src = Image.open(SOURCE_MASTER).convert("RGBA")
    arr = np.array(src)
    alpha = arr[:, :, 3]

    # Ensure near-zero alpha noise is cleanly zeroed out
    clean_alpha = np.where(alpha <= 12, 0, alpha).astype(np.uint8)
    arr[:, :, 3] = clean_alpha
    # Zero RGB channels where alpha == 0 for better PNG compression and zero fringe
    transparent_mask = clean_alpha == 0
    arr[transparent_mask, :3] = 0

    cleaned = Image.fromarray(arr, mode="RGBA")
    ys, xs = np.where(clean_alpha > 15)
    if len(xs) == 0 or len(ys) == 0:
        raise ValueError("Source icon has no opaque foreground pixels.")

    crop_box = (int(xs.min()), int(ys.min()), int(xs.max()) + 1, int(ys.max()) + 1)
    trimmed = cleaned.crop(crop_box)

    # Subtle clarity boost while preserving original alpha
    alpha_ch = trimmed.getchannel("A")
    rgb = trimmed.convert("RGB")
    rgb = ImageEnhance.Color(rgb).enhance(1.05)
    rgb = ImageEnhance.Contrast(rgb).enhance(1.04)
    enhanced = rgb.convert("RGBA")
    enhanced.putalpha(alpha_ch)
    return enhanced


def render_cutout_square(emblem: Image.Image, size: int, fill_ratio: float = 0.97) -> Image.Image:
    """Place trimmed emblem centered at 97% edge-to-edge on pure transparent RGBA canvas."""
    canvas = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    target_max = int(round(size * fill_ratio))
    ew, eh = emblem.size
    scale = min(target_max / ew, target_max / eh)
    new_w = max(1, int(round(ew * scale)))
    new_h = max(1, int(round(eh * scale)))

    resized = emblem.resize((new_w, new_h), Image.Resampling.LANCZOS)
    ox = (size - new_w) // 2
    oy = (size - new_h) // 2
    canvas.alpha_composite(resized, (ox, oy))
    return canvas


def save_optimized_png(img: Image.Image, path: Path, max_kb: float | None = None) -> None:
    """Save 32-bit RGBA PNG; if size exceeds max_kb, use adaptive RGBA palette optimization."""
    img.save(path, format="PNG", optimize=True, compress_level=9)
    size_kb = path.stat().st_size / 1024.0
    if max_kb is not None and size_kb > max_kb:
        # High-quality 256-color RGBA quantization preserves full alpha transparency cleanly
        quantized = img.quantize(colors=256, method=Image.Quantize.FASTOCTREE, dither=Image.Dither.FLOYDSTEINBERG)
        quantized.save(path, format="PNG", optimize=True, compress_level=9)


def main() -> None:
    emblem = load_source_emblem()
    print(f"Loaded & trimmed master emblem: {emblem.size}")

    icon_512 = render_cutout_square(emblem, 512, 0.97)
    icon_192 = render_cutout_square(emblem, 192, 0.97)
    icon_180 = render_cutout_square(emblem, 180, 0.97)
    icon_256 = render_cutout_square(emblem, 256, 0.97)

    save_optimized_png(icon_512, PUBLIC_DIR / "pwa-512x512.png", max_kb=145.0)
    save_optimized_png(icon_192, PUBLIC_DIR / "pwa-192x192.png", max_kb=45.0)
    save_optimized_png(icon_180, PUBLIC_DIR / "apple-touch-icon.png", max_kb=45.0)
    save_optimized_png(icon_512, PUBLIC_DIR / "logo.png", max_kb=145.0)
    save_optimized_png(icon_256, PUBLIC_DIR / "icon.png", max_kb=65.0)

    # Multi-size favicon.ico (16, 32, 48)
    icon_48 = render_cutout_square(emblem, 48, 0.97)
    icon_48.save(
        PUBLIC_DIR / "favicon.ico",
        format="ICO",
        sizes=[(16, 16), (32, 32), (48, 48)],
    )

    # Verification readout
    for fname in [
        "pwa-512x512.png",
        "pwa-192x192.png",
        "apple-touch-icon.png",
        "logo.png",
        "icon.png",
        "favicon.ico",
    ]:
        p = PUBLIC_DIR / fname
        sz_kb = p.stat().st_size / 1024.0
        with Image.open(p) as check:
            rgba = np.array(check.convert("RGBA"))
            corners = [
                int(rgba[0, 0, 3]),
                int(rgba[0, -1, 3]),
                int(rgba[-1, 0, 3]),
                int(rgba[-1, -1, 3]),
            ]
            print(f"  {fname:22s} | {check.size[0]:3d}x{check.size[1]:<3d} | {sz_kb:6.1f} KB | corner alpha={corners}")


if __name__ == "__main__":
    main()
