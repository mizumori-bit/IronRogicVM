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

# 6. 補助装備（VM6）
import copy, math
from build import build_machine, load_equipment
from effects import booster_try_activate, effective_scan_range, repair_amount
from engine import Engine, Intent, load_config, dir_to, norm180
from orders import normalize_orders, validate_orders
cfg_, eq_ = load_config(), load_equipment()
base_sel = {"frame": "標準フレーム", "armor": "軽装甲", "engine": "標準", "weapon": "機関砲", "sensor": "標準"}
mk = lambda **kw: build_machine({**base_sel, **kw}, eq_, cfg_)["machine"]
m0 = mk(aux=[])
check("6a 追加装甲板: energy_max +15", mk(aux=["追加装甲板"])["energy_max"] == m0["energy_max"] + 15,
      f"{m0['energy_max']}->{mk(aux=['追加装甲板'])['energy_max']}")
check("6a2 aux無しの機体に aux_fx は付かない（後方互換）", "aux_fx" not in m0)
check("6b engine_version 付与（make-package）", pk.get("engine_version") == vm.ENGINE_VERSION == "0.2.0")
old = dict(load(P("a.json"))); old.pop("engine_version"); dump(old, P("old.json"))
rc, o, err = cli("fight", P("old.json"), P("b.json"))
check("6b2 旧パッケージ(フィールド無し)との対戦は警告のみで続行", rc == 0 and "engine_version 不一致" in err and "0.1.0" in err and "warnings" in json.loads(o))
rc, o, err = cli("fight", P("a.json"), P("b.json"))
check("6b3 同一バージョン同士は警告なし", rc == 0 and err == "")

class Idle:
    def on_round_start(self, *a): pass
    def decide(self, obs): return Intent()
class Boost:                       # 常にブースターを要求し、全速で進む
    def __init__(self, on=True): self.on = on
    def on_round_start(self, *a): pass
    def decide(self, obs): return Intent(target_speed=99.0, booster=self.on)
class Aimer:                       # (300,300) へ機関砲を撃ち続ける
    def on_round_start(self, *a): pass
    def decide(self, obs):
        me = obs.me
        gb = norm180(dir_to(me["x"], me["y"], 300, 300) - me["gun_direction"])
        return Intent(gun_turn_rate=gb, fire=1.0 if abs(gb) < 1.0 else 0.0)
class Scanner:
    def on_round_start(self, *a): pass
    def decide(self, obs): return Intent(radar_turn_rate=1e9)

def run_ticks(selA, selB, botA, botB, ticks, posA, posB):
    spec = lambda n, sel, pos: {"name": n, "build": sel, "initial_position": {"x": pos[0], "y": pos[1], "direction": 90}}
    cfg = copy.deepcopy(cfg_); cfg["physics"]["round_max_seconds"] = ticks / 30
    return Engine(cfg, [spec("A", selA, posA), spec("B", selB, posB)], [botA, botB], seed=1, tps=30, rounds=1).run()
evs = lambda log, t: [(r["t"], e) for r in log["ticks"] for e in r.get("ev", []) if e["type"] == t]
sel = lambda *aux, **kw: {**base_sel, **kw, "aux": list(aux)}

# 自己修復
mr = mk(aux=["自己修復ユニット"])
check("6c 自己修復の式: +0.05/tick・満タン0・残り上限でクリップ",
      abs(repair_amount(mr, 50, 0, 1.0) - 0.05) < 1e-12 and repair_amount(mr, mr["energy_max"], 0, 1.0) == 0
      and abs(repair_amount(mr, 50, 19.98, 1.0) - 0.02) < 1e-9 and repair_amount(mr, 50, 20, 1.0) == 0)
_, lg = run_ticks(sel("自己修復ユニット"), sel(), Idle(), Aimer(), 600, (300, 300), (700, 300))
rep = [e for _, e in evs(lg, "repair") if e["bot"] == 1]
check("6c2 被弾後に repair イベントが出る（毎tick 0.05）", len(rep) > 0 and all(abs(e["amount"] - 0.05) < 1e-9 for e in rep), f"n={len(rep)}")
# 上限20: 毎tick回復だけで20に達するよう、被弾し続ける長時間戦で合計を確認（20到達後は止まる）
long_cfg_sel = sel("自己修復ユニット", "追加装甲板", frame="重量フレーム", armor="重装甲", budget=999)   # 長く生き残る機体（予算は試験用に拡張）
_, lg2 = run_ticks(long_cfg_sel, sel(), Idle(), Aimer(), 3000, (300, 300), (700, 300))
tot2 = sum(e["amount"] for _, e in evs(lg2, "repair") if e["bot"] == 1)
check("6c3 1ラウンド総回復が上限20に達して止まる", abs(tot2 - 20.0) < 1e-3, f"total={tot2:.3f}")

# ブースター
selB = sel("ブースター")
mb = mk(aux=["ブースター"])
check("6d energy<1 は発動しない／1ちょうどは発動", booster_try_activate(mb, {"left": 0.0, "cd": 0.0}, 0.9) is None
      and booster_try_activate(mb, {"left": 0.0, "cd": 0.0}, 1.0) == 1.0)
_, lb = run_ticks(selB, sel(), Boost(True), Idle(), 500, (100, 100), (1100, 700))
on, off = [t for t, _ in evs(lb, "booster_on")], [t for t, _ in evs(lb, "booster_off")]
check("6d2 発動イベントが記録され持続60tick", len(on) >= 1 and len(off) >= 1 and off[0] - on[0] + 1 == 60, f"on={on} off={off}")
check("6d3 終了後300tickは再発動せず、明けた次のtickで再発動", len(on) >= 2 and on[1] - off[0] == 301, f"on={on} off={off}")
e1 = next(b for b in lb["ticks"][0]["b"] if b["i"] == 1)["e"]
check("6d4 発動コストで energy -1", abs(e1 - (mb["energy_max"] - 1)) < 0.06, f"e={e1}")
def peak(log):
    pos = [next(b for b in r["b"] if b["i"] == 1) for r in log["ticks"]]
    return max(math.hypot(pos[k+1]["x"] - pos[k]["x"], pos[k+1]["y"] - pos[k]["y"]) for k in range(len(pos) - 1))
_, lbn = run_ticks(selB, sel(), Boost(False), Idle(), 80, (100, 100), (1100, 700))
_, lbb = run_ticks(selB, sel(), Boost(True), Idle(), 80, (100, 100), (1100, 700))
check("6d5 作動中の最高速度×1.5", abs(peak(lbb) / peak(lbn) - 1.5) < 0.01, f"{peak(lbn):.2f}->{peak(lbb):.2f}")
o_old = load(ex("orders_striker.json")); o_old.pop("aux", None)
check("6d6 既存orders（auxキー無し）は既定 both で補完", normalize_orders(o_old)["aux"]["booster"] == "both")
o_bad = copy.deepcopy(o_old); o_bad["aux"] = {"booster": "always"}
o_off = copy.deepcopy(o_old); o_off["aux"] = {"booster": "off"}
check("6d7 不正なbooster値は拒否、offは受理", not validate_orders(o_bad)[0] and validate_orders(o_off)[0])

# ジャマー
mj = mk(aux=["ジャマー"])
rs = {n: effective_scan_range(mk(sensor=n, aux=[]), mj) for n in ("簡易", "標準", "高性能")}
check("6e ジャマー: 簡易/標準×0.8・高性能×0.9",
      abs(rs["簡易"] - 320) < 1e-9 and abs(rs["標準"] - 480) < 1e-9 and abs(rs["高性能"] - 900) < 1e-9, str(rs))
check("6e2 ジャマー無し相手には減衰しない", effective_scan_range(mk(aux=[]), m0) == 600)
scans = lambda res: res["rounds"][0]["scan_ticks"][0]
r_j, _ = run_ticks(sel(), sel("ジャマー"), Scanner(), Idle(), 90, (300, 300), (800, 300))   # 距離500 > 480
r_n, _ = run_ticks(sel(), sel(), Scanner(), Idle(), 90, (300, 300), (800, 300))             # 距離500 < 600
r_c, _ = run_ticks(sel(), sel("ジャマー"), Scanner(), Idle(), 90, (300, 300), (650, 300))   # 距離350 < 480
check("6e3 実戦: 距離500はジャマー相手を捕捉できず、無し相手は捕捉でき、距離350なら捕捉できる",
      scans(r_j) == 0 and scans(r_n) > 0 and scans(r_c) > 0, f"{scans(r_j)}/{scans(r_n)}/{scans(r_c)}")

# センサー3種（VM7）
mw, mt, mp = mk(sensor="広域", aux=[]), mk(sensor="追尾特化", aux=[]), mk(sensor="受動", aux=[])
check("7a 受動センサーは scan_arc_free、既存センサーは False",
      mp["scan_arc_free"] is True and m0["scan_arc_free"] is False and mw["scan_arc_free"] is False)
check("7b 広域/追尾特化の scan_range が effective_scan_range に反映",
      effective_scan_range(mw, m0) == 850 and effective_scan_range(mt, m0) == 450 and effective_scan_range(mp, m0) == 500)
check("7c ジャマーは受動センサーを減衰しない（広域は×0.8、追尾特化は×0.85）",
      effective_scan_range(mp, mj) == 500 and abs(effective_scan_range(mw, mj) - 680) < 1e-9 and abs(effective_scan_range(mt, mj) - 382.5) < 1e-9)
class Still:                       # レーダーを動かさない（掃引なし）
    def on_round_start(self, *a): pass
    def decide(self, obs): return Intent()
# A は (600,300) で B が背後(300,300)。レーダーは動かさないので掃引では捕捉できない
r_p, _ = run_ticks(sel(sensor="受動"), sel(), Still(), Idle(), 60, (600, 300), (300, 300))
r_s, _ = run_ticks(sel(), sel(), Still(), Idle(), 60, (600, 300), (300, 300))
r_po, _ = run_ticks(sel(sensor="受動"), sel(), Still(), Idle(), 60, (900, 300), (300, 300))  # 距離600 > 500
check("7d 受動は掃引なしでも距離内なら検出／標準は検出しない／距離外は検出しない",
      scans(r_p) > 0 and scans(r_s) == 0 and scans(r_po) == 0, f"{scans(r_p)}/{scans(r_s)}/{scans(r_po)}")
# 真後ろ: 敵はレーダー方向の反対側
class Back:
    def on_round_start(self, *a): pass
    def decide(self, obs): return Intent(radar_turn_rate=0.0)
r_b, _ = run_ticks(sel(sensor="受動"), sel(), Back(), Idle(), 60, (600, 300), (300, 300))
check("7e 受動センサーは敵が背後でも距離内なら検出", scans(r_b) > 0, str(scans(r_b)))
check("7f 既存センサーの検出は従来どおり（標準は走査で距離500を捕捉）", scans(r_n) > 0 and scans(r_j) == 0)

print("\nALL PASS" if ok_all else "\nFAILED")
sys.exit(0 if ok_all else 1)
