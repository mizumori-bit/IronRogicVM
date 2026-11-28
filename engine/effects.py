"""補助装備（aux）の効果：build.py（構築時）と engine.py（戦闘中）の共通処理。

効果パラメータの正本は equipment.json の aux 各項目の "effect"。
ここは「効果を machine["aux_fx"] に集約する」「戦闘中の計算を1か所にまとめる」だけで、
装備名による分岐は持たない（効果キーの有無で動く）。

effect キー（equipment.json）:
  energy_max_bonus                       HP最大(energy_max)への加算（build時）
  cooling_mult                           熱の冷却速度の倍率（複数搭載は 1+Σ(mult-1) で合算。build時に machine["cooling_mult"]へ）
  repair_per_tick, repair_round_cap      毎tick回復量（30TPS基準）と1ラウンドの総回復上限
  booster_speed_mult, booster_accel_mult, booster_duration, booster_cooldown, booster_energy_cost
  jam_scan_mult                          {スキャン側センサー名: 倍率}
  emp_interval, emp_duration, emp_range  EMPパルスの間隔・無力化時間（30TPS基準tick）・射程。先頭の1個のみ有効
  decoy_count, decoy_cooldown, decoy_trigger_range, decoy_duration, decoy_distance, decoy_angle, decoy_radius, decoy_retarget_pct
                                         デコイ射出装置。回数/ラウンド・再使用間隔・自動射出する誘導弾の距離・存在tick・自機からの距離・飛来方位からのずれ角（度。ミサイル側へ寄せて置く）・当たり半径・誘導変更確率(%)。先頭の1個のみ有効
  missile_warning_range                  ミサイル警報装置。誘導弾がこの距離以内なら観測に missile_warning を渡す

同種装備を複数積んだ場合: 加算系（energy_max_bonus・repair）は合算、
booster は先頭のみ有効、jam は倍率の小さい方を採用。
"""

BOOST_KEYS = ("max_speed", "accel", "decel")


def collect_aux_effects(aux_defs):
    """aux 定義（equipment.json の aux 項目）のリスト -> 集約した効果 dict。"""
    fx = {"energy_max_bonus": 0.0, "cooling_bonus": 0.0, "repair": None, "booster": None, "jam_scan_mult": None, "emp": None,
          "decoy": None, "warning": None}
    for d in aux_defs:
        e = d.get("effect")
        if not isinstance(e, dict):
            continue
        fx["energy_max_bonus"] += float(e.get("energy_max_bonus", 0.0))
        if "cooling_mult" in e:
            fx["cooling_bonus"] += float(e["cooling_mult"]) - 1.0
        if "repair_per_tick" in e:
            r = fx["repair"] or {"per_tick": 0.0, "round_cap": 0.0}
            r["per_tick"] += float(e["repair_per_tick"])
            r["round_cap"] += float(e.get("repair_round_cap", float("inf")))
            fx["repair"] = r
        if "booster_duration" in e and fx["booster"] is None:
            fx["booster"] = {"speed_mult": float(e["booster_speed_mult"]),
                             "accel_mult": float(e["booster_accel_mult"]),
                             "duration": float(e["booster_duration"]),
                             "cooldown": float(e["booster_cooldown"]),
                             "energy_cost": float(e["booster_energy_cost"])}
        if "emp_interval" in e and fx["emp"] is None:
            fx["emp"] = {"interval": float(e["emp_interval"]), "duration": float(e["emp_duration"]),
                         "range": float(e["emp_range"])}
        if "decoy_count" in e and fx["decoy"] is None:
            fx["decoy"] = {"count": int(e["decoy_count"]), "cooldown": float(e["decoy_cooldown"]),
                           "trigger_range": float(e["decoy_trigger_range"]), "duration": float(e["decoy_duration"]),
                           "distance": float(e["decoy_distance"]), "angle": float(e["decoy_angle"]), "radius": float(e["decoy_radius"]),
                           "retarget_prob": float(e["decoy_retarget_pct"]) / 100.0}
        if "missile_warning_range" in e:
            fx["warning"] = {"range": max(float(e["missile_warning_range"]), (fx["warning"] or {}).get("range", 0.0))}
        if "jam_scan_mult" in e:
            j = fx["jam_scan_mult"] or {}
            for sensor, mult in e["jam_scan_mult"].items():
                j[sensor] = min(j.get(sensor, 1.0), float(mult))
            fx["jam_scan_mult"] = j
    return fx


def aux_fx(m):
    return m.get("aux_fx") or {}


# ---- 戦闘中（engine.py から呼ぶ）。時間量は 30TPS基準の tick 単位（dt で積分）
def effective_scan_range(scanner_m, target_m):
    """scanner が target をスキャンするときの実効 scan_range（相手のジャマーで減衰）。"""
    r = scanner_m["scan_range"]
    j = aux_fx(target_m).get("jam_scan_mult")
    return r * j.get(scanner_m.get("sensor"), 1.0) if j else r


def boosted(m, active):
    """ブースター作動中なら max_speed/accel/decel を倍率適用した値の dict を返す（作動外は m をそのまま）。"""
    b = aux_fx(m).get("booster")
    if not (active and b):
        return m
    out = dict(m)
    out["max_speed"] = m["max_speed"] * b["speed_mult"]
    out["accel"] = m["accel"] * b["accel_mult"]
    out["decel"] = m["decel"] * b["accel_mult"]
    return out


def booster_try_activate(m, state, energy):
    """発動可否（energy は現在EN）。state: {"left","cd"}。可なら消費エネルギーを返し state を更新、不可なら None。"""
    b = aux_fx(m).get("booster")
    if not b or state["left"] > 0 or state["cd"] > 0 or energy < b["energy_cost"]:
        return None
    state["left"] = b["duration"]
    return b["energy_cost"]


def booster_advance(m, state, dt):
    """1tick経過。終了したら True（クールダウン開始）。"""
    b = aux_fx(m).get("booster")
    if not b:
        return False
    if state["left"] > 0:
        state["left"] -= dt
        if state["left"] <= 1e-9:
            state["left"] = 0.0
            state["cd"] = b["cooldown"]
            return True
    elif state["cd"] > 0:
        state["cd"] = max(0.0, state["cd"] - dt)
    return False


def repair_amount(m, energy, repaired, dt):
    """この tick の自己修復量（HP最大・ラウンド総量上限でクリップ）。引数 energy は現在HP。"""
    r = aux_fx(m).get("repair")
    if not r:
        return 0.0
    return max(0.0, min(r["per_tick"] * dt, m["energy_max"] - energy, r["round_cap"] - repaired))
