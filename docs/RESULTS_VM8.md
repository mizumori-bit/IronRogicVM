# RESULTS_VM8: HP/EN分離 + ジェネレーター・冷却装置（Phase 4）

`python3 verify_vm1.py` → **ALL PASS**（既存VM1〜VM7の検証 + VM8の (a)〜(g) ほか追加分）。ENGINE_VERSION = **0.3.0**。
変更は engine/ 内のみ（`../play/*.json`・`players/` は未変更）。

## 実装内容
- **HP / EN 分離**（engine.py）: HP は被弾（弾・衝突・壁）でのみ減り、0以下でKO。ENは発射・ブースターのコストを払う資源で、毎tick `en_regen` 回復（上限 `en_max`）。ENが尽きても死なず、`EN >= 威力×fire_cost_mult` を満たさないと撃てない。命中回収（3.0×威力）はENへ、上限は `en_max`。熱の仕組みは現行どおり。
- **ジェネレーター**（equipment.json `generators` 新設、build に `generator`）: 標準/大容量/高効率/急速回復を仕様値どおり。発射コスト = 威力×mult。ブースター発動コスト(1)はENから、multなし。
- **冷却装置**（aux）: weight5 / cost12 / power_use4 / `cooling_mult 1.6`。機体の `cooling_mult` が `cooling_rate` に掛かる。
- **観測**: me に `hp, hp_max, energy(EN), energy_max(EN最大)`（+ `en_regen, fire_cost_mult`）。敵scanに `hp, hp_max`（`energy, energy_max` はEN）。
- **tickログ**: `"e"` = HP（意味維持）、新フィールド `"en"` = EN。ラウンド結果に `"hp"`（終了時HP）を追加、`"energy"` は終了時ENに意味変更。
- **機体キー `energy_max`** は旧名のまま「HP最大」を指す（frames.durability と `energy_max_bonus` が入る）。`en_max` が EN最大。直指定 `machine` も `en_max/en_regen/fire_cost_mult/cooling_mult` を既定値（標準ジェネレーター相当）で補完。
- 自己修復はHPを回復（上限20/ラウンド維持）、追加装甲板 +15 は HP最大へ。
- pilot/bots（RefAIBot含む）: 有利不利・後退・敵瀕死・目標距離はHP基準、射撃停止はEN基準、発射可能威力は `EN/mult - 0.1`。
- verify_vm1.py: 6b のバージョン期待値を 0.3.0、6d4 をEN基準に更新。8-0〜8i を追加（下記）。

## 判断した点
1. **orders の読み替え（キー名は不変）**: `retreat.energy_below_pct / energy_diff_below / enemy_near_death_pct` と `target_distance.energy_diff_adjust` は **HP基準**。`fire.hold_when_energy_below_pct` は **EN基準**（自EN% = energy/energy_max）。orders_schema.json の doc 文言もこれに合わせた。pilot_config の `*_energy_*` 定数（finish_boost 等）もHP基準。
2. **スコア**: スコア計算（bullet_damage/ram_damage/survival/last_survivor/kill bonus）は「与えたダメージ（HP減少量）」と生死のみを使っており energy を直接参照していない。読み替えが必要だったのはタイムアウト勝者判定のみ（→HP残量）。
3. **冷却の合算**: `1 + Σ(mult-1)`（2個で 2.2）。
4. **冷却は legacy 熱モデルの機体にのみ効く**: build機体は `gun_heat_model="none"`（fire_intervalのみ）のままで、仕様「熱は現行どおり」に従い変更していない。そのため build機体に冷却装置を積んでも**現状は戦闘上の効果がない**（`cooling_mult` が machine に入るだけ）。熱ゲートへの効果は直指定 machine（legacy）で検証。build機体に熱を導入するかは別途判断が必要。
5. **★後方互換と予算（要確認）**: 仕様どおり標準ジェネレーターに cost 10 を課すと、既存 `../play/*.json` 17件中7件（opponent-pkg-v3, tester-pkg1, player-pkg3/6/7/8/9）が予算超過（105〜110 > 100）で fight 不能になる。play/ は変更不可のため、**generator キー省略時は標準ジェネレーターを cost 0 で付ける**（weight/stats は標準どおり）。明示指定 `"generator": "標準ジェネレーター"` は仕様どおり cost 10 を払う。省略時は selection に generator を書き戻さない（再検証でも同じ扱いになるため）。この例外が不要なら build.py の `gen_given` 分岐を外せばよいが、その場合は旧パッケージの一部が通らなくなる。examples/build_bulwark.json も省略時扱いで通る（明示すると予算110で超過）。
6. 既存パッケージの再戦結果は変わる（HP/EN分離＋ジェネレーター重量8加算）。fight の engine_version 警告機構は既存のまま。

## 検証結果（verify_vm1.py の追加分）
- 8-0 ジェネレーター仕様値 / 8a 被弾でHPのみ減りENは満タン、命中回収でもEN上限超えず / 8b 発射でENのみ減り(−威力)HP不変 / 8c EN回復 +en_regen/tick、上限で停止、急速回復(+0.30)・大容量(80/0.12) / 8d 高効率 3.0×0.7=2.1、ブースター−1にmult非適用 / 8e 冷却 1.6・合算2.2、熱ゲート（1.2→12tick vs 7.5tick）で射撃数増 / 8f generatorキー無しbuild・実在play 17件中build持ちが全て構築可・未知generator拒否 / 8g タイムアウトはHP残量で決着（ENが多いが負けるケースで確認）/ 8h 観測キー / 8i 追加装甲板はHP最大のみ。
- 開発中に検出・修正した不具合: me 辞書で `**boosted(machine)` の展開が `energy_max`（EN最大）をHP最大で上書きしていた（8hで検出、展開の後ろに移動して解決）。
