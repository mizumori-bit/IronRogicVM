// IronRogicVM 装備カタログと検証ロジック。
// 正本は IronRogicVM / Altare版 両リポジトリの equipment.json・orders_schema.json・build.py
// （2026-11-28 時点で両版一致を確認済み）。数値を変えるときはエンジン側と合わせること。

export interface BuildSel {
  frame: string;
  armor: string;
  armor_distribution: string;
  engine: string;
  weapon: string;
  sensor: string;
  /** ジェネレーター（Phase 4）。未指定＝標準ジェネレーター扱いで cost/weight は加算しない（旧パッケージ互換）。 */
  generator?: string;
  aux: string[];
}

export type MoveStyle = "orbit" | "seesaw" | "chase" | "wall";

export type BoosterMode = "off" | "chase" | "retreat" | "both";

export interface Orders {
  rev: number;
  target_distance: {
    base: number;
    energy_diff_adjust: number;
    min: number;
    max: number;
  };
  retreat: {
    energy_below_pct: number;
    energy_diff_below: number;
    recent_damage_above: number;
    hysteresis_pct: number;
    enemy_near_death_pct: number;
  };
  movement: {
    advantage_style: MoveStyle;
    disadvantage_wall_style: MoveStyle;
    even_under_fire_style: MoveStyle;
    default_style: MoveStyle;
    orbit_flip_on_hit: boolean;
  };
  radar: { mode: "lock" | "spin"; spin_when_lost_turns: number };
  fire: {
    predictive: boolean;
    power_close: number;
    power_mid: number;
    power_far: number;
    hold_when_energy_below_pct: number;
  };
  aux: { booster: BoosterMode; emp: "on" | "off" };
}

interface FrameDef {
  durability: number;
  radius: number;
  capacity: number;
  aux_slots: number;
  cost: number;
}
interface ArmorDef {
  strength: number;
  weight: number;
  cost: number;
}
interface DistDef {
  front: number;
  side: number;
  rear: number;
}
interface EngineDef {
  max_speed: number;
  accel: number;
  reverse_ratio: number;
  body_turn: number;
  weight: number;
  cost: number;
  power_out: number;
}
interface WeaponDef {
  firepower_max: number;
  spread: number;
  bullet_speed: number;
  range: number;
  fire_interval: number;
  gun_turn: number;
  pierce: number;
  /** 誘導ミサイルのみ: 弾が毎tick敵方向へ曲がれる最大角度（度）。 */
  homing_turn_rate?: number;
  weight: number;
  cost: number;
  power_use: number;
}
interface GeneratorDef {
  en_max: number;
  en_regen: number;
  fire_cost_mult: number;
  weight: number;
  cost: number;
  power_use: number;
}
interface SensorDef {
  radar_turn: number;
  scan_range: number;
  weight: number;
  cost: number;
  power_use: number;
  /** 受動センサー: レーダーの向きによらず距離内で検出できる。 */
  arc_free?: boolean;
}
/** 補助装備の効果（エンジン equipment.json の effect そのまま。エンジン 0.2.0 で実装済み）。 */
export type AuxEffect =
  | {
      booster_speed_mult: number;
      booster_accel_mult: number;
      booster_duration: number;
      booster_cooldown: number;
      booster_energy_cost: number;
    }
  | { energy_max_bonus: number }
  | { repair_per_tick: number; repair_round_cap: number }
  | { jam_scan_mult: Record<string, number> }
  | { cooling_mult: number }
  | { emp_interval: number; emp_duration: number; emp_range: number };

interface AuxDef {
  weight: number;
  cost: number;
  power_use: number;
  effect: AuxEffect;
}

export const BUDGET = 100;

export const EQUIPMENT: {
  frames: Record<string, FrameDef>;
  armors: Record<string, ArmorDef>;
  armor_distributions: Record<string, DistDef>;
  default_armor_distribution: string;
  engines: Record<string, EngineDef>;
  weapons: Record<string, WeaponDef>;
  sensors: Record<string, SensorDef>;
  generators: Record<string, GeneratorDef>;
  default_generator: string;
  aux: Record<string, AuxDef>;
} = {
  frames: {
    軽量フレーム: { durability: 80, radius: 14, capacity: 60, aux_slots: 1, cost: 0 },
    標準フレーム: { durability: 100, radius: 18, capacity: 100, aux_slots: 2, cost: 10 },
    重量フレーム: { durability: 130, radius: 24, capacity: 160, aux_slots: 3, cost: 25 },
  },
  armors: {
    なし: { strength: 0.0, weight: 0, cost: 0 },
    軽装甲: { strength: 0.2, weight: 10, cost: 10 },
    中装甲: { strength: 0.35, weight: 25, cost: 25 },
    重装甲: { strength: 0.5, weight: 45, cost: 45 },
  },
  armor_distributions: {
    全周: { front: 1.0, side: 1.0, rear: 1.0 },
    前面重視: { front: 1.5, side: 1.0, rear: 0.5 },
    後部削減: { front: 1.1, side: 1.1, rear: 0.3 },
  },
  default_armor_distribution: "全周",
  engines: {
    小型: { max_speed: 6, accel: 0.3, reverse_ratio: 0.5, body_turn: 10, weight: 5, cost: 0, power_out: 20 },
    標準: { max_speed: 8, accel: 0.5, reverse_ratio: 0.5, body_turn: 10, weight: 10, cost: 10, power_out: 30 },
    高出力: { max_speed: 10, accel: 0.8, reverse_ratio: 0.5, body_turn: 9, weight: 18, cost: 25, power_out: 45 },
    機動型: { max_speed: 8, accel: 1.2, reverse_ratio: 0.7, body_turn: 14, weight: 12, cost: 20, power_out: 35 },
  },
  weapons: {
    機関砲: { firepower_max: 1.0, spread: 1.0, bullet_speed: 20, range: 500, fire_interval: 6, gun_turn: 24, pierce: 0.0, weight: 8, cost: 10, power_use: 5 },
    近接速射砲: { firepower_max: 0.7, spread: 2.5, bullet_speed: 22, range: 320, fire_interval: 4, gun_turn: 28, pierce: 0.0, weight: 6, cost: 8, power_use: 4 },
    中口径砲: { firepower_max: 2.0, spread: 2.0, bullet_speed: 20, range: 600, fire_interval: 12, gun_turn: 20, pierce: 0.1, weight: 15, cost: 20, power_use: 10 },
    大口径砲: { firepower_max: 3.0, spread: 3.0, bullet_speed: 18, range: 600, fire_interval: 20, gun_turn: 16, pierce: 0.3, weight: 25, cost: 35, power_use: 18 },
    長距離砲: { firepower_max: 2.0, spread: 0.5, bullet_speed: 24, range: 900, fire_interval: 16, gun_turn: 20, pierce: 0.2, weight: 18, cost: 30, power_use: 12 },
    誘導ミサイル: { firepower_max: 2.0, spread: 0.0, bullet_speed: 16, range: 700, fire_interval: 16, gun_turn: 20, pierce: 0.1, homing_turn_rate: 3.0, weight: 14, cost: 28, power_use: 8 },
  },
  sensors: {
    簡易: { radar_turn: 45, scan_range: 400, weight: 2, cost: 0, power_use: 3 },
    標準: { radar_turn: 60, scan_range: 600, weight: 5, cost: 10, power_use: 6 },
    高性能: { radar_turn: 90, scan_range: 1000, weight: 10, cost: 25, power_use: 12 },
    広域: { radar_turn: 30, scan_range: 850, weight: 8, cost: 18, power_use: 10 },
    追尾特化: { radar_turn: 120, scan_range: 450, weight: 6, cost: 18, power_use: 10 },
    受動: { radar_turn: 60, scan_range: 500, weight: 4, cost: 15, power_use: 4, arc_free: true },
  },
  generators: {
    標準ジェネレーター: { en_max: 50, en_regen: 0.08, fire_cost_mult: 1.0, weight: 8, cost: 10, power_use: 0 },
    大容量ジェネレーター: { en_max: 100, en_regen: 0.05, fire_cost_mult: 1.0, weight: 14, cost: 20, power_use: 0 },
    高効率ジェネレーター: { en_max: 50, en_regen: 0.1, fire_cost_mult: 0.55, weight: 8, cost: 20, power_use: 0 },
    急速回復ジェネレーター: { en_max: 35, en_regen: 0.32, fire_cost_mult: 1.0, weight: 10, cost: 20, power_use: 0 },
  },
  default_generator: "標準ジェネレーター",
  aux: {
    ブースター: {
      weight: 6,
      cost: 10,
      power_use: 4,
      effect: {
        booster_speed_mult: 1.5,
        booster_accel_mult: 1.5,
        booster_duration: 60,
        booster_cooldown: 300,
        booster_energy_cost: 1,
      },
    },
    追加装甲板: { weight: 8, cost: 10, power_use: 0, effect: { energy_max_bonus: 15 } },
    自己修復ユニット: {
      weight: 6,
      cost: 15,
      power_use: 3,
      effect: { repair_per_tick: 0.05, repair_round_cap: 20 },
    },
    ジャマー: {
      weight: 5,
      cost: 12,
      power_use: 5,
      effect: { jam_scan_mult: { 簡易: 0.8, 標準: 0.8, 高性能: 0.9 } },
    },
    冷却装置: { weight: 5, cost: 12, power_use: 4, effect: { cooling_mult: 1.6 } },
    EMP装置: {
      weight: 6,
      cost: 15,
      power_use: 6,
      effect: { emp_interval: 300, emp_duration: 45, emp_range: 400 },
    },
  },
};

export const ORDERS_DEFAULT: Orders = {
  rev: 1,
  target_distance: { base: 220, energy_diff_adjust: 0.3, min: 80, max: 450 },
  retreat: {
    energy_below_pct: 20,
    energy_diff_below: -30,
    recent_damage_above: 15,
    hysteresis_pct: 10,
    enemy_near_death_pct: 10,
  },
  movement: {
    advantage_style: "chase",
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
    power_far: 1.0,
    hold_when_energy_below_pct: 10,
  },
  aux: { booster: "both", emp: "on" },
};

/**
 * 保存済み orders の既定補完。aux キーが無い旧形式（エンジン 0.2.0 以前）の
 * orders は aux.booster = "both"（orders_schema.json の default）として扱う。
 * aux.emp が無い orders（Phase 5 以前）は "on"（orders_schema.json の default）として扱う。
 */
export function withOrdersDefaults(o: Orders): Orders {
  const raw = o as Orders & { aux?: Partial<Orders["aux"]> };
  return {
    ...o,
    aux: {
      booster: raw.aux?.booster ?? ORDERS_DEFAULT.aux.booster,
      emp: raw.aux?.emp ?? ORDERS_DEFAULT.aux.emp,
    },
  };
}

export interface BuildTotals {
  weight: number;
  capacity: number;
  cost: number;
  budget: number;
  aux_count: number;
  aux_slots: number;
  power_use: number;
  power_out: number;
}

export interface MachineStats {
  /** HP最大（フレーム耐久＋追加装甲板ボーナス）。キー名 energy_max はエンジン側の旧仕様の名残。 */
  energy_max: number;
  en_max: number;
  en_regen: number;
  fire_cost_mult: number;
  cooling_mult: number;
  radius: number;
  armor_strength: number;
  armor_front: number;
  armor_side: number;
  armor_rear: number;
  max_speed: number;
  accel: number;
  body_turn_rate: number;
  firepower_max: number;
  range: number;
  fire_interval: number;
  pierce: number;
  scan_range: number;
}

export interface BuildCheck {
  ok: boolean;
  errors: string[];
  totals: BuildTotals | null;
  machine: MachineStats | null;
}

/** build.py の build_machine と同じ検証・集計。 */
export function checkBuild(sel: BuildSel): BuildCheck {
  const errors: string[] = [];
  const fr = EQUIPMENT.frames[sel.frame];
  const ar = EQUIPMENT.armors[sel.armor];
  const en = EQUIPMENT.engines[sel.engine];
  const wp = EQUIPMENT.weapons[sel.weapon];
  const se = EQUIPMENT.sensors[sel.sensor];
  // ジェネレーター未指定（旧 build）は標準ジェネレーター扱い。build.py と同じ互換ルール。
  const genGiven = Boolean(sel.generator);
  const genName = sel.generator || EQUIPMENT.default_generator;
  const gn = EQUIPMENT.generators[genName];
  const distName = sel.armor_distribution || EQUIPMENT.default_armor_distribution;
  const dist = EQUIPMENT.armor_distributions[distName];
  if (!fr) errors.push(`frame: 未知の装備 ${sel.frame}`);
  if (!ar) errors.push(`armor: 未知の装備 ${sel.armor}`);
  if (!en) errors.push(`engine: 未知の装備 ${sel.engine}`);
  if (!wp) errors.push(`weapon: 未知の装備 ${sel.weapon}`);
  if (!se) errors.push(`sensor: 未知の装備 ${sel.sensor}`);
  if (!gn) errors.push(`generator: 未知の装備 ${genName}`);
  if (!dist) errors.push(`armor_distribution: 未知の配分 ${distName}`);
  const auxDefs: AuxDef[] = [];
  for (const a of sel.aux ?? []) {
    const d = EQUIPMENT.aux[a];
    if (!d) errors.push(`aux: 未知の補助装備 ${a}`);
    else auxDefs.push(d);
  }
  if (errors.length || !fr || !ar || !en || !wp || !se || !gn || !dist) {
    return { ok: false, errors, totals: null, machine: null };
  }
  // 後方互換: generator 省略（旧 build）は標準ジェネレーターを無償・無重量で付ける。
  // 明示指定した場合は仕様どおり cost と weight を払う（build.py と同じ）。
  const weight =
    ar.weight +
    en.weight +
    wp.weight +
    se.weight +
    (genGiven ? gn.weight : 0) +
    auxDefs.reduce((s, a) => s + a.weight, 0);
  const cost =
    fr.cost +
    ar.cost +
    en.cost +
    wp.cost +
    se.cost +
    (genGiven ? gn.cost : 0) +
    auxDefs.reduce((s, a) => s + a.cost, 0);
  const powerUse =
    wp.power_use + se.power_use + gn.power_use + auxDefs.reduce((s, a) => s + a.power_use, 0);
  const totals: BuildTotals = {
    weight,
    capacity: fr.capacity,
    cost,
    budget: BUDGET,
    aux_count: (sel.aux ?? []).length,
    aux_slots: fr.aux_slots,
    power_use: powerUse,
    power_out: en.power_out,
  };
  if (weight > fr.capacity) errors.push(`重量超過: 合計${weight} > 耐荷重${fr.capacity}`);
  if (cost > BUDGET) errors.push(`予算超過: 合計${cost} > 予算${BUDGET}`);
  if ((sel.aux ?? []).length > fr.aux_slots)
    errors.push(`補助枠超過: ${(sel.aux ?? []).length}個 > 枠${fr.aux_slots}`);
  if (powerUse > en.power_out) errors.push(`電力超過: 消費${powerUse} > 出力${en.power_out}`);
  // 追加装甲板の energy_max ボーナス（build.py の effects 集約と同じく合算）
  const energyMaxBonus = auxDefs.reduce(
    (s, a) => s + ("energy_max_bonus" in a.effect ? a.effect.energy_max_bonus : 0),
    0,
  );
  // 冷却装置の冷却倍率（effects.py と同じく 1 + Σ(mult - 1) で合算）
  const coolingMult =
    1 +
    auxDefs.reduce((s, a) => s + ("cooling_mult" in a.effect ? a.effect.cooling_mult - 1 : 0), 0);
  const machine: MachineStats | null = errors.length
    ? null
    : {
        energy_max: fr.durability + energyMaxBonus,
        en_max: gn.en_max,
        en_regen: gn.en_regen,
        fire_cost_mult: gn.fire_cost_mult,
        cooling_mult: coolingMult,
        radius: fr.radius,
        armor_strength: ar.strength,
        armor_front: dist.front,
        armor_side: dist.side,
        armor_rear: dist.rear,
        max_speed: en.max_speed,
        accel: en.accel,
        body_turn_rate: en.body_turn,
        firepower_max: wp.firepower_max,
        range: wp.range,
        fire_interval: wp.fire_interval,
        pierce: wp.pierce,
        scan_range: se.scan_range,
      };
  return { ok: errors.length === 0, errors, totals, machine };
}

/** orders_schema.json の制約チェック（範囲は zod 側でも担保し、ここでは関係制約を見る）。 */
export function checkOrders(o: Orders): string[] {
  const errors: string[] = [];
  const td = o.target_distance;
  if (!(td.min <= td.base && td.base <= td.max))
    errors.push("target_distance: min <= base <= max を満たしていない");
  return errors;
}

/** 固定式Elo（FOR_MUSE.md準拠: 初期1500, K=32）。 */
export function eloDelta(myRating: number, oppRating: number, score: 0 | 0.5 | 1): number {
  const expected = 1 / (1 + Math.pow(10, (oppRating - myRating) / 400));
  return 32 * (score - expected);
}

export const BATTLE_RULES = [
  { id: "1v1", label: "1対1", note: "VMエンジン対応" },
  {
    id: "2v2",
    label: "2対2（チーム戦・FFあり・総コスト制）",
    note: "VMエンジン未実装（サーバー版ルール）",
  },
  { id: "royale", label: "バトルロイヤル", note: "VMエンジン未実装（サーバー版ルール）" },
] as const;

export type BattleRuleId = (typeof BATTLE_RULES)[number]["id"];

/* ================= マップ（エンジン 0.6.0 / engine/maps/*.json） =================
   マップは不変ID＋バージョンで管理し、対戦では space_record の
   map {id, version, sha256, obstacles} が正本として渡ってくる。
   ここに持つカタログは募集時の選択肢と表示名・ルール対応のためのもの。
   アリーナは 1200×900 固定。obstacles の x/y はエンジン座標（y は北向き、
   矩形の左下が原点）。 */

export interface MapObstacle {
  id: string;
  shape: "rect";
  x: number;
  y: number;
  width: number;
  height: number;
  blocks: { movement: boolean; projectile: boolean; radar: boolean };
}

export interface MapDef {
  id: string;
  /** ロビー表示名。 */
  name: string;
  version: number;
  /** このマップを選べるバトルルール。1v1用マップは 1v1 のときだけ出す。 */
  rules: string[];
  obstacles: MapObstacle[];
}

/** 対戦・リプレイに保存するマップ情報（space_record の map と同形式）。 */
export interface BattleMap {
  id: string;
  version: number | null;
  sha256: string | null;
  obstacles: MapObstacle[];
}

const ALL_BLOCKS = { movement: true, projectile: true, radar: true } as const;

export const MAPS: MapDef[] = [
  {
    id: "arena_open_01",
    name: "オープン",
    version: 1,
    rules: ["1v1"],
    obstacles: [],
  },
  {
    id: "arena_ruins_01",
    name: "廃墟アリーナ",
    version: 1,
    rules: ["1v1"],
    obstacles: [
      { id: "center", shape: "rect", x: 520, y: 370, width: 160, height: 160, blocks: { ...ALL_BLOCKS } },
      { id: "left_low", shape: "rect", x: 240, y: 180, width: 60, height: 100, blocks: { ...ALL_BLOCKS } },
      { id: "left_high", shape: "rect", x: 240, y: 620, width: 60, height: 100, blocks: { ...ALL_BLOCKS } },
      { id: "right_low", shape: "rect", x: 900, y: 180, width: 60, height: 100, blocks: { ...ALL_BLOCKS } },
      { id: "right_high", shape: "rect", x: 900, y: 620, width: 60, height: 100, blocks: { ...ALL_BLOCKS } },
    ],
  },
];

export const DEFAULT_MAP_ID = "arena_open_01";

export function findMap(id: string): MapDef | undefined {
  return MAPS.find((m) => m.id === id);
}

/** マップIDから表示名を引く。未知のIDはIDそのもの、null は既定マップ（オープン）。 */
export function mapDisplayName(id: string | null | undefined): string {
  if (!id) return findMap(DEFAULT_MAP_ID)?.name ?? DEFAULT_MAP_ID;
  return findMap(id)?.name ?? id;
}

/** map 引数が無い旧来の呼び出し用の既定マップ（遮蔽なし）。 */
export function defaultBattleMap(): BattleMap {
  const def = findMap(DEFAULT_MAP_ID);
  return {
    id: DEFAULT_MAP_ID,
    version: def?.version ?? 1,
    sha256: null,
    obstacles: def ? def.obstacles.map((o) => ({ ...o, blocks: { ...o.blocks } })) : [],
  };
}

/** beginBattle 等で受け取った map を保存形式に正規化する。 */
export function normalizeBattleMap(
  input: { id: string; version?: number | null; sha256?: string | null; obstacles?: MapObstacle[] } | null | undefined,
): BattleMap {
  if (!input) return defaultBattleMap();
  const def = findMap(input.id);
  return {
    id: input.id,
    version: input.version ?? def?.version ?? null,
    sha256: input.sha256 ?? null,
    // obstacles が渡されなければカタログ定義を使う（未知マップは空）
    obstacles: (input.obstacles ?? def?.obstacles ?? []).map((o) => ({
      ...o,
      blocks: { ...o.blocks },
    })),
  };
}
