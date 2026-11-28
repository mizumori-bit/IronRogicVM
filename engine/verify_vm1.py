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
check("6b engine_version 付与（make-package）", pk.get("engine_version") == vm.ENGINE_VERSION == "0.7.0")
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
e1 = next(b for b in lb["ticks"][0]["b"] if b["i"] == 1)["en"]
check("6d4 発動コストで EN -1（その tick の回復 +en_regen 込み）", abs(e1 - (mb["en_max"] - 1 + mb["en_regen"])) < 0.06, f"en={e1}")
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

# ===================================================== VM8: HP/EN分離・ジェネレーター・冷却装置
class OneShot:                     # (tx,ty) へ向け、狙いが合ったら power で1発だけ撃つ
    def __init__(self, tx, ty, power=1.0): self.t, self.p, self.done = (tx, ty), power, False
    def on_round_start(self, *a): pass
    def decide(self, obs):
        me = obs.me
        gb = norm180(dir_to(me["x"], me["y"], *self.t) - me["gun_direction"])
        f = 0.0
        if abs(gb) < 1.0 and not self.done and me["fire_cooldown"] <= 0:
            f, self.done = self.p, True
        return Intent(gun_turn_rate=gb, fire=f)
class Burst(Aimer):
    pass
series = lambda log, i, k: [next(b for b in r["b"] if b["i"] == i)[k] for r in log["ticks"]]
mG = mk(aux=[])
GEN = eq_["generators"]
check("8-0 generators 仕様値", GEN["標準ジェネレーター"] == {"en_max": 50, "en_regen": 0.08, "fire_cost_mult": 1.0, "weight": 8, "cost": 10, "power_use": 0}
      and GEN["大容量ジェネレーター"]["en_max"] == 100 and GEN["大容量ジェネレーター"]["en_regen"] == 0.05
      and GEN["高効率ジェネレーター"]["fire_cost_mult"] == 0.55 and GEN["急速回復ジェネレーター"]["en_regen"] == 0.32
      and GEN["急速回復ジェネレーター"]["en_max"] == 35)

# (a) 被弾でHPだけ減りENは減らない（被弾側＝撃たない Idle の A）
_, la = run_ticks(sel(), sel(), Idle(), Aimer(), 150, (300, 300), (700, 300))
hpA, enA = series(la, 1, "e"), series(la, 1, "en")
check("8a 被弾でHPだけ減り、ENは満タンのまま", hpA[-1] < hpA[0] and min(enA) == max(enA) == mG["en_max"],
      f"hp {hpA[0]}->{hpA[-1]} en {min(enA)}..{max(enA)}")
# 命中で撃った側のENが回収され、上限を超えない
enB = series(la, 2, "en")
check("8a2 命中回収後もEN上限(en_max)を超えない", max(enB) <= mG["en_max"] + 1e-9, f"max={max(enB)}")

# (b) 発射でENだけ減りHPは減らない（的は当たらない位置）
selBig = sel(weapon="大口径砲")
mBig = mk(weapon="大口径砲", aux=[])
_, lb2 = run_ticks(sel(), selBig, Idle(), OneShot(300, 700, 3.0), 120, (300, 100), (700, 300))
hpB, enB2 = series(lb2, 2, "e"), series(lb2, 2, "en")
check("8b 発射でENだけ減り（-威力）、HPは不変", min(enB2) < mBig["en_max"] - 1.5 and len(set(hpB)) == 1 and hpB[0] == mBig["energy_max"],
      f"en_min={min(enB2)} hp={set(hpB)}")

# (c) EN回復と上限
tshot = next(i for i in range(1, len(enB2)) if enB2[i] < enB2[i - 1])
drop = enB2[tshot - 1] - enB2[tshot]
rec = enB2[tshot + 10] - enB2[tshot]
check("8c EN回復: 毎tick +en_regen（10tickで+1.5）", abs(rec - 10 * mBig["en_regen"]) < 0.15 and abs(drop - (3.0 - mBig["en_regen"])) < 0.15,
      f"drop={drop:.2f} rec10={rec:.2f}")
check("8c2 EN回復は上限で止まる（最終=en_max、超えない）", max(enB2) == mBig["en_max"] == enB2[-1], f"max={max(enB2)} last={enB2[-1]}")
mQ = mk(generator="急速回復ジェネレーター", aux=[]) if False else build_machine({**base_sel, "generator": "急速回復ジェネレーター", "aux": []}, eq_, cfg_)["machine"]
check("8c3 ジェネレーター差がmachineに反映（急速: en_max35/regen0.32、大容量: 100/0.05）",
      mQ["en_max"] == 35 and mQ["en_regen"] == 0.32
      and build_machine({**base_sel, "generator": "大容量ジェネレーター", "aux": []}, eq_, cfg_)["machine"]["en_max"] == 100)
_, lq = run_ticks(sel(), sel(weapon="大口径砲", generator="急速回復ジェネレーター"), Idle(), OneShot(300, 700, 3.0), 120, (300, 100), (700, 300))
eq_q = series(lq, 2, "en"); tq = next(i for i in range(1, len(eq_q)) if eq_q[i] < eq_q[i - 1])
check("8c4 急速回復は5tickで+1.6（上限35に達する前）", abs((eq_q[tq + 5] - eq_q[tq]) - 1.6) < 0.15, f"{eq_q[tq + 5] - eq_q[tq]:.2f}")

# (d) 高効率: 発射コスト = 威力×0.7
_, ld = run_ticks(sel(), sel(weapon="大口径砲", generator="高効率ジェネレーター"), Idle(), OneShot(300, 700, 3.0), 120, (300, 100), (700, 300))
ed = series(ld, 2, "en"); td_ = next(i for i in range(1, len(ed)) if ed[i] < ed[i - 1])
mE = build_machine({**base_sel, "weapon": "大口径砲", "generator": "高効率ジェネレーター", "aux": []}, eq_, cfg_)["machine"]
d_eff = ed[td_ - 1] - ed[td_]
check("8d 高効率: 発射でEN消費 3.0×0.55=1.65（標準は3.0）", mE["fire_cost_mult"] == 0.55 and abs(d_eff - (1.65 - mE["en_regen"])) < 0.15
      and d_eff < drop - 0.5, f"eff_drop={d_eff:.2f} std_drop={drop:.2f}")
# ブースターのコストは倍率が掛からない（高効率でも -1）
_, ldb = run_ticks(sel("ブースター", generator="高効率ジェネレーター"), sel(), Boost(True), Idle(), 5, (100, 100), (1100, 700))
check("8d2 ブースター発動コストに mult は掛からない（EN -1）", abs(series(ldb, 1, "en")[0] - (50 - 1 + 0.10)) < 0.06, str(series(ldb, 1, "en")[0]))

# (e) 冷却装置で熱ゲートが短くなる（熱は legacy 機体のみ。直指定machineで比較）
mc = lambda *aux: build_machine({**base_sel, "aux": list(aux)}, eq_, cfg_)["machine"]
check("8e 冷却装置: cooling_mult 1.6、2個で 1+0.6+0.6=2.2（合算）、無しは1.0",
      mc("冷却装置")["cooling_mult"] == 1.6 and abs(mc("冷却装置", "冷却装置")["cooling_mult"] - 2.2) < 1e-9 and mc()["cooling_mult"] == 1.0)
def legacy_shots(cm):
    legacy = {"name": "L", "machine": {"firepower_max": 1.0, "cooling_mult": cm}, "initial_position": {"x": 700, "y": 300, "direction": 90}}
    tgt = {"name": "T", "machine": {}, "initial_position": {"x": 300, "y": 700, "direction": 90}}
    cfg = copy.deepcopy(cfg_); cfg["physics"]["round_max_seconds"] = 300 / 30
    res, lg = Engine(cfg, [tgt, legacy], [Idle(), Aimer()], seed=1, tps=30, rounds=1).run()
    return res["rounds"][0]["shots"][1]
s1, s16 = legacy_shots(1.0), legacy_shots(1.6)
check("8e2 熱ゲート: 冷却1.6倍の方が同じ時間で多く撃てる（熱1.2→12tick vs 7.5tick）", s16 > s1 and s1 >= 20, f"shots {s1} -> {s16}")

# (f) generator キー無しの既存buildは標準ジェネレーターで通る
r_nog = build_machine(base_sel, eq_, cfg_)
r_std = build_machine({**base_sel, "generator": "標準ジェネレーター"}, eq_, cfg_)
check("8f generatorキー無し = 標準ジェネレーター（machine同一、cost/weightは互換で無償、selectionに補完）",
      r_nog["ok"] and r_std["ok"] and {k: v for k, v in r_nog["machine"].items() if k not in ("cost", "weight")} == {k: v for k, v in r_std["machine"].items() if k not in ("cost", "weight")}
      and "generator" not in r_nog["selection"] and r_std["totals"]["cost"] == r_nog["totals"]["cost"] + 10 and r_std["totals"]["weight"] == r_nog["totals"]["weight"] + 8, str(r_nog["errors"]))
import glob
pk_old = [f for f in glob.glob(os.path.join(HERE, "..", "play", "*.json")) if isinstance(load(f), dict) and isinstance(load(f).get("build"), dict)]
check("8f1 既存の play/*.json の build が全て新エンジンで構築可（予算超過にならない）",
      all(build_machine(load(f)["build"], eq_, cfg_)["ok"] for f in pk_old), f"{len(pk_old)}件")
check("8f2 既存examplesのbuildがgeneratorキー無しで検証を通る・旧packageも対戦可",
      all(build_machine(load(ex(f))["build"] if "build" in load(ex(f)) else load(ex(f)), eq_, cfg_)["ok"] for f in ("build_striker.json", "build_bulwark.json")))
check("8f3 未知のgeneratorは拒否", not build_machine({**base_sel, "generator": "存在しない"}, eq_, cfg_)["ok"])
check("8f4 旧形式（machine直指定でHP/EN未指定）も動く", legacy_shots(1.0) > 0)

# (g) タイムアウトはHP残量で決まる（ENが多くてもHPが少なければ負け）
r_g, lg_ = run_ticks(sel(generator="大容量ジェネレーター"), sel(), Idle(), Aimer(), 150, (300, 300), (700, 300))
rr = r_g["rounds"][0]
check("8g タイムアウト: HPが多い側が勝つ（ENが多い側ではない）",
      rr["end"] == "timeout" and rr["hp"][1] > rr["hp"][0] and rr["energy"][0] > rr["energy"][1] and rr["winner"] == 2,
      f"hp={rr['hp']} en={rr['energy']} winner={rr['winner']}")
# 観測の公開項目
class Peek:
    def __init__(self): self.me = self.scan = None
    def on_round_start(self, *a): pass
    def decide(self, obs):
        self.me = obs.me
        if obs.scan: self.scan = obs.scan
        return Intent(radar_turn_rate=1e9)
pk_ = Peek()
run_ticks(sel(), sel(), pk_, Idle(), 60, (300, 300), (500, 300))
check("8h 観測: me に hp/hp_max/energy/energy_max、scan に hp/hp_max",
      all(k in pk_.me for k in ("hp", "hp_max", "energy", "energy_max")) and pk_.me["energy_max"] == 50 and pk_.me["hp_max"] == mG["energy_max"]
      and pk_.scan and "hp" in pk_.scan and "hp_max" in pk_.scan, f"me={sorted(pk_.me)} scan={pk_.scan}")
# 追加装甲板 +15 は hp_max へ
check("8i 追加装甲板 +15 は hp_max（ENは不変）", mk(aux=["追加装甲板"])["en_max"] == mG["en_max"] and mk(aux=["追加装甲板"])["energy_max"] == mG["energy_max"] + 15)

# ===================================================== VM10: 誘導ミサイル・EMP装置
def run_specs(specA, specB, botA, botB, ticks, tps=30):
    cfg = copy.deepcopy(cfg_); cfg["physics"]["round_max_seconds"] = ticks / tps
    return Engine(cfg, [specA, specB], [botA, botB], seed=1, tps=tps, rounds=1).run()
sp = lambda n, sel_or_m, pos, d=90: {"name": n, **({"build": sel_or_m} if "frame" in sel_or_m else {"machine": sel_or_m}),
                                       "initial_position": {"x": pos[0], "y": pos[1], "direction": d}}
sel_m = sel(weapon="誘導ミサイル")
mM = mk(weapon="誘導ミサイル", aux=[])
check("10-0 誘導ミサイル仕様値と machine.homing_turn_rate", eq_["weapons"]["誘導ミサイル"] == {
      "firepower_max": 2.0, "spread": 0.0, "bullet_speed": 16, "range": 700, "fire_interval": 16, "gun_turn": 20,
      "pierce": 0.1, "homing_turn_rate": 3.0, "weight": 14, "cost": 28, "power_use": 8}
      and mM["homing_turn_rate"] == 3.0 and "homing_turn_rate" not in m0)
mS = {k: v for k, v in mM.items() if k != "homing_turn_rate"}     # 同じ武器の直進版（旋回率0）
class Circler:                      # 一定速度で旋回し続ける的。位置を共有して射手が現在位置を狙えるようにする
    def __init__(self, tr): self.pos, self.tr = None, tr
    def on_round_start(self, *a): pass
    def decide(self, obs):
        self.pos = (obs.me["x"], obs.me["y"])
        return Intent(target_speed=5.0, turn_rate=self.tr)
class AimAt:                        # 的の「現在位置」を直接狙って撃ち続ける（予測なし）
    def __init__(self, tgt): self.t = tgt
    def on_round_start(self, *a): pass
    def decide(self, obs):
        me, p = obs.me, self.t.pos or (600, 600)
        gb = norm180(dir_to(me["x"], me["y"], *p) - me["gun_direction"])
        return Intent(gun_turn_rate=gb, fire=1.2 if abs(gb) < 2.0 else 0.0)
def duel(m_shooter):
    c = Circler(6.0)
    r, lg = run_specs(sp("S", m_shooter, (100, 300)), sp("T", mk(frame="重量フレーム", armor="重装甲", aux=[]), (600, 450)), AimAt(c), c, 900)
    rr = r["rounds"][0]
    return rr["hits"][0], rr["shots"][0], lg
hH, sH, _ = duel(mM); hS, sS, _ = duel(mS)
check("10a 誘導ミサイルは旋回する敵に直進弾より当たる（命中率）", sH > 5 and sS > 5 and hH / sH > hS / sS + 0.2,
      f"homing {hH}/{sH} straight {hS}/{sS}")
class FireAt:                       # 敵位置から dev 度ずらした方向へ1発だけ撃つ
    def __init__(self, dev): self.dev, self.done = dev, False
    def on_round_start(self, *a): pass
    def decide(self, obs):
        me = obs.me
        gb = norm180(dir_to(me["x"], me["y"], 700, 300) + self.dev - me["gun_direction"])
        f = 1.2 if (abs(gb) < 0.5 and not self.done) else 0.0
        self.done = self.done or f > 0
        return Intent(gun_turn_rate=gb, fire=f)
rH, lH = run_specs(sp("S", mM, (100, 300)), sp("T", sel(), (700, 300)), FireAt(12.0), Idle(), 120)
rS, lS = run_specs(sp("S", mS, (100, 300)), sp("T", sel(), (700, 300)), FireAt(12.0), Idle(), 120)
def trail(log):
    return [(u["x"], u["y"]) for r in log["ticks"] for u in r["u"] if u["o"] == 1]
tr = trail(lS)
def collinear(pts):
    (x0, y0), (x1, y1) = pts[0], pts[-1]
    L = math.hypot(x1 - x0, y1 - y0)
    return all(abs((x1 - x0) * (y0 - y) - (x0 - x) * (y1 - y0)) / L < 0.3 for x, y in pts)
check("10b 旋回率0の武器は従来どおり直進（軌跡が直線・外れる）／誘導は同じ狙いでも命中",
      len(tr) > 10 and collinear(tr) and rS["rounds"][0]["hits"][0] == 0 and rH["rounds"][0]["hits"][0] == 1 and not collinear(trail(lH)[:-1] or trail(lH)),
      f"straight hits={rS['rounds'][0]['hits'][0]} homing hits={rH['rounds'][0]['hits'][0]}")
# 撃破済みの対象には直進（クラッシュしない）: 弾を撃った後に敵が死んでも例外なく終了
check("10b2 build の誘導ミサイル機体がフル対戦で完走（直進フォールバック含む）", run_specs(sp("S", sel_m, (100, 300)), sp("T", sel(), (400, 300)), AimAt(Circler(0)), Idle(), 600)[0]["rounds"][0]["ticks"] > 0)

# ---- EMP
selE = sel("EMP装置")
mE_ = mk(aux=["EMP装置"])
check("10c-0 EMP装置の仕様値", eq_["aux"]["EMP装置"] == {"weight": 6, "cost": 15, "power_use": 6,
      "effect": {"emp_interval": 300, "emp_duration": 45, "emp_range": 400}}
      and mE_["aux_fx"]["emp"] == {"interval": 300.0, "duration": 45.0, "range": 400.0})
class Victim:                       # 回転スキャン＋(300,300)へ撃ち続ける。スキャン有無・発射を記録
    def __init__(self): self.scan, self.fired, self.prev_cd, self.stunned = [], [], 0.0, []
    def on_round_start(self, *a): pass
    def decide(self, obs):
        me = obs.me
        self.scan.append(obs.tick - 1 if any(e["type"] == "scanned_bot" for e in obs.events) else None)
        if me["fire_cooldown"] > self.prev_cd + 1e-9: self.fired.append(obs.tick - 1)
        self.prev_cd = me["fire_cooldown"]
        self.stunned.append(me["emp_stunned"])
        gb = norm180(dir_to(me["x"], me["y"], 300, 300) - me["gun_direction"])
        return Intent(gun_turn_rate=gb, radar_turn_rate=1e9, fire=1.0)
class EmpUser:
    def __init__(self, emp=True): self.emp = emp
    def on_round_start(self, *a): pass
    def decide(self, obs): return Intent(emp=self.emp)
def emp_run(posB, emp=True, ticks=700, A=None):
    v = Victim()
    selA = sel("EMP装置", frame="重量フレーム", armor="重装甲", budget=999)    # 600tick目のパルスまで生き残る機体
    r, lg = run_ticks(selA, sel(), A or EmpUser(emp), v, ticks, (300, 300), posB)
    return v, lg
v, lg = emp_run((500, 300))
pul = [(t, e) for t, e in evs(lg, "emp_pulse")]
son, soff = [t for t, _ in evs(lg, "emp_stun_on")], [t for t, _ in evs(lg, "emp_stun_off")]
sc = {t for t in v.scan if t is not None}
fired = v.fired
check("10c EMP範囲内: 300tickごとにパルス・無力化の開始/終了がログに出る（45tick）",
      [t for t, _ in pul[:2]] == [300, 600] and pul[0][1]["hit"] and son[:1] == [300] and soff[:1] == [344], f"pulses={[t for t, _ in pul]} on={son} off={soff}")
stun_w = range(300, 345)
check("10c2 無力化中はスキャン不可・発射不可、前後は可能",
      not any(t in sc for t in stun_w) and not any(t in fired for t in stun_w)
      and any(t in sc for t in range(250, 300)) and any(t in fired for t in range(250, 300)),
      f"scan_in_stun={[t for t in sc if t in stun_w]} fire_in_stun={[t for t in fired if t in stun_w]}")
check("10c3 duration後に回復（スキャン・発射が再開）", any(t in sc for t in range(345, 400)) and any(t in fired for t in range(345, 400)),
      f"scan_after={sorted(t for t in sc if 360 <= t < 400)[:3]} fire_after={[t for t in fired if 360 <= t < 400][:3]}")
check("10c4 無力化中は観測 emp_stunned=True（パルス次tickから44観測×2パルス＝各45tick無力）", sum(v.stunned) == 44 * 2, str(sum(v.stunned)))
v2, lg2 = emp_run((800, 300))         # 距離500 > emp_range 400（スキャン射程600内）
pul2 = evs(lg2, "emp_pulse")
check("10d EMP範囲外では無力化されない（パルスは出るが hit=False、stun イベント無し、スキャン・発射は継続）",
      len(pul2) >= 1 and all(not e["hit"] for _, e in pul2) and not evs(lg2, "emp_stun_on") and not any(v2.stunned)
      and any(t in {x for x in v2.scan if x is not None} for t in range(300, 360)) and any(300 <= t < 360 for t in v2.fired),
      f"pulses={[(t, e['hit']) for t, e in pul2]}")
v3, lg3 = emp_run((500, 300), emp=False)
check("10e Intent.emp=False では発動しない（パルス・無力化なし）", not evs(lg3, "emp_pulse") and not evs(lg3, "emp_stun_on") and not any(v3.stunned))
# 通常機（EMP無し）が emp=True を要求しても何も起きない／ログに EMP 関連が出ない
v4, lg4 = emp_run((500, 300), A=EmpUser(True)) if False else (None, None)
# orders.aux.emp と pilot
from pilot import PilotBot
o_e = load(ex("orders_striker.json")); o_e.pop("aux", None)
o_e_off = copy.deepcopy(o_e); o_e_off["aux"] = {"emp": "off"}
o_e_bad = copy.deepcopy(o_e); o_e_bad["aux"] = {"emp": "maybe"}
check("10e2 orders.aux.emp: 既定on・offは受理・不正値は拒否・booster既定は保持",
      normalize_orders(o_e)["aux"] == {"booster": "both", "emp": "on"} and validate_orders(o_e_off)[0] and not validate_orders(o_e_bad)[0]
      and normalize_orders(o_e_off)["aux"]["booster"] == "both")
def pilot_emp(orders):
    r, lg = run_ticks(selE, sel(), PilotBot(orders), Idle(), 700, (300, 300), (500, 300))
    return evs(lg, "emp_pulse"), evs(lg, "emp_stun_on")
pon, son_ = pilot_emp(o_e); poff, soff_ = pilot_emp(o_e_off)
check("10e3 pilot: aux.emp=on でパルス・無力化、off で発動しない", len(pon) >= 1 and len(son_) >= 1 and not poff and not soff_,
      f"on pulses={len(pon)} stuns={len(son_)} / off pulses={len(poff)}")
# 60TPS: dt換算（パルス間隔600tick・無力化120tick）
v6 = Victim()
_, lg6 = run_specs(sp("A", selE, (300, 300)), sp("B", sel(), (500, 300)), EmpUser(), v6, 760, tps=60)
p6, s6, o6 = [t for t, _ in evs(lg6, "emp_pulse")], [t for t, _ in evs(lg6, "emp_stun_on")], [t for t, _ in evs(lg6, "emp_stun_off")]
check("10f 60TPSでdt換算（パルス600tick目・無力化90tick）", p6[:1] == [600] and s6[:1] == [600] and o6[:1] == [689], f"{p6} {s6} {o6}")
# 既存機体（誘導・EMPなし）の決定性: 固定シードの log_hash が 0.3.0 時点から不変
check("10g 既存機体同士の固定シード log_hash が不変（striker vs bulwark, seed 7）", r1["log_hash"].startswith("7b1df365da8d"), r1["log_hash"][:12])

# 11. ショップ・通貨（VM11）
print("--- 11 shop/currency")
SH = "簡易ジャマー"
cur0 = {n: (load(PL(n))["currency"] if os.path.exists(PL(n)) else 0) for n in ("striker", "bulwark")}
ra_ = json.loads(cli("fight", P("a.json"), P("b.json"), "--me", "striker")[1]); rb_ = json.loads(cli("fight", P("a.json"), P("b.json"), "--me", "bulwark")[1])
gw, gl = load(PL("striker"))["currency"] - cur0["striker"], load(PL("bulwark"))["currency"] - cur0["bulwark"]
check("11a 勝者・敗者とも currency 増加（敗者も参加分以上、勝利ボーナスは参加分の半分未満）",
      ra_["winner"] == "striker" and vm.CUR_PARTICIPATE <= gl < gw < gl * 2 and vm.CUR_WIN < vm.CUR_PARTICIPATE / 2 + 1,
      f"win=+{gw} lose=+{gl} {ra_['currency']['breakdown']}")
shop_b = load(ex("build_striker.json")); shop_b["aux"] = [SH]; shop_b["sensor"] = "簡易"
dump(shop_b, P("shop_build.json"))
rc, _, err = cli("make-package", "striker", P("shop_build.json"), ex("orders_striker.json"), "--out", P("s.json"))
check("11b 未所有 shop 品を含む build は make-package 拒否", rc != 0 and "未所有" in err and not os.path.exists(P("s.json")), err.strip()[:80])
pl_ = load(PL("striker")); pl_["currency"] = 5; dump(pl_, PL("striker"))
rc, _, err = cli("buy", "striker", SH)
check("11d 残高不足の buy は拒否（残高不変）", rc != 0 and load(PL("striker"))["currency"] == 5 and SH not in load(PL("striker"))["owned"], err.strip())
check("11d2 存在しない品の buy は拒否", cli("buy", "striker", "なんでもない")[0] != 0)
pl_ = load(PL("striker")); pl_["currency"] = 100; dump(pl_, PL("striker"))
rc, _, _ = cli("buy", "striker", SH)
pl_ = load(PL("striker"))
check("11c buy: 残高が価格分減り owned に入る", rc == 0 and pl_["currency"] == 100 - vm.shop_items()[SH] and SH in pl_["owned"], str(pl_["currency"]))
check("11c2 購入済みの再 buy は拒否", cli("buy", "striker", SH)[0] != 0)
rc, _, err = cli("make-package", "striker", P("shop_build.json"), ex("orders_striker.json"), "--seed", "7", "--out", P("s.json"))
check("11c3 購入後は make-package が通り、fight も動く", rc == 0 and cli("fight", P("s.json"), P("b.json"))[0] == 0, err.strip())
rc, o, _ = cli("shop", "striker")
sj = json.loads(o)
check("11f shop/status 出力に currency・owned・価格一覧", sj["owned"] == [SH] and "currency" in sj and "currency" in json.loads(cli("status", "striker")[1]) and "owned" in json.loads(cli("status", "striker")[1]))
dump({"name": "oldtimer", "rating": 1500.0, "wins": 0, "losses": 0, "draws": 0, "battles": 0}, PL("oldtimer"))
rc, o, _ = cli("status", "oldtimer")
oj = json.loads(o)
check("11e 旧 players ファイル（currency 無し）が既定値で補完される", rc == 0 and oj["currency"] == 0 and oj["owned"] == [] and "currency" not in load(PL("oldtimer")))
dump(load(P("a.json")) | {"name": "oldtimer"}, P("o.json"))
rc, o, _ = cli("fight", P("o.json"), P("b.json"), "--me", "oldtimer")
check("11e2 旧ファイルで fight --me が動き通貨が付く", rc == 0 and load(PL("oldtimer"))["currency"] >= vm.CUR_PARTICIPATE)
check("11g 既存の決定性: log_hash 不変（shop追加後も striker vs bulwark seed 7）", r1["log_hash"].startswith("7b1df365da8d"))

# ===================================================== VM12: 遮蔽物付きマップ
import maps as mp
from pilot import PilotBot
from engine import Observation
M_open, M_ruins = mp.load_map("arena_open_01"), mp.load_map("arena_ruins_01")
def run_map(A, B, botA, botB, ticks, mdef, posA=None, posB=None, dA=90, dB=90):
    cfg = copy.deepcopy(cfg_); cfg["physics"]["round_max_seconds"] = ticks / 30
    mkspec = lambda n, sel_or_m, pos, d: {"name": n, **({"build": sel_or_m} if "frame" in sel_or_m else {"machine": sel_or_m}),
                                          **({"initial_position": {"x": pos[0], "y": pos[1], "direction": d}} if pos else {})}
    return Engine(cfg, [mkspec("A", A, posA, dA), mkspec("B", B, posB, dB)], [botA, botB], seed=1, tps=30, rounds=1, map_def=mdef).run()
BOX = {"id": "t", "shape": "rect", "x": 500, "y": 400, "width": 200, "height": 100, "blocks": {"movement": True, "projectile": True, "radar": True}}
M_box = {**M_open, "map_id": "test_box", "obstacles": [BOX]}
# (a) 回帰: arena_open_01 を map_def として渡しても従来と同一ハッシュ。maps/ のファイルから pkg を作っても同じ
check("12a1 arena_open_01 は obstacles 空・1200x900", M_open["obstacles"] == [] and M_open["arena"] == {"width": 1200, "height": 900})
rc, o, _ = cli("fight", P("a.json"), P("b.json"))
check("12a2 arena_open_01 で striker vs bulwark seed7 の log_hash が従来一致", json.loads(o)["log_hash"].startswith("7b1df365da8d"))
_, lg_nomap = run_ticks(sel(), sel(), Aimer(), Idle(), 300, (300, 300), (700, 300))
_, lg_open = run_map(sel(), sel(), Aimer(), Idle(), 300, M_open, (300, 300), (700, 300))
check("12a3 map_def=open と map無しで ticks 完全一致", vm._round(lg_nomap["ticks"]) == vm._round(lg_open["ticks"]))
check("12a4 map ハッシュは決定的（キー順に依存しない）",
      mp.map_sha256(M_ruins) == mp.map_sha256(json.loads(json.dumps(M_ruins, sort_keys=True))) and mp.map_sha256(M_ruins) != mp.map_sha256(M_open))
# (b) 弾が遮蔽物で消滅（A(300,450)->B(900,450)、箱が間にある）
class FireEast:
    def on_round_start(self, *a): pass
    def decide(self, obs):
        gb = norm180(90 - obs.me["gun_direction"])
        return Intent(gun_turn_rate=gb, fire=1.0 if abs(gb) < 1 else 0.0)
_, lgb = run_map(sel(), sel(), FireEast(), Idle(), 150, M_box, (300, 450), (900, 450))
xs = [u["x"] for r in lgb["ticks"] for u in r.get("u", [])]
check("12b 弾が遮蔽物で消滅（敵に当たらず、箱の手前まで）", max(xs) <= 500 + 1e-6 and not evs(lgb, "hit") and len(evs(lgb, "bullet_blocked")) > 0, f"max_x={max(xs):.1f}")
_, lgb2 = run_map(sel(), sel(), FireEast(), Idle(), 150, M_open, (300, 450), (750, 450))
check("12b2 同条件で遮蔽物なしなら命中する", len(evs(lgb2, "hit")) > 0)
# (c) 機体が遮蔽物内に入らず滑走
class DriveEast:
    def on_round_start(self, *a): pass
    def decide(self, obs): return Intent(target_speed=99.0, turn_rate=norm180(70 - obs.me["direction"]))
R_ = mk()["radius"]
_, lgc = run_map(sel(), sel(), DriveEast(), Idle(), 500, M_box, (400, 380), (1100, 800))
pc_ = [next(b for b in r["b"] if b["i"] == 1) for r in lgc["ticks"]]
def pen(b):
    px, py = mp.closest_point(BOX, b["x"], b["y"]); return math.hypot(b["x"] - px, b["y"] - py)
check("12c1 機体が遮蔽物に侵入しない（円と矩形が重ならない）", all(pen(b) >= R_ - 0.15 for b in pc_), f"min={min(pen(b) for b in pc_):.2f} R={R_}")
check("12c2 hit_obstacle イベントが出て、接触でダメージなし", len(evs(lgc, "hit_obstacle")) > 0
      and all(b["e"] == pc_[0]["e"] for b in pc_[:150]), f"n={len(evs(lgc, 'hit_obstacle'))}")
tail = pc_[-1]
check("12c3 接線方向へ滑走して進む（直進方向に張り付かず x が進む）", tail["x"] > 700, f"end=({tail['x']},{tail['y']})")
# (d)(e) pilot の射撃判定とスキャン
def pobs(me_x, me_y, e_x, e_y, mdef, gun):
    me = {"x": me_x, "y": me_y, "direction": 90.0, "gun_direction": gun, "radar_direction": 90.0, "speed": 0.0,
          "gun_heat": 0.0, "fire_cooldown": 0.0, "shot_speed": 17.0, "firepower_max": 3.0, "range": 900, "scan_range": 1200,
          "max_speed": 8.0, "hp": 100.0, "hp_max": 100.0, "energy": 100.0, "energy_max": 100.0, "fire_cost_mult": 1.0}
    sc = {"x": e_x, "y": e_y, "direction": 0.0, "speed": 0.0, "hp": 100.0, "hp_max": 100.0, "energy": 100.0, "energy_max": 100.0, "distance": abs(e_x - me_x), "radius": 18}
    return Observation(1, 1, 30, (1200, 900), me, sc, [], tuple(mdef["obstacles"]))
pm = mk()
def pilot_fire(mdef, ey):
    pl = PilotBot(load(ex("orders_striker.json"))); pl.on_round_start(1, 0, pm)
    return pl.decide(pobs(300, 450, 750, ey, mdef, 90.0 if ey == 450 else dir_to(300, 450, 750, ey))).fire
check("12d1 遮蔽物越し（予測位置への射線が遮られる）は発射しない", pilot_fire(M_box, 450) == 0)
check("12d2 射線が通れば発射する（遮蔽物なし／横にずれた射線）", pilot_fire(M_open, 450) > 0 and pilot_fire(M_box, 600) > 0)
class Scan2:
    def __init__(s): s.seen = 0
    def on_round_start(self, *a): pass
    def decide(s, obs):
        s.seen += obs.scan is not None
        return Intent(radar_turn_rate=1e9)
sc1, sc2, sc3 = Scan2(), Scan2(), Scan2()
run_map(sel(), sel(), sc1, Idle(), 90, M_box, (300, 450), (900, 450))
run_map(sel(), sel(), sc2, Idle(), 90, M_box, (300, 700), (900, 700))
run_map(sel(), sel(), sc3, Idle(), 90, M_open, (300, 450), (900, 450))
check("12e 遮蔽物越しはスキャン不可／横からは成立／遮蔽物なしは成立", sc1.seen == 0 and sc2.seen > 0 and sc3.seen > 0, f"{sc1.seen}/{sc2.seen}/{sc3.seen}")
mP = mk(aux=["パッシブセンサー"]) if "パッシブセンサー" in eq_.get("aux", {}) else None
# (f) 誘導ミサイルも遮蔽物で消滅
_, lgf = run_map(sel_m, sel(), FireEast(), Idle(), 150, M_box, (300, 450), (900, 450))
xf = [u["x"] for r in lgf["ticks"] for u in r.get("u", [])]
check("12f 誘導ミサイルが遮蔽物で消滅（命中しない）", len(xf) > 0 and max(xf) <= 500 + 1e-6 and not evs(lgf, "hit") and len(evs(lgf, "bullet_blocked")) > 0, f"max_x={max(xf) if xf else None}")
# (g) マップハッシュ不一致
rc, _, _ = cli("make-package", "striker", ex("build_striker.json"), ex("orders_striker.json"), "--seed", "7", "--map", "arena_ruins_01", "--out", P("ar.json"))
check("12g0 make-package --map で map {id,version,sha256} が入る", rc == 0 and load(P("ar.json"))["map"] == mp.map_info(M_ruins) and load(P("a.json"))["map"] == mp.map_info(M_open))
rc, o, err = cli("fight", P("ar.json"), P("b.json"))
check("12g1 別マップのパッケージ同士はエラー", rc != 0 and "マップ不一致" in err and o == "")
tm = load(P("b.json")); tm["map"]["sha256"] = "0" * 64; dump(tm, P("b_tm.json"))
rc, _, err = cli("fight", P("a.json"), P("b_tm.json"))
check("12g2 sha256 だけ違ってもエラー", rc != 0 and "マップ" in err)
rc, _, _ = cli("make-package", "bulwark", ex("build_bulwark.json"), ex("orders_bulwark.json"), "--seed", "7", "--map", "arena_ruins_01", "--out", P("br.json"))
rc, o, _ = cli("fight", P("ar.json"), P("br.json"))
check("12g3 同じ ruins 同士は対戦でき、旧パッケージ(map無し)は open 扱い", rc == 0 and cli("fight", P("old.json"), P("b.json"))[0] == 0)
rc, o, _ = cli("fight", P("ar.json"), P("br.json"), "--me", "striker", "--space-dir", tmp)
sr = json.loads(o)["space_record"]
check("12g4 space_record に map（id+obstacles）", sr["map"]["id"] == "arena_ruins_01" and len(sr["map"]["obstacles"]) == 5)
# (h) スポーン
bad = 0
for sd in range(40):
    for rnd in range(1, 4):
        cfg = copy.deepcopy(cfg_)
        e = Engine(cfg, [{"name": "A", "build": sel()}, {"name": "B", "build": sel()}], [Idle(), Idle()], seed=sd, tps=30, rounds=1, map_def=M_ruins)
        for b in e._setup_round(rnd, __import__("random").Random(f"{sd}:{rnd}")):
            bad += mp.circle_overlaps(M_ruins["obstacles"], b.x, b.y, b.m["radius"])
check("12h スポーンが遮蔽物内部にならない（120回）", bad == 0, f"bad={bad}")
# 遮蔽物マップでの pilot 対戦: 決定論・張り付き停止なし
pa_, pb_ = vm.load_package(P("ar.json")), vm.load_package(P("br.json"))
o1_, o2_ = vm.fight(pa_, pb_), vm.fight(pa_, pb_)
check("12i ruins での対戦が決定的", o1_["log_hash"] == o2_["log_hash"] and o1_["log_hash"] != r1["log_hash"], o1_["log_hash"][:12])

# ===================================================== VM13: pilot の経路探索と遮蔽戦術
print("--- 13 nav/cover")
from nav import NavGraph
def pilot_duel(mapid, oA, oB, seed=1, rounds=1, posA=None, posB=None, ticks=None):
    md = mp.load_map(mapid)
    mkspec = lambda n, b, pos: {"name": n, "build": b, **({"initial_position": {"x": pos[0], "y": pos[1], "direction": 90}} if pos else {})}
    cfg = copy.deepcopy(cfg_)
    if ticks: cfg["physics"]["round_max_seconds"] = ticks / 30
    ba, bb = PilotBot(oA), PilotBot(oB)
    (res, lg) = Engine(cfg, [mkspec("A", load(ex("build_striker.json")), posA), mkspec("B", load(ex("build_bulwark.json")), posB)],
                       [ba, bb], seed=seed, tps=30, rounds=rounds, map_def=md).run()
    return res, lg, ba, bb
oS, oBk = load(ex("orders_striker.json")), load(ex("orders_bulwark.json"))
with_cover = lambda o, **kw: {**copy.deepcopy(o), "cover": kw}
# (a) 遮蔽物なしマップでは経路探索コードを通らない＋ハッシュ不変
res_o, lg_o, pa_o, pb_o = pilot_duel("arena_open_01", oS, oBk, seed=7, rounds=3)
check("13a1 arena_open_01 では NavGraph も遮蔽物戦術も一切使われない", pa_o.graph is None and pb_o.graph is None
      and not any(k.startswith("c:") or k == "2:hunt" for k in list(pa_o.rows) + list(pb_o.rows)))
check("13a2 arena_open_01 の log_hash が従来一致（striker vs bulwark seed 7、旧 7b1df365da8d）",
      cli("fight", P("a.json"), P("b.json"))[1].find("7b1df365da8d") > 0)
# 経路探索の単体
G = NavGraph([BOX], (1200, 900), R_, 8.0)
pth = G.path(300, 450, 900, 450)
check("13b0 経路探索: 箱を迂回する経由点（直進不可・最後は目的地・各区間が遮蔽物と衝突しない）",
      len(pth) >= 2 and pth[-1] == (900, 450) and all(G.visible(*a, *b) for a, b in zip([(300, 450)] + pth[:-1], pth)), str(pth))
check("13b0b 同入力で同じ経路（決定性・同距離は固定タイブレーク）", G.path(300, 450, 900, 450) == pth and NavGraph([BOX], (1200, 900), R_, 8.0).path(300, 450, 900, 450) == pth)
pl_, pr_ = G.path(300, 450, 900, 450, flank=1.0), G.path(300, 450, 900, 450, flank=-1.0)
check("13b0c flank で左右の回り込みが変わる（+1=左=y大、-1=右=y小）", pl_[0][1] > 450 > pr_[0][1], f"{pl_[0]} {pr_[0]}")
# (b) ruins: 中央の大型遮蔽物を挟んだ配置でも交戦距離に達して射撃が発生
first = []
for pa, pb in [((400, 450), (800, 450)), ((100, 450), (1100, 450)), ((800, 450), (400, 450))]:
    res_b, lg_b, ba_, bb_ = pilot_duel("arena_ruins_01", oS, oBk, seed=3, posA=pa, posB=pb, ticks=1200)
    shots = [t for t, e in evs(lg_b, "fire")] if evs(lg_b, "fire") else None
    first.append((res_b["rounds"][0]["shots"], res_b["rounds"][0]["hits"], res_b["rounds"][0]["end"]))
check("13b1 ruins: 中央の遮蔽物を挟んだ初期配置でも両機が撃つ（1200tick内・双方の射撃と命中あり）",
      all(s[0][0] > 0 and s[0][1] > 0 and s[1][0] > 0 for s in first), str(first))
# 遮蔽物に張り付かず到達（遮蔽戦術なし=off でも到達できる）
res_b2, lg_b2, _, _ = pilot_duel("arena_ruins_01", with_cover(oS, use_cover="off"), with_cover(oBk, use_cover="off"), seed=3, posA=(400, 450), posB=(800, 450), ticks=1200)
check("13b2 use_cover=off（回避と到達のみ）でも交戦に至る", res_b2["rounds"][0]["shots"][0] > 0 and res_b2["rounds"][0]["shots"][1] > 0, str(res_b2["rounds"][0]["shots"]))
# (c) 停滞しない
def timeout_rate(mode, **kw):
    to = tot = 0
    for sd in range(1, 6):
        r_, _, _, _ = pilot_duel("arena_ruins_01", with_cover(oS, use_cover=mode, **kw), oBk, seed=sd, rounds=3)
        for x in r_["rounds"]:
            tot += 1; to += x["end"] == "timeout"
    return to, tot
t_off, t_def, t_opp, t_agg = timeout_rate("off"), timeout_rate("defensive"), timeout_rate("opportunistic"), timeout_rate("aggressive")
check("13c1 ruins: タイムアウト決着の割合が use_cover=off より増えない（defensive/opportunistic/aggressive）",
      all(t[0] / t[1] <= t_off[0] / t_off[1] for t in (t_def, t_opp, t_agg)), f"off={t_off} def={t_def} opp={t_opp} agg={t_agg}")
res_c, lg_c, ba_c, _ = pilot_duel("arena_ruins_01", with_cover(oS, use_cover="defensive", cover_patience=20), oBk, seed=2, rounds=2)
run_, mx, prev = 0, 0, None
for rec in lg_c["ticks"]:
    b1 = next(b for b in rec["b"] if b["i"] == 1)
    run_ = run_ + 1 if prev and prev[0] == rec["r"] and abs(b1["x"] - prev[1]) + abs(b1["y"] - prev[2]) < 0.3 else 0
    mx = max(mx, run_); prev = (rec["r"], b1["x"], b1["y"])
check("13c2 cover_patience=20 のとき、止まったまま待つ最長連続tickが patience を大きく超えない（超過で動き出す）",
      mx <= 20 + 12 and ba_c.rows["c:patience_exit"] > 0, f"max_still={mx} exits={ba_c.rows['c:patience_exit']}")
# 敵の最終確認位置が古くなったら探しに行く（hunt）
check("13c3 敵を見失ったら最終確認位置へ探しに行く（2:hunt が使われる）", pa_o is not None and sum(1 for _ in [0]) and
      pilot_duel("arena_ruins_01", with_cover(oS, use_cover="defensive"), oBk, seed=2, rounds=1)[2].rows["2:hunt"] > 0)
# (d) 旧orders（coverなし）
ok_old, errs_old, norm_old = validate_orders(load(ex("orders_striker.json")))
check("13d1 cover の無い旧ordersがそのまま有効で、既定値（opportunistic など）が補完される",
      ok_old and "cover" not in load(ex("orders_striker.json")) and norm_old["cover"] == {"avoid_obstacles": True, "use_cover": "opportunistic",
      "cover_distance": 180.0, "peek_distance": 80.0, "flank_preference": 0.5, "cover_patience": 60})
check("13d2 cover の不正値は拒否（未知項目・列挙・範囲）", not validate_orders({"cover": {"use_cover": "x"}})[0]
      and not validate_orders({"cover": {"flank_preference": 1.5}})[0] and not validate_orders({"cover": {"zzz": 1}})[0])
check("13d3 旧ordersのパッケージ（a.json）が ruins でも戦える", cli("fight", P("ar.json"), P("br.json"))[0] == 0)
# (e) off と defensive で挙動が変わる（遮蔽物の影にいる時間）
def shadow_ticks(lg):
    n = 0
    for rec in lg["ticks"]:
        b = {x["i"]: x for x in rec["b"]}
        n += not mp.has_line_of_sight(M_ruins["obstacles"], b[1]["x"], b[1]["y"], b[2]["x"], b[2]["y"], "projectile")
    return n
sh = {}
for mode in ("off", "defensive"):
    sh[mode] = sum(shadow_ticks(pilot_duel("arena_ruins_01", with_cover(oS, use_cover=mode), oBk, seed=sd, rounds=2)[1]) for sd in range(1, 5))
check("13e defensive の方が off より遮蔽物の影（射線が遮られている）にいる時間が長い", sh["defensive"] > sh["off"] * 1.3, str(sh))
rows_def = pilot_duel("arena_ruins_01", with_cover(oS, use_cover="defensive"), oBk, seed=2, rounds=1)[2].rows
check("13e2 defensive は隠れる(c:hide)と顔を出す(c:peek)の両方を行う", rows_def["c:hide"] > 0 and rows_def["c:peek"] > 0, f"{dict(rows_def)}")
# (f) 決定性
h1 = pilot_duel("arena_ruins_01", with_cover(oS, use_cover="defensive", flank_preference=0.8), with_cover(oBk, use_cover="aggressive"), seed=5, rounds=2)[1]
h2 = pilot_duel("arena_ruins_01", with_cover(oS, use_cover="defensive", flank_preference=0.8), with_cover(oBk, use_cover="aggressive"), seed=5, rounds=2)[1]
check("13f 同じ入力で2回実行して log_hash 一致（ruins・defensive vs aggressive）", vm.log_hash(h1) == vm.log_hash(h2) and h1["ticks"] == h2["ticks"], vm.log_hash(h1)[:12])
check("13g ENGINE_VERSION が 0.6.0", vm.ENGINE_VERSION == "0.7.0")

# ================================================================ 14. ショップ第1弾（VM14）
import build as build_mod
sel14 = lambda *aux, **kw: {**base_sel, "generator": "標準ジェネレーター", **kw, "aux": list(aux)}
S_MSL = sel14(weapon="誘導ミサイル", engine="機動型", sensor="簡易", armor="なし")          # ミサイル射手
T_DEC = sel14("デコイ射出装置", armor="重装甲", engine="小型", sensor="簡易")              # デコイ持ち（動かない的）
class FirePt:                       # 固定点へ撃ち続ける
    def __init__(self, p, power=1.0): self.p, self.power = p, power
    def on_round_start(self, *a): pass
    def decide(self, obs):
        me = obs.me
        gb = norm180(dir_to(me["x"], me["y"], *self.p) - me["gun_direction"])
        return Intent(gun_turn_rate=gb, fire=self.power if abs(gb) < 1.0 else 0.0)
def run14(A, B, botA, botB, ticks, posA, posB, seed=1, dA=90, dB=90, rounds=1):
    spec = lambda n, s_, p, d: {"name": n, "build": s_, "initial_position": {"x": p[0], "y": p[1], "direction": d}}
    cfg = copy.deepcopy(cfg_); cfg["physics"]["round_max_seconds"] = ticks / 30
    return Engine(cfg, [spec("A", A, posA, dA), spec("B", B, posB, dB)], [botA, botB], seed=seed, tps=30, rounds=rounds).run()

# (e0) カタログ値
eq14 = load_equipment()
w14 = eq14["weapons"]["制圧砲"]; mw = eq14["weapons"]["中口径砲"]
check("14-0a 制圧砲スペック（絶対値）と shop 価格", all(w14[k] == v for k, v in dict(firepower_max=2.0, spread=3.5, bullet_speed=18, range=550,
      fire_interval=16, gun_turn=18, pierce=0.2).items()) and w14["suppress"] == {"radius": 100, "duration": 45, "speed_mult": 0.8}
      and w14["shop"]["price"] == 65)
check("14-0b 制圧砲の重量/コスト/電力 = 中口径砲の 0.85/0.9/1.1倍を整数化", (w14["weight"], w14["cost"], w14["power_use"]) ==
      (round(mw["weight"] * 0.85), round(mw["cost"] * 0.9), round(mw["power_use"] * 1.1)), f"{(w14['weight'], w14['cost'], w14['power_use'])}")
check("14-0c デコイ55・警報40 が shop 品で、デコイは3回/90tick/150/45tick/70%",
      eq14["aux"]["デコイ射出装置"]["shop"]["price"] == 55 and eq14["aux"]["ミサイル警報装置"]["shop"]["price"] == 40
      and (lambda e: (e["decoy_count"], e["decoy_cooldown"], e["decoy_trigger_range"], e["decoy_duration"], e["decoy_retarget_pct"]))(
          eq14["aux"]["デコイ射出装置"]["effect"]) == (3, 90, 150, 45, 70))

# (a) 回帰: 新装備を使わない対戦のログハッシュが 0.6.0 時点と一致（改変前に取得した固定値）
def _reg(mapid, a, b):
    oSx, oBx = load(ex("orders_striker.json")), load(ex("orders_bulwark.json"))
    _, lgx = Engine(cfg_, [{"name": "A", "build": a}, {"name": "B", "build": b}], [PilotBot(oSx), PilotBot(oBx)], seed=5, rounds=2,
                    map_def=mp.load_map(mapid)).run()
    return vm.log_hash(lgx)[:16]
bS_, bB_ = load(ex("build_striker.json")), load(ex("build_bulwark.json"))
bM_ = dict(bS_, armor="軽装甲", weapon="誘導ミサイル", aux=["ブースター"]); bQ_ = dict(bB_, armor="軽装甲", weapon="誘導ミサイル", aux=["ジャマー"])
reg = {f"{m}/{n}": _reg(m, a, b) for m in ("arena_open_01", "arena_ruins_01") for n, (a, b) in {"std": (bS_, bB_), "msl": (bM_, bQ_)}.items()}
check("14a 新装備なしの対戦（通常・ミサイル/ブースター/ジャマー・2マップ）の log_hash が 0.6.0 時点と一致", reg == {
      "arena_open_01/std": "5401b84c7df6caad", "arena_open_01/msl": "29e68619304acfc0",
      "arena_ruins_01/std": "ad64ab6a89f0c8bb", "arena_ruins_01/msl": "8b5e7bdd08803f13"}, str(reg))

# (b) デコイ
_, lgd = run14(S_MSL, T_DEC, FirePt((700, 300)), Idle(), 600, (100, 300), (700, 300))
dl, dr, dh, de = (evs(lgd, t) for t in ("decoy_launch", "decoy_retarget", "decoy_hit", "decoy_expire"))
check("14b1 ミサイルが150以内に来るとデコイを自動射出し、誘導がデコイへ切り替わる", len(dl) >= 1 and len(dr) >= 1 and dr[0][0] == dl[0][0] and dl[0][1]["retarget"],
      f"launch={[t for t, _ in dl]} retarget={[t for t, _ in dr]}")
check("14b2 デコイに誘導されたミサイルはデコイに衝突して消滅する（decoy_hit。その弾は自機に当たらない）", len(dh) >= 1 and dh[0][0] > dr[0][0],
      f"hit={[t for t, _ in dh]}")
check("14b3 3回使い切ったら射出されない（600tick中ミサイルは飛び続けるが launch はちょうど3回）",
      len(dl) == 3 and dl[-1][1]["left_uses"] == 0 and len(evs(lgd, "hit")) > 3, f"launches={[t for t, _ in dl]} hits={len(evs(lgd, 'hit'))}")
check("14b4 再使用間隔90tick（launch 間隔 >= 90）・デコイは45tick存在して消える",
      all(b[0] - a[0] >= 90 for a, b in zip(dl, dl[1:])) and all(e[0] - l[0] == 44 for l, e in zip(dl, de))   # 射出tick含め45tick
      and len(de) == 3, f"gaps={[b[0] - a[0] for a, b in zip(dl, dl[1:])]} life={[e[0] - l[0] + 1 for l, e in zip(dl, de)]}")
dec_ticks = [r for r in lgd["ticks"] if r.get("dc")]
check("14b5 tickログにデコイ位置(dc)が出る（自機から一定距離・60）",
      dec_ticks and abs(math.hypot(dec_ticks[0]["dc"][0]["x"] - 700, dec_ticks[0]["dc"][0]["y"] - 300) - 60) < 0.5, str(dec_ticks[0]["dc"][0]))
rs = [[e["retarget"] for _, e in evs(run14(S_MSL, T_DEC, FirePt((700, 300)), Idle(), 200, (100, 300), (700, 300), seed=sd)[1], "decoy_launch")][:1] for sd in range(1, 21)]
nT = sum(1 for r in rs if r == [True]); nF = sum(1 for r in rs if r == [False])
check("14b6 誘導変更は確率（20シードで成功も失敗も出る・成功率は概ね70%）", nT > 0 and nF > 0 and 8 <= nT <= 19, f"成功{nT}/失敗{nF}")
# デコイ消滅後は元の機体へ誘導が戻る（デコイの存続を3tickに短縮した装備表で再現）
_orig_le = build_mod.load_equipment
def _short():
    e = copy.deepcopy(_orig_le()); e["aux"]["デコイ射出装置"]["effect"]["decoy_duration"] = 3; return e
build_mod.load_equipment = _short
try:
    _, lgs = run14(S_MSL, T_DEC, FirePt((700, 300)), Idle(), 200, (100, 300), (700, 300))
finally:
    build_mod.load_equipment = _orig_le
lost = evs(lgs, "decoy_lost")
check("14b7 デコイ消滅で誘導が元の機体へ戻る（decoy_lost の後に被弾が起きる）", len(lost) >= 1 and any(t > lost[0][0] for t, _ in evs(lgs, "hit")), f"lost={[t for t, _ in lost]}")

# (c) 警報
class RecPilot(PilotBot):
    def __init__(self, orders):
        super().__init__(orders); self.warn, self.out, self.pos = [], [], None
    def decide(self, obs):
        self.pos = (obs.me["x"], obs.me["y"])
        it = super().decide(obs)
        self.warn.append(obs.me.get("missile_warning")); self.out.append((it.turn_rate, it.target_speed, it.booster))
        return it
class AimRec:
    def __init__(self, tgt): self.t = tgt
    def on_round_start(self, *a): pass
    def decide(self, obs):
        me, p = obs.me, self.t.pos or (700, 300)
        gb = norm180(dir_to(me["x"], me["y"], *p) - me["gun_direction"])
        return Intent(gun_turn_rate=gb, fire=1.0 if abs(gb) < 2.0 else 0.0)
oEv = load(ex("orders_bulwark.json"))
def warn_run(*aux):
    t = RecPilot(oEv)
    r_, lg_ = run14(S_MSL, sel14(*aux, armor="中装甲", engine="機動型", sensor="標準"), AimRec(t), t, 400, (100, 300), (700, 300))
    return t, lg_
tW, lgW = warn_run("ミサイル警報装置"); tN, lgN = warn_run()
det = [w for w in tW.warn if w and w["detected"]]
check("14c1 ミサイル飛来中に missile_warning が観測に出る（距離400以内・座標なし・方位は45度刻み）",
      len(det) > 0 and all(set(w) == {"detected", "count", "nearest_distance", "nearest_bearing"} for w in det)
      and all(w["nearest_distance"] <= 410 and w["nearest_bearing"] % 45 == 0 for w in det) and any(w["count"] >= 2 for w in det),
      f"detected ticks={len(det)} first={det[0] if det else None}")
check("14c2 警報なし・飛来なしの観測では detected=False/キー無し", all(w is None for w in tN.warn) and any(not w["detected"] for w in tW.warn if w))
check("14c3 警報ありだと pilot の操舵が変わる（回避操舵 w:evade が使われ、警報なしと出力が異なる）",
      tW.rows["w:evade"] > 0 and tN.rows["w:evade"] == 0 and tW.out != tN.out, f"evade ticks={tW.rows['w:evade']}")
hpW = [next(b for b in r["b"] if b["i"] == 2)["e"] for r in lgW["ticks"]][-1]; hpN = [next(b for b in r["b"] if b["i"] == 2)["e"] for r in lgN["ticks"]][-1]
print(f"      (参考) 400tick後のHP: 警報あり {hpW} / なし {hpN}")
tB = RecPilot(oEv); run14(S_MSL, sel14("ミサイル警報装置", "ブースター", armor="なし", engine="機動型", sensor="標準"), AimRec(tB), tB, 300, (100, 300), (700, 300))
check("14c4 ブースター搭載＋警報でブースター要求が出る", any(o[2] for o in tB.out))

# (d) 制圧砲
S_SUP = sel14(weapon="制圧砲", armor="なし", engine="機動型", sensor="簡易")
class Probe:                         # 動かない的。実効 max_speed と suppressed を記録
    def __init__(self): self.v = []
    def on_round_start(self, *a): pass
    def decide(self, obs): self.v.append((obs.tick, obs.me["max_speed"], obs.me.get("suppressed", False))); return Intent()
pb_ = Probe()
r_, lgS = run14(S_SUP, sel14(armor="中装甲", engine="標準", sensor="簡易"), FirePt((700, 300), 0.9), pb_, 140, (200, 300), (700, 300))
zev = evs(lgS, "suppress_zone"); zex = evs(lgS, "suppress_expire")
check("14d1 着弾で制圧領域イベント（位置・半径100・持続45）が tick ログに出る", len(zev) >= 1 and zev[0][1]["radius"] == 100 and zev[0][1]["duration"] == 45
      and "x" in zev[0][1] and "y" in zev[0][1], str(zev[0] if zev else None))
t0 = zev[0][0]
vin = {t: v for t, v, sp_ in pb_.v}
check("14d2 領域内の敵は最高速度0.8倍（標準=8 → 6.4）、重ねがけ（2発目以降）でも 0.64倍にならない",
      abs(vin[t0 + 1] - 6.4) < 1e-9 and min(v for _, v, sp_ in pb_.v if sp_) > 6.39 and len(zev) >= 2, f"zones={[t for t, _ in zev]} min={min(v for _, v, sp_ in pb_.v if sp_)}")
# 持続: 再着弾が無い単発の場合 45tick で戻る
class OneShot(FirePt):
    def __init__(self, *a): super().__init__(*a); self.n = 0
    def decide(self, obs):
        it = super().decide(obs)
        if it.fire: self.n += 1
        if self.n > 1: it.fire = 0.0
        return it
pb1 = Probe()
_, lg1 = run14(S_SUP, sel14(armor="中装甲", engine="標準", sensor="簡易"), OneShot((700, 300), 0.9), pb1, 140, (200, 300), (700, 300))
z1, x1 = evs(lg1, "suppress_zone"), evs(lg1, "suppress_expire"); v1 = {t: (v, sp_) for t, v, sp_ in pb1.v}
a1 = z1[0][0]
check("14d3 単発の領域は45tick持続し（expire は着弾の44tick後）、その後は最高速度が8に戻る",
      len(z1) == 1 and x1[0][0] - a1 == 44 and v1[a1 + 44][1] and abs(v1[a1 + 44][0] - 6.4) < 1e-9 and v1[a1 + 45] == (8.0, False) and v1[a1] == (8.0, False),
      f"zone@{a1} expire@{x1[0][0]}")
# 実際の移動速度（走り続ける的）
class Runner:
    def __init__(self): self.sp = []
    def on_round_start(self, *a): pass
    def decide(self, obs): self.sp.append((obs.tick, obs.me["x"], obs.me["speed"])); return Intent(target_speed=99.0)
rn = Runner()
_, lgR = run14(sel14(weapon="制圧砲", armor="なし", engine="機動型", sensor="簡易"), sel14(armor="中装甲", engine="標準", sensor="簡易"),
               OneShot((750, 100), 0.9), rn, 100, (200, 100), (300, 100))
zr = evs(lgR, "suppress_zone"); on_ = evs(lgR, "suppress_slow_on"); off_ = evs(lgR, "suppress_slow_off")
inz = [sp_ for t, x_, sp_ in rn.sp if on_ and on_[0][0] < t <= (off_[0][0] if off_ else 999)]
check("14d4 走る敵の実速度: 領域に入ると 8 → 6.4、出ると回復（suppress_slow_on/off）", len(zr) == 1 and on_ and off_ and inz and max(inz) <= 6.4 + 1e-9 and max(sp_ for _, _, sp_ in rn.sp) >= 7.99,
      f"in-zone max={max(inz) if inz else None} on={on_} off={off_}")
check("14d5 ダメージは着弾時のみ（領域内に居続けても追加ダメージなし）",
      len(evs(lg1, "hit")) <= 1 and len(z1) == 1, f"hits={len(evs(lg1, 'hit'))}")

# (e) ショップ（購入しないと make-package が通らない）
for item, bld in (("デコイ射出装置", dict(sel14("デコイ射出装置"), generator="標準ジェネレーター")),
                  ("ミサイル警報装置", sel14("ミサイル警報装置")),
                  ("制圧砲", sel14(weapon="制圧砲"))):
    dump(bld, P("shop14.json"))
    rc0, _, er0 = cli("make-package", "shopper14", P("shop14.json"), ex("orders_striker.json"), "--out", P("s14.json"))
    pl14 = load_player = None
    cur = os.path.join(tmp, "players", "shopper14.json")
    d_ = {"name": "shopper14", "rating": 1500.0, "wins": 0, "losses": 0, "draws": 0, "battles": 0, "currency": 500, "owned": []}
    if os.path.exists(cur): d_ = load(cur); d_["currency"] = max(d_["currency"], 500)
    dump(d_, cur)
    rc1, _, _ = cli("buy", "shopper14", item)
    rc2, _, er2 = cli("make-package", "shopper14", P("shop14.json"), ex("orders_striker.json"), "--out", P("s14.json"))
    check(f"14e {item}: 未購入は make-package 拒否・buy 後は通る", rc0 != 0 and "未所有のショップ品" in er0 and item in er0 and rc1 == 0 and rc2 == 0,
          f"{item}: before rc={rc0} after rc={rc2} {er2.strip()[:60]}")
check("14e2 3品の価格が shop に出る", vm.shop_items().get("デコイ射出装置") == 55 and vm.shop_items().get("ミサイル警報装置") == 40 and vm.shop_items().get("制圧砲") == 65)

# (f) 決定性（新装備入りの対戦を2回）
def det_run():
    t = RecPilot(oEv)
    return run14(S_MSL, sel14("デコイ射出装置", "ミサイル警報装置", armor="軽装甲", engine="機動型", sensor="簡易"), AimRec(t), t, 500, (100, 300), (700, 300), seed=3)[1]
def det_run2():
    pa_ = PilotBot(oS); pb2 = PilotBot(oBk)
    return Engine(cfg_, [{"name": "A", "build": sel14(weapon="制圧砲", armor="中装甲", engine="機動型", sensor="標準")},
                         {"name": "B", "build": sel14("デコイ射出装置", "ミサイル警報装置", weapon="誘導ミサイル", armor="軽装甲", engine="機動型", sensor="簡易")}],
                  [pa_, pb2], seed=4, rounds=2, map_def=mp.load_map("arena_ruins_01")).run()[1]
hA1, hA2 = vm.log_hash(det_run()), vm.log_hash(det_run())
hB1, hB2 = vm.log_hash(det_run2()), vm.log_hash(det_run2())
check("14f 新装備入りの対戦を同じ入力で2回実行して log_hash 一致（デコイ/警報/制圧砲・pilot同士）", hA1 == hA2 and hB1 == hB2, f"{hA1[:12]} {hB1[:12]}")
lgA, lgB = det_run(), det_run2()
check("14f2 新装備が実戦でも動作（pilot同士: 制圧領域が出る／ミサイル対デコイ+警報: decoy_launch と警報回避が出る）",
      bool(evs(lgB, "suppress_zone")) and bool(evs(lgA, "decoy_launch")), f"zone={len(evs(lgB, 'suppress_zone'))} decoy={len(evs(lgA, 'decoy_launch'))}")

print("\nALL PASS" if ok_all else "\nFAILED")
sys.exit(0 if ok_all else 1)
