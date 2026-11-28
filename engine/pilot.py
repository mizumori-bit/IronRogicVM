"""pilot：固定の判断表で操縦桿を操作するBot。方針（数値・選択肢）は orders から取る。

毎ティック、上から順に見る（構造と既定動作は固定）:
  （体力=HP と エネルギー=EN は別。後退・有利不利・目標距離の調整はHP基準、射撃停止だけEN基準）
  1 後退条件(orders)を満たし、敵瀕死の例外に当たらない -> 敵から離れる方向へ後退移動
  2 敵が見えていない -> レーダーを回して探す + 探索移動
  3 敵が見えている   -> 状況で移動スタイルを選ぶ。目標距離(orders、エネルギー差で調整)へ寄せる
  4 常時             -> レーダー: lock なら追随、spin なら回転
  5 敵が見えていて砲が使える -> 照準(予測射撃の有無は orders)、火力は距離別、エネルギー下限未満なら撃たない
pilot 内部の定数は pilot_config.json。
"""
import json
import math
import os
from collections import Counter

from bots import RefAIBot, WALL_MARGIN  # noqa: F401  (補助関数 _steer/_orbit/_wall/_predict を流用)
import maps as mp
from nav import NavGraph
from engine import Intent, dir_to, norm180
from orders import normalize_orders

HERE = os.path.dirname(os.path.abspath(__file__))


def load_pilot_config(path=None):
    with open(path or os.path.join(HERE, "pilot_config.json"), encoding="utf-8") as f:
        return json.load(f)


def clamp(v, lo, hi):
    return max(lo, min(hi, v))


class PilotBot(RefAIBot):
    def __init__(self, orders=None, pcfg=None):
        super().__init__({"mode": "pilot"})
        self.orders = normalize_orders(orders)        # 不正なら OrdersError
        self.pc = pcfg or load_pilot_config()
        self.rows = Counter()                          # どの行が採用されたか（検証用）

    def on_round_start(self, rnd, idx, machine):
        super().on_round_start(rnd, idx, machine)
        self.retreating = False
        self.graph = None                 # NavGraph（遮蔽物ありマップで初回に作る）
        self.nav_path, self.nav_goal = [], None
        self.nav_need = True
        self.nav_ref, self.nav_ref_tick = None, 0
        self.start_pos = None
        self.patrol_idx, self.hunt_dead_turn = 0, None
        self.cv = None                    # 遮蔽物戦術の状態（plan/state/待機tick…）
        self.cover_off_until = -1
        self.opp_until = -1
        self.last_fire_tick = -10 ** 9

    # --------------------------------------------------------------- 経路探索
    def _goto(self, it, me, tick, k, goal, frac=None):
        """目的地 goal へ向かう（遮蔽物があれば経由点経由）。到着（目的地の hunt/arrive 内）なら True。"""
        pc, g = self.pc, self.graph
        cv = self.orders["cover"]
        flank = (cv["flank_preference"] - 0.5) * 2.0
        if self.nav_goal is None or math.hypot(goal[0] - self.nav_goal[0], goal[1] - self.nav_goal[1]) > pc["nav_goal_move"]:
            self.nav_need = True          # 敵の最終確認位置（目的地）が大きく変わった
        if self.nav_path:
            wx, wy = self.nav_path[0]
            d = math.hypot(wx - me["x"], wy - me["y"])
            if len(self.nav_path) > 1 and d < pc["nav_arrive"]:
                self.nav_need = True      # 経由点に到着
            elif self.nav_ref is None or d < self.nav_ref - pc["nav_stall_progress"]:
                self.nav_ref, self.nav_ref_tick = d, tick
            elif tick - self.nav_ref_tick > pc["nav_stall_ticks"] * k:
                self.nav_need = True      # 一定時間進路が進まない
                self.nav_ref = None
        if self.nav_need or not self.nav_path:
            self.nav_path = g.path(me["x"], me["y"], goal[0], goal[1], flank, pc["nav_flank_px"])
            self.nav_goal, self.nav_need = goal, False
            self.nav_ref, self.nav_ref_tick = None, tick
        wx, wy = self.nav_path[0]
        if len(self.nav_path) == 1 and math.hypot(goal[0] - me["x"], goal[1] - me["y"]) < pc["cover_arrive"]:
            return True
        self._steer(it, me, dir_to(me["x"], me["y"], wx, wy), self.vmax * (pc["nav_speed_fraction"] if frac is None else frac))
        return False

    def _patrol_point(self, me):
        W, H = self.W, self.H
        sx, sy = self.start_pos
        pts = [(W - sx, H - sy), (W * 0.25, H * 0.25), (W * 0.75, H * 0.75), (W * 0.25, H * 0.75), (W * 0.75, H * 0.25)]
        return pts[self.patrol_idx % len(pts)]

    def _hunt(self, it, me, tick, k):
        """敵を見失った/最終確認位置が古い: 最終確認位置へ。着いても見えなければ巡回点へ（遮蔽物ありマップのみ）。"""
        e, pc = self.enemy, self.pc
        if e is not None and e["turn"] != self.hunt_dead_turn:
            goal = (e["x"], e["y"])
            if math.hypot(goal[0] - me["x"], goal[1] - me["y"]) < pc["hunt_arrive"]:
                self.hunt_dead_turn = e["turn"]
                self.nav_need = True
                goal = self._patrol_point(me)
        else:
            goal = self._patrol_point(me)
            if math.hypot(goal[0] - me["x"], goal[1] - me["y"]) < pc["hunt_arrive"]:
                self.patrol_idx += 1
                self.nav_need = True
                goal = self._patrol_point(me)
        self._goto(it, me, tick, k, goal)

    # --------------------------------------------------------------- 遮蔽物戦術
    def _clear(self, x, y):
        """機体を置ける点か（アリーナ内・遮蔽物から機体半径＋余裕以上離れる）。"""
        r = self.graph.r
        return (r <= x <= self.W - r and r <= y <= self.H - r
                and all(math.hypot(x - mp.closest_point(o, x, y)[0], y - mp.closest_point(o, x, y)[1]) >= r + 2.0
                        for o in self.graph.obs))

    def _hide_spot(self, o, E, dist_out):
        """敵 E から見て遮蔽物 o の真裏（縁から dist_out 離れた点）。置けて射線が遮られる点でなければ None。"""
        cx, cy = o["x"] + o["width"] / 2, o["y"] + o["height"] / 2
        ux, uy = cx - E[0], cy - E[1]
        n = math.hypot(ux, uy)
        if n < 1e-6 or mp.seg_rect_t(E[0], E[1], E[0], E[1], o) is not None:
            return None
        ux, uy = ux / n, uy / n
        half = min((o["width"] / 2) / abs(ux) if abs(ux) > 1e-9 else 1e18, (o["height"] / 2) / abs(uy) if abs(uy) > 1e-9 else 1e18)
        for sc in (1.0, 0.7, 0.45):
            hx, hy = cx + ux * (half + dist_out * sc), cy + uy * (half + dist_out * sc)
            if self._clear(hx, hy) and not mp.has_line_of_sight(self.graph.obs, E[0], E[1], hx, hy, "projectile"):
                return hx, hy
        return None

    def _shadow_lat(self, o, E, H):
        """E→H を軸にした H の位置での影の左右端（左が正）。"""
        ax, ay = H[0] - E[0], H[1] - E[1]
        aH = math.hypot(ax, ay)
        ax, ay = ax / aH, ay / aH
        lo, hi = 1e9, -1e9
        for sx, sy in ((0, 0), (1, 0), (1, 1), (0, 1)):
            rx, ry = o["x"] + sx * o["width"] - E[0], o["y"] + sy * o["height"] - E[1]
            al, lat = rx * ax + ry * ay, -rx * ay + ry * ax
            if al > 1.0:
                lat = lat * aH / al
            else:
                lat = 1e9 if lat >= 0 else -1e9
            lo, hi = min(lo, lat), max(hi, lat)
        return lo, hi, (-ay, ax)

    def _cover_plan(self, me, E, mode):
        """最寄りの遮蔽物の裏 H と、そこから射線を通す peek 点 P を決める。無ければ None。"""
        cv, pc = self.orders["cover"], self.pc
        cd = cv["cover_distance"] if mode != "aggressive" else self.R + 25.0
        best = None
        for o in self.graph.obs:
            if not o["blocks"].get("projectile"):
                continue
            H = self._hide_spot(o, E, cd)
            if H is None:
                continue
            lo, hi, perp = self._shadow_lat(o, E, H)
            if mode == "aggressive":
                if math.hypot(E[0] - H[0], E[1] - H[1]) > math.hypot(E[0] - me["x"], E[1] - me["y"]) - 40.0:
                    continue
                P = None
            else:
                if min(hi, -lo) < self.R + pc["cover_min_shadow_half"]:
                    continue
                P, bestc = None, None
                sgn = (cv["flank_preference"] - 0.5) * 2.0
                for side in (1, -1):
                    lat = hi + cv["peek_distance"] if side > 0 else lo - cv["peek_distance"]
                    q = (H[0] + perp[0] * lat, H[1] + perp[1] * lat)
                    if abs(lat) > 5000 or not self._clear(*q) or not mp.has_line_of_sight(self.graph.obs, E[0], E[1], q[0], q[1], "projectile"):
                        continue
                    c = math.hypot(q[0] - me["x"], q[1] - me["y"]) - sgn * side * 60.0
                    if bestc is None or c < bestc:
                        P, bestc = q, c
                if P is None or math.hypot(E[0] - P[0], E[1] - P[1]) > pc["range_fraction"] * me["range"]:
                    continue
            score = math.hypot(H[0] - me["x"], H[1] - me["y"]) if mode != "aggressive" else math.hypot(E[0] - H[0], E[1] - H[1])
            if best is None or score < best[0] - 1e-9:
                best = (score, {"id": o["id"], "E": E, "H": H, "P": P})
        return None if best is None else best[1]

    def _cover_step(self, it, me, tick, k, e, age, dist, dmg_pct, retreating):
        """遮蔽物戦術の移動。移動を決めたら True（通常の移動スタイルは使わない）。"""
        cvo, pc = self.orders["cover"], self.pc
        mode = cvo["use_cover"]
        if mode == "off" or tick < self.cover_off_until or age > pc["cover_stale_ticks"] * k:
            return False
        E = (e["x"], e["y"])
        if mode == "aggressive" and (retreating or dist <= self._tdist_cache * 1.2):
            self.cv = None
            return False
        if mode == "opportunistic":
            active = self.cv is not None
            hit = dmg_pct >= pc["cover_hit_pct"]
            blocked = not mp.has_line_of_sight(self.graph.obs, me["x"], me["y"], E[0], E[1], "projectile")
            if hit or retreating or (not active and blocked):
                self.opp_until = tick + pc["cover_hold_ticks"] * k
            if tick > self.opp_until:
                self.cv = None
                return False
        cv = self.cv
        if cv is None:
            cv = self.cv = {"plan": None, "state": "hide", "wait": 0, "total": 0, "peek_at": 0, "dmg_n": 0, "near_ticks": 0}
        if cv["plan"] is None or math.hypot(E[0] - cv["plan"]["E"][0], E[1] - cv["plan"]["E"][1]) > pc["cover_replan_dist"] \
                or (mode == "aggressive" and math.hypot(me["x"] - cv["plan"]["H"][0], me["y"] - cv["plan"]["H"][1]) < pc["cover_arrive"]):
            cv["plan"] = self._cover_plan(me, E, mode)
            self.nav_need = True
        plan = cv["plan"]
        if plan is None:
            return False
        cv["total"] += 1
        patience = max(cvo["cover_patience"], 1) * k
        H, P = plan["H"], plan["P"]
        if mode == "aggressive":
            target, row = H, "c:hop"
        else:
            if cv["state"] == "hide":
                target, row = H, "c:hide"
                ready = me["gun_heat"] <= 0 and me["fire_cooldown"] <= 0 and me["energy"] > 1.0
                if ready and P is not None and cv["wait"] >= pc["cover_min_hide_ticks"] * k:
                    cv["state"], cv["peek_at"], cv["dmg_n"] = "peek", tick, len(self.damage_events)
            if cv["state"] == "peek":
                target, row = P, "c:peek"
                if (self.last_fire_tick >= cv["peek_at"] or tick - cv["peek_at"] > pc["cover_peek_max_ticks"] * k
                        or len(self.damage_events) > cv["dmg_n"]):
                    cv["state"], cv["wait"] = "hide", 0
                    target, row = H, "c:hide"
        near = math.hypot(target[0] - me["x"], target[1] - me["y"]) < pc["cover_arrive"]
        if near:
            cv["wait"] += 1
            cv["near_ticks"] += 1
        if cv["near_ticks"] > patience or cv["total"] > pc["cover_total_factor"] * patience + 90 * k:
            self.cover_off_until = tick + pc["cover_cooldown_ticks"] * k      # 停滞防止: 通常の移動へ戻る
            self.cv = None
            self.rows["c:patience_exit"] += 1
            return False
        self.rows[row] += 1
        if near and cv["state"] == "hide" and mode != "aggressive":
            it.target_speed = 0.0          # 影の中で待つ
            it.turn_rate = 0.0
        else:
            self._goto(it, me, tick, k, target, 1.0)
        return True

    def _orbit_safe(self, it, me, dist, tdist):
        """周回。進行方向の少し先が遮蔽物に当たるなら周回方向を反転。両方向とも塞がれていれば False。"""
        g, la = self.graph, self.pc["orbit_look_ahead"]
        for _ in range(2):
            self._orbit(it, me, dist, tdist)
            h = math.radians(me["direction"] + it.turn_rate)
            if g.visible(me["x"], me["y"], me["x"] + la * math.sin(h), me["y"] + la * math.cos(h)):
                return True
            self.orbit_dir *= -1
        return False

    # --------------------------------------------------------------- 行1
    def _retreat_check(self, adv, own_pct, enemy_pct, dmg_pct):
        o, pc = self.orders["retreat"], self.pc
        near_death = enemy_pct <= o["enemy_near_death_pct"] and own_pct > enemy_pct
        if self.retreating:
            if near_death or adv >= -o["hysteresis_pct"] / 2.0:
                self.retreating = False
            return self.retreating
        if near_death:
            return False
        trig = ((own_pct <= o["energy_below_pct"] and adv < 0)
                or adv <= o["energy_diff_below"]
                or (dmg_pct >= o["recent_damage_above"] and adv < 0
                    and own_pct <= pc["under_fire_energy_max_pct"]))
        if trig:
            self.retreating = True
        return trig

    # --------------------------------------------------------------- 行3
    def _style(self, adv, dmg_pct, wall_dist):
        mv, pc = self.orders["movement"], self.pc
        if adv >= pc["chase_advantage"]:
            return mv["advantage_style"]
        if wall_dist < pc["wall_style_distance"] and adv < pc["wall_style_advantage"]:
            return mv["disadvantage_wall_style"]
        if abs(adv) <= pc["even_band"] and dmg_pct >= pc["seesaw_damage_pct"]:
            return mv["even_under_fire_style"]
        return mv["default_style"]

    def _aggression(self, adv, dist, tdist, enemy_pct, dmg_pct):
        pc = self.pc
        a = clamp(0.5 + adv / pc["advantage_scale"], pc["min_aggression"], 1.0)
        if enemy_pct <= pc["finish_boost_energy_pct"] and adv > 0:
            a = max(a, 0.9)
        if adv >= 0 and dist > tdist * 1.5:
            a = max(a, 0.7)
        if dmg_pct >= pc["heavy_fire_damage_pct"] and adv < 0:
            a *= 0.6
        return clamp(a, pc["min_aggression"], 1.0)

    def _target_distance(self, me, adv):
        td, pc = self.orders["target_distance"], self.pc
        d = td["base"] * (1.0 - clamp(adv / 50.0, -1.0, 1.0) * td["energy_diff_adjust"])
        d = clamp(d, td["min"], td["max"])
        return min(d, pc["range_fraction"] * me["range"], pc["scan_fraction"] * me["scan_range"])

    # ------------------------------------------------------ 遮蔽物の基本回避
    def _avoid_obstacles(self, it, me, obstacles):
        """遮蔽物に近づきすぎたら離れる。向かっている方向が遮蔽物側なら、接線方向（進行方向に近い側）
        へ外向き成分を足して滑らせる（張り付いて止まるのを防ぐ最低限。経路探索はしない）。"""
        pc, R = self.pc, self.R
        reach = R + pc["obstacle_margin"]
        # 現在の操舵目標（_steer は turn_rate=相対角で書く）
        want = math.radians(me["direction"] + it.turn_rate)
        wx, wy = math.sin(want), math.cos(want)
        vx = vy = 0.0
        for o in obstacles:
            if not o["blocks"].get("movement"):
                continue
            px, py = mp.closest_point(o, me["x"], me["y"])
            dx, dy = me["x"] - px, me["y"] - py
            d = math.hypot(dx, dy)
            if d >= reach:
                continue
            if d < 1e-9:       # 内部（通常は起きない）: 矩形中心から外へ
                dx, dy = me["x"] - (o["x"] + o["width"] / 2), me["y"] - (o["y"] + o["height"] / 2)
                d = math.hypot(dx, dy) or 1.0
            nx, ny = dx / d, dy / d
            closeness = 1.0 - max(d - R, 0.0) / pc["obstacle_margin"]      # 0（縁）〜1（接触）
            dot = wx * nx + wy * ny
            if dot < 0.0:      # 遮蔽物へ向かっている: 法線成分を消して接線へ
                tx, ty = wx - dot * nx, wy - dot * ny
                tl = math.hypot(tx, ty)
                if tl < 1e-6:  # 真正面: 固定の側（時計回り）へ
                    tx, ty, tl = ny, -nx, 1.0
                vx += tx / tl + nx * pc["obstacle_outward_weight"] * closeness
                vy += ty / tl + ny * pc["obstacle_outward_weight"] * closeness
            else:              # 離れる向き: 邪魔しない
                continue
        if vx or vy:
            self._steer(it, me, math.degrees(math.atan2(vx, vy)), it.target_speed or None)

    # --------------------------------------------------------------- ミサイル警報への反応
    def _evade_missile(self, it, me, od):
        """警報装置の観測（missile_warning）で誘導弾が飛来中なら、弾の進行方向（=方位の反対）に対して
        直角へ回避操舵する。曲がる側は現在の進行方向に近い方。ブースター要求も出す（設定が off でなければ）。
        警報が無い（未搭載/飛来なし）ときは何もしない＝従来の挙動。"""
        w = me.get("missile_warning")
        if not w or not w["detected"]:
            return False
        b = w["nearest_bearing"]
        cands = (b + 90.0, b - 90.0)
        side = min(cands, key=lambda a: abs(norm180(a - me["direction"])))
        self._steer(it, me, side, self.vmax)
        if od["aux"]["booster"] != "off" and w["nearest_distance"] <= self.pc["evade_boost_distance"]:
            it.booster = True
        self.rows["w:evade"] += 1
        return True

    # --------------------------------------------------------------- 本体
    def decide(self, obs):
        me, k = obs.me, obs.tps / 30.0
        pc, od = self.pc, self.orders
        self.W, self.H = obs.arena
        tick = obs.tick
        obst = obs.obstacles
        it = Intent()
        self._note_events(obs)
        nav_on = bool(obst) and od["cover"]["avoid_obstacles"]       # 遮蔽物なしマップでは経路探索コードを一切通らない
        if nav_on:
            if self.graph is None:
                self.graph = NavGraph(obst, obs.arena, self.R, self.pc["nav_margin"])
                self.start_pos = (me["x"], me["y"])
            if any(ev["type"] == "hit_obstacle" for ev in obs.events):
                self.nav_need = True          # 遮蔽物に接触
        for ev in obs.events:
            if ev["type"] == "hit_by_bullet":
                self.damage_events.append((tick, ev["damage"]))
                if od["movement"]["orbit_flip_on_hit"]:
                    self.orbit_dir *= -1
            elif ev["type"] in ("hit_wall", "hit_bot", "hit_obstacle") and od["movement"]["orbit_flip_on_hit"]:
                self.orbit_dir *= -1
        if obs.scan:
            s = obs.scan
            self.enemy = {"radius": s.get("radius", self.R), "x": s["x"], "y": s["y"],
                          "direction": s["direction"], "speed": s["speed"],
                          "hp": s["hp"], "hp_max": s["hp_max"], "turn": tick}
        e = self.enemy
        age = None if e is None else tick - e["turn"]
        fresh = e is not None and age <= pc["fresh_ticks"] * k

        # ---- 行2: 敵が見えていない
        if not fresh:
            self.rows["2:search"] += 1
            it.radar_turn_rate = 1e9
            it.emp = od["aux"]["emp"] == "on"
            it.turn_rate = pc["search_turn_rate"]
            it.target_speed = pc["search_speed"]
            if nav_on:
                done = False
                if e is not None and od["cover"]["use_cover"] != "off":
                    self._tdist_cache = self._target_distance(me, 0.0)
                    pct0 = 100.0 / me["hp_max"]
                    cut0 = tick - pc["damage_window_ticks"] * k
                    self.damage_events = [d for d in self.damage_events if d[0] > cut0]
                    done = self._cover_step(it, me, tick, k, e, age, math.hypot(e["x"] - me["x"], e["y"] - me["y"]),
                                            sum(d for _, d in self.damage_events) * pct0, False)
                if not done:
                    self.rows["2:hunt"] += 1
                    self._hunt(it, me, tick, k)
            self._evade_missile(it, me, od)
            self._avoid_walls(it, me)
            if obst and od["cover"]["avoid_obstacles"]:
                self._avoid_obstacles(it, me, obst)
            return it

        ex, ey = e["x"], e["y"]
        dist = math.hypot(ex - me["x"], ey - me["y"])
        cutoff = tick - pc["damage_window_ticks"] * k
        self.damage_events = [d for d in self.damage_events if d[0] > cutoff]
        # 判断はHP基準（orders のキー名 energy_* は互換のため据え置き、意味はHP）
        pct = 100.0 / me["hp_max"]
        own_pct, enemy_pct = me["hp"] * pct, e["hp"] * 100.0 / e["hp_max"]
        en_pct = me["energy"] * 100.0 / me["energy_max"]      # 射撃停止だけはEN基準
        dmg_pct = sum(d for _, d in self.damage_events) * pct
        adv = own_pct - enemy_pct
        wall_dist = min(me["x"], self.W - me["x"], me["y"], self.H - me["y"])
        if od["fire"]["predictive"]:
            px, py = self._predict(me, me["shot_speed"])
        else:
            px, py = ex, ey

        # ---- 行1: 後退
        retreating = self._retreat_check(adv, own_pct, enemy_pct, dmg_pct)

        # ---- 行3: 移動
        style = self._style(adv, dmg_pct, wall_dist)
        tdist = self._target_distance(me, adv)
        aggr = self._aggression(adv, dist, tdist, enemy_pct, dmg_pct)
        self._tdist_cache = tdist
        covered = False
        if nav_on and od["cover"]["use_cover"] != "off":
            covered = self._cover_step(it, me, tick, k, e, age, dist, dmg_pct, retreating)
        if covered:
            self._avoid_walls(it, me)
        elif retreating:
            self.rows["1:retreat"] += 1
            aggr = min(aggr, pc["retreat_aggression_cap"])
            self._steer(it, me, dir_to(me["x"], me["y"], ex, ey) + 180.0)
        else:
            self.rows["3:" + style] += 1
            direct = not nav_on or self.graph.visible(me["x"], me["y"], px, py)
            if style == "chase":
                if dist < tdist * 0.6:
                    if direct:
                        self._orbit_safe(it, me, dist, tdist) if nav_on else self._orbit(it, me, dist, tdist)
                    else:
                        self._goto(it, me, tick, k, (ex, ey))
                elif direct:
                    self._steer(it, me, dir_to(me["x"], me["y"], px, py),
                                self.vmax * (0.375 + 0.625 * aggr))
                else:
                    self._goto(it, me, tick, k, (ex, ey), (0.375 + 0.625 * aggr))   # 遮蔽物越し: 経由点経由で接近
            elif style == "seesaw":
                if tick >= self.seesaw_until:
                    self.orbit_dir *= -1
                    self.seesaw_until = tick + pc["seesaw_period_ticks"] * k
                if nav_on:
                    if not self._orbit_safe(it, me, dist, tdist):
                        self._goto(it, me, tick, k, (ex, ey))
                else:
                    self._orbit(it, me, dist, tdist)
            elif style == "wall":
                self._wall(it, me)
            else:
                if nav_on:
                    if not self._orbit_safe(it, me, dist, tdist):
                        self._goto(it, me, tick, k, (ex, ey))
                else:
                    self._orbit(it, me, dist, tdist)
            if style != "wall" or self._wall_stuck():
                self._avoid_walls(it, me)
        evading = self._evade_missile(it, me, od)      # 警報装置があり誘導弾が飛来中: 移動を回避操舵で上書き
        if evading:
            self._avoid_walls(it, me)
        if retreating and not covered and not evading:
            self._avoid_walls(it, me)
        if obst and od["cover"]["avoid_obstacles"]:
            self._avoid_obstacles(it, me, obst)

        # ---- 補助: EMP（装備・間隔・射程の判定はエンジン側。ここは on/off だけ伝える）
        it.emp = od["aux"]["emp"] == "on"

        # ---- 補助: ブースター発動要求（装備・エネルギー・クールダウンの判定はエンジン側）
        bm = od["aux"]["booster"]
        chase_ok = dist > od["target_distance"]["max"] * 1.3 and not retreating
        if (bm in ("chase", "both") and chase_ok) or (bm in ("retreat", "both") and retreating):
            it.booster = True

        # ---- 行4: レーダー
        rd = od["radar"]
        if rd["mode"] == "lock" and age <= rd["spin_when_lost_turns"] * k:
            it.radar_turn_rate = norm180(dir_to(me["x"], me["y"], ex, ey) - me["radar_direction"]) * 1.0
        else:
            it.radar_turn_rate = 1e9

        # ---- 行5: 射撃
        f = od["fire"]
        gb = norm180(dir_to(me["x"], me["y"], px, py) - me["gun_direction"])
        it.gun_turn_rate = gb
        tol = math.degrees(math.atan2(max(e.get("radius", self.R), 1.0), max(dist, 1.0))) + 1.0
        if (en_pct >= f["hold_when_energy_below_pct"] and abs(gb) <= tol and me["gun_heat"] <= 0
                and me["fire_cooldown"] <= 0 and dist <= me["range"] and me["energy"] > 1.0
                and (not obst or mp.has_line_of_sight(obst, me["x"], me["y"], px, py, "projectile"))):
            want = (f["power_close"] if dist < pc["close_max_distance"]
                    else f["power_mid"] if dist < pc["mid_max_distance"] else f["power_far"])
            power = min(want, me["firepower_max"], me["energy"] / me["fire_cost_mult"] - 0.1)   # コスト=威力×倍率
            if power >= 0.1:
                it.fire = power
                self.last_fire_tick = tick
                self.rows["5:fire"] += 1
        return it
