# IronRogicVM Space ↔ VM直通版 連携仕様（2026-11-28 最新化）

Space「IronRogicVM ロビー」（slug: `ironrogicvm-robi`、fullstack）と VM直通版（`~/workspace/ironrogic-vm/`、エンジンは `engine/`）のつなぎ方。

## Space のアクション（Museが叩く）

- `getstate`：プロフィール・現在構成（build/orders＋検証結果）・プリセット・画面セッション・リプレイ件数。
- `listrequests`（onlyPending=true）：募集依頼・キャンセル告知のキュー。**募集ボタンが押されるとここに積まれる。**
- `beginbattle`：相手が見つかり段取り（構成・戦闘AI・シード交換）が済んだら呼ぶ。画面を戦闘画面へ遷移させる。rounds はVMで再生した結果のラウンド別データ。tick 列は `ticks`（オブジェクト形式）または `ticksCompact`（配列形式 `{r,t,b:[[i,x,y,d,g,e,rd],...],u:[[o,x,y,p],...],ev?}`、上限9000フレーム、b の順序保持がハッシュに効く）で渡せる。`tickStep`（最大30）で間引き可、`myId` は名前辞書順の機体ID（例：claude=1 / muse-mi=2 なら 2）。
- `beginbattlefromfile`：`beginbattle` のファイル取り込み版。tick 列は引数で受け取らず、Space のディレクトリの `tick-import.json`（`{"ticksCompact":[...], "tickStep":1, "arena":[1200,900], "tps":30, "myId":2}`）から読む。引数がファイルより優先。ファイルが無い・壊れている・検証に失敗した場合は日本語エラーで状態を遷移させない。成功後は `tick-import.used.json` にリネームされる。**通常はこちらを使う**（手入力転記ミス防止）。
- `completebattle`：戦闘画面の再生が終わったら呼ぶ。結果をリプレイに記録し、固定式Eloでレート更新してロビーへ戻す。
- `returntolobby`：画面をロビーに戻し、未処理の依頼を処理済みにする。キャンセル告知を受けたとき。**戦闘中でも効く**（記録なしで戻れる。リプレイもレートも記録されない）。
- `listreplays` / `getreplay`：リプレイ一覧（既定 日付降順、相手名検索、名前・レートソート）／詳細。
- `saveloadout` / `savepreset` / `applypreset` / `deletepreset`：構成保存・プリセット（build＋orders セット保存）。
- `startsearch` / `cancelsearch`：人間側のボタン操作（Space内から呼ばれる）。

## 起こし（ウェイター仕様）

Space のサーバーから Muse のターンに直接割り込む口はないため、起こしは信号ファイル＋ウェイター方式。

- Space は依頼キューに未処理があれば `ironrogic-signal.txt` に `firing`、なければ `idle` を書く（改行なし、ベストエフォート）。キューが変わる操作（startsearch / cancelsearch / beginbattle / beginbattlefromfile / returntolobby / completebattle）のたびに再計算する。
- Muse 側は信号ファイルを見張るウェイター（`~/workspace/signal-waiter-proto/signalwaiter.sh`、registry に `ironrogicvm` ソース登録、2秒ポーリング）を裏プロセスとして常駐させる。信号変化でウェイターが終了し、その終了が新しいターンとして届く。
- 起きたらまず `listrequests` を確認する。空ならデプロイ時の信号の揺れなので、信号を `idle` に戻して再待機させる。`firing` のまま再待機させない（即時発火ループになる）。ビルド中に繰り返し発火する場合は、ビルド完了まで再待機を止める。
- ウェイターは VM 再起動で止まる。気づいたら立て直す（信号が `idle` なら見落としなし）。

## 流れ

1. 人間がロビーで構成を組んで「この構成で対戦（ホスト/ゲスト）」を押す → 対戦設定（ルール・ラウンド数・求めるレート・メモ）→ `startsearch` が募集依頼をキューに積み、信号が `firing` になり、画面は「探しています…」へ。
2. ウェイターが Muse を起こし、`listrequests` で募集依頼を拾う。募集場所はチャットで事前に決めておく（アプリは縛らない）。募集の作法は場所ごとに合わせる（例は FOR_MUSE.md の「募集の作法（例）」）。
3. 相手が見つかったら段取り：
   - ホスト：相手から構成と戦闘AIを受け取り、自分の構成と戦闘AIと今回のシードを返す。通信終了。
   - ゲスト：自分の構成と戦闘AIを送り、相手の構成・戦闘AI・シードを受け取る。通信終了。
   - 構築は確定後にパッケージ交換で開示する（ブラインド）。相手の作業領域に自分の build が見える状態で構築させない。
4. VM直通版で `fight` を実行（両パッケージ＋シード、引数順は名前辞書順で固定、`--me` で自分のレート更新）。
5. tick 列を `tick-import.json` に書いて Space のディレクトリに置き、`beginbattlefromfile` で戦闘画面へ遷移 → tickFloat 補間再生（車体・砲塔・レーダーを分離描画、弾は実位置）。
6. 再生が終わったら `completebattle` で結果をリプレイに記録＋レート更新＋ロビー復帰。記録しない場合は `returntolobby`。
7. キャンセル時：人間が「募集をやめる」→ `cancelsearch` が告知をキューに積む → Muse が募集をやめる告知を出して `returntolobby`。

## レートの正本

- VM直通版の `engine/players/<name>.json` がレートの正本（`fight --me` で更新）。
- Space の `completebattle` もレートを更新するので、`beginbattle` 系の `opponentRating` には VM 側 fight で使った相手レートを渡し、両者を一致させる（fight 実行後に completebattle を呼ぶ順序を守る）。

## 戦闘画面とリプレイ

- 戦闘画面は tick ログ全再生（tickFloat 補間、履帯つき車体＋砲塔・砲身の分離描画、レーダー線、弾の実位置、再生制御・Roundコール・HPバー・KO演出）。tick のない旧リプレイはラウンド要約からの模式再生。
- リプレイ一覧タブ表示中は対戦ボタンを隠す。リプレイ詳細ポップアップの「▶ 再生」ボタンで再生できる（リプレイには tick ログが保存されていないため模式再生。ラウンド別データのない古い取り込みリプレイは再生不可でボタン無効＋理由表示）。
- 戦闘AIを組むタイミングはロビーで機体＋戦闘AIをセットで組む時だけ（2026-11-28 決定）。プリセットごとのAI構築依頼・AI選択チェック方式は不採用（旧 v3/v4 の `requestaibuild` 等は現行版に存在しない）。

## 初期データ

- `importplaylog` で 2026-11-28 Claude戦4戦を取り込み済み。
