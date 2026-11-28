import { ensureAudio, setMuted, setVolume, useSoundSettings } from "./sound";

// 音量スライダーとミュート（サウンドON/OFF）ボタン。
// 操作自体がユーザー操作なので、ここでも AudioContext の初期化を試みる。
export function SoundControls() {
  const { volume, muted } = useSoundSettings();
  return (
    <div className="flex items-center gap-2">
      <button
        type="button"
        aria-pressed={muted}
        aria-label={muted ? "サウンドをONにする" : "サウンドをOFFにする"}
        onClick={() => {
          ensureAudio();
          setMuted(!muted);
        }}
        className={`mono border px-2.5 py-1.5 text-[11px] font-bold ${
          muted
            ? "border-[var(--red)] text-[var(--red)]"
            : "border-[var(--border)] text-[var(--text)]"
        }`}
      >
        {muted ? "SOUND OFF" : "SOUND ON"}
      </button>
      <input
        type="range"
        aria-label="音量"
        min={0}
        max={100}
        step={1}
        value={Math.round(volume * 100)}
        disabled={muted}
        onChange={(e) => {
          ensureAudio();
          setVolume(Number(e.target.value) / 100);
        }}
        className="w-24 accent-[#f5a623] disabled:opacity-40"
      />
    </div>
  );
}
