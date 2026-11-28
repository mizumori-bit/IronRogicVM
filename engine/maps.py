"""マップ定義（maps/*.json）と幾何ヘルパー。軸平行矩形の遮蔽物のみ。

blocks: movement（機体）/ projectile（弾・ミサイル）/ radar（スキャン・射線）を独立に指定する。
"""
import hashlib
import json
import math
import os

HERE = os.path.dirname(os.path.abspath(__file__))
MAPS_DIR = os.path.join(HERE, "maps")
DEFAULT_MAP_ID = "arena_open_01"
BLOCK_KINDS = ("movement", "projectile", "radar")


class MapError(Exception):
    pass


def load_map(map_id=DEFAULT_MAP_ID, maps_dir=None):
    if not isinstance(map_id, str) or not map_id.replace("_", "").isalnum():
        raise MapError(f"map_id が不正: {map_id!r}")
    p = os.path.join(maps_dir or MAPS_DIR, map_id + ".json")
    try:
        with open(p, encoding="utf-8") as f:
            m = json.load(f)
    except (OSError, json.JSONDecodeError) as e:
        raise MapError(f"マップを読めない: {map_id}（{e}）")
    if m.get("map_id") != map_id:
        raise MapError(f"map_id 不一致: ファイル {map_id} の中身は {m.get('map_id')!r}")
    for o in m.get("obstacles", []):
        if o.get("shape") != "rect" or not all(k in o for k in ("id", "x", "y", "width", "height", "blocks")):
            raise MapError(f"{map_id}: obstacle 不正 {o!r}")
    return m


def map_sha256(m):
    """正規化JSON（キー順ソート・空白なし・UTF-8）の SHA-256。"""
    s = json.dumps(m, sort_keys=True, separators=(",", ":"), ensure_ascii=False)
    return hashlib.sha256(s.encode("utf-8")).hexdigest()


def map_info(m):
    return {"id": m["map_id"], "version": m["map_version"], "sha256": map_sha256(m)}


def obstacles_of(m, kind=None):
    obs = m.get("obstacles", []) if m else []
    return [o for o in obs if kind is None or o["blocks"].get(kind)]


# ------------------------------------------------------------------ 幾何
def seg_rect_t(x0, y0, x1, y1, o):
    """線分 (x0,y0)-(x1,y1) が矩形 o に入る最初の媒介変数 t（0..1）。交わらなければ None。
    始点が内部なら 0.0。"""
    rx0, ry0, rx1, ry1 = o["x"], o["y"], o["x"] + o["width"], o["y"] + o["height"]
    dx, dy = x1 - x0, y1 - y0
    tmin, tmax = 0.0, 1.0
    for p, d, lo, hi in ((x0, dx, rx0, rx1), (y0, dy, ry0, ry1)):
        if abs(d) < 1e-12:
            if p < lo or p > hi:
                return None
        else:
            ta, tb = (lo - p) / d, (hi - p) / d
            if ta > tb:
                ta, tb = tb, ta
            tmin, tmax = max(tmin, ta), min(tmax, tb)
            if tmin > tmax:
                return None
    return tmin


def first_obstacle_hit(obstacles, x0, y0, x1, y1):
    """(t, obstacle) の最小 t。無ければ (None, None)。"""
    best, bo = None, None
    for o in obstacles:
        t = seg_rect_t(x0, y0, x1, y1, o)
        if t is not None and (best is None or t < best):
            best, bo = t, o
    return best, bo


def has_line_of_sight(obstacles, x0, y0, x1, y1, kind="radar"):
    """kind を遮る遮蔽物が線分と交わらなければ True。"""
    return all(seg_rect_t(x0, y0, x1, y1, o) is None for o in obstacles if o["blocks"].get(kind))


def seg_circle_t(x0, y0, x1, y1, cx, cy, r):
    """線分が円に入る最初の t。交わらなければ None。"""
    dx, dy = x1 - x0, y1 - y0
    fx, fy = x0 - cx, y0 - cy
    a = dx * dx + dy * dy
    c = fx * fx + fy * fy - r * r
    if c <= 0:
        return 0.0
    if a == 0:
        return None
    b = 2 * (fx * dx + fy * dy)
    disc = b * b - 4 * a * c
    if disc < 0:
        return None
    t = (-b - math.sqrt(disc)) / (2 * a)
    return t if 0.0 <= t <= 1.0 else None


def closest_point(o, x, y):
    return (min(max(x, o["x"]), o["x"] + o["width"]), min(max(y, o["y"]), o["y"] + o["height"]))


def push_out_circle(o, x, y, r):
    """円 (x,y,r) が矩形 o と重なっていれば、重なりを解消した (x,y, nx, ny) を返す。
    重なりなしは None。法線 (nx,ny) は矩形から円へ向かう単位ベクトル。"""
    px, py = closest_point(o, x, y)
    dx, dy = x - px, y - py
    d2 = dx * dx + dy * dy
    if d2 >= r * r:
        return None
    if d2 > 1e-18:
        d = math.sqrt(d2)
        nx, ny = dx / d, dy / d
        return px + nx * r, py + ny * r, nx, ny
    # 中心が内部: 最小貫通軸へ押し出す
    cands = ((x - o["x"], -1.0, 0.0), (o["x"] + o["width"] - x, 1.0, 0.0),
             (y - o["y"], 0.0, -1.0), (o["y"] + o["height"] - y, 0.0, 1.0))
    pen, nx, ny = min(cands, key=lambda t: t[0])
    if nx:
        return (o["x"] - r if nx < 0 else o["x"] + o["width"] + r), y, nx, ny
    return x, (o["y"] - r if ny < 0 else o["y"] + o["height"] + r), nx, ny


def circle_overlaps(obstacles, x, y, r):
    return any(push_out_circle(o, x, y, r) is not None for o in obstacles)
