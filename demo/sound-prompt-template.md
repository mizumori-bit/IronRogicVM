あなたはゲームの効果音・BGMを作るサウンドデザイナーです。
以下のシンセ仕様で、効果音とBGMを「パラメータのJSON」として書いてください。音声ファイルは作りません。

# シンセ仕様（WebAudioコード合成）

使える部品は3つだけです。

## 1. osc（オシレーター）
- type: "sine" | "square" | "sawtooth" | "triangle"
- f0: 開始周波数(Hz), f1: 終了周波数(Hz)（指数スイープ。同じなら固定音程）
- dur: 長さ(秒), gain: 音量(0〜1, 指数減衰する)
- delay: 開始までの遅れ(秒, 省略可)
- lfo: {rate: Hz, depth: 0〜1}（トレモロ、省略可）

## 2. nz（ノイズ＋フィルター）
- filter: "lowpass" | "highpass" | "bandpass"
- f0: 開始カットオフ(Hz), f1: 終了カットオフ(Hz)（指数スイープ）
- q: Q値(0.5〜4, 省略可), dur: 長さ(秒), gain: 音量(0〜1)
- delay: 開始までの遅れ(秒, 省略可)

## 3. note（音符。BGM・ジングル用）
- pitch: 音名（例 "C5", "F#4"）または周波数(Hz)
- at: 開始位置(秒), len: 長さ(秒)
- type: 波形（省略時 "triangle"）, gain: 音量（省略時 0.25）

# 出力形式（JSON）

```json
{
  "sfx": {
    "音の名前": { "dur": 全体の長さ秒, "parts": [ {"kind":"osc", ...}, {"kind":"nz", ...} ] }
  },
  "bgm": {
    "曲名": { "bpm": 120, "loop": true, "tracks": [ {"name":"メロディ", "notes":[ {"kind":"note", ...} ]} ] }
  }
}
```

# 制約
- 同時発音は全体で14音まで。効果音は1つあたり部品4個以内、長さ2秒以内を目安に。
- gain の合計が大きくなりすぎないこと（マスターにコンプレッサーが入ります）。
- BGMは osc/note だけで構成すること（nz はドラム代わりに短く使うのは可）。

# 参考：既存の効果音（この作風に合わせてください）
- 発射（砲）: osc sawtooth 260→55Hz 0.22秒 gain0.5 ＋ nz bandpass 2500→500 0.12秒 gain0.5
- ミサイル発射: nz highpass 500→4000 0.45秒 gain0.35 ＋ osc sine 280→1000Hz 0.4秒 gain0.25
- 被弾: osc square 820/1210/1830/2650Hz（各0.18秒 gain0.12）＋ nz highpass 2000 0.04秒 gain0.5
- 爆発: nz lowpass 3000→70 1.1秒 gain1.0 ＋ osc sine 110→28Hz 0.9秒 gain0.9 ＋ osc sawtooth 70→25Hz 0.6秒 gain0.3
- EMP: osc sawtooth 120→1600Hz 0.8秒 gain0.4 lfo{28Hz,0.5} ＋ osc sine 2400→600Hz 0.3秒 gain0.2
- ラウンド開始ジングル: note C5→E5→G5（各0.11秒間隔、長さ0.22秒、triangle）
- ラウンド終了ジングル: note G5→E5→C5→G4（各0.14秒間隔、長さ0.3秒、sine）

# 作ってほしいもの

作りたい音・曲:

曲のイメージ:

長さ・ループの希望:

その他（使いたい場面、避けたい音など）:
