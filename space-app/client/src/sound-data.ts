// サウンドデータ（コード合成シンセ用のパラメータ）。音声ファイルは使わない。
// GEMINI_SFX: ~/workspace/ironrogic-vm/fx-demo/sound-data-gemini-2026-11-28.json の sfx 6種。
// BGM_SONGS: 同 bgm-musemi-2026-11-28.json の musemi_battle_dm / musemi_lobby_f。
// どちらも元の JSON から機械的に変換したもので、手で書き写していない。

export interface OscPart { kind: "osc"; type?: string; f0: number; f1?: number; dur: number; gain?: number; delay?: number; lfo?: { rate: number; depth: number }; }
export interface NzPart { kind: "nz"; filter?: string; f0: number; f1?: number; q?: number; dur: number; gain?: number; delay?: number; }
export interface NotePart { kind: "note"; pitch: string | number; at: number; len: number; type?: string; gain?: number; }
export type SoundPart = OscPart | NzPart | NotePart;
export interface SfxDef { dur: number; parts: SoundPart[]; }
export interface BgmTrack { name: string; notes: SoundPart[]; }
export interface BgmSong { bpm: number; loop: boolean; tracks: BgmTrack[]; }

export const GEMINI_SFX: Record<string, SfxDef> = {
 "ai_decision_shift": {
  "dur": 0.35,
  "parts": [
   {
    "delay": 0.0,
    "dur": 0.08,
    "f0": 440,
    "f1": 880,
    "gain": 0.2,
    "kind": "osc",
    "type": "triangle"
   },
   {
    "delay": 0.09,
    "dur": 0.06,
    "f0": 1174.66,
    "f1": 1174.66,
    "gain": 0.12,
    "kind": "osc",
    "type": "square"
   },
   {
    "delay": 0.16,
    "dur": 0.18,
    "f0": 1567.98,
    "f1": 1567.98,
    "gain": 0.15,
    "kind": "osc",
    "type": "sine"
   }
  ]
 },
 "radar_ping": {
  "dur": 0.65,
  "parts": [
   {
    "delay": 0.0,
    "dur": 0.45,
    "f0": 1975.53,
    "f1": 1975.53,
    "gain": 0.16,
    "kind": "osc",
    "type": "sine"
   },
   {
    "delay": 0.08,
    "dur": 0.55,
    "f0": 987.77,
    "f1": 987.77,
    "gain": 0.1,
    "kind": "osc",
    "type": "triangle"
   }
  ]
 },
 "railgun_shot": {
  "dur": 0.32,
  "parts": [
   {
    "delay": 0.0,
    "dur": 0.14,
    "f0": 1800,
    "f1": 110,
    "gain": 0.35,
    "kind": "osc",
    "type": "sawtooth"
   },
   {
    "delay": 0.0,
    "dur": 0.18,
    "f0": 3200,
    "f1": 600,
    "filter": "bandpass",
    "gain": 0.32,
    "kind": "nz",
    "q": 2.5
   },
   {
    "delay": 0.01,
    "dur": 0.25,
    "f0": 140,
    "f1": 42,
    "gain": 0.4,
    "kind": "osc",
    "type": "sine"
   }
  ]
 },
 "shield_deflect": {
  "dur": 0.36,
  "parts": [
   {
    "delay": 0.0,
    "dur": 0.22,
    "f0": 620,
    "f1": 930,
    "gain": 0.24,
    "kind": "osc",
    "lfo": {
     "depth": 0.6,
     "rate": 32
    },
    "type": "triangle"
   },
   {
    "delay": 0.02,
    "dur": 0.28,
    "f0": 1860,
    "f1": 1240,
    "gain": 0.14,
    "kind": "osc",
    "type": "sine"
   },
   {
    "delay": 0.0,
    "dur": 0.08,
    "f0": 2800,
    "f1": 4500,
    "filter": "highpass",
    "gain": 0.18,
    "kind": "nz",
    "q": 1.5
   }
  ]
 },
 "target_lock": {
  "dur": 0.28,
  "parts": [
   {
    "delay": 0.0,
    "dur": 0.05,
    "f0": 1320,
    "f1": 1320,
    "gain": 0.16,
    "kind": "osc",
    "type": "square"
   },
   {
    "delay": 0.07,
    "dur": 0.05,
    "f0": 1760,
    "f1": 1760,
    "gain": 0.16,
    "kind": "osc",
    "type": "square"
   },
   {
    "delay": 0.14,
    "dur": 0.14,
    "f0": 2640,
    "f1": 2640,
    "gain": 0.14,
    "kind": "osc",
    "type": "sine"
   }
  ]
 },
 "unit_offline": {
  "dur": 0.9,
  "parts": [
   {
    "delay": 0.0,
    "dur": 0.85,
    "f0": 320,
    "f1": 36,
    "gain": 0.32,
    "kind": "osc",
    "lfo": {
     "depth": 0.4,
     "rate": 14
    },
    "type": "sawtooth"
   },
   {
    "delay": 0.0,
    "dur": 0.6,
    "f0": 640,
    "f1": 55,
    "gain": 0.15,
    "kind": "osc",
    "type": "square"
   },
   {
    "delay": 0.05,
    "dur": 0.75,
    "f0": 1400,
    "f1": 90,
    "filter": "lowpass",
    "gain": 0.35,
    "kind": "nz",
    "q": 1.2
   }
  ]
 }
};

export const BGM_SONGS: Record<string, BgmSong> = {
 "musemi_battle_dm": {
  "bpm": 140,
  "loop": true,
  "tracks": [
   {
    "name": "lead",
    "notes": [
     {
      "kind": "note",
      "pitch": "A4",
      "at": 0.0,
      "len": 0.429,
      "type": "sine",
      "gain": 0.17
     },
     {
      "kind": "note",
      "pitch": "F4",
      "at": 0.429,
      "len": 0.214,
      "type": "sine",
      "gain": 0.17
     },
     {
      "kind": "note",
      "pitch": "G4",
      "at": 0.643,
      "len": 0.214,
      "type": "sine",
      "gain": 0.17
     },
     {
      "kind": "note",
      "pitch": "A4",
      "at": 0.857,
      "len": 0.429,
      "type": "sine",
      "gain": 0.17
     },
     {
      "kind": "note",
      "pitch": "D5",
      "at": 1.286,
      "len": 0.429,
      "type": "sine",
      "gain": 0.17
     },
     {
      "kind": "note",
      "pitch": "C5",
      "at": 1.714,
      "len": 0.214,
      "type": "sine",
      "gain": 0.17
     },
     {
      "kind": "note",
      "pitch": "Bb4",
      "at": 1.929,
      "len": 0.214,
      "type": "sine",
      "gain": 0.17
     },
     {
      "kind": "note",
      "pitch": "A4",
      "at": 2.143,
      "len": 0.643,
      "type": "sine",
      "gain": 0.17
     },
     {
      "kind": "note",
      "pitch": "F4",
      "at": 2.786,
      "len": 0.214,
      "type": "sine",
      "gain": 0.17
     },
     {
      "kind": "note",
      "pitch": "G4",
      "at": 3.0,
      "len": 0.429,
      "type": "sine",
      "gain": 0.17
     },
     {
      "kind": "note",
      "pitch": "Bb4",
      "at": 3.429,
      "len": 0.429,
      "type": "sine",
      "gain": 0.17
     },
     {
      "kind": "note",
      "pitch": "D5",
      "at": 3.857,
      "len": 0.214,
      "type": "sine",
      "gain": 0.17
     },
     {
      "kind": "note",
      "pitch": "F5",
      "at": 4.071,
      "len": 0.429,
      "type": "sine",
      "gain": 0.17
     },
     {
      "kind": "note",
      "pitch": "Eb5",
      "at": 4.5,
      "len": 0.214,
      "type": "sine",
      "gain": 0.17
     },
     {
      "kind": "note",
      "pitch": "D5",
      "at": 4.714,
      "len": 0.429,
      "type": "sine",
      "gain": 0.17
     },
     {
      "kind": "note",
      "pitch": "E5",
      "at": 5.143,
      "len": 0.429,
      "type": "sine",
      "gain": 0.17
     },
     {
      "kind": "note",
      "pitch": "G5",
      "at": 5.571,
      "len": 0.214,
      "type": "sine",
      "gain": 0.17
     },
     {
      "kind": "note",
      "pitch": "E5",
      "at": 5.786,
      "len": 0.214,
      "type": "sine",
      "gain": 0.17
     },
     {
      "kind": "note",
      "pitch": "C5",
      "at": 6.0,
      "len": 0.857,
      "type": "sine",
      "gain": 0.17
     },
     {
      "kind": "note",
      "pitch": "A4",
      "at": 6.857,
      "len": 0.429,
      "type": "sine",
      "gain": 0.17
     },
     {
      "kind": "note",
      "pitch": "F4",
      "at": 7.286,
      "len": 0.214,
      "type": "sine",
      "gain": 0.17
     },
     {
      "kind": "note",
      "pitch": "G4",
      "at": 7.5,
      "len": 0.214,
      "type": "sine",
      "gain": 0.17
     },
     {
      "kind": "note",
      "pitch": "A4",
      "at": 7.714,
      "len": 0.429,
      "type": "sine",
      "gain": 0.17
     },
     {
      "kind": "note",
      "pitch": "D5",
      "at": 8.143,
      "len": 0.429,
      "type": "sine",
      "gain": 0.17
     },
     {
      "kind": "note",
      "pitch": "F5",
      "at": 8.571,
      "len": 0.643,
      "type": "sine",
      "gain": 0.17
     },
     {
      "kind": "note",
      "pitch": "E5",
      "at": 9.214,
      "len": 0.214,
      "type": "sine",
      "gain": 0.17
     },
     {
      "kind": "note",
      "pitch": "D5",
      "at": 9.429,
      "len": 0.429,
      "type": "sine",
      "gain": 0.17
     },
     {
      "kind": "note",
      "pitch": "C#5",
      "at": 9.857,
      "len": 0.429,
      "type": "sine",
      "gain": 0.17
     },
     {
      "kind": "note",
      "pitch": "D5",
      "at": 10.286,
      "len": 0.429,
      "type": "sine",
      "gain": 0.17
     },
     {
      "kind": "note",
      "pitch": "Bb4",
      "at": 10.714,
      "len": 0.214,
      "type": "sine",
      "gain": 0.17
     },
     {
      "kind": "note",
      "pitch": "A4",
      "at": 10.929,
      "len": 0.214,
      "type": "sine",
      "gain": 0.17
     },
     {
      "kind": "note",
      "pitch": "Bb4",
      "at": 11.143,
      "len": 0.429,
      "type": "sine",
      "gain": 0.17
     },
     {
      "kind": "note",
      "pitch": "C5",
      "at": 11.571,
      "len": 0.429,
      "type": "sine",
      "gain": 0.17
     },
     {
      "kind": "note",
      "pitch": "C#5",
      "at": 12.0,
      "len": 0.857,
      "type": "sine",
      "gain": 0.17
     },
     {
      "kind": "note",
      "pitch": "E5",
      "at": 12.857,
      "len": 0.429,
      "type": "sine",
      "gain": 0.17
     },
     {
      "kind": "note",
      "pitch": "A4",
      "at": 13.286,
      "len": 0.429,
      "type": "sine",
      "gain": 0.17
     }
    ]
   },
   {
    "name": "bass",
    "notes": [
     {
      "kind": "note",
      "pitch": "D2",
      "at": 0.0,
      "len": 0.171,
      "type": "triangle",
      "gain": 0.26
     },
     {
      "kind": "note",
      "pitch": "D2",
      "at": 0.214,
      "len": 0.171,
      "type": "triangle",
      "gain": 0.2
     },
     {
      "kind": "note",
      "pitch": "D2",
      "at": 0.429,
      "len": 0.171,
      "type": "triangle",
      "gain": 0.26
     },
     {
      "kind": "note",
      "pitch": "A2",
      "at": 0.643,
      "len": 0.171,
      "type": "triangle",
      "gain": 0.2
     },
     {
      "kind": "note",
      "pitch": "D2",
      "at": 0.857,
      "len": 0.171,
      "type": "triangle",
      "gain": 0.26
     },
     {
      "kind": "note",
      "pitch": "D2",
      "at": 1.071,
      "len": 0.171,
      "type": "triangle",
      "gain": 0.2
     },
     {
      "kind": "note",
      "pitch": "D2",
      "at": 1.286,
      "len": 0.171,
      "type": "triangle",
      "gain": 0.26
     },
     {
      "kind": "note",
      "pitch": "A2",
      "at": 1.5,
      "len": 0.171,
      "type": "triangle",
      "gain": 0.2
     },
     {
      "kind": "note",
      "pitch": "D2",
      "at": 1.714,
      "len": 0.171,
      "type": "triangle",
      "gain": 0.26
     },
     {
      "kind": "note",
      "pitch": "D2",
      "at": 1.929,
      "len": 0.171,
      "type": "triangle",
      "gain": 0.2
     },
     {
      "kind": "note",
      "pitch": "D2",
      "at": 2.143,
      "len": 0.171,
      "type": "triangle",
      "gain": 0.26
     },
     {
      "kind": "note",
      "pitch": "A2",
      "at": 2.357,
      "len": 0.171,
      "type": "triangle",
      "gain": 0.2
     },
     {
      "kind": "note",
      "pitch": "D2",
      "at": 2.571,
      "len": 0.171,
      "type": "triangle",
      "gain": 0.26
     },
     {
      "kind": "note",
      "pitch": "D2",
      "at": 2.786,
      "len": 0.171,
      "type": "triangle",
      "gain": 0.2
     },
     {
      "kind": "note",
      "pitch": "D2",
      "at": 3.0,
      "len": 0.171,
      "type": "triangle",
      "gain": 0.26
     },
     {
      "kind": "note",
      "pitch": "A2",
      "at": 3.214,
      "len": 0.171,
      "type": "triangle",
      "gain": 0.2
     },
     {
      "kind": "note",
      "pitch": "Bb1",
      "at": 3.429,
      "len": 0.171,
      "type": "triangle",
      "gain": 0.26
     },
     {
      "kind": "note",
      "pitch": "Bb1",
      "at": 3.643,
      "len": 0.171,
      "type": "triangle",
      "gain": 0.2
     },
     {
      "kind": "note",
      "pitch": "Bb1",
      "at": 3.857,
      "len": 0.171,
      "type": "triangle",
      "gain": 0.26
     },
     {
      "kind": "note",
      "pitch": "F2",
      "at": 4.071,
      "len": 0.171,
      "type": "triangle",
      "gain": 0.2
     },
     {
      "kind": "note",
      "pitch": "Bb1",
      "at": 4.286,
      "len": 0.171,
      "type": "triangle",
      "gain": 0.26
     },
     {
      "kind": "note",
      "pitch": "Bb1",
      "at": 4.5,
      "len": 0.171,
      "type": "triangle",
      "gain": 0.2
     },
     {
      "kind": "note",
      "pitch": "Bb1",
      "at": 4.714,
      "len": 0.171,
      "type": "triangle",
      "gain": 0.26
     },
     {
      "kind": "note",
      "pitch": "F2",
      "at": 4.929,
      "len": 0.171,
      "type": "triangle",
      "gain": 0.2
     },
     {
      "kind": "note",
      "pitch": "C2",
      "at": 5.143,
      "len": 0.171,
      "type": "triangle",
      "gain": 0.26
     },
     {
      "kind": "note",
      "pitch": "C2",
      "at": 5.357,
      "len": 0.171,
      "type": "triangle",
      "gain": 0.2
     },
     {
      "kind": "note",
      "pitch": "C2",
      "at": 5.571,
      "len": 0.171,
      "type": "triangle",
      "gain": 0.26
     },
     {
      "kind": "note",
      "pitch": "G2",
      "at": 5.786,
      "len": 0.171,
      "type": "triangle",
      "gain": 0.2
     },
     {
      "kind": "note",
      "pitch": "C2",
      "at": 6.0,
      "len": 0.171,
      "type": "triangle",
      "gain": 0.26
     },
     {
      "kind": "note",
      "pitch": "C2",
      "at": 6.214,
      "len": 0.171,
      "type": "triangle",
      "gain": 0.2
     },
     {
      "kind": "note",
      "pitch": "C2",
      "at": 6.429,
      "len": 0.171,
      "type": "triangle",
      "gain": 0.26
     },
     {
      "kind": "note",
      "pitch": "G2",
      "at": 6.643,
      "len": 0.171,
      "type": "triangle",
      "gain": 0.2
     },
     {
      "kind": "note",
      "pitch": "D2",
      "at": 6.857,
      "len": 0.171,
      "type": "triangle",
      "gain": 0.26
     },
     {
      "kind": "note",
      "pitch": "D2",
      "at": 7.071,
      "len": 0.171,
      "type": "triangle",
      "gain": 0.2
     },
     {
      "kind": "note",
      "pitch": "D2",
      "at": 7.286,
      "len": 0.171,
      "type": "triangle",
      "gain": 0.26
     },
     {
      "kind": "note",
      "pitch": "A2",
      "at": 7.5,
      "len": 0.171,
      "type": "triangle",
      "gain": 0.2
     },
     {
      "kind": "note",
      "pitch": "D2",
      "at": 7.714,
      "len": 0.171,
      "type": "triangle",
      "gain": 0.26
     },
     {
      "kind": "note",
      "pitch": "D2",
      "at": 7.929,
      "len": 0.171,
      "type": "triangle",
      "gain": 0.2
     },
     {
      "kind": "note",
      "pitch": "D2",
      "at": 8.143,
      "len": 0.171,
      "type": "triangle",
      "gain": 0.26
     },
     {
      "kind": "note",
      "pitch": "A2",
      "at": 8.357,
      "len": 0.171,
      "type": "triangle",
      "gain": 0.2
     },
     {
      "kind": "note",
      "pitch": "D2",
      "at": 8.571,
      "len": 0.171,
      "type": "triangle",
      "gain": 0.26
     },
     {
      "kind": "note",
      "pitch": "D2",
      "at": 8.786,
      "len": 0.171,
      "type": "triangle",
      "gain": 0.2
     },
     {
      "kind": "note",
      "pitch": "D2",
      "at": 9.0,
      "len": 0.171,
      "type": "triangle",
      "gain": 0.26
     },
     {
      "kind": "note",
      "pitch": "A2",
      "at": 9.214,
      "len": 0.171,
      "type": "triangle",
      "gain": 0.2
     },
     {
      "kind": "note",
      "pitch": "D2",
      "at": 9.429,
      "len": 0.171,
      "type": "triangle",
      "gain": 0.26
     },
     {
      "kind": "note",
      "pitch": "D2",
      "at": 9.643,
      "len": 0.171,
      "type": "triangle",
      "gain": 0.2
     },
     {
      "kind": "note",
      "pitch": "D2",
      "at": 9.857,
      "len": 0.171,
      "type": "triangle",
      "gain": 0.26
     },
     {
      "kind": "note",
      "pitch": "A2",
      "at": 10.071,
      "len": 0.171,
      "type": "triangle",
      "gain": 0.2
     },
     {
      "kind": "note",
      "pitch": "Bb1",
      "at": 10.286,
      "len": 0.171,
      "type": "triangle",
      "gain": 0.26
     },
     {
      "kind": "note",
      "pitch": "Bb1",
      "at": 10.5,
      "len": 0.171,
      "type": "triangle",
      "gain": 0.2
     },
     {
      "kind": "note",
      "pitch": "Bb1",
      "at": 10.714,
      "len": 0.171,
      "type": "triangle",
      "gain": 0.26
     },
     {
      "kind": "note",
      "pitch": "F2",
      "at": 10.929,
      "len": 0.171,
      "type": "triangle",
      "gain": 0.2
     },
     {
      "kind": "note",
      "pitch": "Bb1",
      "at": 11.143,
      "len": 0.171,
      "type": "triangle",
      "gain": 0.26
     },
     {
      "kind": "note",
      "pitch": "Bb1",
      "at": 11.357,
      "len": 0.171,
      "type": "triangle",
      "gain": 0.2
     },
     {
      "kind": "note",
      "pitch": "Bb1",
      "at": 11.571,
      "len": 0.171,
      "type": "triangle",
      "gain": 0.26
     },
     {
      "kind": "note",
      "pitch": "F2",
      "at": 11.786,
      "len": 0.171,
      "type": "triangle",
      "gain": 0.2
     },
     {
      "kind": "note",
      "pitch": "A1",
      "at": 12.0,
      "len": 0.171,
      "type": "triangle",
      "gain": 0.26
     },
     {
      "kind": "note",
      "pitch": "A1",
      "at": 12.214,
      "len": 0.171,
      "type": "triangle",
      "gain": 0.2
     },
     {
      "kind": "note",
      "pitch": "A1",
      "at": 12.429,
      "len": 0.171,
      "type": "triangle",
      "gain": 0.26
     },
     {
      "kind": "note",
      "pitch": "E2",
      "at": 12.643,
      "len": 0.171,
      "type": "triangle",
      "gain": 0.2
     },
     {
      "kind": "note",
      "pitch": "A1",
      "at": 12.857,
      "len": 0.171,
      "type": "triangle",
      "gain": 0.26
     },
     {
      "kind": "note",
      "pitch": "A1",
      "at": 13.071,
      "len": 0.171,
      "type": "triangle",
      "gain": 0.2
     },
     {
      "kind": "note",
      "pitch": "A1",
      "at": 13.286,
      "len": 0.171,
      "type": "triangle",
      "gain": 0.26
     },
     {
      "kind": "note",
      "pitch": "E2",
      "at": 13.5,
      "len": 0.171,
      "type": "triangle",
      "gain": 0.2
     }
    ]
   },
   {
    "name": "arp",
    "notes": [
     {
      "kind": "note",
      "pitch": "D3",
      "at": 0.0,
      "len": 0.129,
      "type": "square",
      "gain": 0.06
     },
     {
      "kind": "note",
      "pitch": "F3",
      "at": 0.214,
      "len": 0.129,
      "type": "square",
      "gain": 0.06
     },
     {
      "kind": "note",
      "pitch": "A3",
      "at": 0.429,
      "len": 0.129,
      "type": "square",
      "gain": 0.06
     },
     {
      "kind": "note",
      "pitch": "F3",
      "at": 0.643,
      "len": 0.129,
      "type": "square",
      "gain": 0.06
     },
     {
      "kind": "note",
      "pitch": "D3",
      "at": 0.857,
      "len": 0.129,
      "type": "square",
      "gain": 0.06
     },
     {
      "kind": "note",
      "pitch": "F3",
      "at": 1.071,
      "len": 0.129,
      "type": "square",
      "gain": 0.06
     },
     {
      "kind": "note",
      "pitch": "A3",
      "at": 1.286,
      "len": 0.129,
      "type": "square",
      "gain": 0.06
     },
     {
      "kind": "note",
      "pitch": "F3",
      "at": 1.5,
      "len": 0.129,
      "type": "square",
      "gain": 0.06
     },
     {
      "kind": "note",
      "pitch": "D3",
      "at": 1.714,
      "len": 0.129,
      "type": "square",
      "gain": 0.06
     },
     {
      "kind": "note",
      "pitch": "F3",
      "at": 1.929,
      "len": 0.129,
      "type": "square",
      "gain": 0.06
     },
     {
      "kind": "note",
      "pitch": "A3",
      "at": 2.143,
      "len": 0.129,
      "type": "square",
      "gain": 0.06
     },
     {
      "kind": "note",
      "pitch": "F3",
      "at": 2.357,
      "len": 0.129,
      "type": "square",
      "gain": 0.06
     },
     {
      "kind": "note",
      "pitch": "D3",
      "at": 2.571,
      "len": 0.129,
      "type": "square",
      "gain": 0.06
     },
     {
      "kind": "note",
      "pitch": "F3",
      "at": 2.786,
      "len": 0.129,
      "type": "square",
      "gain": 0.06
     },
     {
      "kind": "note",
      "pitch": "A3",
      "at": 3.0,
      "len": 0.129,
      "type": "square",
      "gain": 0.06
     },
     {
      "kind": "note",
      "pitch": "F3",
      "at": 3.214,
      "len": 0.129,
      "type": "square",
      "gain": 0.06
     },
     {
      "kind": "note",
      "pitch": "Bb2",
      "at": 3.429,
      "len": 0.129,
      "type": "square",
      "gain": 0.06
     },
     {
      "kind": "note",
      "pitch": "D3",
      "at": 3.643,
      "len": 0.129,
      "type": "square",
      "gain": 0.06
     },
     {
      "kind": "note",
      "pitch": "F3",
      "at": 3.857,
      "len": 0.129,
      "type": "square",
      "gain": 0.06
     },
     {
      "kind": "note",
      "pitch": "D3",
      "at": 4.071,
      "len": 0.129,
      "type": "square",
      "gain": 0.06
     },
     {
      "kind": "note",
      "pitch": "Bb2",
      "at": 4.286,
      "len": 0.129,
      "type": "square",
      "gain": 0.06
     },
     {
      "kind": "note",
      "pitch": "D3",
      "at": 4.5,
      "len": 0.129,
      "type": "square",
      "gain": 0.06
     },
     {
      "kind": "note",
      "pitch": "F3",
      "at": 4.714,
      "len": 0.129,
      "type": "square",
      "gain": 0.06
     },
     {
      "kind": "note",
      "pitch": "D3",
      "at": 4.929,
      "len": 0.129,
      "type": "square",
      "gain": 0.06
     },
     {
      "kind": "note",
      "pitch": "C3",
      "at": 5.143,
      "len": 0.129,
      "type": "square",
      "gain": 0.06
     },
     {
      "kind": "note",
      "pitch": "E3",
      "at": 5.357,
      "len": 0.129,
      "type": "square",
      "gain": 0.06
     },
     {
      "kind": "note",
      "pitch": "G3",
      "at": 5.571,
      "len": 0.129,
      "type": "square",
      "gain": 0.06
     },
     {
      "kind": "note",
      "pitch": "E3",
      "at": 5.786,
      "len": 0.129,
      "type": "square",
      "gain": 0.06
     },
     {
      "kind": "note",
      "pitch": "C3",
      "at": 6.0,
      "len": 0.129,
      "type": "square",
      "gain": 0.06
     },
     {
      "kind": "note",
      "pitch": "E3",
      "at": 6.214,
      "len": 0.129,
      "type": "square",
      "gain": 0.06
     },
     {
      "kind": "note",
      "pitch": "G3",
      "at": 6.429,
      "len": 0.129,
      "type": "square",
      "gain": 0.06
     },
     {
      "kind": "note",
      "pitch": "E3",
      "at": 6.643,
      "len": 0.129,
      "type": "square",
      "gain": 0.06
     },
     {
      "kind": "note",
      "pitch": "D3",
      "at": 6.857,
      "len": 0.129,
      "type": "square",
      "gain": 0.06
     },
     {
      "kind": "note",
      "pitch": "F3",
      "at": 7.071,
      "len": 0.129,
      "type": "square",
      "gain": 0.06
     },
     {
      "kind": "note",
      "pitch": "A3",
      "at": 7.286,
      "len": 0.129,
      "type": "square",
      "gain": 0.06
     },
     {
      "kind": "note",
      "pitch": "F3",
      "at": 7.5,
      "len": 0.129,
      "type": "square",
      "gain": 0.06
     },
     {
      "kind": "note",
      "pitch": "D3",
      "at": 7.714,
      "len": 0.129,
      "type": "square",
      "gain": 0.06
     },
     {
      "kind": "note",
      "pitch": "F3",
      "at": 7.929,
      "len": 0.129,
      "type": "square",
      "gain": 0.06
     },
     {
      "kind": "note",
      "pitch": "A3",
      "at": 8.143,
      "len": 0.129,
      "type": "square",
      "gain": 0.06
     },
     {
      "kind": "note",
      "pitch": "F3",
      "at": 8.357,
      "len": 0.129,
      "type": "square",
      "gain": 0.06
     },
     {
      "kind": "note",
      "pitch": "D3",
      "at": 8.571,
      "len": 0.129,
      "type": "square",
      "gain": 0.06
     },
     {
      "kind": "note",
      "pitch": "F3",
      "at": 8.786,
      "len": 0.129,
      "type": "square",
      "gain": 0.06
     },
     {
      "kind": "note",
      "pitch": "A3",
      "at": 9.0,
      "len": 0.129,
      "type": "square",
      "gain": 0.06
     },
     {
      "kind": "note",
      "pitch": "F3",
      "at": 9.214,
      "len": 0.129,
      "type": "square",
      "gain": 0.06
     },
     {
      "kind": "note",
      "pitch": "D3",
      "at": 9.429,
      "len": 0.129,
      "type": "square",
      "gain": 0.06
     },
     {
      "kind": "note",
      "pitch": "F3",
      "at": 9.643,
      "len": 0.129,
      "type": "square",
      "gain": 0.06
     },
     {
      "kind": "note",
      "pitch": "A3",
      "at": 9.857,
      "len": 0.129,
      "type": "square",
      "gain": 0.06
     },
     {
      "kind": "note",
      "pitch": "F3",
      "at": 10.071,
      "len": 0.129,
      "type": "square",
      "gain": 0.06
     },
     {
      "kind": "note",
      "pitch": "Bb2",
      "at": 10.286,
      "len": 0.129,
      "type": "square",
      "gain": 0.06
     },
     {
      "kind": "note",
      "pitch": "D3",
      "at": 10.5,
      "len": 0.129,
      "type": "square",
      "gain": 0.06
     },
     {
      "kind": "note",
      "pitch": "F3",
      "at": 10.714,
      "len": 0.129,
      "type": "square",
      "gain": 0.06
     },
     {
      "kind": "note",
      "pitch": "D3",
      "at": 10.929,
      "len": 0.129,
      "type": "square",
      "gain": 0.06
     },
     {
      "kind": "note",
      "pitch": "Bb2",
      "at": 11.143,
      "len": 0.129,
      "type": "square",
      "gain": 0.06
     },
     {
      "kind": "note",
      "pitch": "D3",
      "at": 11.357,
      "len": 0.129,
      "type": "square",
      "gain": 0.06
     },
     {
      "kind": "note",
      "pitch": "F3",
      "at": 11.571,
      "len": 0.129,
      "type": "square",
      "gain": 0.06
     },
     {
      "kind": "note",
      "pitch": "D3",
      "at": 11.786,
      "len": 0.129,
      "type": "square",
      "gain": 0.06
     },
     {
      "kind": "note",
      "pitch": "A2",
      "at": 12.0,
      "len": 0.129,
      "type": "square",
      "gain": 0.06
     },
     {
      "kind": "note",
      "pitch": "C#3",
      "at": 12.214,
      "len": 0.129,
      "type": "square",
      "gain": 0.06
     },
     {
      "kind": "note",
      "pitch": "E3",
      "at": 12.429,
      "len": 0.129,
      "type": "square",
      "gain": 0.06
     },
     {
      "kind": "note",
      "pitch": "C#3",
      "at": 12.643,
      "len": 0.129,
      "type": "square",
      "gain": 0.06
     },
     {
      "kind": "note",
      "pitch": "A2",
      "at": 12.857,
      "len": 0.129,
      "type": "square",
      "gain": 0.06
     },
     {
      "kind": "note",
      "pitch": "C#3",
      "at": 13.071,
      "len": 0.129,
      "type": "square",
      "gain": 0.06
     },
     {
      "kind": "note",
      "pitch": "E3",
      "at": 13.286,
      "len": 0.129,
      "type": "square",
      "gain": 0.06
     },
     {
      "kind": "note",
      "pitch": "C#3",
      "at": 13.5,
      "len": 0.129,
      "type": "square",
      "gain": 0.06
     }
    ]
   },
   {
    "name": "perc",
    "notes": [
     {
      "kind": "osc",
      "type": "sine",
      "f0": 150,
      "f1": 40,
      "dur": 0.12,
      "gain": 0.32,
      "delay": 0.0
     },
     {
      "kind": "osc",
      "type": "sine",
      "f0": 150,
      "f1": 40,
      "dur": 0.12,
      "gain": 0.32,
      "delay": 0.429
     },
     {
      "kind": "osc",
      "type": "sine",
      "f0": 150,
      "f1": 40,
      "dur": 0.12,
      "gain": 0.32,
      "delay": 0.857
     },
     {
      "kind": "osc",
      "type": "sine",
      "f0": 150,
      "f1": 40,
      "dur": 0.12,
      "gain": 0.32,
      "delay": 1.286
     },
     {
      "kind": "nz",
      "filter": "bandpass",
      "f0": 2000,
      "f1": 1200,
      "q": 1.5,
      "dur": 0.09,
      "gain": 0.13,
      "delay": 0.429
     },
     {
      "kind": "nz",
      "filter": "bandpass",
      "f0": 2000,
      "f1": 1200,
      "q": 1.5,
      "dur": 0.09,
      "gain": 0.13,
      "delay": 1.286
     },
     {
      "kind": "nz",
      "filter": "highpass",
      "f0": 6000,
      "f1": 8000,
      "q": 2.0,
      "dur": 0.03,
      "gain": 0.05,
      "delay": 0.214
     },
     {
      "kind": "nz",
      "filter": "highpass",
      "f0": 6000,
      "f1": 8000,
      "q": 2.0,
      "dur": 0.03,
      "gain": 0.05,
      "delay": 0.643
     },
     {
      "kind": "nz",
      "filter": "highpass",
      "f0": 6000,
      "f1": 8000,
      "q": 2.0,
      "dur": 0.03,
      "gain": 0.05,
      "delay": 1.071
     },
     {
      "kind": "nz",
      "filter": "highpass",
      "f0": 6000,
      "f1": 8000,
      "q": 2.0,
      "dur": 0.03,
      "gain": 0.05,
      "delay": 1.5
     },
     {
      "kind": "osc",
      "type": "sine",
      "f0": 150,
      "f1": 40,
      "dur": 0.12,
      "gain": 0.32,
      "delay": 1.714
     },
     {
      "kind": "osc",
      "type": "sine",
      "f0": 150,
      "f1": 40,
      "dur": 0.12,
      "gain": 0.32,
      "delay": 2.143
     },
     {
      "kind": "osc",
      "type": "sine",
      "f0": 150,
      "f1": 40,
      "dur": 0.12,
      "gain": 0.32,
      "delay": 2.571
     },
     {
      "kind": "osc",
      "type": "sine",
      "f0": 150,
      "f1": 40,
      "dur": 0.12,
      "gain": 0.32,
      "delay": 3.0
     },
     {
      "kind": "nz",
      "filter": "bandpass",
      "f0": 2000,
      "f1": 1200,
      "q": 1.5,
      "dur": 0.09,
      "gain": 0.13,
      "delay": 2.143
     },
     {
      "kind": "nz",
      "filter": "bandpass",
      "f0": 2000,
      "f1": 1200,
      "q": 1.5,
      "dur": 0.09,
      "gain": 0.13,
      "delay": 3.0
     },
     {
      "kind": "nz",
      "filter": "highpass",
      "f0": 6000,
      "f1": 8000,
      "q": 2.0,
      "dur": 0.03,
      "gain": 0.05,
      "delay": 1.929
     },
     {
      "kind": "nz",
      "filter": "highpass",
      "f0": 6000,
      "f1": 8000,
      "q": 2.0,
      "dur": 0.03,
      "gain": 0.05,
      "delay": 2.357
     },
     {
      "kind": "nz",
      "filter": "highpass",
      "f0": 6000,
      "f1": 8000,
      "q": 2.0,
      "dur": 0.03,
      "gain": 0.05,
      "delay": 2.786
     },
     {
      "kind": "nz",
      "filter": "highpass",
      "f0": 6000,
      "f1": 8000,
      "q": 2.0,
      "dur": 0.03,
      "gain": 0.05,
      "delay": 3.214
     },
     {
      "kind": "osc",
      "type": "sine",
      "f0": 150,
      "f1": 40,
      "dur": 0.12,
      "gain": 0.32,
      "delay": 3.429
     },
     {
      "kind": "osc",
      "type": "sine",
      "f0": 150,
      "f1": 40,
      "dur": 0.12,
      "gain": 0.32,
      "delay": 3.857
     },
     {
      "kind": "osc",
      "type": "sine",
      "f0": 150,
      "f1": 40,
      "dur": 0.12,
      "gain": 0.32,
      "delay": 4.286
     },
     {
      "kind": "osc",
      "type": "sine",
      "f0": 150,
      "f1": 40,
      "dur": 0.12,
      "gain": 0.32,
      "delay": 4.714
     },
     {
      "kind": "nz",
      "filter": "bandpass",
      "f0": 2000,
      "f1": 1200,
      "q": 1.5,
      "dur": 0.09,
      "gain": 0.13,
      "delay": 3.857
     },
     {
      "kind": "nz",
      "filter": "bandpass",
      "f0": 2000,
      "f1": 1200,
      "q": 1.5,
      "dur": 0.09,
      "gain": 0.13,
      "delay": 4.714
     },
     {
      "kind": "nz",
      "filter": "highpass",
      "f0": 6000,
      "f1": 8000,
      "q": 2.0,
      "dur": 0.03,
      "gain": 0.05,
      "delay": 3.643
     },
     {
      "kind": "nz",
      "filter": "highpass",
      "f0": 6000,
      "f1": 8000,
      "q": 2.0,
      "dur": 0.03,
      "gain": 0.05,
      "delay": 4.071
     },
     {
      "kind": "nz",
      "filter": "highpass",
      "f0": 6000,
      "f1": 8000,
      "q": 2.0,
      "dur": 0.03,
      "gain": 0.05,
      "delay": 4.5
     },
     {
      "kind": "nz",
      "filter": "highpass",
      "f0": 6000,
      "f1": 8000,
      "q": 2.0,
      "dur": 0.03,
      "gain": 0.05,
      "delay": 4.929
     },
     {
      "kind": "osc",
      "type": "sine",
      "f0": 150,
      "f1": 40,
      "dur": 0.12,
      "gain": 0.32,
      "delay": 5.143
     },
     {
      "kind": "osc",
      "type": "sine",
      "f0": 150,
      "f1": 40,
      "dur": 0.12,
      "gain": 0.32,
      "delay": 5.571
     },
     {
      "kind": "osc",
      "type": "sine",
      "f0": 150,
      "f1": 40,
      "dur": 0.12,
      "gain": 0.32,
      "delay": 6.0
     },
     {
      "kind": "osc",
      "type": "sine",
      "f0": 150,
      "f1": 40,
      "dur": 0.12,
      "gain": 0.32,
      "delay": 6.429
     },
     {
      "kind": "nz",
      "filter": "bandpass",
      "f0": 2000,
      "f1": 1200,
      "q": 1.5,
      "dur": 0.09,
      "gain": 0.13,
      "delay": 5.571
     },
     {
      "kind": "nz",
      "filter": "bandpass",
      "f0": 2000,
      "f1": 1200,
      "q": 1.5,
      "dur": 0.09,
      "gain": 0.13,
      "delay": 6.429
     },
     {
      "kind": "nz",
      "filter": "highpass",
      "f0": 6000,
      "f1": 8000,
      "q": 2.0,
      "dur": 0.03,
      "gain": 0.05,
      "delay": 5.357
     },
     {
      "kind": "nz",
      "filter": "highpass",
      "f0": 6000,
      "f1": 8000,
      "q": 2.0,
      "dur": 0.03,
      "gain": 0.05,
      "delay": 5.786
     },
     {
      "kind": "nz",
      "filter": "highpass",
      "f0": 6000,
      "f1": 8000,
      "q": 2.0,
      "dur": 0.03,
      "gain": 0.05,
      "delay": 6.214
     },
     {
      "kind": "nz",
      "filter": "highpass",
      "f0": 6000,
      "f1": 8000,
      "q": 2.0,
      "dur": 0.03,
      "gain": 0.05,
      "delay": 6.643
     },
     {
      "kind": "osc",
      "type": "sine",
      "f0": 150,
      "f1": 40,
      "dur": 0.12,
      "gain": 0.32,
      "delay": 6.857
     },
     {
      "kind": "osc",
      "type": "sine",
      "f0": 150,
      "f1": 40,
      "dur": 0.12,
      "gain": 0.32,
      "delay": 7.286
     },
     {
      "kind": "osc",
      "type": "sine",
      "f0": 150,
      "f1": 40,
      "dur": 0.12,
      "gain": 0.32,
      "delay": 7.714
     },
     {
      "kind": "osc",
      "type": "sine",
      "f0": 150,
      "f1": 40,
      "dur": 0.12,
      "gain": 0.32,
      "delay": 8.143
     },
     {
      "kind": "nz",
      "filter": "bandpass",
      "f0": 2000,
      "f1": 1200,
      "q": 1.5,
      "dur": 0.09,
      "gain": 0.13,
      "delay": 7.286
     },
     {
      "kind": "nz",
      "filter": "bandpass",
      "f0": 2000,
      "f1": 1200,
      "q": 1.5,
      "dur": 0.09,
      "gain": 0.13,
      "delay": 8.143
     },
     {
      "kind": "nz",
      "filter": "highpass",
      "f0": 6000,
      "f1": 8000,
      "q": 2.0,
      "dur": 0.03,
      "gain": 0.05,
      "delay": 7.071
     },
     {
      "kind": "nz",
      "filter": "highpass",
      "f0": 6000,
      "f1": 8000,
      "q": 2.0,
      "dur": 0.03,
      "gain": 0.05,
      "delay": 7.5
     },
     {
      "kind": "nz",
      "filter": "highpass",
      "f0": 6000,
      "f1": 8000,
      "q": 2.0,
      "dur": 0.03,
      "gain": 0.05,
      "delay": 7.929
     },
     {
      "kind": "nz",
      "filter": "highpass",
      "f0": 6000,
      "f1": 8000,
      "q": 2.0,
      "dur": 0.03,
      "gain": 0.05,
      "delay": 8.357
     },
     {
      "kind": "osc",
      "type": "sine",
      "f0": 150,
      "f1": 40,
      "dur": 0.12,
      "gain": 0.32,
      "delay": 8.571
     },
     {
      "kind": "osc",
      "type": "sine",
      "f0": 150,
      "f1": 40,
      "dur": 0.12,
      "gain": 0.32,
      "delay": 9.0
     },
     {
      "kind": "osc",
      "type": "sine",
      "f0": 150,
      "f1": 40,
      "dur": 0.12,
      "gain": 0.32,
      "delay": 9.429
     },
     {
      "kind": "osc",
      "type": "sine",
      "f0": 150,
      "f1": 40,
      "dur": 0.12,
      "gain": 0.32,
      "delay": 9.857
     },
     {
      "kind": "nz",
      "filter": "bandpass",
      "f0": 2000,
      "f1": 1200,
      "q": 1.5,
      "dur": 0.09,
      "gain": 0.13,
      "delay": 9.0
     },
     {
      "kind": "nz",
      "filter": "bandpass",
      "f0": 2000,
      "f1": 1200,
      "q": 1.5,
      "dur": 0.09,
      "gain": 0.13,
      "delay": 9.857
     },
     {
      "kind": "nz",
      "filter": "highpass",
      "f0": 6000,
      "f1": 8000,
      "q": 2.0,
      "dur": 0.03,
      "gain": 0.05,
      "delay": 8.786
     },
     {
      "kind": "nz",
      "filter": "highpass",
      "f0": 6000,
      "f1": 8000,
      "q": 2.0,
      "dur": 0.03,
      "gain": 0.05,
      "delay": 9.214
     },
     {
      "kind": "nz",
      "filter": "highpass",
      "f0": 6000,
      "f1": 8000,
      "q": 2.0,
      "dur": 0.03,
      "gain": 0.05,
      "delay": 9.643
     },
     {
      "kind": "nz",
      "filter": "highpass",
      "f0": 6000,
      "f1": 8000,
      "q": 2.0,
      "dur": 0.03,
      "gain": 0.05,
      "delay": 10.071
     },
     {
      "kind": "osc",
      "type": "sine",
      "f0": 150,
      "f1": 40,
      "dur": 0.12,
      "gain": 0.32,
      "delay": 10.286
     },
     {
      "kind": "osc",
      "type": "sine",
      "f0": 150,
      "f1": 40,
      "dur": 0.12,
      "gain": 0.32,
      "delay": 10.714
     },
     {
      "kind": "osc",
      "type": "sine",
      "f0": 150,
      "f1": 40,
      "dur": 0.12,
      "gain": 0.32,
      "delay": 11.143
     },
     {
      "kind": "osc",
      "type": "sine",
      "f0": 150,
      "f1": 40,
      "dur": 0.12,
      "gain": 0.32,
      "delay": 11.571
     },
     {
      "kind": "nz",
      "filter": "bandpass",
      "f0": 2000,
      "f1": 1200,
      "q": 1.5,
      "dur": 0.09,
      "gain": 0.13,
      "delay": 10.714
     },
     {
      "kind": "nz",
      "filter": "bandpass",
      "f0": 2000,
      "f1": 1200,
      "q": 1.5,
      "dur": 0.09,
      "gain": 0.13,
      "delay": 11.571
     },
     {
      "kind": "nz",
      "filter": "highpass",
      "f0": 6000,
      "f1": 8000,
      "q": 2.0,
      "dur": 0.03,
      "gain": 0.05,
      "delay": 10.5
     },
     {
      "kind": "nz",
      "filter": "highpass",
      "f0": 6000,
      "f1": 8000,
      "q": 2.0,
      "dur": 0.03,
      "gain": 0.05,
      "delay": 10.929
     },
     {
      "kind": "nz",
      "filter": "highpass",
      "f0": 6000,
      "f1": 8000,
      "q": 2.0,
      "dur": 0.03,
      "gain": 0.05,
      "delay": 11.357
     },
     {
      "kind": "nz",
      "filter": "highpass",
      "f0": 6000,
      "f1": 8000,
      "q": 2.0,
      "dur": 0.03,
      "gain": 0.05,
      "delay": 11.786
     },
     {
      "kind": "osc",
      "type": "sine",
      "f0": 150,
      "f1": 40,
      "dur": 0.12,
      "gain": 0.32,
      "delay": 12.0
     },
     {
      "kind": "osc",
      "type": "sine",
      "f0": 150,
      "f1": 40,
      "dur": 0.12,
      "gain": 0.32,
      "delay": 12.429
     },
     {
      "kind": "osc",
      "type": "sine",
      "f0": 150,
      "f1": 40,
      "dur": 0.12,
      "gain": 0.32,
      "delay": 12.857
     },
     {
      "kind": "osc",
      "type": "sine",
      "f0": 150,
      "f1": 40,
      "dur": 0.12,
      "gain": 0.32,
      "delay": 13.286
     },
     {
      "kind": "nz",
      "filter": "bandpass",
      "f0": 2000,
      "f1": 1200,
      "q": 1.5,
      "dur": 0.09,
      "gain": 0.13,
      "delay": 12.429
     },
     {
      "kind": "nz",
      "filter": "bandpass",
      "f0": 2000,
      "f1": 1200,
      "q": 1.5,
      "dur": 0.09,
      "gain": 0.13,
      "delay": 13.286
     },
     {
      "kind": "nz",
      "filter": "highpass",
      "f0": 6000,
      "f1": 8000,
      "q": 2.0,
      "dur": 0.03,
      "gain": 0.05,
      "delay": 12.214
     },
     {
      "kind": "nz",
      "filter": "highpass",
      "f0": 6000,
      "f1": 8000,
      "q": 2.0,
      "dur": 0.03,
      "gain": 0.05,
      "delay": 12.643
     },
     {
      "kind": "nz",
      "filter": "highpass",
      "f0": 6000,
      "f1": 8000,
      "q": 2.0,
      "dur": 0.03,
      "gain": 0.05,
      "delay": 13.071
     },
     {
      "kind": "nz",
      "filter": "highpass",
      "f0": 6000,
      "f1": 8000,
      "q": 2.0,
      "dur": 0.03,
      "gain": 0.05,
      "delay": 13.5
     }
    ]
   }
  ]
 },
 "musemi_lobby_f": {
  "bpm": 100,
  "loop": true,
  "tracks": [
   {
    "name": "lead",
    "notes": [
     {
      "kind": "note",
      "pitch": "A4",
      "at": 0.0,
      "len": 0.9,
      "type": "sine",
      "gain": 0.15
     },
     {
      "kind": "note",
      "pitch": "C5",
      "at": 0.9,
      "len": 0.3,
      "type": "sine",
      "gain": 0.15
     },
     {
      "kind": "note",
      "pitch": "F5",
      "at": 1.2,
      "len": 1.2,
      "type": "sine",
      "gain": 0.15
     },
     {
      "kind": "note",
      "pitch": "E5",
      "at": 2.4,
      "len": 0.6,
      "type": "sine",
      "gain": 0.15
     },
     {
      "kind": "note",
      "pitch": "G5",
      "at": 3.0,
      "len": 0.6,
      "type": "sine",
      "gain": 0.15
     },
     {
      "kind": "note",
      "pitch": "E5",
      "at": 3.6,
      "len": 1.2,
      "type": "sine",
      "gain": 0.15
     },
     {
      "kind": "note",
      "pitch": "F5",
      "at": 4.8,
      "len": 0.9,
      "type": "sine",
      "gain": 0.15
     },
     {
      "kind": "note",
      "pitch": "E5",
      "at": 5.7,
      "len": 0.3,
      "type": "sine",
      "gain": 0.15
     },
     {
      "kind": "note",
      "pitch": "D5",
      "at": 6.0,
      "len": 0.6,
      "type": "sine",
      "gain": 0.15
     },
     {
      "kind": "note",
      "pitch": "A4",
      "at": 6.6,
      "len": 0.6,
      "type": "sine",
      "gain": 0.15
     },
     {
      "kind": "note",
      "pitch": "Bb4",
      "at": 7.2,
      "len": 1.2,
      "type": "sine",
      "gain": 0.15
     },
     {
      "kind": "note",
      "pitch": "A4",
      "at": 8.4,
      "len": 0.6,
      "type": "sine",
      "gain": 0.15
     },
     {
      "kind": "note",
      "pitch": "G4",
      "at": 9.0,
      "len": 0.6,
      "type": "sine",
      "gain": 0.15
     }
    ]
   },
   {
    "name": "bass",
    "notes": [
     {
      "kind": "note",
      "pitch": "F2",
      "at": 0.0,
      "len": 1.08,
      "type": "triangle",
      "gain": 0.24
     },
     {
      "kind": "note",
      "pitch": "F2",
      "at": 1.2,
      "len": 1.08,
      "type": "triangle",
      "gain": 0.2
     },
     {
      "kind": "note",
      "pitch": "C2",
      "at": 2.4,
      "len": 1.08,
      "type": "triangle",
      "gain": 0.24
     },
     {
      "kind": "note",
      "pitch": "C2",
      "at": 3.6,
      "len": 1.08,
      "type": "triangle",
      "gain": 0.2
     },
     {
      "kind": "note",
      "pitch": "D2",
      "at": 4.8,
      "len": 1.08,
      "type": "triangle",
      "gain": 0.24
     },
     {
      "kind": "note",
      "pitch": "D2",
      "at": 6.0,
      "len": 1.08,
      "type": "triangle",
      "gain": 0.2
     },
     {
      "kind": "note",
      "pitch": "Bb1",
      "at": 7.2,
      "len": 1.08,
      "type": "triangle",
      "gain": 0.24
     },
     {
      "kind": "note",
      "pitch": "Bb1",
      "at": 8.4,
      "len": 1.08,
      "type": "triangle",
      "gain": 0.2
     }
    ]
   },
   {
    "name": "arp",
    "notes": [
     {
      "kind": "note",
      "pitch": "F3",
      "at": 0.0,
      "len": 0.42,
      "type": "triangle",
      "gain": 0.07
     },
     {
      "kind": "note",
      "pitch": "A3",
      "at": 0.6,
      "len": 0.42,
      "type": "triangle",
      "gain": 0.07
     },
     {
      "kind": "note",
      "pitch": "C4",
      "at": 1.2,
      "len": 0.42,
      "type": "triangle",
      "gain": 0.07
     },
     {
      "kind": "note",
      "pitch": "A3",
      "at": 1.8,
      "len": 0.42,
      "type": "triangle",
      "gain": 0.07
     },
     {
      "kind": "note",
      "pitch": "C3",
      "at": 2.4,
      "len": 0.42,
      "type": "triangle",
      "gain": 0.07
     },
     {
      "kind": "note",
      "pitch": "E3",
      "at": 3.0,
      "len": 0.42,
      "type": "triangle",
      "gain": 0.07
     },
     {
      "kind": "note",
      "pitch": "G3",
      "at": 3.6,
      "len": 0.42,
      "type": "triangle",
      "gain": 0.07
     },
     {
      "kind": "note",
      "pitch": "E3",
      "at": 4.2,
      "len": 0.42,
      "type": "triangle",
      "gain": 0.07
     },
     {
      "kind": "note",
      "pitch": "D3",
      "at": 4.8,
      "len": 0.42,
      "type": "triangle",
      "gain": 0.07
     },
     {
      "kind": "note",
      "pitch": "F3",
      "at": 5.4,
      "len": 0.42,
      "type": "triangle",
      "gain": 0.07
     },
     {
      "kind": "note",
      "pitch": "A3",
      "at": 6.0,
      "len": 0.42,
      "type": "triangle",
      "gain": 0.07
     },
     {
      "kind": "note",
      "pitch": "F3",
      "at": 6.6,
      "len": 0.42,
      "type": "triangle",
      "gain": 0.07
     },
     {
      "kind": "note",
      "pitch": "Bb2",
      "at": 7.2,
      "len": 0.42,
      "type": "triangle",
      "gain": 0.07
     },
     {
      "kind": "note",
      "pitch": "D3",
      "at": 7.8,
      "len": 0.42,
      "type": "triangle",
      "gain": 0.07
     },
     {
      "kind": "note",
      "pitch": "F3",
      "at": 8.4,
      "len": 0.42,
      "type": "triangle",
      "gain": 0.07
     },
     {
      "kind": "note",
      "pitch": "D3",
      "at": 9.0,
      "len": 0.42,
      "type": "triangle",
      "gain": 0.07
     }
    ]
   },
   {
    "name": "perc",
    "notes": [
     {
      "kind": "nz",
      "filter": "highpass",
      "f0": 7000,
      "f1": 9000,
      "q": 2.0,
      "dur": 0.02,
      "gain": 0.035,
      "delay": 0.3
     },
     {
      "kind": "nz",
      "filter": "highpass",
      "f0": 7000,
      "f1": 9000,
      "q": 2.0,
      "dur": 0.02,
      "gain": 0.035,
      "delay": 0.9
     },
     {
      "kind": "nz",
      "filter": "highpass",
      "f0": 7000,
      "f1": 9000,
      "q": 2.0,
      "dur": 0.02,
      "gain": 0.035,
      "delay": 1.5
     },
     {
      "kind": "nz",
      "filter": "highpass",
      "f0": 7000,
      "f1": 9000,
      "q": 2.0,
      "dur": 0.02,
      "gain": 0.035,
      "delay": 2.1
     },
     {
      "kind": "nz",
      "filter": "highpass",
      "f0": 7000,
      "f1": 9000,
      "q": 2.0,
      "dur": 0.02,
      "gain": 0.035,
      "delay": 2.7
     },
     {
      "kind": "nz",
      "filter": "highpass",
      "f0": 7000,
      "f1": 9000,
      "q": 2.0,
      "dur": 0.02,
      "gain": 0.035,
      "delay": 3.3
     },
     {
      "kind": "nz",
      "filter": "highpass",
      "f0": 7000,
      "f1": 9000,
      "q": 2.0,
      "dur": 0.02,
      "gain": 0.035,
      "delay": 3.9
     },
     {
      "kind": "nz",
      "filter": "highpass",
      "f0": 7000,
      "f1": 9000,
      "q": 2.0,
      "dur": 0.02,
      "gain": 0.035,
      "delay": 4.5
     },
     {
      "kind": "nz",
      "filter": "highpass",
      "f0": 7000,
      "f1": 9000,
      "q": 2.0,
      "dur": 0.02,
      "gain": 0.035,
      "delay": 5.1
     },
     {
      "kind": "nz",
      "filter": "highpass",
      "f0": 7000,
      "f1": 9000,
      "q": 2.0,
      "dur": 0.02,
      "gain": 0.035,
      "delay": 5.7
     },
     {
      "kind": "nz",
      "filter": "highpass",
      "f0": 7000,
      "f1": 9000,
      "q": 2.0,
      "dur": 0.02,
      "gain": 0.035,
      "delay": 6.3
     },
     {
      "kind": "nz",
      "filter": "highpass",
      "f0": 7000,
      "f1": 9000,
      "q": 2.0,
      "dur": 0.02,
      "gain": 0.035,
      "delay": 6.9
     },
     {
      "kind": "nz",
      "filter": "highpass",
      "f0": 7000,
      "f1": 9000,
      "q": 2.0,
      "dur": 0.02,
      "gain": 0.035,
      "delay": 7.5
     },
     {
      "kind": "nz",
      "filter": "highpass",
      "f0": 7000,
      "f1": 9000,
      "q": 2.0,
      "dur": 0.02,
      "gain": 0.035,
      "delay": 8.1
     },
     {
      "kind": "nz",
      "filter": "highpass",
      "f0": 7000,
      "f1": 9000,
      "q": 2.0,
      "dur": 0.02,
      "gain": 0.035,
      "delay": 8.7
     },
     {
      "kind": "nz",
      "filter": "highpass",
      "f0": 7000,
      "f1": 9000,
      "q": 2.0,
      "dur": 0.02,
      "gain": 0.035,
      "delay": 9.3
     }
    ]
   }
  ]
 }
};
