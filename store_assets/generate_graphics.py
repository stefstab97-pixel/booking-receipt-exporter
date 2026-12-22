#!/usr/bin/env python3
"""
Store Visual Assets Generator for Receipt & Expense CSV Exporter for Booking.com

Generates crisp, anti-aliased, Chrome Web Store & Microsoft Edge Add-ons compliant
PNG graphics using 2x supersampling and Windows Segoe UI TrueType fonts.
- Screenshots & Promo Tiles are saved strictly as 24-bit RGB (no alpha channel).
- CWS Store Icon (128x128) centers 96x96 artwork inside a 16px transparent margin.
- All displayed bookings use 100% synthetic mock data (zero personal data).
"""

from __future__ import annotations

from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

ROOT_DIR = Path(__file__).resolve().parent
OUT_DIR = ROOT_DIR / "graphics"
OUT_DIR.mkdir(parents=True, exist_ok=True)

FONT_REG_PATH = r"C:\Windows\Fonts\segoeui.ttf"
FONT_BOLD_PATH = r"C:\Windows\Fonts\segoeuib.ttf"
FONT_SEMI_PATH = r"C:\Windows\Fonts\seguisb.ttf"
if not Path(FONT_SEMI_PATH).exists():
    FONT_SEMI_PATH = FONT_BOLD_PATH

NAVY = (0, 53, 128)
NAVY_DARK = (0, 34, 79)
BLUE = (0, 108, 228)
BLUE_LIGHT = (239, 246, 255)
BLUE_BORDER = (191, 219, 254)
BG_LIGHT = (243, 246, 250)
BG_GRAD_BOT = (230, 240, 252)
WHITE = (255, 255, 255)
TEXT_DARK = (15, 23, 42)
TEXT_MID = (71, 85, 105)
TEXT_MUTED = (100, 116, 139)
BORDER = (226, 232, 240)
EMERALD = (16, 185, 129)
EMERALD_BG = (236, 253, 245)
EMERALD_BORDER = (167, 243, 208)
EMERALD_TEXT = (6, 95, 70)
AMBER_BG = (255, 251, 235)
AMBER_TEXT = (146, 64, 14)


def font(size: int, weight: str = "regular") -> ImageFont.FreeTypeFont:
    path = FONT_BOLD_PATH if weight == "bold" else FONT_SEMI_PATH if weight == "semi" else FONT_REG_PATH
    return ImageFont.truetype(path, size)


def draw_vertical_gradient(img: Image.Image, top_rgb: tuple[int, int, int], bot_rgb: tuple[int, int, int]) -> None:
    w, h = img.size
    draw = ImageDraw.Draw(img)
    for y in range(h):
        t = y / max(1, h - 1)
        color = tuple(int(top_rgb[i] * (1 - t) + bot_rgb[i] * t) for i in range(3))
        draw.line([(0, y), (w, y)], fill=color)


def draw_receipt_emblem(draw: ImageDraw.ImageDraw, x: int, y: int, size: int) -> None:
    """Draw the crisp navy rounded-square + white receipt icon at (x, y) of given size."""
    r = max(6, int(size * 0.20))
    draw.rounded_rectangle([x, y, x + size, y + size], radius=r, fill=NAVY)
    # Subtle lower shade
    draw.rounded_rectangle([x, y + int(size * 0.55), x + size, y + size], radius=r, fill=NAVY_DARK)
    draw.rectangle([x, y + int(size * 0.50), x + size, y + int(size * 0.72)], fill=NAVY)

    # White receipt paper silhouette with zigzag bottom
    px1 = x + int(size * 0.24)
    px2 = x + int(size * 0.76)
    py1 = y + int(size * 0.16)
    py2 = y + int(size * 0.79)
    zig_bot = y + int(size * 0.85)
    teeth = 4
    step = (px2 - px1) / teeth
    poly = [(px1, py1), (px2, py1), (px2, py2)]
    for i in range(teeth, 0, -1):
        rx = px1 + i * step
        mx = rx - step / 2
        lx = rx - step
        poly.append((mx, zig_bot))
        poly.append((lx, py2))
    draw.polygon(poly, fill=WHITE)

    # Colored receipt lines inside paper
    lx1 = x + int(size * 0.32)
    lx2 = x + int(size * 0.68)
    lh = max(3, int(size * 0.065))
    draw.rounded_rectangle([lx1, y + int(size * 0.27), lx2, y + int(size * 0.27) + lh], radius=lh // 2, fill=BLUE)
    draw.rounded_rectangle([lx1, y + int(size * 0.43), x + int(size * 0.61), y + int(size * 0.43) + lh], radius=lh // 2, fill=(100, 116, 139))
    draw.rounded_rectangle([lx1, y + int(size * 0.56), lx2, y + int(size * 0.56) + lh], radius=lh // 2, fill=(148, 163, 184))
    draw.rounded_rectangle([x + int(size * 0.49), y + int(size * 0.68), lx2, y + int(size * 0.68) + lh], radius=lh // 2, fill=EMERALD)


def draw_shadow_card(
    draw: ImageDraw.ImageDraw,
    box: tuple[int, int, int, int],
    radius: int = 24,
    fill: tuple[int, int, int] = WHITE,
    outline: tuple[int, int, int] = BORDER,
    outline_width: int = 2,
) -> None:
    x1, y1, x2, y2 = box
    draw.rounded_rectangle([x1 + 6, y1 + 10, x2 + 6, y2 + 10], radius=radius, fill=(210, 222, 238))
    draw.rounded_rectangle([x1, y1, x2, y2], radius=radius, fill=fill, outline=outline, width=outline_width)


def draw_pill(
    draw: ImageDraw.ImageDraw,
    x: int,
    y: int,
    text: str,
    fnt: ImageFont.FreeTypeFont,
    bg: tuple[int, int, int],
    fg: tuple[int, int, int],
    border: tuple[int, int, int] | None = None,
    pad_x: int = 22,
    pad_y: int = 10,
) -> int:
    bbox = draw.textbbox((0, 0), text, font=fnt)
    tw, th = bbox[2] - bbox[0], bbox[3] - bbox[1]
    w = tw + pad_x * 2
    h = th + pad_y * 2
    draw.rounded_rectangle([x, y, x + w, y + h], radius=h // 2, fill=bg, outline=border or bg, width=2)
    draw.text((x + pad_x, y + pad_y - bbox[1]), text, font=fnt, fill=fg)
    return w


def save_rgb(img_2x: Image.Image, target_size: tuple[int, int], filename: str) -> Path:
    resized = img_2x.resize(target_size, Image.Resampling.LANCZOS).convert("RGB")
    out_path = OUT_DIR / filename
    resized.save(out_path, format="PNG", optimize=True)
    return out_path


def save_rgba(img_2x: Image.Image, target_size: tuple[int, int], filename: str) -> Path:
    resized = img_2x.resize(target_size, Image.Resampling.LANCZOS).convert("RGBA")
    out_path = OUT_DIR / filename
    resized.save(out_path, format="PNG", optimize=True)
    return out_path


# ------------------------------------------------------------------
# 1. CWS Store Icon (128x128 RGBA with 16px transparent margin)
# ------------------------------------------------------------------
def make_cws_store_icon() -> Path:
    img = Image.new("RGBA", (512, 512), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)
    # 16px margin at 128px == 64px margin at 512px -> 384x384 centered artwork
    draw_receipt_emblem(draw, 64, 64, 384)
    return save_rgba(img, (128, 128), "cws_store_icon_128x128.png")


# ------------------------------------------------------------------
# 2. Microsoft Edge Add-ons Store Logo (300x300 RGBA)
# ------------------------------------------------------------------
def make_edge_store_logo() -> Path:
    img = Image.new("RGBA", (600, 600), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)
    draw_receipt_emblem(draw, 48, 48, 504)
    return save_rgba(img, (300, 300), "edge_store_logo_300x300.png")


# ------------------------------------------------------------------
# 3. CWS Small Promo Tile (440x280 RGB 24-bit, NO alpha)
# ------------------------------------------------------------------
def make_small_promo() -> Path:
    img = Image.new("RGB", (880, 560), NAVY)
    draw_vertical_gradient(img, NAVY, NAVY_DARK)
    draw = ImageDraw.Draw(img)

    # Subtle decorative glow circle top-right
    draw.ellipse([540, -140, 1020, 340], fill=(0, 72, 165))
    draw.ellipse([-120, 360, 260, 680], fill=(0, 44, 108))

    # White emblem badge on left
    draw.rounded_rectangle([58, 120, 266, 328], radius=44, fill=(10, 78, 168), outline=(56, 138, 240), width=4)
    draw_receipt_emblem(draw, 76, 138, 172)

    # High-contrast bold title on right
    f_title = font(56, "bold")
    f_sub = font(34, "semi")
    draw.text((302, 106), "Receipt & CSV", font=f_title, fill=WHITE)
    draw.text((302, 174), "Exporter", font=f_title, fill=WHITE)
    draw.text((302, 254), "for Booking.com", font=f_sub, fill=(186, 220, 255))

    # Bottom feature bar
    draw_pill(
        draw,
        58,
        420,
        "EXCEL CSV   •   BATCH RECEIPTS   •   100% LOCAL",
        font(24, "bold"),
        bg=(8, 145, 105),
        fg=WHITE,
        border=(52, 211, 153),
        pad_x=28,
        pad_y=16,
    )
    return save_rgb(img, (440, 280), "cws_small_promo_440x280.png")


# ------------------------------------------------------------------
# 4. Marquee Promo Tile (1400x560 RGB 24-bit, NO alpha)
# ------------------------------------------------------------------
def make_marquee_promo() -> Path:
    img = Image.new("RGB", (2800, 1120), NAVY)
    draw_vertical_gradient(img, (0, 58, 138), (0, 30, 72))
    draw = ImageDraw.Draw(img)

    draw.ellipse([1600, -300, 2950, 950], fill=(0, 76, 172))

    # Left copy block
    draw_pill(
        draw,
        140,
        140,
        "FOR BUSINESS TRAVELERS & ACCOUNTANTS",
        font(30, "bold"),
        bg=(12, 86, 184),
        fg=(191, 224, 255),
        border=(59, 130, 246),
        pad_x=30,
        pad_y=14,
    )
    draw.text((140, 240), "Booking.com Trips to", font=font(96, "bold"), fill=WHITE)
    draw.text((140, 355), "Excel CSV & Receipts", font=font(96, "bold"), fill=(147, 210, 255))
    draw.text((140, 495), "Deep-scan trip folders, export 14-column expense sheets", font=font(42, "regular"), fill=(226, 238, 252))
    draw.text((140, 555), "(EU & US Excel), and batch-download printable receipts.", font=font(42, "regular"), fill=(226, 238, 252))

    px = 140
    for label in ("One-Click Deep Scan", "EU / US Excel Ready", "100% Local & Private"):
        w = draw_pill(draw, px, 700, label, font(30, "semi"), bg=(6, 95, 70), fg=WHITE, border=EMERALD, pad_x=28, pad_y=16)
        px += w + 24

    # Right mini popup mockup
    draw_popup_ready(draw, x=1780, y=105, scale=1.08)

    return save_rgb(img, (1400, 560), "cws_marquee_promo_1400x560.png")


# ------------------------------------------------------------------
# Shared UI Drawing Helpers for 1280x800 (rendered at 2560x1600)
# ------------------------------------------------------------------
MOCK_TRIPS = [
    ("Grand Hotel Milano", "2026-05-12 -> 2026-05-15", "Milan", "EUR 485.50", "Confirmed", "#4189234567", "Tax: EUR 18.00"),
    ("Zurich Central Suites", "2026-04-02 -> 2026-04-04", "Zurich", "CHF 640.00", "Completed", "#5510928374", ""),
    ("The Kensington Arms", "2026-03-14 -> 2026-03-16", "London", "GBP 389.95", "Completed", "#6620192837", ""),
    ("Hôtel de la Paix", "2026-02-19 -> 2026-02-21", "Paris", "EUR 295.00", "Completed", "#7731049281", "Tax: EUR 12.00"),
]


def draw_vector_checkmark(draw: ImageDraw.ImageDraw, x1: int, y1: int, size: int, width: int = 4) -> None:
    """Draw a crisp vector checkmark inside a checkbox (avoids font glyph fallback boxes)."""
    p1 = (x1 + int(size * 0.22), y1 + int(size * 0.52))
    p2 = (x1 + int(size * 0.43), y1 + int(size * 0.74))
    p3 = (x1 + int(size * 0.80), y1 + int(size * 0.28))
    draw.line([p1, p2, p3], fill=WHITE, width=max(2, width), joint="curve")


def draw_vector_caret(draw: ImageDraw.ImageDraw, cx: int, cy: int, size: int = 10) -> None:
    """Draw a crisp vector downward triangle for dropdown select boxes."""
    draw.polygon([(cx - size, cy - size // 2), (cx + size, cy - size // 2), (cx, cy + size // 2 + 2)], fill=TEXT_MID)


def draw_popup_ready(draw: ImageDraw.ImageDraw, x: int, y: int, scale: float = 1.0) -> None:
    s = lambda v: int(v * scale)
    pw, ph = s(820), s(860)
    draw_shadow_card(draw, (x, y, x + pw, y + ph), radius=s(26), fill=BG_LIGHT, outline=(190, 206, 228), outline_width=3)

    # Header card
    hx1, hy1, hx2, hy2 = x + s(24), y + s(24), x + pw - s(24), y + s(116)
    draw.rounded_rectangle([hx1, hy1, hx2, hy2], radius=s(18), fill=WHITE, outline=BORDER, width=2)
    draw_receipt_emblem(draw, hx1 + s(18), hy1 + s(18), s(56))
    draw.text((hx1 + s(90), hy1 + s(18)), "Booking.com Exporter", font=font(s(28), "bold"), fill=NAVY)
    draw.text((hx1 + s(90), hy1 + s(54)), "Expense CSV & printable receipts", font=font(s(20), "regular"), fill=TEXT_MUTED)
    # ? and Rescan buttons
    draw.rounded_rectangle([hx2 - s(172), hy1 + s(24), hx2 - s(120), hy1 + s(68)], radius=s(10), fill=(248, 250, 252), outline=BORDER, width=2)
    draw.text((hx2 - s(153), hy1 + s(30)), "?", font=font(s(24), "bold"), fill=NAVY)
    draw.rounded_rectangle([hx2 - s(108), hy1 + s(24), hx2 - s(18), hy1 + s(68)], radius=s(10), fill=(248, 250, 252), outline=BORDER, width=2)
    draw.text((hx2 - s(94), hy1 + s(32)), "Rescan", font=font(s(20), "semi"), fill=TEXT_MID)

    # Toolbar
    ty1 = hy2 + s(16)
    draw.rounded_rectangle([hx1, ty1, hx2, ty1 + s(64)], radius=s(16), fill=WHITE, outline=BORDER, width=2)
    draw.rounded_rectangle([hx1 + s(20), ty1 + s(18), hx1 + s(48), ty1 + s(46)], radius=s(6), fill=BLUE)
    draw_vector_checkmark(draw, hx1 + s(20), ty1 + s(18), s(28), width=s(4))
    draw.text((hx1 + s(64), ty1 + s(18)), "4/4 selected  ·  multi-currency", font=font(s(22), "semi"), fill=TEXT_DARK)
    draw_pill(draw, hx2 - s(126), ty1 + s(13), "4 trips", font(s(19), "bold"), bg=BLUE_LIGHT, fg=NAVY, border=BLUE_BORDER, pad_x=s(18), pad_y=s(7))

    # Trip cards
    cy = ty1 + s(80)
    for hotel, dates, city, price, status, conf, tax_lbl in MOCK_TRIPS:
        ch = s(112)
        draw.rounded_rectangle([hx1, cy, hx2, cy + ch], radius=s(16), fill=WHITE, outline=BORDER, width=2)
        draw.rounded_rectangle([hx1 + s(18), cy + s(22), hx1 + s(44), cy + s(48)], radius=s(6), fill=BLUE)
        draw_vector_checkmark(draw, hx1 + s(18), cy + s(22), s(26), width=s(4))
        draw.text((hx1 + s(60), cy + s(14)), hotel, font=font(s(23), "bold"), fill=TEXT_DARK)
        pb = draw.textbbox((0, 0), price, font=font(s(22), "bold"))
        draw.text((hx2 - s(20) - (pb[2] - pb[0]), cy + s(16)), price, font=font(s(22), "bold"), fill=NAVY)
        draw.text((hx1 + s(60), cy + s(48)), dates, font=font(s(19), "regular"), fill=TEXT_MID)
        cb = draw.textbbox((0, 0), city, font=font(s(19), "regular"))
        draw.text((hx2 - s(20) - (cb[2] - cb[0]), cy + s(48)), city, font=font(s(19), "regular"), fill=TEXT_MID)
        px = hx1 + s(60)
        w1 = draw_pill(draw, px, cy + s(76), status, font(s(15), "semi"), bg=(241, 245, 249), fg=TEXT_MID, pad_x=s(10), pad_y=s(4))
        px += w1 + s(8)
        if tax_lbl:
            w2 = draw_pill(draw, px, cy + s(76), tax_lbl, font(s(15), "semi"), bg=BLUE_LIGHT, fg=NAVY, pad_x=s(10), pad_y=s(4))
            px += w2 + s(8)
        draw_pill(draw, px, cy + s(76), conf, font(s(15), "regular"), bg=(248, 250, 252), fg=TEXT_MUTED, border=BORDER, pad_x=s(10), pad_y=s(4))
        cy += ch + s(12)

    # CSV Format bar
    fy = cy + s(4)
    draw.rounded_rectangle([hx1, fy, hx2, fy + s(58)], radius=s(14), fill=WHITE, outline=BORDER, width=2)
    draw.text((hx1 + s(18), fy + s(16)), "Excel CSV format", font=font(s(20), "semi"), fill=TEXT_MID)
    draw.rounded_rectangle([hx2 - s(370), fy + s(10), hx2 - s(14), fy + s(48)], radius=s(10), fill=(248, 250, 252), outline=BORDER, width=2)
    draw.text((hx2 - s(352), fy + s(16)), "Europe / Italy ( ;  |  12,50 )", font=font(s(19), "semi"), fill=TEXT_DARK)
    draw_vector_caret(draw, hx2 - s(36), fy + s(30), size=s(7))

    # Buttons
    by = fy + s(72)
    mid = hx1 + int((hx2 - hx1) * 0.44)
    draw.rounded_rectangle([hx1, by, mid - s(8), by + s(64)], radius=s(12), fill=WHITE, outline=BLUE_BORDER, width=3)
    eb = draw.textbbox((0, 0), "Export CSV", font=font(s(23), "bold"))
    draw.text((hx1 + (mid - s(8) - hx1 - (eb[2] - eb[0])) // 2, by + s(17)), "Export CSV", font=font(s(23), "bold"), fill=NAVY)

    draw.rounded_rectangle([mid + s(8), by, hx2, by + s(64)], radius=s(12), fill=BLUE)
    db = draw.textbbox((0, 0), "Download Receipts (4)", font=font(s(23), "bold"))
    draw.text((mid + s(8) + (hx2 - (mid + s(8)) - (db[2] - db[0])) // 2, by + s(17)), "Download Receipts (4)", font=font(s(23), "bold"), fill=WHITE)


def draw_slide_header(draw: ImageDraw.ImageDraw, headline: str, subheadline: str) -> None:
    hb = draw.textbbox((0, 0), headline, font=font(86, "bold"))
    draw.text(((2560 - (hb[2] - hb[0])) // 2, 76), headline, font=font(86, "bold"), fill=NAVY)
    sb = draw.textbbox((0, 0), subheadline, font=font(42, "regular"))
    draw.text(((2560 - (sb[2] - sb[0])) // 2, 192), subheadline, font=font(42, "regular"), fill=TEXT_MID)


# ------------------------------------------------------------------
# 5. Screenshot 1 — Hero Value Proposition (1280x800 RGB)
# ------------------------------------------------------------------
def make_screenshot_1() -> Path:
    img = Image.new("RGB", (2560, 1600), BG_LIGHT)
    draw_vertical_gradient(img, BG_LIGHT, BG_GRAD_BOT)
    draw = ImageDraw.Draw(img)

    draw_slide_header(
        draw,
        "Export Booking.com Trips to Excel CSV & Receipts",
        "Turn your Booking.com history into accounting-ready expense reports in seconds.",
    )

    # Feature pills
    pills = [
        ("One-Click Deep Scan", BLUE_LIGHT, NAVY, BLUE_BORDER),
        ("EU & US Excel Ready", BLUE_LIGHT, NAVY, BLUE_BORDER),
        ("100% Local & Private", EMERALD_BG, EMERALD_TEXT, EMERALD_BORDER),
    ]
    total_w = sum(draw.textbbox((0, 0), t, font=font(30, "bold"))[2] + 64 for t, *_ in pills) + 48
    px = (2560 - total_w) // 2
    for text, bg, fg, bdr in pills:
        w = draw_pill(draw, px, 278, text, font(30, "bold"), bg=bg, fg=fg, border=bdr, pad_x=32, pad_y=14)
        px += w + 24

    # Left: Mock Booking.com My Trips browser window
    bx1, by1, bx2, by2 = 110, 390, 1520, 1480
    draw_shadow_card(draw, (bx1, by1, bx2, by2), radius=24, fill=WHITE, outline=(203, 213, 225), outline_width=3)
    # Browser chrome bar
    draw.rounded_rectangle([bx1, by1, bx2, by1 + 78], radius=24, fill=(241, 245, 249))
    draw.rectangle([bx1, by1 + 44, bx2, by1 + 78], fill=(241, 245, 249))
    for i, col in enumerate(((248, 113, 113), (251, 191, 36), (52, 211, 153))):
        draw.ellipse([bx1 + 28 + i * 34, by1 + 28, bx1 + 48 + i * 34, by1 + 48], fill=col)
    draw.rounded_rectangle([bx1 + 150, by1 + 16, bx2 - 140, by1 + 62], radius=22, fill=WHITE, outline=BORDER, width=2)
    draw.text((bx1 + 184, by1 + 25), "https://secure.booking.com/mytrips", font=font(24, "regular"), fill=TEXT_MID)
    # Booking navy header inside browser
    draw.rectangle([bx1 + 2, by1 + 78, bx2 - 2, by1 + 178], fill=NAVY)
    draw.text((bx1 + 56, by1 + 106), "Booking.com", font=font(42, "bold"), fill=WHITE)
    draw.text((bx1 + 56, by1 + 220), "Bookings & Trips", font=font(46, "bold"), fill=TEXT_DARK)
    draw_pill(draw, bx1 + 56, by1 + 296, "Past Trips", font(24, "semi"), bg=BLUE_LIGHT, fg=BLUE, border=BLUE, pad_x=24, pad_y=10)
    draw_pill(draw, bx1 + 240, by1 + 296, "Upcoming", font(24, "regular"), bg=WHITE, fg=TEXT_MID, border=BORDER, pad_x=24, pad_y=10)

    # Stylized synthetic trip rows inside browser
    ry = by1 + 382
    for hotel, dates, city, price, status, _, _ in MOCK_TRIPS:
        draw.rounded_rectangle([bx1 + 56, ry, bx2 - 56, ry + 138], radius=16, fill=WHITE, outline=BORDER, width=2)
        draw.rounded_rectangle([bx1 + 76, ry + 20, bx1 + 176, ry + 118], radius=12, fill=(219, 234, 254))
        draw.text((bx1 + 108, ry + 50), city[:2].upper(), font=font(30, "bold"), fill=NAVY)
        draw.text((bx1 + 204, ry + 20), hotel, font=font(30, "bold"), fill=TEXT_DARK)
        draw.text((bx1 + 204, ry + 64), f"{dates}  ·  {city}", font=font(24, "regular"), fill=TEXT_MID)
        draw.text((bx1 + 204, ry + 98), status, font=font(21, "semi"), fill=EMERALD_TEXT)
        pb = draw.textbbox((0, 0), price, font=font(30, "bold"))
        draw.text((bx2 - 84 - (pb[2] - pb[0]), ry + 48), price, font=font(30, "bold"), fill=NAVY)
        ry += 162

    # Right overlapping crisp popup
    draw_popup_ready(draw, x=1575, y=380, scale=1.06)

    return save_rgb(img, (1280, 800), "screenshot_1_hero_1280x800.png")


# ------------------------------------------------------------------
# 6. Screenshot 2 — One-Click Deep Scan (1280x800 RGB)
# ------------------------------------------------------------------
def make_screenshot_2() -> Path:
    img = Image.new("RGB", (2560, 1600), BG_LIGHT)
    draw_vertical_gradient(img, BG_LIGHT, BG_GRAD_BOT)
    draw = ImageDraw.Draw(img)

    draw_slide_header(
        draw,
        "Deep Scan Every Trip Folder Automatically",
        "No more clicking into every city one by one. Built-in 400–600ms rate limiting protects your account.",
    )

    # Left: Booking.com Trip Folder grid
    bx1, by1, bx2, by2 = 120, 330, 1440, 1450
    draw_shadow_card(draw, (bx1, by1, bx2, by2), radius=24, fill=WHITE, outline=(203, 213, 225), outline_width=3)
    draw.rectangle([bx1 + 2, by1 + 2, bx2 - 2, by1 + 104], fill=NAVY)
    draw.text((bx1 + 48, by1 + 30), "Booking.com  —  My Trips Overview", font=font(36, "bold"), fill=WHITE)
    draw.text((bx1 + 48, by1 + 148), "Past Trips (5 destination folders)", font=font(36, "bold"), fill=TEXT_DARK)

    folders = [
        ("Milan", "12 May 2026 - 15 May 2026", "1 booking", (219, 234, 254)),
        ("Zurich", "2 Apr 2026 - 4 Apr 2026", "1 booking", (209, 250, 229)),
        ("London", "14 Mar 2026 - 16 Mar 2026", "1 booking", (254, 243, 199)),
        ("Paris", "19 Feb 2026 - 21 Feb 2026", "1 booking", (237, 233, 254)),
        ("Stockholm", "8 Jan 2026 - 11 Jan 2026", "1 booking", (224, 242, 254)),
    ]
    for idx, (city, dates, cnt, swatch) in enumerate(folders):
        col = idx % 2
        row = idx // 2
        fx = bx1 + 48 + col * 620
        fy = by1 + 240 + row * 260
        is_active = idx == 1
        draw.rounded_rectangle([fx, fy, fx + 580, fy + 220], radius=18, fill=BLUE_LIGHT if is_active else WHITE, outline=BLUE if is_active else BORDER, width=4 if is_active else 2)
        draw.rounded_rectangle([fx + 24, fy + 34, fx + 152, fy + 162], radius=14, fill=swatch)
        draw.text((fx + 56, fy + 76), city[:2].upper(), font=font(36, "bold"), fill=NAVY)
        draw.text((fx + 180, fy + 40), city, font=font(34, "bold"), fill=TEXT_DARK)
        draw.text((fx + 180, fy + 94), dates, font=font(23, "regular"), fill=TEXT_MID)
        draw.text((fx + 180, fy + 136), cnt, font=font(23, "semi"), fill=BLUE if is_active else TEXT_MUTED)

    # Right: Popup Deep Scan state + Progress Bar
    px, py, pw, ph = 1540, 340, 900, 1080
    draw_shadow_card(draw, (px, py, px + pw, py + ph), radius=28, fill=BG_LIGHT, outline=(190, 206, 228), outline_width=3)
    hx1, hy1, hx2, hy2 = px + 32, py + 32, px + pw - 32, py + 132
    draw.rounded_rectangle([hx1, hy1, hx2, hy2], radius=18, fill=WHITE, outline=BORDER, width=2)
    draw_receipt_emblem(draw, hx1 + 20, hy1 + 18, 64)
    draw.text((hx1 + 104, hy1 + 20), "Booking.com Exporter", font=font(32, "bold"), fill=NAVY)
    draw.text((hx1 + 104, hy1 + 60), "Expense CSV & printable receipts", font=font(22, "regular"), fill=TEXT_MUTED)

    # Live Progress card
    pcy = hy2 + 28
    draw.rounded_rectangle([hx1, pcy, hx2, pcy + 216], radius=20, fill=WHITE, outline=BLUE_BORDER, width=3)
    draw.text((hx1 + 28, pcy + 26), "Scanning folder: Zurich", font=font(28, "bold"), fill=TEXT_DARK)
    draw.text((hx2 - 110, pcy + 26), "2 / 5", font=font(28, "bold"), fill=NAVY)
    # Track & fill
    draw.rounded_rectangle([hx1 + 28, pcy + 88, hx2 - 28, pcy + 114], radius=13, fill=(226, 232, 240))
    draw.rounded_rectangle([hx1 + 28, pcy + 88, hx1 + 28 + int((hx2 - hx1 - 56) * 0.45), pcy + 114], radius=13, fill=BLUE)
    draw.text((hx1 + 28, pcy + 142), "Rate-limited sequential queue (400–600ms delay)", font=font(22, "regular"), fill=TEXT_MUTED)
    draw.text((hx2 - 110, pcy + 142), "Cancel", font=font(22, "bold"), fill=(185, 28, 28))

    # Trip folders detected card below
    fcy = pcy + 248
    draw.rounded_rectangle([hx1, fcy, hx2, fcy + 560], radius=20, fill=WHITE, outline=BORDER, width=2)
    draw.ellipse([hx1 + (hx2 - hx1) // 2 - 48, fcy + 54, hx1 + (hx2 - hx1) // 2 + 48, fcy + 150], fill=BLUE_LIGHT, outline=BLUE_BORDER, width=3)
    draw.text((hx1 + (hx2 - hx1) // 2 - 14, fcy + 74), "5", font=font(44, "bold"), fill=NAVY)
    t1 = "Trip Folders Detected"
    t1b = draw.textbbox((0, 0), t1, font=font(36, "bold"))
    draw.text((hx1 + (hx2 - hx1 - (t1b[2] - t1b[0])) // 2, fcy + 180), t1, font=font(36, "bold"), fill=TEXT_DARK)
    t2 = "Found 5 destination trip folders on this page."
    t2b = draw.textbbox((0, 0), t2, font=font(25, "regular"))
    draw.text((hx1 + (hx2 - hx1 - (t2b[2] - t2b[0])) // 2, fcy + 242), t2, font=font(25, "regular"), fill=TEXT_MID)
    t3 = "Run Deep Scan to collect every booking into one list."
    t3b = draw.textbbox((0, 0), t3, font=font(25, "regular"))
    draw.text((hx1 + (hx2 - hx1 - (t3b[2] - t3b[0])) // 2, fcy + 282), t3, font=font(25, "regular"), fill=TEXT_MID)

    # Primary Scan All Trips CTA
    draw.rounded_rectangle([hx1 + 110, fcy + 368, hx2 - 110, fcy + 452], radius=14, fill=BLUE)
    bt = "Scan All Trips (5 folders)"
    btb = draw.textbbox((0, 0), bt, font=font(30, "bold"))
    draw.text((hx1 + (hx2 - hx1 - (btb[2] - btb[0])) // 2, fcy + 390), bt, font=font(30, "bold"), fill=WHITE)

    draw_pill(draw, hx1 + 145, fcy + 486, "Prevents HTTP 429 anti-bot blocks", font(24, "bold"), bg=EMERALD_BG, fg=EMERALD_TEXT, border=EMERALD_BORDER, pad_x=28, pad_y=12)

    return save_rgb(img, (1280, 800), "screenshot_2_deepscan_1280x800.png")


# ------------------------------------------------------------------
# 7. Screenshot 3 — 14-Column Accounting CSV in Excel (1280x800 RGB)
# ------------------------------------------------------------------
def make_screenshot_3() -> Path:
    img = Image.new("RGB", (2560, 1600), BG_LIGHT)
    draw_vertical_gradient(img, BG_LIGHT, BG_GRAD_BOT)
    draw = ImageDraw.Draw(img)

    draw_slide_header(
        draw,
        "Clean 14-Column CSV — Ready for Excel & Accountants",
        "Auto-detects US ( , | 58.74 ) & European ( ; | 58,74 ) Excel formats with UTF-8 BOM.",
    )

    # Excel window mockup
    ex1, ey1, ex2, ey2 = 100, 320, 2460, 1340
    draw_shadow_card(draw, (ex1, ey1, ex2, ey2), radius=24, fill=WHITE, outline=(190, 206, 228), outline_width=3)
    # Excel green top bar
    draw.rounded_rectangle([ex1, ey1, ex2, ey1 + 94], radius=24, fill=(22, 101, 52))
    draw.rectangle([ex1, ey1 + 52, ex2, ey1 + 94], fill=(22, 101, 52))
    draw.text((ex1 + 42, ey1 + 24), "Booking_Trips_Export_2026-05-18.csv   —   Microsoft Excel", font=font(32, "bold"), fill=WHITE)
    draw_pill(draw, ex2 - 390, ey1 + 20, "UTF-8 BOM  ·  NO GARBLED TEXT", font(20, "bold"), bg=(21, 128, 61), fg=WHITE, border=(134, 239, 172), pad_x=20, pad_y=10)

    # Formula bar
    draw.rectangle([ex1 + 2, ey1 + 94, ex2 - 2, ey1 + 158], fill=(248, 250, 252))
    draw.line([(ex1, ey1 + 158), (ex2, ey1 + 158)], fill=BORDER, width=2)
    draw.text((ex1 + 36, ey1 + 112), "fx", font=font(26, "bold"), fill=TEXT_MUTED)
    draw.text((ex1 + 104, ey1 + 112), '=SUMIF(L2:L6; "EUR"; K2:K6)   →   1.000,50 EUR   (True Excel decimals ready for accounting)', font=font(24, "semi"), fill=EMERALD_TEXT)

    # Spreadsheet grid
    cols = [
        ("Confirmation #", 250),
        ("Check_In", 195),
        ("Check_Out", 195),
        ("Nights", 110),
        ("Hotel", 430),
        ("City", 210),
        ("Country", 125),
        ("Status", 170),
        ("Subtotal", 175),
        ("Taxes_Fees", 175),
        ("Total_Amount", 195),
        ("Curr", 126),
    ]
    rows_data = [
        ("4189234567", "2026-05-12", "2026-05-15", "3", "Grand Hotel Milano", "Milan", "IT", "Confirmed", "467,50", "18,00", "485,50", "EUR"),
        ("5510928374", "2026-04-02", "2026-04-04", "2", "Zurich Central Suites", "Zurich", "CH", "Completed", "640,00", "0,00", "640,00", "CHF"),
        ("6620192837", "2026-03-14", "2026-03-16", "2", "The Kensington Arms", "London", "GB", "Completed", "377,95", "12,00", "389,95", "GBP"),
        ("7731049281", "2026-02-19", "2026-02-21", "2", "Hôtel de la Paix", "Paris", "FR", "Completed", "283,00", "12,00", "295,00", "EUR"),
        ("8842109384", "2026-01-08", "2026-01-11", "3", "Nordic Harbor Inn", "Stockholm", "SE", "Completed", "220,00", "0,00", "220,00", "EUR"),
    ]

    gx = ex1 + 2
    gy = ey1 + 160
    rh = 96
    # Header row
    cx = gx
    for title, w in cols:
        draw.rectangle([cx, gy, cx + w, gy + rh], fill=(239, 246, 255), outline=BORDER, width=2)
        draw.text((cx + 14, gy + 32), title, font=font(22, "bold"), fill=NAVY)
        cx += w

    # Data rows
    for r_idx, row in enumerate(rows_data):
        ry = gy + rh * (r_idx + 1)
        bg = WHITE if r_idx % 2 == 0 else (250, 252, 255)
        cx = gx
        for c_idx, (val, (_, w)) in enumerate(zip(row, cols)):
            draw.rectangle([cx, ry, cx + w, ry + rh], fill=bg, outline=BORDER, width=1)
            is_num = c_idx in (3, 8, 9, 10)
            f = font(23, "bold" if c_idx == 10 else "regular")
            col_fill = NAVY if c_idx == 10 else TEXT_DARK
            if is_num:
                vb = draw.textbbox((0, 0), val, font=f)
                draw.text((cx + w - 16 - (vb[2] - vb[0]), ry + 32), val, font=f, fill=col_fill)
            else:
                draw.text((cx + 14, ry + 32), val, font=f, fill=col_fill)
            cx += w

    # Summary Row
    sy = gy + rh * 6
    draw.rectangle([gx, sy, ex2 - 2, sy + rh], fill=EMERALD_BG, outline=EMERALD_BORDER, width=2)
    draw.text((gx + 24, sy + 30), "Accounting Identity Verified:  Subtotal + Taxes_Fees = Total_Amount   (includes Tax_Notes & Receipt_URL columns)", font=font(25, "bold"), fill=EMERALD_TEXT)

    # Bottom callouts
    badges = [
        ("Auto-extracted Confirmation # & Country", BLUE_LIGHT, NAVY, BLUE_BORDER),
        ("Multi-Currency (€, $, £, CHF)", BLUE_LIGHT, NAVY, BLUE_BORDER),
        ("CSV Formula Injection Protected", EMERALD_BG, EMERALD_TEXT, EMERALD_BORDER),
    ]
    tw = sum(draw.textbbox((0, 0), t, font=font(28, "bold"))[2] + 64 for t, *_ in badges) + 60
    px = (2560 - tw) // 2
    for text, bg, fg, bdr in badges:
        w = draw_pill(draw, px, 1412, text, font(28, "bold"), bg=bg, fg=fg, border=bdr, pad_x=32, pad_y=16)
        px += w + 30

    return save_rgb(img, (1280, 800), "screenshot_3_excel_csv_1280x800.png")


# ------------------------------------------------------------------
# 8. Screenshot 4 — Batch Printable Receipts + Cost Summary (1280x800)
# ------------------------------------------------------------------
def make_screenshot_4() -> Path:
    img = Image.new("RGB", (2560, 1600), BG_LIGHT)
    draw_vertical_gradient(img, BG_LIGHT, BG_GRAD_BOT)
    draw = ImageDraw.Draw(img)

    draw_slide_header(
        draw,
        "Batch-Download Clean, Print-Ready Receipts",
        "Sanitized filenames and an automatic Cost & Tax Summary ready for Ctrl+P → Save as PDF.",
    )

    # Left: Printable receipt preview
    rx1, ry1, rx2, ry2 = 110, 320, 1620, 1480
    draw_shadow_card(draw, (rx1, ry1, rx2, ry2), radius=22, fill=WHITE, outline=(203, 213, 225), outline_width=3)
    draw.text((rx1 + 52, ry1 + 42), "Booking.com", font=font(44, "bold"), fill=NAVY)
    draw.text((rx2 - 440, ry1 + 40), "Booking Confirmation", font=font(30, "bold"), fill=TEXT_DARK)
    draw.text((rx2 - 440, ry1 + 82), "CONFIRMATION: 4189.234.567", font=font(24, "bold"), fill=BLUE)
    draw.line([(rx1 + 52, ry1 + 132), (rx2 - 52, ry1 + 132)], fill=BORDER, width=2)

    # Property & dates strip
    draw.rounded_rectangle([rx1 + 52, ry1 + 158, rx2 - 52, ry1 + 320], radius=14, fill=(248, 250, 252), outline=BORDER, width=2)
    draw.text((rx1 + 80, ry1 + 184), "Grand Hotel Milano", font=font(34, "bold"), fill=TEXT_DARK)
    draw.text((rx1 + 80, ry1 + 234), "Via Manzoni 12, 20121 Milan, Italy", font=font(24, "regular"), fill=TEXT_MID)
    draw.text((rx2 - 460, ry1 + 188), "CHECK-IN      CHECK-OUT     NIGHTS", font=font(20, "bold"), fill=TEXT_MUTED)
    draw.text((rx2 - 460, ry1 + 230), "12 May        15 May           3", font=font(28, "bold"), fill=NAVY)

    # PRICE & Injected Expense & Tax Summary box
    draw.text((rx1 + 52, ry1 + 356), "PRICE", font=font(24, "bold"), fill=TEXT_MUTED)
    draw.text((rx1 + 52, ry1 + 390), "EUR 485.50", font=font(56, "bold"), fill=TEXT_DARK)

    sx1, sy1, sx2, sy2 = rx1 + 52, ry1 + 480, rx2 - 52, ry1 + 1090
    draw.rounded_rectangle([sx1, sy1, sx2, sy2], radius=18, fill=(248, 251, 255), outline=BLUE_BORDER, width=4)
    draw.text((sx1 + 34, sy1 + 28), "Expense & Tax Summary (Booking.com Accounting Attachment)", font=font(30, "bold"), fill=NAVY)

    summary_rows = [
        ("Confirmation Number", "#4189234567"),
        ("Property", "Grand Hotel Milano — Milan (IT)"),
        ("Stay Dates", "2026-05-12  →  2026-05-15 (3 nights)"),
        ("Status / Payment", "Confirmed  ·  Booking.com"),
        ("Accommodation Subtotal", "EUR 467.50"),
        ("Taxes & Fees (VAT / City Tax)", "EUR 18.00"),
        ("Tax Breakdown Note", "Includes EUR 18.00 taxes/fees"),
    ]
    row_y = sy1 + 92
    for label, val in summary_rows:
        draw.text((sx1 + 34, row_y), label, font=font(25, "regular"), fill=TEXT_MID)
        vb = draw.textbbox((0, 0), val, font=font(25, "semi"))
        draw.text((sx2 - 34 - (vb[2] - vb[0]), row_y), val, font=font(25, "semi"), fill=TEXT_DARK)
        row_y += 58

    draw.line([(sx1 + 34, row_y + 8), (sx2 - 34, row_y + 8)], fill=(147, 197, 253), width=3)
    draw.text((sx1 + 34, row_y + 26), "Total Paid (Tax-Inclusive)", font=font(30, "bold"), fill=NAVY)
    tb = draw.textbbox((0, 0), "EUR 485.50", font=font(36, "bold"))
    draw.text((sx2 - 34 - (tb[2] - tb[0]), row_y + 22), "EUR 485.50", font=font(36, "bold"), fill=NAVY)

    # Right: Sanitized Downloads Folder preview
    dx1, dy1, dx2, dy2 = 1690, 380, 2460, 1410
    draw_shadow_card(draw, (dx1, dy1, dx2, dy2), radius=24, fill=WHITE, outline=(190, 206, 228), outline_width=3)
    draw.text((dx1 + 36, dy1 + 34), "Downloads Folder", font=font(34, "bold"), fill=NAVY)
    draw.text((dx1 + 36, dy1 + 84), "OS-safe sanitized filenames (Windows / macOS / Linux)", font=font(22, "regular"), fill=TEXT_MUTED)

    files = [
        ("Booking_Trips_Export_2026-05-18.csv", "Excel CSV · 14 columns", EMERALD_BG, EMERALD_TEXT),
        ("Booking_Receipt_2026-05-12_Grand-Hotel-Milano_Milan.html", "Printable HTML · EUR 485.50", BLUE_LIGHT, NAVY),
        ("Booking_Receipt_2026-04-02_Zurich-Central-Suites_Zurich.html", "Printable HTML · CHF 640.00", BLUE_LIGHT, NAVY),
        ("Booking_Receipt_2026-03-14_The-Kensington-Arms_London.html", "Printable HTML · GBP 389.95", BLUE_LIGHT, NAVY),
        ("Booking_Receipt_2026-02-19_Hotel-de-la-Paix_Paris.html", "Printable HTML · EUR 295.00", BLUE_LIGHT, NAVY),
    ]
    fy = dy1 + 150
    for fname, meta, badge_bg, badge_fg in files:
        draw.rounded_rectangle([dx1 + 32, fy, dx2 - 32, fy + 148], radius=16, fill=(248, 250, 252), outline=BORDER, width=2)
        draw_pill(draw, dx1 + 52, fy + 20, "CSV" if fname.endswith(".csv") else "HTML", font(20, "bold"), bg=badge_bg, fg=badge_fg, pad_x=16, pad_y=6)
        # Wrap long filename nicely
        short_name = fname if len(fname) <= 44 else fname[:41] + "..."
        draw.text((dx1 + 52, fy + 68), short_name, font=font(22, "bold"), fill=TEXT_DARK)
        draw.text((dx1 + 52, fy + 104), meta, font=font(20, "regular"), fill=TEXT_MID)
        fy += 168

    return save_rgb(img, (1280, 800), "screenshot_4_receipt_pdf_1280x800.png")


# ------------------------------------------------------------------
# 9. Screenshot 5 — Privacy-First & 3-Step Simplicity (1280x800 RGB)
# ------------------------------------------------------------------
def make_screenshot_5() -> Path:
    img = Image.new("RGB", (2560, 1600), BG_LIGHT)
    draw_vertical_gradient(img, BG_LIGHT, BG_GRAD_BOT)
    draw = ImageDraw.Draw(img)

    draw_slide_header(
        draw,
        "100% Local. Zero Servers. Zero Tracking.",
        "Your Booking.com login session, trip history, and receipts never leave your browser.",
    )

    # Left: Built-in How to Use popup card
    px, py, pw, ph = 140, 340, 1080, 1110
    draw_shadow_card(draw, (px, py, px + pw, py + ph), radius=28, fill=BG_LIGHT, outline=(190, 206, 228), outline_width=3)
    hx1, hy1, hx2, hy2 = px + 36, py + 36, px + pw - 36, py + 144
    draw.rounded_rectangle([hx1, hy1, hx2, hy2], radius=20, fill=WHITE, outline=BORDER, width=2)
    draw_receipt_emblem(draw, hx1 + 22, hy1 + 20, 68)
    draw.text((hx1 + 110, hy1 + 22), "Booking.com Exporter", font=font(34, "bold"), fill=NAVY)
    draw.text((hx1 + 110, hy1 + 66), "Expense CSV & printable receipts", font=font(22, "regular"), fill=TEXT_MUTED)
    draw.rounded_rectangle([hx2 - 196, hy1 + 28, hx2 - 134, hy1 + 82], radius=12, fill=BLUE_LIGHT, outline=BLUE, width=3)
    draw.text((hx2 - 175, hy1 + 36), "?", font=font(28, "bold"), fill=BLUE)
    draw.rounded_rectangle([hx2 - 118, hy1 + 28, hx2 - 20, hy1 + 82], radius=12, fill=(248, 250, 252), outline=BORDER, width=2)
    draw.text((hx2 - 102, hy1 + 39), "Rescan", font=font(22, "semi"), fill=TEXT_MID)

    # Expanded Help Card
    gy1 = hy2 + 28
    draw.rounded_rectangle([hx1, gy1, hx2, py + ph - 40], radius=22, fill=(248, 251, 255), outline=BLUE_BORDER, width=4)
    draw.text((hx1 + 38, gy1 + 36), "How to Use (3 Quick Steps)", font=font(36, "bold"), fill=NAVY)

    steps = [
        ("1. Open Booking.com My Trips", "Sign in to secure.booking.com/mytrips as usual."),
        ("2. Scan Your Stays", "Click 'Scan All Trips' to gather every destination folder automatically."),
        ("3. Export CSV or Download Receipts", "Pick Europe ( ; | 12,50 ) or US ( , | 12.50 ) Excel format, or save printable receipts ready for Ctrl+P -> PDF."),
    ]
    sy = gy1 + 124
    for title, body in steps:
        draw.rounded_rectangle([hx1 + 36, sy, hx2 - 36, sy + 188], radius=16, fill=WHITE, outline=BORDER, width=2)
        draw.text((hx1 + 64, sy + 26), title, font=font(30, "bold"), fill=TEXT_DARK)
        # Wrap body text manually for crisp readability
        words = body.split()
        lines, cur = [], ""
        for w in words:
            test = (cur + " " + w).strip()
            if draw.textbbox((0, 0), test, font=font(24, "regular"))[2] > (hx2 - hx1 - 130):
                lines.append(cur)
                cur = w
            else:
                cur = test
        if cur:
            lines.append(cur)
        ly = sy + 78
        for ln in lines:
            draw.text((hx1 + 64, ly), ln, font=font(24, "regular"), fill=TEXT_MID)
            ly += 38
        sy += 212

    draw_pill(draw, hx1 + 36, sy + 20, "100% local in your browser — data never leaves your device", font(24, "bold"), bg=EMERALD_BG, fg=EMERALD_TEXT, border=EMERALD_BORDER, pad_x=28, pad_y=16)

    # Right: 3 Trust & Security Cards
    pillars = [
        ("Zero External Servers", "All parsing, CSV generation, and receipt downloads run locally inside Chrome/Edge. No cloud database, no telemetry, no ads.", EMERALD_BG, EMERALD_TEXT),
        ("Least-Privilege MV3 Permissions", "Strictly limited to activeTab, downloads, and https://secure.booking.com/*. Never reads other websites or browsing history.", BLUE_LIGHT, NAVY),
        ("Zero Remote Code & XSS-Safe", "Pure Vanilla JavaScript with strict Manifest V3 CSP (script-src 'self'), zero innerHTML sinks, and CSV formula-injection defense.", BLUE_LIGHT, NAVY),
    ]
    cy = 370
    for title, desc, bg, fg in pillars:
        draw_shadow_card(draw, (1300, cy, 2430, cy + 310), radius=24, fill=WHITE, outline=BORDER, outline_width=2)
        draw_pill(draw, 1344, cy + 38, "VERIFIED", font(22, "bold"), bg=bg, fg=fg, pad_x=22, pad_y=8)
        draw.text((1344, cy + 104), title, font=font(38, "bold"), fill=NAVY)
        words = desc.split()
        lines, cur = [], ""
        for w in words:
            test = (cur + " " + w).strip()
            if draw.textbbox((0, 0), test, font=font(26, "regular"))[2] > 1030:
                lines.append(cur)
                cur = w
            else:
                cur = test
        if cur:
            lines.append(cur)
        ly = cy + 166
        for ln in lines:
            draw.text((1344, ly), ln, font=font(26, "regular"), fill=TEXT_MID)
            ly += 40
        cy += 354

    return save_rgb(img, (1280, 800), "screenshot_5_privacy_guide_1280x800.png")


def main() -> None:
    generators = (
        make_cws_store_icon,
        make_edge_store_logo,
        make_small_promo,
        make_marquee_promo,
        make_screenshot_1,
        make_screenshot_2,
        make_screenshot_3,
        make_screenshot_4,
        make_screenshot_5,
    )
    for fn in generators:
        out = fn()
        with Image.open(out) as im:
            print(f"Generated {out.name:<38} {im.size[0]}x{im.size[1]}  mode={im.mode}")


if __name__ == "__main__":
    main()
