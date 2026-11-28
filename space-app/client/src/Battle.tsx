import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "./api";
import {
FRAMES,
SENSORS,
WEAPONS,
buildSummary,
mapDisplayName,
type Battle,
type MapObstacle,
type TickBot,
type TickFrame,
} from "./catalog";
import { setBgmMode, sfx } from "./sound";
import { SoundControls } from "./SoundControls";

// 戦闘画面: tick ログがある対戦はエンジンの全 tick を補間再生する（旧VM版ビューア方式）。
// 車体（d）・砲塔（g）・レーダー（rd）を別々に回転描画し、弾（u）は実位置に描く。
// 車体は履帯つきの大きめの矩形、砲塔はサーバー版ビューアと同じ明灰色で車体色と分離し、
// 移動には残像を付けて「戦車が走り回って砲塔を回して戦っている」見え方にする。
// 角度は自前エンジン基準（0=北・時計回り）、y は北向きなので画面では反転する。
// tick ログがない旧形式の対戦は、ラウンド要約からの模式再生（従来方式）にフォールバックする。

const CW = 1200;
const CH = 900;

export function BattleScreen({
  battle,
  onExitReplay,
}: {
  battle: Battle;
  // リプレイ再生モード: 指定時は結果を記録せず、ロビー（リプレイ一覧）へ戻る導線だけ出す
  onExitReplay?: () => void;
}) {
  // 戦闘画面・リプレイ再生中は戦闘 BGM。離脱したらロビー BGM に戻す
  // （App 側も画面状態で切り替えるが、リプレイ再生は App から見えないため）。
  useEffect(() => {
    setBgmMode("battle");
    return () => setBgmMode("lobby");
  }, []);

  const screen =
    battle.ticks && battle.ticks.length > 0 ? (
      <TickBattleScreen battle={battle} onExitReplay={onExitReplay} />
    ) : (
      <LegacyBattleScreen battle={battle} onExitReplay={onExitReplay} />
    );
  if (!onExitReplay)
    return (
      <>
        <div className="mx-auto flex w-full max-w-4xl justify-end px-4 pt-3">
          <SoundControls />
        </div>
        {screen}
      </>
    );
  return (
    <>
      <div className="mx-auto flex w-full max-w-4xl items-center justify-between px-4 pt-4">
        <p className="mono text-xs font-bold tracking-widest text-[var(--dim)]">REPLAY</p>
        <div className="flex items-center gap-3">
          <SoundControls />
          <button
            type="button"
            onClick={onExitReplay}
            className="mono border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-xs font-bold"
          >
            ← リプレイ一覧に戻る
          </button>
        </div>
      </div>
      {screen}
    </>
  );
}

/* ================= 共通: 結果の記録 ================= */

function useCompleteBattle() {
  const queryClient = useQueryClient();
  const [recordMsg, setRecordMsg] = useState<string | null>(null);
  const complete = useMutation({
    mutationFn: async () => await api.completeBattle({}),
    onSuccess: (res) => {
      setRecordMsg(
        `記録しました: ${res.result === "win" ? "勝利" : res.result === "loss" ? "敗北" : "引き分け"}` +
          (res.ratingDelta != null
            ? ` / レート ${Math.round(res.newRating - res.ratingDelta)} → ${Math.round(res.newRating)}（${res.ratingDelta >= 0 ? "+" : ""}${res.ratingDelta.toFixed(1)}）`
            : ` / レート ${Math.round(res.newRating)}`),
      );
      void queryClient.invalidateQueries({ queryKey: ["state"] });
      void queryClient.invalidateQueries({ queryKey: ["replays"] });
    },
    onError: (e) => setRecordMsg(`記録に失敗: ${e instanceof Error ? e.message : String(e)}`),
  });
  return { complete, recordMsg };
}

/* ラウンド別の戦績内訳（発射数・命中数）。内訳データを持つラウンドが
   1つも無ければ何も出さない（旧形式の対戦データは従来表示のまま）。 */
function RoundBreakdown({ battle }: { battle: Battle }) {
  const has = battle.rounds.some(
    (r) => r.myShots != null || r.oppShots != null || r.myHits != null || r.oppHits != null,
  );
  if (!has) return null;
  const sum = (key: "myShots" | "oppShots" | "myHits" | "oppHits") =>
    battle.rounds.reduce((s, r) => s + (r[key] ?? 0), 0);
  return (
    <div className="mono mt-3 text-[11px]">
      <p className="text-xs font-bold tracking-widest text-[var(--dim)]">ラウンド別内訳（発射 / 命中）</p>
      <ul className="mt-1 space-y-0.5">
        {battle.rounds.map((r, i) => (
          <li key={i} className="flex flex-wrap gap-x-3">
            <span className="text-[var(--dim)]">R{i + 1}</span>
            <span>
              自機 {r.myShots ?? "—"} 発 / {r.myHits ?? "—"} 中
            </span>
            <span>
              敵機 {r.oppShots ?? "—"} 発 / {r.oppHits ?? "—"} 中
            </span>
          </li>
        ))}
        <li className="flex flex-wrap gap-x-3 font-bold">
          <span className="text-[var(--dim)]">合計</span>
          <span>
            自機 {sum("myShots")} 発 / {sum("myHits")} 中
          </span>
          <span>
            敵機 {sum("oppShots")} 発 / {sum("oppHits")} 中
          </span>
        </li>
      </ul>
    </div>
  );
}

function ResultPanel({ battle }: { battle: Battle }) {
  const { complete, recordMsg } = useCompleteBattle();
  const totalMy = battle.rounds.reduce((s, r) => s + r.myScore, 0);
  const totalOpp = battle.rounds.reduce((s, r) => s + r.oppScore, 0);
  const winsMe = battle.rounds.filter((r) => r.winner === "me").length;
  const winsOpp = battle.rounds.filter((r) => r.winner === "opp").length;
  const result = winsMe > winsOpp ? "win" : winsMe < winsOpp ? "loss" : "draw";
  return (
    <section className="mt-4 border border-[var(--border)] bg-[var(--surface)] p-4">
      <p
        className={`mono text-3xl font-bold ${
          result === "win" ? "text-[var(--green)]" : result === "loss" ? "text-[var(--red)]" : ""
        }`}
      >
        {result === "win" ? "VICTORY" : result === "loss" ? "DEFEAT" : "DRAW"}
      </p>
      <dl className="mono mt-3 grid grid-cols-2 gap-x-6 gap-y-1 text-sm">
        <dt className="text-[var(--dim)]">ラウンド</dt>
        <dd>
          {winsMe} - {winsOpp}
        </dd>
        <dt className="text-[var(--dim)]">スコア</dt>
        <dd>
          {Math.round(totalMy)} - {Math.round(totalOpp)}
        </dd>
        <dt className="text-[var(--dim)]">シード</dt>
        <dd>{battle.seed}</dd>
        <dt className="text-[var(--dim)]">ログハッシュ</dt>
        <dd className="break-all">{battle.logHash ? `${battle.logHash.slice(0, 16)}…` : "—"}</dd>
      </dl>
      <RoundBreakdown battle={battle} />
      {recordMsg ? (
        <p className="mt-3 text-sm font-bold text-[var(--green)]">{recordMsg}</p>
      ) : (
        <button
          type="button"
          disabled={complete.isPending}
          onClick={() => complete.mutate()}
          className="mono mt-4 w-full bg-[var(--accent)] py-3.5 text-base font-bold text-black disabled:opacity-40"
        >
          {complete.isPending ? "記録中…" : "結果を記録してロビーへ戻る"}
        </button>
      )}
      {complete.isError && (
        <p className="mt-2 text-sm text-[var(--red)]">記録に失敗しました。もう一度押してください。</p>
      )}
    </section>
  );
}

/* リプレイ再生モードの結果パネル: 記録はせず、結果表示と戻るボタンだけ */
function ReplayResultPanel({ battle, onExit }: { battle: Battle; onExit: () => void }) {
  const totalMy = battle.rounds.reduce((s, r) => s + r.myScore, 0);
  const totalOpp = battle.rounds.reduce((s, r) => s + r.oppScore, 0);
  const winsMe = battle.rounds.filter((r) => r.winner === "me").length;
  const winsOpp = battle.rounds.filter((r) => r.winner === "opp").length;
  const result = winsMe > winsOpp ? "win" : winsMe < winsOpp ? "loss" : "draw";
  return (
    <section className="mt-4 border border-[var(--border)] bg-[var(--surface)] p-4">
      <p
        className={`mono text-3xl font-bold ${
          result === "win" ? "text-[var(--green)]" : result === "loss" ? "text-[var(--red)]" : ""
        }`}
      >
        {result === "win" ? "VICTORY" : result === "loss" ? "DEFEAT" : "DRAW"}
      </p>
      <dl className="mono mt-3 grid grid-cols-2 gap-x-6 gap-y-1 text-sm">
        <dt className="text-[var(--dim)]">ラウンド</dt>
        <dd>
          {winsMe} - {winsOpp}
        </dd>
        <dt className="text-[var(--dim)]">スコア</dt>
        <dd>
          {Math.round(totalMy)} - {Math.round(totalOpp)}
        </dd>
        <dt className="text-[var(--dim)]">シード</dt>
        <dd>{battle.seed}</dd>
        <dt className="text-[var(--dim)]">ログハッシュ</dt>
        <dd className="break-all">{battle.logHash ? `${battle.logHash.slice(0, 16)}…` : "—"}</dd>
      </dl>
      <RoundBreakdown battle={battle} />
      <button
        type="button"
        onClick={onExit}
        className="mono mt-4 w-full bg-[var(--accent)] py-3.5 text-base font-bold text-black"
      >
        リプレイ一覧に戻る
      </button>
    </section>
  );
}

/* 遮蔽物（矩形）を機体・弾の下に描く。obstacles の x/y はエンジン座標
   （y は北向き、矩形の左下が原点）なので、画面では上下を反転して配置する。 */
function drawObstacles(
  ctx: CanvasRenderingContext2D,
  obstacles: MapObstacle[],
  sx: number,
  sy: number,
  canvasH: number,
) {
  for (const ob of obstacles) {
    const ox = ob.x * sx;
    const oy = canvasH - (ob.y + ob.height) * sy;
    const ow = ob.width * sx;
    const oh = ob.height * sy;
    ctx.fillStyle = "#2e332e";
    ctx.fillRect(ox, oy, ow, oh);
    ctx.strokeStyle = "rgba(232,230,223,0.55)";
    ctx.lineWidth = 2;
    ctx.strokeRect(ox, oy, ow, oh);
    if (ow > 24 && oh > 24) {
      ctx.strokeStyle = "rgba(0,0,0,0.4)";
      ctx.lineWidth = 1;
      ctx.strokeRect(ox + 5, oy + 5, ow - 10, oh - 10);
    }
    // 上面のハイライトで立体感を出す
    ctx.fillStyle = "rgba(255,255,255,0.10)";
    ctx.fillRect(ox, oy, ow, Math.min(5, oh * 0.2));
  }
}

function BattleHeader({ battle, roundLabel }: { battle: Battle; roundLabel: string }) {
  return (
    <>
      <div className="flex items-center justify-between gap-2 pt-4">
        <p className="mono min-w-0 truncate text-sm font-bold">
          <span className="text-[var(--accent)]">{battle.myName}</span>
          <span className="mx-1.5 text-[var(--dim)]">vs</span>
          <span className="text-[var(--red)]">{battle.opponentName}</span>
          <span className="mono ml-2 text-xs font-normal text-[var(--dim)]">
            相手レート {battle.opponentRating != null ? Math.round(battle.opponentRating) : "—"}
          </span>
        </p>
        <p className="mono shrink-0 text-xs text-[var(--dim)]">{roundLabel}</p>
      </div>
      <p className="mt-1 truncate text-[11px] text-[var(--dim)]">
        自機: {buildSummary(battle.myBuild)} ／ 敵機: {buildSummary(battle.oppBuild)} ／ マップ:{" "}
        {mapDisplayName(battle.map?.id)}
        {battle.map && battle.map.obstacles.length > 0
          ? `（遮蔽物 ${battle.map.obstacles.length}個）`
          : ""}
      </p>
    </>
  );
}

/* ================= tick ログ再生 ================= */

const EXTRA_COLORS = ["#57e389", "#6ab0ff", "#c792ff", "#3ec6dd"];

interface BotMeta {
  id: number;
  name: string;
  color: string;
  radius: number;
  energyMax: number;
}

interface Flash {
  x: number;
  y: number;
  frame: number;
}
interface Spark {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  max: number;
  color: string;
}

// fx-demo.html のパーティクル（画面座標で保持する）。
// k: s=火花（線）、f=閃光（放射グラデーション）、m=煙（灰色の円が膨らむ）
interface FxPart {
  k: "s" | "f" | "m";
  x: number;
  y: number;
  vx: number;
  vy: number;
  l: number; // 経過秒
  L: number; // 寿命秒
  c: string; // "r,g,b"（煙はグレースケール値の文字列）
  r: number;
  r1: number; // 煙の最終半径
}
interface FxRing {
  x: number;
  y: number;
  R: number;
  l: number;
  L: number;
  c: string; // "r,g,b"
}

interface TickPlay {
  tickFloat: number;
  phase: "intro" | "combat" | "end" | "done";
  phaseT: number;
  flashes: Flash[];
  sparks: Spark[];
  parts: FxPart[];
  rings: FxRing[];
  processedIdx: number; // エフェクト/効果音のイベント処理済みフレーム番号
  lockOn: boolean; // 自機が相手をレーダーロックしているか（ロック取得音の立ち上がり検出用）
  lastIdx: number;
  koRound: number; // KO演出を出したラウンド番号（r）
}

interface HudState {
  roundNum: number;
  frameIdx: number;
  tickNum: number;
  phase: TickPlay["phase"];
  bots: { id: number; pct: number; energy: number }[];
}

function angleLerp(a: number, b: number, t: number): number {
  const diff = ((b - a + 540) % 360) - 180;
  return a + diff * t;
}
function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}
// 自前エンジンの角度（0=北・時計回り）→ Canvas 回転角。画面は y 下向きなので θ−90°。
function dirRad(deg: number): number {
  return ((deg - 90) * Math.PI) / 180;
}
function hexA(hex: string, a: number): string {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}
function roundRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function TickBattleScreen({
  battle,
  onExitReplay,
}: {
  battle: Battle;
  onExitReplay?: () => void;
}) {
  const ticks = useMemo<TickFrame[]>(() => battle.ticks ?? [], [battle.ticks]);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const playRef = useRef<TickPlay>({
    tickFloat: 0,
    phase: "intro",
    phaseT: 0,
    flashes: [],
    sparks: [],
    parts: [],
    rings: [],
    processedIdx: 0,
    lockOn: false,
    lastIdx: 0,
    koRound: -1,
  });
  const [playing, setPlaying] = useState(true);
  const playingRef = useRef(true);
  const [speed, setSpeed] = useState(1);
  const speedRef = useRef(1);
  const [finished, setFinished] = useState(false);
  const [hud, setHud] = useState<HudState>({
    roundNum: ticks[0]?.r ?? 1,
    frameIdx: 0,
    tickNum: ticks[0]?.t ?? 0,
    phase: "intro",
    bots: [],
  });
  const hudRef = useRef<HudState>(hud);

  const arenaW = battle.arenaW || 1200;
  const arenaH = battle.arenaH || 900;
  const tickStep = Math.max(1, battle.tickStep || 1);
  const tps = battle.tps || 30;

  const botsMeta = useMemo<BotMeta[]>(() => {
    const first = ticks[0];
    if (!first) return [];
    const myFrame = FRAMES[battle.myBuild.frame];
    const oppFrame = FRAMES[battle.oppBuild.frame];
    let extra = 0;
    return first.b.map((b) => {
      if (b.i === battle.myId)
        return {
          id: b.i,
          name: battle.myName,
          color: "#f5a623",
          radius: myFrame?.radius ?? 18,
          energyMax: myFrame?.durability ?? 100,
        };
      const isMainOpp = first.b.filter((x) => x.i !== battle.myId)[0]?.i === b.i;
      if (isMainOpp)
        return {
          id: b.i,
          name: battle.opponentName,
          color: "#ff5d47",
          radius: oppFrame?.radius ?? 18,
          energyMax: oppFrame?.durability ?? 100,
        };
      const color = EXTRA_COLORS[extra % EXTRA_COLORS.length] ?? "#cccccc";
      extra += 1;
      return { id: b.i, name: `BOT ${b.i}`, color, radius: 18, energyMax: 100 };
    });
  }, [ticks, battle]);

  const roundStarts = useMemo<number[]>(() => {
    const starts: number[] = [];
    ticks.forEach((f, i) => {
      if (i === 0 || f.r !== ticks[i - 1]?.r) starts.push(i);
    });
    return starts;
  }, [ticks]);

  useEffect(() => {
    playingRef.current = playing;
  }, [playing]);
  useEffect(() => {
    speedRef.current = speed;
  }, [speed]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const introMs = reduced ? 600 : 1600;
    const endMs = reduced ? 600 : 1500;
    const sx = CW / arenaW;
    const sy = CH / arenaH;
    const framesPerSec = tps / tickStep;
    const metaById = new Map(botsMeta.map((m) => [m.id, m]));

    const roundEndIdx = (idx: number): number => {
      const r = ticks[idx]?.r;
      let e = idx;
      while (e + 1 < ticks.length && ticks[e + 1]?.r === r) e += 1;
      return e;
    };

    /* ---- fx-demo.html 移植: パーティクルとイベント駆動の効果音 ----
       座標は画面（Canvas）座標で保持し、大きさ・速度はアリーナ単位で受けて
       sx 倍して取り込む。発射検出は fx-demo と同じ方式（前 tick に近い
       同一持ち主の弾がない新しい弾）。KO はラウンド最終 tick で e<=0 の機体。 */
    const px = (x: number) => x * sx;
    const py = (y: number) => CH - y * sy;
    const fxRand = (a: number, b: number) => a + Math.random() * (b - a);
    const fxSpark = (
      x: number,
      y: number,
      n: number,
      spd: number,
      life: number,
      col: string,
      dirA?: number,
      spread = 0,
    ) => {
      for (let i = 0; i < n; i++) {
        const a = dirA === undefined ? fxRand(0, Math.PI * 2) : dirA + fxRand(-spread, spread);
        const s = fxRand(spd * 0.3, spd) * sx;
        playRef.current.parts.push({
          k: "s",
          x,
          y,
          vx: Math.cos(a) * s,
          vy: Math.sin(a) * s,
          l: 0,
          L: fxRand(life * 0.5, life),
          c: col,
          r: fxRand(1, 2.2) * sx,
          r1: 0,
        });
      }
    };
    const fxFlash = (x: number, y: number, r: number, L: number, col = "255,240,200") => {
      playRef.current.parts.push({ k: "f", x, y, vx: 0, vy: 0, l: 0, L, c: col, r: r * sx, r1: 0 });
    };
    const fxSmoke = (
      x: number,
      y: number,
      n: number,
      r0: number,
      r1: number,
      L: number,
      spd: number,
    ) => {
      for (let i = 0; i < n; i++) {
        const a = fxRand(0, Math.PI * 2);
        const s = fxRand(0, spd) * sx;
        playRef.current.parts.push({
          k: "m",
          x,
          y,
          vx: Math.cos(a) * s,
          vy: Math.sin(a) * s,
          l: 0,
          L: fxRand(L * 0.6, L),
          c: String(Math.floor(fxRand(60, 110))),
          r: r0 * sx,
          r1: fxRand(r1 * 0.6, r1) * sx,
        });
      }
    };
    const fxRing = (x: number, y: number, R: number, L: number, col: string) => {
      playRef.current.rings.push({ x, y, R: R * sx, l: 0, L, c: col });
    };
    const fxExplode = (x: number, y: number) => {
      fxFlash(x, y, 90, 0.35);
      fxFlash(x, y, 50, 0.2, "255,160,60");
      fxSpark(x, y, 40, 520, 0.9, "255,190,80");
      fxSpark(x, y, 16, 300, 0.7, "255,255,220");
      fxSmoke(x, y, 22, 12, 48, 2.0, 90);
      fxRing(x, y, 120, 0.5, "255,170,80");
      sfx.explosion();
      sfx.data("unit_offline"); // KO 時は explosion に重ねる
    };

    const oppBotId = ticks[0]?.b.find((b) => b.i !== battle.myId)?.i ?? -1;
    const weaponOf = (id: number): string | null =>
      id === battle.myId
        ? battle.myBuild.weapon
        : id === oppBotId
          ? battle.oppBuild.weapon
          : null;
    const myScanRange = SENSORS[battle.myBuild.sensor]?.scan_range ?? 600;

    // フレーム i を通過したときのエフェクト・効果音（前進再生時のみ呼ばれる）
    const processFrame = (i: number) => {
      const cur = ticks[i];
      if (!cur) return;
      const st = playRef.current;
      const prv = i > 0 ? ticks[i - 1] : undefined;
      const sameRound = prv && prv.r === cur.r ? prv : null;
      if (!sameRound) st.lockOn = false;
      if (sameRound) {
        // 発射検出: 前 tick に近い同一持ち主の弾がない新しい弾
        for (const u of cur.u) {
          let matched = false;
          for (const q of sameRound.u) {
            if (q.o === u.o && Math.hypot(q.x - u.x, q.y - u.y) < 45) {
              matched = true;
              break;
            }
          }
          if (matched) continue;
          const owner = cur.b.find((b) => b.i === u.o);
          if (!owner) continue;
          const a = (owner.g * Math.PI) / 180;
          const X = px(owner.x + Math.sin(a) * 24);
          const Y = py(owner.y + Math.cos(a) * 24);
          const weapon = weaponOf(u.o);
          const mis = weapon === "誘導ミサイル";
          fxFlash(X, Y, mis ? 26 : 34, 0.12);
          fxSpark(X, Y, mis ? 6 : 9, 380, 0.25, "255,210,120", Math.atan2(-Math.cos(a), Math.sin(a)), 0.5);
          if (mis) fxSmoke(X, Y, 3, 4, 12, 0.6, 40);
          if (mis) sfx.missile();
          else if (weapon === "長距離砲") sfx.data("railgun_shot");
          else sfx.cannon();
        }
        // レーダーロック取得（自機→相手）: 索敵範囲内かつレーダーが相手方向を
        // 向いた瞬間の立ち上がりで target_lock + radar_ping を鳴らす
        const me = cur.b.find((b) => b.i === battle.myId);
        const op = cur.b.find((b) => b.i === oppBotId);
        if (me && op && me.e > 0 && op.e > 0) {
          const dist = Math.hypot(op.x - me.x, op.y - me.y);
          const bearing = ((Math.atan2(op.x - me.x, op.y - me.y) * 180) / Math.PI + 360) % 360;
          const diff = Math.abs(((bearing - me.rd + 540) % 360) - 180);
          const locked = dist <= myScanRange && diff <= 30;
          if (locked && !st.lockOn) {
            sfx.data("target_lock");
            sfx.data("radar_ping");
          }
          st.lockOn = locked;
        } else {
          st.lockOn = false;
        }
      }
      for (const e of cur.ev ?? []) {
        if (e.type === "hit") {
          const tb = e.target != null ? cur.b.find((b) => b.i === e.target) : undefined;
          if (tb) {
            const X = px(tb.x);
            const Y = py(tb.y);
            fxSpark(X, Y, 14, 320, 0.4, "255,200,90");
            fxSpark(X, Y, 6, 200, 0.3, "255,255,255");
            fxFlash(X, Y, 16, 0.1);
          }
          sfx.hit();
          // 装甲で大きく減衰した被弾（実ダメージが弾の火力の4割以下）は
          // shield_deflect を hit に重ねる
          if (e.p != null && e.dmg != null && e.p > 0 && e.dmg <= e.p * 0.4)
            sfx.data("shield_deflect");
        } else if (e.type === "emp_pulse") {
          const bb = e.bot != null ? cur.b.find((b) => b.i === e.bot) : undefined;
          if (bb) {
            const X = px(bb.x);
            const Y = py(bb.y);
            fxRing(X, Y, 400, 0.8, "90,200,255");
            fxRing(X, Y, 260, 0.6, "160,230,255");
            fxFlash(X, Y, 50, 0.2, "120,210,255");
          }
          sfx.emp();
        } else if (e.type === "decoy_launch") {
          if (e.x != null && e.y != null) {
            const X = px(e.x);
            const Y = py(e.y);
            fxSmoke(X, Y, 8, 5, 20, 0.9, 70);
            fxSpark(X, Y, 5, 150, 0.3, "200,200,200");
          }
          sfx.decoy();
        } else if (e.type === "decoy_hit") {
          const d =
            (sameRound?.dc ?? []).find((q) => q.o === e.bot) ??
            (cur.dc ?? []).find((q) => q.o === e.bot);
          if (d) {
            const X = px(d.x);
            const Y = py(d.y);
            fxSpark(X, Y, 10, 260, 0.35, "255,170,60");
            fxFlash(X, Y, 20, 0.12);
          }
          sfx.blip();
        } else if (e.type === "suppress_zone") {
          sfx.blip();
        }
      }
    };

    const interpBot = (frame: TickFrame, next: TickFrame | null, id: number, frac: number) => {
      const b = frame.b.find((x) => x.i === id);
      if (!b) return null;
      const nb = next?.b.find((x) => x.i === id);
      if (!nb) return { ...b };
      return {
        i: b.i,
        x: lerp(b.x, nb.x, frac),
        y: lerp(b.y, nb.y, frac),
        d: angleLerp(b.d, nb.d, frac),
        g: angleLerp(b.g, nb.g, frac),
        e: lerp(b.e, nb.e, frac),
        rd: angleLerp(b.rd, nb.rd, frac),
      } satisfies TickBot;
    };

    let raf = 0;
    let last = performance.now();

    const frameLoop = (now: number) => {
      const dt = Math.min(100, now - last);
      last = now;
      const st = playRef.current;
      const total = ticks.length;

      if (playingRef.current && st.phase !== "done") {
        if (st.phase === "intro") {
          st.phaseT += dt;
          if (st.phaseT >= introMs) {
            st.phase = "combat";
            st.phaseT = 0;
            sfx.roundStart();
          }
        } else if (st.phase === "combat") {
          const prevIdx = Math.floor(st.tickFloat);
          st.tickFloat += (dt / 1000) * framesPerSec * speedRef.current;
          const endIdx = roundEndIdx(Math.min(prevIdx, total - 1));
          // 通過したフレームで被弾フラッシュを検出（エネルギー低下）し、
          // エフェクト/効果音のイベント処理を行う
          const newIdx = Math.min(Math.floor(st.tickFloat), total - 1);
          for (let i = Math.max(prevIdx + 1, 1); i <= newIdx; i++) {
            processFrame(i);
            const cur = ticks[i];
            const prv = ticks[i - 1];
            if (!cur || !prv || cur.r !== prv.r) continue;
            for (const b of cur.b) {
              const pb = prv.b.find((x) => x.i === b.i);
              if (pb && pb.e - b.e >= 2.5) st.flashes.push({ x: b.x, y: b.y, frame: i });
            }
          }
          st.processedIdx = newIdx;
          st.lastIdx = newIdx;
          if (st.tickFloat >= endIdx) {
            st.tickFloat = endIdx;
            st.phase = "end";
            st.phaseT = 0;
            // KO演出: ラウンド最終フレームで撃破された機体に爆発
            // （fx-demo の閃光・火花・煙・リング＋爆発音）
            const lastFrame = ticks[endIdx];
            const roundNum = lastFrame?.r ?? -1;
            if (lastFrame && st.koRound !== roundNum) {
              st.koRound = roundNum;
              for (const b of lastFrame.b) {
                if (b.e > 0) continue;
                fxExplode(px(b.x), py(b.y));
              }
            }
            window.setTimeout(() => sfx.roundEnd(), 500);
          }
        } else if (st.phase === "end") {
          st.phaseT += dt;
          if (st.phaseT >= endMs) {
            const curIdx = Math.min(Math.floor(st.tickFloat), total - 1);
            const nextStart = roundStarts.find((s) => s > curIdx);
            if (nextStart != null) {
              st.tickFloat = nextStart;
              st.lastIdx = nextStart;
              st.phase = "intro";
              st.phaseT = 0;
              st.flashes = [];
            } else {
              st.phase = "done";
              setFinished(true);
              setPlaying(false);
            }
          }
        }
      }

      // パーティクル更新
      const step = dt / 1000;
      st.sparks = st.sparks.filter((sp) => {
        sp.life += dt;
        sp.x += sp.vx * step;
        sp.y += sp.vy * step;
        return sp.life < sp.max;
      });
      // fx パーティクル更新（fx-demo と同じく、再生中だけ時間を進める）
      if (playingRef.current) {
        const fxStep = (dt / 1000) * speedRef.current;
        for (const p of st.parts) {
          p.l += fxStep;
          p.x += p.vx * fxStep;
          p.y += p.vy * fxStep;
          if (p.k === "s" || p.k === "m") {
            const d = Math.pow(p.k === "s" ? 0.04 : 0.25, fxStep);
            p.vx *= d;
            p.vy *= d;
          }
        }
        st.parts = st.parts.filter((p) => p.l < p.L);
        for (const r of st.rings) r.l += fxStep;
        st.rings = st.rings.filter((r) => r.l < r.L);
      }

      // ---- 描画 ----
      const idx = Math.max(0, Math.min(Math.floor(st.tickFloat), total - 1));
      const frac = Math.max(0, Math.min(1, st.tickFloat - idx));
      const tick = ticks[idx];
      if (!tick) return;
      const next = idx + 1 < total && ticks[idx + 1]?.r === tick.r ? (ticks[idx + 1] ?? null) : null;
      const prevTick = idx > 0 && ticks[idx - 1]?.r === tick.r ? (ticks[idx - 1] ?? null) : null;

      ctx.fillStyle = "#0b0e0c";
      ctx.fillRect(0, 0, CW, CH);
      ctx.strokeStyle = "rgba(87,227,137,0.13)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let gx = 100; gx < arenaW; gx += 100) {
        ctx.moveTo(gx * sx, 0);
        ctx.lineTo(gx * sx, CH);
      }
      for (let gy = 100; gy < arenaH; gy += 100) {
        ctx.moveTo(0, gy * sy);
        ctx.lineTo(CW, gy * sy);
      }
      ctx.stroke();
      ctx.strokeStyle = "rgba(232,230,223,0.35)";
      ctx.lineWidth = 3;
      ctx.strokeRect(14, 14, CW - 28, CH - 28);
      ctx.font = "18px ui-monospace, monospace";
      ctx.fillStyle = "rgba(138,143,136,0.9)";
      ctx.textAlign = "left";
      ctx.fillText(`ARENA ${arenaW} x ${arenaH}`, 30, 44);
      ctx.textAlign = "right";
      ctx.fillText(`SEED ${battle.seed}`, CW - 30, 44);

      // 遮蔽物（機体・弾・フラッシュの下に描く）
      drawObstacles(ctx, battle.map?.obstacles ?? [], sx, sy, CH);

      // 制圧領域（z）: 持ち主色の半透明の円＋ゆらぎ＋破線リング（fx-demo 移植）
      const nowSec = now / 1000;
      for (const z of tick.z ?? []) {
        const colHex = metaById.get(z.o)?.color ?? "#ffffff";
        const fade = Math.min(1, z.left / 10);
        const cxp = px(z.x);
        const cyp = py(z.y);
        ctx.save();
        ctx.beginPath();
        for (let a = 0; a <= 64; a++) {
          const th = (a / 64) * Math.PI * 2;
          const rr =
            z.r *
            sx *
            (1 + 0.04 * Math.sin(th * 5 + nowSec * 3) + 0.03 * Math.sin(th * 3 - nowSec * 4.3));
          const X = cxp + Math.cos(th) * rr;
          const Y = cyp + Math.sin(th) * rr;
          if (a === 0) ctx.moveTo(X, Y);
          else ctx.lineTo(X, Y);
        }
        ctx.closePath();
        ctx.fillStyle = hexA(colHex, 0.16 * fade + 0.04 * Math.sin(nowSec * 6));
        ctx.fill();
        ctx.strokeStyle = hexA(colHex, 0.6 * fade);
        ctx.setLineDash([8, 6]);
        ctx.lineDashOffset = -nowSec * 20;
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.restore();
      }

      // デコイ（dc）: 持ち主色の半透明の円＋破線＋十字（fx-demo 移植）
      for (const d of tick.dc ?? []) {
        const colHex = metaById.get(d.o)?.color ?? "#ffffff";
        ctx.save();
        ctx.translate(px(d.x), py(d.y));
        ctx.globalAlpha = 0.55 + 0.25 * Math.sin(now / 90);
        ctx.fillStyle = colHex;
        ctx.beginPath();
        ctx.arc(0, 0, 13 * sx, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = "#ffffff";
        ctx.lineWidth = 1.5;
        ctx.setLineDash([3, 3]);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.beginPath();
        ctx.moveTo(-6 * sx, 0);
        ctx.lineTo(6 * sx, 0);
        ctx.moveTo(0, -6 * sx);
        ctx.lineTo(0, 6 * sx);
        ctx.stroke();
        ctx.restore();
      }

      // 被弾フラッシュ
      st.flashes = st.flashes.filter((f) => idx - f.frame < 10);
      for (const f of st.flashes) {
        const age = (idx - f.frame + frac) / 10;
        ctx.beginPath();
        ctx.arc(px(f.x), py(f.y), (12 + age * 30) * sx, 0, Math.PI * 2);
        ctx.strokeStyle = `rgba(255,120,60,${(0.75 * (1 - age)).toFixed(3)})`;
        ctx.lineWidth = 2.5;
        ctx.stroke();
      }

      // 弾（実位置を次フレームの最近傍と対応付けて補間し、滑らかに飛ばす）
      const drawBullet = (x: number, y: number, o: number, p: number) => {
        const col = metaById.get(o)?.color ?? "#ffffff";
        ctx.beginPath();
        ctx.arc(px(x), py(y), Math.max(2, (1.6 + p) * sx * 0.55), 0, Math.PI * 2);
        ctx.fillStyle = col;
        ctx.fill();
        ctx.beginPath();
        ctx.arc(px(x), py(y), Math.max(4, (3.4 + p) * sx * 0.55), 0, Math.PI * 2);
        ctx.strokeStyle = hexA(col.startsWith("#") ? col : "#ffffff", 0.35);
        ctx.lineWidth = 1.5;
        ctx.stroke();
      };
      if (next) {
        const used = new Set<number>();
        for (const u of tick.u) {
          let bx = u.x;
          let by = u.y;
          let best = -1;
          let bestD = 80;
          next.u.forEach((nu, ni) => {
            if (nu.o !== u.o || used.has(ni)) return;
            const d = Math.hypot(nu.x - u.x, nu.y - u.y);
            if (d < bestD) {
              bestD = d;
              best = ni;
            }
          });
          const nu = best >= 0 ? next.u[best] : undefined;
          if (nu) {
            used.add(best);
            bx = lerp(u.x, nu.x, frac);
            by = lerp(u.y, nu.y, frac);
          }
          drawBullet(bx, by, u.o, u.p);
        }
      } else {
        for (const u of tick.u) drawBullet(u.x, u.y, u.o, u.p);
      }

      // 機体
      const hudBots: HudState["bots"] = [];
      for (const meta of botsMeta) {
        const b = interpBot(tick, next, meta.id, frac);
        if (!b) continue;
        hudBots.push({
          id: meta.id,
          pct: Math.max(0, Math.min(100, (b.e / meta.energyMax) * 100)),
          energy: b.e,
        });
        const cx = px(b.x);
        const cy = py(b.y);
        // 旧ビューアより一回り大きく描く（走り回る戦車として視認できる大きさに）
        const R = meta.radius * sx * 1.3;
        const dead = b.e <= 0;
        const col = meta.color;

        // レーダー線（サーバー版ビューア方式: rd 方向へ自機色の半透明線）
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(dirRad(b.rd));
        ctx.strokeStyle = col;
        ctx.globalAlpha = dead ? 0.08 : 0.25;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(60 * sx, 0);
        ctx.stroke();
        ctx.restore();

        // 残像: 1フレーム前の補間位置へ薄い車体を描き、走行感を出す
        const ghost = prevTick && !dead ? interpBot(prevTick, tick, meta.id, frac) : null;
        if (ghost) {
          const gx = px(ghost.x);
          const gy = py(ghost.y);
          if (Math.hypot(gx - cx, gy - cy) > 2.5) {
            for (const [gf, ga] of [
              [0.45, 0.1],
              [0.8, 0.05],
            ] as const) {
              ctx.save();
              ctx.translate(cx + (gx - cx) * gf, cy + (gy - cy) * gf);
              ctx.rotate(dirRad(b.d));
              ctx.globalAlpha = ga;
              ctx.fillStyle = col;
              roundRectPath(ctx, -R, -R * 0.8, R * 2, R * 1.6, R * 0.3);
              ctx.fill();
              ctx.restore();
            }
          }
        }

        ctx.save();
        ctx.translate(cx, cy);
        ctx.globalAlpha = dead ? 0.45 : 1;
        // 車体（d で回転）: 大きめの矩形＋左右の履帯＋前部グリルで向きが読めるように
        ctx.save();
        ctx.rotate(dirRad(b.d));
        ctx.fillStyle = dead ? "#262a26" : "rgba(10,12,10,0.85)";
        roundRectPath(ctx, -R * 1.02, -R * 0.98, R * 2.04, R * 0.34, R * 0.14);
        ctx.fill();
        roundRectPath(ctx, -R * 1.02, R * 0.64, R * 2.04, R * 0.34, R * 0.14);
        ctx.fill();
        ctx.fillStyle = dead ? "#3a3f3a" : col;
        ctx.strokeStyle = "rgba(0,0,0,0.55)";
        ctx.lineWidth = 1.5;
        roundRectPath(ctx, -R, -R * 0.8, R * 2, R * 1.6, R * 0.3);
        ctx.fill();
        ctx.stroke();
        // 前部グリル（前方向の印）と後部デッキ
        ctx.fillStyle = "rgba(0,0,0,0.4)";
        ctx.fillRect(R * 0.62, -R * 0.5, R * 0.22, R);
        ctx.fillStyle = "rgba(255,255,255,0.13)";
        ctx.fillRect(-R * 0.88, -R * 0.55, R * 0.3, R * 1.1);
        ctx.restore();
        // 砲塔＋砲身（g で回転）: サーバー版ビューアと同じ明灰色で車体色と分離し、
        // 車体と別方向を向いていることが一目で分かるようにする
        ctx.save();
        ctx.rotate(dirRad(b.g));
        ctx.fillStyle = dead ? "#434844" : "#aeb3a8";
        ctx.fillRect(R * 0.15, -R * 0.1, R * 1.45, R * 0.2);
        ctx.fillRect(R * 1.38, -R * 0.17, R * 0.22, R * 0.34);
        ctx.beginPath();
        ctx.arc(0, 0, R * 0.55, 0, Math.PI * 2);
        ctx.fillStyle = dead ? "#5a5f5a" : "#d9dcd2";
        ctx.fill();
        ctx.strokeStyle = "rgba(0,0,0,0.55)";
        ctx.lineWidth = 1.5;
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(-R * 0.12, 0, R * 0.2, 0, Math.PI * 2);
        ctx.fillStyle = "rgba(0,0,0,0.28)";
        ctx.fill();
        ctx.restore();
        // 撃破マーク
        if (dead) {
          ctx.strokeStyle = "#e0483a";
          ctx.lineWidth = 3;
          const r = R * 0.7;
          ctx.beginPath();
          ctx.moveTo(-r, -r);
          ctx.lineTo(r, r);
          ctx.moveTo(r, -r);
          ctx.lineTo(-r, r);
          ctx.stroke();
        }
        ctx.restore();

        // 名前とエネルギーバー
        ctx.font = "bold 20px ui-monospace, monospace";
        ctx.textAlign = "center";
        ctx.fillStyle = "#e8e6df";
        const labelX = Math.max(70, Math.min(CW - 70, cx));
        ctx.fillText(meta.name, labelX, cy - R - 30);
        const bw = 130;
        const bx = Math.max(8, Math.min(CW - bw - 8, cx - bw / 2));
        ctx.fillStyle = "#232823";
        ctx.fillRect(bx, cy - R - 22, bw, 9);
        ctx.fillStyle = dead ? "#777777" : col;
        ctx.fillRect(bx, cy - R - 22, bw * Math.max(0, Math.min(1, b.e / meta.energyMax)), 9);
      }

      for (const sp of st.sparks) {
        const a = 1 - sp.life / sp.max;
        ctx.globalAlpha = Math.max(0, a);
        ctx.fillStyle = sp.color;
        ctx.fillRect(sp.x - 3, sp.y - 3, 6, 6);
      }
      ctx.globalAlpha = 1;

      // fx パーティクル（fx-demo 移植: 煙は通常合成、閃光・火花は加算、最後にリング）
      ctx.save();
      for (const p of st.parts) {
        if (p.k !== "m") continue;
        const u = p.l / p.L;
        ctx.globalAlpha = 0.5 * (1 - u);
        ctx.fillStyle = `rgb(${p.c},${p.c},${Number(p.c) + 10})`;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r + (p.r1 - p.r) * u, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalCompositeOperation = "lighter";
      for (const p of st.parts) {
        const u = p.l / p.L;
        if (p.k === "f") {
          const r = p.r * (0.6 + 0.8 * u);
          const gr = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, r);
          gr.addColorStop(0, `rgba(${p.c},${1 - u})`);
          gr.addColorStop(1, `rgba(${p.c},0)`);
          ctx.fillStyle = gr;
          ctx.beginPath();
          ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
          ctx.fill();
        } else if (p.k === "s") {
          ctx.globalAlpha = 1 - u;
          ctx.strokeStyle = `rgb(${p.c})`;
          ctx.lineWidth = p.r;
          ctx.beginPath();
          ctx.moveTo(p.x, p.y);
          ctx.lineTo(p.x - p.vx * 0.03, p.y - p.vy * 0.03);
          ctx.stroke();
        }
      }
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = "source-over";
      for (const r of st.rings) {
        const u = r.l / r.L;
        const e = 1 - Math.pow(1 - u, 2);
        ctx.strokeStyle = `rgba(${r.c},${0.9 * (1 - u)})`;
        ctx.lineWidth = 4 * (1 - u) + 1;
        ctx.beginPath();
        ctx.arc(r.x, r.y, r.R * e, 0, Math.PI * 2);
        ctx.stroke();
        ctx.strokeStyle = `rgba(${r.c},${0.35 * (1 - u)})`;
        ctx.lineWidth = 10 * (1 - u);
        ctx.beginPath();
        ctx.arc(r.x, r.y, r.R * e * 0.92, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.restore();

      // ラウンド表示（決着済みラウンド＋現在の end フェーズ分を数える）
      const roundNum = tick.r;
      const decided = battle.rounds.slice(0, Math.max(0, roundNum - 1));
      const winsMe =
        decided.filter((r) => r.winner === "me").length +
        (st.phase === "end" || st.phase === "done"
          ? battle.rounds[roundNum - 1]?.winner === "me"
            ? 1
            : 0
          : 0);
      const winsOpp =
        decided.filter((r) => r.winner === "opp").length +
        (st.phase === "end" || st.phase === "done"
          ? battle.rounds[roundNum - 1]?.winner === "opp"
            ? 1
            : 0
          : 0);
      ctx.font = "bold 30px ui-monospace, monospace";
      ctx.textAlign = "center";
      ctx.fillStyle = "#e8e6df";
      ctx.fillText(`ROUND ${roundNum}   ${winsMe} - ${winsOpp}`, CW / 2, 52);

      if (st.phase === "intro") {
        const remain = introMs - st.phaseT;
        const label =
          remain > introMs * 0.66 ? "3" : remain > introMs * 0.4 ? "2" : remain > introMs * 0.16 ? "1" : "GO!";
        ctx.font = "bold 110px ui-monospace, monospace";
        ctx.fillStyle = label === "GO!" ? "#57e389" : "#f5a623";
        ctx.fillText(label, CW / 2, CH / 2 - 60);
        ctx.font = "bold 34px ui-monospace, monospace";
        ctx.fillStyle = "#e8e6df";
        ctx.fillText(`ROUND ${roundNum}`, CW / 2, CH / 2 - 195);
      }
      if (st.phase === "end") {
        const w = battle.rounds[roundNum - 1]?.winner;
        ctx.font = "bold 64px ui-monospace, monospace";
        ctx.fillStyle = w === "me" ? "#57e389" : w === "opp" ? "#ff5d47" : "#e8e6df";
        const loserDead = tick.b.some((b) => b.e <= 0);
        ctx.fillText(
          w === "me" ? (loserDead ? "K.O. — ROUND WIN" : "ROUND WIN") : w === "opp" ? (loserDead ? "K.O. — ROUND LOSE" : "ROUND LOSE") : "DRAW",
          CW / 2,
          CH / 2 - 80,
        );
      }
      if (st.phase === "done") {
        ctx.font = "bold 40px ui-monospace, monospace";
        ctx.fillStyle = "#e8e6df";
        ctx.fillText("BATTLE FINISHED", CW / 2, 100);
      }

      // HUD 同期（変化したときだけ）
      const prev = hudRef.current;
      if (
        prev.frameIdx !== idx ||
        prev.phase !== st.phase ||
        prev.roundNum !== roundNum ||
        prev.bots.length !== hudBots.length ||
        hudBots.some((hb, i) => Math.abs((prev.bots[i]?.pct ?? -1) - hb.pct) >= 0.2)
      ) {
        const nextHud: HudState = {
          roundNum,
          frameIdx: idx,
          tickNum: tick.t,
          phase: st.phase,
          bots: hudBots,
        };
        hudRef.current = nextHud;
        setHud(nextHud);
      }

      raf = requestAnimationFrame(frameLoop);
    };
    raf = requestAnimationFrame(frameLoop);
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [battle, ticks, botsMeta, roundStarts, arenaW, arenaH, tps, tickStep]);

  const totalFrames = ticks.length;
  const seekTo = (frameFloat: number, withIntro = false) => {
    const st = playRef.current;
    st.tickFloat = Math.max(0, Math.min(totalFrames - 1, frameFloat));
    st.lastIdx = Math.floor(st.tickFloat);
    st.processedIdx = Math.floor(st.tickFloat);
    st.lockOn = false;
    st.flashes = [];
    st.sparks = [];
    st.parts = [];
    st.rings = [];
    if (st.phase === "done") setFinished(false);
    st.phase = withIntro ? "intro" : "combat";
    st.phaseT = 0;
  };
  const stepBy = (n: number) => {
    setPlaying(false);
    seekTo(Math.floor(playRef.current.tickFloat) + n);
  };
  const skipToEnd = () => {
    const st = playRef.current;
    st.tickFloat = totalFrames - 1;
    st.phase = "done";
    setPlaying(false);
    setFinished(true);
  };
  const togglePlay = () => {
    const st = playRef.current;
    if (!playing && st.phase === "done") {
      seekTo(0, true);
      setFinished(false);
      setPlaying(true);
      return;
    }
    if (!playing && Math.floor(st.tickFloat) >= totalFrames - 1) seekTo(0, true);
    setPlaying((p) => !p);
  };

  useEffect(() => {
    const onKey = (ev: KeyboardEvent) => {
      const target = ev.target as HTMLElement | null;
      const tag = target?.tagName ?? "";
      if (tag === "INPUT" || tag === "SELECT" || tag === "TEXTAREA" || tag === "BUTTON") return;
      if (ev.code === "Space") {
        ev.preventDefault();
        togglePlay();
      } else if (ev.key === "ArrowRight") stepBy(ev.shiftKey ? 10 : 1);
      else if (ev.key === "ArrowLeft") stepBy(ev.shiftKey ? -10 : -1);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playing, totalFrames]);

  const currentRoundIdx = Math.max(
    0,
    roundStarts.reduce((acc, s, i) => (hud.frameIdx >= s ? i : acc), 0),
  );

  return (
    <main className="mx-auto w-full max-w-4xl px-4 pb-10">
      <BattleHeader
        battle={battle}
        roundLabel={`ROUND ${hud.roundNum}/${battle.rounds.length}`}
      />

      <div className="mt-3 border border-[var(--border)]">
        <canvas
          ref={canvasRef}
          width={CW}
          height={CH}
          className="block h-auto w-full"
          aria-label="戦闘の tick ログ再生"
        />
      </div>

      {/* エネルギー HUD */}
      <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
        {botsMeta.map((m) => {
          const hb = hud.bots.find((x) => x.id === m.id);
          const pct = hb?.pct ?? 100;
          return (
            <div key={m.id} className="border border-[var(--border)] bg-[var(--surface)] px-3 py-2">
              <div className="flex items-baseline justify-between gap-2">
                <span className="mono min-w-0 truncate text-sm font-bold" style={{ color: m.color }}>
                  {m.name}
                </span>
                <span className="mono text-xs text-[var(--dim)]">
                  {hb ? hb.energy.toFixed(1) : "—"} / {m.energyMax}
                </span>
              </div>
              <div className="mt-1.5 h-2.5 w-full bg-[var(--surface2)]">
                <div
                  className="h-full"
                  style={{ width: `${pct}%`, background: pct > 0 ? m.color : "#555a55" }}
                />
              </div>
            </div>
          );
        })}
      </div>

      <div className="mt-3 space-y-2">
          <div className="flex items-center gap-2">
            <input
              type="range"
              aria-label="再生位置シーク"
              min={0}
              max={Math.max(0, totalFrames - 1)}
              step={1}
              value={hud.frameIdx}
              onChange={(e) => seekTo(Number(e.target.value))}
              className="min-w-0 flex-1 accent-[#f5a623]"
            />
            <span className="mono shrink-0 text-[11px] text-[var(--dim)]">
              R{hud.roundNum} tick {hud.tickNum}（{hud.frameIdx + 1} / {totalFrames}）
            </span>
          </div>
          <div className="grid grid-cols-5 gap-2">
            <button
              type="button"
              onClick={() => seekTo(0, true)}
              className="mono border border-[var(--border)] bg-[var(--surface)] py-2.5 text-xs font-bold"
            >
              最初から
            </button>
            <button
              type="button"
              onClick={() => stepBy(-10)}
              className="mono border border-[var(--border)] bg-[var(--surface)] py-2.5 text-xs font-bold"
            >
              ◀◀ 10
            </button>
            <button
              type="button"
              onClick={togglePlay}
              className="mono bg-[var(--accent)] py-2.5 text-sm font-bold text-black"
            >
              {playing ? "一時停止" : "再生"}
            </button>
            <button
              type="button"
              onClick={() => stepBy(10)}
              className="mono border border-[var(--border)] bg-[var(--surface)] py-2.5 text-xs font-bold"
            >
              10 ▶▶
            </button>
            <button
              type="button"
              onClick={skipToEnd}
              className="mono border border-[var(--border)] bg-[var(--surface)] py-2.5 text-xs font-bold"
            >
              結果まで
            </button>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex" role="group" aria-label="再生速度">
              {[0.5, 1, 2, 4].map((s) => (
                <button
                  key={s}
                  type="button"
                  aria-pressed={speed === s}
                  onClick={() => setSpeed(s)}
                  className={`mono border border-[var(--border)] px-3 py-2 text-xs font-bold ${
                    speed === s ? "bg-[var(--accent)] text-black" : "bg-[var(--surface)] text-[var(--dim)]"
                  }`}
                >
                  {s}×
                </button>
              ))}
            </div>
            <div className="flex" role="group" aria-label="ラウンド切替">
              {roundStarts.map((s, i) => (
                <button
                  key={s}
                  type="button"
                  aria-pressed={currentRoundIdx === i}
                  onClick={() => seekTo(s, true)}
                  className={`mono border border-[var(--border)] px-3 py-2 text-xs font-bold ${
                    currentRoundIdx === i
                      ? "bg-[var(--surface2)] text-[var(--text)]"
                      : "bg-[var(--surface)] text-[var(--dim)]"
                  }`}
                >
                  R{i + 1}
                </button>
              ))}
            </div>
            <span className="mono text-[11px] text-[var(--dim)]">
              Space: 再生/停止、←/→: 1tick、Shift+←/→: 10tick
            </span>
          </div>
      </div>
      {finished &&
        (onExitReplay ? (
          <ReplayResultPanel battle={battle} onExit={onExitReplay} />
        ) : (
          <ResultPanel battle={battle} />
        ))}
      <p className="mt-3 text-[11px] leading-relaxed text-[var(--dim)]">
        この画面は、VMエンジンが出力した tick ログ（各 tick
        の位置・車体/砲塔/レーダーの向き・弾・エネルギー）を補間再生しています。
        {tickStep > 1
          ? `表示中のログは ${tickStep} tick に1つへ間引いた版です（元の対戦は ${tps} tick/秒）。`
          : `対戦は ${tps} tick/秒で記録されています。`}
        勝敗・スコア・残存エネルギーはVMで再生した実データです。
      </p>
    </main>
  );
}

/* ================= 旧形式（ラウンド要約のみ）の模式再生 ================= */

const INTRO_MS = 2400;
const COMBAT_MS = 6000;
const END_MS = 1800;

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface Bullet {
  x: number;
  y: number;
  vx: number;
  vy: number;
  fromMe: boolean;
  life: number;
}
interface LegacySpark {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  max: number;
  color: string;
}

interface PlayState {
  round: number;
  phase: "intro" | "combat" | "end" | "done";
  phaseT: number;
  myHp: number;
  oppHp: number;
  bullets: Bullet[];
  sparks: LegacySpark[];
  myTimer: number;
  oppTimer: number;
  flashMe: number;
  flashOpp: number;
}

function LegacyBattleScreen({
  battle,
  onExitReplay,
}: {
  battle: Battle;
  onExitReplay?: () => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const stateRef = useRef<PlayState>({
    round: 0,
    phase: "intro",
    phaseT: 0,
    myHp: 100,
    oppHp: 100,
    bullets: [],
    sparks: [],
    myTimer: 0,
    oppTimer: 0,
    flashMe: 0,
    flashOpp: 0,
  });
  const [paused, setPaused] = useState(false);
  const pausedRef = useRef(false);
  const [finished, setFinished] = useState(false);
  const [hudRound, setHudRound] = useState(0);

  useEffect(() => {
    pausedRef.current = paused;
  }, [paused]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const introMs = reduced ? 600 : INTRO_MS;
    const combatMs = reduced ? 1500 : COMBAT_MS;
    const endMs = reduced ? 600 : END_MS;

    const myRadius = (FRAMES[battle.myBuild.frame]?.radius ?? 18) * 1.6;
    const oppRadius = (FRAMES[battle.oppBuild.frame]?.radius ?? 18) * 1.6;
    const myWeapon = WEAPONS[battle.myBuild.weapon];
    const oppWeapon = WEAPONS[battle.oppBuild.weapon];
    const rand = mulberry32(battle.seed * 1000 + 77);

    let raf = 0;
    let last = performance.now();

    const unitPos = (isMe: boolean, tSec: number, roundIdx: number) => {
      const cx = CW / 2;
      const cy = CH / 2;
      const dist = 330 + Math.sin(tSec * 0.35 + roundIdx) * 60;
      const sway = Math.sin(tSec * 0.9 + roundIdx * 2 + (isMe ? 0 : 2.1)) * 120;
      const bob = Math.cos(tSec * 1.3 + roundIdx + (isMe ? 1 : 0)) * 46;
      return isMe
        ? { x: cx - dist / 2 + sway * 0.35, y: cy + sway + bob }
        : { x: cx + dist / 2 - sway * 0.35, y: cy - sway + bob };
    };

    const drawUnit = (
      x: number,
      y: number,
      hullAngle: number,
      gunAngle: number,
      radius: number,
      color: string,
      flash: number,
      name: string,
      hp: number,
    ) => {
      const R = radius;
      const dead = hp <= 0;
      ctx.save();
      ctx.translate(x, y);
      if (flash > 0) {
        ctx.beginPath();
        ctx.arc(0, 0, R * 1.7, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(255,120,60,${0.25 * flash})`;
        ctx.fill();
      }
      ctx.globalAlpha = dead ? 0.45 : 1;
      // 車体（移動方向で回転）: tick 再生と同型の戦車描画（履帯＋車体＋前部グリル）
      ctx.save();
      ctx.rotate(hullAngle);
      ctx.fillStyle = dead ? "#262a26" : "rgba(10,12,10,0.85)";
      roundRectPath(ctx, -R * 1.02, -R * 0.98, R * 2.04, R * 0.34, R * 0.14);
      ctx.fill();
      roundRectPath(ctx, -R * 1.02, R * 0.64, R * 2.04, R * 0.34, R * 0.14);
      ctx.fill();
      ctx.fillStyle = dead ? "#3a3f3a" : color;
      ctx.strokeStyle = "rgba(0,0,0,0.55)";
      ctx.lineWidth = 1.5;
      roundRectPath(ctx, -R, -R * 0.8, R * 2, R * 1.6, R * 0.3);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = "rgba(0,0,0,0.4)";
      ctx.fillRect(R * 0.62, -R * 0.5, R * 0.22, R);
      ctx.fillStyle = "rgba(255,255,255,0.13)";
      ctx.fillRect(-R * 0.88, -R * 0.55, R * 0.3, R * 1.1);
      ctx.restore();
      // 砲塔＋砲身（敵方向で回転）: 明灰色で車体色と分離し、車体と別方向を向ける
      ctx.save();
      ctx.rotate(gunAngle);
      ctx.fillStyle = dead ? "#434844" : "#aeb3a8";
      ctx.fillRect(R * 0.15, -R * 0.1, R * 1.45, R * 0.2);
      ctx.fillRect(R * 1.38, -R * 0.17, R * 0.22, R * 0.34);
      ctx.beginPath();
      ctx.arc(0, 0, R * 0.55, 0, Math.PI * 2);
      ctx.fillStyle = dead ? "#5a5f5a" : "#d9dcd2";
      ctx.fill();
      ctx.strokeStyle = "rgba(0,0,0,0.55)";
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(-R * 0.12, 0, R * 0.2, 0, Math.PI * 2);
      ctx.fillStyle = "rgba(0,0,0,0.28)";
      ctx.fill();
      ctx.restore();
      // 撃破マーク
      if (dead) {
        ctx.strokeStyle = "#e0483a";
        ctx.lineWidth = 3;
        const r = R * 0.7;
        ctx.beginPath();
        ctx.moveTo(-r, -r);
        ctx.lineTo(r, r);
        ctx.moveTo(r, -r);
        ctx.lineTo(-r, r);
        ctx.stroke();
      }
      ctx.restore();
      ctx.font = "bold 21px ui-monospace, monospace";
      ctx.textAlign = "center";
      ctx.fillStyle = "#e8e6df";
      ctx.fillText(name, x, y - radius - 34);
      const bw = 130;
      ctx.fillStyle = "#232823";
      ctx.fillRect(x - bw / 2, y - radius - 26, bw, 9);
      ctx.fillStyle = hp > 35 ? "#57e389" : "#ff5d47";
      ctx.fillRect(x - bw / 2, y - radius - 26, (bw * Math.max(0, hp)) / 100, 9);
    };

    const frame = (now: number) => {
      const dt = Math.min(64, now - last);
      last = now;
      const st = stateRef.current;
      const roundData = battle.rounds[st.round] ?? battle.rounds[battle.rounds.length - 1];
      if (!roundData) return;

      if (!pausedRef.current && st.phase !== "done") {
        st.phaseT += dt;
        if (st.phase === "intro" && st.phaseT >= introMs) {
          st.phase = "combat";
          st.phaseT = 0;
          sfx.roundStart();
        } else if (st.phase === "combat") {
          const p = Math.min(1, st.phaseT / combatMs);
          const ease = 1 - Math.pow(1 - p, 2);
          st.myHp = 100 + (roundData.myHp - 100) * ease;
          st.oppHp = 100 + (roundData.oppHp - 100) * ease;
          st.myTimer -= dt;
          st.oppTimer -= dt;
          const tSec = now / 1000;
          const mp = unitPos(true, tSec, st.round);
          const op = unitPos(false, tSec, st.round);
          const spawn = (fromMe: boolean) => {
            const s = fromMe ? mp : op;
            const t = fromMe ? op : mp;
            const dx = t.x - s.x;
            const dy = t.y - s.y;
            const d = Math.hypot(dx, dy) || 1;
            const speed = 950;
            st.bullets.push({
              x: s.x,
              y: s.y,
              vx: (dx / d) * speed,
              vy: (dy / d) * speed,
              fromMe,
              life: d / speed,
            });
            // マズルフラッシュ代わりの小さな火花と、武器に応じた発射音
            for (let i = 0; i < 3; i++) {
              const a = Math.atan2(dy, dx) + (rand() - 0.5) * 0.6;
              const sp = 120 + rand() * 160;
              st.sparks.push({
                x: s.x,
                y: s.y,
                vx: Math.cos(a) * sp,
                vy: Math.sin(a) * sp,
                life: 0,
                max: 140 + rand() * 120,
                color: "#ffdf9a",
              });
            }
            const weapon = fromMe ? battle.myBuild.weapon : battle.oppBuild.weapon;
            if (weapon === "誘導ミサイル") sfx.missile();
            else if (weapon === "長距離砲") sfx.data("railgun_shot");
            else sfx.cannon();
          };
          if (st.myTimer <= 0 && st.myHp > 0 && st.oppHp > 0) {
            spawn(true);
            st.myTimer = Math.max(140, (myWeapon?.fire_interval ?? 12) * 26);
          }
          if (st.oppTimer <= 0 && st.myHp > 0 && st.oppHp > 0) {
            spawn(false);
            st.oppTimer = Math.max(140, (oppWeapon?.fire_interval ?? 12) * 26);
          }
          if (st.phaseT >= combatMs) {
            st.phase = "end";
            st.phaseT = 0;
            st.myHp = roundData.myHp;
            st.oppHp = roundData.oppHp;
            const loserIsMe = roundData.winner === "opp";
            const loserIsOpp = roundData.winner === "me";
            window.setTimeout(() => sfx.roundEnd(), 500);
            if (loserIsMe || loserIsOpp) {
              sfx.explosion();
              sfx.data("unit_offline");
              const p = unitPos(loserIsMe, now / 1000, st.round);
              for (let i = 0; i < 46; i++) {
                const a = rand() * Math.PI * 2;
                const sp = 60 + rand() * 320;
                st.sparks.push({
                  x: p.x,
                  y: p.y,
                  vx: Math.cos(a) * sp,
                  vy: Math.sin(a) * sp,
                  life: 0,
                  max: 500 + rand() * 700,
                  color: rand() > 0.4 ? "#f5a623" : "#ff5d47",
                });
              }
            }
          }
        } else if (st.phase === "end" && st.phaseT >= endMs) {
          if (st.round + 1 < battle.rounds.length) {
            st.round += 1;
            setHudRound(st.round);
            st.phase = "intro";
            st.phaseT = 0;
            st.myHp = 100;
            st.oppHp = 100;
            st.bullets = [];
          } else {
            st.phase = "done";
            setFinished(true);
          }
        }
      }

      const step = pausedRef.current ? 0 : dt / 1000;
      st.bullets = st.bullets.filter((bl) => {
        bl.x += bl.vx * step;
        bl.y += bl.vy * step;
        bl.life -= step;
        if (bl.life <= 0 && step > 0) {
          if (bl.fromMe) st.flashOpp = 1;
          else st.flashMe = 1;
          sfx.hit();
          for (let i = 0; i < 4; i++) {
            const a = rand() * Math.PI * 2;
            const sp = 40 + rand() * 130;
            st.sparks.push({
              x: bl.x,
              y: bl.y,
              vx: Math.cos(a) * sp,
              vy: Math.sin(a) * sp,
              life: 0,
              max: 220 + rand() * 200,
              color: "#ffd98a",
            });
          }
          return false;
        }
        return bl.x > -20 && bl.x < CW + 20 && bl.y > -20 && bl.y < CH + 20;
      });
      st.sparks = st.sparks.filter((sp) => {
        sp.life += dt;
        sp.x += sp.vx * step;
        sp.y += sp.vy * step;
        return sp.life < sp.max;
      });
      st.flashMe = Math.max(0, st.flashMe - dt / 240);
      st.flashOpp = Math.max(0, st.flashOpp - dt / 240);

      ctx.fillStyle = "#0b0e0c";
      ctx.fillRect(0, 0, CW, CH);
      ctx.strokeStyle = "rgba(87,227,137,0.13)";
      ctx.lineWidth = 1;
      for (let gx = 0; gx <= CW; gx += 100) {
        ctx.beginPath();
        ctx.moveTo(gx, 0);
        ctx.lineTo(gx, CH);
        ctx.stroke();
      }
      for (let gy = 0; gy <= CH; gy += 100) {
        ctx.beginPath();
        ctx.moveTo(0, gy);
        ctx.lineTo(CW, gy);
        ctx.stroke();
      }
      ctx.strokeStyle = "rgba(232,230,223,0.35)";
      ctx.lineWidth = 3;
      ctx.strokeRect(14, 14, CW - 28, CH - 28);
      ctx.font = "18px ui-monospace, monospace";
      ctx.fillStyle = "rgba(138,143,136,0.9)";
      ctx.textAlign = "left";
      ctx.fillText("ARENA 1200 x 900", 30, 44);
      ctx.textAlign = "right";
      ctx.fillText(`SEED ${battle.seed}`, CW - 30, 44);

      // 遮蔽物（機体・弾の下に描く。模式再生の座標系はアリーナ実寸そのまま）
      drawObstacles(
        ctx,
        battle.map?.obstacles ?? [],
        CW / (battle.arenaW || 1200),
        CH / (battle.arenaH || 900),
        CH,
      );

      const tSec = now / 1000;
      const mp = unitPos(true, tSec, st.round);
      const op = unitPos(false, tSec, st.round);
      ctx.beginPath();
      ctx.arc(mp.x, mp.y, 150 + Math.sin(tSec * 2) * 12, 0, Math.PI * 2);
      ctx.strokeStyle = "rgba(87,227,137,0.25)";
      ctx.lineWidth = 1.5;
      ctx.stroke();

      for (const bl of st.bullets) {
        ctx.beginPath();
        ctx.arc(bl.x, bl.y, 5, 0, Math.PI * 2);
        ctx.fillStyle = bl.fromMe ? "#ffd98a" : "#ff9a8a";
        ctx.fill();
      }
      // 車体の向きは移動方向（少し先の位置との差分）、砲塔は敵方向
      const mpNext = unitPos(true, tSec + 0.08, st.round);
      const opNext = unitPos(false, tSec + 0.08, st.round);
      const moveAngle = (p: { x: number; y: number }, n: { x: number; y: number }, fb: number) =>
        Math.hypot(n.x - p.x, n.y - p.y) > 0.4 ? Math.atan2(n.y - p.y, n.x - p.x) : fb;
      drawUnit(
        mp.x,
        mp.y,
        moveAngle(mp, mpNext, Math.atan2(op.y - mp.y, op.x - mp.x)),
        Math.atan2(op.y - mp.y, op.x - mp.x),
        myRadius,
        "#f5a623",
        st.flashMe,
        battle.myName,
        st.myHp,
      );
      drawUnit(
        op.x,
        op.y,
        moveAngle(op, opNext, Math.atan2(mp.y - op.y, mp.x - op.x)),
        Math.atan2(mp.y - op.y, mp.x - op.x),
        oppRadius,
        "#ff5d47",
        st.flashOpp,
        battle.opponentName,
        st.oppHp,
      );
      for (const sp of st.sparks) {
        const a = 1 - sp.life / sp.max;
        ctx.globalAlpha = Math.max(0, a);
        ctx.fillStyle = sp.color;
        ctx.fillRect(sp.x - 3, sp.y - 3, 6, 6);
      }
      ctx.globalAlpha = 1;

      ctx.font = "bold 30px ui-monospace, monospace";
      ctx.textAlign = "center";
      ctx.fillStyle = "#e8e6df";
      const winsMe = battle.rounds.slice(0, st.round).filter((r) => r.winner === "me").length;
      const winsOpp = battle.rounds.slice(0, st.round).filter((r) => r.winner === "opp").length;
      ctx.fillText(`ROUND ${st.round + 1}   ${winsMe} - ${winsOpp}`, CW / 2, 52);

      if (st.phase === "intro") {
        const remain = introMs - st.phaseT;
        const label =
          remain > introMs * 0.66 ? "3" : remain > introMs * 0.4 ? "2" : remain > introMs * 0.16 ? "1" : "GO!";
        ctx.font = "bold 110px ui-monospace, monospace";
        ctx.fillStyle = label === "GO!" ? "#57e389" : "#f5a623";
        ctx.fillText(label, CW / 2, CH / 2 - 60);
        ctx.font = "bold 34px ui-monospace, monospace";
        ctx.fillStyle = "#e8e6df";
        ctx.fillText(`ROUND ${st.round + 1}`, CW / 2, CH / 2 - 195);
      }
      if (st.phase === "end") {
        ctx.font = "bold 64px ui-monospace, monospace";
        ctx.fillStyle =
          roundData.winner === "me" ? "#57e389" : roundData.winner === "opp" ? "#ff5d47" : "#e8e6df";
        ctx.fillText(
          roundData.winner === "me" ? "ROUND WIN" : roundData.winner === "opp" ? "ROUND LOSE" : "DRAW",
          CW / 2,
          CH / 2 - 80,
        );
      }
      if (st.phase === "done") {
        ctx.font = "bold 40px ui-monospace, monospace";
        ctx.fillStyle = "#e8e6df";
        ctx.fillText("BATTLE FINISHED", CW / 2, 100);
      }

      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [battle]);

  const skip = () => {
    stateRef.current.phase = "done";
    setFinished(true);
  };

  return (
    <main className="mx-auto w-full max-w-4xl px-4 pb-10">
      <BattleHeader
        battle={battle}
        roundLabel={`ROUND ${Math.min(hudRound + 1, battle.rounds.length)}/${battle.rounds.length}`}
      />

      <div className="mt-3 border border-[var(--border)]">
        <canvas ref={canvasRef} width={CW} height={CH} className="block h-auto w-full" aria-label="戦闘の模式再生" />
      </div>

      {!finished ? (
        <div className="mt-3 grid grid-cols-2 gap-3">
          <button
            type="button"
            onClick={() => setPaused((p) => !p)}
            className="mono border border-[var(--border)] bg-[var(--surface)] py-3 text-sm font-bold"
          >
            {paused ? "再開する" : "一時停止"}
          </button>
          <button
            type="button"
            onClick={skip}
            className="mono border border-[var(--border)] bg-[var(--surface)] py-3 text-sm font-bold"
          >
            結果までスキップ
          </button>
        </div>
      ) : onExitReplay ? (
        <ReplayResultPanel battle={battle} onExit={onExitReplay} />
      ) : (
        <ResultPanel battle={battle} />
      )}
      <p className="mt-3 text-[11px] leading-relaxed text-[var(--dim)]">
        この対戦は tick ログが渡されていないため、交換済みの構成・戦闘AIとシードから各自のVMで再生した結果（ラウンド勝敗・スコア・残存エネルギー）を模式表示しています。機体の動きと弾道は模式描画です。
      </p>
    </main>
  );
}
