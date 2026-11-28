# Data Plan

## Context provenance
- `対戦や装備やPilotの仕様はAltare版が今の最新だからそれベースになってると思うけど、足並みそろってるか確認を` (verbatim build request; drove the spec-diff probe below)
- `ロビーは装備カスタム/リプレイ一覧（タブ切り替え）画面+下の方に「この構成で対戦（ホスト）」「この構成で対戦（ゲスト）」ボタン` (verbatim build request; lobby structure)
- `募集ボタン押したら「対戦相手を探しています…」画面に移行。（募集をやめるボタンを用意…）対戦相手が見つかったら、Museは段取りを整えたうえで、探しています画面から戦闘画面に遷移させる` (verbatim build request; screen state machine is server-driven so Muse can transition it via actions)
- `ホストなら相手から構成と戦闘AIを受け取って、構成と戦闘AI（公平性）と今回のシードを返し…通信終了後各自のVMで戦闘を再生する。この時の戦闘はアプリ上ではリアルタイム戦闘のように見せる` (verbatim build request; battle screen is a real-time-style playback of the exchanged package data)
- `リプレイ一覧はデフォは日付降順、対戦したプレイヤーの名前やレートでもソートや検索可能に` (verbatim build request; replay list behavior)
- `対戦ボタン（ホスト/ゲスト）はどちらも募集かける依頼を送る前にバトルルール（サーバー版と同じやつ）選択や求めるレート値などなどを設定できるように` (verbatim build request; pre-match settings sheet)
- バトルルール3種（①1対1 ②2対2チーム戦・FFあり・EXVS式総コスト制 ③バトルロイヤル）は先輩の2026-11-27の人間視点コメント（MEMORY.md引き出し経由、parent conversationにも同旨）。VMエンジン現行は1v1のみ（FOR_MUSE.md「既知の制限」）なので、ルール選択肢にはその旨を正直に注記する。

## Tested sources
### IronRogicVM repo (~/workspace/ironrogic-vm/) vs Altare版 (~/workspace/vm-battle-game/)
**Used by**: 装備カタログ・ordersスキーマ・検証ルールの正本。UIの選択肢と検証はこの実ファイルから起こす。
**Test command**: `diff` on equipment.json / game_config.json / pilot_config.json / orders_schema.json / orders_default.json / engine.py / build.py / pilot.py / orders.py / bots.py between the two repos
**Sample output**: equipment.json・game_config.json・pilot_config.json・orders_schema.json・orders_default.json・engine.py・build.py・pilot.py・orders.py は完全一致。bots.pyのみ差分7行（VM版は battle_ai import を try/except で任意化。battle_ai.py 同梱時は等価）→ **足並みは揃っている**と確認。
**Processing**: equipment.json（フレーム3/装甲4/配分3/エンジン4/武器4/センサー3/補助4、予算100・重量≤容量・補助数≤スロット・消費電力≤出力、build.py準拠）をサーバー側カタログ定数として埋め込み、検証も同ロジックで再実装。orders_schema.json の全フィールド（target_distance/retreat/movement/radar/fire、範囲・列挙・デフォルト）をPilot編集フォームに反映。

### 実戦記録 (~/workspace/ironrogic-vm/play/play-log-2026-11-28.md, players/*.json)
**Used by**: リプレイ一覧の初期行とプロフィール（本人の実記録のみ。捏造行は作らない）
**Test command**: `cat play/play-log-2026-11-28.md; cat players/muse-mi.json players/claude.json; cat play/muse-mi-build4.json muse-mi-orders4.json`
**Sample output**: 2026-11-28 Claude戦4戦（シード7〜10、全て claude 3-0勝ち、スコア 710.34/303.58・604.2/274.07・655.2/271.79・550.85/218.9）。muse-mi レート 1456.27（0勝3敗記録）、claude 1516。最新構成 build4＝標準フレーム/軽装甲（前面重視）/標準エンジン/大口径砲/高性能センサー、orders4＝距離500・遠距離火力3.0。
**Processing**: post_submit_action `importPlayLog` が冪等に（テーブル空のときだけ）プロフィール初期値と現在の構成（build4/orders4）をセットする。配布向けに初期値は汎用化済み（2026-11-28）: 名前 "player"、レート 1500、0勝0敗、リプレイは空で始める（旧仕様では上記4戦を取り込んでいた）。以後の対戦は battle 完了時にアプリが自動で記録する。

## 戦闘AIの選択チェックとAI作成依頼（2026-11-28 追記・同日訂正）
- 先行の指示（プリセット行にAI構築依頼ボタン＋AI設定済みバッジ＋実効判定）はユーザーが「指示ミス」と訂正し、下記に差し替え:
- `戦闘AIにも構築と同じようなプリセットUIがある。違いはどのAIを選択するかをチェックボックスで選ぶところと、「この構築を保存」ボタンの代わりに「現在の構築で戦闘AI作成を依頼」ボタンに変えるところ。今セットされている構築で戦闘AIを作る。AI選択のチェックボックスも含めてプリセットには構築として保存出来て、AI選択のチェックが入っていない場合は出撃しようとしても断られる。` (verbatim edit request, 訂正版)
- **AI選択チェック**: 戦闘AIパネルに「AI選択：この戦闘AIを選択する」チェックボックスを置く。loadout / presets の `ai_set` カラム（migration 0003）をこのチェック状態として流用し、コード上は `aiSelected` と呼ぶ。判定 `isAiSelected` はフラグのみを見る（orders がデフォルトと違うか等の推定はしない）。orders を手編集してもチェックは変わらない。
- **プリセット**: 保存は build＋orders＋AI選択チェックをまとめて行い、読み込みで3点セット復元。プリセット行には保存時点のチェック状態を小さく表示（「AI選択 ✓」/「AI未選択」）。プリセット行にAI作成依頼ボタンは置かない。
- **作成依頼フロー**: 戦闘AIパネルの「現在の構築で戦闘AI作成を依頼」→ クライアントが編集中の構築を saveLoadout で現在の構成として確定してから `requestAiBuild`（引数なし）が requests キューに種別 `ai_build` を積む。payload は対象の build と message（「applyCurrentAi で現在の構成に保存すること」「作成したAIの仕様をユーザーに説明すること」を明記）。Claude は listRequests で受け取り、`applyCurrentAi(orders)` で現在の構成へ書き戻す（orders 保存＋AI選択チェック ON＋未処理の ai_build 依頼を処理済みに）。
- **対戦ゲート**: ロビーの対戦ボタンは AI選択チェックが入っていなければ設定シートを開かず警告文を出す。サーバー側でも `startSearch` が同じ判定で弾く（二重防御）。`returnToLobby` / `beginBattle` が未処理依頼を一括完了するのは recruit/cancel のみ（ai_build を巻き込まない）。

## 戦闘画面の tick ログ全再生（2026-11-28 追記）
- `戦闘画面を tick ログ全再生に変えてほしい。旧VM版（Tank Royale リプレイビューア）の方式を移植する：beginbattle で全 tick ログ（必要なら3 tick に1つへ間引いた版）を渡せるようにし、戦闘画面で tickFloat 補間再生を行い、車体（d）・砲塔（g）を別々に回転描画し、弾（u）を実位置に描く。加えてサーバー版のレーダー線（rd）描画を取り入れる。再生制御は旧VM版水準（再生／一時停止・シーク・速度・ラウンド切替）を最低限そろえ、現行 Space の見た目（Round コール・HP バー・KO 演出）は tick 再生の上に重ねる。tick ログの形式は {r,t,b:[{i,x,y,d,g,e,rd}],u:[{o,x,y,p}],ev?} で、角度は自前エンジン基準（0=北・時計回り）、y は北向きなので画面では反転する。` (verbatim edit request)
- **形式の正本**: `~/workspace/ironrogic-vm/engine.py` の `_tick_record`（r=ラウンド、t=tick、b[].i は 1 始まりの bot id、x/y はアリーナ座標で y 北向き、d=車体・g=砲塔・rd=レーダーの向き〔度、0=北・時計回り〕、e=エネルギー、u[].o=弾の所有者 id・p=火力、ev は {type:"hit",by,target,p,dmg}）。アリーナは config.json の physics.arena = [1200, 900]、tps は base_tps=30。
- **移植元**: 旧VM版ビューア `~/workspace/ts-spaces/tank-royale-ripureibiyua/index.html`（tickFloat 補間・angleLerp・車体/砲塔の別回転描画・被弾フラッシュ検出・シーク/速度/ラウンドジャンプ/キーボード操作。自前エンジンの角度変換は「画面回転角 = θ−90°」）＋サーバー版 `~/workspace/vm-battle-game/viewer_page.py` のレーダー線（rd 方向へ自機色・alpha 0.25・長さ60）。
- **受け渡し**: `beginBattle` に任意フィールド ticks（上限9000フレーム）/ tickStep（間引き間隔、既定1）/ arena / tps / myId（自機の bot id、既定1）を追加。session.battleJson に一緒に保存し、getState で返す。tick ログのない旧形式の対戦は従来の模式再生にフォールバックする（sessionView が欠けたフィールドを既定値で補う）。
- **再生側**: Battle.tsx の TickBattleScreen が tickFloat 補間（位置・エネルギー線形、角度は最短回転補間）で描画。再生/一時停止・全体シーク・±1/±10 ステップ・速度 0.5/1/2/4・ラウンドジャンプ・Space/矢印キー。Round コール（3,2,1,GO）、HP バー（キャンバス上＋DOM のエネルギー HUD）、KO 爆発＋「K.O.」表示は現行 Space の演出を tick 再生に重ねる。リプレイ表への保存は従来どおりラウンド要約のみ（tick ログはセッション限り）。

## beginBattle への tick 列のコンパクト形式（2026-11-28 追記）
- `戦闘データ（tick列）の渡し方を改善して。beginbattle への tick 数値の手入力は転記ミスが避けられないので、tick 列を「コンパクトな配列形式」で渡せるようにしてほしい。` (verbatim edit request)
- **形式**: `beginBattle` に任意フィールド `ticksCompact` を追加。各要素は `{ r, t, b: [[i,x,y,d,g,e,rd], ...], u: [[o,x,y,p], ...], ev?: [...] }`。ev は現行 beginBattle の ev と同一スキーマ（`tickEventSchema`、type は文字列 max 32。現行コードに enum は無く、エンジン `_tick_record` が出す `"hit"` 等をそのまま受ける）を再利用。
- **展開**: サーバー側で従来の tickLog 形式（`{r,t,b:[{i,x,y,d,g,e,rd}],u:[{o,x,y,p}],ev?}`）に展開して `session.battleJson` へ保存（b の順序保持）。保存済み tickLog・戦闘画面は従来形式のまま不変。
- **優先順位**: `ticks` と `ticksCompact` の両方が渡された場合は `ticksCompact` を優先。どちらも無ければ従来どおりラウンド要約のみ。
- **検証**: 上限9000フレームは既存 ticks と同じ。展開後に r が 1..対戦ラウンド数内・ラウンド順序が逆行しない・同一ラウンド内で t が単調増加・b の x/y が arena 範囲内（丸め誤差ぶん tolerance 1）・b の i が自機 myId か相手 ID のみ（ラウンド内で bot id 集合は不変、自機必須）を検証し、違反はエラーにする。既存 `ticks`（オブジェクト形式）の受け付け・検証は従来どおり変更なし。

## 起こし用シグナルファイル（2026-11-28 追記）
- `起こしが必要なボタンは押されたらウェイターと同じやり方でミュゼ美を直接起こせばいい` (verbatim edit request)
- **仕組み**: ロビー（miyuzemei-norobi）の home-signal.txt と同じ。サーバーが spaceDir に `ironrogic-signal.txt` を書き（特権関数 `writeSignal`、server/src/privileged.ts）、VM 側の signalwaiter が変化を見張って Muse を起こす。中身は未処理（pending）依頼の有無から再計算：pending 1件以上で `firing`、無ければ `idle`、改行なし。
- **再計算タイミング**: pending キューが変わる全アクション（startSearch / cancelSearch / beginBattle / beginBattleFromFile / returnToLobby / completeBattle）の末尾で `refreshSignal` を呼ぶ。書き込み失敗は握りつぶす（ベストエフォート）。「前回書いた値」の控えで省略しない（ロビーの 2026-11-13 障害事例）：特権ハンドラが実ファイルを読んで同値なら書き換えない。
- **検証済み**（sandbox）: startSearch→firing、cancelSearch→firing、returnToLobby→idle、beginBattleFromFile→idle を実ファイルで確認。

## beginBattleFromFile：tick の機械的取り込み（2026-11-28 追記）
- `戦闘画面のほうは機械的に進行するべき部分が抜けてた` (verbatim user request; tick の手入力転記を無くす具体化)
- **新アクション `beginBattleFromFile`**: 引数は beginBattle と同じ（opponentName / opponentRating / oppBuild / seed / rounds / logHash、任意で tickStep / arena / tps / myId）だが tick 列は受け取らない。代わりに特権関数 `readTickImport` が spaceDir の `tick-import.json` を読む。形式は `{"ticksCompact": [...], "tickStep": 1, "arena": [1200,900], "tps": 30, "myId": 2}`（ticks 形式も可、ticksCompact 優先）。引数側で tickStep 等を指定した場合は引数を優先。
- **検証**: ファイル無し／JSON 破損／形式不正／tick 列なし・空／tick 検証失敗はすべて日本語エラーで弾き、画面状態は遷移させない。tick 検証は beginBattle の ticksCompact と共用の `validateTickFrames`。
- **消費**: 取り込み成功後に特権関数 `consumeTickImport` が `tick-import.json` → `tick-import.used.json` へリネーム（ベストエフォート）。beginBattle 本体は従来どおり併存。開始処理は `applyBattleStart` に共通化。
- **検証済み**（sandbox）: ファイル無し→エラーで searching 維持、破損 JSON→エラー、3ラウンド90フレームの ticksCompact→battle 遷移・tickLog 保存・ファイル消費を確認。beginBattle（直渡し）の回帰も確認。

## 戦闘画面の描画を旧VM版風に調整（2026-11-28 追記）
- `旧VM版みたいに戦車が走り回って砲塔も回して戦ってるって感じになるように調整頼む` (verbatim edit request)
- **移植元の描き分け**（viewer_page.py）: 車体＝機体色の矩形、砲塔＋砲身＝明灰色（#ddd）で車体と分離、レーダー線＝自機色 alpha 0.25・長さ60、弾＝所有者色の円（半径 2+p）。
- **今回の調整**（Battle.tsx の TickBattleScreen）: 機体を実寸の1.3倍で描画。車体は履帯（左右の暗い帯）＋前部グリル＋後部デッキで向きが読める大きめの矩形にし、砲塔は明灰色（#d9dcd2）＋砲口ブレーキつきの長い砲身で車体色から分離。移動には1フレーム前の補間位置への残像（alpha 0.10/0.05）を付け、弾は次フレームの最近傍と対応付けて補間。撃破時は半透明化＋従来の KO 演出。再生制御・Round コール・HP バー・KO 演出は不変。ticks=null の旧リプレイは従来の模式再生のまま。

## ロビーUI調整：対戦ボタンのタブ連動とリプレイ再生ボタン（2026-11-28 追記）
- `リプレイタブいるときはこの構成で対戦ボタンを隠してほしい。あとリプレイの再生開始ボタンがないからリプレイポップアップの下に再生ボタンが欲しいな。` (verbatim edit request)
- **対戦ボタン**: ロビーの固定フッター（ホスト/ゲスト）は装備カスタムタブのときだけ表示し、リプレイ一覧タブでは隠す（下部余白も連動）。
- **リプレイ再生**: 詳細ポップアップ下部に「▶ 再生」ボタンを追加。リプレイには tick ログが保存されていないため、再生はラウンド要約からの模式再生（BattleScreen の ticks=null フォールバック）。ラウンド別ログと相手の構成が残っているリプレイだけ有効で、それ以外は無効化＋理由表示。
- **再生モード**: BattleScreen に任意 prop `onExitReplay` を追加。指定時は結果パネルを記録なし版（ReplayResultPanel、completeBattle を呼ばない）に差し替え、上部と結果パネルに「リプレイ一覧に戻る」を出す。既存アクション・保存データは変更なし。レーダーと壁際の挙動はVM側エンジンの話として Space では触らない。

## プリセット適用フィードバック（2026-11-28 追記）
- `プリセット読み込んだ時にそれが反映されてるかわかんないから読み込んだらプリセットを適用したみたいなメッセージが出てくれるとありがたい` (verbatim edit request)
- **適用メッセージ**: プリセットの「読み込む」が成功したら、プリセット欄の先頭に緑枠の通知「✓ プリセット「（名前）」を適用しました（装備と戦闘AIに反映されています）」を出す（role=status）。従来は読み込み成功時に何も表示されず、保存メッセージと共用の地味な1行だけだった。
- **適用中バッジ**: 適用したプリセットの行に「✓ 適用中」バッジを付け、どのプリセットが現在の構成に反映されているか残り続けるようにする。装備・戦闘AIを手編集するとバッジと適用通知は消える（プリセットそのものではなくなったため）。適用したプリセットを削除した場合も消える。読み込み中はボタンを「適用中…」にして二重押しを防ぐ。サーバー側アクション・保存データは変更なし（クライアント表示のみ）。

## 補助装備（aux）効果の同期：エンジン 0.2.0（2026-11-28 追記）
- `補助装備（aux）4種の効果がエンジン側で実装された（エンジン0.2.0）ので、Space側のカタログと表示を同期してください` (verbatim edit request)
- **効果の正本**: `~/workspace/ironrogic-vm/engine/equipment.json` の aux 4種の effect（実ファイルで確認済み。ブースター booster_energy_cost は調整後の 1、ジャマーは jam_scan_mult 簡易0.8／標準0.8／高性能0.9）。server/src/catalog.ts と client/src/catalog.ts の両カタログに同じ effect オブジェクトを保持する（旧 `effect: "stage3"` は廃止）。
- **追加装甲板**: checkBuild の派生ステータスで energy_max = フレーム耐久 + energy_max_bonus の合算（engine/build.py の `fr["durability"] + fx["energy_max_bonus"]` と同じ）。クライアントの DERIVED STATS 表示も auxEnergyBonus で同じ計算をし、ボーナスがあるときは「115（+15）」と内訳を出す。
- **AUX 表示**: 機体編集の AUX セクションに効果の短い説明を表示（追加装甲板「耐久+15」、自己修復「毎tick回復（上限20）」、ブースター「一時加速×1.5」、ジャマー「相手の索敵範囲を減衰」）。「効果は stage3・現在は数値のみ」の文言は削除。
- **orders.aux.booster**: engine/orders_schema.json の aux.booster（enum off/chase/retreat/both、default both）に合わせ、Orders 型・ordersSchema（zod、欠けていれば both で補完）・ORDERS_DEFAULT・OrdersEditor の選択 UI を追加。aux キーが無い既存の保存済み orders は読み込み時に `withOrdersDefaults` で both 補完し、壊れない。

## 新武器「近接速射砲」のカタログ追加（2026-11-28 追記）
- `エンジン側に新しい武器「近接速射砲」が追加されたので、Space側のカタログにも追加してください` (verbatim edit request)
- **数値**（依頼で指定された値そのまま）: firepower_max 0.7 / spread 2.5 / bullet_speed 22 / range 320 / fire_interval 4 / gun_turn 28 / pierce 0.0 / weight 6 / cost 8 / power_use 4。server/src/catalog.ts と client/src/catalog.ts の武器一覧で機関砲の直後に追加。
- **表示経路**: 武器選択 UI は `Object.keys(WEAPONS)` を列挙し、派生ステータスは `WEAPONS[b.weapon]` を参照するため、カタログ追加だけで選択肢・ステータスに現れる。サーバー側の検証も checkBuild がカタログ照合するので追加で対応。

## 新センサー3種のカタログ追加（2026-11-28 追記）
- `エンジン側に新しいセンサー3種が追加されたので、Space側のカタログにも追加してください` (verbatim edit request)
- **数値**（依頼で指定された値そのまま）: 広域 { radar_turn: 30, scan_range: 850, weight: 8, cost: 18, power_use: 10 }／追尾特化 { radar_turn: 120, scan_range: 450, weight: 6, cost: 18, power_use: 10 }／受動 { radar_turn: 60, scan_range: 500, weight: 4, cost: 15, power_use: 4, arc_free: true }。server/src/catalog.ts と client/src/catalog.ts の両センサー一覧に追加し、SensorDef 型に任意フィールド `arc_free` を追加。
- **受動センサー**: レーダーの向きによらず距離内で検出できるセンサー。センサー選択 UI の詳細行に「向き不問で検出」の注記を表示（SENSOR_NOTES）。
- **表示経路**: センサー選択 UI は `Object.keys(SENSORS)` を列挙し、派生ステータスは `SENSORS[b.sensor]` を参照するため、カタログ追加だけで選択肢・ステータスに現れる。派生ステータスに「レーダー旋回」（radar_turn）の行を追加し、センサー詳細行にも旋回を表示。サーバー側の検証も checkBuild がカタログ照合するので追加で対応。

## Phase 4（HP/EN分離・ジェネレーター・冷却装置）のカタログ同期（2026-11-28 追記）
- `IronRogicVM ロビーに Phase 4（HP/EN分離・ジェネレーター・冷却装置）の装備カタログ同期をしてください` (verbatim edit request)
- **数値の正本**: `~/workspace/ironrogic-vm/engine/equipment.json` の generators 4種・default_generator（標準ジェネレーター）・aux 冷却装置を実ファイルで確認し、依頼文の値と一致。engine/build.py の互換ルール（generator 未指定＝標準扱いで cost/weight 無加算、明示指定時は通常加算）と effects.py の冷却合算（1 + Σ(mult−1)）も同ファイルで確認して Space 側に再実装。
- **カタログ**: server/src/catalog.ts と client/src/catalog.ts の両方に GENERATORS（標準 en_max50/回復0.08/倍率1.0・大容量 100/0.05/1.0・高効率 50/0.10/0.55・急速回復 35/0.32/1.0）と冷却装置（weight5/cost12/power4、effect {cooling_mult: 1.6}、説明「砲の熱の冷却速度×1.6（複数搭載で加算）」）を追加。AuxEffect 共用体に { cooling_mult } を追加。
- **検証**: buildSchema に generator（任意）を追加。checkBuild / checkBuildLocal は未指定時に標準ジェネレーターの性能を使いつつ cost/weight を加算しない。MachineStats / machineSchema に en_max・en_regen・fire_cost_mult・cooling_mult を追加（energy_max キーは HP最大として維持、エンジン側の命名と同じ）。
- **機体エディタ**: SENSOR の隣に GENERATOR セレクトを追加（未指定 build は標準ジェネレーター表示で読み込み、触らなければ未指定のまま保存される）。派生ステータスは「耐久（エネルギー）」→「体力」に改名（追加装甲板の +15 内訳は維持）し、「EN上限」「EN回復/tick」「発射コスト倍率」を追加、冷却装置搭載時のみ「冷却倍率」も表示。既存の保存済み build・プリセット・リプレイは generator キー無しのまま壊れない。

## ラウンド別の戦績内訳表示（2026-11-28 追記）
- `ラウンドごとの命中数や与えた・受けたダメージが見えれば、組み直しの楽しみがぐっと増す`（外部テスター藤乃の感想、parent conversation 経由）への対応。エンジン側 fight の出力（space_record）の rounds 各要素に myShots / oppShots / myHits / oppHits が追加された。
- **スキーマ**: server/src/actions.ts の roundSchema に myShots / oppShots / myHits / oppHits（任意・非負整数）を追加。roundSchema は beginBattle / beginBattleFromFile / battleSchema（session）/ completeBattle の roundsJson 保存 / getReplay で共有されるため、受け取りから保存・詳細表示まで一貫して流れる。既存リプレイ（項目なし）は従来表示のまま（内訳行を出さない）。
- **表示**: リプレイ詳細ポップアップのラウンド別に発射数（自/敵）・命中数（自/敵、自機命中率つき）を追加し、全ラウンドの発射・命中合計行を出す。戦闘画面の結果パネル（通常・リプレイ再生共通の RoundBreakdown）にも同じ内訳を小さく添える。内訳データが1件も無い対戦では何も表示しない。

## Phase 5（誘導ミサイル・EMP装置）のカタログ同期（2026-11-28 追記）
- `IronRogicVM ロビーに Phase 5（誘導ミサイル・EMP装置）の装備カタログ同期をしてください` (verbatim edit request)
- **数値の正本**: `~/workspace/ironrogic-vm/engine/equipment.json` の weapons.誘導ミサイル（firepower_max 2.0 / spread 0.0 / bullet_speed 16 / range 700 / fire_interval 16 / gun_turn 20 / pierce 0.1 / homing_turn_rate 3.0 / weight 14 / cost 28 / power_use 8）と aux.EMP装置（weight 6 / cost 15 / power_use 6、effect {emp_interval: 300, emp_duration: 45, emp_range: 400}）を実ファイルで確認し、依頼文の値と一致。orders_schema.json の aux.emp（enum on/off、default "on"）も同ファイルで確認。
- **カタログ**: server/src/catalog.ts と client/src/catalog.ts の両方に誘導ミサイル（WeaponDef に任意フィールド `homing_turn_rate` を追加）と EMP装置（AuxEffect 共用体に emp 変種を追加）を追加。武器選択 UI は `Object.keys(WEAPONS)` 列挙のため追加だけで現れ、詳細行に WEAPON_NOTES「敵を追尾する弾。毎tick最大3度曲がる」を表示。AUX セクションには AUX_EFFECT_LABELS「300tickごとにパルス。範囲400以内の敵を45tick無力化（索敵・発射不可）」を表示。
- **orders.aux.emp**: Orders 型・ordersSchema（zod、欠けていれば "on" で補完）・ORDERS_DEFAULT・withOrdersDefaults を更新し、OrdersEditor のブースター隣に EMP 切替セレクト（on/off）を追加。ブースター変更時に emp を保持する（逆も同様）。aux.emp が無い既存の保存済み orders は "on" として読み込まれ、既存 build・プリセット・リプレイは壊れない。

## マップ対応：エンジン 0.6.0（2026-11-28 追記）
- `Space側にマップ対応を入れてほしい。エンジン側（0.6.0）は実装済みで、fight --space-dir の space_record に map {id, version, sha256, obstacles} が含まれるようになっている。` (verbatim edit request)
- **マップ形式の正本**: `~/workspace/ironrogic-vm/engine/maps/arena_open_01.json` / `arena_ruins_01.json`（実ファイルで確認。ruins の遮蔽物は中央160×160が(520,370)、小型60×100が(240,180)(240,620)(900,180)(900,620)、全て blocks{movement,projectile,radar}=true）と `engine/vm_battle.py` の space_record（map = {id, version, sha256, obstacles}、engine/maps.py の map_info と同形式）。アリーナは1200×900固定。
- **カタログ**: server/src/catalog.ts と client/src/catalog.ts の両方に MAPS（arena_open_01「オープン」遮蔽なし／arena_ruins_01「廃墟アリーナ」遮蔽物5個、各 rules: ["1v1"]）を持つ。表示名は依頼文の日本語名を使う（エンジンJSONの name は英語だが表示名の指定は依頼文が正）。
- **募集**: startSearch に mapId（既定 arena_open_01）を追加。カタログに無いID／ルール非対応はエラー。session.map_id（migration 0004）と募集 payload（mapId / mapName）に保存し、listRequests は payloadJson に加えて mapId を抜き出して返す。対戦設定シートのマップ選択肢は mapsForRule(rule) で現在のルール対応分だけ表示。
- **対戦**: beginBattle / beginBattleFromFile に任意引数 map {id, version, sha256, obstacles} を追加（beginBattleFromFile は引数優先→tick-import.json の map→既定の順）。battleJson に正規化済み map を保存し、completeBattle が replays.map_id / map_json（migration 0004）へ引き継ぐ。map 無しの旧来呼び出し・旧 battleJson・旧リプレイは arena_open_01（遮蔽なし）として扱う。
- **描画**: Battle.tsx の drawObstacles が tick 再生・模式再生の両方で遮蔽物（矩形）を機体・弾の下に描く（エンジン座標 y 北向き→画面反転）。リプレイ一覧の行と詳細、戦闘画面ヘッダー、募集中画面にマップ名を表示。リプレイ再生は getReplay の map をそのまま Battle に渡す。
- **不変**: 起こし用シグナル（ironrogic-signal.txt の再計算・refreshSignal）には一切触れていない。既存リプレイ・プリセット・プロフィールは移行なしで従来どおり（新カラムは nullable で既定 null＝オープン扱い）。

## エフェクト/SE/BGM 移植（2026-11-28 追記）
- `OK。エフェクト/SE/BGMを移植してくれ。` (verbatim edit request)。材料は `~/workspace/ironrogic-vm/fx-demo/`（fx-demo.html / sound-test.html / sound-data-gemini-2026-11-28.json / bgm-musemi-2026-11-28.json）。
- **データ組み込み**: Gemini の sfx 6種と musemi の BGM 2曲は元の JSON から機械変換して `client/src/sound-data.ts` に埋め込み（手転記なし）。Gemini の BGM（grid_recon / turn_calculation）は組み込まない（依頼どおり）。
- **サウンドエンジン**（`client/src/sound.ts`）: fx-demo の SFX シンセを移植（osc/nz プリミティブ、同時発音14＋優先4、コンプレッサー、音量・ミュート）。内蔵音は cannon / missile / hit / blip / decoy / explosion / emp / roundStart / roundEnd。Gemini のデータ SFX は同じシンセのデータ駆動パート再生（osc/nz/note、LFO 対応）で鳴らす。BGM は sound-test.html の lookahead スケジューリング（ループ長は拍単位で切り上げ、note の音名→周波数変換あり）。AudioContext は最初のユーザー操作（pointerdown/keydown）で初期化。音量・ミュートは localStorage に保存。
- **BGM 割当**: musemi_battle_dm＝戦闘画面・リプレイ再生中、musemi_lobby_f＝ロビー・募集中。App が画面状態で切り替え、リプレイ再生は BattleScreen 側が戦闘曲へ切り替え（離脱でロビー曲へ復帰）。ミュート時は BGM スケジューラも止まる。
- **UI**: SoundControls（SOUND ON/OFF ボタン＋音量スライダー）をロビー・募集中画面・戦闘画面（リプレイ再生時は戻るボタンの隣）に配置。
- **エフェクト**（Battle.tsx の TickBattleScreen）: fx-demo のパーティクル（s=火花/f=閃光/m=煙、リング）を移植。マズルフラッシュ（発射検出は fx-demo 方式：前 tick に近い同一持ち主の弾がない新しい弾、判定距離45）、被弾の火花（ev hit）、KO爆発（ラウンド最終 tick で e<=0、閃光・火花・煙・リング）、EMP リング（ev emp_pulse）、デコイ射出の煙（ev decoy_launch）、デコイ被弾の火花（ev decoy_hit、前 tick の dc から位置特定）。tick の dc（デコイ本体：持ち主色の半透明円＋破線＋十字）と z（制圧領域：半透明のゆらぎ円＋回転破線、残り tick でフェード）も描画。模式再生（LegacyBattleScreen、リプレイ再生）にも発射音・マズル火花・被弾音・爆発音・ジングルを追加。
- **tick スキーマ拡張**（server/src/actions.ts、追加のみ）: tickFrameSchema / tickFrameCompactSchema に任意の dc（{o,x,y}／タプル [o,x,y]）と z（{o,x,y,r,left}／タプル [o,x,y,r,left]）を追加し、コンパクト展開でも保持。tickEventSchema に任意の bot / x / y を追加（従来は zod に落とされて emp_pulse や decoy_launch の対象・位置が失われていた）。sandbox で両形式とも dc/z・ev が getState まで保持されることを確認済み。シグナル機構・既存データには無変更。
- **効果音の割り当て結果**: unit_offline＝KO 時に explosion と重ねる（割当済み）。railgun_shot＝発射元の武器が長距離砲と判定できるため割当済み（誘導ミサイルは missile、それ以外は cannon）。target_lock / radar_ping＝自機のレーダーが索敵範囲内の相手を向いた立ち上がり（方位差30度以内）をロック取得として判定し割当済み（連呼抑制0.45秒）。shield_deflect＝ev hit の実ダメージ dmg が弾の火力 p の4割以下（装甲で大きく減衰）なら hit に重ねて割当済み。**ai_decision_shift は未割り当て**：tick データに AI の判断変化を示すイベントが無く、判定できないためデータのみ組み込み（無理な推定では鳴らさない）。

## 模式再生の機体描画を戦車型に統一（2026-11-28 追記）
- `音オッケー。見た目はNG。なんか見た目が古いのに戻ってる。戦車型になってたはずなんだがエフェクト系入れた影響？` (verbatim edit request)
- **診断**: エフェクト移植で描画が戻ったのではない。戦車型描画（履帯＋車体＋別回転の砲塔・砲身）は tick 再生（TickBattleScreen）にだけ入っており、リプレイ再生が使う模式再生（LegacyBattleScreen）の drawUnit は旧来の三角矢印＋白い砲身バーのまま残っていた。ユーザーのスクリーンショットはリプレイ再生画面で、旧描画が出ていたのが原因。
- **修正**: LegacyBattleScreen の drawUnit を TickBattleScreen と同型の戦車描画に置換。車体は移動方向（unitPos の微小時間差分）で回転し、砲塔＋砲身は敵方向へ別回転。撃破時（HP 0）は tick 再生と同じ灰色化＋赤×マーク。名前・HPバー・レーダー円・弾・火花・音まわりは不変。サーバー側・保存データは変更なし。

## リプレイへの tick ログ保存（2026-11-28 追記）
- `tick保存しよう。そうしないとリプレイ見ての戦況分析も不正確になっちゃうし。それにサーバーじゃないから数百ｋ増えるくらいは何ともないだろう。` (verbatim edit request)
- **保存**: migration 0005 で replays に ticks_json / tick_step / arena_w / arena_h / tps / my_id（全て nullable）を追加。completeBattle が battle.ticks（beginBattle / beginBattleFromFile で渡され session.battleJson に保持された tickFrameSchema 形式）をそのまま JSON で保存し、再生メタ情報も併せて記録する。tick の無い対戦は全て null。
- **取得**: getReplay が ticks（tickFrameSchema 配列、壊れていたら null）と tickStep / arenaW / arenaH / tps / myId（既定値つき）を返す。listReplays は tick 本体を返さず `hasTicks` フラグのみ追加（一覧行に「tick記録あり」表示、詳細ポップアップに「tick記録」行とフレーム数）。
- **再生**: App の playReplay が detail の ticks とメタ情報を Battle へ渡す。BattleScreen は既存の分岐どおり ticks があれば TickBattleScreen（完全再生）、無ければ LegacyBattleScreen（模式再生）にフォールバック。旧リプレイ9件は移行なしで従来どおり。
- **検証済み**（sandbox）: startSearch→beginBattle（ticksCompact、dc/z/ev 付き3フレーム）→completeBattle でリプレイ id=10 に tick 保存、getReplay で tick・メタ情報が往復すること、listReplays で hasTicks=true（新規）/ false（既存9件）を確認。旧リプレイ id=9 は ticks=null で返り模式再生フォールバックが維持される。

## デフォルト音量を 50% に変更（2026-11-28 追記）
- `SoundOnOFFあるしデフォの音量は50％あっていいな。` (verbatim edit request)
- **変更**: client/src/sound.ts の loadSettings で、localStorage に保存済み音量が無い（または不正な）場合の既定値を 0.6 → 0.5 に変更（例外時のフォールバックも同じく 0.5）。保存済み音量がある場合は従来どおりその値を使う。ミュート・マスターゲイン（volume × 0.7）・スライダーの挙動は変更なし。

## デフォルト音量 50% のバグ修正（2026-11-28 追記）
- `デフォルト音量50%の修正：client/src/sound.ts の loadSettings() で、localStorage に保存値が無い場合（getItem が null を返す）に Number(null)=0 が採用されて音量0になってしまうバグを直す。数値化の前に null を判定し、未保存時は 0.5 を返すこと。保存済み値がある場合は従来どおりその値を使う。` (verbatim edit request)
- **修正**: loadSettings で getItem の戻り値を先に null 判定し、未保存時は 0.5 を返す。保存済み値がある場合は Number 化して従来どおり範囲チェック（0..1・有限）を通す。例外時フォールバックも 0.5 のまま。

## Long-term data behavior
- **Refresh policy**: スケジュールなし。画面状態（待機/募集中/キャンセル待ち/対戦中）はDBが正本で、クライアントはポーリングで追随する。Muse（エージェント）は listRequests で未処理の募集依頼/キャンセル告知を確認し、beginBattle / returnToLobby アクションで画面を遷移させる。
- **Growth**: replays と outbox（Muse宛依頼キュー）は対戦・募集のたびに増える。loadouts はユーザーが保存した分だけ。
- **Ordering**: リプレイは既定で日時降順。相手名・レートでソート、相手名で検索可能。
- **Time semantics**: 対戦日時はイベント時刻として保存し、閲覧者のローカル時刻で表示。

## Rejected approaches
- **Tried**: 戦闘画面で本物のエンジン（Python）をアプリ内で回す
  **Why rejected**: VM直通版の設計そのものが「戦闘は各自のVMで再生」。アプリの役割はビジュアル（ロビー/探索中/戦闘の見せ方）で、戦闘画面は交換済みパッケージと結果データに基づくリアルタイム風再生表示に徹する。結果数値はClaudeが beginBattle で渡した実データのみを表示し、アプリ側で勝敗を捏造しない。
- **Tried**: 募集先（どの部屋で募集するか）をアプリに固定
  **Why rejected**: ユーザーが明示的に「アプリとしてここで募集しなさいというのは縛らない」。募集先はチャットで事前に伝える運用なので、アプリは依頼内容（ロール/ルール/希望レート/構成）を outbox に記録するだけにする。

Imagery not needed: 機体・戦闘はCanvas描画の模式図（アリーナ上の2機・レーダー・HPバー）で表現するのが本人の指定する見せ方であり、写真素材の対象がない。
