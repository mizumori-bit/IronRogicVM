#!/usr/bin/env python3
"""python3 run_battle.py specA.json specB.json --rounds 3 --tps 30 --seed 1 [--out log.json]

spec JSON: {"name", "color", "machine": {firepower_max,max_speed,body_turn_rate,
gun_turn_rate,radar_turn_rate,energy_max,armor}, "ai": {...}, "initial_position": {...}}
"""
import argparse
import json
import os
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from bots import make_bot  # noqa: E402
from engine import Engine, load_config  # noqa: E402


def load(path):
    with open(path, encoding="utf-8") as f:
        return json.load(f)


def run_match(specA, specB, rounds=3, tps=30, seed=1, cfg=None, label=None, ai_a=None, ai_b=None):
    cfg = cfg or load_config()
    specs = [specA, specB]
    bots = [make_bot(specA, ai_a), make_bot(specB, ai_b)]
    return Engine(cfg, specs, bots, seed=seed, tps=tps, rounds=rounds, label=label or "battle").run()


def main(argv=None):
    ap = argparse.ArgumentParser()
    ap.add_argument("spec_a"); ap.add_argument("spec_b")
    ap.add_argument("--rounds", type=int, default=3)
    ap.add_argument("--tps", type=int, default=30)
    ap.add_argument("--seed", type=int, default=1)
    ap.add_argument("--config", help="physics/scoring config JSON (default: config.json)")
    ap.add_argument("--ai-a", help="AI config JSON overriding spec A's ai")
    ap.add_argument("--ai-b", help="AI config JSON overriding spec B's ai")
    ap.add_argument("--out", help="tick log path (default: logs/<label>.json)")
    a = ap.parse_args(argv)
    sa, sb = load(a.spec_a), load(a.spec_b)
    base = lambda p: os.path.splitext(os.path.basename(p))[0]
    label = f"{base(a.spec_a)}-vs-{base(a.spec_b)}-s{a.seed}"
    t0 = time.time()
    result, log = run_match(sa, sb, a.rounds, a.tps, a.seed, load_config(a.config), label,
                            load(a.ai_a) if a.ai_a else None, load(a.ai_b) if a.ai_b else None)
    out = a.out or os.path.join(os.path.dirname(os.path.abspath(__file__)), "logs", label + ".json")
    os.makedirs(os.path.dirname(out) or ".", exist_ok=True)
    with open(out, "w", encoding="utf-8") as f:
        json.dump(log, f, separators=(",", ":"))
    n1, n2 = (p["name"] for p in log["participants"])
    print(f"{n1} vs {n2}  ({a.rounds} rounds, tps={a.tps}, seed={a.seed}, {time.time()-t0:.1f}s)")
    for r in result["rounds"]:
        w = {None: "draw", 1: n1, 2: n2}[r["winner"]]
        print(f"  R{r['round']}: {r['end']:7s} {r['ticks']:5d} ticks  winner={w:20s} hp={r['hp']} en={r['energy']} score={r['scores']}")
    print(f"  total score: {result['scores']}  rounds won: {result['rounds_won']}")
    print(f"  winner: {({None: 'draw', 1: n1, 2: n2})[result['winner']]}")
    print(f"  log: {out}")
    return result


if __name__ == "__main__":
    main()
