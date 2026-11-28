# RESULTS_VM7: センサー3種の追加

## 実装
- `equipment.json`: sensors に 広域 / 追尾特化 / 受動（`arc_free: true`）を仕様どおり追加（数値は仮値のまま）。
- `build.py`: `machine["scan_arc_free"] = bool(se.get("arc_free", False))` を追加。
- `engine.py`: スキャン判定を `if inside or b.m.get("scan_arc_free")` に変更。距離判定と `effective_scan_range`（ジャマー減衰）は従来どおり先に適用。
- `verify_vm1.py`: 7a〜7f を追加。
- ENGINE_VERSION は "0.2.0" のまま。`../play/*.json`・`players/` は未変更。

## 判断した点
- 受動センサーはジャマーの `jam_scan_mult` に項目が無いので減衰しない（仕様どおり）。広域も同様に項目が無く、ジャマー相手でも850のまま。
- `equipment.json` は json で書き直したため、インデント等の体裁が変わった可能性がある（内容は既存キーを保持）。
- `scan_arc_free` は全機体に入る（既存センサーは False）。log_hash は ticks のみが対象で、判定は arc_free のときだけ変わる。

## 検証
- `python3 verify_vm1.py` → ALL PASS（既存の全項目＋7a〜7f）。
- 7a フラグ / 7b 実効 scan_range（広域850・追尾450・受動500）/ 7c ジャマー非減衰 / 7d 掃引なしでも受動は背後の敵を検出、標準は検出しない、距離外は検出しない / 7e 背後検出 / 7f 既存センサーの検出は従来どおり。
- 既存の再現性テスト（verify 内の log_hash 一致）も PASS。変更前エンジンとの hash 直接比較は未実施（変更前のコピーを取っていない）。
