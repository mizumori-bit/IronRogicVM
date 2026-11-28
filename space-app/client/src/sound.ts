import { useSyncExternalStore } from "react";
import { BGM_SONGS, GEMINI_SFX, type SoundPart } from "./sound-data";

// サウンドエンジン: WebAudio のコード合成のみ（音声ファイルなし）。
// fx-demo.html の SFX シンセ（osc/nz プリミティブ、同時発音14＋優先4、
// コンプレッサー、音量・ミュート）と sound-test.html の BGM スケジューリング
// （lookahead で次ループを先行スケジュール）を移植したもの。
// AudioContext はブラウザの自動再生制限のため、最初のユーザー操作で初期化する。

/* ================= 設定（音量・ミュート） ================= */

interface SoundSettings {
  volume: number; // 0..1
  muted: boolean;
}

function loadSettings(): SoundSettings {
  try {
    const raw = window.localStorage.getItem("ironrogic-sound-vol");
    const m = window.localStorage.getItem("ironrogic-sound-muted");
    if (raw === null) {
      return { volume: 0.5, muted: m === "1" };
    }
    const v = Number(raw);
    return {
      volume: Number.isFinite(v) && v >= 0 && v <= 1 ? v : 0.5,
      muted: m === "1",
    };
  } catch {
    return { volume: 0.5, muted: false };
  }
}

let settings: SoundSettings = loadSettings();
const listeners = new Set<() => void>();

function notifySettings() {
  for (const l of listeners) l();
}

function persistSettings() {
  try {
    window.localStorage.setItem("ironrogic-sound-vol", String(settings.volume));
    window.localStorage.setItem("ironrogic-sound-muted", settings.muted ? "1" : "0");
  } catch {
    // 保存できなくても動作は続ける
  }
}

export function useSoundSettings(): SoundSettings {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => settings,
    () => settings,
  );
}

export function setVolume(v: number) {
  settings = { ...settings, volume: Math.max(0, Math.min(1, v)) };
  persistSettings();
  applyMaster();
  notifySettings();
}

export function setMuted(m: boolean) {
  settings = { ...settings, muted: m };
  persistSettings();
  applyMaster();
  syncBgm();
  notifySettings();
}

/* ================= AudioContext とマスター ================= */

let actx: AudioContext | null = null;
let master: GainNode | null = null;
let noiseBuf: AudioBuffer | null = null;

function applyMaster() {
  if (master && actx) {
    master.gain.setTargetAtTime(
      settings.muted ? 0 : settings.volume * 0.7,
      actx.currentTime,
      0.02,
    );
  }
}

/** 最初のユーザー操作で呼ぶ。既に初期化済みなら resume だけ行う。 */
export function ensureAudio() {
  if (actx) {
    if (actx.state === "suspended") void actx.resume();
    syncBgm();
    return;
  }
  const AC =
    window.AudioContext ??
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AC) return;
  actx = new AC();
  const comp = actx.createDynamicsCompressor();
  comp.threshold.value = -16;
  comp.ratio.value = 8;
  master = actx.createGain();
  master.gain.value = settings.muted ? 0 : settings.volume * 0.7;
  master.connect(comp);
  comp.connect(actx.destination);
  noiseBuf = actx.createBuffer(1, actx.sampleRate, actx.sampleRate);
  const d = noiseBuf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  if (actx.state === "suspended") void actx.resume();
  syncBgm();
}

/* ================= SFX シンセ（fx-demo 移植） ================= */

let voices = 0;
const lastPlay: Record<string, number> = {};
const MAXV = 14;

// run fn(t0, out); out はボイスごとのゲイン。prio が高い音は上限+4まで無視する。
function voice(
  name: string,
  dur: number,
  fn: (t: number, out: GainNode) => void,
  gap = 0.03,
  prio = 0,
) {
  if (!actx || !master || settings.muted || actx.state !== "running") return;
  const now = actx.currentTime;
  if (lastPlay[name] !== undefined && now - lastPlay[name] < gap) return;
  if (voices >= MAXV + (prio ? 4 : 0)) return;
  lastPlay[name] = now;
  voices++;
  const out = actx.createGain();
  out.connect(master);
  fn(now, out);
  window.setTimeout(() => {
    voices--;
    try {
      out.disconnect();
    } catch {
      // 切断済み
    }
  }, dur * 1000 + 80);
}

function osc(
  out: GainNode,
  type: OscillatorType,
  f0: number,
  f1: number,
  t: number,
  dur: number,
  gain: number,
) {
  if (!actx) return;
  const o = actx.createOscillator();
  const e = actx.createGain();
  o.type = type;
  o.frequency.setValueAtTime(Math.max(1, f0), t);
  if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(Math.max(1, f1), t + dur);
  e.gain.setValueAtTime(gain, t);
  e.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(e);
  e.connect(out);
  o.start(t);
  o.stop(t + dur + 0.02);
}

function nz(
  out: GainNode,
  t: number,
  dur: number,
  gain: number,
  ftype: BiquadFilterType,
  f0: number,
  f1: number,
  q = 1,
) {
  if (!actx || !noiseBuf) return;
  const s = actx.createBufferSource();
  s.buffer = noiseBuf;
  s.loop = true;
  const f = actx.createBiquadFilter();
  f.type = ftype;
  f.Q.value = q;
  f.frequency.setValueAtTime(Math.max(20, f0), t);
  f.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
  const e = actx.createGain();
  e.gain.setValueAtTime(gain, t);
  e.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  s.connect(f);
  f.connect(e);
  e.connect(out);
  s.start(t);
  s.stop(t + dur + 0.02);
}

function note(f: number, t0: number, len: number, type: OscillatorType = "triangle", gain = 0.25) {
  if (!actx || !master) return;
  osc(master, type, f, f, actx.currentTime + t0, len, gain);
}

/* ---- データ駆動パート（Gemini SFX / BGM 共用、sound-test.html の playPart 方式） ---- */

export function pitchToFreq(p: string | number): number {
  if (typeof p === "number") return p;
  const m = /^([A-G])([#b]?)(-?\d)$/.exec(p);
  if (!m) return 440;
  const base: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
  const semi = (base[m[1] ?? "A"] ?? 9) + (m[2] === "#" ? 1 : m[2] === "b" ? -1 : 0);
  const midi = semi + (Number(m[3] ?? 4) + 1) * 12;
  return 440 * Math.pow(2, (midi - 69) / 12);
}

function playOscPart(out: GainNode, p: Extract<SoundPart, { kind: "osc" }>, t0: number) {
  if (!actx) return;
  const t = t0 + (p.delay ?? 0);
  const dur = p.dur || 0.2;
  const o = actx.createOscillator();
  const e = actx.createGain();
  o.type = (p.type as OscillatorType | undefined) ?? "sine";
  o.frequency.setValueAtTime(Math.max(1, p.f0), t);
  if (p.f1 && p.f1 !== p.f0) o.frequency.exponentialRampToValueAtTime(Math.max(1, p.f1), t + dur);
  e.gain.setValueAtTime(p.gain ?? 0.2, t);
  e.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  if (p.lfo) {
    const lfo = actx.createOscillator();
    const lg = actx.createGain();
    lfo.frequency.value = p.lfo.rate;
    lg.gain.value = (p.gain ?? 0.2) * (p.lfo.depth ?? 0.5);
    lfo.connect(lg);
    lg.connect(e.gain);
    lfo.start(t);
    lfo.stop(t + dur + 0.02);
  }
  o.connect(e);
  e.connect(out);
  o.start(t);
  o.stop(t + dur + 0.02);
}

function playNzPart(out: GainNode, p: Extract<SoundPart, { kind: "nz" }>, t0: number) {
  if (!actx || !noiseBuf) return;
  const t = t0 + (p.delay ?? 0);
  const dur = p.dur || 0.2;
  const s = actx.createBufferSource();
  s.buffer = noiseBuf;
  s.loop = true;
  const f = actx.createBiquadFilter();
  f.type = (p.filter as BiquadFilterType | undefined) ?? "lowpass";
  f.Q.value = p.q ?? 1;
  f.frequency.setValueAtTime(Math.max(20, p.f0), t);
  f.frequency.exponentialRampToValueAtTime(Math.max(20, p.f1 ?? p.f0), t + dur);
  const e = actx.createGain();
  e.gain.setValueAtTime(p.gain ?? 0.2, t);
  e.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  s.connect(f);
  f.connect(e);
  e.connect(out);
  s.start(t);
  s.stop(t + dur + 0.02);
}

function playPart(out: GainNode, p: SoundPart, t0: number) {
  if (p.kind === "osc") playOscPart(out, p, t0);
  else if (p.kind === "nz") playNzPart(out, p, t0);
  else {
    const f = pitchToFreq(p.pitch);
    playOscPart(
      out,
      {
        kind: "osc",
        type: p.type ?? "triangle",
        f0: f,
        f1: f,
        dur: p.len || 0.2,
        gain: p.gain ?? 0.25,
        delay: p.at || 0,
      },
      t0,
    );
  }
}

/* ---- 効果音 API ---- */

// データ SFX（Gemini 6種）の連呼抑制間隔。ロック系はレーダー掃引のたびに
// 鳴ると煩いので長めに取る。
const DATA_SFX_GAP: Record<string, number> = {
  target_lock: 0.45,
  radar_ping: 0.45,
  unit_offline: 0.5,
};

export const sfx = {
  cannon() {
    voice(
      "cannon",
      0.3,
      (t, o) => {
        osc(o, "sawtooth", 260, 55, t, 0.22, 0.5);
        nz(o, t, 0.12, 0.5, "bandpass", 2500, 500, 0.8);
      },
      0.04,
    );
  },
  missile() {
    voice(
      "missile",
      0.5,
      (t, o) => {
        nz(o, t, 0.45, 0.35, "highpass", 500, 4000, 0.7);
        osc(o, "sine", 280, 1000, t, 0.4, 0.25);
      },
      0.06,
    );
  },
  hit() {
    voice(
      "hit",
      0.3,
      (t, o) => {
        [820, 1210, 1830, 2650].forEach((f, i) =>
          osc(o, "square", f, f * 0.97, t, 0.18 - i * 0.025, 0.12),
        );
        nz(o, t, 0.04, 0.5, "highpass", 2000, 2000);
      },
      0.025,
    );
  },
  blip() {
    voice("blip", 0.12, (t, o) => osc(o, "triangle", 900, 300, t, 0.08, 0.25), 0.05);
  },
  decoy() {
    voice(
      "decoy",
      0.25,
      (t, o) => {
        nz(o, t, 0.2, 0.3, "bandpass", 3000, 800, 1.2);
        osc(o, "sine", 500, 200, t, 0.12, 0.15);
      },
      0.05,
    );
  },
  explosion() {
    voice(
      "explosion",
      1.3,
      (t, o) => {
        nz(o, t, 1.1, 1.0, "lowpass", 3000, 70, 0.7);
        osc(o, "sine", 110, 28, t, 0.9, 0.9);
        osc(o, "sawtooth", 70, 25, t, 0.6, 0.3);
      },
      0.15,
      1,
    );
  },
  emp() {
    voice(
      "emp",
      0.9,
      (t, o) => {
        if (!actx) return;
        const os = actx.createOscillator();
        const lfo = actx.createOscillator();
        const lg = actx.createGain();
        const e = actx.createGain();
        os.type = "sawtooth";
        os.frequency.setValueAtTime(120, t);
        os.frequency.exponentialRampToValueAtTime(1600, t + 0.7);
        lfo.frequency.value = 28;
        lg.gain.value = 0.5;
        e.gain.setValueAtTime(0.0, t);
        e.gain.linearRampToValueAtTime(0.4, t + 0.05);
        e.gain.exponentialRampToValueAtTime(0.001, t + 0.8);
        lfo.connect(lg);
        lg.connect(e.gain);
        os.connect(e);
        e.connect(o);
        os.start(t);
        lfo.start(t);
        os.stop(t + 0.85);
        lfo.stop(t + 0.85);
        osc(o, "sine", 2400, 600, t, 0.3, 0.2);
      },
      0.3,
      1,
    );
  },
  roundStart() {
    if (!actx || settings.muted || actx.state !== "running") return;
    [523, 659, 784].forEach((f, i) => note(f, i * 0.11, 0.22));
  },
  roundEnd() {
    if (!actx || settings.muted || actx.state !== "running") return;
    [784, 659, 523, 392].forEach((f, i) => note(f, i * 0.14, 0.3, "sine", 0.28));
  },
  /** Gemini のデータ SFX（target_lock 等）を同じシンセで鳴らす。 */
  data(name: keyof typeof GEMINI_SFX) {
    const def = GEMINI_SFX[name];
    if (!def) return;
    voice(
      `gem:${name}`,
      def.dur,
      (t, o) => {
        for (const p of def.parts) playPart(o, p, t);
      },
      DATA_SFX_GAP[name] ?? 0.05,
      name === "unit_offline" ? 1 : 0,
    );
  },
};

/* ================= BGM（sound-test.html の lookahead 方式） ================= */

export type BgmMode = "battle" | "lobby";

const BGM_BY_MODE: Record<BgmMode, string> = {
  battle: "musemi_battle_dm",
  lobby: "musemi_lobby_f",
};

let bgmDesired: BgmMode | null = null;
let bgmTimer: number | null = null;
let bgmBus: GainNode | null = null;
let bgmPlaying: string | null = null;

function loopLen(song: (typeof BGM_SONGS)[string]): number {
  const beat = 60 / (song.bpm || 120);
  let end = 0;
  for (const tr of song.tracks) {
    for (const n of tr.notes) {
      const start = n.kind === "note" ? n.at : (n.delay ?? 0);
      const len = n.kind === "note" ? n.len : n.dur;
      if (start + len > end) end = start + len;
    }
  }
  // ループ長は拍単位で切り上げる
  return Math.max(beat, Math.ceil(end / beat) * beat);
}

function stopBgm() {
  if (bgmTimer != null) {
    window.clearInterval(bgmTimer);
    bgmTimer = null;
  }
  if (bgmBus) {
    try {
      bgmBus.disconnect();
    } catch {
      // 切断済み
    }
    bgmBus = null;
  }
  bgmPlaying = null;
}

function syncBgm() {
  const want = bgmDesired && !settings.muted ? BGM_BY_MODE[bgmDesired] : null;
  if (!actx || !master || actx.state !== "running" || !want) {
    stopBgm();
    return;
  }
  if (bgmPlaying === want) return;
  stopBgm();
  const song = BGM_SONGS[want];
  if (!song) return;
  bgmBus = actx.createGain();
  bgmBus.gain.value = 0.9;
  bgmBus.connect(master);
  const bus = bgmBus;
  const L = loopLen(song);
  const scheduleLoop = (t0: number) => {
    for (const tr of song.tracks) for (const n of tr.notes) playPart(bus, n, t0);
  };
  let next = actx.currentTime + 0.05;
  scheduleLoop(next);
  next += L;
  bgmPlaying = want;
  bgmTimer = window.setInterval(() => {
    if (!actx || bgmBus !== bus) return;
    while (next < actx.currentTime + 0.3) {
      scheduleLoop(next);
      next += L;
    }
  }, 120);
}

/** 画面に応じた BGM を指定する。null で停止（戦闘終了・画面離脱）。 */
export function setBgmMode(mode: BgmMode | null) {
  bgmDesired = mode;
  syncBgm();
}
