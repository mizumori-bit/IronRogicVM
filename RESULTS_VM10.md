# RESULTS_VM10: 誘導ミサイルとEMP（Phase 5）

`python3 engine/verify_vm1.py` → **ALL PASS**（既存チェック全て＋VM10の追加分 10-0〜10g）。ENGINE_VERSION は "0.4.0"。

## 実装内容
- **equipment.json**: 武器「誘導ミサイル」（仕様の数値どおり、`homing_turn_rate: 3.0`）、補助装備「EMP装置」（weight 6 / cost 15 / power_use 6、effect は emp_interval 300 / emp_duration 60 / emp_range 400）。
- **build.py**: 武器の `homing_turn_rate` が正なら machine に渡す。未指定や0のときはキー自体を付けない。
- **effects.py**: `emp_*` を `aux_fx["emp"]` に集約する。複数積んだ場合は先頭の1個だけ有効（ブースターと同じ扱い）。
- **engine.py**
  - 誘導: 弾に `hm`（旋回率）を持たせる。毎tick、敵の現在位置の方向へ最大 `hm*dt` 度だけ進路を曲げる。敵が撃破済みなら直進する。寿命は従来どおり移動距離 `range` で決まる。
  - EMP: tick開始時（発射判定の前）に処理する。`emp_cd` を dt で減らし、0 になって `Intent.emp` が真ならパルスを放つ。範囲内（`<= emp_range`）の敵は `stun = max(残り, duration)` になる。
  - 無力化中は発射できず、スキャンもできない（`scan` が空）。移動と砲塔旋回は可能。
  - tick ログのイベントに `emp_pulse{bot,hit}`、`emp_stun_on{bot,duration}`、`emp_stun_off{bot}` を追加した。
  - 観測の `me` に `emp_stunned` と `emp_stun_left` を追加した。
  - 時間量はすべて dt 換算（60TPSならパルス600tick目・無力化120tick）。
- **Intent**: `emp: bool = True` を追加した。EMPを持たない機体には無関係。
- **orders**: `aux.emp`（"on"/"off"、既定 "on"）。orders_schema.json / orders_default.json / pilot.py を追従させた。pilot は毎tick `it.emp = (aux.emp == "on")` を出す。
- **vm_battle.py**: ENGINE_VERSION を "0.4.0" にした。

## 判断した点
- **重ねがけ**: 無力化中の再パルスは `max(残り, duration)` とした。単一のEMP装置では間隔300 > 無力化60なので重ならない。実際に起きるのは複数のEMP機との対戦だけだが、そのときは「残りが長い方」になる。
- **パルスのタイミング**: 開戦から `emp_interval` tick 目に最初のパルスを放つ（tick 300）。以降は間隔ごと。パルスは範囲外でも放たれ、その場合は `hit:false` が記録される。`aux.emp=off` の間はカウントを0で止めるので、途中で on に戻せば即発動する（パイロットは固定値で出すので通常は起きない）。
- **無力化の長さ**: パルスのtickを含めて duration tick 分（tick 300〜359）。観測側では次tickから59回 `emp_stunned=True` が見える。
- **発射判定**: パルスは発射判定より前に処理する。同じtickに撃とうとした弾も止まる。
- **誘導の計算**: 旋回は発射tickの次のtickから始まる（発射tickの弾は位置が発射地点のまま）。飛行中の弾の hit arc は更新後の向きで判定する。
- **後方互換**: 誘導・EMPを使わない機体の machine とログには新しいキーが増えない（`homing_turn_rate` は正のときだけ付く。`aux_fx` はEMP機にだけ付く）。
- **変更しなかったもの**: ../play/*.json、players/、数値バランス（仕様どおり）。

## 検証結果
- (a) 10a: 旋回する敵（的が一定速度で旋回）を現在位置へ撃つと、誘導は 29/30 命中、旋回率0の同一武器は 0/30。
- (b) 10b: 旋回率0は軌跡が直線で、12°ずらした狙いでは外れる。誘導は同じ狙いで命中する。
- (c) 10c〜10c4: 範囲内でパルスが tick 300 / 600 に出る。無力化は tick 300〜359 で、その間スキャンも発射も0回。360以降は両方とも回復する。
- (d) 10d: 距離500（範囲400外）では `hit:false` で、無力化もスキャン・発射の阻害もない。
- (e) 10e / 10e3: `Intent.emp=False` と orders `aux.emp=off`（pilot経由）ではパルスが出ない。orders の既定は on で、不正値は拒否される。
- 60TPS（10f）: パルス tick 600、無力化 tick 719 で終了。
- (f) 10g: striker vs bulwark（seed 7）の log_hash は変更前と同じ `7b1df365da8d…`。別途 3シード×3ラウンドの Pilot 対戦ログ（striker/bulwark）のハッシュも変更前後で一致した。

## 備考
- EMP装置の `power_use` 6 は電力制約に含まれる（既存の仕組みどおり）。
- 誘導弾の弾追尾は「敵の現在位置」のみで、予測はしない（仕様どおり）。
