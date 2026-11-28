"""Bot interface + reference bot (port of ref/RefBot.py + battle_ai.py).

A bot is any object with on_round_start(round, idx, machine) and
decide(Observation) -> Intent. The engine enforces machine stats, so the
reference bot has no self-limits; it only reads them (e.g. firepower_max).
AI config (spec["ai"]):
  {"type": "ref", "mode": "battle_ai"}                     # judgment by battle_ai.py
  {"type": "ref", "mode": "fixed", "preferred_distance": 220, "movement_style": "orbit",
   "radar_mode": "lock", "retreat_energy": 20, "aggression": 0.6}   # legacy fixed params
"""
import json
import math
import os

try:  # VM1: battle_ai.py は ref/ に無い。ref型AI(mode=battle_ai)専用なので遅延・任意扱いにする
    from battle_ai import BattleAI, Situation
except ImportError:
    BattleAI = Situation = None
from engine import Intent, dir_to, norm180, norm360

HERE = os.path.dirname(os.path.abspath(__file__))
WALL_KEYS = ("wall_margin_base", "wall_margin_radius_factor", "wall_slow_min", "wall_hug_distance",
             "wall_escape_ticks", "wall_stuck_hits", "wall_stuck_window_ticks",
             "wall_hug_max_ticks", "wall_hug_clearance", "wall_hug_exit_lead_ticks")


def load_wall_config(path=None):
    """壁回避の定数（pilot_config.json）。コードに数値を持たない。"""
    with open(path or os.path.join(HERE, "pilot_config.json"), encoding="utf-8") as f:
        pc = json.load(f)
    return {k: pc[k] for k in WALL_KEYS}


WALL_MARGIN = load_wall_config()["wall_hug_distance"]   # 後方互換（pilot が import）
DAMAGE_WINDOW = 30   # ticks at 30 TPS
FIXED_DEFAULTS = {"preferred_distance": 220, "movement_style": "orbit", "radar_mode": "lock",
                  "retreat_energy": 20, "aggression": 0.6}


def clamp(v, lo, hi):
    return max(lo, min(hi, v))


class RefAIBot:
    def __init__(self, ai_cfg=None):
        self.cfg = dict(ai_cfg or {})
        self.mode = self.cfg.get("mode", "battle_ai")
        self.fixed = {**FIXED_DEFAULTS, **{k: v for k, v in self.cfg.items() if k in FIXED_DEFAULTS}}
        self.ai = BattleAI() if self.mode == "battle_ai" else None
        self.rng = None
        self.wc = load_wall_config()   # 検証で差し替え可（旧設定との比較）

    def on_round_start(self, rnd, idx, machine):
        self.m = machine
        self.enemy = None
        self.orbit_dir = 1
        self.seesaw_until = 0
        self.damage_events = []
        self.wall_hits = []          # hit_wall を受けたtick
        self.wall_escape_until = -1
        self.hug_escape_until = -1   # 壁際滞在が長すぎたための離脱期間
        self.hug_ticks = 0           # 壁から半径+clearance未満に連続滞在したtick数
        self._tick = 0
        if self.ai:
            self.ai.reset()

    # ----------------------------------------------------------- helpers
    @property
    def R(self):
        return self.m["radius"]

    def _predict(self, me, bullet_speed):
        e = self.enemy
        vx = e["speed"] * math.sin(math.radians(e["direction"]))
        vy = e["speed"] * math.cos(math.radians(e["direction"]))
        px, py = e["x"], e["y"]
        for _ in range(3):
            t = math.hypot(px - me["x"], py - me["y"]) / bullet_speed if bullet_speed > 0 else 0.0
            px, py = e["x"] + vx * t, e["y"] + vy * t
        return clamp(px, self.R, self.W - self.R), clamp(py, self.R, self.H - self.R)

    def _steer(self, it, me, direction, speed=None):
        vmax = getattr(self, "vmax", self.m["max_speed"])   # ブースター作動中は増速後の最高速度
        speed = vmax if speed is None else min(speed, vmax)
        rel = norm180(direction - me["direction"])
        it.turn_rate = rel  # engine clamps to body_turn_rate
        it.target_speed = speed if abs(rel) < 60 else speed * 0.4

    def _note_events(self, obs):
        """hit_wall を記録し、直後は壁から離れる方向へ強く舵を切る期間を設定する。"""
        k = obs.tps / 30.0
        self.vmax = obs.me["max_speed"]   # 実効最高速度（ブースター込み）
        self._k = k
        self._tick = obs.tick
        wc = self.wc
        if any(ev["type"] == "hit_wall" for ev in obs.events):
            self.wall_hits.append(obs.tick)
            self.wall_escape_until = obs.tick + wc["wall_escape_ticks"] * k
        win = wc["wall_stuck_window_ticks"] * k
        self.wall_hits = [t for t in self.wall_hits if t > obs.tick - win]
        # 壁際滞在時間（接触しなくても数える）
        me, (W, H) = obs.me, obs.arena
        d = min(me["x"], W - me["x"], me["y"], H - me["y"])
        self.hug_ticks = self.hug_ticks + 1 if d < self.R + wc["wall_hug_clearance"] else 0
        if self.hug_ticks >= (wc["wall_hug_max_ticks"] - wc["wall_hug_exit_lead_ticks"]) * k:   # 離脱に要する分だけ前倒し
            self.hug_escape_until = obs.tick + wc["wall_escape_ticks"] * k

    def _wall_stuck(self):
        """壁接触が連続している、または壁際に長く滞在している状態。"""
        return (len(self.wall_hits) >= self.wc["wall_stuck_hits"]
                or self._tick <= self.hug_escape_until)

    def _wall_normal(self, x, y, m):
        """壁から内側へ向かう法線方向（度）。マージン内の壁の法線を近さで重み付けして合成。
        マージン内に壁がなければ最も近い壁の法線。"""
        walls = ((x, 90.0, 1.0, 0.0), (self.W - x, 270.0, -1.0, 0.0),
                 (y, 0.0, 0.0, 1.0), (self.H - y, 180.0, 0.0, -1.0))
        vx = vy = 0.0
        for d, _, nx, ny in walls:
            if d < m:
                w = m - d
                vx += nx * w; vy += ny * w
        if vx == 0.0 and vy == 0.0:
            _, _, vx, vy = min(walls, key=lambda t: t[0])
        return math.degrees(math.atan2(vx, vy)) % 360.0

    def _avoid_walls(self, it, me):
        wc = self.wc
        m, x, y = max(wc["wall_margin_base"], wc["wall_margin_radius_factor"] * self.R), me["x"], me["y"]
        s, c = math.sin(math.radians(me["direction"])), math.cos(math.radians(me["direction"]))
        out = ((x < m and s < -0.3) or (x > self.W - m and s > 0.3)
               or (y < m and c < -0.3) or (y > self.H - m and c > 0.3))
        if out:
            # 壁向き判定のしきい値（±0.3）をまたぐたびに操舵目標が反転して
            # 車体が毎tickがたつくのを防ぐため、一度壁向きになったら
            # wall_escape_ticks の間は離脱操舵を継続する（ラッチ）。
            self.wall_escape_until = max(
                self.wall_escape_until,
                self._tick + wc["wall_escape_ticks"] * getattr(self, "_k", 1.0))
        escaping = self._tick <= max(self.wall_escape_until, self.hug_escape_until)
        if out or escaping:   # 中心ではなく壁の法線方向（内側）へ
            self._steer(it, me, self._wall_normal(x, y, m))
        # 減速は「その壁に向かって進んでいる」ときだけ（平行・内向きは減速しない）
        f = 1.0
        for d, toward in ((x, -s), (self.W - x, s), (y, -c), (self.H - y, c)):
            if d < m and toward > 0.0:
                f = min(f, clamp(d / m, wc["wall_slow_min"], 1.0))
        it.target_speed *= f

    def _orbit(self, it, me, dist, pref):
        to_enemy = dir_to(me["x"], me["y"], self.enemy["x"], self.enemy["y"])
        corr = clamp((dist - pref) * 0.15, -35.0, 35.0) * self.orbit_dir
        self._steer(it, me, to_enemy + 90.0 * self.orbit_dir - corr)

    def _wall(self, it, me):
        w, h, x, y = self.W, self.H, me["x"], me["y"]
        d = {"left": x, "right": w - x, "bottom": y, "top": h - y}
        n = min(d, key=d.get)
        if d[n] > self.wc["wall_hug_distance"]:
            tx, ty = {"left": (self.R + 5, y), "right": (w - self.R - 5, y),
                      "bottom": (x, self.R + 5), "top": (x, h - self.R - 5)}[n]
            self._steer(it, me, dir_to(x, y, tx, ty))
        else:
            par = {"left": 0.0, "right": 180.0, "bottom": 90.0, "top": 270.0}[n]
            self._steer(it, me, par + (0.0 if self.orbit_dir > 0 else 180.0))

    # ------------------------------------------------------------ decide
    def decide(self, obs):
        me, k = obs.me, obs.tps / 30.0           # k: ticks per 30-TPS tick
        self.W, self.H = obs.arena
        tick = obs.tick
        it = Intent()
        self._note_events(obs)
        for ev in obs.events:
            if ev["type"] == "hit_by_bullet":
                self.damage_events.append((tick, ev["damage"]))
                self.orbit_dir *= -1
            elif ev["type"] in ("hit_wall", "hit_bot"):
                self.orbit_dir *= -1
        if obs.scan:
            s = obs.scan
            self.enemy = {"radius": s.get("radius", self.R), "x": s["x"], "y": s["y"], "direction": s["direction"], "speed": s["speed"],
                          "energy": s["energy"], "energy_max": s["energy_max"], "turn": tick}
        fresh = self.enemy is not None and tick - self.enemy["turn"] <= 12 * k
        P = self.cfg
        if not fresh:
            it.radar_turn_rate = 1e9
            it.turn_rate = 3.0
            it.target_speed = 5.0
            self._avoid_walls(it, me)
            return it

        ex, ey = self.enemy["x"], self.enemy["y"]
        dist = math.hypot(ex - me["x"], ey - me["y"])
        fp = me["firepower_max"]
        bspeed = me["shot_speed"]
        px, py = self._predict(me, bspeed)

        if self.ai:
            cutoff = tick - DAMAGE_WINDOW * k
            self.damage_events = [d for d in self.damage_events if d[0] > cutoff]
            pct = 100.0 / me["energy_max"]       # AI thresholds are on a 0..100 scale
            dec = self.ai.decide(Situation(
                own_energy=me["energy"] * pct,
                enemy_energy=self.enemy["energy"] * 100.0 / self.enemy["energy_max"],
                distance=dist,
                recent_damage=sum(d for _, d in self.damage_events) * pct,
                firepower=fp,
                wall_distance=min(me["x"], self.W - me["x"], me["y"], self.H - me["y"])))
            retreating, aggression, target_distance = dec.retreat, dec.aggression, dec.target_distance
            # stay inside what the built machine can do: weapon range and sensor range
            target_distance = min(target_distance, 0.8 * me["range"], 0.85 * me["scan_range"])
            style, radar_mode = dec.movement_style, dec.radar_mode
        else:
            f = self.fixed
            retreating = me["energy"] * 100.0 / me["energy_max"] <= f["retreat_energy"]
            aggression, target_distance = f["aggression"], f["preferred_distance"]
            style, radar_mode = f["movement_style"], f["radar_mode"]

        # gun
        gb = norm180(dir_to(me["x"], me["y"], px, py) - me["gun_direction"])
        it.gun_turn_rate = gb
        tol = math.degrees(math.atan2(max(self.enemy.get("radius", self.R), 1.0), max(dist, 1.0))) + 1.0
        if (abs(gb) <= tol and me["gun_heat"] <= 0 and me["fire_cooldown"] <= 0
                and dist <= me["range"] and me["energy"] > 1.0):
            power = min(fp, me["energy"] - 0.1)
            if power >= 0.1:
                it.fire = power
        # radar
        if radar_mode == "lock":
            it.radar_turn_rate = norm180(dir_to(me["x"], me["y"], ex, ey) - me["radar_direction"]) * 1.0
        else:
            it.radar_turn_rate = 1e9
        # movement
        if style == "stand" and not retreating:   # fixed-parameter mode only: face the enemy, hold position
            it.turn_rate = norm180(dir_to(me["x"], me["y"], ex, ey) - me["direction"])
            return it
        if retreating:
            self._steer(it, me, dir_to(me["x"], me["y"], ex, ey) + 180.0)
        elif style == "chase":
            if dist < target_distance * 0.6:
                self._orbit(it, me, dist, target_distance)
            else:
                self._steer(it, me, dir_to(me["x"], me["y"], px, py),
                        self.vmax * (0.375 + 0.625 * aggression))
        elif style == "seesaw":
            if tick >= self.seesaw_until:
                self.orbit_dir *= -1
                self.seesaw_until = tick + 45 * k
            self._orbit(it, me, dist, target_distance)
        elif style == "wall":
            self._wall(it, me)
        else:
            self._orbit(it, me, dist, target_distance)
        if style != "wall" or self._wall_stuck():
            self._avoid_walls(it, me)
        return it


def make_bot(spec, ai_override=None):
    ai = ai_override if ai_override is not None else spec.get("ai")
    t = (ai or {}).get("type") or ("pilot" if "orders" in spec else "ref")
    if t == "pilot":
        from pilot import PilotBot   # 遅延import（pilot が bots を import するため）
        return PilotBot(spec.get("orders"))
    if t != "ref":
        raise ValueError(f"unknown ai type {t!r}")
    return RefAIBot(ai)
