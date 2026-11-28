"""Deterministic 1v1 tank battle engine (server side owns machine stats).

All physical constants live in config.json; machine stats come from the
spec (see load_machine). Coordinates: y up, direction 0 = +y (north),
angles clockwise in degrees (same convention as Tank Royale).
Gun/radar rotate independently of the body (absolute angles).
Rates in config/specs are "per tick at base_tps"; at another TPS the
engine integrates with dt = base_tps / tps so physics is TPS-independent.
"""
import json
import math
import os
import random
from dataclasses import dataclass, field

from build import resolve_spec
import maps as mp
from effects import (aux_fx, boosted, booster_advance, booster_try_activate,
                     effective_scan_range, repair_amount)

HERE = os.path.dirname(os.path.abspath(__file__))


def load_config(path=None):
    with open(path or os.path.join(HERE, "config.json"), encoding="utf-8") as f:
        return json.load(f)


def load_machine(cfg, raw):
    """Merge defaults, validate against machine_limits."""
    m = dict(cfg["machine_defaults"])
    m.update(raw or {})
    for k, (lo, hi) in cfg["machine_limits"].items():
        if not lo <= float(m[k]) <= hi:
            raise ValueError(f"machine.{k}={m[k]} outside [{lo}, {hi}]")
        m[k] = float(m[k])
    m["armor_dist"] = {**{"front": 1.0, "side": 1.0, "rear": 1.0}, **m.get("armor_dist", {})}
    return m


def norm180(a):
    a = (a + 180.0) % 360.0 - 180.0
    return a


def norm360(a):
    return a % 360.0


def dir_to(x0, y0, x1, y1):
    return norm360(math.degrees(math.atan2(x1 - x0, y1 - y0)))


# ----------------------------------------------------------------- interface
@dataclass
class Intent:
    """Bot -> engine. Rates are desired deg/tick, clamped by machine stats."""
    target_speed: float = 0.0
    turn_rate: float = 0.0        # body, +clockwise
    gun_turn_rate: float = 0.0
    radar_turn_rate: float = 0.0
    fire: float = 0.0             # >0: fire with this power (clamped to firepower_max)
    emp: bool = True              # False: EMPパルスを止める（装備していなければ無関係。orders aux.emp=off）
    booster: bool = False         # True: ブースター発動を要求（装備・エネルギー・クールダウンはエンジンが判定）


@dataclass
class Observation:
    """Engine -> bot, once per tick."""
    round: int
    tick: int
    tps: int
    arena: tuple
    me: dict            # x,y,direction,gun_direction,radar_direction,speed,hp,hp_max,energy(EN),energy_max(EN最大),gun_heat + machine stats
    scan: dict | None   # enemy seen this tick: x,y,direction,speed,hp,hp_max,energy(EN),energy_max,distance
    events: list        # dicts: {"type": hit_by_bullet|bullet_hit|hit_wall|hit_bot|hit_obstacle|..., ...}
    obstacles: tuple = ()   # マップの遮蔽物（dictのタプル）。遮蔽物なしマップでは空


@dataclass
class _Bot:
    idx: int
    name: str
    m: dict
    x: float = 0.0
    y: float = 0.0
    body: float = 0.0
    gun: float = 0.0
    radar: float = 0.0
    speed: float = 0.0
    hp: float = 0.0            # 体力。被弾でだけ減る。0以下でKO
    energy: float = 0.0        # EN。発射・ブースターのコストを払う資源（毎tick回復）
    heat: float = 0.0
    cd: float = 0.0            # fire_interval cooldown (base ticks)
    alive: bool = True
    events: list = field(default_factory=list)
    scan: dict | None = None
    # per-round scoring accumulators
    sc: dict = field(default_factory=dict)
    dmg_to: dict = field(default_factory=dict)   # (kind) -> damage dealt to enemy this round
    boost: dict = field(default_factory=lambda: {"left": 0.0, "cd": 0.0})   # ブースター残り/クールダウン（base tick）
    repaired: float = 0.0      # このラウンドの自己修復合計
    emp_cd: float = 0.0        # 次のEMPパルスまで（base tick）
    stun: float = 0.0          # EMP無力化の残り（base tick）。>0 の間はスキャン・発射不可
    decoy_left: int = 0        # デコイの残り回数（ラウンドごと）
    decoy_cd: float = 0.0      # 次にデコイを射出できるまで（base tick）
    suppressed: bool = False   # 制圧領域内か（イベント出力用）


class Engine:
    def __init__(self, cfg, specs, bots, seed=1, tps=30, rounds=3, label="battle", map_def=None):
        self.cfg, self.P, self.S = cfg, cfg["physics"], cfg["scoring"]
        self.map = map_def
        self.obstacles = tuple(map_def.get("obstacles", [])) if map_def else ()
        if map_def and [map_def["arena"]["width"], map_def["arena"]["height"]] != list(self.P["arena"]):
            self.P = {**self.P, "arena": [map_def["arena"]["width"], map_def["arena"]["height"]]}
        self.specs, self.bot_impl = specs, bots
        self.seed, self.tps, self.rounds, self.label = seed, int(tps), rounds, label
        self.dt = self.P["base_tps"] / self.tps
        self._ev = []
        self.machines, self.builds = [], []
        for s in specs:
            raw, info = resolve_spec(s, cfg)      # build -> stats (or direct stats)
            self.machines.append(load_machine(cfg, raw))
            self.builds.append(info)

    # ------------------------------------------------------------- helpers
    def armor_mult(self, bot, kind, arc=None, pierce=0.0):
        """Damage multiplier. Legacy `armor` (1/(1+a/scale)) times equipment armor:
        effective = strength * zone multiplier * (1 - pierce); damage *= 1 - effective.
        arc: front/side/rear for bullets; ram/wall use the zone-neutral 1.0."""
        if kind not in self.P["armor_applies_to"]:
            return 1.0
        mult = 1.0 / (1.0 + bot.m["armor"] / self.P["armor_scale"])
        zone = bot.m["armor_dist"][arc] if arc else 1.0
        eff = min(bot.m["armor_strength"] * zone * (1.0 - pierce), 0.95)
        return mult * (1.0 - eff)

    def hit_arc(self, bot, bullet_dir):
        """Zone hit by a bullet flying along bullet_dir, relative to the target's heading."""
        rel = abs(norm180((bullet_dir + 180.0) - bot.body))   # direction from target back to shooter
        if rel <= self.P["front_arc"]:
            return "front"
        return "rear" if rel >= self.P["rear_arc"] else "side"

    def bullet_speed(self, m, p):
        return m["bullet_speed"] if m["bullet_speed"] is not None else \
            self.P["bullet_speed_base"] - self.P["bullet_speed_per_power"] * p

    def bullet_damage(self, p):
        P = self.P
        d = P["damage_per_power"] * p
        if p > P["damage_bonus_threshold"]:
            d += P["damage_bonus_per_power"] * (p - P["damage_bonus_threshold"])
        return d

    def _hurt(self, victim, attacker, raw, kind, arc=None, pierce=0.0):
        """Apply armor, clamp to remaining HP, credit score. Returns effective damage."""
        dmg = raw * self.armor_mult(victim, kind, arc, pierce)
        dmg = min(dmg, victim.hp)
        victim.hp -= dmg
        if attacker is not None:
            attacker.dmg_to[kind] = attacker.dmg_to.get(kind, 0.0) + dmg
            self._last_hitter[victim.idx] = (attacker.idx, kind)
        return dmg

    # --------------------------------------------------------------- round
    def _setup_round(self, rnd, rng):
        P = self.P
        W, H = P["arena"]
        bots = []
        for i, (spec, m) in enumerate(zip(self.specs, self.machines)):
            b = _Bot(i, spec.get("name", f"bot{i+1}"), m)
            b.hp = m["energy_max"]        # 機体キー energy_max = HP最大（旧名）
            b.energy = m["en_max"]
            b.emp_cd = aux_fx(m)["emp"]["interval"] if aux_fx(m).get("emp") else 0.0
            b.decoy_left = aux_fx(m)["decoy"]["count"] if aux_fx(m).get("decoy") else 0
            b.heat = P["initial_gun_heat"] if m["gun_heat_model"] == "legacy" else 0.0
            b.sc = {"bullet_damage": 0.0, "ram_damage": 0.0, "survival": 0.0,
                    "last_survivor": 0.0, "bullet_kill_bonus": 0.0, "ram_kill_bonus": 0.0}
            bots.append(b)
        mg = P["start_margin"]
        # fixed start positions (spec "initial_position") override random ones
        for _ in range(1000):
            for b, spec in zip(bots, self.specs):
                ip = spec.get("initial_position")
                b.x = ip["x"] if ip else rng.uniform(mg, W - mg)
                b.y = ip["y"] if ip else rng.uniform(mg, H - mg)
            if math.hypot(bots[0].x - bots[1].x, bots[0].y - bots[1].y) >= P["start_min_separation"] \
                    and not (self.obstacles and any(mp.circle_overlaps(self.obstacles, b.x, b.y, b.m["radius"] + 2.0)
                                                    for b in bots)):
                break
        for b, spec in zip(bots, self.specs):
            ip = spec.get("initial_position")
            b.body = ip["direction"] if ip and "direction" in ip else rng.uniform(0, 360)
            b.gun = b.radar = b.body
        return bots

    def _observation(self, rnd, tick, b, other):
        me = {"x": b.x, "y": b.y, "direction": b.body, "gun_direction": b.gun,
              "radar_direction": b.radar, "speed": b.speed,
              "gun_heat": b.heat, "fire_cooldown": b.cd,
              "shot_speed": self.bullet_speed(b.m, b.m["firepower_max"]),
              **boosted(b.m, b.boost["left"] > 0),
              "booster_active": b.boost["left"] > 0, "booster_cooldown": b.boost["cd"],
              "emp_stunned": b.stun > 0, "emp_stun_left": b.stun,
              # 機体キー energy_max(=HP最大) を上書きするため、必ず展開の後ろに置く
              "hp": b.hp, "hp_max": b.m["energy_max"],
              "energy": b.energy, "energy_max": b.m["en_max"]}     # energy 系は EN
        sm = self._zone_mult(b) if self.zones else None
        if sm is not None:       # 制圧領域内: 実効最高速度を観測にも反映（pilot の目標速度が自然に落ちる）
            me["max_speed"] = me["max_speed"] * sm
            me["suppressed"] = True
        wfx = aux_fx(b.m).get("warning")
        if wfx:       # ミサイル警報装置: 距離（10刻み）と大まかな方位（45度刻み・絶対方位）だけ。座標は渡さない
            me["missile_warning"] = self._missile_warning(b, wfx["range"])
        return Observation(rnd, tick, self.tps, tuple(self.P["arena"]), me, b.scan, list(b.events), self.obstacles)

    def _zone_mult(self, b):
        """b がいる制圧領域（敵の領域）の速度倍率。重複適用なし（最も強い1つ）。領域外は None。"""
        return min((z["mult"] for z in self.zones if z["o"] != b.idx and z["left"] > 1e-9
                    and math.hypot(b.x - z["x"], b.y - z["y"]) <= z["r"]), default=None)

    def _missile_warning(self, b, rng_):
        n, nd, nb = 0, None, None
        for bl in self._cur_bullets:
            if bl["o"] == b.idx or bl["hm"] <= 0:
                continue
            d = math.hypot(bl["x"] - b.x, bl["y"] - b.y)
            if d <= rng_:
                n += 1
                if nd is None or d < nd:
                    nd, nb = d, dir_to(b.x, b.y, bl["x"], bl["y"])
        if n == 0:
            return {"detected": False, "count": 0, "nearest_distance": None, "nearest_bearing": None}
        return {"detected": True, "count": n, "nearest_distance": float(round(nd / 10.0) * 10),
                "nearest_bearing": float(round(nb / 45.0) % 8 * 45)}

    def _land(self, bl, x, y):
        """制圧砲の弾の着弾: 制圧領域を生成（近くの自領域があれば持続を更新）。ダメージは着弾時のみ。"""
        sp = bl.get("sup")
        if not sp:
            return
        for z in self.zones:
            if z["o"] == bl["o"] and math.hypot(z["x"] - x, z["y"] - y) < z["r"] * 0.5:
                z["left"] = sp["duration"]
                self._ev.append({"type": "suppress_zone", "bot": bl["o"] + 1, "x": round(z["x"], 1), "y": round(z["y"], 1),
                                 "radius": z["r"], "duration": sp["duration"], "refresh": True})
                return
        self.zones.append({"o": bl["o"], "x": x, "y": y, "r": sp["radius"], "left": sp["duration"], "mult": sp["speed_mult"]})
        self._ev.append({"type": "suppress_zone", "bot": bl["o"] + 1, "x": round(x, 1), "y": round(y, 1),
                         "radius": sp["radius"], "duration": sp["duration"], "refresh": False})

    def _play_round(self, rnd, rng, ticks_out):
        P, dt = self.P, self.dt
        spread_rng = random.Random(f"{self.seed}:{rnd}:spread")   # separate stream: legacy rng use unchanged
        W, H = P["arena"]
        bots = self._setup_round(rnd, rng)
        self._last_hitter = {}
        self.zones = []
        decoy_rng = random.Random(f"{self.seed}:{rnd}:decoy")    # 別ストリーム: 既存の乱数消費順を変えない
        self.decoys, self.zones = [], []
        self._stats = {"shots": [0, 0], "hits": [0, 0], "scan_ticks": [0, 0]}
        for impl, b in zip(self.bot_impl, bots):
            impl.on_round_start(rnd, b.idx, b.m)
        bullets = []  # dicts: owner,x,y,dir,power,speed
        self._cur_bullets = bullets
        max_ticks = int(P["round_max_seconds"] * self.tps)
        end_reason = "timeout"
        for tick in range(1, max_ticks + 1):
            # 1. intents (from state at start of tick)
            self._cur_bullets = bullets
            intents = []
            for b, impl in zip(bots, self.bot_impl):
                intents.append(impl.decide(self._observation(rnd, tick, b, bots[1 - b.idx])))
            for b in bots:
                b.events = []
                b.scan = None
            # 1b. EMP: 装備機は emp_interval ごとにパルス。範囲内の敵を emp_duration 無力化（スキャン・発射不可）
            for b, it in zip(bots, intents):
                emp = aux_fx(b.m).get("emp")
                if not emp or not b.alive:
                    continue
                b.emp_cd = max(0.0, b.emp_cd - dt)
                if b.emp_cd <= 1e-9 and it.emp:
                    b.emp_cd = emp["interval"]
                    o = bots[1 - b.idx]
                    hit = o.alive and math.hypot(o.x - b.x, o.y - b.y) <= emp["range"]
                    self._ev.append({"type": "emp_pulse", "bot": b.idx + 1, "hit": bool(hit)})
                    if hit:
                        if o.stun <= 0:
                            self._ev.append({"type": "emp_stun_on", "bot": o.idx + 1, "duration": emp["duration"]})
                        o.stun = max(o.stun, emp["duration"])    # 重ねがけは残り時間の長い方
                        o.events.append({"type": "emp_stunned", "duration": emp["duration"]})
            # 2. fire (uses start-of-tick gun angle/position)
            for b, it in zip(bots, intents):
                p = min(max(float(it.fire), 0.0), b.m["firepower_max"])
                if p >= P["min_power"] and b.alive and b.stun <= 0 and b.heat <= 0 and b.cd <= 0 \
                        and b.energy >= p * b.m["fire_cost_mult"]:
                    b.energy -= p * b.m["fire_cost_mult"]
                    if b.m["gun_heat_model"] == "legacy":
                        b.heat = (P["gun_heat_base"] + P["gun_heat_per_power"] * p) * b.m.get("heat_mult", 1.0)
                    b.cd = b.m["fire_interval"]      # slower of heat / interval governs
                    sp = b.m["spread"]
                    d = norm360(b.gun + spread_rng.uniform(-sp, sp)) if sp > 0 else b.gun
                    self._stats["shots"][b.idx] += 1
                    bullets.append({"o": b.idx, "x": b.x, "y": b.y, "dir": d, "p": p,
                                    "v": self.bullet_speed(b.m, p), "trav": 0.0, "rng": b.m["range"],
                                    "hm": b.m.get("homing_turn_rate", 0.0),
                                    **({"sup": b.m["suppress"]} if b.m.get("suppress") else {})})
            # 3. bullets fly + hit test (swept segment vs circle)
            alive_bullets = []
            pobs = [o for o in self.obstacles if o["blocks"].get("projectile")]
            for bl in bullets:
                tgt = bots[1 - bl["o"]]
                dfx = aux_fx(tgt.m).get("decoy") if bl["hm"] > 0 else None
                if dfx and tgt.alive and not bl.get("dc_tried") and tgt.decoy_left > 0 and tgt.decoy_cd <= 1e-9 \
                        and math.hypot(bl["x"] - tgt.x, bl["y"] - tgt.y) <= dfx["trigger_range"]:
                    # デコイ射出装置: 誘導弾が trigger_range 以内に来たら自動射出。確率で誘導対象をデコイへ切替
                    bl["dc_tried"] = True
                    ang = math.radians(dir_to(tgt.x, tgt.y, bl["x"], bl["y"]) + dfx["angle"])
                    Rt = tgt.m["radius"]
                    dec = {"o": tgt.idx, "x": _clamp(tgt.x + dfx["distance"] * math.sin(ang), Rt, W - Rt),
                           "y": _clamp(tgt.y + dfx["distance"] * math.cos(ang), Rt, H - Rt),
                           "left": dfx["duration"], "r": dfx["radius"]}
                    self.decoys.append(dec)
                    tgt.decoy_left -= 1
                    tgt.decoy_cd = dfx["cooldown"]
                    sw = decoy_rng.random() < dfx["retarget_prob"]
                    self._ev.append({"type": "decoy_launch", "bot": tgt.idx + 1, "x": round(dec["x"], 1), "y": round(dec["y"], 1),
                                     "left_uses": tgt.decoy_left, "retarget": bool(sw)})
                    if sw:
                        bl["dec"] = dec
                        self._ev.append({"type": "decoy_retarget", "bot": tgt.idx + 1, "missile_owner": bl["o"] + 1})
                dec = bl.get("dec")
                if dec is not None and dec["left"] <= 1e-9:      # デコイ消滅: 通常の誘導（元の機体）へ戻る
                    dec = bl["dec"] = None
                    self._ev.append({"type": "decoy_lost", "bot": tgt.idx + 1})
                if bl["hm"] > 0 and (dec is not None or tgt.alive):   # 誘導: 目標（デコイ優先）の現在位置へ最大 hm*dt だけ進路を曲げる（撃破済みなら直進）
                    ax, ay = (dec["x"], dec["y"]) if dec is not None else (tgt.x, tgt.y)
                    want = norm180(dir_to(bl["x"], bl["y"], ax, ay) - bl["dir"])
                    bl["dir"] = norm360(bl["dir"] + _clamp(want, -bl["hm"] * dt, bl["hm"] * dt))
                step = bl["v"] * dt
                nx = bl["x"] + step * math.sin(math.radians(bl["dir"]))
                ny = bl["y"] + step * math.cos(math.radians(bl["dir"]))
                hit = tgt.alive and _seg_hits_circle(bl["x"], bl["y"], nx, ny, tgt.x, tgt.y, tgt.m["radius"])
                if self.obstacles:      # 遮蔽物: 敵との衝突時刻と比較して早い方。遮蔽物に当たった弾は消滅
                    t_obs, _o = mp.first_obstacle_hit(pobs, bl["x"], bl["y"], nx, ny)
                    if t_obs is not None:
                        t_bot = mp.seg_circle_t(bl["x"], bl["y"], nx, ny, tgt.x, tgt.y, tgt.m["radius"]) if hit else None
                        if t_bot is None or t_obs < t_bot:
                            self._ev.append({"type": "bullet_blocked", "by": bl["o"] + 1, "obstacle": _o["id"]})
                            if bl.get("sup"):
                                self._land(bl, bl["x"] + t_obs * (nx - bl["x"]), bl["y"] + t_obs * (ny - bl["y"]))
                            continue
                if dec is not None and _seg_hits_circle(bl["x"], bl["y"], nx, ny, dec["x"], dec["y"], dec["r"]):
                    t_d = mp.seg_circle_t(bl["x"], bl["y"], nx, ny, dec["x"], dec["y"], dec["r"])
                    t_b = mp.seg_circle_t(bl["x"], bl["y"], nx, ny, tgt.x, tgt.y, tgt.m["radius"]) if hit else None
                    if t_b is None or t_d <= t_b:       # デコイに衝突: ミサイル消滅（デコイは存続時間まで残る）
                        self._ev.append({"type": "decoy_hit", "bot": tgt.idx + 1, "missile_owner": bl["o"] + 1})
                        continue
                if hit:
                    if bl.get("sup"):
                        t_h = mp.seg_circle_t(bl["x"], bl["y"], nx, ny, tgt.x, tgt.y, tgt.m["radius"])
                        t_h = 1.0 if t_h is None else t_h
                        self._land(bl, bl["x"] + t_h * (nx - bl["x"]), bl["y"] + t_h * (ny - bl["y"]))
                    sh = bots[bl["o"]]
                    raw = self.bullet_damage(bl["p"])
                    eff = self._hurt(tgt, sh, raw, "bullet", self.hit_arc(tgt, bl["dir"]), sh.m["pierce"])
                    self._stats["hits"][sh.idx] += 1
                    sh.energy = min(sh.m["en_max"], sh.energy + P["hit_energy_gain_per_power"] * bl["p"])
                    tgt.events.append({"type": "hit_by_bullet", "power": bl["p"], "damage": eff,
                                       "direction": bl["dir"], "owner": bl["o"]})
                    sh.events.append({"type": "bullet_hit", "power": bl["p"], "damage": eff})
                    self._ev.append({"type": "hit", "by": sh.idx + 1, "target": tgt.idx + 1,
                                             "p": bl["p"], "dmg": round(eff, 2)})
                elif 0 <= nx <= W and 0 <= ny <= H and bl["trav"] + step <= bl["rng"]:
                    bl["x"], bl["y"] = nx, ny
                    bl["trav"] += step
                    alive_bullets.append(bl)
                elif bl.get("sup"):     # 射程尽き・場外: そこへ着弾
                    self._land(bl, _clamp(nx, 0, W), _clamp(ny, 0, H))
            bullets = alive_bullets
            # 4. turn + move
            for b, it in zip(bots, intents):   # ブースター発動（要求 -> 装備・エネルギー・クールダウンを判定）
                if it.booster and b.alive:
                    cost = booster_try_activate(b.m, b.boost, b.energy)
                    if cost is not None:
                        b.energy -= cost
                        self._ev.append({"type": "booster_on", "bot": b.idx + 1, "cost": cost})
            mobs = [o for o in self.obstacles if o["blocks"].get("movement")]
            old_radar = []
            for b, it in zip(bots, intents):
                if not b.alive:
                    old_radar.append(b.radar)
                    continue
                m, R = boosted(b.m, b.boost["left"] > 0), b.m["radius"]
                if self.zones:      # 制圧領域内の敵は移動速度×mult。重複適用なし（最も強い1つだけ）
                    sm = self._zone_mult(b)
                    if (sm is not None) != b.suppressed:
                        b.suppressed = sm is not None
                        self._ev.append({"type": "suppress_slow_on" if sm is not None else "suppress_slow_off", "bot": b.idx + 1})
                    if sm is not None:
                        m = dict(m)
                        m["max_speed"] = m["max_speed"] * sm
                eff_turn = m["body_turn_rate"] * max(0.0, 1.0 - P["turn_speed_penalty"] * abs(b.speed))
                b.body = norm360(b.body + _clamp(it.turn_rate, -eff_turn, eff_turn) * dt)
                b.gun = norm360(b.gun + _clamp(it.gun_turn_rate, -m["gun_turn_rate"], m["gun_turn_rate"]) * dt)
                old_radar.append(b.radar)
                b.radar = norm360(b.radar + _clamp(it.radar_turn_rate, -m["radar_turn_rate"], m["radar_turn_rate"]) * dt)
                target = _clamp(it.target_speed, -m["max_speed"] * m["reverse_ratio"], m["max_speed"])
                b.speed = _clamp(b.speed, -m["max_speed"] * m["reverse_ratio"], m["max_speed"])
                lim = (m["decel"] if (b.speed * target < 0 or abs(target) < abs(b.speed))
                       else m["accel"]) * dt
                b.speed += _clamp(target - b.speed, -lim, lim)
                b.x += b.speed * dt * math.sin(math.radians(b.body))
                b.y += b.speed * dt * math.cos(math.radians(b.body))
                if mobs:
                    self._collide_obstacles(b, mobs)
                if b.x < R or b.x > W - R or b.y < R or b.y > H - R:
                    b.x, b.y = _clamp(b.x, R, W - R), _clamp(b.y, R, H - R)
                    raw = max(abs(b.speed) * P["wall_damage_speed_factor"] - P["wall_damage_offset"], 0.0)
                    eff = self._hurt(b, None, raw, "wall") if raw > 0 else 0.0
                    b.events.append({"type": "hit_wall", "damage": eff})
                    b.speed = 0.0
                if booster_advance(b.m, b.boost, dt):
                    self._ev.append({"type": "booster_off", "bot": b.idx + 1})
            a, c = bots
            if a.alive and c.alive:
                d = math.hypot(a.x - c.x, a.y - c.y)
                Ra, Rc = a.m["radius"], c.m["radius"]
                if d < Ra + Rc:
                    # separate along the centre line, both take ram damage
                    nx_, ny_ = ((a.x - c.x) / d, (a.y - c.y) / d) if d > 1e-9 else (1.0, 0.0)
                    push = (Ra + Rc - d) / 2
                    a.x, a.y = _clamp(a.x + nx_ * push, Ra, W - Ra), _clamp(a.y + ny_ * push, Ra, H - Ra)
                    c.x, c.y = _clamp(c.x - nx_ * push, Rc, W - Rc), _clamp(c.y - ny_ * push, Rc, H - Rc)
                    for x, y in ((a, c), (c, a)):
                        eff = self._hurt(x, y, P["ram_damage"], "ram")
                        x.events.append({"type": "hit_bot", "damage": eff})
                        x.speed = 0.0
                    if mobs:
                        for x in (a, c):
                            self._collide_obstacles(x, mobs, event=False)
            # 5. cooling + EN regen + radar scan
            for b, orad in zip(bots, old_radar):
                b.heat = max(0.0, b.heat - P["cooling_rate"] * b.m["cooling_mult"] * dt)
                if b.alive:
                    b.energy = min(b.m["en_max"], b.energy + b.m["en_regen"] * dt)
                b.cd = max(0.0, b.cd - dt)
            for b, orad in zip(bots, old_radar):
                o = bots[1 - b.idx]
                if not (b.alive and o.alive) or b.stun > 0:    # EMP無力化中はスキャン不可
                    continue
                dist = math.hypot(o.x - b.x, o.y - b.y)
                if dist > effective_scan_range(b.m, o.m):      # sensor range: only enemies inside are detected
                    continue
                if self.obstacles and not mp.has_line_of_sight(self.obstacles, b.x, b.y, o.x, o.y, "radar"):
                    continue                                    # 遮蔽物越しはスキャン不可（受動センサーも同じ）
                Ro = o.m["radius"]
                w = math.degrees(math.asin(min(1.0, Ro / max(dist, Ro))))
                sweep = norm180(b.radar - orad)
                rel = norm180(dir_to(b.x, b.y, o.x, o.y) - orad)
                inside = (-w <= rel <= sweep + w) if sweep >= 0 else (sweep - w <= rel <= w)
                if inside or b.m.get("scan_arc_free"):    # 受動センサー: 掃引範囲を問わず距離のみで検出
                    b.scan = {"x": o.x, "y": o.y, "direction": o.body, "speed": o.speed,
                              "hp": o.hp, "hp_max": o.m["energy_max"],
                              "energy": o.energy, "energy_max": o.m["en_max"], "distance": dist,
                              "radius": Ro}
                    self._stats["scan_ticks"][b.idx] += 1
                    b.events.append({"type": "scanned_bot", **b.scan})
            for b in bots:      # EMP無力化の残りを進める（スキャン判定の後。パルスtickから duration tick 分だけ無力）
                if b.stun > 0:
                    b.stun = max(0.0, b.stun - dt)
                    if b.stun <= 1e-9:
                        b.stun = 0.0
                        self._ev.append({"type": "emp_stun_off", "bot": b.idx + 1})
            # 5a. デコイ・制圧領域の時間経過
            for b in bots:
                b.decoy_cd = max(0.0, b.decoy_cd - dt)
            for lst, name in ((self.decoys, "decoy"), (self.zones, "suppress")):
                for e in lst:
                    e["left"] -= dt
                    if e["left"] <= 1e-9:
                        e["left"] = 0.0
                        self._ev.append({"type": name + "_expire", "bot": e["o"] + 1})
                lst[:] = [e for e in lst if e["left"] > 1e-9]
            # 5b. 自己修復（生存中のみ。ラウンド総量上限あり）
            for b in bots:
                if b.alive and b.hp > 1e-9:
                    amt = repair_amount(b.m, b.hp, b.repaired, dt)
                    if amt > 0:
                        b.hp += amt
                        b.repaired += amt
                        self._ev.append({"type": "repair", "bot": b.idx + 1, "amount": round(amt, 4)})
            # 6. deaths
            dead_now = [b for b in bots if b.alive and b.hp <= 1e-9]
            for b in dead_now:
                b.alive = False
                b.hp = 0.0
            ticks_out.append(self._tick_record(rnd, tick, bots, bullets))
            if dead_now:
                end_reason = "ko"
                break
        return bots, end_reason, tick

    def _collide_obstacles(self, b, mobs, event=True):
        """円対矩形: 重なりを解消し、法線方向の速度を失う（接線方向へ滑走）。ダメージなし。"""
        R, W, H = b.m["radius"], *self.P["arena"]
        for _ in range(2):      # 角・複数遮蔽物の取りこぼし対策に2パス
            touched = None
            for o in mobs:
                r = mp.push_out_circle(o, b.x, b.y, R)
                if r is None:
                    continue
                b.x, b.y, nx, ny = r
                h = (math.sin(math.radians(b.body)), math.cos(math.radians(b.body)))
                into = -(h[0] * nx + h[1] * ny) * (1.0 if b.speed >= 0 else -1.0)
                if into > 0:
                    b.speed *= math.sqrt(max(0.0, 1.0 - into * into))    # 接線成分だけ残す
                touched = o
            if touched is None:
                break
            b.x, b.y = _clamp(b.x, R, W - R), _clamp(b.y, R, H - R)
            if event:
                b.events.append({"type": "hit_obstacle", "obstacle": touched["id"]})
                self._ev.append({"type": "hit_obstacle", "bot": b.idx + 1, "obstacle": touched["id"]})
                event = False

    # ------------------------------------------------------------- scoring
    def _round_scores(self, bots, reason):
        S = self.S
        for b in bots:
            o = bots[1 - b.idx]
            b.sc["bullet_damage"] = b.dmg_to.get("bullet", 0.0) * S["bullet_damage"]
            b.sc["ram_damage"] = b.dmg_to.get("ram", 0.0) * S["ram_damage"]
            if not o.alive and b.alive:
                b.sc["survival"] = S["survival_per_enemy_death"]
        winner = None
        alive = [b for b in bots if b.alive]
        if len(alive) == 1:
            winner = alive[0]
        elif len(alive) == 2 and bots[0].hp != bots[1].hp:   # timeout: more HP wins
            winner = max(bots, key=lambda b: b.hp)
        if winner is not None:
            winner.sc["last_survivor"] = S["last_survivor_per_enemy"]
        # kill bonuses: credited to whoever landed the final damage
        for b in bots:
            if not b.alive:
                hid = self._last_hitter.get(b.idx)
                if hid:
                    killer, kind = bots[hid[0]], hid[1]
                    if kind == "bullet":
                        killer.sc["bullet_kill_bonus"] = S["bullet_kill_bonus"] * killer.dmg_to.get("bullet", 0.0)
                    elif kind == "ram":
                        killer.sc["ram_kill_bonus"] = S["ram_kill_bonus"] * killer.dmg_to.get("ram", 0.0)
        return winner

    # ----------------------------------------------------------------- run
    def _tick_record(self, rnd, tick, bots, bullets):
        rec = {"r": rnd, "t": tick,
               "b": [{"i": b.idx + 1, "x": round(b.x, 1), "y": round(b.y, 1),
                      "d": round(b.body, 1), "g": round(b.gun, 1), "e": round(b.hp, 1),   # "e" は HP（Space のHPバー用）。ENは "en"
                      "en": round(b.energy, 1), "rd": round(b.radar, 1)} for b in reversed(bots)],
               "u": [{"o": bl["o"] + 1, "x": round(bl["x"], 1), "y": round(bl["y"], 1), "p": bl["p"]}
                     for bl in bullets]}
        if self.decoys:
            rec["dc"] = [{"o": d["o"] + 1, "x": round(d["x"], 1), "y": round(d["y"], 1)} for d in self.decoys]
        if self.zones:
            rec["z"] = [{"o": z["o"] + 1, "x": round(z["x"], 1), "y": round(z["y"], 1), "r": z["r"],
                         "left": round(z["left"], 1)} for z in self.zones]
        if self._ev:
            rec["ev"] = list(self._ev)
            self._ev.clear()
        return rec

    def run(self):
        self._ev = []
        totals = [dict.fromkeys(("bullet_damage", "ram_damage", "survival", "last_survivor",
                                 "bullet_kill_bonus", "ram_kill_bonus"), 0.0) for _ in range(2)]
        wins = [0, 0]
        ticks, round_results = [], []
        for rnd in range(1, self.rounds + 1):
            rng = random.Random(f"{self.seed}:{rnd}")
            for i, impl in enumerate(self.bot_impl):
                impl.rng = random.Random(f"{self.seed}:{rnd}:bot{i}")
            bots, reason, n = self._play_round(rnd, rng, ticks)
            winner = self._round_scores(bots, reason)
            if winner is not None:
                wins[winner.idx] += 1
            for b in bots:
                for k, v in b.sc.items():
                    totals[b.idx][k] += v
            round_results.append({"round": rnd, "ticks": n, "end": reason,
                                  "winner": None if winner is None else winner.idx + 1,
                                  "hp": [round(b.hp, 2) for b in bots],
                                  "energy": [round(b.energy, 2) for b in bots],     # 終了時のEN
                                  "shots": self._stats["shots"], "hits": self._stats["hits"],
                                  "scan_ticks": self._stats["scan_ticks"],
                                  "scores": [round(sum(b.sc.values()), 2) for b in bots]})
        scores = [round(sum(t.values()), 2) for t in totals]
        if scores[0] != scores[1]:
            mw = 1 if scores[0] > scores[1] else 2
        elif wins[0] != wins[1]:
            mw = 1 if wins[0] > wins[1] else 2
        else:
            mw = None
        result = {"winner": mw, "scores": scores, "rounds_won": wins,
                  "score_breakdown": [{k: round(v, 2) for k, v in t.items()} for t in totals],
                  "rounds": round_results}
        log = {"label": self.label, "arena": list(self.P["arena"]), "rounds": self.rounds,
               **({"map": mp.map_info(self.map)} if self.map else {}),
               "tps": self.tps, "seed": self.seed,
               "participants": [{"id": i + 1, "name": s.get("name", f"bot{i+1}"),
                                 "machine": m, "color": s.get("color"),
                                 **({"build": bi["selection"], "build_totals": bi["totals"]} if bi else {}),
                                 **({"orders": s["orders"]} if s.get("orders") is not None else {})}
                                for i, (s, m, bi) in enumerate(zip(self.specs, self.machines, self.builds))],
               "result": result, "ticks": ticks}
        return result, log



def _clamp(v, lo, hi):
    return max(lo, min(hi, v))


def _seg_hits_circle(x0, y0, x1, y1, cx, cy, r):
    dx, dy = x1 - x0, y1 - y0
    L2 = dx * dx + dy * dy
    t = 0.0 if L2 == 0 else _clamp(((cx - x0) * dx + (cy - y0) * dy) / L2, 0.0, 1.0)
    px, py = x0 + t * dx, y0 + t * dy
    return (px - cx) ** 2 + (py - cy) ** 2 <= r * r
