"""The shipwreck the bell docks beside during a long break (art/out/wreck.webp).

A transparent layer: an old wooden ship with iron fittings lying tilted on a
low silt mound, its mast snapped, the hull broken open amidships so a few
ragged ribs stand up against the water. Very dark ink silhouette, a faint cold
rim light along its upper edges, one bone highlight on the rail. No warm
colour (the bell's lamp is the only warm thing on screen).

Same method as render_bell.py / render_deep_zones.py: 2x supersample, jittered
ink edges, solid shapes stay crisp, only the rim-light glow layer is blurred.
The web page fades it in only during LONG_BREAK (see src/styles/scene.css).
Fixed seed, identical output on every run.
Run:  python3 art/render_wreck.py
"""
import math
import random

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

from render_ink import OUT, fbm, save_webp, wobble_poly

# ---- tunables -------------------------------------------------------------
SEED = 1866
S = 2                          # supersampling; final image is downscaled by S
CW, CH = 1200, 560             # final canvas (px); the hull is drawn inside it
TILT = -0.11                   # radians; bow (left) raised, stern settled
HULL_LEN = 900                 # px (final) from stern to bow tip
HULL_H = 170                   # px (final) deck line to keel at midships
KEEL_Y = 455                   # px (final) keel line at midships
JITTER = 3.2                   # px (final) wobble of the ink edges
BREAK_AT = (0.42, 0.62)        # hull broken open between these fractions (stern 0 -> bow 1)
RIB_COUNT = 6
MAST_AT = 0.70                 # mast foot position along the hull
MAST_LEAN = -0.62              # radians from vertical (leans away from the bell)
MAST_LEN = 230                 # px (final) before the snap
HULL_RGB = (13, 17, 25)        # ink-indigo body
HULL_ALPHA = 236
SHADE_RGB = (5, 7, 12)         # lower hull / hatching
RIB_RGB = (17, 22, 31)
RIM_RGB = (112, 150, 150)      # cold faded-teal rim light
RIM_ALPHA = 165
GLOW_ALPHA = 62               # strength of the soft rim glow
RIM_GLOW_BLUR = 5              # px (final), glow layer only
BONE_RGB = (196, 192, 172)     # the single pale highlight on the rail
BONE_ALPHA = 70
SILT_RGB = (10, 13, 20)
SILT_ALPHA = 200
HATCH_ALPHA = 60
FOOT_DEPTH = 58                # px (final) how far the silt buries the keel amidships
QUALITY = 78
# ---------------------------------------------------------------------------

W, H = CW * S, CH * S
rng = random.Random(SEED)
random.seed(SEED)
np.random.seed(SEED)

# The hull is laid out in a local frame: u along the hull (0 stern .. 1 bow),
# v up from the keel. to_xy() places it on the canvas with the tilt.
X0 = (CW - HULL_LEN) * 0.62 * S   # stern x (px, supersampled)
PIVOT = (X0, KEEL_Y * S)


def to_xy(u, v):
    x = X0 + u * HULL_LEN * S
    y = KEEL_Y * S - v * S
    px, py = PIVOT
    dx, dy = x - px, y - py
    c, s = math.cos(TILT), math.sin(TILT)
    return (px + dx * c - dy * s, py + dx * s + dy * c)


def layer():
    return Image.new("RGBA", (W, H), (0, 0, 0, 0))


def jit(cx, cy, rx, ry, n=48, amp=2.0):
    pts = []
    for a in np.linspace(0, 2 * math.pi, n, endpoint=False):
        r = 1 + random.uniform(-amp, amp) / max(rx, 1)
        pts.append((cx + rx * r * math.cos(a), cy + ry * r * math.sin(a)))
    return pts


def deck_v(u):
    """Height of the deck line above the keel: a sheer that rises to the bow."""
    castle = 0.20 * HULL_H * max(0.0, (0.14 - u) / 0.14) ** 0.5
    return HULL_H * (0.82 + 0.08 * u + 0.30 * max(0.0, u - 0.8) / 0.2) + castle


def keel_v(u):
    """Bottom of the hull: flat keel, curving up into the bow and the stern."""
    bow = max(0.0, (u - 0.72) / 0.28) ** 1.8 * HULL_H * 0.95
    stern = max(0.0, (0.12 - u) / 0.12) ** 1.4 * HULL_H * 0.55
    return bow + stern


def hull_outline(u0=0.0, u1=1.0, n=60):
    us = np.linspace(u0, u1, n)
    top = [to_xy(u, deck_v(u)) for u in us]
    bot = [to_xy(u, keel_v(u)) for u in us[::-1]]
    return top + bot


def broken_gap():
    """The torn-open section: a ragged bite out of the upper hull amidships."""
    a, b = BREAK_AT
    pts = [to_xy(a, deck_v(a) + 4)]
    n = 9
    for i in range(1, n):
        u = a + (b - a) * i / n
        depth = HULL_H * (0.38 + 0.34 * math.sin(math.pi * i / n)) + rng.uniform(-14, 14)
        pts.append(to_xy(u, deck_v(u) - depth))
    pts.append(to_xy(b, deck_v(b) + 4))
    pts.append(to_xy(b, deck_v(b) + 40))
    pts.append(to_xy(a, deck_v(a) + 40))
    return pts


def mask_of(draw_fn):
    m = Image.new("L", (W, H), 0)
    draw_fn(ImageDraw.Draw(m))
    return np.asarray(m, np.float32) / 255.0


def main():
    jx = JITTER * S
    # ---- silt mound the hull rests in (soft, fades out at its edges) ----
    silt = layer()
    ds = ImageDraw.Draw(silt)
    sx0, sx1 = to_xy(-0.12, 0)[0], to_xy(1.08, 0)[0]
    pts = [(sx0, H)]
    for i in range(41):
        f = i / 40
        x = sx0 + (sx1 - sx0) * f
        y = KEEL_Y * S + (20 - 46 * math.sin(math.pi * f) ** 0.7 + 10 * math.sin(f * 19)) * S
        pts.append((x, y))
    pts.append((sx1, H))
    ds.polygon(wobble_poly(pts, 2.5 * S, rng, 3), fill=SILT_RGB + (SILT_ALPHA,))
    sa = np.asarray(silt, np.float32).copy()
    yy, xx = np.mgrid[0:H, 0:W].astype(np.float32)
    cxs = (sx0 + sx1) / 2
    fade = np.clip(1 - np.abs(xx - cxs) / ((sx1 - sx0) * 0.5), 0, 1) ** 0.6
    fade *= np.clip((H - yy) / (H * 0.14), 0, 1) ** 0.8
    sa[..., 3] *= fade
    silt = Image.fromarray(sa.astype("uint8"))

    # ---- hull body: outline minus the torn gap ----
    hull_pts = wobble_poly(hull_outline() + [hull_outline()[0]], jx, rng, 2)
    gap_pts = wobble_poly(broken_gap() + [broken_gap()[0]], jx * 1.4, rng, 2)
    m_hull = mask_of(lambda d: d.polygon(hull_pts, fill=255))
    m_gap = mask_of(lambda d: d.polygon(gap_pts, fill=255))
    m_body = np.clip(m_hull - m_gap, 0, 1)

    # ---- ribs standing up through the gap (ragged, uneven ends) ----
    ribs = layer()
    dr = ImageDraw.Draw(ribs)
    rim = layer()       # crisp rim lines
    rim_g = Image.new("L", (W, H), 0)   # glow mask (blurred later)
    dg = ImageDraw.Draw(rim_g)
    drim = ImageDraw.Draw(rim)
    a, b = BREAK_AT
    rib_tops = []
    for k in range(RIB_COUNT):
        u = a + (b - a) * (k + 0.5) / RIB_COUNT + rng.uniform(-0.01, 0.01)
        top = deck_v(u) + rng.uniform(-30, 26) - (18 if k in (1, 4) else 0)
        pts = []
        for i in range(13):
            t = i / 12
            v = keel_v(u) + 10 + (top - keel_v(u) - 10) * t
            bend = 16 * math.sin(t * math.pi * 0.9) * (1 if k % 2 else 0.6)
            pts.append(to_xy(u - bend / HULL_LEN, v))
        pts = [(x + rng.uniform(-1, 1) * S, y + rng.uniform(-1, 1) * S) for x, y in pts]
        wd = int(rng.uniform(9, 13) * S)
        dr.line(pts, fill=RIB_RGB + (HULL_ALPHA,), width=wd, joint="curve")
        # a splintered tip
        tx, ty = pts[-1]
        dr.polygon([(tx - wd * 0.5, ty + 4 * S), (tx + rng.uniform(-3, 5) * S, ty - rng.uniform(6, 14) * S),
                    (tx + wd * 0.5, ty + 4 * S)], fill=RIB_RGB + (HULL_ALPHA,))
        # rim light on the side facing the water above
        drim.line([(x - wd * 0.38, y) for x, y in pts[5:]], fill=RIM_RGB + (int(RIM_ALPHA * 0.7),), width=max(2, S))
        dg.line([(x - wd * 0.3, y) for x, y in pts[6:]], fill=110, width=3 * S)
        rib_tops.append((tx, ty))
    # a stringer that once tied the ribs together, now broken and sagging
    sag = [to_xy(a + (b - a) * f, deck_v(a) - 52 - 26 * math.sin(math.pi * f) + rng.uniform(-3, 3)) for f in np.linspace(0, 0.68, 12)]
    dr.line(sag, fill=RIB_RGB + (220,), width=5 * S, joint="curve")

    # ---- the broken mast and a hanging yard ----
    mast = layer()
    dm = ImageDraw.Draw(mast)
    fx, fy = to_xy(MAST_AT, deck_v(MAST_AT) - 4)
    ang = MAST_LEAN + TILT
    L = MAST_LEN * S
    tx, ty = fx + math.sin(ang) * L, fy - math.cos(ang) * L
    mast_line = [(fx + (tx - fx) * t + rng.uniform(-1, 1) * S, fy + (ty - fy) * t + rng.uniform(-1, 1) * S) for t in np.linspace(0, 1, 14)]
    for i in range(len(mast_line) - 1):
        f = i / (len(mast_line) - 1)
        dm.line([mast_line[i], mast_line[i + 1]], fill=HULL_RGB + (HULL_ALPHA,), width=int((15 - 6 * f) * S))
    # snapped top: a jagged splinter
    nx, ny = math.cos(ang), math.sin(ang)
    dm.polygon([(tx - nx * 5 * S, ty - ny * 5 * S), (tx + math.sin(ang) * 18 * S, ty - math.cos(ang) * 18 * S),
                (tx + math.sin(ang) * 6 * S + nx * 2 * S, ty - math.cos(ang) * 6 * S),
                (tx + math.sin(ang) * 11 * S + nx * 6 * S, ty - math.cos(ang) * 11 * S), (tx + nx * 5 * S, ty + ny * 5 * S)],
               fill=HULL_RGB + (HULL_ALPHA,))
    # the yard, hanging askew from two-thirds up
    yx, yy0 = fx + math.sin(ang) * L * 0.62, fy - math.cos(ang) * L * 0.62
    ya = ang + 0.42
    yl = 112 * S
    y_a = (yx - math.sin(ya) * yl * 0.35, yy0 + math.cos(ya) * yl * 0.35)
    y_b = (yx + math.sin(ya) * yl * 0.65, yy0 - math.cos(ya) * yl * 0.65)
    dm.line(wobble_poly([y_a, y_b], 1.2 * S, rng, 6), fill=HULL_RGB + (225,), width=6 * S)
    # rigging: two slack lines hanging off, one trailing to the rail
    rail = to_xy(0.92, deck_v(0.92))
    for p0, p1, sagk in ((y_b, rail, 40), (mast_line[9], to_xy(0.5, deck_v(0.5) - 10), 55)):
        line = []
        for t in np.linspace(0, 1, 24):
            line.append((p0[0] + (p1[0] - p0[0]) * t, p0[1] + (p1[1] - p0[1]) * t + math.sin(math.pi * t) * sagk * S))
        dm.line(line, fill=(20, 26, 34, 170), width=max(2, int(1.6 * S)))
    # rim light down the mast's lit side
    drim.line([(x - 6 * S, y) for x, y in mast_line[2:]], fill=RIM_RGB + (int(RIM_ALPHA * 0.8),), width=max(2, S))
    dg.line([(x - 6 * S, y) for x, y in mast_line[3:]], fill=130, width=4 * S)

    # ---- compose the hull body: mottled ink, darker toward the keel ----
    u_img = np.clip((xx - X0) / (HULL_LEN * S), 0, 1)
    low = np.clip((yy - (KEEL_Y - HULL_H) * S) / (HULL_H * S), 0, 1)
    body = np.array(HULL_RGB, np.float32) * (1 - 0.55 * low[..., None]) + np.array(SHADE_RGB, np.float32) * 0.55 * low[..., None]
    mott = fbm(H, W, SEED + 1, 1.5)
    body *= (0.82 + 0.4 * mott)[..., None]
    # planking: faint seams that follow the hull's tilt
    c, s = math.cos(TILT), math.sin(TILT)
    along = -(xx - PIVOT[0]) * s + (yy - PIVOT[1]) * c    # distance across the hull
    seam = (np.mod(along + 6 * np.sin(xx / (70 * S)), 19 * S) < 1.6 * S).astype(np.float32)
    seam *= np.clip((fbm(H, W, SEED + 2, 1.2) - 0.3) * 3, 0, 1)
    body = body * (1 - 0.5 * seam[..., None]) + np.array((32, 40, 48), np.float32) * 0.5 * seam[..., None]
    # engraved shade hatching on the lower, stern-ward half
    hatch = (np.mod(xx * 0.8 + yy, 7 * S) < 1.4 * S).astype(np.float32) * np.clip(low * 1.4 - 0.25, 0, 1)
    body = body * (1 - hatch[..., None] * HATCH_ALPHA / 255) + np.array(SHADE_RGB, np.float32) * hatch[..., None] * HATCH_ALPHA / 255
    _ = u_img
    # the torn edge of the planking: a broken inner line of slightly paler wood
    edge_gap = np.asarray(Image.fromarray((m_gap * 255).astype("uint8")).filter(ImageFilter.MaxFilter(5 * S // 2 * 2 + 1)), np.float32) / 255.0
    torn = np.clip(edge_gap - m_gap, 0, 1) * m_hull
    body = body * (1 - 0.6 * torn[..., None]) + np.array((40, 50, 56), np.float32) * 0.6 * torn[..., None]
    # ink outline, broken in places (dry brush)
    dil = np.asarray(Image.fromarray((m_body * 255).astype("uint8")).filter(ImageFilter.MaxFilter(3 * S + 1)), np.float32) / 255.0
    outline = np.clip(dil - m_body, 0, 1) * np.clip((fbm(H, W, SEED + 3, 1.0) - 0.15) * 4, 0, 1)

    hull_rgba = np.zeros((H, W, 4), np.float32)
    hull_rgba[..., :3] = body
    hull_rgba[..., 3] = m_body * HULL_ALPHA
    ol = outline * 0.9
    hull_rgba[..., :3] = hull_rgba[..., :3] * (1 - ol[..., None]) + np.array((3, 4, 8), np.float32) * ol[..., None]
    hull_rgba[..., 3] = np.maximum(hull_rgba[..., 3], ol * 240)
    hull_img = Image.fromarray(hull_rgba.clip(0, 255).astype("uint8"))

    # three portholes, unevenly spaced (never a pair: no faces)
    ports = layer()
    dp = ImageDraw.Draw(ports)
    for u, r in ((0.10, 9), (0.33, 11), (0.80, 9)):
        px, py = to_xy(u, deck_v(u) * 0.56)
        dp.polygon(jit(px, py, r * S, r * S * 0.95, amp=1.4 * S), fill=(2, 3, 6, 250))
        dp.arc((px - (r + 3) * S, py - (r + 3) * S, px + (r + 3) * S, py + (r + 3) * S), 200, 320,
               fill=RIM_RGB + (60,), width=max(2, S))
    # rivet heads along the iron sheer strake
    for u in np.linspace(0.04, 0.95, 34):
        if a - 0.01 < u < b + 0.01:
            continue
        px, py = to_xy(u, deck_v(u) - 14)
        r = 1.8 * S
        dp.ellipse((px - r, py - r, px + r, py + r), fill=(44, 54, 60, 150))

    # ---- rim light along the deck line (crisp line + blurred glow) ----
    deck = [to_xy(u, deck_v(u) + 1) for u in np.linspace(0.02, 1.0, 70) if not (a < u < b)]
    seg1 = [p for p, u in zip(deck, [u for u in np.linspace(0.02, 1.0, 70) if not (a < u < b)]) if u <= a]
    seg2 = [p for p, u in zip(deck, [u for u in np.linspace(0.02, 1.0, 70) if not (a < u < b)]) if u >= b]
    for seg in (seg1, seg2):
        seg = [(x + rng.uniform(-0.8, 0.8) * S, y + rng.uniform(-0.8, 0.8) * S) for x, y in seg]
        drim.line(seg, fill=RIM_RGB + (RIM_ALPHA,), width=max(2, int(1.5 * S)), joint="curve")
        dg.line(seg, fill=150, width=5 * S, joint="curve")
    # bow stem: a faint lit edge on the raised prow
    stem = [to_xy(u, keel_v(u) + (deck_v(u) - keel_v(u)) * 0.98) for u in np.linspace(0.93, 1.0, 6)]
    stem += [to_xy(1.0 - 0.012 * t, deck_v(1.0) * (1 - t) + keel_v(1.0) * t) for t in np.linspace(0, 0.6, 8)]
    drim.line(stem, fill=RIM_RGB + (int(RIM_ALPHA * 0.8),), width=max(2, S))
    # one bone highlight: a short worn stretch of the bow rail
    bone = [to_xy(u, deck_v(u) + 2) for u in np.linspace(0.84, 0.93, 10)]
    drim.line(bone, fill=BONE_RGB + (BONE_ALPHA,), width=2 * S)

    # glow layer: cold, soft, the only blurred thing
    glow = rim_g.filter(ImageFilter.GaussianBlur(RIM_GLOW_BLUR * S))
    ga = np.asarray(glow, np.float32) / 255.0
    glow_rgba = np.zeros((H, W, 4), np.float32)
    glow_rgba[..., :3] = RIM_RGB
    glow_rgba[..., 3] = ga * GLOW_ALPHA
    glow_img = Image.fromarray(glow_rgba.astype("uint8"))

    # a few weed strands hanging from the rail and the ribs (drawn, not blurred)
    weed = layer()
    dw = ImageDraw.Draw(weed)
    for (x, y) in rib_tops[::2] + [to_xy(0.33, deck_v(0.33)), to_xy(0.88, deck_v(0.88))]:
        n = 10
        pts = [(x + math.sin(i * 0.9 + x) * 3 * S + i * 0.6 * S, y + i * 4.2 * S) for i in range(n)]
        dw.line(pts, fill=(18, 26, 30, 170), width=max(2, int(1.4 * S)), joint="curve")

    img = layer()
    img = Image.alpha_composite(img, silt)
    img = Image.alpha_composite(img, ribs)       # ribs behind the near hull wall
    img = Image.alpha_composite(img, mast)
    img = Image.alpha_composite(img, glow_img)
    img = Image.alpha_composite(img, hull_img)
    img = Image.alpha_composite(img, ports)
    img = Image.alpha_composite(img, weed)
    img = Image.alpha_composite(img, rim)

    # silt piled against the hull's foot: the keel is buried, the mound
    # edge stays crisp and wobbly, its body fades into the page below
    foot = layer()
    df = ImageDraw.Draw(foot)
    fx0, fx1 = to_xy(-0.10, 0)[0], to_xy(1.04, 0)[0]
    pts = [(fx0, H)]
    for i in range(49):
        f = i / 48
        u = -0.10 + 1.14 * f
        x = fx0 + (fx1 - fx0) * f
        uc = min(max(u, 0.0), 0.72)
        top = to_xy(uc, 0)[1] + (u - uc) * HULL_LEN * S * math.sin(TILT)
        bump = math.sin(math.pi * f)
        lift = FOOT_DEPTH * S * bump ** 0.2 + 6 * S * math.sin(f * 31) + 4 * S * math.sin(f * 67 + 1)
        drop = (1 - bump ** 0.35) * 170 * S
        pts.append((x, top + 26 * S - lift + drop))
    pts.append((fx1, H))
    df.polygon(wobble_poly(pts, 3.0 * S, rng, 3), fill=SILT_RGB + (238,))
    fa = np.asarray(foot, np.float32).copy()
    fa[..., 3] *= np.clip((1 - np.abs(xx - (fx0 + fx1) / 2) / ((fx1 - fx0) * 0.5)) * 2.2, 0, 1) ** 0.9
    # a few lighter specks of sediment on the mound's lit crest
    img = Image.alpha_composite(img, Image.fromarray(fa.clip(0, 255).astype("uint8")))
    crest = layer()
    dc = ImageDraw.Draw(crest)
    dc.line([(x, y + 2 * S) for x, y in pts[6:-6]], fill=RIM_RGB + (34,), width=max(2, S))
    img = Image.alpha_composite(img, crest)

    # final: alpha fade at the very bottom so it melts into the page
    arr = np.asarray(img, np.float32).copy()
    arr[..., 3] *= np.clip((H - yy) / (H * 0.08), 0, 1)
    img = Image.fromarray(arr.clip(0, 255).astype("uint8"))
    final = img.resize((CW, CH), Image.LANCZOS)
    OUT.mkdir(exist_ok=True)
    save_webp(final, "wreck.webp", QUALITY)


if __name__ == "__main__":
    main()
