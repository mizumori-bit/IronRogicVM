#!/usr/bin/env python3
"""VM1 検証。players は一時ディレクトリ（IRVM_PLAYERS_DIR）を使い、本物の players/ は汚さない。"""
import contextlib, io, json, os, sys, tempfile
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
tmp = tempfile.mkdtemp(prefix="irvm_")
os.environ["IRVM_PLAYERS_DIR"] = os.path.join(tmp, "players")
import vm_battle as vm

ok_all = True
def check(name, cond, info=""):
    global ok_all
    ok_all &= bool(cond)
    print(f"[{'PASS' if cond else 'FAIL'}] {name} {info}")

def cli(*args):
    out, err = io.StringIO(), io.StringIO()
    with contextlib.redirect_stdout(out), contextlib.redirect_stderr(err):
        rc = vm.main(list(args))
    return rc, out.getvalue(), err.getvalue()

ex = lambda f: os.path.join(HERE, "examples", f)
P = lambda f: os.path.join(tmp, f)
PL = lambda n: os.path.join(tmp, "players", n + ".json")
load = lambda p: json.load(open(p, encoding="utf-8"))
dump = lambda o, p: json.dump(o, open(p, "w", encoding="utf-8"), ensure_ascii=False)

# 1. make-package
rc1, _, _ = cli("make-package", "striker", ex("build_striker.json"), ex("orders_striker.json"), "--seed", "7", "--out", P("a.json"))
rc2, _, _ = cli("make-package", "bulwark", ex("build_bulwark.json"), ex("orders_bulwark.json"), "--seed", "7", "--out", P("b.json"))
pk = load(P("a.json"))
check("1a make-package OK", rc1 == rc2 == 0 and pk["format"] == vm.FORMAT and pk["rating"] == 1500.0 and pk["seed"] == 7)
bad_b = load(ex("build_striker.json")); bad_b["weapon"] = "存在しない砲"; dump(bad_b, P("bad_build.json"))
rc, _, err = cli("make-package", "x", P("bad_build.json"), ex("orders_striker.json"), "--out", P("x.json"))
check("1b 不正build拒否", rc != 0 and "build 不正" in err)
bud_b = load(ex("build_striker.json")); bud_b["budget"] = 9999; dump(bud_b, P("bud_build.json"))
rc, _, err = cli("make-package", "x", P("bud_build.json"), ex("orders_striker.json"), "--out", P("x.json"))
check("1c budget指定拒否", rc != 0)
bad_o = load(ex("orders_striker.json")); bad_o["target_distance"]["base"] = 9999; dump(bad_o, P("bad_orders.json"))
rc, _, err = cli("make-package", "x", ex("build_striker.json"), P("bad_orders.json"), "--out", P("x.json"))
check("1d 不正orders拒否", rc != 0 and "orders 不正" in err)
check("1e 不正時にファイルを作らない", not os.path.exists(P("x.json")))
tam = load(P("a.json")); tam["build"]["weapon"] = "存在しない砲"; dump(tam, P("tampered.json"))
rc, _, err = cli("fight", P("tampered.json"), P("b.json"))
check("1f fight時にも再検証（改ざんパッケージ拒否）", rc != 0)

# 2. 決定論
rc, o1, _ = cli("fight", P("a.json"), P("b.json"))
rc_, o2, _ = cli("fight", P("a.json"), P("b.json"))
r1, r2 = json.loads(o1), json.loads(o2)
check("2 同一入力2回で 勝敗・スコア・ログハッシュ一致",
      rc == rc_ == 0 and r1["winner"] == r2["winner"] and r1["scores"] == r2["scores"] and r1["log_hash"] == r2["log_hash"],
      f"winner={r1['winner']} scores={r1['scores']} hash={r1['log_hash'][:12]}")
check("2b --me なしで players 未作成", not os.path.exists(PL("striker")))

# 3. レート式
w = r1["winner"]
sa = 1.0 if w == "striker" else 0.0 if w == "bulwark" else 0.5
ea = 1 / (1 + 10 ** ((1500 - 1500) / 400))
da, db = 32 * (sa - ea), 32 * ((1 - sa) - (1 - ea))
d1, d2 = r1["rating"]["striker"]["delta"], r1["rating"]["bulwark"]["delta"]
check("3a Δが式通り", abs(d1 - da) < 1e-9 and abs(d2 - db) < 1e-9, f"{d1:+.3f}/{d2:+.3f}")
check("3b 勝者↑敗者↓・合計≈0", abs(d1 + d2) < 1e-9 and (w is None or (d1 > 0) == (w == "striker")))
check("3c 格上が勝つと小さく上がる", 0 < vm.elo_delta(1700, 1500, 1) < 16 < vm.elo_delta(1500, 1700, 1))
check("3d 引き分け: 格下が上がる", vm.elo_delta(1500, 1700, 0.5) > 0 > vm.elo_delta(1700, 1500, 0.5))

# 4. シード不一致
cli("make-package", "bulwark", ex("build_bulwark.json"), ex("orders_bulwark.json"), "--seed", "8", "--out", P("b8.json"))
rc, out, err = cli("fight", P("a.json"), P("b8.json"), "--me", "striker")
check("4 シード不一致はエラー", rc != 0 and "seed 不一致" in err and out == "")
check("4b エラー時に players 未更新", not os.path.exists(PL("striker")))

# 5. --me
rc, o, _ = cli("fight", P("a.json"), P("b.json"), "--me", "striker")
r = json.loads(o)
pl = load(PL("striker"))
check("5a --me で更新", rc == 0 and pl["battles"] == 1 and abs(pl["rating"] - r["rating"]["striker"]["new"]) < 1e-9
      and pl["wins"] + pl["losses"] + pl["draws"] == 1, str(pl))
check("5b 相手側 players は更新されない", not os.path.exists(PL("bulwark")))
check("5c ハッシュは --me の有無で不変", r["log_hash"] == r1["log_hash"])
rc, o, _ = cli("fight", P("a.json"), P("b.json"), "--me", "striker")
pl2 = load(PL("striker"))
check("5d 2戦目は players のレートが起点", pl2["battles"] == 2 and abs(json.loads(o)["rating"]["striker"]["old"] - pl["rating"]) < 1e-9)
check("5e status", cli("status", "striker")[0] == 0)
check("5f --me が両者外ならエラー", cli("fight", P("a.json"), P("b.json"), "--me", "nobody")[0] != 0)
rc, out, _ = cli("make-package", "striker", ex("build_striker.json"), ex("orders_striker.json"))
check("5g make-package は現在レートを反映", abs(json.loads(out)["rating"] - pl2["rating"]) < 1e-9)

print("\nALL PASS" if ok_all else "\nFAILED")
sys.exit(0 if ok_all else 1)
