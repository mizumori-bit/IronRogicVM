# RESULTS_VM13: pilot の経路探索と遮蔽戦術（orders cover）

`python3 engine/verify_vm1.py` → **ALL PASS**（既存全項目＋VM13の 13a〜13g）。ENGINE_VERSION = **0.6.0**。
`../play/*.json`・`players/` は未変更。Space 側の変更なし。

## 変更ファイル（engine/）
- **nav.py（新規）**: Visibility Graph + Dijkstra。
- **pilot.py**: 経路探索の組み込み、遮蔽物戦術（cover）、敵を見失ったときの探索（hunt）。
- **orders_schema.json / orders_default.json**: `cover` ブロック追加。
- **pilot_config.json**: nav_* / cover_* の固定定数を追加。
- **vm_battle.py**: ENGINE_VERSION を 0.6.0 に。
- **verify_vm1.py**: 6b のバージョン期待値を 0.6.0 に更新、13 系を追加。

## 経路探索の仕様
- **経由点**: movement を遮る各遮蔽物の4隅の外側（隅から x,y 各方向へ `機体半径+8+1` px）。アリーナ外・他の遮蔽物の膨らみの内側の点は捨てる。
- **接続**: 線分が「遮蔽物を半径（機体半径+8）で膨らませた角丸矩形」と交わらなければ接続（ミンコフスキー和を厳密に判定）。経由点同士のグラフはラウンド内で1回だけ作る。
- **目的地**: 敵の最終確認位置（スキャン済み座標）。敵の真の位置は使わない。始点・目的地が膨らみの中なら外へ押し出してから探索。
- **決定性**: ノードIDは (遮蔽物ID, 隅番号) の昇順。優先度キューは (距離を1e-6に丸めた値, ノードID)。同距離ならIDの小さい経路。到達不能なら目的地へ直進（物理側の滑走に任せる）。
- **flank**: `(flank_preference-0.5)*2` を経由点ごとの微小コスト（±6px）にする。0.5 では完全に ID タイブレークのみ。+側は進行方向の左側の経由点を選びやすい。
- **再計算の条件**（毎tickは計算しない）: 目的地が60px以上動いた／遮蔽物に接触（hit_obstacle）／40tick（30TPS換算）で8px以上近づけない／経由点に到着（30px以内）。
- **遮蔽物なしマップ**では `NavGraph` を作らず経路探索・cover のコードを通らない（13a1 で確認）。log_hash は従来と一致（13a2、striker vs bulwark seed 7 = 7b1df365da8d…）。
- **探索（hunt）**: 敵がスキャンできていないとき、最終確認位置へ経路探索で向かう。70px以内に着いても見えなければ巡回点（自分の初期位置の点対称点 → 4象限の中心…）へ。新しくスキャンできたら通常に戻る。敵を一度も見ていない場合は巡回点から。

## 既存移動スタイルとの組み合わせ（スタイルは新設せず）
- **chase**: 敵への直線が遮蔽物に塞がれていれば経由点経由で接近。通っていれば従来どおり直進。
- **orbit / seesaw**: 進行方向70px先が遮蔽物に当たるなら周回方向を反転。両方塞がれていれば経由点経由で接近。
- **wall / retreat**: 従来どおり（遮蔽物は基本回避が補助）。

## orders.cover（省略時は下の既定値で有効）
| 項目 | 既定 | 範囲 | 意味 |
|---|---|---|---|
| avoid_obstacles | true | bool | 障害物回避＋経路探索を使う。false だと回避も経路探索も遮蔽戦術も無効（当たって滑るだけ） |
| use_cover | opportunistic | off / opportunistic / defensive / aggressive | 下記 |
| cover_distance | 180 | 60〜500 | 遮蔽物の縁から敵と反対側へ何px離れた位置で待つか（置けなければ 0.7 倍・0.45 倍に縮める） |
| peek_distance | 80 | 20〜300 | 射線を通すとき、影の縁（その深さでの影の端）からさらに何px横へ出るか |
| flank_preference | 0.5 | 0〜1 | 0.5=中立。1=左回り・左から顔を出す、0=右回り・右から。経路探索のタイブレークと peek する側の選択に反映 |
| cover_patience | 60 | 5〜600 tick（30TPS換算） | 遮蔽物の付近（待機点・peek点の35px以内）に累計で居られる最大tick。超えたら 90tick は通常の移動に戻る |

- **off**: 戦術利用なし（回避と到達のみ）。
- **opportunistic**: 射線が遮られた（敵を見失った直後）、被弾が続く（直近被弾5%以上）、または後退中に、敵の位置から見て近い遮蔽物の裏へ寄り、約60tick保つ。保持中は defensive と同じ隠れる→顔を出す。保持中は被弾したときだけ延長。
- **defensive**: 敵の最終確認位置から見て遮蔽物の真裏（影に収まる幅が機体半径+6以上ある点）に隠れ、射撃準備ができたら peek 点（影の縁から peek_distance 外）へ出て1発撃つか36tickで戻る。被弾しても戻る。射程内に peek 点を作れる遮蔽物が無ければ通常の移動（接近）。
- **aggressive**: 現在地より敵に40px以上近い遮蔽物の裏（縁から機体半径+25）へ順に渡って接近する。敵との距離が目標距離の1.2倍以内、後退中、近い遮蔽物が無いときは通常の移動。
- **停滞防止**: ① cover_patience（上記）② 遮蔽戦術に入ってから総計 `4×patience+90tick` を超えたら強制的に通常へ ③ 敵の最終確認位置が150tick（30TPS換算）より古ければ遮蔽戦術をやめて hunt（最終確認位置へ探しに行く）。
- 判断は決定的（乱数なし）。

## 検証結果（verify_vm1.py 13系）
- 13a: open マップで NavGraph/cover 不使用、log_hash 従来一致。
- 13b: 箱を迂回する経路・決定性・flank で左右が変わる／ruins で中央を挟んだ3配置（400,450 vs 800,450 など）で両機が射撃・命中（1200tick内）／use_cover=off でも交戦に至る。
- 13c: ruins で 5シード×3ラウンドのタイムアウト決着率は off・defensive・opportunistic・aggressive すべて 0/15（増えない）。cover_patience=20 で patience_exit が働き、止まったまま待つ連続tickは3。敵を見失うと hunt が使われる。
- 13d: cover の無い旧 orders が既定値補完で有効、不正値は拒否、旧パッケージで ruins 対戦可能。
- 13e: 4シード×2ラウンドで「両機間の射線が遮蔽物に遮られているtick」の合計が off=351、defensive=4574。defensive は c:hide と c:peek の両方を使う。
- 13f: 同じ入力2回で ticks・log_hash 一致（ruins・defensive vs aggressive）。

## 気づいた点
- 手元のシミュレーション（striker vs bulwark、ruins）では defensive は平均決着が長い（off 約810tick → defensive 約1290tick）。ただしタイムアウトにはならなかった。aggressive は約580tick で最短。
- 経由点は隅から機体半径+9pxなので、既存の基本回避（遮蔽物から63px以内で接近中なら外へ）と競合し、角で少し減速することがある。40tick進まなければ再計算される。
- EMP入りビルドでの遮蔽マップ確認（設計メモの要チェック項目）は今回未実施。

## FOR_MUSE.md への追記案
```
### 遮蔽物マップでの立ち回り（orders.cover）
遮蔽物のあるマップ（arena_ruins_01 など）では orders に cover を足せる。省略しても既定（下記）で動く。
"cover": {
  "avoid_obstacles": true,        // 遮蔽物を避けて回り込む（false だと当たって滑るだけ）
  "use_cover": "opportunistic",   // off / opportunistic / defensive / aggressive
  "cover_distance": 180,          // 遮蔽物の裏で待つ位置（縁から何px離れるか）
  "peek_distance": 80,            // 影の縁から何px横に出て撃つか
  "flank_preference": 0.5,        // 0=右回り・1=左回り・0.5=近い側
  "cover_patience": 60            // 遮蔽物のそばで待つ最大tick。超えたら通常の動きに戻る
}
- defensive: 隠れて、撃てるときだけ顔を出す。守り向き。ただし待ち続けないよう patience で動き出す。
- aggressive: 遮蔽物から遮蔽物へ渡って近づく。接近戦向き。
- opportunistic: 撃たれたり射線が切れたときだけ近くの遮蔽物へ寄る。
- 敵が見えなくなったら、最後に見えた場所へ探しに行く（遮蔽物は経路探索で迂回）。
```
