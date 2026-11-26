#!/usr/bin/env python3
"""
Generate pure full-size (97% canvas) 32-bit RGBA transparent circular cutout icons
and OpenGraph share cards for Koinonia's 2 standalone PWA editions:
  - staff  (مدرسة كينونيا • الإدارة والخدام)
  - parent (مدرسة كينونيا • ولي الأمر)
Plus clean default root assets in public/.
Zero square backgrounds, zero maskable padding, 100% transparent corners (Alpha = 0).
"""

import io
import math
import shutil
from pathlib import Path

import cairo
import gi
import numpy as np
from PIL import Image, ImageEnhance

gi.require_version("Pango", "1.0")
gi.require_version("PangoCairo", "1.0")
from gi.repository import Pango, PangoCairo  # noqa: E402

ROOT_DIR = Path(__file__).resolve().parent.parent
PUBLIC_DIR = ROOT_DIR / "public"
ASSETS_DIR = ROOT_DIR / "assets"
SOURCE_MASTER = ASSETS_DIR / "icon-source.png"
PUBLIC_ICON = PUBLIC_DIR / "icon.png"
EDITIONS_OUT_DIR = PUBLIC_DIR / "editions"

CHURCH_NAME = "مدرسة كينونيا للشمامسة والألحان"
CHURCH_SUBTITLE = "كنيسة مارجرجس والأنبا باخوميوس — العصافرة الإسكندرية"

ROYAL_GOLD = (200 / 255, 148 / 255, 46 / 255)

EDITIONS = [
    {
        "id": "staff",
        "badge_text": "الخدام",
        "ribbon_top": "#253875",
        "ribbon_bot": "#111C3D",
        "border_hex": "#FBBF24",
        "fill_hex": "#1B2A59",
        "title": "تطبيق الإدارة والخدام",
        "caption": "الأب الكاهن • أمين الخدمة • خدام الفصول • الحضور والافتقاد",
    },
    {
        "id": "parent",
        "badge_text": "ولي الأمر",
        "ribbon_top": "#0EA5E9",
        "ribbon_bot": "#0369A1",
        "border_hex": "#FBBF24",
        "fill_hex": "#0284C7",
        "title": "بوابة ولي الأمر والمخدوم",
        "caption": "متابعة الأبناء • سجل الحضور والقداسات • درجات الامتحانات",
    },
]


def hex_to_rgb01(hex_color: str) -> tuple[float, float, float]:
    clean = hex_color.lstrip("#")
    return tuple(int(clean[i : i + 2], 16) / 255.0 for i in (0, 2, 4))


def load_clean_emblem() -> Image.Image:
    ASSETS_DIR.mkdir(parents=True, exist_ok=True)
    if not SOURCE_MASTER.exists():
        if not PUBLIC_ICON.exists():
            raise FileNotFoundError(f"Missing source logo at {PUBLIC_ICON}")
        shutil.copy2(PUBLIC_ICON, SOURCE_MASTER)

    src = Image.open(SOURCE_MASTER).convert("RGBA")
    arr = np.array(src)
    alpha = arr[:, :, 3]

    clean_alpha = np.where(alpha <= 12, 0, alpha).astype(np.uint8)
    arr[:, :, 3] = clean_alpha
    arr[clean_alpha == 0, :3] = 0

    cleaned = Image.fromarray(arr, mode="RGBA")
    ys, xs = np.where(clean_alpha > 15)
    if len(xs) == 0 or len(ys) == 0:
        raise ValueError("Source logo has no foreground pixels.")

    trimmed = cleaned.crop((int(xs.min()), int(ys.min()), int(xs.max()) + 1, int(ys.max()) + 1))

    alpha_ch = trimmed.getchannel("A")
    rgb = trimmed.convert("RGB")
    rgb = ImageEnhance.Color(rgb).enhance(1.06)
    rgb = ImageEnhance.Contrast(rgb).enhance(1.05)
    enhanced = rgb.convert("RGBA")
    enhanced.putalpha(alpha_ch)
    return enhanced


def draw_rounded_rect(ctx: cairo.Context, x: float, y: float, w: float, h: float, r: float) -> None:
    r = min(r, w / 2.0, h / 2.0)
    ctx.new_sub_path()
    ctx.arc(x + w - r, y + r, r, -math.pi / 2.0, 0.0)
    ctx.arc(x + w - r, y + h - r, r, 0.0, math.pi / 2.0)
    ctx.arc(x + r, y + h - r, r, math.pi / 2.0, math.pi)
    ctx.arc(x + r, y + r, r, math.pi, 3.0 * math.pi / 2.0)
    ctx.close_path()


def create_pango_rtl_layout(
    ctx: cairo.Context,
    text: str,
    font_desc_str: str,
    max_width_px: int | None = None,
    align: Pango.Alignment = Pango.Alignment.CENTER,
) -> Pango.Layout:
    layout = PangoCairo.create_layout(ctx)
    pctx = layout.get_context()
    pctx.set_base_dir(Pango.Direction.RTL)
    layout.set_auto_dir(True)
    layout.set_font_description(Pango.FontDescription(font_desc_str))
    layout.set_alignment(align)
    if max_width_px is not None:
        layout.set_width(max_width_px * Pango.SCALE)
        layout.set_wrap(Pango.WrapMode.WORD_CHAR)
    layout.set_text(text, -1)
    return layout


def render_fullsize_cutout_icon(clean_emblem: Image.Image, edition: dict | None) -> Image.Image:
    """
    Pure Full-Size Cutout Logo (1024x1024 RGBA):
    - 97% edge-to-edge circular Koinonia logo (~994px of 1024px)
    - 100% pure transparent (Alpha = 0) at all corners — ZERO square box, ZERO maskable padding
    - Optional sleek micro-pill at bottom edge (y = 86.5%..96.5%) without shrinking the 97% logo behind it
    """
    size = 1024
    target_max = int(round(size * 0.97))
    ew, eh = clean_emblem.size
    scale = min(target_max / ew, target_max / eh)
    new_w = max(1, int(round(ew * scale)))
    new_h = max(1, int(round(eh * scale)))

    canvas = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    scaled = clean_emblem.resize((new_w, new_h), Image.Resampling.LANCZOS)
    canvas.alpha_composite(scaled, ((size - new_w) // 2, (size - new_h) // 2))

    if edition is None:
        return canvas

    buf = io.BytesIO()
    canvas.save(buf, format="PNG")
    buf.seek(0)
    surface = cairo.ImageSurface.create_from_png(buf)
    ctx = cairo.Context(surface)

    pill_h = 98.0
    pill_w = 340.0 if len(edition["badge_text"]) <= 6 else 410.0
    pill_x = (size - pill_w) / 2.0
    pill_y = size * 0.87
    radius = pill_h / 2.0

    # Ambient drop shadow
    draw_rounded_rect(ctx, pill_x - 2.0, pill_y + 4.0, pill_w + 4.0, pill_h + 2.0, radius + 2.0)
    ctx.set_source_rgba(0.0, 0.0, 0.0, 0.35)
    ctx.fill()

    # Gold rim
    pad = 5.0
    draw_rounded_rect(ctx, pill_x - pad, pill_y - pad, pill_w + pad * 2, pill_h + pad * 2, radius + pad)
    border_rgb = hex_to_rgb01(edition["border_hex"])
    gold_grad = cairo.LinearGradient(pill_x, pill_y, pill_x + pill_w, pill_y + pill_h)
    gold_grad.add_color_stop_rgb(0.0, *ROYAL_GOLD)
    gold_grad.add_color_stop_rgb(0.5, *border_rgb)
    gold_grad.add_color_stop_rgb(1.0, *ROYAL_GOLD)
    ctx.set_source(gold_grad)
    ctx.fill()

    # Gradient core
    draw_rounded_rect(ctx, pill_x, pill_y, pill_w, pill_h, radius)
    core_grad = cairo.LinearGradient(pill_x, pill_y, pill_x, pill_y + pill_h)
    core_grad.add_color_stop_rgb(0.0, *hex_to_rgb01(edition["ribbon_top"]))
    core_grad.add_color_stop_rgb(1.0, *hex_to_rgb01(edition["ribbon_bot"]))
    ctx.set_source(core_grad)
    ctx.fill()

    # Crisp Arabic label
    font_px = 52 if len(edition["badge_text"]) <= 6 else 44
    layout = create_pango_rtl_layout(
        ctx,
        edition["badge_text"],
        f"Sans Bold {font_px}px",
        max_width_px=int(pill_w - 36),
        align=Pango.Alignment.CENTER,
    )
    _, logical = layout.get_pixel_extents()
    tx = pill_x + (pill_w - logical.width) / 2.0 - logical.x
    ty = pill_y + (pill_h - logical.height) / 2.0 - logical.y - 2.0

    ctx.move_to(tx, ty + 2.5)
    ctx.set_source_rgba(0.0, 0.0, 0.0, 0.4)
    PangoCairo.show_layout(ctx, layout)

    ctx.move_to(tx, ty)
    ctx.set_source_rgb(1.0, 1.0, 1.0)
    PangoCairo.show_layout(ctx, layout)

    out_buf = io.BytesIO()
    surface.write_to_png(out_buf)
    out_buf.seek(0)
    return Image.open(out_buf).convert("RGBA")


def render_og_card(clean_emblem: Image.Image, edition: dict) -> Image.Image:
    """Create a 1200x630 Warm Ivory Coptic social share card."""
    width, height = 1200, 630
    surface = cairo.ImageSurface(cairo.FORMAT_ARGB32, width, height)
    ctx = cairo.Context(surface)

    bg_grad = cairo.RadialGradient(width * 0.5, height * 0.45, 80, width * 0.5, height * 0.5, 760)
    bg_grad.add_color_stop_rgb(0.0, 255 / 255, 253 / 255, 249 / 255)
    bg_grad.add_color_stop_rgb(1.0, 243 / 255, 231 / 255, 206 / 255)
    ctx.set_source(bg_grad)
    ctx.rectangle(0, 0, width, height)
    ctx.fill()

    fill_rgb = hex_to_rgb01(edition["fill_hex"])
    ctx.set_source_rgb(*fill_rgb)
    ctx.rectangle(0, 0, width, 16)
    ctx.fill()

    ctx.set_source_rgba(*ROYAL_GOLD, 0.85)
    ctx.set_line_width(4.0)
    draw_rounded_rect(ctx, 26, 32, width - 52, height - 58, 28)
    ctx.stroke()

    col_x = 76
    col_w = 580

    tag_w, tag_h = 360, 58
    tag_x = col_x + col_w - tag_w
    tag_y = 112
    draw_rounded_rect(ctx, tag_x, tag_y, tag_w, tag_h, 29)
    ctx.set_source_rgb(*fill_rgb)
    ctx.fill()

    tag_layout = create_pango_rtl_layout(
        ctx, edition["title"], "Sans Bold 24px", max_width_px=int(tag_w - 24), align=Pango.Alignment.CENTER
    )
    _, tag_log = tag_layout.get_pixel_extents()
    ctx.move_to(tag_x + (tag_w - tag_log.width) / 2.0 - tag_log.x, tag_y + (tag_h - tag_log.height) / 2.0 - tag_log.y - 2)
    ctx.set_source_rgb(1, 1, 1)
    PangoCairo.show_layout(ctx, tag_layout)

    title_layout = create_pango_rtl_layout(ctx, CHURCH_NAME, "Sans Bold 42px", max_width_px=col_w, align=Pango.Alignment.RIGHT)
    ctx.move_to(col_x, 204)
    ctx.set_source_rgb(27 / 255, 42 / 255, 89 / 255)
    PangoCairo.show_layout(ctx, title_layout)

    sub_layout = create_pango_rtl_layout(ctx, CHURCH_SUBTITLE, "Sans Bold 22px", max_width_px=col_w, align=Pango.Alignment.RIGHT)
    ctx.move_to(col_x, 336)
    ctx.set_source_rgb(110 / 255, 83 / 255, 41 / 255)
    PangoCairo.show_layout(ctx, sub_layout)

    cap_layout = create_pango_rtl_layout(ctx, edition["caption"], "Sans Bold 22px", max_width_px=col_w, align=Pango.Alignment.RIGHT)
    ctx.move_to(col_x, 420)
    ctx.set_source_rgb(*fill_rgb)
    PangoCairo.show_layout(ctx, cap_layout)

    out_buf = io.BytesIO()
    surface.write_to_png(out_buf)
    out_buf.seek(0)
    card = Image.open(out_buf).convert("RGBA")

    # Composite crisp logo on the right side
    logo_dim = 400
    ew, eh = clean_emblem.size
    sc = min(logo_dim / ew, logo_dim / eh)
    resized_logo = clean_emblem.resize((int(round(ew * sc)), int(round(eh * sc))), Image.Resampling.LANCZOS)
    lx = 710 + (400 - resized_logo.width) // 2
    ly = (height - resized_logo.height) // 2
    card.alpha_composite(resized_logo, (lx, ly))
    return card.convert("RGB")


def save_optimized_png(img: Image.Image, path: Path, max_kb: float | None = None) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    img.save(path, format="PNG", optimize=True, compress_level=9)
    size_kb = path.stat().st_size / 1024.0
    if max_kb is not None and size_kb > max_kb:
        quantized = img.quantize(colors=256, method=Image.Quantize.FASTOCTREE, dither=Image.Dither.FLOYDSTEINBERG)
        quantized.save(path, format="PNG", optimize=True, compress_level=9)


def export_icon_bundle(master_1024: Image.Image, out_dir: Path) -> None:
    out_dir.mkdir(parents=True, exist_ok=True)
    icon_512 = master_1024.resize((512, 512), Image.Resampling.LANCZOS)
    icon_192 = master_1024.resize((192, 192), Image.Resampling.LANCZOS)
    icon_180 = master_1024.resize((180, 180), Image.Resampling.LANCZOS)
    icon_48 = master_1024.resize((48, 48), Image.Resampling.LANCZOS)

    save_optimized_png(icon_512, out_dir / "pwa-512x512.png", max_kb=145.0)
    save_optimized_png(icon_512, out_dir / "logo.png", max_kb=145.0)
    save_optimized_png(icon_192, out_dir / "pwa-192x192.png", max_kb=45.0)
    save_optimized_png(icon_180, out_dir / "apple-touch-icon.png", max_kb=45.0)
    icon_48.save(out_dir / "favicon.ico", format="ICO", sizes=[(16, 16), (32, 32), (48, 48)])


def main() -> None:
    emblem = load_clean_emblem()
    print(f"Loaded trimmed Koinonia emblem: {emblem.size}")

    # Root clean assets (no pill)
    base_1024 = render_fullsize_cutout_icon(emblem, None)
    export_icon_bundle(base_1024, PUBLIC_DIR)
    save_optimized_png(base_1024.resize((256, 256), Image.Resampling.LANCZOS), PUBLIC_DIR / "icon.png", max_kb=65.0)

    # Edition bundles: staff & parent
    for edition in EDITIONS:
        ed_dir = EDITIONS_OUT_DIR / edition["id"]
        ed_1024 = render_fullsize_cutout_icon(emblem, edition)
        export_icon_bundle(ed_1024, ed_dir)
        og = render_og_card(emblem, edition)
        og.save(ed_dir / "og-image.png", format="PNG", optimize=True, compress_level=9)

    # Verify sizes & pure corner transparency
    for label, d in [("root", PUBLIC_DIR), ("staff", EDITIONS_OUT_DIR / "staff"), ("parent", EDITIONS_OUT_DIR / "parent")]:
        print(f"\n[{label}] {d}")
        for fname in ["pwa-512x512.png", "pwa-192x192.png", "apple-touch-icon.png", "logo.png", "favicon.ico"]:
            p = d / fname
            sz = p.stat().st_size / 1024.0
            with Image.open(p) as im:
                rgba = np.array(im.convert("RGBA"))
                corners = [int(rgba[0, 0, 3]), int(rgba[0, -1, 3]), int(rgba[-1, 0, 3]), int(rgba[-1, -1, 3])]
                print(f"  {fname:22s} | {im.size[0]:3d}x{im.size[1]:<3d} | {sz:6.1f} KB | corner alpha={corners}")


if __name__ == "__main__":
    main()
