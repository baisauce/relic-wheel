"""Generate the PWA app icons from the relic artwork (Pillow + numpy only)."""
from pathlib import Path
import json
import math
import numpy as np
from PIL import Image, ImageDraw, ImageFilter

ROOT = Path(__file__).resolve().parent.parent
RELIC_DIR = ROOT / "assets" / "relics"
OUT = ROOT / "assets"
S = 1024
C = S // 2


def load_relic(path):
    im = Image.open(path).convert("RGBA")
    return im


def background():
    yy, xx = np.mgrid[0:S, 0:S].astype(np.float32) / (S - 1)
    # deep green-teal radial glow
    d = np.sqrt((xx - 0.36) ** 2 + (yy - 0.28) ** 2) / 0.95
    t = np.clip(d, 0, 1) ** 1.25
    c0 = np.array([27, 78, 64], dtype=np.float32)   # #1b4e40
    c1 = np.array([5, 13, 12], dtype=np.float32)    # #050d0c
    arr = c0[None, None, :] * (1 - t[..., None]) + c1[None, None, :] * t[..., None]
    # warm amber glow from the top right
    wd = np.sqrt((xx - 0.86) ** 2 + (yy - 0.1) ** 2) / 0.5
    w = np.clip(1 - wd, 0, 1) ** 2.2
    arr += np.array([92, 52, 16], dtype=np.float32)[None, None, :] * w[..., None] * 0.55
    # purple/berry hint bottom left
    pd = np.sqrt((xx - 0.1) ** 2 + (yy - 0.92) ** 2) / 0.55
    p = np.clip(1 - pd, 0, 1) ** 2.4
    arr += np.array([48, 22, 70], dtype=np.float32)[None, None, :] * p[..., None] * 0.6
    # vignette
    vd = np.sqrt((xx - 0.5) ** 2 + (yy - 0.5) ** 2) / 0.72
    v = np.clip(vd, 0, 1) ** 2.6
    arr *= (1 - v * 0.55)[..., None]
    arr = np.clip(arr, 0, 255).astype(np.uint8)
    # subtle noise to avoid banding
    rng = np.random.default_rng(7)
    noise = rng.normal(0, 1.8, (S, S, 1)).astype(np.float32)
    arr = np.clip(arr.astype(np.float32) + noise, 0, 255).astype(np.uint8)
    return Image.fromarray(arr, "RGB").convert("RGBA")


def radial_shade(radius, inner_clear=0.28):
    yy, xx = np.mgrid[0:S, 0:S].astype(np.float32)
    r = np.sqrt((xx - C) ** 2 + (yy - C) ** 2) / radius
    alpha = np.zeros((S, S), dtype=np.float32)
    inside = r <= 1.0
    alpha[inside] = np.clip((r[inside] - inner_clear) / (1 - inner_clear), 0, 1) ** 1.6 * 0.62
    # top-left light sheen
    hl = np.sqrt((xx - C + radius * 0.34) ** 2 + (yy - C + radius * 0.36) ** 2) / radius
    sheen = np.clip(1 - hl, 0, 1) ** 2 * 0.13
    rgba = np.zeros((S, S, 4), dtype=np.uint8)
    rgba[..., 0:3] = 4
    rgba[..., 3] = (alpha * 255).astype(np.uint8)
    img = Image.fromarray(rgba, "RGBA")
    sh = Image.new("RGBA", (S, S), (255, 245, 220, 0))
    sa = np.array(sh)
    sa[..., 3] = (sheen * inside * 255).astype(np.uint8)
    return img, Image.fromarray(sa, "RGBA")


def render_design():
    layer = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)

    # halo rings outside the wheel
    for r, col, w in [(497, (233, 180, 92, 26), 3), (482, (233, 180, 92, 54), 4)]:
        d.ellipse([C - r, C - r, C + r, C + r], outline=col, width=w)

    # outer gold rim
    d.ellipse([C - 424, C - 424, C + 424, C + 424], fill=(25, 33, 27, 255))
    d.ellipse([C - 419, C - 419, C + 419, C + 419], fill=(213, 161, 80, 255))
    d.ellipse([C - 410, C - 410, C + 410, C + 410], fill=(246, 202, 121, 255))
    d.ellipse([C - 402, C - 402, C + 402, C + 402], fill=(11, 24, 20, 255))

    # tinted wedges (two per flavour, 8 × 45°)
    R = 380
    palette = [
        (36, 95, 65), (43, 108, 73),     # wild  (NE)
        (106, 39, 66), (122, 46, 75),    # fruit (SE)
        (109, 75, 30), (125, 87, 36),    # snack (SW)
        (68, 39, 106), (81, 48, 122),    # dark  (NW)
    ]
    for i in range(8):
        start = -90 + i * 45
        d.pieslice([C - R, C - R, C + R, C + R], start=start, end=start + 45, fill=palette[i] + (255,))
    shade, sheen = radial_shade(R, 0.22)
    layer = Image.alpha_composite(layer, shade)
    layer = Image.alpha_composite(layer, sheen)
    d = ImageDraw.Draw(layer)

    # divider lines
    for i in range(8):
        a = math.radians(-90 + i * 45)
        d.line([(C + 126 * math.cos(a), C + 126 * math.sin(a)), (C + (R - 4) * math.cos(a), C + (R - 4) * math.sin(a))],
               fill=(255, 238, 200, 78), width=3)

    # category arc accents near the rim
    cat_cols = [(155, 225, 93), (255, 111, 145), (255, 198, 92), (201, 91, 255)]
    for i in range(8):
        cat = i // 2
        start = -90 + i * 45 + 4
        d.arc([C - 354, C - 354, C + 354, C + 354], start=start, end=start + 37, fill=cat_cols[cat] + (230,), width=10)

    # rim
    d.ellipse([C - R, C - R, C + R, C + R], outline=(245, 199, 116, 255), width=8)
    d.ellipse([C - 398, C - 398, C + 398, C + 398], outline=(8, 18, 15, 255), width=14)
    d.ellipse([C - 423, C - 423, C + 423, C + 423], outline=(64, 38, 12, 255), width=3)

    # relic medallions: NE wild, SE fruit, SW snack, NW dark
    steps = [
        (45, "081-fragrant-mushroom.webp", (155, 225, 93)),
        (135, "245-strawberry.webp", (255, 111, 145)),
        (225, "292-yummy-cookie.webp", (255, 198, 92)),
        (315, "059-demon-tongue.webp", (201, 91, 255)),
    ]
    IR = 252
    for deg, filename, col in steps:
        rad = math.radians(deg)
        x = C + IR * math.sin(rad)
        y = C - IR * math.cos(rad)
        # soft shadow + outer faint ring
        shadow = Image.new("RGBA", (S, S), (0, 0, 0, 0))
        sd = ImageDraw.Draw(shadow)
        sd.ellipse([x - 106, y - 106 + 10, x + 106, y + 106 + 10], fill=(0, 0, 0, 135))
        shadow = shadow.filter(ImageFilter.GaussianBlur(12))
        layer = Image.alpha_composite(layer, shadow)
        d = ImageDraw.Draw(layer)
        d.ellipse([x - 112, y - 112, x + 112, y + 112], outline=col + (72,), width=4)
        d.ellipse([x - 103, y - 103, x + 103, y + 103], fill=(8, 18, 15, 255), outline=col + (255,), width=8)
        d.arc([x - 91, y - 91, x + 91, y + 91], start=200, end=320, fill=(255, 255, 255, 36), width=4)
        icon = load_relic(RELIC_DIR / filename)
        max_side = 146
        k = max_side / max(icon.width, icon.height)
        icon = icon.resize((max(1, round(icon.width * k)), max(1, round(icon.height * k))), Image.LANCZOS)
        layer.alpha_composite(icon, (round(x - icon.width / 2), round(y - icon.height / 2)))

    # center hub
    d = ImageDraw.Draw(layer)
    d.ellipse([C - 142, C - 142, C + 142, C + 142], fill=(0, 0, 0, 100))
    d.ellipse([C - 136, C - 136, C + 136, C + 136], fill=(12, 27, 22, 255), outline=(64, 38, 12, 255), width=5)
    d.ellipse([C - 128, C - 128, C + 128, C + 128], outline=(233, 180, 92, 255), width=13)
    d.ellipse([C - 112, C - 112, C + 112, C + 112], outline=(255, 224, 160, 78), width=3)
    d.ellipse([C - 96, C - 96, C + 96, C + 96], fill=(19, 38, 31, 255))
    # compass / wheel sigil
    gold = (255, 216, 142, 255)
    for i in range(8):
        a = math.radians(i * 45 - 90)
        d.line([(C + 26 * math.cos(a), C + 26 * math.sin(a)), (C + 76 * math.cos(a), C + 76 * math.sin(a))],
               fill=gold, width=8)
        if i % 2 == 0:
            px, py = C + 76 * math.cos(a), C + 76 * math.sin(a)
            d.ellipse([px - 10, py - 10, px + 10, py + 10], fill=gold)
    d.ellipse([C - 72, C - 72, C + 72, C + 72], outline=(255, 216, 142, 110), width=4)
    d.ellipse([C - 24, C - 24, C + 24, C + 24], fill=gold)
    d.ellipse([C - 10, C - 10, C + 10, C + 10], fill=(36, 24, 10, 255))

    # pointer (gold arrow + coral gem)
    finial_y = 66
    d.ellipse([C - 32, finial_y - 32, C + 32, finial_y + 32], fill=(234, 182, 93, 255), outline=(63, 36, 11, 255), width=9)
    d.ellipse([C - 11, finial_y - 11, C + 11, finial_y + 11], fill=(98, 26, 30, 255))
    ptr = [(C, 254), (C + 95, 120), (C + 52, 108), (C, 148), (C - 52, 108), (C - 95, 120)]
    d.polygon(ptr, fill=(234, 182, 93, 255))
    d.line(ptr + [ptr[0]], fill=(63, 36, 11, 255), width=11, joint="curve")
    gem = [(C, 214), (C + 43, 146), (C, 171), (C - 43, 146)]
    d.polygon(gem, fill=(208, 58, 66, 255))
    d.line(gem + [gem[0]], fill=(101, 27, 28, 255), width=6, joint="curve")
    hi = [(C, 184), (C + 27, 150), (C, 166), (C - 27, 150)]
    d.polygon(hi, fill=(255, 146, 107, 255))
    d.line([(C, 170), (C, 198)], fill=(255, 214, 180, 120), width=6)
    return layer


def make():
    bg = background()
    design = render_design()
    regular = Image.alpha_composite(bg, design).convert("RGB")
    regular.resize((512, 512), Image.LANCZOS).save(OUT / "icon-512.png", optimize=True)
    regular.resize((192, 192), Image.LANCZOS).save(OUT / "icon-192.png", optimize=True)
    regular.resize((180, 180), Image.LANCZOS).save(OUT / "icon-180.png", optimize=True)

    # maskable: scale design to 78% and center it, leaving generous safe space and full-bleed bg
    small = design.resize((820, 820), Image.LANCZOS)
    mask = bg.copy()
    mask.alpha_composite(small, ((S - 820) // 2, (S - 820) // 2))
    mask.convert("RGB").resize((512, 512), Image.LANCZOS).save(OUT / "icon-maskable-512.png", optimize=True)
    print("icons written:", sorted(p.name for p in OUT.glob("icon-*.png")))


if __name__ == "__main__":
    make()
