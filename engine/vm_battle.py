#!/usr/bin/env python3
"""IronRogicVM（VM直通版）v1 CLI。標準ライブラリのみ。

  vm_battle.py make-package <name> <build.json> <orders.json> [--seed N] [--out pkg.json]
  vm_battle.py fight <pkgA.json> <pkgB.json> [--rounds 3] [--tps 30] [--me <name>]
  vm_battle.py status <name>

プレイヤー保存先は players/（環境変数 IRVM_PLAYERS_DIR で変更可）。
"""
import argparse
import hashlib
import json
import os
import re
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from build import build_machine, load_equipment  # noqa: E402
from engine import load_config  # noqa: E402
from orders import validate_orders  # noqa: E402
from run_battle import run_match  # noqa: E402

FORMAT = "ironrogic-vm-package-v1"
ENGINE_VERSION = "0.4.0"       # 0.4.0: 誘導ミサイル・EMP装置。0.3.0: HP/EN分離・ジェネレーター・冷却装置。0.2.0: 補助装備効果（aux）。フィールド無しの旧パッケージは OLD_ENGINE_VERSION 扱い
OLD_ENGINE_VERSION = "0.1.0"
INIT_RATING = 1500.0
K = 32.0
NAME_RE = r"[\w\-]{1,32}"
HASH_ROUND = 6   # ログハッシュ前に全 float を小数6桁へ丸める


class VMError(Exception):
    pass


def players_dir():
    d = os.environ.get("IRVM_PLAYERS_DIR") or os.path.join(HERE, "players")
    os.makedirs(d, exist_ok=True)
    return d


def check_name(name):
    if not isinstance(name, str) or not re.fullmatch(NAME_RE, name):
        raise VMError(f"名前が不正: {name!r}（英数字・日本語・_ - のみ、1〜32文字）")
    return name


def load_json(path):
    try:
        with open(path, encoding="utf-8") as f:
            return json.load(f)
    except (OSError, json.JSONDecodeError) as e:
        raise VMError(f"{path}: 読めない（{e}）")


# ---------------------------------------------------------------- 検証
def validate_build(build):
    if isinstance(build, dict) and isinstance(build.get("build"), dict):
        build = build["build"]
    if not isinstance(build, dict):
        raise VMError("build: オブジェクトが必要")
    allowed = load_json(os.path.join(HERE, "game_config.json"))["build_allowed_keys"]
    errs = [f"build.{k}: " + ("予算は指定できない" if k == "budget" else "未知の項目")
            for k in build if k not in allowed]
    for k in ("frame", "armor", "engine", "weapon", "sensor"):
        if not isinstance(build.get(k), str):
            errs.append(f"build.{k}: 装備名（文字列）が必要")
    if build.get("armor_distribution") is not None and not isinstance(build["armor_distribution"], str):
        errs.append("build.armor_distribution: 文字列が必要")
    aux = build.get("aux", [])
    if not isinstance(aux, list) or not all(isinstance(a, str) for a in aux):
        errs.append("build.aux: 装備名の配列が必要")
    if errs:
        raise VMError("build 不正: " + "; ".join(errs))
    r = build_machine({k: build[k] for k in build if k in allowed}, load_equipment(), load_config())
    if not r["ok"]:
        raise VMError("build 不正: " + "; ".join(r["errors"]))
    return r["selection"]


def validate_orders_or_die(orders):
    if isinstance(orders, dict) and isinstance(orders.get("orders"), dict):
        orders = orders["orders"]
    ok, errs, norm = validate_orders(orders)
    if not ok:
        raise VMError("orders 不正: " + "; ".join(errs))
    return norm


# ---------------------------------------------------------------- プレイヤー
def player_path(name):
    return os.path.join(players_dir(), check_name(name) + ".json")


def load_player(name):
    p = player_path(name)
    if os.path.exists(p):
        return load_json(p)
    return {"name": name, "rating": INIT_RATING, "wins": 0, "losses": 0, "draws": 0, "battles": 0}


def save_player(pl):
    p = player_path(pl["name"])
    with open(p + ".tmp", "w", encoding="utf-8") as f:
        json.dump(pl, f, ensure_ascii=False, indent=1)
    os.replace(p + ".tmp", p)


# ---------------------------------------------------------------- レート
def expected(r_self, r_opp):
    return 1.0 / (1.0 + 10 ** ((r_opp - r_self) / 400.0))


def elo_delta(r_self, r_opp, result):
    return K * (result - expected(r_self, r_opp))


# ---------------------------------------------------------------- ハッシュ
def _round(o):
    if isinstance(o, float):
        v = round(o, HASH_ROUND)
        return 0.0 if v == 0 else v   # -0.0 を 0.0 に
    if isinstance(o, dict):
        return {k: _round(v) for k, v in o.items()}
    if isinstance(o, (list, tuple)):
        return [_round(v) for v in o]
    return o


def log_hash(log):
    """ticks のみをハッシュ（label 等のメタは除外）。float は小数6桁丸め。"""
    s = json.dumps(_round(log["ticks"]), sort_keys=True, separators=(",", ":"), ensure_ascii=False)
    return hashlib.sha256(s.encode("utf-8")).hexdigest()


# ---------------------------------------------------------------- パッケージ
def make_package(name, build, orders, seed=1, rating=None):
    check_name(name)
    if not isinstance(seed, int) or isinstance(seed, bool):
        raise VMError("seed は整数")
    if not (isinstance(build, dict) and build.get("generator")):
        raise VMError("新規パッケージは generator の明示指定が必須（旧パッケージの無償互換は fight 時のみ）")
    return {"format": FORMAT, "engine_version": ENGINE_VERSION, "name": name, "build": validate_build(build),
            "orders": validate_orders_or_die(orders),
            "rating": float(load_player(name)["rating"] if rating is None else rating), "seed": seed}


def load_package(path):
    p = load_json(path)
    if not isinstance(p, dict) or p.get("format") != FORMAT:
        raise VMError(f"{path}: format が {FORMAT} ではない")
    check_name(p.get("name"))
    if not isinstance(p.get("seed"), int) or isinstance(p.get("seed"), bool):
        raise VMError(f"{path}: seed が整数でない")
    if not isinstance(p.get("rating"), (int, float)) or isinstance(p.get("rating"), bool):
        raise VMError(f"{path}: rating が数値でない")
    if p.get("engine_version") is not None and not isinstance(p["engine_version"], str):
        raise VMError(f"{path}: engine_version が文字列でない")
    p["build"] = validate_build(p.get("build"))      # fight 時にも再検証
    p["orders"] = validate_orders_or_die(p.get("orders"))
    return p


def spec_of(pkg):
    h = hashlib.sha256(pkg["name"].encode()).digest()
    return {"name": pkg["name"], "color": [80 + h[0] % 150, 80 + h[1] % 150, 80 + h[2] % 150],
            "build": pkg["build"], "orders": pkg["orders"], "ai": {"type": "pilot"}}


def fight(pa, pb, rounds=3, tps=30, me=None, space_dir=None):
    if pa["seed"] != pb["seed"]:
        raise VMError(f"seed 不一致: {pa['name']}={pa['seed']} / {pb['name']}={pb['seed']}（対戦前に両者で決める）")
    if pa["name"] == pb["name"]:
        raise VMError("同名同士は対戦できない")
    gc = load_json(os.path.join(HERE, "game_config.json"))
    if not isinstance(rounds, int) or not 1 <= rounds <= gc["max_rounds"]:
        raise VMError(f"rounds は 1〜{gc['max_rounds']}")
    if tps not in gc["allowed_tps"]:
        raise VMError(f"tps は {gc['allowed_tps']} のいずれか")
    if me is not None and me not in (pa["name"], pb["name"]):
        raise VMError(f"--me {me!r} はどちらのパッケージ名とも一致しない")
    va, vb = pa.get("engine_version", OLD_ENGINE_VERSION), pb.get("engine_version", OLD_ENGINE_VERSION)
    warnings = []
    if va != vb:
        w = f"engine_version 不一致: {pa['name']}={va} / {pb['name']}={vb}（現在のエンジンは {ENGINE_VERSION}。対戦は現在のエンジンで実行される）"
        warnings.append(w)
        print(f"warning: {w}", file=sys.stderr)
    seed = pa["seed"]
    result, log = run_match(spec_of(pa), spec_of(pb), rounds, tps, seed, load_config(),
                            f"{pa['name']}-vs-{pb['name']}-s{seed}")
    w = result["winner"]
    sa, sb = (1.0, 0.0) if w == 1 else (0.0, 1.0) if w == 2 else (0.5, 0.5)
    # レートは各パッケージ記載値を使う。--me 側のみ players/<me>.json があればそれが正本
    ra, rb = float(pa["rating"]), float(pb["rating"])
    if me is not None:
        mine = float(load_player(me)["rating"])
        if me == pa["name"]:
            ra = mine
        else:
            rb = mine
    da, db = elo_delta(ra, rb, sa), elo_delta(rb, ra, sb)
    out = {
        "players": [pa["name"], pb["name"]], "seed": seed, "rounds": rounds, "tps": tps,
        "winner": None if w is None else (pa["name"], pb["name"])[w - 1],
        "scores": result["scores"], "rounds_won": result["rounds_won"],
        "rating": {pa["name"]: {"old": ra, "delta": da, "new": ra + da},
                   pb["name"]: {"old": rb, "delta": db, "new": rb + db}},
        "log_hash": log_hash(log), "log_hash_rounding": f"floats rounded to {HASH_ROUND} decimals; ticks only",
        "rating_updated": None,
    }
    if warnings:
        out["warnings"] = warnings
    if space_dir is not None:
        if me is None:
            raise VMError("--space-dir には --me が必要（記録の主体が要る）")
        mi = 0 if me == pa["name"] else 1
        opp = pb if mi == 0 else pa
        ticks = []
        for t in log["ticks"]:
            nt = {"r": t["r"], "t": t["t"],
                  "b": [[b["i"], b["x"], b["y"], b["d"], b["g"], b["e"], b["rd"]] for b in t["b"]],
                  "u": [[u["o"], u["x"], u["y"], u["p"]] for u in t.get("u", [])]}
            if t.get("ev"):
                nt["ev"] = t["ev"]
            ticks.append(nt)
        with open(os.path.join(space_dir, "tick-import.json"), "w", encoding="utf-8") as f:
            json.dump({"ticksCompact": ticks, "tickStep": 1, "arena": log["arena"], "tps": tps, "myId": mi + 1}, f)
        out["space_record"] = {
            "opponentName": opp["name"],
            "opponentRating": (rb, ra)[mi],
            "oppBuild": opp["build"],
            "seed": seed,
            "logHash": out["log_hash"],
            "myId": mi + 1,
            "rounds": [{"winner": "me" if rd["winner"] == mi + 1 else "opp" if rd["winner"] else "draw",
                        "myScore": rd["scores"][mi], "oppScore": rd["scores"][1 - mi],
                        "myHp": rd["hp"][mi], "oppHp": rd["hp"][1 - mi],
                        "myShots": rd["shots"][mi], "oppShots": rd["shots"][1 - mi],
                        "myHits": rd["hits"][mi], "oppHits": rd["hits"][1 - mi]} for rd in result["rounds"]],
        }
    if me is not None:
        pl = load_player(me)
        i = 0 if me == pa["name"] else 1
        pl["rating"] = (ra, rb)[i] + (da, db)[i]
        pl["battles"] += 1
        pl["wins" if w == i + 1 else "draws" if w is None else "losses"] += 1
        save_player(pl)
        out["rating_updated"] = me
    return out


# ---------------------------------------------------------------- CLI
def main(argv=None):
    ap = argparse.ArgumentParser(prog="vm_battle.py")
    sub = ap.add_subparsers(dest="cmd", required=True)
    m = sub.add_parser("make-package")
    m.add_argument("name"); m.add_argument("build"); m.add_argument("orders")
    m.add_argument("--seed", type=int, default=1); m.add_argument("--out")
    f = sub.add_parser("fight")
    f.add_argument("pkg_a"); f.add_argument("pkg_b")
    f.add_argument("--rounds", type=int, default=3); f.add_argument("--tps", type=int, default=30)
    f.add_argument("--me"); f.add_argument("--space-dir")
    s = sub.add_parser("status"); s.add_argument("name")
    a = ap.parse_args(argv)
    try:
        if a.cmd == "make-package":
            pkg = make_package(a.name, load_json(a.build), load_json(a.orders), a.seed)
            txt = json.dumps(pkg, ensure_ascii=False, indent=1)
            if a.out:
                with open(a.out, "w", encoding="utf-8") as fh:
                    fh.write(txt + "\n")
                print(f"wrote {a.out}")
            else:
                print(txt)
        elif a.cmd == "fight":
            out = fight(load_package(a.pkg_a), load_package(a.pkg_b), a.rounds, a.tps, a.me, a.space_dir)
            print(json.dumps(out, ensure_ascii=False, indent=1))
        else:
            print(json.dumps(load_player(a.name), ensure_ascii=False, indent=1))
    except VMError as e:
        print(f"error: {e}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
