# RESULTS_VM12: 遮蔽物付きマップ（物理＋射線＋基本回避）

ENGINE_VERSION 0.5.0。`python3 verify_vm1.py` は **ALL PASS**（既存全項目＋VM12の新規 12a〜12i）。
変更は engine/ 内のみ。`../play/*.json` と `players/` は未変更（検証は一時ディレクトリを使用）。

## 実装内容
| 項目 | 内容 |
|---|---|
| マップ定義 | `engine/maps/<map_id>.json`（map_id / name / map_version / rules / arena / obstacles[id, shape:"rect", x, y, width, height, blocks{movement,projectile,radar}]）。`engine/maps.py` に読込、`map_sha256`（キー順ソート・空白なしJSONのSHA-256）、幾何（線分対矩形、円対矩形、`has_line_of_sight`） |
| 機体×遮蔽物 | 円対矩形。重なり解消＋法線方向の速度を捨てて接線へ滑走（`speed *= 接線成分`）。ダメージなし。`hit_obstacle` を tick ログ(ev)と機体の events に出す。壁ダメージは従来どおり。バンプ分離後にも再解消 |
| 弾×遮蔽物 | 弾の1tick線分と遮蔽物の最初の交点 t を、敵円との最初の交点 t と比較して早い方を採用。遮蔽物側なら弾は消滅（ev に `bullet_blocked`）。誘導ミサイルも同じ経路（毎tick判定） |
| 射線 | `has_line_of_sight(obstacles, x0,y0,x1,y1, kind)`。(a) レーダースキャン（`radar`、受動センサーも同じ）(b) pilot の射撃（予測位置への `projectile` 射線。誘導ミサイルも共通）。ジャマー・EMP の挙動は未変更（EMPは射線で遮られない） |
| pilot 回避 | `PilotBot._avoid_obstacles`。遮蔽物から `半径+obstacle_margin(45)` 以内で、進行目標が遮蔽物側なら法線成分を消した接線方向＋外向き成分へ操舵。探索行にも適用。定数は `pilot_config.json`（`obstacle_margin`, `obstacle_outward_weight`）。経路探索・cover は未実装 |
| スポーン | 遮蔽物ありマップのみ、遮蔽物と重なる（半径+2）抽選は再抽選。遮蔽物なしでは条件が常に偽なので乱数消費順は不変 |
| パッケージ/fight | `make-package --map <id>`（既定 arena_open_01）。パッケージに `map {id, version, sha256}`。fight は両者の id/sha 不一致をエラー、さらに現在の maps/ 定義と sha が違ってもエラー。map 無しの旧パッケージは arena_open_01 扱い。`space_record.map` = `{id, version, sha256, obstacles}`。log_hash の計算式は不変（log 本体には `map` を追加、ticks のみハッシュ） |
| Observation | `obstacles`（タプル、遮蔽物なしは空）を末尾に追加。`Engine(..., map_def=None)`、`run_match(..., map_def=None)` |
| 回帰保護 | 遮蔽物ロジックは全て `if self.obstacles:` / `if mobs:` / `if obst:` の分岐内 |

## arena_ruins_01（1200×900、blocks は全て true、左右・上下とも対称）
| id | x | y | width | height |
|---|---|---|---|---|
| center | 520 | 370 | 160 | 160 |
| left_low | 240 | 180 | 60 | 100 |
| left_high | 240 | 620 | 60 | 100 |
| right_low | 900 | 180 | 60 | 100 |
| right_high | 900 | 620 | 60 | 100 |

SHA-256: open `a5c0d907…ba81` / ruins `38dac7ba…7c59`（map_version 1）。

## 回帰・検証結果
- 12a: arena_open_01 で striker vs bulwark seed 7 の log_hash は従来の `7b1df365da8d…` と一致（既存の 10g/11g も通過）。map_def=open と map 未指定で ticks 完全一致。
- 12b 弾消滅（箱の手前 x=500 まで）／12b2 遮蔽物なしなら命中。12c 機体は侵入せず（最小距離17.94≒半径18）、接触でダメージなし、接線滑走で箱を回り込む。12d 遮蔽物越しは発射せず、通る射線では発射。12e スキャンは 0/29/29（遮蔽越し/横/遮蔽なし）。12f 誘導ミサイルも消滅。12g マップ不一致（id違い・sha違い）は fight エラー、旧パッケージは open 扱い、space_record に map。12h スポーン 120回で内部ゼロ。12i ruins 対戦は決定的。
- 既存テスト 6b は `ENGINE_VERSION == "0.4.0"` を `"0.5.0"` に更新（バージョン上げに伴う唯一の既存テスト変更）。
- 参考（striker vs bulwark seed7, 3R）: open は 658.8–211.9、ruins は 612.95–217.36。ruins でも 3R とも KO で終了し、張り付き停止は見られない（hit_obstacle 79回、bullet_blocked 22回）。

## EMP × 遮蔽の確認（要監視事項）
EMP は射線で遮られない（既存挙動を維持）。予算を外して EMP装置を載せた簡易試験（seed 7, 3R）:
| EMP側 | open | ruins |
|---|---|---|
| striker | 3-0、stun 4回 | 3-0、stun 7回 |
| bulwark | 2-1、stun 7回 | 3-0、stun 19回（pulse 空振り 9→2） |

ruins では遮蔽物の周りで近距離戦になり EMP が当たりやすくなる傾向（bulwark で顕著）。ただし1シード・3Rだけなので結論は出せない。強すぎる場合の案: EMP発動中の自機速度低下、またはEMPにも射線判定。要複数シードの追試。

## 既知の簡略化
- 角は「重なり解消」のみで掃引しない（最大速度12/tick・半径18では貫通しない想定。弾は線分で厳密）。
- 弾と遮蔽物の判定は tick ごとの線分。遮蔽物ありマップで pilot が敵を見失うと探索行に入る（スキャンが遮られるため）。
- Space 側の描画は未対応（space_record に情報のみ）。

## FOR_MUSE.md への追記案
```
### マップ（0.5.0〜）
- `python3 vm_battle.py make-package <name> <build> <orders> --map arena_ruins_01` でマップを選ぶ（既定 arena_open_01）。
  パッケージに map {id, version, sha256} が入る。対戦は同じマップのパッケージ同士のみ（違うとエラー）。map 無しの旧パッケージは arena_open_01 扱い。
- arena_ruins_01: 中央に大型遮蔽物1つ＋左右に小型2つずつ。遮蔽物は機体・弾・ミサイル・レーダー（スキャン）を遮る。接触ダメージなし（壁ダメージは従来どおり）。
- 遮蔽物越しだとスキャンできず、pilot は射線が通らないと撃たない。回り込む動きが大事。EMP は遮蔽物を貫通する。
- マップの中身が変わるとハッシュが変わり、古いパッケージは「マップ定義が変わっている」で弾かれる。
```
