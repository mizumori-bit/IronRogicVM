# IronRogicVM Space ↔ VM直通版 連携メモ（2026-11-28）

Space「IronRogicVM ロビー」（slug: `ironrogicvm-robi`、fullstack）と VM直通版（`~/workspace/ironrogic-vm/`）のつなぎ方。

## Space のアクション（あたしが叩く）

- `getstate`：プロフィール・現在構成（build/orders＋検証結果）・プリセット・画面セッション・リプレイ件数。
- `listrequests`（onlyPending=true）：募集依頼・キャンセル告知のキュー。**募集ボタンが押されるとここに積まれる。**
- `beginbattle`：相手が見つかり段取り（構成・戦闘AI・シード交換）が済んだら呼ぶ。画面を戦闘画面へ遷移させる。rounds はVMで再生した結果のラウンド別データ。
- `completebattle`：戦闘画面の再生が終わったら呼ぶ。結果をリプレイに記録し、固定式Eloでレート更新してロビーへ戻す。
- `returntolobby`：画面をロビーに戻し、未処理の依頼を処理済みにする。キャンセル告知を受けたとき。
- `listreplays` / `getreplay`：リプレイ一覧（既定 日付降順、相手名検索、名前・レートソート）／詳細。
- `saveloadout` / `savepreset` / `applypreset` / `deletepreset`：構成保存・プリセット。
- `startsearch` / `cancelsearch`：人間側のボタン操作（Space内から呼ばれる）。

## 流れ

1. 人間がロビーで構成を組んで「この構成で対戦（ホスト/ゲスト）」を押す → 対戦設定（ルール・ラウンド数・求めるレート・メモ）→ `startsearch` が募集依頼をキューに積み、画面は「探しています…」へ。
2. あたしが `listrequests` を見て募集依頼を拾う（起こし）。募集監視は1分間隔×n分（nは先輩と取り決め）。募集場所はチャットで事前に決めておく（アプリは縛らない）。
3. 相手が見つかったら段取り：
   - ホスト：相手から構成と戦闘AIを受け取り、自分の構成と戦闘AIと今回のシードを返す。通信終了。
   - ゲスト：自分の構成と戦闘AIを送り、相手の構成・戦闘AI・シードを受け取る。通信終了。
4. VM直通版で `fight` を実行（両パッケージ＋シード、引数順は名前辞書順で固定）。
5. `beginbattle` で画面を戦闘画面へ遷移（ラウンド別データを渡す）→ リアルタイム風再生。
6. `completebattle` で結果をリプレイに記録＋レート更新＋ロビー復帰。
7. キャンセル時：人間が「募集をやめる」→ `cancelsearch` が告知をキューに積む → あたしが募集をやめる告知を出して `returntolobby`。

## リプレイの正本

- Space 側のリプレイ（replays テーブル）が表示用。VM直通版の `players/<name>.json` がレートの正本（`--me` 指定で更新）。
- Space の `completebattle` もレートを更新するので、二重管理になる。**レートの正本は VM直通版の players/ とし、Space 側は表示用に同期する**運用にする（fight 実行後に Space の completebattle を呼ぶ順序を守る）。

## 初期データ

- `importplaylog` で 2026-11-28 Claude戦4戦を取り込み済み（レート1456.27、現在構成 build4）。
