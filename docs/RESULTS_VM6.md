# RESULTS_VM6: 補助装備4種の効果実装

`cd engine && python3 verify_vm1.py` → **ALL PASS**（既存 1〜5 に加え、aux 用の 6a〜6e を追加）。

## 実装内容
- **共通処理 `engine/effects.py`（新規）**：build.py（構築時）と engine.py（戦闘中）の両方がここを使う。装備名での分岐はなく、equipment.json の `effect` のキーで動く。
- **equipment.json**：`"stage3"` をやめ、効果パラメータを各 aux の `effect` に記載。
  - 追加装甲板 `{"energy_max_bonus": 15}`
  - 自己修復 `{"repair_per_tick": 0.05, "repair_round_cap": 20}`
  - ブースター `{"booster_speed_mult": 1.5, "booster_accel_mult": 1.5, "booster_duration": 60, "booster_cooldown": 300, "booster_energy_cost": 3}`
  - ジャマー `{"jam_scan_mult": {"簡易": 0.7, "標準": 0.7, "高性能": 0.85}}`
- **build.py**：`energy_max` に装甲板ボーナスを加算（装甲配分とは独立）。戦闘中効果は `machine["aux_fx"]` に集約。センサー名を `machine["sensor"]` に追加（ジャマーの減衰率を引くため）。aux 無しの機体には `aux_fx` を付けない。
- **engine.py**：
  - `Intent.booster`（発動要求）を追加。発動の可否（装備・クールダウン・energy ≥ 3）はエンジンが判定する。
  - 作動中は max_speed / accel / decel に倍率をかける。
  - 発動は `booster_on`、終了は `booster_off`、自己修復は回復した tick ごとに `repair`（`bot`, `amount`）をイベントログに記録する。
  - スキャン判定は `effective_scan_range(scanner, target)` を使う。
  - 観測の `me` に `booster_active` / `booster_cooldown` を追加し、作動中は `me["max_speed"]` などが増速後の値になる。
- **pilot.py / bots.py**：`orders.aux.booster` に従って発動要求を出す。
  - chase：敵を捕捉中で、距離が `target_distance.max` より遠く、後退中でないとき。
  - retreat：後退中。
  - ブースター作動中は、操舵の目標速度が増速後の最高速度を基準にする（`self.vmax`）。
- **orders_schema.json / orders_default.json**：`aux.booster`（`off|chase|retreat|both`、既定 `both`）を追加。aux キーの無い既存 orders は既定補完で従来どおり通る。
- **vm_battle.py**：`ENGINE_VERSION = "0.2.0"`。make-package の出力に `engine_version` を入れる。fight で両者のバージョンが食い違うと stderr に警告し、結果 JSON に `warnings` を付ける（エラーにはしない）。フィールド無しの旧パッケージは "0.1.0" 扱い。

## 仕様からの補足・判断
- **時間量の単位**：持続 60・クールダウン 300・自己修復 0.05/tick は 30TPS 基準の tick とし、60TPS では dt で積分する。
- **ブースターの減速**：加速度の×1.5 は減速（decel）にも適用した（decel は accel の派生値のため）。
- **発動条件の補足**：chase は「後退中でない」を条件に加えた。energy がちょうど 3 の発動は許可する（3 未満で不可）。
- **同種を複数積んだ場合**：装甲板と自己修復は合算、ブースターは先頭のみ、ジャマーは倍率の小さい方を採用。
- **pilot とジャマー**：pilot はジャマーを考慮せず、自機の `scan_range` から目標距離の上限を決める。これは仕様外なので手を入れていない。
- **自己修復の位置づけ**：1 tick の処理順は、移動・スキャンの後、死亡判定の前。
- **イベントログの量**：自己修復は毎 tick 記録する。被弾中の機体だと 1 ラウンドで最大約 400 件。

## 検証結果
- verify_vm1.py の追加項目（すべて PASS）
  - 6a：追加装甲板で energy_max が +15（100→115）。
  - 6b：make-package の `engine_version` が "0.2.0"。旧パッケージとの対戦は警告のみで続行し、同一バージョン同士は警告が出ない。
  - 6c：自己修復が 1 tick あたり +0.05。実戦で `repair` イベントが出て、1 ラウンドの総回復はちょうど 20.000 で止まる。
  - 6d：ブースターは 60 tick 持続し、終了後 301 tick 目に再発動する（クールダウン中は発動しない）。コストで energy が −3、作動中の最高速度は 8.00→12.00（×1.5）。energy 2.9 では発動せず、3.0 で発動する。orders の既定補完と不正値の拒否も確認。
  - 6e：ジャマーで scan_range が簡易 280・標準 420・高性能 850。実戦では、標準センサーが距離 500 のジャマー機を捕捉できず（0 tick）、ジャマー無しの機体は捕捉できる（30 tick）。距離 350 ならジャマー機も捕捉できる。
- **後方互換**：../play/*.json の 52 パッケージ全組合せ（1197 件）で、変更前後の log_hash を比較した。差が出たのは `opponent-pkg-v3 vs player-pkg-v3` の 1 組だけ。opponent-pkg-v3 が自己修復ユニットを装備しているための想定内の変化。aux を装備していない対戦のハッシュは一致した。
- **決定論**：ブースター・自己修復・ジャマーを積んだ実戦を同一入力で 2 回実行し（30TPS・60TPS とも）、log_hash が一致した。
- ../play/*.json と players/ は変更していない（検証は一時ディレクトリで実施）。

## 数値調整（2026-11-28、開発側Museのsim結果に基づく）
- sim（12構築総当たり・各110戦）でジャマーが全構築で勝率を押し上げ、ブースターが全構築で悪化したため調整：
  - ジャマー：×0.7/×0.85 → ×0.8/×0.9
  - ブースター：発動コスト energy 3 → 1、chase 条件を「距離 > target_distance.max × 1.3」に絞った
- verify_vm1.py の該当検証（6d・6e）も新数値に合わせて更新済み。ALL PASS。
