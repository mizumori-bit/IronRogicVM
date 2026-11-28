# RESULTS_VM1

IronRogicVM（VM直通版）v1 を実装した。`python3 verify_vm1.py` は 21 項目すべて PASS（標準ライブラリのみ）。

## 作ったもの
- `vm_battle.py`：`make-package` / `fight`（`--rounds`, `--tps`, `--me`）/ `status`
- `verify_vm1.py`：検証スクリプト。`players/` は汚さず、一時ディレクトリを `IRVM_PLAYERS_DIR` で指す。
- `examples/`：`build_striker.json`・`build_bulwark.json`（ref/specs から抽出）と `orders_striker.json`（orders_default）・`orders_bulwark.json`（default の `target_distance.base` を max の 450 に変えたもの）。
- ref/ から流用（コピー）：engine, build, bots, pilot, orders, run_battle, 各 *.json（config, equipment, pilot_config, game_config, orders_schema, orders_default）。

## 仕様の解釈（指示に明記のなかった点）
- 名前は `[\w\-]{1,32}`（service.py と同じ）。
- build は service.py と同様に検証する。`game_config.json` の `build_allowed_keys` 以外（`budget` 含む）は拒否。
- パッケージには正規化後の build/orders を保存する。`fight` 時にも build/orders を再検証するので、手で改ざんした不正パッケージは拒否される。
- レートは、`--me` 側は `players/<me>.json` のレートを正本に、相手側はパッケージ記載の rating を使う。`--me` が無ければ両者ともパッケージ記載値で「もし更新したら」の値を出すだけで、保存はしない。
- 相手側の `players/` は更新しない（自分の側だけ更新）。
- シード不一致、同名同士、`--me` がどちらのパッケージ名とも不一致の場合はエラーで、対戦も更新もしない。rounds は 1〜5、tps は 30/60（game_config 準拠）。
- 先攻後攻は引数順（pkgA, pkgB）。順序を入れ替えるとログのティックも変わるので、両者で順序を揃える必要がある。

## ログハッシュ
- 対象は `log["ticks"]` のみ（`label` などのメタは除外）。
- `json.dumps(sort_keys=True, separators=(",", ":"))` の前に、全 float を **小数6桁に丸め**、`-0.0` を `0.0` にしている。出力 JSON にも `log_hash_rounding` として明記。
- `PYTHONHASHSEED` を 0 / 1 / 12345 にしたプロセス間でも同一ハッシュ（`8c1efa2b…92c6`）になった。

## エンジン側の変更（1件、理由つき）
- **`bots.py`：`from battle_ai import BattleAI, Situation` を `try/except ImportError` で囲んだ。**
  - 理由：`ref/` に `battle_ai.py` が含まれておらず、そのままでは `import bots` が失敗した。`battle_ai.py` は別の場所（vm-battle-game 側）にあるが、指示の「ref/ の外は読まない」に従ってコピーしていない。
  - 影響：VM版の対戦は `ai.type = "pilot"`（orders 駆動）で動くので `battle_ai` は使わない。`ai.mode = "battle_ai"` の ref 型ボットは、このディレクトリでは動かない（`BattleAI` が None）。
  - 必要なら `battle_ai.py` を ref/ に追加してもらえれば、この変更は元に戻せる。
- これ以外のエンジンファイルは無変更。

## 実行例（examples、seed 1、3ラウンド、tps 30）
striker 対 bulwark は striker が 2-1 で勝ち、レートは +16.0 / -16.0（1516.0 / 1484.0）。ログハッシュは `8c1efa2b01a1326a96a9ad9c5102659dda7b844040b81e9fdbb0101be35e92c6`。seed 7 の検証では striker 勝ち（スコア 952.8 対 501.8、Δ ±16）。

## 検証結果
| # | 内容 | 結果 |
|---|------|------|
| 1 | 正常な build/orders でパッケージ作成。不正な build（未知装備・budget 指定）と不正な orders（範囲外）は拒否してファイルも作らない。改ざんパッケージも fight で拒否 | PASS |
| 2 | 同一2パッケージで fight を2回実行し、勝敗・スコア・ログハッシュが一致 | PASS |
| 3 | Δ が式通り、勝者↑敗者↓、合計 0。格上勝利は小さく、格下勝利は大きい。引き分けは格下が上がる | PASS |
| 4 | シード不一致の fight はエラー（出力なし、players 未更新） | PASS |
| 5 | `--me` で `players/<name>.json` が更新され、相手側は更新されない。`--me` なしでは更新されない。2戦目は保存済みレートが起点で、以後の make-package も現在レートを反映 | PASS |

## 既知の制限
- 対戦はまだ1戦あたり約0.2〜0.3秒（tps 30、3ラウンド）。
- 相手の rating はパッケージの自己申告値で、署名や検証の仕組みはない（v1 の範囲外）。
