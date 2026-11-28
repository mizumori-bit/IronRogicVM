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

    # --------------------------------------------------------------- 本体
    def decide(self, obs):
        me, k = obs.me, obs.tps / 30.0
        pc, od = self.pc, self.orders
        self.W, self.H = obs.arena
        tick = obs.tick
        obst = obs.obstacles
        it = Intent()
        self._note_events(obs)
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
            self._avoid_walls(it, me)
            if obst:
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
        if retreating:
            self.rows["1:retreat"] += 1
            aggr = min(aggr, pc["retreat_aggression_cap"])
            self._steer(it, me, dir_to(me["x"], me["y"], ex, ey) + 180.0)
        else:
            self.rows["3:" + style] += 1
            if style == "chase":
                if dist < tdist * 0.6:
                    self._orbit(it, me, dist, tdist)
                else:
                    self._steer(it, me, dir_to(me["x"], me["y"], px, py),
                                self.vmax * (0.375 + 0.625 * aggr))
            elif style == "seesaw":
                if tick >= self.seesaw_until:
                    self.orbit_dir *= -1
                    self.seesaw_until = tick + pc["seesaw_period_ticks"] * k
                self._orbit(it, me, dist, tdist)
            elif style == "wall":
                self._wall(it, me)
            else:
                self._orbit(it, me, dist, tdist)
            if style != "wall" or self._wall_stuck():
                self._avoid_walls(it, me)
        if retreating:
            self._avoid_walls(it, me)
        if obst:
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
                self.rows["5:fire"] += 1
        return it
