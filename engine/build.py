"""Machine construction: equipment selection -> stats (+ constraint check).

Order: build (this module) -> machine stats -> battle AI -> battle.
All numbers come from equipment.json / config.json["build"].

selection = {"frame","armor","armor_distribution"(optional),"engine","weapon",
             "sensor","generator"(optional, 既定=標準ジェネレーター),"aux":[...], "budget"(optional)}
"""
import json
import os

from effects import collect_aux_effects

HERE = os.path.dirname(os.path.abspath(__file__))
CATS = (("frame", "frames"), ("armor", "armors"), ("engine", "engines"),
        ("weapon", "weapons"), ("sensor", "sensors"))


class BuildError(ValueError):
    def __init__(self, errors):
        self.errors = list(errors)
        super().__init__("; ".join(self.errors))


def load_equipment(path=None):
    with open(path or os.path.join(HERE, "equipment.json"), encoding="utf-8") as f:
        return json.load(f)


def build_machine(selection, equip=None, cfg=None, budget=None):
    """Return {"ok", "errors", "machine", "totals", "selection"}. Never raises on rule violations."""
    equip = equip or load_equipment()
    bcfg = (cfg or {}).get("build", {})
    if budget is None:
        budget = selection.get("budget", bcfg.get("budget", 100))
    errors = []
    picks = {}
    for key, table in CATS:
        name = selection.get(key)
        if name not in equip[table]:
            errors.append(f"{key}: 未知の装備 {name!r}（選択肢: {', '.join(equip[table])}）")
        else:
            picks[key] = equip[table][name]
    gen_given = bool(selection.get("generator"))
    gen_name = selection.get("generator") or equip.get("default_generator", "標準ジェネレーター")   # 未指定=標準（後方互換）
    if gen_name not in equip["generators"]:
        errors.append(f"generator: 未知の装備 {gen_name!r}（選択肢: {', '.join(equip['generators'])}）")
    dist_name = selection.get("armor_distribution") or equip["default_armor_distribution"]
    if dist_name not in equip["armor_distributions"]:
        errors.append(f"armor_distribution: 未知の配分 {dist_name!r}")
    aux_names = list(selection.get("aux") or [])
    for a in aux_names:
        if a not in equip["aux"]:
            errors.append(f"aux: 未知の補助装備 {a!r}")
    if errors:
        return {"ok": False, "errors": errors, "machine": None, "totals": None, "selection": selection}

    fr, ar, en, wp, se = (picks[k] for k, _ in CATS)
    auxs = [equip["aux"][a] for a in aux_names]
    gn = equip["generators"][gen_name]
    weight = ar["weight"] + en["weight"] + wp["weight"] + se["weight"] + (gn["weight"] if gen_given else 0) + sum(a["weight"] for a in auxs)
    # 後方互換: generator 省略（旧build）は標準ジェネレーターを無償・無重量で付ける（既存パッケージが予算・重量超過で落ちないように）。
    # 明示指定した場合は仕様どおり cost と weight を払う。
    cost = fr["cost"] + ar["cost"] + en["cost"] + wp["cost"] + se["cost"] + (gn["cost"] if gen_given else 0) + sum(a["cost"] for a in auxs)
    power_use = wp["power_use"] + se["power_use"] + gn["power_use"] + sum(a["power_use"] for a in auxs)
    totals = {"weight": weight, "capacity": fr["capacity"], "cost": cost, "budget": budget,
              "aux_count": len(aux_names), "aux_slots": fr["aux_slots"],
              "power_use": power_use, "power_out": en["power_out"]}
    if weight > fr["capacity"]:
        errors.append(f"重量超過: 合計{weight} > 耐荷重{fr['capacity']}")
    if cost > budget:
        errors.append(f"予算超過: 合計{cost} > 予算{budget}")
    if len(aux_names) > fr["aux_slots"]:
        errors.append(f"補助枠超過: {len(aux_names)}個 > 枠{fr['aux_slots']}")
    if power_use > en["power_out"]:
        errors.append(f"電力超過: 消費{power_use} > 出力{en['power_out']}")
    machine = None
    if not errors:
        d = equip["armor_distributions"][dist_name]
        fx = collect_aux_effects(auxs)
        machine = {
            # HP最大（機体キー名 energy_max は旧仕様の名残。エンジン内では HP最大として扱う）
            "energy_max": fr["durability"] + fx["energy_max_bonus"],
            "en_max": gn["en_max"], "en_regen": gn["en_regen"], "fire_cost_mult": gn["fire_cost_mult"],
            "cooling_mult": 1.0 + fx["cooling_bonus"], "radius": fr["radius"],
            "armor_strength": ar["strength"],
            "armor_dist": {"front": d["front"], "side": d["side"], "rear": d["rear"]},
            "max_speed": en["max_speed"], "accel": en["accel"],
            "decel": en["accel"] * bcfg.get("decel_ratio", 2.0),
            "reverse_ratio": en["reverse_ratio"], "body_turn_rate": en["body_turn"],
            "firepower_max": wp["firepower_max"], "spread": wp["spread"],
            "bullet_speed": wp["bullet_speed"], "range": wp["range"],
            "fire_interval": wp["fire_interval"], "gun_turn_rate": wp["gun_turn"],
            "heat_mult": float(wp.get("heat_mult", 1.0)),
            "pierce": wp["pierce"],
            "radar_turn_rate": se["radar_turn"], "scan_range": se["scan_range"],
            "gun_heat_model": "legacy",   # build weapons are paced by fire_interval and gun heat (Phase 4)
            "weight": weight, "cost": cost, "power_use": power_use, "power_out": en["power_out"],
            "sensor": selection["sensor"],
            "scan_arc_free": bool(se.get("arc_free", False)),
        }
        if wp.get("homing_turn_rate"):
            machine["homing_turn_rate"] = float(wp["homing_turn_rate"])   # 未指定/0=直進弾（キー自体を付けない＝既存ログ不変）
        if any(v for k, v in fx.items() if k not in ("energy_max_bonus", "cooling_bonus")):
            machine["aux_fx"] = fx     # 戦闘中効果（effects.py）。aux 無しの機体には付けない（後方互換）
    return {"ok": not errors, "errors": errors, "machine": machine, "totals": totals,
            "selection": {**selection, **({"generator": gen_name} if gen_given else {}), "armor_distribution": dist_name, "aux": aux_names}}


def resolve_spec(spec, cfg, equip=None):
    """Return (machine_dict_raw, build_info|None). Spec has "build" (equipment) or "machine" (direct stats)."""
    if "build" in spec:
        r = build_machine(spec["build"], equip, cfg)
        if not r["ok"]:
            raise BuildError(r["errors"])
        return r["machine"], {"selection": r["selection"], "totals": r["totals"]}
    return spec.get("machine"), None


if __name__ == "__main__":
    import sys
    sel = json.load(open(sys.argv[1], encoding="utf-8"))
    sel = sel.get("build", sel)
    r = build_machine(sel, cfg=json.load(open(os.path.join(HERE, "config.json"))))
    print(json.dumps(r, ensure_ascii=False, indent=1))
    sys.exit(0 if r["ok"] else 1)
