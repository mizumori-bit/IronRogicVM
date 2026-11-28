import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { SafeAreaTopScrim } from "@hatch/space-sdk/client";
import { actionFields } from "@hatch/space-sdk/fields" with { type: "macro" };
import type { Actions } from "../../server/src/actions";
import { api, type ApiResponse } from "./api";
import {
ARMORS,
AUX,
AUX_EFFECT_LABELS,
DEFAULT_GENERATOR,
DISTS,
ENGINES,
FRAMES,
GENERATORS,
MOVE_STYLE_LABELS,
MOVE_STYLES,
RULES,
mapDisplayName,
mapsForRule,
SENSORS,
SENSOR_NOTES,
WEAPONS,
WEAPON_NOTES,
auxCoolingMult,
auxEnergyBonus,
buildSummary,
checkBuildLocal,
type Battle,
type BuildSel,
type Orders,
type Session,
type State,
} from "./catalog";
import { BattleScreen } from "./Battle";
import { ensureAudio, setBgmMode } from "./sound";
import { SoundControls } from "./SoundControls";

const FIELDS = actionFields<typeof Actions>();

type ReplayRow = ApiResponse<typeof api, "listReplays">["replays"][number];
type ReplayDetail = ApiResponse<typeof api, "getReplay">;

function fmtRating(r: number | null | undefined): string {
  if (r == null) return "—";
  return String(Math.round(r));
}

function fmtDate(iso: string): string {
  const d = new Date(iso);
  return `${d.getFullYear()}/${String(d.getMonth() + 1).padStart(2, "0")}/${String(d.getDate()).padStart(2, "0")}`;
}

export function App() {
  const state = useQuery({
    queryKey: ["state"],
    queryFn: () => api.getState({}),
    refetchInterval: 2500,
  });

  // サウンド: ブラウザの自動再生制限のため、AudioContext は最初の
  // ユーザー操作（タップ/クリック/キー）で初期化する。
  useEffect(() => {
    const init = () => ensureAudio();
    window.addEventListener("pointerdown", init);
    window.addEventListener("keydown", init);
    return () => {
      window.removeEventListener("pointerdown", init);
      window.removeEventListener("keydown", init);
    };
  }, []);

  // BGM: 戦闘画面は戦闘曲、それ以外（ロビー・募集中）はロビー曲。
  // リプレイ再生中は BattleScreen 側が戦闘曲に切り替える。
  const inBattle = state.data?.session.state === "battle";
  useEffect(() => {
    setBgmMode(inBattle ? "battle" : "lobby");
  }, [inBattle]);

  if (state.isPending) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[var(--bg)]">
        <p className="mono text-sm text-[var(--dim)]">LOADING…</p>
      </div>
    );
  }
  if (state.error || !state.data) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[var(--bg)] px-6">
        <p className="text-sm text-[var(--red)]">
          状態の取得に失敗しました: {state.error ? String(state.error) : "不明なエラー"}
        </p>
      </div>
    );
  }
  const data = state.data;
  const session = data.session;

  return (
    <div className="min-h-screen bg-[var(--bg)] text-[var(--text)]">
      <SafeAreaTopScrim backgroundColor="var(--bg)" />
      {session.state === "battle" && session.battle ? (
        <BattleScreen battle={session.battle} />
      ) : session.state === "searching" || session.state === "cancelling" ? (
        <SearchingScreen session={session} data={data} />
      ) : (
        <Lobby data={data} />
      )}
    </div>
  );
}

/* ================= ロビー ================= */

function Lobby({ data }: { data: State }) {
  const [tab, setTab] = useState<"custom" | "replay">("custom");
  const [draft, setDraft] = useState<{ build: BuildSel; orders: Orders } | null>(null);
  const [sheetRole, setSheetRole] = useState<"host" | "guest" | null>(null);
  const [playback, setPlayback] = useState<Battle | null>(null);
  const initRef = useRef(false);

  useEffect(() => {
    if (!initRef.current && data.loadout) {
      initRef.current = true;
      setDraft({ build: data.loadout.build, orders: data.loadout.orders });
    }
  }, [data.loadout]);

  const profile = data.profile;
  const local = draft ? checkBuildLocal(draft.build) : null;
  const ordersErr =
    draft &&
    !(
      draft.orders.target_distance.min <= draft.orders.target_distance.base &&
      draft.orders.target_distance.base <= draft.orders.target_distance.max
    )
      ? "target_distance: min <= base <= max を満たしていません"
      : null;
  const hasErrors = (local?.errors.length ?? 0) > 0 || ordersErr != null;

  // リプレイ再生: 詳細ポップアップの「再生」から全画面で開く。
  // tick ログが保存されているリプレイは TickBattleScreen で完全再生し、
  // 無い旧リプレイは BattleScreen がラウンド要約の模式再生にフォールバックする。
  if (playback) {
    return <BattleScreen battle={playback} onExitReplay={() => setPlayback(null)} />;
  }

  const playReplay = (d: ReplayDetail) => {
    if (!d.rounds || d.rounds.length === 0 || !d.oppBuild) return;
    setPlayback({
      opponentName: d.opponentName,
      opponentRating: d.opponentRating,
      oppBuild: d.oppBuild,
      seed: d.seed ?? 0,
      rounds: d.rounds,
      logHash: d.logHash,
      myName: profile?.name ?? "muse-mi",
      myRating: profile?.rating ?? 1500,
      myBuild: d.myBuild,
      map: d.map,
      ticks: d.ticks ?? null,
      tickStep: d.tickStep,
      arenaW: d.arenaW,
      arenaH: d.arenaH,
      tps: d.tps,
      myId: d.myId,
    });
  };

  return (
    <main className={`mx-auto w-full max-w-3xl px-4 ${tab === "custom" ? "pb-40" : "pb-10"}`}>
      <div className="flex justify-end pt-3">
        <SoundControls />
      </div>
      {/* プロフィール＋機体読み出し */}
      <section className="pt-3">
        <div className="flex items-end justify-between gap-3">
          <div>
            <p className="mono text-xs tracking-widest text-[var(--dim)]">PILOT</p>
            <p className="mono text-2xl font-bold leading-tight">
              {profile ? profile.name : "—"}
            </p>
            <p className="mono text-xs text-[var(--dim)]">
              {profile
                ? `${profile.wins}勝 ${profile.losses}敗 ${profile.draws}分`
                : "プロフィール未初期化"}
            </p>
          </div>
          <div className="text-right">
            <p className="mono text-xs tracking-widest text-[var(--dim)]">RATING</p>
            <p className="mono text-4xl font-bold leading-none text-[var(--accent)]">
              {profile ? fmtRating(profile.rating) : "—"}
            </p>
            <p className="mono text-[11px] text-[var(--dim)]">固定式Elo / 初期1500・K=32</p>
          </div>
        </div>

        {draft && local?.totals && (
          <div className="mt-4 border border-[var(--border)] bg-[var(--surface)] p-3">
            <p className="mono text-[11px] tracking-widest text-[var(--dim)]">MACHINE STATUS</p>
            <p className="mt-1 text-sm leading-snug">{buildSummary(draft.build)}</p>
            <div className="mt-3 grid grid-cols-3 gap-3">
              <Gauge label="コスト" value={local.totals.cost} max={local.totals.budget} unit="" />
              <Gauge label="重量" value={local.totals.weight} max={local.totals.capacity} unit="" />
              <Gauge
                label="電力"
                value={local.totals.power_use}
                max={local.totals.power_out}
                unit=""
              />
            </div>
            {hasErrors && (
              <ul className="mt-2 space-y-0.5">
                {local?.errors.map((e) => (
                  <li key={e} className="text-xs font-bold text-[var(--red)]">
                    ⚠ {e}
                  </li>
                ))}
                {ordersErr && (
                  <li className="text-xs font-bold text-[var(--red)]">⚠ {ordersErr}</li>
                )}
              </ul>
            )}
          </div>
        )}
      </section>

      {/* タブ */}
      <div className="mt-5 grid grid-cols-2 border border-[var(--border)]" role="tablist" aria-label="ロビータブ">
        <button
          type="button"
          role="tab"
          aria-selected={tab === "custom"}
          onClick={() => setTab("custom")}
          className={`mono py-2.5 text-sm font-bold tracking-wider ${
            tab === "custom"
              ? "bg-[var(--accent)] text-black"
              : "bg-[var(--surface)] text-[var(--dim)]"
          }`}
        >
          装備カスタム
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "replay"}
          onClick={() => setTab("replay")}
          className={`mono py-2.5 text-sm font-bold tracking-wider ${
            tab === "replay"
              ? "bg-[var(--accent)] text-black"
              : "bg-[var(--surface)] text-[var(--dim)]"
          }`}
        >
          リプレイ一覧（{data.replayCount}）
        </button>
      </div>

      {tab === "custom" ? (
        draft ? (
          <CustomEditor
            draft={draft}
            onChange={(d) => setDraft(d)}
            presets={data.presets}
            onPresetLoaded={(build, orders) => setDraft({ build, orders })}
          />
        ) : (
          <p className="mt-6 text-sm text-[var(--dim)]">構成がまだありません。</p>
        )
      ) : (
        <ReplayList onPlay={playReplay} />
      )}

      {/* 対戦ボタン（押すと編集中の構成がそのまま確定して募集が出る）。リプレイタブでは隠す */}
      {tab === "custom" && (
      <div className="fixed inset-x-0 bottom-0 border-t border-[var(--border)] bg-[var(--bg)]/95 pb-[env(safe-area-inset-bottom)] backdrop-blur">
        <div className="mx-auto w-full max-w-3xl px-4 py-3">
          <div className="grid grid-cols-2 gap-3">
            <button
              type="button"
              onClick={() => setSheetRole("host")}
              disabled={!draft || hasErrors}
              className="mono bg-[var(--accent)] py-3.5 text-base font-bold text-black disabled:opacity-40"
            >
              この構成で対戦（ホスト）
            </button>
            <button
              type="button"
              onClick={() => setSheetRole("guest")}
              disabled={!draft || hasErrors}
              className="mono border-2 border-[var(--accent)] py-3.5 text-base font-bold text-[var(--accent)] disabled:opacity-40"
            >
              この構成で対戦（ゲスト）
            </button>
          </div>
          {hasErrors && (
            <p className="mt-1.5 text-center text-xs text-[var(--red)]">
              構成の検証エラーを直すと対戦できます
            </p>
          )}
        </div>
      </div>
      )}

      {sheetRole && draft && profile && (
        <MatchSheet
          role={sheetRole}
          draft={draft}
          onClose={() => setSheetRole(null)}
        />
      )}
    </main>
  );
}

function Gauge({ label, value, max }: { label: string; value: number; max: number; unit: string }) {
  const over = value > max;
  const pct = Math.min(100, (value / Math.max(1, max)) * 100);
  return (
    <div>
      <div className="flex items-baseline justify-between">
        <span className="mono text-[11px] text-[var(--dim)]">{label}</span>
        <span className={`mono text-sm font-bold ${over ? "text-[var(--red)]" : ""}`}>
          {value}
          <span className="text-[var(--dim)]">/{max}</span>
        </span>
      </div>
      <div className="mt-1 h-2 w-full bg-[var(--surface2)]">
        <div
          className={`h-full ${over ? "bg-[var(--red)]" : "bg-[var(--green)]"}`}
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  );
}

/* ================= 装備カスタム ================= */

function SlotSelect({
  label,
  value,
  options,
  detail,
  onChange,
}: {
  label: string;
  value: string;
  options: string[];
  detail: (name: string) => string;
  onChange: (v: string) => void;
}) {
  return (
    <label className="block border border-[var(--border)] bg-[var(--surface)] p-3">
      <span className="mono text-[11px] tracking-widest text-[var(--dim)]">{label}</span>
      <select
        aria-label={label}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="mt-1 w-full bg-[var(--surface2)] px-2 py-2 text-base font-bold text-[var(--text)]"
      >
        {options.map((o) => (
          <option key={o} value={o}>
            {o}
          </option>
        ))}
      </select>
      <span className="mono mt-1 block text-[11px] text-[var(--dim)]">{detail(value)}</span>
    </label>
  );
}

function CustomEditor({
  draft,
  onChange,
  presets,
  onPresetLoaded,
}: {
  draft: { build: BuildSel; orders: Orders };
  onChange: (d: { build: BuildSel; orders: Orders }) => void;
  presets: State["presets"];
  onPresetLoaded: (build: BuildSel, orders: Orders) => void;
}) {
  const queryClient = useQueryClient();
  const b = draft.build;

  const [presetName, setPresetName] = useState("");
  // プリセット操作の結果通知。「適用しました」は手編集で構成が変わるまで残し、
  // どのプリセットが今の構成に反映されているかを行のバッジでも示す。
  const [presetNotice, setPresetNotice] = useState<{
    kind: "applied" | "saved" | "error";
    text: string;
    presetId?: number;
  } | null>(null);
  const [appliedPreset, setAppliedPreset] = useState<{ id: number; name: string } | null>(null);

  // 手編集したら「プリセットを適用した」状態ではなくなるので、バッジと適用通知を消す。
  const clearApplied = () => {
    setAppliedPreset(null);
    setPresetNotice((prev) => (prev?.kind === "applied" ? null : prev));
  };
  const setB = (patch: Partial<BuildSel>) => {
    clearApplied();
    onChange({ build: { ...b, ...patch }, orders: draft.orders });
  };
  const setO = (orders: Orders) => {
    clearApplied();
    onChange({ build: b, orders });
  };

  const savePreset = useMutation({
    mutationFn: async () =>
      await api.savePreset({ name: presetName.trim(), build: draft.build, orders: draft.orders }),
    onSuccess: () => {
      setPresetName("");
      setPresetNotice({ kind: "saved", text: "プリセットを保存しました" });
      void queryClient.invalidateQueries({ queryKey: ["state"] });
    },
    onError: (e) =>
      setPresetNotice({ kind: "error", text: e instanceof Error ? e.message : String(e) }),
  });
  const applyPreset = useMutation({
    mutationFn: async (preset: { id: number; name: string }) => {
      const res = await api.applyPreset({ id: preset.id });
      return { res, preset };
    },
    onSuccess: ({ res, preset }) => {
      onPresetLoaded(res.build, res.orders);
      setAppliedPreset(preset);
      setPresetNotice({
        kind: "applied",
        text: `プリセット「${preset.name}」を適用しました`,
        presetId: preset.id,
      });
      void queryClient.invalidateQueries({ queryKey: ["state"] });
    },
    onError: (e) =>
      setPresetNotice({ kind: "error", text: e instanceof Error ? e.message : String(e) }),
  });
  const deletePreset = useMutation({
    mutationFn: async (id: number) => await api.deletePreset({ id }),
    onSuccess: (_res, id) => {
      setAppliedPreset((prev) => (prev?.id === id ? null : prev));
      setPresetNotice((prev) =>
        prev?.kind === "applied" && prev.presetId === id ? null : prev,
      );
      void queryClient.invalidateQueries({ queryKey: ["state"] });
    },
    onError: (e) =>
      setPresetNotice({ kind: "error", text: e instanceof Error ? e.message : String(e) }),
  });

  const fr = FRAMES[b.frame];
  const wp = WEAPONS[b.weapon];
  const energyBonus = auxEnergyBonus(b.aux);
  const gen = GENERATORS[b.generator ?? DEFAULT_GENERATOR];
  const coolingMult = auxCoolingMult(b.aux);
  const machine =
    fr && wp
      ? [
          ["体力", energyBonus > 0 ? `${fr.durability + energyBonus}（+${energyBonus}）` : fr.durability],
          ["EN上限", gen?.en_max ?? "—"],
          ["EN回復/tick", gen?.en_regen ?? "—"],
          ["発射コスト倍率", gen ? `×${gen.fire_cost_mult}` : "—"],
          ...(coolingMult > 1 ? [["冷却倍率", `×${coolingMult.toFixed(1)}`] as [string, string]] : []),
          ["装甲強度", ARMORS[b.armor]?.strength ?? "—"],
          ["最高速度", ENGINES[b.engine]?.max_speed ?? "—"],
          ["加速", ENGINES[b.engine]?.accel ?? "—"],
          ["火力上限", wp.firepower_max],
          ["射程", wp.range],
          ["発射間隔", `${wp.fire_interval} tick`],
          ["貫通", wp.pierce],
          ["索敵範囲", SENSORS[b.sensor]?.scan_range ?? "—"],
          ["レーダー旋回", SENSORS[b.sensor]?.radar_turn ?? "—"],
        ]
      : [];

  return (
    <section className="mt-4 space-y-5">
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        <SlotSelect
          label="FRAME フレーム"
          value={b.frame}
          options={Object.keys(FRAMES)}
          detail={(n) => {
            const d = FRAMES[n];
            return d ? `耐久${d.durability} 耐荷重${d.capacity} 補助枠${d.aux_slots} コスト${d.cost}` : "";
          }}
          onChange={(v) => setB({ frame: v })}
        />
        <SlotSelect
          label="ARMOR 装甲"
          value={b.armor}
          options={Object.keys(ARMORS)}
          detail={(n) => {
            const d = ARMORS[n];
            return d ? `強度${d.strength} 重量${d.weight} コスト${d.cost}` : "";
          }}
          onChange={(v) => setB({ armor: v })}
        />
        <SlotSelect
          label="ARMOR DIST 装甲配分"
          value={b.armor_distribution}
          options={Object.keys(DISTS)}
          detail={(n) => {
            const d = DISTS[n];
            return d ? `前${d.front} / 側${d.side} / 後${d.rear}` : "";
          }}
          onChange={(v) => setB({ armor_distribution: v })}
        />
        <SlotSelect
          label="ENGINE エンジン"
          value={b.engine}
          options={Object.keys(ENGINES)}
          detail={(n) => {
            const d = ENGINES[n];
            return d ? `速度${d.max_speed} 加速${d.accel} 出力${d.power_out} 重量${d.weight} コスト${d.cost}` : "";
          }}
          onChange={(v) => setB({ engine: v })}
        />
        <SlotSelect
          label="WEAPON 武器"
          value={b.weapon}
          options={Object.keys(WEAPONS)}
          detail={(n) => {
            const d = WEAPONS[n];
            if (!d) return "";
            const note = WEAPON_NOTES[n];
            return `火力${d.firepower_max} 射程${d.range} 間隔${d.fire_interval} 貫通${d.pierce} 電力${d.power_use} コスト${d.cost}${note ? ` ・${note}` : ""}`;
          }}
          onChange={(v) => setB({ weapon: v })}
        />
        <SlotSelect
          label="SENSOR センサー"
          value={b.sensor}
          options={Object.keys(SENSORS)}
          detail={(n) => {
            const d = SENSORS[n];
            if (!d) return "";
            const note = SENSOR_NOTES[n];
            return `索敵${d.scan_range} 旋回${d.radar_turn} 電力${d.power_use} 重量${d.weight} コスト${d.cost}${note ? ` ・${note}` : ""}`;
          }}
          onChange={(v) => setB({ sensor: v })}
        />
        <SlotSelect
          label="GENERATOR ジェネレーター"
          value={b.generator ?? DEFAULT_GENERATOR}
          options={Object.keys(GENERATORS)}
          detail={(n) => {
            const d = GENERATORS[n];
            return d
              ? `EN上限${d.en_max} 回復${d.en_regen}/tick 発射コスト×${d.fire_cost_mult} 重量${d.weight} コスト${d.cost}`
              : "";
          }}
          onChange={(v) => setB({ generator: v })}
        />
      </div>

      <fieldset className="border border-[var(--border)] bg-[var(--surface)] p-3">
        <legend className="mono px-1 text-[11px] tracking-widest text-[var(--dim)]">
          AUX 補助装備
        </legend>
        <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
          {Object.entries(AUX).map(([name, d]) => {
            const checked = b.aux.includes(name);
            return (
              <label
                key={name}
                className="flex min-h-11 cursor-pointer items-center gap-2 bg-[var(--surface2)] px-3 py-2"
              >
                <input
                  type="checkbox"
                  checked={checked}
                  onChange={(e) =>
                    setB({ aux: e.target.checked ? [...b.aux, name] : b.aux.filter((a) => a !== name) })
                  }
                  className="h-5 w-5 accent-[#f5a623]"
                />
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-bold">{name}</span>
                  <span className="block text-[11px] text-[var(--dim)]">
                    {AUX_EFFECT_LABELS[name] ?? ""}
                  </span>
                </span>
                <span className="mono text-[11px] text-[var(--dim)]">
                  重{d.weight} コ{d.cost} 電{d.power_use}
                </span>
              </label>
            );
          })}
        </div>
      </fieldset>

      <div className="border border-[var(--border)] bg-[var(--surface)] p-3">
        <p className="mono text-[11px] tracking-widest text-[var(--dim)]">DERIVED STATS（エンジン換算）</p>
        <dl className="mt-2 grid grid-cols-3 gap-x-3 gap-y-2">
          {machine.map(([k, v]) => (
            <div key={String(k)}>
              <dt className="text-[11px] text-[var(--dim)]">{k}</dt>
              <dd className="mono text-base font-bold">{v}</dd>
            </div>
          ))}
        </dl>
      </div>

      <OrdersEditor orders={draft.orders} onChange={setO} />

      <div className="border border-[var(--border)] bg-[var(--surface)] p-3">
        <p className="mono text-[11px] tracking-widest text-[var(--dim)]">PRESETS 構成プリセット</p>
        {presetNotice && (
          <p
            role="status"
            aria-live="polite"
            className={`mt-2 border px-3 py-2 text-sm font-bold ${
              presetNotice.kind === "error"
                ? "border-[var(--red)] text-[var(--red)]"
                : "border-[var(--green)] bg-[var(--surface2)] text-[var(--green)]"
            }`}
          >
            {presetNotice.kind === "error" ? "⚠ " : "✓ "}
            {presetNotice.text}
            {presetNotice.kind === "applied" && (
              <span className="mt-0.5 block text-[11px] font-normal text-[var(--dim)]">
                装備と戦闘AIに反映されています。構成を手で変えるとこの表示は消えます。
              </span>
            )}
          </p>
        )}
        {presets.length > 0 && (
          <ul className="mt-2 divide-y divide-[var(--border)]">
            {presets.map((p) => (
              <li key={p.id} className="flex items-center gap-2 py-2">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-bold">
                    {p.name}
                    {appliedPreset?.id === p.id && (
                      <span className="mono ml-2 bg-[var(--green)] px-1.5 py-0.5 text-[11px] font-bold text-black">
                        ✓ 適用中
                      </span>
                    )}
                  </p>
                  <p className="truncate text-[11px] text-[var(--dim)]">{buildSummary(p.build)}</p>
                </div>
                <button
                  type="button"
                  disabled={applyPreset.isPending}
                  onClick={() => applyPreset.mutate({ id: p.id, name: p.name })}
                  className="mono border border-[var(--border)] bg-[var(--surface2)] px-3 py-1.5 text-xs font-bold disabled:opacity-40"
                >
                  {applyPreset.isPending && applyPreset.variables?.id === p.id
                    ? "適用中…"
                    : "読み込む"}
                </button>
                <button
                  type="button"
                  aria-label={`プリセット「${p.name}」を削除`}
                  onClick={() => deletePreset.mutate(p.id)}
                  className="mono px-2 py-1.5 text-xs font-bold text-[var(--red)]"
                >
                  削除
                </button>
              </li>
            ))}
          </ul>
        )}
        <div className="mt-2 flex gap-2">
          <input
            aria-label="プリセット名"
            value={presetName}
            onChange={(e) => setPresetName(e.target.value)}
            placeholder="プリセット名"
            {...FIELDS.savePreset.name}
            className="min-w-0 flex-1 border border-[var(--border)] bg-[var(--surface2)] px-3 py-2 text-sm text-[var(--text)]"
          />
          <button
            type="button"
            disabled={!presetName.trim() || savePreset.isPending}
            onClick={() => savePreset.mutate()}
            className="mono border border-[var(--border)] bg-[var(--surface2)] px-3 py-2 text-sm font-bold disabled:opacity-40"
          >
            この構成を保存
          </button>
        </div>
      </div>
    </section>
  );
}

/* ================= Pilot (orders) 編集 ================= */

function NumField({
  label,
  value,
  onChange,
  fields,
  step,
}: {
  label: string;
  value: number;
  onChange: (v: number) => void;
  fields?: Record<string, unknown>;
  step?: number;
}) {
  return (
    <label className="block">
      <span className="text-[11px] text-[var(--dim)]">{label}</span>
      <input
        type="number"
        value={Number.isFinite(value) ? value : 0}
        step={step ?? "any"}
        {...(fields ?? {})}
        onChange={(e) => onChange(Number(e.target.value))}
        className="mono mt-0.5 w-full border border-[var(--border)] bg-[var(--surface2)] px-2 py-1.5 text-sm font-bold text-[var(--text)]"
      />
    </label>
  );
}

function BoolField({
  label,
  value,
  onChange,
}: {
  label: string;
  value: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <label className="flex min-h-11 cursor-pointer items-center gap-2">
      <input
        type="checkbox"
        checked={value}
        onChange={(e) => onChange(e.target.checked)}
        className="h-5 w-5 accent-[#f5a623]"
      />
      <span className="text-sm">{label}</span>
    </label>
  );
}

function OrdersEditor({ orders: o, onChange }: { orders: Orders; onChange: (o: Orders) => void }) {
  const set = (patch: Partial<Orders>) => onChange({ ...o, ...patch });
  return (
    <div className="border border-[var(--border)] bg-[var(--surface)] p-3">
      <p className="mono text-[11px] tracking-widest text-[var(--dim)]">
        PILOT / ORDERS 戦闘AI（固定判断表への方針）
      </p>

      <p className="mono mt-3 text-xs font-bold text-[var(--accent)]">TARGET DISTANCE 維持距離</p>
      <div className="mt-1 grid grid-cols-2 gap-2 sm:grid-cols-4">
        <NumField label="基準距離 base" value={o.target_distance.base} fields={FIELDS.saveLoadout.orders.target_distance.base} onChange={(v) => set({ target_distance: { ...o.target_distance, base: v } })} />
        <NumField label="下限 min" value={o.target_distance.min} fields={FIELDS.saveLoadout.orders.target_distance.min} onChange={(v) => set({ target_distance: { ...o.target_distance, min: v } })} />
        <NumField label="上限 max" value={o.target_distance.max} fields={FIELDS.saveLoadout.orders.target_distance.max} onChange={(v) => set({ target_distance: { ...o.target_distance, max: v } })} />
        <NumField label="エネルギー差調整" value={o.target_distance.energy_diff_adjust} fields={FIELDS.saveLoadout.orders.target_distance.energy_diff_adjust} onChange={(v) => set({ target_distance: { ...o.target_distance, energy_diff_adjust: v } })} />
      </div>

      <p className="mono mt-4 text-xs font-bold text-[var(--accent)]">RETREAT 後退条件</p>
      <div className="mt-1 grid grid-cols-2 gap-2 sm:grid-cols-3">
        <NumField label="自エネルギー低下 %(以下)" value={o.retreat.energy_below_pct} fields={FIELDS.saveLoadout.orders.retreat.energy_below_pct} onChange={(v) => set({ retreat: { ...o.retreat, energy_below_pct: v } })} />
        <NumField label="エネルギー差 %(以下)" value={o.retreat.energy_diff_below} fields={FIELDS.saveLoadout.orders.retreat.energy_diff_below} onChange={(v) => set({ retreat: { ...o.retreat, energy_diff_below: v } })} />
        <NumField label="直近被弾 %(以上)" value={o.retreat.recent_damage_above} fields={FIELDS.saveLoadout.orders.retreat.recent_damage_above} onChange={(v) => set({ retreat: { ...o.retreat, recent_damage_above: v } })} />
        <NumField label="ヒステリシス %" value={o.retreat.hysteresis_pct} fields={FIELDS.saveLoadout.orders.retreat.hysteresis_pct} onChange={(v) => set({ retreat: { ...o.retreat, hysteresis_pct: v } })} />
        <NumField label="敵瀕死なら後退しない %" value={o.retreat.enemy_near_death_pct} fields={FIELDS.saveLoadout.orders.retreat.enemy_near_death_pct} onChange={(v) => set({ retreat: { ...o.retreat, enemy_near_death_pct: v } })} />
      </div>

      <p className="mono mt-4 text-xs font-bold text-[var(--accent)]">MOVEMENT 移動スタイル</p>
      <div className="mt-1 grid grid-cols-1 gap-2 sm:grid-cols-2">
        {(
          [
            ["advantage_style", "有利なとき"],
            ["disadvantage_wall_style", "壁際で不利なとき"],
            ["even_under_fire_style", "互角で被弾中"],
            ["default_style", "それ以外"],
          ] as const
        ).map(([key, label]) => (
          <label key={key} className="block">
            <span className="text-[11px] text-[var(--dim)]">{label}</span>
            <select
              aria-label={`移動スタイル: ${label}`}
              value={o.movement[key]}
              onChange={(e) =>
                set({ movement: { ...o.movement, [key]: e.target.value as Orders["movement"][typeof key] } })
              }
              className="mt-0.5 w-full bg-[var(--surface2)] px-2 py-2 text-sm font-bold text-[var(--text)]"
            >
              {MOVE_STYLES.map((s) => (
                <option key={s} value={s}>
                  {MOVE_STYLE_LABELS[s]}
                </option>
              ))}
            </select>
          </label>
        ))}
        <BoolField
          label="被弾・壁・衝突で周回方向を反転"
          value={o.movement.orbit_flip_on_hit}
          onChange={(v) => set({ movement: { ...o.movement, orbit_flip_on_hit: v } })}
        />
      </div>

      <p className="mono mt-4 text-xs font-bold text-[var(--accent)]">RADAR レーダー</p>
      <div className="mt-1 grid grid-cols-2 gap-2">
        <label className="block">
          <span className="text-[11px] text-[var(--dim)]">モード</span>
          <select
            aria-label="レーダーモード"
            value={o.radar.mode}
            onChange={(e) => set({ radar: { ...o.radar, mode: e.target.value as "lock" | "spin" } })}
            className="mt-0.5 w-full bg-[var(--surface2)] px-2 py-2 text-sm font-bold text-[var(--text)]"
          >
            <option value="lock">lock（敵に追随）</option>
            <option value="spin">spin（回転し続ける）</option>
          </select>
        </label>
        <NumField label="見失い→探索切替 tick" value={o.radar.spin_when_lost_turns} fields={FIELDS.saveLoadout.orders.radar.spin_when_lost_turns} onChange={(v) => set({ radar: { ...o.radar, spin_when_lost_turns: Math.trunc(v) } })} />
      </div>

      <p className="mono mt-4 text-xs font-bold text-[var(--accent)]">FIRE 射撃方針</p>
      <div className="mt-1 grid grid-cols-2 gap-2 sm:grid-cols-4">
        <NumField label="近距離の火力" value={o.fire.power_close} fields={FIELDS.saveLoadout.orders.fire.power_close} onChange={(v) => set({ fire: { ...o.fire, power_close: v } })} />
        <NumField label="中距離の火力" value={o.fire.power_mid} fields={FIELDS.saveLoadout.orders.fire.power_mid} onChange={(v) => set({ fire: { ...o.fire, power_mid: v } })} />
        <NumField label="遠距離の火力" value={o.fire.power_far} fields={FIELDS.saveLoadout.orders.fire.power_far} onChange={(v) => set({ fire: { ...o.fire, power_far: v } })} />
        <NumField label="撃たない自エネルギー %" value={o.fire.hold_when_energy_below_pct} fields={FIELDS.saveLoadout.orders.fire.hold_when_energy_below_pct} onChange={(v) => set({ fire: { ...o.fire, hold_when_energy_below_pct: v } })} />
      </div>
      <BoolField
        label="予測射撃（敵の移動を先読み）"
        value={o.fire.predictive}
        onChange={(v) => set({ fire: { ...o.fire, predictive: v } })}
      />

      <p className="mono mt-4 text-xs font-bold text-[var(--accent)]">AUX 補助装備</p>
      <div className="mt-1 grid grid-cols-1 gap-2 sm:grid-cols-2">
        <label className="block">
          <span className="text-[11px] text-[var(--dim)]">ブースターの発動条件</span>
          <select
            aria-label="ブースターの発動条件"
            value={o.aux?.booster ?? "both"}
            onChange={(e) =>
              set({
                aux: {
                  booster: e.target.value as Orders["aux"]["booster"],
                  emp: o.aux?.emp ?? "on",
                },
              })
            }
            className="mt-0.5 w-full bg-[var(--surface2)] px-2 py-2 text-sm font-bold text-[var(--text)]"
          >
            <option value="off">off（使わない）</option>
            <option value="chase">chase（追跡時）</option>
            <option value="retreat">retreat（後退時）</option>
            <option value="both">both（追跡・後退の両方）</option>
          </select>
        </label>
        <label className="block">
          <span className="text-[11px] text-[var(--dim)]">EMP装置のパルス発動</span>
          <select
            aria-label="EMP装置のパルス発動"
            value={o.aux?.emp ?? "on"}
            onChange={(e) =>
              set({
                aux: {
                  booster: o.aux?.booster ?? "both",
                  emp: e.target.value as Orders["aux"]["emp"],
                },
              })
            }
            className="mt-0.5 w-full bg-[var(--surface2)] px-2 py-2 text-sm font-bold text-[var(--text)]"
          >
            <option value="on">on（間隔ごとに自動発動）</option>
            <option value="off">off（発動しない）</option>
          </select>
        </label>
      </div>
      <p className="mt-1 text-[11px] text-[var(--dim)]">
        ブースターを積んでいない構成では発動しません。chase は敵を捕捉中で維持距離の上限より遠いとき、retreat は後退判断中に発動します。
      </p>
      <p className="mt-1 text-[11px] text-[var(--dim)]">
        EMP装置を積んでいない構成では発動しません。on のとき300tickごとにパルスを放ち、範囲400以内の敵を45tick無力化します（索敵・発射不可）。
      </p>
      <p className="mt-1 text-[11px] text-[var(--dim)]">
        火力は機体の firepower_max で頭打ち。rev は orders の版番号（現在 {o.rev}）。
      </p>
    </div>
  );
}

/* ================= 対戦設定シート ================= */

function MatchSheet({
  role,
  draft,
  onClose,
}: {
  role: "host" | "guest";
  draft: { build: BuildSel; orders: Orders };
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const [rule, setRule] = useState<string>("1v1");
  const [mapId, setMapId] = useState<string>("arena_open_01");
  const [rounds, setRounds] = useState(3);
  const [anyRating, setAnyRating] = useState(true);
  const [min, setMin] = useState("");
  const [max, setMax] = useState("");
  const [note, setNote] = useState("");
  const [err, setErr] = useState<string | null>(null);

  // マップ選択肢は現在のルールに対応するものだけ。ルールを変えて選択中の
  // マップが対応しなくなったら、そのルールの先頭マップに寄せる。
  const mapOptions = mapsForRule(rule);
  const effectiveMapId = mapOptions.some((m) => m.id === mapId)
    ? mapId
    : (mapOptions[0]?.id ?? "arena_open_01");

  const start = useMutation({
    mutationFn: async () => {
      // 対戦ボタンに構成保存を内蔵: 編集中の構成をまず現在の構成として確定してから募集を出す
      const saved = await api.saveLoadout({ build: draft.build, orders: draft.orders });
      if (saved.errors.length)
        throw new Error(`構成に問題があります: ${saved.errors.join(" / ")}`);
      return await api.startSearch({
        role,
        rule: rule as "1v1" | "2v2" | "royale",
        mapId: effectiveMapId,
        rounds,
        desiredMin: anyRating || min.trim() === "" ? null : Number(min),
        desiredMax: anyRating || max.trim() === "" ? null : Number(max),
        note: note.trim(),
      });
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["state"] });
      onClose();
    },
    onError: (e) => setErr(e instanceof Error ? e.message : String(e)),
  });

  return (
    <div className="fixed inset-0 z-20 flex items-end justify-center bg-black/70 sm:items-center" role="dialog" aria-modal="true" aria-label="対戦設定">
      <div className="max-h-[92vh] w-full max-w-lg overflow-y-auto border border-[var(--border)] bg-[var(--surface)] p-4 pb-6">
        <div className="flex items-center justify-between">
          <h2 className="mono text-lg font-bold">
            対戦設定（{role === "host" ? "ホスト" : "ゲスト"}）
          </h2>
          <button type="button" onClick={onClose} aria-label="対戦設定を閉じる" className="mono px-3 py-2 text-lg text-[var(--dim)]">
            ✕
          </button>
        </div>
        <p className="mt-1 text-xs text-[var(--dim)]">
          {role === "host"
            ? "ホスト募集を探しているゲストと組み合わされます。相手から構成と戦闘AIを受け取り、自分の構成・戦闘AIと今回のシードを返して通信終了、その後各自のVMで再生します。"
            : "ゲスト募集を探しているホストと組み合わされます。相手へ構成と戦闘AIを送り、相手の構成・戦闘AIと今回のシードを受け取って通信終了、その後各自のVMで再生します。"}
        </p>
        <p className="mt-2 text-xs text-[var(--dim)]">
          構成: {buildSummary(draft.build)}（募集を出すと、この編集中の構成がそのまま確定します）
        </p>

        <fieldset className="mt-4">
          <legend className="mono text-xs font-bold tracking-widest text-[var(--dim)]">バトルルール</legend>
          <div className="mt-1.5 space-y-1.5">
            {RULES.map((r) => (
              <label
                key={r.id}
                className={`flex min-h-11 cursor-pointer items-center gap-2 border px-3 py-2 ${
                  rule === r.id ? "border-[var(--accent)] bg-[var(--surface2)]" : "border-[var(--border)]"
                }`}
              >
                <input
                  type="radio"
                  name="battle-rule"
                  value={r.id}
                  checked={rule === r.id}
                  onChange={() => setRule(r.id)}
                  className="h-5 w-5 accent-[#f5a623]"
                />
                <span className="flex-1 text-sm font-bold">{r.label}</span>
                <span className="text-[11px] text-[var(--dim)]">{r.note}</span>
              </label>
            ))}
          </div>
        </fieldset>

        <fieldset className="mt-4">
          <legend className="mono text-xs font-bold tracking-widest text-[var(--dim)]">マップ</legend>
          <div className="mt-1.5 space-y-1.5">
            {mapOptions.length === 0 && (
              <p className="text-xs text-[var(--dim)]">このルールに対応するマップはまだありません。</p>
            )}
            {mapOptions.map((m) => (
              <label
                key={m.id}
                className={`flex min-h-11 cursor-pointer items-center gap-2 border px-3 py-2 ${
                  effectiveMapId === m.id ? "border-[var(--accent)] bg-[var(--surface2)]" : "border-[var(--border)]"
                }`}
              >
                <input
                  type="radio"
                  name="battle-map"
                  value={m.id}
                  checked={effectiveMapId === m.id}
                  onChange={() => setMapId(m.id)}
                  className="h-5 w-5 accent-[#f5a623]"
                />
                <span className="flex-1 text-sm font-bold">{m.name}</span>
                <span className="text-[11px] text-[var(--dim)]">
                  {m.obstacles.length > 0 ? `遮蔽物 ${m.obstacles.length}個` : "遮蔽なし"} / {m.id}
                </span>
              </label>
            ))}
          </div>
        </fieldset>

        <div className="mt-4 grid grid-cols-2 gap-3">
          <label className="block">
            <span className="mono text-xs font-bold tracking-widest text-[var(--dim)]">ラウンド数</span>
            <select
              aria-label="ラウンド数"
              value={rounds}
              onChange={(e) => setRounds(Number(e.target.value))}
              className="mt-1 w-full bg-[var(--surface2)] px-2 py-2 text-base font-bold text-[var(--text)]"
            >
              {[1, 2, 3, 4, 5].map((n) => (
                <option key={n} value={n}>
                  {n} ラウンド
                </option>
              ))}
            </select>
          </label>
          <div>
            <span className="mono text-xs font-bold tracking-widest text-[var(--dim)]">求めるレート</span>
            <label className="mt-1 flex min-h-11 cursor-pointer items-center gap-2">
              <input
                type="checkbox"
                checked={anyRating}
                onChange={(e) => setAnyRating(e.target.checked)}
                className="h-5 w-5 accent-[#f5a623]"
              />
              <span className="text-sm">指定なし</span>
            </label>
          </div>
        </div>
        {!anyRating && (
          <div className="mt-2 grid grid-cols-2 gap-3">
            <label className="block">
              <span className="text-[11px] text-[var(--dim)]">下限</span>
              <input
                type="number"
                aria-label="求めるレートの下限"
                value={min}
                onChange={(e) => setMin(e.target.value)}
                {...FIELDS.startSearch.desiredMin}
                placeholder="例 1400"
                className="mono mt-0.5 w-full border border-[var(--border)] bg-[var(--surface2)] px-2 py-2 text-sm font-bold text-[var(--text)]"
              />
            </label>
            <label className="block">
              <span className="text-[11px] text-[var(--dim)]">上限</span>
              <input
                type="number"
                aria-label="求めるレートの上限"
                value={max}
                onChange={(e) => setMax(e.target.value)}
                {...FIELDS.startSearch.desiredMax}
                placeholder="例 1700"
                className="mono mt-0.5 w-full border border-[var(--border)] bg-[var(--surface2)] px-2 py-2 text-sm font-bold text-[var(--text)]"
              />
            </label>
          </div>
        )}

        <label className="mt-4 block">
          <span className="mono text-xs font-bold tracking-widest text-[var(--dim)]">募集メモ（任意）</span>
          <input
            value={note}
            onChange={(e) => setNote(e.target.value)}
            {...FIELDS.startSearch.note}
            placeholder="例: ふだんの構成で。レート近め希望"
            className="mt-1 w-full border border-[var(--border)] bg-[var(--surface2)] px-3 py-2 text-sm text-[var(--text)]"
          />
        </label>

        {err && <p className="mt-3 text-sm font-bold text-[var(--red)]">{err}</p>}

        <button
          type="button"
          disabled={start.isPending}
          onClick={() => start.mutate()}
          className="mono mt-5 w-full bg-[var(--accent)] py-3.5 text-base font-bold text-black disabled:opacity-40"
        >
          {start.isPending ? "構成を確定して送信中…" : "この構成で募集を出す"}
        </button>
        <p className="mt-2 text-[11px] leading-relaxed text-[var(--dim)]">
          押すとClaudeへ募集依頼が届き、起こしがかかります。募集する場所は事前にチャットで伝えた場所です（このアプリは場所を指定しません）。監視は1分間隔で、取り決めた時間まで続きます。
        </p>
      </div>
    </div>
  );
}

/* ================= 探しています画面 ================= */

function SearchingScreen({ session, data }: { session: Session; data: State }) {
  const queryClient = useQueryClient();
  const [elapsed, setElapsed] = useState(0);
  const [cancelErr, setCancelErr] = useState<string | null>(null);
  const cancelling = session.state === "cancelling";

  useEffect(() => {
    if (!session.startedAt) return;
    const t = setInterval(
      () => setElapsed(Math.max(0, Math.floor((Date.now() - new Date(session.startedAt as string).getTime()) / 1000))),
      500,
    );
    return () => clearInterval(t);
  }, [session.startedAt]);

  const cancel = useMutation({
    mutationFn: async () => await api.cancelSearch({}),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ["state"] }),
    onError: (e) => setCancelErr(e instanceof Error ? e.message : String(e)),
  });

  const mm = String(Math.floor(elapsed / 60)).padStart(2, "0");
  const ss = String(elapsed % 60).padStart(2, "0");
  const ruleLabel = RULES.find((r) => r.id === session.rule)?.label ?? session.rule ?? "";

  return (
    <main className="mx-auto flex min-h-screen w-full max-w-3xl flex-col px-4 pb-10">
      <div className="flex justify-end pt-3">
        <SoundControls />
      </div>
      <div className="flex flex-1 flex-col items-center justify-center py-10 text-center">
        <div className="relative h-44 w-44" aria-hidden="true">
          <div className="absolute inset-0 rounded-full border border-[var(--border)]" />
          <div className="absolute inset-6 rounded-full border border-[var(--border)]" />
          <div className="absolute inset-12 rounded-full border border-[var(--border)]" />
          <div
            className="absolute inset-0 rounded-full"
            style={{
              background:
                "conic-gradient(from 0deg, rgba(87,227,137,0.5), rgba(87,227,137,0) 70deg)",
              animation: "radarspin 2.6s linear infinite",
            }}
          />
          <div className="pulse-ring absolute left-1/2 top-1/2 h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full bg-[var(--green)]" />
        </div>
        <h1 className="mono mt-8 text-2xl font-bold tracking-wide">
          {cancelling ? "募集をやめています…" : "対戦相手を探しています…"}
        </h1>
        <p className="mono mt-2 text-3xl font-bold text-[var(--accent)]">
          {mm}:{ss}
        </p>
        <p className="mt-3 max-w-md text-sm leading-relaxed text-[var(--dim)]">
          {cancelling
            ? "キャンセル告知をClaudeへ送りました。Claudeが受け取るとロビーに戻ります。"
            : "Claudeが募集を監視しています（1分間隔）。相手が見つかると段取りのうえで戦闘画面へ移ります。この画面のままお待ちください。"}
        </p>

        <dl className="mono mt-6 grid grid-cols-2 gap-x-8 gap-y-1.5 text-left text-sm">
          <dt className="text-[var(--dim)]">ロール</dt>
          <dd className="font-bold">{session.role === "host" ? "ホスト（相手のゲスト募集を探す）" : "ゲスト（相手のホスト募集を探す）"}</dd>
          <dt className="text-[var(--dim)]">ルール</dt>
          <dd className="font-bold">{ruleLabel}</dd>
          <dt className="text-[var(--dim)]">マップ</dt>
          <dd className="font-bold">{mapDisplayName(session.mapId)}</dd>
          <dt className="text-[var(--dim)]">ラウンド</dt>
          <dd className="font-bold">{session.rounds ?? "—"}</dd>
          <dt className="text-[var(--dim)]">希望レート</dt>
          <dd className="font-bold">
            {session.desiredMin == null && session.desiredMax == null
              ? "指定なし"
              : `${session.desiredMin ?? "—"} 〜 ${session.desiredMax ?? "—"}`}
          </dd>
          {session.note && (
            <>
              <dt className="text-[var(--dim)]">メモ</dt>
              <dd className="font-bold">{session.note}</dd>
            </>
          )}
          <dt className="text-[var(--dim)]">自機</dt>
          <dd className="font-bold">{data.profile?.name}（レート {fmtRating(data.profile?.rating)}）</dd>
        </dl>
        {data.loadout && (
          <p className="mt-2 max-w-md text-xs text-[var(--dim)]">{buildSummary(data.loadout.build)}</p>
        )}
      </div>

      {!cancelling && (
        <div>
          {cancelErr && <p className="mb-2 text-center text-sm font-bold text-[var(--red)]">{cancelErr}</p>}
          <button
            type="button"
            disabled={cancel.isPending}
            onClick={() => cancel.mutate()}
            className="mono w-full border-2 border-[var(--red)] py-3.5 text-base font-bold text-[var(--red)] disabled:opacity-40"
          >
            募集をやめる
          </button>
        </div>
      )}
    </main>
  );
}

/* ================= リプレイ一覧 ================= */

function ReplayList({ onPlay }: { onPlay: (d: ReplayDetail) => void }) {
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState<"date" | "opponent" | "rating">("date");
  const [dir, setDir] = useState<"asc" | "desc">("desc");
  const [detailId, setDetailId] = useState<number | null>(null);

  const list = useQuery({
    queryKey: ["replays", { search, sort, dir }],
    queryFn: () => api.listReplays({ search, sort, dir, limit: 100 }),
  });

  return (
    <section className="mt-4">
      <div className="flex flex-wrap items-center gap-2">
        <input
          aria-label="対戦相手の名前で検索"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          {...FIELDS.listReplays.search}
          placeholder="相手の名前で検索"
          className="min-w-0 flex-1 border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm text-[var(--text)]"
        />
        <label className="flex items-center gap-1.5 text-xs text-[var(--dim)]">
          並び替え
          <select
            aria-label="リプレイの並び替え"
            value={`${sort}:${dir}`}
            onChange={(e) => {
              const [s, d] = e.target.value.split(":") as ["date" | "opponent" | "rating", "asc" | "desc"];
              setSort(s);
              setDir(d);
            }}
            className="bg-[var(--surface)] px-2 py-2 text-sm font-bold text-[var(--text)]"
          >
            <option value="date:desc">日付（新しい順）</option>
            <option value="date:asc">日付（古い順）</option>
            <option value="opponent:asc">相手名（昇順）</option>
            <option value="opponent:desc">相手名（降順）</option>
            <option value="rating:desc">相手レート（高い順）</option>
            <option value="rating:asc">相手レート（低い順）</option>
          </select>
        </label>
      </div>

      {list.isPending && <p className="mono mt-6 text-sm text-[var(--dim)]">LOADING…</p>}
      {list.error && (
        <p className="mt-6 text-sm text-[var(--red)]">読み込みに失敗しました: {String(list.error)}</p>
      )}
      {list.data && list.data.replays.length === 0 && (
        <p className="mt-8 text-center text-sm text-[var(--dim)]">
          {search ? "該当するリプレイがありません。" : "まだリプレイがありません。対戦するとここに残ります。"}
        </p>
      )}
      <ul className="mt-3 divide-y divide-[var(--border)] border border-[var(--border)] bg-[var(--surface)]">
        {list.data?.replays.map((r) => (
          <li key={r.id}>
            <button
              type="button"
              onClick={() => setDetailId(r.id)}
              className="flex w-full items-center gap-3 px-3 py-3 text-left"
              aria-label={`リプレイ詳細: ${r.opponentName} 戦 ${fmtDate(r.playedAt)}${r.seed != null ? ` seed ${r.seed}` : ""} スコア ${Math.round(r.scoreFor)}-${Math.round(r.scoreAgainst)}`}
            >
              <span
                className={`mono w-10 shrink-0 text-center text-sm font-bold ${
                  r.result === "win"
                    ? "text-[var(--green)]"
                    : r.result === "loss"
                      ? "text-[var(--red)]"
                      : "text-[var(--dim)]"
                }`}
              >
                {r.result === "win" ? "WIN" : r.result === "loss" ? "LOSE" : "DRAW"}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-bold">
                  vs {r.opponentName}
                  <span className="mono ml-2 text-xs font-normal text-[var(--dim)]">
                    レート {fmtRating(r.opponentRating)}
                  </span>
                </span>
                <span className="mono block text-[11px] text-[var(--dim)]">
                  {fmtDate(r.playedAt)} / {r.rule} / {r.mapName} / ラウンド {r.roundsFor}-{r.roundsAgainst} / スコア{" "}
                  {Math.round(r.scoreFor)}-{Math.round(r.scoreAgainst)}
                  {r.seed != null ? ` / seed ${r.seed}` : ""}
                  {r.hasTicks ? " / tick記録あり" : ""}
                </span>
              </span>
              <span className="mono text-xs text-[var(--dim)]">▶</span>
            </button>
          </li>
        ))}
      </ul>

      {detailId != null && (
        <ReplayDetailModal id={detailId} onClose={() => setDetailId(null)} onPlay={onPlay} />
      )}
    </section>
  );
}

function ReplayDetailModal({
  id,
  onClose,
  onPlay,
}: {
  id: number;
  onClose: () => void;
  onPlay: (d: ReplayDetail) => void;
}) {
  const detail = useQuery({
    queryKey: ["replay", id],
    queryFn: () => api.getReplay({ id }),
  });
  const d: ReplayDetail | undefined = detail.data;
  return (
    <div className="fixed inset-0 z-20 flex items-end justify-center bg-black/70 sm:items-center" role="dialog" aria-modal="true" aria-label="リプレイ詳細">
      <div className="max-h-[92vh] w-full max-w-lg overflow-y-auto border border-[var(--border)] bg-[var(--surface)] p-4 pb-6">
        <div className="flex items-center justify-between">
          <h2 className="mono text-lg font-bold">リプレイ詳細</h2>
          <button type="button" onClick={onClose} aria-label="リプレイ詳細を閉じる" className="mono px-3 py-2 text-lg text-[var(--dim)]">
            ✕
          </button>
        </div>
        {detail.isPending && <p className="mono mt-4 text-sm text-[var(--dim)]">LOADING…</p>}
        {detail.error && <p className="mt-4 text-sm text-[var(--red)]">{String(detail.error)}</p>}
        {d && (
          <div className="mt-2 space-y-4">
            <p className="mono text-sm">
              <span
                className={`font-bold ${d.result === "win" ? "text-[var(--green)]" : d.result === "loss" ? "text-[var(--red)]" : ""}`}
              >
                {d.result === "win" ? "勝利" : d.result === "loss" ? "敗北" : "引き分け"}
              </span>{" "}
              vs {d.opponentName}（レート {fmtRating(d.opponentRating)}）
            </p>
            <dl className="mono grid grid-cols-2 gap-x-6 gap-y-1 text-sm">
              <dt className="text-[var(--dim)]">日時</dt>
              <dd>{fmtDate(d.playedAt)}</dd>
              <dt className="text-[var(--dim)]">ルール</dt>
              <dd>{d.rule}</dd>
              <dt className="text-[var(--dim)]">マップ</dt>
              <dd>
                {d.mapName}
                <span className="text-[var(--dim)]">（{d.map.id}）</span>
              </dd>
              <dt className="text-[var(--dim)]">ラウンド</dt>
              <dd>
                {d.roundsFor} - {d.roundsAgainst}
              </dd>
              <dt className="text-[var(--dim)]">スコア</dt>
              <dd>
                {Math.round(d.scoreFor)} - {Math.round(d.scoreAgainst)}
              </dd>
              <dt className="text-[var(--dim)]">シード</dt>
              <dd>{d.seed ?? "—"}</dd>
              <dt className="text-[var(--dim)]">対戦後レート</dt>
              <dd>{fmtRating(d.myRatingAfter)}</dd>
              <dt className="text-[var(--dim)]">ログハッシュ</dt>
              <dd className="break-all">{d.logHash ? `${d.logHash.slice(0, 16)}…` : "—"}</dd>
              <dt className="text-[var(--dim)]">tick記録</dt>
              <dd>{d.ticks && d.ticks.length > 0 ? `あり（${d.ticks.length}フレーム・完全再生）` : "なし（模式再生）"}</dd>
            </dl>

            {d.rounds && d.rounds.length > 0 && (
              <div>
                <p className="mono text-xs font-bold tracking-widest text-[var(--dim)]">ラウンド別</p>
                <ul className="mt-1.5 space-y-2">
                  {d.rounds.map((r, i) => {
                    const hasBreakdown =
                      r.myShots != null || r.oppShots != null || r.myHits != null || r.oppHits != null;
                    return (
                      <li key={i} className="border border-[var(--border)] bg-[var(--surface2)] p-2.5">
                        <p className="mono text-xs font-bold">
                          ROUND {i + 1}:{" "}
                          <span className={r.winner === "me" ? "text-[var(--green)]" : r.winner === "opp" ? "text-[var(--red)]" : ""}>
                            {r.winner === "me" ? "WIN" : r.winner === "opp" ? "LOSE" : "DRAW"}
                          </span>
                          <span className="ml-2 font-normal text-[var(--dim)]">
                            スコア {Math.round(r.myScore)} - {Math.round(r.oppScore)}
                          </span>
                        </p>
                        <HpBar label="自機" pct={r.myHp} color="var(--green)" />
                        <HpBar label="敵機" pct={r.oppHp} color="var(--red)" />
                        {hasBreakdown && (
                          <dl className="mono mt-2 grid grid-cols-2 gap-x-4 gap-y-0.5 text-[11px]">
                            {(r.myShots != null || r.oppShots != null) && (
                              <>
                                <dt className="text-[var(--dim)]">発射数（自/敵）</dt>
                                <dd>
                                  {r.myShots ?? "—"} / {r.oppShots ?? "—"}
                                </dd>
                              </>
                            )}
                            {(r.myHits != null || r.oppHits != null) && (
                              <>
                                <dt className="text-[var(--dim)]">命中数（自/敵）</dt>
                                <dd>
                                  {r.myHits ?? "—"} / {r.oppHits ?? "—"}
                                  {r.myHits != null && r.myShots != null && r.myShots > 0 && (
                                    <span className="text-[var(--dim)]">
                                      {" "}
                                      （自機命中率 {Math.round((r.myHits / r.myShots) * 100)}%）
                                    </span>
                                  )}
                                </dd>
                              </>
                            )}
                          </dl>
                        )}
                      </li>
                    );
                  })}
                </ul>
                {d.rounds.some(
                  (r) => r.myShots != null || r.oppShots != null || r.myHits != null || r.oppHits != null,
                ) && (
                  <div className="mono mt-2 border border-[var(--border)] bg-[var(--surface2)] p-2.5 text-[11px]">
                    <p className="text-xs font-bold">合計（全ラウンド）</p>
                    <dl className="mt-1 grid grid-cols-2 gap-x-4 gap-y-0.5">
                      <dt className="text-[var(--dim)]">発射数（自/敵）</dt>
                      <dd>
                        {d.rounds.reduce((s, r) => s + (r.myShots ?? 0), 0)} /{" "}
                        {d.rounds.reduce((s, r) => s + (r.oppShots ?? 0), 0)}
                      </dd>
                      <dt className="text-[var(--dim)]">命中数（自/敵）</dt>
                      <dd>
                        {d.rounds.reduce((s, r) => s + (r.myHits ?? 0), 0)} /{" "}
                        {d.rounds.reduce((s, r) => s + (r.oppHits ?? 0), 0)}
                      </dd>
                    </dl>
                  </div>
                )}
              </div>
            )}

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="border border-[var(--border)] p-3">
                <p className="mono text-[11px] tracking-widest text-[var(--dim)]">自機の構成</p>
                <p className="mt-1 text-xs leading-relaxed">{buildSummary(d.myBuild)}</p>
              </div>
              <div className="border border-[var(--border)] p-3">
                <p className="mono text-[11px] tracking-widest text-[var(--dim)]">相手の構成</p>
                <p className="mt-1 text-xs leading-relaxed">
                  {d.oppBuild ? buildSummary(d.oppBuild) : "記録なし"}
                </p>
              </div>
            </div>
            {!d.rounds && (
              <p className="text-[11px] text-[var(--dim)]">
                この対戦はラウンド別ログが残っていない記録です（サマリのみ）。
              </p>
            )}

            <div>
              <button
                type="button"
                disabled={!d.rounds || d.rounds.length === 0 || !d.oppBuild}
                onClick={() => {
                  onPlay(d);
                  onClose();
                }}
                className="mono w-full bg-[var(--accent)] py-3.5 text-base font-bold text-black disabled:opacity-40"
              >
                {d.ticks && d.ticks.length > 0 ? "▶ 再生（tick完全再生）" : "▶ 再生"}
              </button>
              {(!d.rounds || d.rounds.length === 0 || !d.oppBuild) && (
                <p className="mt-1.5 text-center text-[11px] text-[var(--dim)]">
                  ラウンド別ログと相手の構成が残っているリプレイだけ再生できます
                </p>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function HpBar({ label, pct, color }: { label: string; pct: number; color: string }) {
  return (
    <div className="mt-1.5 flex items-center gap-2">
      <span className="mono w-8 text-[11px] text-[var(--dim)]">{label}</span>
      <div className="h-2 flex-1 bg-[var(--bg)]">
        <div className="h-full" style={{ width: `${Math.max(0, Math.min(100, pct))}%`, background: color }} />
      </div>
      <span className="mono w-10 text-right text-[11px]">{Math.round(pct)}%</span>
    </div>
  );
}
