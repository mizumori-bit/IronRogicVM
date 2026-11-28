"""経路探索（Visibility Graph + Dijkstra）。軸平行矩形の遮蔽物（movement を遮るもの）専用。

- 経由点: 各遮蔽物の4隅の外側（隅から x,y 各方向へ clearance+1 だけ離した点）。
- 接続可否: 線分と「矩形を半径 clearance で膨らませた角丸矩形」が交わらないこと（機体半径＋余裕を考慮）。
- 決定性: ノードIDは (遮蔽物ID, 隅番号) の昇順で振り、Dijkstra は (距離を1e-6に丸めた値, ノードID) で並べる。
  同距離ならIDが小さい経路が採用される。flank（-1..+1）は経由点ごとの微小な追加コストで左右の傾向を出す。
"""
import heapq
import math

import maps as mp

CORNERS = ((-1, -1), (1, -1), (1, 1), (-1, 1))      # 隅番号 0..3（左下・右下・右上・左上）


def _seg_blocked(o, r, x0, y0, x1, y1):
    """線分が、矩形 o を半径 r で膨らませた角丸矩形に入るなら True（厳密なミンコフスキー和）。"""
    xs, ys, xe, ye = o["x"], o["y"], o["x"] + o["width"], o["y"] + o["height"]
    if mp.seg_rect_t(x0, y0, x1, y1, {"x": xs - r, "y": ys, "width": o["width"] + 2 * r, "height": o["height"]}) is not None:
        return True
    if mp.seg_rect_t(x0, y0, x1, y1, {"x": xs, "y": ys - r, "width": o["width"], "height": o["height"] + 2 * r}) is not None:
        return True
    return any(mp.seg_circle_t(x0, y0, x1, y1, cx, cy, r) is not None for cx, cy in ((xs, ys), (xe, ys), (xe, ye), (xs, ye)))


def _dist_to_rect(o, x, y):
    px, py = mp.closest_point(o, x, y)
    return math.hypot(x - px, y - py)


class NavGraph:
    def __init__(self, obstacles, arena, radius, margin=8.0):
        self.obs = sorted((o for o in obstacles if o["blocks"].get("movement")), key=lambda o: o["id"])
        self.W, self.H = arena
        self.r = radius + margin                  # 接続判定の半径（機体半径＋余裕）
        off = self.r + 1.0
        self.nodes = []                           # (x, y, 遮蔽物ID, 隅番号)
        for o in self.obs:
            for ci, (sx, sy) in enumerate(CORNERS):
                x = o["x"] + (o["width"] if sx > 0 else 0) + sx * off
                y = o["y"] + (o["height"] if sy > 0 else 0) + sy * off
                if not (self.r <= x <= self.W - self.r and self.r <= y <= self.H - self.r):
                    continue
                if any(_dist_to_rect(p, x, y) < self.r for p in self.obs if p is not o):
                    continue
                self.nodes.append((x, y, o["id"], ci))
        n = len(self.nodes)
        self.edges = [[] for _ in range(n)]       # 静的な経由点同士の接続
        for i in range(n):
            for j in range(i + 1, n):
                if self.visible(self.nodes[i][0], self.nodes[i][1], self.nodes[j][0], self.nodes[j][1]):
                    d = math.hypot(self.nodes[i][0] - self.nodes[j][0], self.nodes[i][1] - self.nodes[j][1])
                    self.edges[i].append((j, d))
                    self.edges[j].append((i, d))

    def visible(self, x0, y0, x1, y1):
        return not any(_seg_blocked(o, self.r, x0, y0, x1, y1) for o in self.obs)

    def push_out(self, x, y):
        """点が遮蔽物の膨らみ（半径 r）の内側なら、外へ押し出す。アリーナ内に収める。"""
        for _ in range(4):
            moved = False
            for o in self.obs:
                res = mp.push_out_circle(o, x, y, self.r + 0.5)
                if res is not None:
                    x, y = res[0], res[1]
                    moved = True
            x = min(max(x, self.r), self.W - self.r)
            y = min(max(y, self.r), self.H - self.r)
            if not moved:
                break
        return x, y

    def path(self, sx, sy, gx, gy, flank=0.0, flank_px=6.0):
        """(sx,sy) から (gx,gy) への経由点列（最後は目的地。途中に遮蔽物が無ければ [目的地] のみ）。
        flank: -1..+1。+側は進行方向の左側の経由点を、-側は右側を、わずかに安く評価する。"""
        sx, sy = self.push_out(sx, sy)
        gx, gy = self.push_out(gx, gy)
        if self.visible(sx, sy, gx, gy):
            return [(gx, gy)]
        n = len(self.nodes)
        S, G = n, n + 1                           # 始点・終点のノード番号（経由点より後ろ）
        adj_s, adj_g = [], []
        for i, (x, y, _, _) in enumerate(self.nodes):
            if self.visible(sx, sy, x, y):
                adj_s.append((i, math.hypot(x - sx, y - sy)))
            if self.visible(x, y, gx, gy):
                adj_g.append((i, math.hypot(x - gx, y - gy)))
        gmap = dict(adj_g)
        gdx, gdy = gx - sx, gy - sy

        def bias(i):
            if not flank:
                return 0.0
            x, y = self.nodes[i][0], self.nodes[i][1]
            cross = gdx * (y - sy) - gdy * (x - sx)          # >0: 目的地方向の左側
            return -flank * flank_px * (1.0 if cross > 0 else -1.0 if cross < 0 else 0.0)

        best = {S: 0.0}
        prev = {}
        pq = [(0.0, S)]
        done = set()
        while pq:
            d, u = heapq.heappop(pq)
            if u in done:
                continue
            done.add(u)
            if u == G:
                break
            if u == S:
                nxt = adj_s
            else:
                nxt = list(self.edges[u]) + ([(G, gmap[u])] if u in gmap else [])
            for v, w in nxt:
                nd = round(d + w + (bias(v) if v < n else 0.0), 6)
                if v not in best or nd < best[v] - 1e-9 or (abs(nd - best[v]) <= 1e-9 and v not in done and u < prev.get(v, 1 << 30)):
                    best[v] = nd
                    prev[v] = u
                    heapq.heappush(pq, (nd, v))
        if G not in prev:
            return [(gx, gy)]                     # 到達不能: 直進（物理側の滑走に任せる）
        out, u = [], G
        while u != S:
            out.append((gx, gy) if u == G else (self.nodes[u][0], self.nodes[u][1]))
            u = prev[u]
        out.reverse()
        return out
