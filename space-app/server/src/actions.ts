import { defineAction, z, type ActionsModule, type Ctx } from "@hatch/space-sdk";
import { privileged } from "@space/privileged";
import { asc, desc, eq } from "drizzle-orm";
import * as schema from "./schema";
import {
BATTLE_RULES,
checkBuild,
checkOrders,
defaultBattleMap,
eloDelta,
findMap,
mapDisplayName,
normalizeBattleMap,
ORDERS_DEFAULT,
withOrdersDefaults,
type BattleMap,
type BuildSel,
type Orders,
} from "./catalog";

// ---------- shared zod shapes ----------

const buildSchema = z.object({
  frame: z.string().min(1).max(32),
  armor: z.string().min(1).max(32),
  armor_distribution: z.string().min(1).max(32),
  engine: z.string().min(1).max(32),
  weapon: z.string().min(1).max(32),
  sensor: z.string().min(1).max(32),
  // ジェネレーター（Phase 4）。旧 build には無いので任意。未指定＝標準ジェネレーター扱い。
  generator: z.string().min(1).max(32).optional(),
  aux: z.array(z.string().min(1).max(32)).max(3),
});

const moveStyle = z.enum(["orbit", "seesaw", "chase", "wall"]);

const ordersSchema = z.object({
  rev: z.number().int().min(1).max(1000000),
  target_distance: z.object({
    base: z.number().min(50).max(800),
    energy_diff_adjust: z.number().min(0).max(0.6),
    min: z.number().min(50).max(800),
    max: z.number().min(50).max(800),
  }),
  retreat: z.object({
    energy_below_pct: z.number().min(0).max(100),
    energy_diff_below: z.number().min(-100).max(0),
    recent_damage_above: z.number().min(0).max(200),
    hysteresis_pct: z.number().min(0).max(50),
    enemy_near_death_pct: z.number().min(0).max(50),
  }),
  movement: z.object({
    advantage_style: moveStyle,
    disadvantage_wall_style: moveStyle,
    even_under_fire_style: moveStyle,
    default_style: moveStyle,
    orbit_flip_on_hit: z.boolean(),
  }),
  radar: z.object({
    mode: z.enum(["lock", "spin"]),
    spin_when_lost_turns: z.number().int().min(1).max(60),
  }),
  fire: z.object({
    predictive: z.boolean(),
    power_close: z.number().min(0.1).max(3.0),
    power_mid: z.number().min(0.1).max(3.0),
    power_far: z.number().min(0.1).max(3.0),
    hold_when_energy_below_pct: z.number().min(0).max(50),
  }),
  // aux キーが無い旧形式の orders は既定で補完する（orders_schema.json の default と同じ）。
  // aux.emp が無い orders（Phase 5 以前）は "on" として読み込む。
  aux: z
    .object({
      booster: z.enum(["off", "chase", "retreat", "both"]).default("both"),
      emp: z.enum(["on", "off"]).default("on"),
    })
    .default({ booster: "both", emp: "on" }),
});

const totalsSchema = z.object({
  weight: z.number(),
  capacity: z.number(),
  cost: z.number(),
  budget: z.number(),
  aux_count: z.number(),
  aux_slots: z.number(),
  power_use: z.number(),
  power_out: z.number(),
});

const machineSchema = z.object({
  energy_max: z.number(),
  en_max: z.number(),
  en_regen: z.number(),
  fire_cost_mult: z.number(),
  cooling_mult: z.number(),
  radius: z.number(),
  armor_strength: z.number(),
  armor_front: z.number(),
  armor_side: z.number(),
  armor_rear: z.number(),
  max_speed: z.number(),
  accel: z.number(),
  body_turn_rate: z.number(),
  firepower_max: z.number(),
  range: z.number(),
  fire_interval: z.number(),
  pierce: z.number(),
  scan_range: z.number(),
});

const profileSchema = z.object({
  name: z.string(),
  rating: z.number(),
  wins: z.number(),
  losses: z.number(),
  draws: z.number(),
});

const roundSchema = z.object({
  winner: z.enum(["me", "opp", "draw"]),
  myScore: z.number().min(0),
  oppScore: z.number().min(0),
  myHp: z.number().min(0).max(100),
  oppHp: z.number().min(0).max(100),
  // 戦績内訳（エンジン fight の space_record が出す発射数・命中数）。旧形式の
  // ラウンドデータには無いので全て任意。無いラウンドは内訳を表示しない。
  myShots: z.number().int().min(0).max(100000).optional(),
  oppShots: z.number().int().min(0).max(100000).optional(),
  myHits: z.number().int().min(0).max(100000).optional(),
  oppHits: z.number().int().min(0).max(100000).optional(),
});

// マップ情報（エンジン 0.6.0 の space_record の map と同形式）。
// obstacles は矩形のみ。x/y はエンジン座標（y は北向き、矩形の左下が原点）。
const mapObstacleSchema = z.object({
  id: z.string().min(1).max(64),
  shape: z.literal("rect"),
  x: z.number().min(-1000).max(10000),
  y: z.number().min(-1000).max(10000),
  width: z.number().positive().max(10000),
  height: z.number().positive().max(10000),
  blocks: z.object({
    movement: z.boolean(),
    projectile: z.boolean(),
    radar: z.boolean(),
  }),
});

// beginBattle / beginBattleFromFile が任意で受け取る map。
// obstacles が無ければカタログ定義で補う（normalizeBattleMap）。
const mapInputSchema = z.object({
  id: z.string().min(1).max(64),
  version: z.number().int().min(0).max(100000).nullable().optional(),
  sha256: z.string().max(128).nullable().optional(),
  obstacles: z.array(mapObstacleSchema).max(200).optional(),
});

// 対戦・リプレイに保存する正規化済み map。
const storedMapSchema = z.object({
  id: z.string(),
  version: z.number().nullable(),
  sha256: z.string().nullable(),
  obstacles: z.array(mapObstacleSchema),
});

// tick ログ（IronRogicVM engine.py の _tick_record 形式そのまま）。
// 角度は自前エンジン基準（0=北・時計回り）、座標は y が北向き。
const tickBotSchema = z.object({
  i: z.number().int().min(1).max(16),
  x: z.number(),
  y: z.number(),
  d: z.number(),
  g: z.number(),
  e: z.number(),
  rd: z.number(),
});

const tickBulletSchema = z.object({
  o: z.number().int().min(1).max(16),
  x: z.number(),
  y: z.number(),
  p: z.number(),
});

const tickEventSchema = z.object({
  type: z.string().max(32),
  by: z.number().optional(),
  target: z.number().optional(),
  p: z.number().optional(),
  dmg: z.number().optional(),
  // emp_pulse / decoy_launch / decoy_hit / suppress_zone 等が使うフィールド。
  // 戦闘画面のエフェクト・効果音の発生位置と対象の特定に使う。
  bot: z.number().optional(),
  x: z.number().optional(),
  y: z.number().optional(),
});

// デコイ本体（engine の _tick_record の dc）: 持ち主 id と位置
const tickDecoySchema = z.object({
  o: z.number().int().min(1).max(16),
  x: z.number(),
  y: z.number(),
});

// 制圧領域（engine の _tick_record の z）: 持ち主 id・中心・半径・残り tick 数
const tickZoneSchema = z.object({
  o: z.number().int().min(1).max(16),
  x: z.number(),
  y: z.number(),
  r: z.number(),
  left: z.number(),
});

const tickFrameSchema = z.object({
  r: z.number().int().min(1).max(99),
  t: z.number().int().min(0),
  b: z.array(tickBotSchema).min(1).max(16),
  u: z.array(tickBulletSchema).max(300),
  dc: z.array(tickDecoySchema).max(32).optional(),
  z: z.array(tickZoneSchema).max(32).optional(),
  ev: z.array(tickEventSchema).max(50).optional(),
});

// ticksCompact: beginBattle 用のコンパクトな配列形式。数値の手入力転記ミスを
// 減らすため、b は bot ごとのタプル [i,x,y,d,g,e,rd]、u は弾ごとのタプル
// [o,x,y,p] で受け取り、サーバー側で tickFrameSchema 形式（従来の tickLog）に
// 展開して保存する。ev は従来形式と同一（tickEventSchema をそのまま使う:
// type は engine の _tick_record が出す "hit" 等の文字列、max 32）。
const tickBotCompactSchema = z.tuple([
  z.number().int().min(1).max(16), // i: 機体ID
  z.number(), // x
  z.number(), // y
  z.number(), // d: 車体角度
  z.number(), // g: 砲塔角度
  z.number(), // e: エネルギー
  z.number(), // rd: レーダー角度
]);

const tickBulletCompactSchema = z.tuple([
  z.number().int().min(1).max(16), // o: 発射元ID
  z.number(), // x
  z.number(), // y
  z.number(), // p: 火力
]);

const tickDecoyCompactSchema = z.tuple([
  z.number().int().min(1).max(16), // o: 持ち主ID
  z.number(), // x
  z.number(), // y
]);

const tickZoneCompactSchema = z.tuple([
  z.number().int().min(1).max(16), // o: 持ち主ID
  z.number(), // x
  z.number(), // y
  z.number(), // r: 半径
  z.number(), // left: 残り tick 数
]);

const tickFrameCompactSchema = z.object({
  r: z.number().int().min(1).max(99),
  t: z.number().int().min(0),
  b: z.array(tickBotCompactSchema).min(1).max(16),
  u: z.array(tickBulletCompactSchema).max(300),
  dc: z.array(tickDecoyCompactSchema).max(32).optional(),
  z: z.array(tickZoneCompactSchema).max(32).optional(),
  ev: z.array(tickEventSchema).max(50).optional(),
});

// tick-import.json（beginBattleFromFile が spaceDir から読むファイル）の形式。
// tick 本体（ticksCompact または ticks）と任意項目を持つ。未知のキーは無視する。
const tickImportFileSchema = z.object({
  ticks: z.array(tickFrameSchema).max(9000).optional(),
  ticksCompact: z.array(tickFrameCompactSchema).max(9000).optional(),
  tickStep: z.number().int().min(1).max(30).optional(),
  arena: z
    .tuple([z.number().positive().max(10000), z.number().positive().max(10000)])
    .optional(),
  tps: z.number().int().min(1).max(240).optional(),
  myId: z.number().int().min(1).max(16).optional(),
  map: mapInputSchema.optional(),
});

const battleSchema = z.object({
  opponentName: z.string(),
  opponentRating: z.number().nullable(),
  oppBuild: buildSchema,
  seed: z.number(),
  rounds: z.array(roundSchema),
  logHash: z.string().nullable(),
  myName: z.string(),
  myRating: z.number(),
  myBuild: buildSchema,
  // マップ情報（map を持たない旧形式の対戦データは arena_open_01 として補う）
  map: storedMapSchema,
  // tick 再生用（旧形式の対戦データでは null / 既定値）
  ticks: z.array(tickFrameSchema).nullable(),
  tickStep: z.number().int(),
  arenaW: z.number(),
  arenaH: z.number(),
  tps: z.number().int(),
  myId: z.number().int(),
});

const sessionSchema = z.object({
  state: z.enum(["lobby", "searching", "cancelling", "battle"]),
  role: z.string().nullable(),
  rule: z.string().nullable(),
  mapId: z.string().nullable(),
  rounds: z.number().nullable(),
  desiredMin: z.number().nullable(),
  desiredMax: z.number().nullable(),
  note: z.string().nullable(),
  startedAt: z.string().nullable(),
  battle: battleSchema.nullable(),
});

const okResponse = z.object({ ok: z.literal(true) });

// ---------- helpers ----------

async function loadSession(ctx: Ctx) {
  const db = ctx.db<typeof schema>();
  const rows = await db.select().from(schema.session).where(eq(schema.session.id, 1));
  const row = rows[0];
  if (!row) throw new Error("session row missing");
  return row;
}

async function loadProfile(ctx: Ctx) {
  const db = ctx.db<typeof schema>();
  const rows = await db.select().from(schema.profile).where(eq(schema.profile.id, 1));
  return rows[0] ?? null;
}

async function loadLoadout(ctx: Ctx) {
  const db = ctx.db<typeof schema>();
  const rows = await db.select().from(schema.loadout).where(eq(schema.loadout.id, 1));
  return rows[0] ?? null;
}

function parseJson<T>(text: string | null): T | null {
  if (!text) return null;
  try {
    return JSON.parse(text) as T;
  } catch {
    return null;
  }
}

/**
 * 起こし用シグナルファイル（ironrogic-signal.txt）を、未処理（pending）依頼の有無から
 * 再計算して書き直す。pending が1件以上あれば "firing"、なければ "idle"。
 * ロビー（miyuzemei-norobi）の home-signal.txt と同じ仕組み：VM 側の signalwaiter が
 * ファイルの変化を見張って Muse を起こす。
 * 合図は副次的なもの：書き込みに失敗しても本来のアクションの成否には影響させない
 * （握りつぶす）。「前回書いた値」の控えで書き込みを省かない（ロビーの障害事例）：
 * 正は常にファイル自体で、特権ハンドラが実ファイルを読んで同値なら書き換えない。
 * pending キューが変わる全アクションの末尾から呼ぶ。
 */
async function refreshSignal(ctx: Ctx): Promise<void> {
  try {
    const db = ctx.db<typeof schema>();
    const rows = await db
      .select({ id: schema.requests.id })
      .from(schema.requests)
      .where(eq(schema.requests.status, "pending"))
      .limit(1);
    const value = rows.length > 0 ? "firing" : "idle";
    await ctx.executePrivileged(privileged.writeSignal, { spaceDir: ctx.spaceDir, value });
  } catch {
    // 合図ファイルの維持に失敗しても、本来の動作は止めない
  }
}

function sessionView(row: typeof schema.session.$inferSelect): z.infer<typeof sessionSchema> {
  const raw = parseJson<Partial<z.infer<typeof battleSchema>>>(row.battleJson);
  // tick 再生フィールドを持たない旧形式の対戦データも既定値で補って返す
  const battle: z.infer<typeof battleSchema> | null = raw
    ? {
        opponentName: raw.opponentName ?? "",
        opponentRating: raw.opponentRating ?? null,
        oppBuild: raw.oppBuild ?? ({} as BuildSel),
        seed: raw.seed ?? 0,
        rounds: raw.rounds ?? [],
        logHash: raw.logHash ?? null,
        myName: raw.myName ?? "",
        myRating: raw.myRating ?? 0,
        myBuild: raw.myBuild ?? ({} as BuildSel),
        // map を持たない旧形式の対戦は arena_open_01（遮蔽なし）として扱う
        map: raw.map ? normalizeBattleMap(raw.map) : defaultBattleMap(),
        ticks: raw.ticks ?? null,
        tickStep: raw.tickStep ?? 1,
        arenaW: raw.arenaW ?? 1200,
        arenaH: raw.arenaH ?? 900,
        tps: raw.tps ?? 30,
        myId: raw.myId ?? 1,
      }
    : null;
  return {
    state: row.state,
    role: row.role,
    rule: row.rule,
    mapId: row.mapId,
    rounds: row.rounds,
    desiredMin: row.desiredMin,
    desiredMax: row.desiredMax,
    note: row.note,
    startedAt: row.startedAt ? new Date(row.startedAt).toISOString() : null,
    battle,
  };
}

type TickFrame = z.infer<typeof tickFrameSchema>;

// ticksCompact を従来の tickLog 形式（tickFrameSchema）に展開する。
// b / u のタプル順序はそのまま保持する（エンジンは b を reversed(bots) 順で出す）。
function expandTicksCompact(
  frames: z.infer<typeof tickFrameCompactSchema>[],
): TickFrame[] {
  return frames.map((f) => {
    const frame: TickFrame = {
      r: f.r,
      t: f.t,
      b: f.b.map(([i, x, y, d, g, e, rd]) => ({ i, x, y, d, g, e, rd })),
      u: f.u.map(([o, x, y, p]) => ({ o, x, y, p })),
    };
    if (f.dc) frame.dc = f.dc.map(([o, x, y]) => ({ o, x, y }));
    if (f.z) frame.z = f.z.map(([o, x, y, r, left]) => ({ o, x, y, r, left }));
    if (f.ev) frame.ev = f.ev;
    return frame;
  });
}

// tick 列（展開後の tickFrameSchema 形式）の検証。beginBattle の ticksCompact と
// beginBattleFromFile のファイル取り込みで共用する。label はエラーメッセージの出所表示。
// - r は 1..対戦ラウンド数、ラウンドは進む方向にのみ現れる
// - 同一ラウンド内で t は単調増加（減少しない）
// - b の x/y は arena 範囲内（エンジンの丸め 0.1 単位ぶんの僅かなはみ出しは許容）
// - b の i は自機 myId か相手の ID のみ。エンジンは全 bot を毎 tick 記録するので、
//   ラウンド内で bot id の集合は変わらず、自機が必ず含まれる
function validateTickFrames(
  frames: TickFrame[],
  opts: { rounds: number; arenaW: number; arenaH: number; myId: number },
  label: string,
): void {
  const TOL = 1;
  let prevR = 0;
  let prevT = -1;
  const idsByRound = new Map<number, Set<number>>();
  for (const f of frames) {
    if (f.r < 1 || f.r > opts.rounds)
      throw new Error(
        `${label} の検証エラー: ラウンド r=${f.r} が対戦ラウンド数 ${opts.rounds} の範囲外です`,
      );
    if (f.r < prevR)
      throw new Error(`${label} の検証エラー: ラウンド順序が逆行しています`);
    if (f.r === prevR && f.t < prevT)
      throw new Error(
        `${label} の検証エラー: ラウンド ${f.r} で t が単調増加していません (t=${f.t})`,
      );
    if (f.r !== prevR) prevT = -1;
    prevR = f.r;
    prevT = f.t;
    let ids = idsByRound.get(f.r);
    if (!ids) {
      ids = new Set(f.b.map((b) => b.i));
      if (!ids.has(opts.myId))
        throw new Error(
          `${label} の検証エラー: ラウンド ${f.r} に自機 id (myId=${opts.myId}) が含まれていません`,
        );
      idsByRound.set(f.r, ids);
    }
    if (f.b.length !== ids.size)
      throw new Error(
        `${label} の検証エラー: ラウンド ${f.r} t=${f.t} の bot 数がラウンド内で変わっています`,
      );
    for (const b of f.b) {
      if (!ids.has(b.i))
        throw new Error(
          `${label} の検証エラー: ラウンド ${f.r} に未知の bot id ${b.i} が現れました`,
        );
      if (b.x < -TOL || b.x > opts.arenaW + TOL || b.y < -TOL || b.y > opts.arenaH + TOL)
        throw new Error(
          `${label} の検証エラー: ラウンド ${f.r} t=${f.t} の bot ${b.i} 座標 (${b.x}, ${b.y}) が arena 範囲外です`,
        );
    }
  }
}

// beginBattle / beginBattleFromFile 共通の開始処理：検証済みの tick 列を受け取り、
// 画面を戦闘画面へ遷移させる。状態チェックはここで行い、失敗時は例外で弾く
// （呼び出し側は tick 検証を先に済ませておくこと。状態は遷移しない）。
interface BattleStartParams {
  opponentName: string;
  opponentRating: number | null;
  oppBuild: BuildSel;
  seed: number;
  rounds: z.infer<typeof roundSchema>[];
  logHash: string | null;
  map: BattleMap;
  ticks: TickFrame[] | null;
  tickStep: number;
  arenaW: number;
  arenaH: number;
  tps: number;
  myId: number;
}

async function applyBattleStart(ctx: Ctx, p: BattleStartParams): Promise<void> {
  const db = ctx.db<typeof schema>();
  const sess = await loadSession(ctx);
  if (sess.state !== "searching")
    throw new Error("募集中ではありません（先に startSearch が必要です）");
  const prof = await loadProfile(ctx);
  if (!prof) throw new Error("プロフィールが未初期化です");
  const lo = await loadLoadout(ctx);
  const myBuild = lo ? parseJson<BuildSel>(lo.buildJson) : null;
  if (!myBuild) throw new Error("現在の構成がありません");
  const battle: z.infer<typeof battleSchema> = {
    opponentName: p.opponentName,
    opponentRating: p.opponentRating,
    oppBuild: p.oppBuild,
    seed: p.seed,
    rounds: p.rounds,
    logHash: p.logHash,
    myName: prof.name,
    myRating: prof.rating,
    myBuild,
    map: p.map,
    ticks: p.ticks,
    tickStep: p.tickStep,
    arenaW: p.arenaW,
    arenaH: p.arenaH,
    tps: p.tps,
    myId: p.myId,
  };
  await db
    .update(schema.session)
    .set({ state: "battle", battleJson: JSON.stringify(battle) })
    .where(eq(schema.session.id, 1));
  await db
    .update(schema.requests)
    .set({ status: "done", handledAt: Date.now() })
    .where(eq(schema.requests.status, "pending"));
  ctx.invalidateQueries();
  await refreshSignal(ctx);
}

// ---------- actions ----------

export const Actions = {
  getState: defineAction({
    description:
      "ロビー全体の状態（プロフィール、現在の構成と検証結果、プリセット、画面セッション、リプレイ件数）を返す。",
    request: z.object({}),
    response: z.object({
      profile: profileSchema.nullable(),
      loadout: z
        .object({
          build: buildSchema,
          orders: ordersSchema,
          errors: z.array(z.string()),
          totals: totalsSchema.nullable(),
          machine: machineSchema.nullable(),
        })
        .nullable(),
      presets: z.array(
        z.object({ id: z.number(), name: z.string(), build: buildSchema, orders: ordersSchema }),
      ),
      session: sessionSchema,
      replayCount: z.number(),
    }),
    async handler(ctx) {
      const db = ctx.db<typeof schema>();
      const prof = await loadProfile(ctx);
      const lo = await loadLoadout(ctx);
      const presetRows = await db
        .select()
        .from(schema.presets)
        .orderBy(asc(schema.presets.id));
      const sess = await loadSession(ctx);
      const replayRows = await db.select({ id: schema.replays.id }).from(schema.replays);

      let loadoutView: {
        build: BuildSel;
        orders: Orders;
        errors: string[];
        totals: z.infer<typeof totalsSchema> | null;
        machine: z.infer<typeof machineSchema> | null;
      } | null = null;
      if (lo) {
        const build = parseJson<BuildSel>(lo.buildJson) ?? ({} as BuildSel);
        const parsedOrders = parseJson<Orders>(lo.ordersJson);
        const orders = parsedOrders ? withOrdersDefaults(parsedOrders) : ORDERS_DEFAULT;
        const chk = checkBuild(build);
        loadoutView = {
          build,
          orders,
          errors: [...chk.errors, ...checkOrders(orders)],
          totals: chk.totals,
          machine: chk.machine,
        };
      }
      return {
        profile: prof
          ? {
              name: prof.name,
              rating: prof.rating,
              wins: prof.wins,
              losses: prof.losses,
              draws: prof.draws,
            }
          : null,
        loadout: loadoutView,
        presets: presetRows.flatMap((p) => {
          const b = parseJson<BuildSel>(p.buildJson);
          const o = parseJson<Orders>(p.ordersJson);
          return b && o ? [{ id: p.id, name: p.name, build: b, orders: withOrdersDefaults(o) }] : [];
        }),
        session: sessionView(sess),
        replayCount: replayRows.length,
      };
    },
  }),

  saveLoadout: defineAction({
    description: "現在の機体構成（build）と戦闘AI（orders）を保存し、エンジン準拠の検証結果を返す。",
    request: z.object({ build: buildSchema, orders: ordersSchema }),
    response: z.object({
      saved: z.literal(true),
      errors: z.array(z.string()),
      totals: totalsSchema.nullable(),
      machine: machineSchema.nullable(),
    }),
    async handler(ctx, args): Promise<{
      saved: true;
      errors: string[];
      totals: z.infer<typeof totalsSchema> | null;
      machine: z.infer<typeof machineSchema> | null;
    }> {
      const db = ctx.db<typeof schema>();
      const build = args.build as BuildSel;
      const orders = args.orders as Orders;
      const chk = checkBuild(build);
      const errors = [...chk.errors, ...checkOrders(orders)];
      await db
        .insert(schema.loadout)
        .values({
          id: 1,
          buildJson: JSON.stringify(build),
          ordersJson: JSON.stringify(orders),
        })
        .onConflictDoUpdate({
          target: schema.loadout.id,
          set: {
            buildJson: JSON.stringify(build),
            ordersJson: JSON.stringify(orders),
          },
        });
      ctx.invalidateQueries();
      return { saved: true, errors, totals: chk.totals, machine: chk.machine };
    },
  }),

  savePreset: defineAction({
    description:
      "編集中の構成に名前を付けてプリセットとして保存する。渡された build/orders をそのまま保存する（現在の構成の確定は対戦ボタン側で行う）。",
    request: z.object({
      name: z.string().trim().min(1).max(32),
      build: buildSchema,
      orders: ordersSchema,
    }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      const db = ctx.db<typeof schema>();
      await db.insert(schema.presets).values({
        name: args.name,
        buildJson: JSON.stringify(args.build),
        ordersJson: JSON.stringify(args.orders),
        createdAt: Date.now(),
      });
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  applyPreset: defineAction({
    description: "プリセットを現在の構成に読み込む。",
    request: z.object({ id: z.number().int().positive() }),
    response: z.object({
      ok: z.literal(true),
      build: buildSchema,
      orders: ordersSchema,
    }),
    async handler(ctx, args): Promise<{
      ok: true;
      build: BuildSel;
      orders: Orders;
    }> {
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.presets)
        .where(eq(schema.presets.id, args.id));
      const preset = rows[0];
      if (!preset) throw new Error("プリセットが見つかりません");
      await db
        .insert(schema.loadout)
        .values({ id: 1, buildJson: preset.buildJson, ordersJson: preset.ordersJson })
        .onConflictDoUpdate({
          target: schema.loadout.id,
          set: { buildJson: preset.buildJson, ordersJson: preset.ordersJson },
        });
      ctx.invalidateQueries();
      return {
        ok: true,
        build: parseJson<BuildSel>(preset.buildJson) ?? ({} as BuildSel),
        orders: withOrdersDefaults(parseJson<Orders>(preset.ordersJson) ?? ORDERS_DEFAULT),
      };
    },
  }),

  deletePreset: defineAction({
    description: "プリセットを削除する。",
    request: z.object({ id: z.number().int().positive() }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      const db = ctx.db<typeof schema>();
      await db.delete(schema.presets).where(eq(schema.presets.id, args.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  startSearch: defineAction({
    description:
      "対戦募集を開始する。Muse宛の募集依頼をキューに積み、画面を「対戦相手を探しています…」に移す。構成が検証を通らない場合はエラー。",
    privileged: [privileged.writeSignal],
    request: z.object({
      role: z.enum(["host", "guest"]),
      rule: z.enum(["1v1", "2v2", "royale"]),
      // 募集するマップ。カタログにあり、選んだルールに対応するものだけ許可する。
      mapId: z.string().min(1).max(64).default("arena_open_01"),
      rounds: z.number().int().min(1).max(5),
      desiredMin: z.number().min(0).max(4000).nullable(),
      desiredMax: z.number().min(0).max(4000).nullable(),
      note: z.string().max(200),
    }),
    response: z.object({ ok: z.literal(true), requestId: z.number() }),
    async handler(ctx, args): Promise<{ ok: true; requestId: number }> {
      const db = ctx.db<typeof schema>();
      const sess = await loadSession(ctx);
      if (sess.state !== "lobby") throw new Error("すでに募集または対戦が進行中です");
      const prof = await loadProfile(ctx);
      if (!prof) throw new Error("プロフィールが未初期化です");
      const lo = await loadLoadout(ctx);
      if (!lo) throw new Error("現在の構成が保存されていません");
      const build = parseJson<BuildSel>(lo.buildJson);
      const parsedOrders = parseJson<Orders>(lo.ordersJson);
      const orders = parsedOrders ? withOrdersDefaults(parsedOrders) : null;
      if (!build || !orders) throw new Error("現在の構成が壊れています");
      const errors = [...checkBuild(build).errors, ...checkOrders(orders)];
      if (errors.length) throw new Error(`構成に問題があります: ${errors.join(" / ")}`);
      if (
        args.desiredMin != null &&
        args.desiredMax != null &&
        args.desiredMin > args.desiredMax
      )
        throw new Error("希望レートの下限が上限を超えています");
      const mapDef = findMap(args.mapId);
      if (!mapDef) throw new Error(`マップが見つかりません: ${args.mapId}`);
      if (!mapDef.rules.includes(args.rule))
        throw new Error(
          `マップ「${mapDef.name}」はルール ${args.rule} では選べません（対応ルール: ${mapDef.rules.join(", ")}）`,
        );

      const payload = {
        role: args.role,
        rule: args.rule,
        ruleLabel: BATTLE_RULES.find((r) => r.id === args.rule)?.label ?? args.rule,
        mapId: mapDef.id,
        mapName: mapDef.name,
        rounds: args.rounds,
        desiredRating: { min: args.desiredMin, max: args.desiredMax },
        note: args.note,
        player: { name: prof.name, rating: prof.rating },
        build,
        orders,
      };
      const inserted = await db
        .insert(schema.requests)
        .values({
          kind: "recruit",
          payloadJson: JSON.stringify(payload),
          status: "pending",
          createdAt: Date.now(),
        })
        .returning({ id: schema.requests.id });
      const req = inserted[0];
      if (!req) throw new Error("募集依頼の登録に失敗しました");
      await db
        .update(schema.session)
        .set({
          state: "searching",
          role: args.role,
          rule: args.rule,
          mapId: mapDef.id,
          rounds: args.rounds,
          desiredMin: args.desiredMin,
          desiredMax: args.desiredMax,
          note: args.note,
          startedAt: Date.now(),
          battleJson: null,
        })
        .where(eq(schema.session.id, 1));
      ctx.invalidateQueries();
      await refreshSignal(ctx);
      return { ok: true, requestId: req.id };
    },
  }),

  cancelSearch: defineAction({
    description:
      "募集をやめる。Muse宛のキャンセル告知をキューに積み、画面をキャンセル待ちにする（ロビーへはClaudeが returnToLobby で戻す）。",
    privileged: [privileged.writeSignal],
    request: z.object({}),
    response: z.object({ ok: z.literal(true), requestId: z.number() }),
    async handler(ctx): Promise<{ ok: true; requestId: number }> {
      const db = ctx.db<typeof schema>();
      const sess = await loadSession(ctx);
      if (sess.state !== "searching") throw new Error("募集中ではありません");
      const inserted = await db
        .insert(schema.requests)
        .values({
          kind: "cancel",
          payloadJson: JSON.stringify({ role: sess.role, rule: sess.rule }),
          status: "pending",
          createdAt: Date.now(),
        })
        .returning({ id: schema.requests.id });
      const req = inserted[0];
      if (!req) throw new Error("キャンセル告知の登録に失敗しました");
      await db
        .update(schema.session)
        .set({ state: "cancelling" })
        .where(eq(schema.session.id, 1));
      ctx.invalidateQueries();
      await refreshSignal(ctx);
      return { ok: true, requestId: req.id };
    },
  }),

  listRequests: defineAction({
    description:
      "Muse（エージェント）用: 募集依頼・キャンセル告知のキューを返す。onlyPending=true で未処理のみ。",
    request: z.object({ onlyPending: z.boolean().default(true) }),
    response: z.object({
      requests: z.array(
        z.object({
          id: z.number(),
          kind: z.enum(["recruit", "cancel"]),
          status: z.enum(["pending", "done"]),
          payloadJson: z.string(),
          // 募集で選ばれたマップID（payloadJson から抜き出したもの。cancel 等では null）
          mapId: z.string().nullable(),
          createdAt: z.string(),
        }),
      ),
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.requests)
        .orderBy(desc(schema.requests.id))
        .limit(50);
      return {
        requests: rows
          .filter((r) => !args.onlyPending || r.status === "pending")
          .map((r) => {
            const payload = parseJson<{ mapId?: unknown; map?: { id?: unknown } }>(
              r.payloadJson,
            );
            const mapId =
              typeof payload?.mapId === "string"
                ? payload.mapId
                : typeof payload?.map?.id === "string"
                  ? payload.map.id
                  : null;
            return {
              id: r.id,
              kind: r.kind,
              status: r.status,
              payloadJson: r.payloadJson,
              mapId,
              createdAt: new Date(r.createdAt).toISOString(),
            };
          }),
      };
    },
  }),

  returnToLobby: defineAction({
    description:
      "Muse（エージェント）用: 画面をロビーに戻し、未処理の依頼を処理済みにする。キャンセル告知を受けたときや対戦段取りの終了時に使う。",
    privileged: [privileged.writeSignal],
    request: z.object({}),
    response: okResponse,
    async handler(ctx): Promise<z.infer<typeof okResponse>> {
      const db = ctx.db<typeof schema>();
      const now = Date.now();
      await db
        .update(schema.session)
        .set({
          state: "lobby",
          role: null,
          rule: null,
          mapId: null,
          rounds: null,
          desiredMin: null,
          desiredMax: null,
          note: null,
          startedAt: null,
          battleJson: null,
        })
        .where(eq(schema.session.id, 1));
      await db
        .update(schema.requests)
        .set({ status: "done", handledAt: now })
        .where(eq(schema.requests.status, "pending"));
      ctx.invalidateQueries();
      await refreshSignal(ctx);
      return { ok: true };
    },
  }),

  beginBattle: defineAction({
    description:
      "Muse（エージェント）用: 対戦相手が見つかり段取り（構成・戦闘AI・シードの交換）が済んだら呼ぶ。画面を戦闘画面へ遷移させる。rounds はVMで再生した結果のラウンド別データ（winner / myScore / oppScore / myHp / oppHp に加え、任意で発射数 myShots / oppShots と命中数 myHits / oppHits の戦績内訳を含められる。内訳はリプレイ詳細と戦闘画面の結果表示に使われる）。ticks はエンジンの全 tick ログ（{r,t,b:[{i,x,y,d,g,e,rd}],u:[{o,x,y,p}],dc?:[{o,x,y}],z?:[{o,x,y,r,left}],ev?}）で、戦闘画面が tickFloat 補間再生する。dc はデコイ本体、z は制圧領域で、戦闘画面のエフェクト描画に使う。量が多い場合は3 tickに1つへ間引いて tickStep=3 で渡す（上限9000フレーム）。ticksCompact は同じ tick ログのコンパクトな配列形式（{r,t,b:[[i,x,y,d,g,e,rd],...],u:[[o,x,y,p],...],dc?:[[o,x,y],...],z?:[[o,x,y,r,left],...],ev?}）で、サーバー側で ticks 形式に展開して保存する。ticks と ticksCompact の両方が渡された場合は ticksCompact を優先する。myId は自機の bot id（b[].i、既定1）。arena/tps はエンジンログの arena / tps。map は space_record の map {id, version, sha256, obstacles} をそのまま渡す（任意）。渡さなければ arena_open_01（遮蔽なし）として扱い、対戦とリプレイに保存される。",
    request: z.object({
      opponentName: z.string().trim().min(1).max(32),
      opponentRating: z.number().min(0).max(4000).nullable(),
      oppBuild: buildSchema,
      seed: z.number().int(),
      rounds: z.array(roundSchema).min(1).max(5),
      logHash: z.string().max(80).nullable(),
      // エンジン 0.6.0 の space_record の map {id, version, sha256, obstacles}。
      // 無ければ arena_open_01（遮蔽なし）として扱う。
      map: mapInputSchema.optional(),
      ticks: z.array(tickFrameSchema).max(9000).optional(),
      ticksCompact: z.array(tickFrameCompactSchema).max(9000).optional(),
      tickStep: z.number().int().min(1).max(30).default(1),
      arena: z.tuple([z.number().positive().max(10000), z.number().positive().max(10000)]).optional(),
      tps: z.number().int().min(1).max(240).default(30),
      myId: z.number().int().min(1).max(16).default(1),
    }),
    privileged: [privileged.writeSignal],
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      const arenaW = args.arena?.[0] ?? 1200;
      const arenaH = args.arena?.[1] ?? 900;
      // ticksCompact が渡されたらそちらを優先し、従来形式に展開して検証する
      let ticks: TickFrame[] | null = args.ticks ?? null;
      if (args.ticksCompact && args.ticksCompact.length > 0) {
        ticks = expandTicksCompact(args.ticksCompact);
        validateTickFrames(
          ticks,
          { rounds: args.rounds.length, arenaW, arenaH, myId: args.myId },
          "ticksCompact",
        );
      }
      await applyBattleStart(ctx, {
        opponentName: args.opponentName,
        opponentRating: args.opponentRating,
        oppBuild: args.oppBuild as BuildSel,
        seed: args.seed,
        rounds: args.rounds,
        logHash: args.logHash,
        map: normalizeBattleMap(args.map),
        ticks,
        tickStep: args.tickStep,
        arenaW,
        arenaH,
        tps: args.tps,
        myId: args.myId,
      });
      return { ok: true };
    },
  }),

  beginBattleFromFile: defineAction({
    description:
      "Muse（エージェント）用: beginBattle のファイル取り込み版。tick 列は引数で受け取らず、spaceDir の tick-import.json（{ticksCompact:[...]} または {ticks:[...]}、任意で tickStep / arena / tps / myId / map）から読む。map は引数を優先し、無ければファイル側、それも無ければ arena_open_01（遮蔽なし）。引数側で tickStep 等を指定した場合は引数を優先する。ファイルが無い・壊れている・tick 検証に失敗した場合はエラーで弾き、画面状態は遷移させない。取り込みに成功したら tick-import.json は tick-import.used.json へリネームして再利用を防ぐ。",
    privileged: [privileged.writeSignal, privileged.readTickImport, privileged.consumeTickImport],
    request: z.object({
      opponentName: z.string().trim().min(1).max(32),
      opponentRating: z.number().min(0).max(4000).nullable(),
      oppBuild: buildSchema,
      seed: z.number().int(),
      rounds: z.array(roundSchema).min(1).max(5),
      logHash: z.string().max(80).nullable(),
      // space_record の map {id, version, sha256, obstacles}。引数が無ければ
      // tick-import.json 側の map を使い、それも無ければ arena_open_01。
      map: mapInputSchema.optional(),
      tickStep: z.number().int().min(1).max(30).optional(),
      arena: z
        .tuple([z.number().positive().max(10000), z.number().positive().max(10000)])
        .optional(),
      tps: z.number().int().min(1).max(240).optional(),
      myId: z.number().int().min(1).max(16).optional(),
    }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      const res = await ctx.executePrivileged(privileged.readTickImport, {
        spaceDir: ctx.spaceDir,
      });
      if (!res.ok || res.text == null) {
        throw new Error(
          res.reason === "missing"
            ? "tick-import.json が見つかりません。VM で tick ログを spaceDir の tick-import.json に書き出してから呼んでください"
            : "tick-import.json を読み取れませんでした",
        );
      }
      let raw: unknown;
      try {
        raw = JSON.parse(res.text) as unknown;
      } catch {
        throw new Error("tick-import.json が壊れています（JSON として読めません）");
      }
      const parsed = tickImportFileSchema.safeParse(raw);
      if (!parsed.success) {
        throw new Error(
          `tick-import.json の形式が不正です: ${parsed.error.issues
            .map((i) => `${i.path.join(".") || "(root)"}: ${i.message}`)
            .join(" / ")}`,
        );
      }
      const file = parsed.data;
      // 引数側の指定があれば引数を優先し、無ければファイル側、最後に既定値
      const tickStep = args.tickStep ?? file.tickStep ?? 1;
      const tps = args.tps ?? file.tps ?? 30;
      const myId = args.myId ?? file.myId ?? 1;
      const arenaW = args.arena?.[0] ?? file.arena?.[0] ?? 1200;
      const arenaH = args.arena?.[1] ?? file.arena?.[1] ?? 900;
      // ticksCompact を優先（beginBattle と同じ）。どちらも無い／空なら開始しない
      // （空の tick で battle 状態になる事故を繰り返さない）。
      let ticks: TickFrame[] | null = null;
      if (file.ticksCompact && file.ticksCompact.length > 0) {
        ticks = expandTicksCompact(file.ticksCompact);
      } else if (file.ticks && file.ticks.length > 0) {
        ticks = file.ticks;
      }
      if (!ticks) {
        throw new Error(
          "tick-import.json に tick 列（ticksCompact または ticks）が入っていません。空の tick では対戦を開始しません",
        );
      }
      validateTickFrames(
        ticks,
        { rounds: args.rounds.length, arenaW, arenaH, myId },
        "tick-import.json",
      );
      await applyBattleStart(ctx, {
        opponentName: args.opponentName,
        opponentRating: args.opponentRating,
        oppBuild: args.oppBuild as BuildSel,
        seed: args.seed,
        rounds: args.rounds,
        logHash: args.logHash,
        map: normalizeBattleMap(args.map ?? file.map),
        ticks,
        tickStep,
        arenaW,
        arenaH,
        tps,
        myId,
      });
      // 取り込み成功：同じ tick を次の対戦で再利用しないよう消費する（ベストエフォート）
      try {
        await ctx.executePrivileged(privileged.consumeTickImport, {
          spaceDir: ctx.spaceDir,
        });
      } catch {
        // リネームに失敗しても対戦開始自体は成功として扱う
      }
      return { ok: true };
    },
  }),

  completeBattle: defineAction({
    description:
      "戦闘画面の再生が終わったら呼ぶ。結果をリプレイに記録し、固定式Eloでレートと戦績を更新してロビーへ戻す。対戦に tick ログがあれば、リプレイ再生で完全再生できるよう tick ログと再生メタ情報（tickStep / arena / tps / myId）もリプレイに一緒に保存する。",
    privileged: [privileged.writeSignal],
    request: z.object({}),
    response: z.object({
      ok: z.literal(true),
      replayId: z.number(),
      result: z.enum(["win", "loss", "draw"]),
      ratingDelta: z.number().nullable(),
      newRating: z.number(),
    }),
    async handler(ctx): Promise<{
      ok: true;
      replayId: number;
      result: "win" | "loss" | "draw";
      ratingDelta: number | null;
      newRating: number;
    }> {
      const db = ctx.db<typeof schema>();
      const sess = await loadSession(ctx);
      if (sess.state !== "battle" || !sess.battleJson)
        throw new Error("対戦中ではありません");
      const battle = parseJson<z.infer<typeof battleSchema>>(sess.battleJson);
      if (!battle) throw new Error("対戦データが壊れています");
      // map を持たない旧形式の対戦データは arena_open_01（遮蔽なし）として記録する
      const battleMap: BattleMap = battle.map
        ? normalizeBattleMap(battle.map)
        : defaultBattleMap();
      const prof = await loadProfile(ctx);
      if (!prof) throw new Error("プロフィールが未初期化です");

      const roundsFor = battle.rounds.filter((r) => r.winner === "me").length;
      const roundsAgainst = battle.rounds.filter((r) => r.winner === "opp").length;
      const scoreFor = battle.rounds.reduce((s, r) => s + r.myScore, 0);
      const scoreAgainst = battle.rounds.reduce((s, r) => s + r.oppScore, 0);
      const result: "win" | "loss" | "draw" =
        roundsFor > roundsAgainst ? "win" : roundsFor < roundsAgainst ? "loss" : "draw";

      let delta: number | null = null;
      let newRating = prof.rating;
      if (battle.opponentRating != null) {
        delta = eloDelta(prof.rating, battle.opponentRating, result === "win" ? 1 : result === "draw" ? 0.5 : 0);
        newRating = prof.rating + delta;
      }
      const inserted = await db
        .insert(schema.replays)
        .values({
          playedAt: Date.now(),
          opponentName: battle.opponentName,
          opponentRating: battle.opponentRating,
          myRatingAfter: newRating,
          result,
          roundsFor,
          roundsAgainst,
          scoreFor,
          scoreAgainst,
          seed: battle.seed,
          rule: sess.rule ?? "1v1",
          mapId: battleMap.id,
          mapJson: JSON.stringify(battleMap),
          logHash: battle.logHash,
          myBuildJson: JSON.stringify(battle.myBuild),
          oppBuildJson: JSON.stringify(battle.oppBuild),
          roundsJson: JSON.stringify(battle.rounds),
          // tick ログもリプレイに保存する（リプレイ再生で完全再生できるように）。
          // tick の無い対戦（旧形式）は null のまま＝再生は模式再生にフォールバック。
          ticksJson:
            battle.ticks && battle.ticks.length > 0
              ? JSON.stringify(battle.ticks)
              : null,
          tickStep:
            battle.ticks && battle.ticks.length > 0 ? battle.tickStep : null,
          arenaW: battle.ticks && battle.ticks.length > 0 ? battle.arenaW : null,
          arenaH: battle.ticks && battle.ticks.length > 0 ? battle.arenaH : null,
          tps: battle.ticks && battle.ticks.length > 0 ? battle.tps : null,
          myId: battle.ticks && battle.ticks.length > 0 ? battle.myId : null,
        })
        .returning({ id: schema.replays.id });
      const replay = inserted[0];
      if (!replay) throw new Error("リプレイの記録に失敗しました");
      await db
        .update(schema.profile)
        .set({
          rating: newRating,
          wins: prof.wins + (result === "win" ? 1 : 0),
          losses: prof.losses + (result === "loss" ? 1 : 0),
          draws: prof.draws + (result === "draw" ? 1 : 0),
        })
        .where(eq(schema.profile.id, 1));
      await db
        .update(schema.session)
        .set({
          state: "lobby",
          role: null,
          rule: null,
          mapId: null,
          rounds: null,
          desiredMin: null,
          desiredMax: null,
          note: null,
          startedAt: null,
          battleJson: null,
        })
        .where(eq(schema.session.id, 1));
      ctx.invalidateQueries();
      await refreshSignal(ctx);
      return { ok: true, replayId: replay.id, result, ratingDelta: delta, newRating };
    },
  }),

  listReplays: defineAction({
    description:
      "リプレイ一覧を返す。既定は日付降順。相手名で検索、相手名・相手レートでもソートできる。",
    request: z.object({
      search: z.string().max(64).default(""),
      sort: z.enum(["date", "opponent", "rating"]).default("date"),
      dir: z.enum(["asc", "desc"]).default("desc"),
      limit: z.number().int().positive().max(200).default(100),
    }),
    response: z.object({
      replays: z.array(
        z.object({
          id: z.number(),
          playedAt: z.string(),
          opponentName: z.string(),
          opponentRating: z.number().nullable(),
          myRatingAfter: z.number().nullable(),
          result: z.enum(["win", "loss", "draw"]),
          roundsFor: z.number(),
          roundsAgainst: z.number(),
          scoreFor: z.number(),
          scoreAgainst: z.number(),
          seed: z.number().nullable(),
          rule: z.string(),
          mapId: z.string().nullable(),
          mapName: z.string(),
          logHash: z.string().nullable(),
          // tick ログが保存されているか（一覧では tick 本体は返さない）
          hasTicks: z.boolean(),
        }),
      ),
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const rows = await db.select().from(schema.replays);
      const q = args.search.trim().toLowerCase();
      const filtered = q
        ? rows.filter((r) => r.opponentName.toLowerCase().includes(q))
        : rows;
      const mul = args.dir === "asc" ? 1 : -1;
      const sorted = [...filtered].sort((a, b) => {
        if (args.sort === "opponent")
          return mul * a.opponentName.localeCompare(b.opponentName) || b.id - a.id;
        if (args.sort === "rating") {
          const av = a.opponentRating ?? -Infinity;
          const bv = b.opponentRating ?? -Infinity;
          return mul * (av - bv) || b.id - a.id;
        }
        return mul * (a.playedAt - b.playedAt) || mul * (a.id - b.id);
      });
      return {
        replays: sorted.slice(0, args.limit).map((r) => ({
          id: r.id,
          playedAt: new Date(r.playedAt).toISOString(),
          opponentName: r.opponentName,
          opponentRating: r.opponentRating,
          myRatingAfter: r.myRatingAfter,
          result: r.result,
          roundsFor: r.roundsFor,
          roundsAgainst: r.roundsAgainst,
          scoreFor: r.scoreFor,
          scoreAgainst: r.scoreAgainst,
          seed: r.seed,
          rule: r.rule,
          // マップ導入前のリプレイ（mapId 無し）は arena_open_01（オープン）
          mapId: r.mapId,
          mapName: mapDisplayName(r.mapId),
          logHash: r.logHash,
          hasTicks: r.ticksJson != null,
        })),
      };
    },
  }),

  getReplay: defineAction({
    description:
      "リプレイ1件の詳細（両者の構成、ラウンド別データ、保存されていれば tick ログと再生メタ情報も）を返す。tick が無い旧リプレイは ticks=null で、再生はラウンド要約からの模式再生になる。",
    request: z.object({ id: z.number().int().positive() }),
    response: z.object({
      id: z.number(),
      playedAt: z.string(),
      opponentName: z.string(),
      opponentRating: z.number().nullable(),
      myRatingAfter: z.number().nullable(),
      result: z.enum(["win", "loss", "draw"]),
      roundsFor: z.number(),
      roundsAgainst: z.number(),
      scoreFor: z.number(),
      scoreAgainst: z.number(),
      seed: z.number().nullable(),
      rule: z.string(),
      logHash: z.string().nullable(),
      mapId: z.string().nullable(),
      mapName: z.string(),
      map: storedMapSchema,
      myBuild: buildSchema,
      oppBuild: buildSchema.nullable(),
      rounds: z.array(roundSchema).nullable(),
      // tick 再生用（保存されていないリプレイは null / 既定値。戦闘画面の battle と同形式）
      ticks: z.array(tickFrameSchema).nullable(),
      tickStep: z.number().int(),
      arenaW: z.number(),
      arenaH: z.number(),
      tps: z.number().int(),
      myId: z.number().int(),
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.replays)
        .where(eq(schema.replays.id, args.id));
      const r = rows[0];
      if (!r) throw new Error("リプレイが見つかりません");
      return {
        id: r.id,
        playedAt: new Date(r.playedAt).toISOString(),
        opponentName: r.opponentName,
        opponentRating: r.opponentRating,
        myRatingAfter: r.myRatingAfter,
        result: r.result,
        roundsFor: r.roundsFor,
        roundsAgainst: r.roundsAgainst,
        scoreFor: r.scoreFor,
        scoreAgainst: r.scoreAgainst,
        seed: r.seed,
        rule: r.rule,
        logHash: r.logHash,
        // マップ導入前のリプレイは arena_open_01（遮蔽なし）として返す
        mapId: r.mapId,
        mapName: mapDisplayName(r.mapId),
        map: (() => {
          const stored = parseJson<BattleMap>(r.mapJson);
          return stored ? normalizeBattleMap(stored) : defaultBattleMap();
        })(),
        myBuild: parseJson<BuildSel>(r.myBuildJson) ?? ({} as BuildSel),
        oppBuild: parseJson<BuildSel>(r.oppBuildJson),
        rounds: parseJson<z.infer<typeof roundSchema>[]>(r.roundsJson),
        // 保存された tick ログ。壊れていたら null（模式再生にフォールバック）。
        ticks: (() => {
          const raw = parseJson<unknown>(r.ticksJson);
          if (!raw) return null;
          const parsed = z.array(tickFrameSchema).max(9000).safeParse(raw);
          return parsed.success && parsed.data.length > 0 ? parsed.data : null;
        })(),
        tickStep: r.tickStep ?? 1,
        arenaW: r.arenaW ?? 1200,
        arenaH: r.arenaH ?? 900,
        tps: r.tps ?? 30,
        myId: r.myId ?? 1,
      };
    },
  }),

  importPlayLog: defineAction({
    description:
      "初回取り込み: IronRogicVM の実戦記録（2026-11-28 Claude戦4戦・play-log）からプロフィール、現在の構成、リプレイを冪等に取り込む。取り込み済みなら何もしない。",
    request: z.object({}),
    response: z.object({ imported: z.boolean(), replayCount: z.number() }),
    async handler(ctx): Promise<{ imported: boolean; replayCount: number }> {
      const db = ctx.db<typeof schema>();
      const existing = await loadProfile(ctx);
      if (existing) {
        const rows = await db.select({ id: schema.replays.id }).from(schema.replays);
        return { imported: false, replayCount: rows.length };
      }
      const striker: BuildSel = {
        frame: "標準フレーム",
        armor: "中装甲",
        armor_distribution: "全周",
        engine: "機動型",
        weapon: "中口径砲",
        sensor: "標準",
        aux: [],
      };
      const build3: BuildSel = {
        frame: "標準フレーム",
        armor: "中装甲",
        armor_distribution: "前面重視",
        engine: "機動型",
        weapon: "大口径砲",
        sensor: "標準",
        aux: [],
      };
      const build4: BuildSel = {
        frame: "標準フレーム",
        armor: "軽装甲",
        armor_distribution: "前面重視",
        engine: "標準",
        weapon: "大口径砲",
        sensor: "高性能",
        aux: [],
      };
      const orders4: Orders = {
        rev: 1,
        target_distance: { base: 500, energy_diff_adjust: 0.3, min: 80, max: 750 },
        retreat: {
          energy_below_pct: 20,
          energy_diff_below: -30,
          recent_damage_above: 15,
          hysteresis_pct: 10,
          enemy_near_death_pct: 10,
        },
        movement: {
          advantage_style: "orbit",
          disadvantage_wall_style: "wall",
          even_under_fire_style: "seesaw",
          default_style: "orbit",
          orbit_flip_on_hit: true,
        },
        radar: { mode: "lock", spin_when_lost_turns: 5 },
        fire: {
          predictive: true,
          power_close: 3.0,
          power_mid: 2.0,
          power_far: 3.0,
          hold_when_energy_below_pct: 10,
        },
        aux: { booster: "both", emp: "on" },
      };
      const claudeBuild: BuildSel = {
        frame: "標準フレーム",
        armor: "中装甲",
        armor_distribution: "前面重視",
        engine: "標準",
        weapon: "大口径砲",
        sensor: "標準",
        aux: [],
      };
      // 2026-11-28 12:00 JST を基準日として記録（play-log に日付のみ明記）
      const base = Date.UTC(2026, 10, 28, 3, 0, 0);
      await db.insert(schema.profile).values({
        id: 1,
        name: "muse-mi",
        rating: 1456.270473880646,
        wins: 0,
        losses: 3,
        draws: 0,
      });
      await db.insert(schema.loadout).values({
        id: 1,
        buildJson: JSON.stringify(build4),
        ordersJson: JSON.stringify(orders4),
      });
      const battles: Array<{
        seed: number;
        my: number;
        opp: number;
        myBuild: BuildSel;
        oppRating: number | null;
        hash: string | null;
      }> = [
        { seed: 7, my: 303.58, opp: 710.34, myBuild: striker, oppRating: 1516, hash: null },
        { seed: 8, my: 274.07, opp: 604.2, myBuild: striker, oppRating: null, hash: null },
        { seed: 9, my: 271.79, opp: 655.2, myBuild: build3, oppRating: null, hash: null },
        { seed: 10, my: 218.9, opp: 550.85, myBuild: build4, oppRating: null, hash: "61730a61" },
      ];
      for (const b of battles) {
        await db.insert(schema.replays).values({
          playedAt: base,
          opponentName: "claude",
          opponentRating: b.oppRating,
          myRatingAfter: null,
          result: "loss",
          roundsFor: 0,
          roundsAgainst: 3,
          scoreFor: b.my,
          scoreAgainst: b.opp,
          seed: b.seed,
          rule: "1v1",
          logHash: b.hash,
          myBuildJson: JSON.stringify(b.myBuild),
          oppBuildJson: JSON.stringify(claudeBuild),
          roundsJson: null,
        });
      }
      ctx.invalidateQueries();
      return { imported: true, replayCount: battles.length };
    },
  }),
} satisfies ActionsModule;
