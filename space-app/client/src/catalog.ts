// 装備カタログのクライアント側コピー（正本: IronRogicVM equipment.json / orders_schema.json）。
// サーバー側 server/src/catalog.ts と同じ数値。検証の正はサーバー、ここは表示と即時計算用。
import type { ApiResponse } from "./api";
import type { api } from "./api";

export type State = ApiResponse<typeof api, "getState">;
type Loadout = NonNullable<State["loadout"]>;
export type BuildSel = Loadout["build"];
export type Orders = Loadout["orders"];
export type Session = State["session"];
export type Battle = NonNullable<Session["battle"]>;
export type Totals = Loadout["totals"];
export type Machine = Loadout["machine"];
// tick ログ（エンジン _tick_record 形式）: 角度は 0=北・時計回り、y は北向き
export type TickFrame = NonNullable<Battle["ticks"]>[number];
export type TickBot = TickFrame["b"][number];
export type TickBullet = TickFrame["u"][number];

export const BUDGET = 100;

export const FRAMES: Record<
  string,
  { durability: number; radius: number; capacity: number; aux_slots: number; cost: number }
> = {
  軽量フレーム: { durability: 80, radius: 14, capacity: 60, aux_slots: 1, cost: 0 },
  標準フレーム: { durability: 100, radius: 18, capacity: 100, aux_slots: 2, cost: 10 },
  重量フレーム: { durability: 130, radius: 24, capacity: 160, aux_slots: 3, cost: 25 },
};
export const ARMORS: Record<string, { strength: number; weight: number; cost: number }> = {
  なし: { strength: 0, weight: 0, cost: 0 },
  軽装甲: { strength: 0.2, weight: 10, cost: 10 },
  中装甲: { strength: 0.35, weight: 25, cost: 25 },
  重装甲: { strength: 0.5, weight: 45, cost: 45 },
};
export const DISTS: Record<string, { front: number; side: number; rear: number }> = {
  全周: { front: 1.0, side: 1.0, rear: 1.0 },
  前面重視: { front: 1.5, side: 1.0, rear: 0.5 },
  後部削減: { front: 1.1, side: 1.1, rear: 0.3 },
};
export const ENGINES: Record<
  string,
  { max_speed: number; accel: number; reverse_ratio: number; body_turn: number; weight: number; cost: number; power_out: number }
> = {
  小型: { max_speed: 6, accel: 0.3, reverse_ratio: 0.5, body_turn: 10, weight: 5, cost: 0, power_out: 20 },
  標準: { max_speed: 8, accel: 0.5, reverse_ratio: 0.5, body_turn: 10, weight: 10, cost: 10, power_out: 30 },
  高出力: { max_speed: 10, accel: 0.8, reverse_ratio: 0.5, body_turn: 9, weight: 18, cost: 25, power_out: 45 },
  機動型: { max_speed: 8, accel: 1.2, reverse_ratio: 0.7, body_turn: 14, weight: 12, cost: 20, power_out: 35 },
};
export const WEAPONS: Record<
  string,
  { firepower_max: number; spread: number; bullet_speed: number; range: number; fire_interval: number; gun_turn: number; pierce: number; homing_turn_rate?: number; weight: number; cost: number; power_use: number }
> = {
  機関砲: { firepower_max: 1.0, spread: 1.0, bullet_speed: 20, range: 500, fire_interval: 6, gun_turn: 24, pierce: 0, weight: 8, cost: 10, power_use: 5 },
  近接速射砲: { firepower_max: 0.7, spread: 2.5, bullet_speed: 22, range: 320, fire_interval: 4, gun_turn: 28, pierce: 0, weight: 6, cost: 8, power_use: 4 },
  中口径砲: { firepower_max: 2.0, spread: 2.0, bullet_speed: 20, range: 600, fire_interval: 12, gun_turn: 20, pierce: 0.1, weight: 15, cost: 20, power_use: 10 },
  大口径砲: { firepower_max: 3.0, spread: 3.0, bullet_speed: 18, range: 600, fire_interval: 20, gun_turn: 16, pierce: 0.3, weight: 25, cost: 35, power_use: 18 },
  長距離砲: { firepower_max: 2.0, spread: 0.5, bullet_speed: 24, range: 900, fire_interval: 16, gun_turn: 20, pierce: 0.2, weight: 18, cost: 30, power_use: 12 },
  誘導ミサイル: { firepower_max: 2.0, spread: 0.0, bullet_speed: 16, range: 700, fire_interval: 16, gun_turn: 20, pierce: 0.1, homing_turn_rate: 3.0, weight: 14, cost: 28, power_use: 8 },
};

/** 武器の特性メモ（誘導ミサイルは敵を追尾する弾）。 */
export const WEAPON_NOTES: Record<string, string> = {
  誘導ミサイル: "敵を追尾する弾。毎tick最大3度曲がる",
};
export const SENSORS: Record<
  string,
  { radar_turn: number; scan_range: number; weight: number; cost: number; power_use: number; arc_free?: boolean }
> = {
  簡易: { radar_turn: 45, scan_range: 400, weight: 2, cost: 0, power_use: 3 },
  標準: { radar_turn: 60, scan_range: 600, weight: 5, cost: 10, power_use: 6 },
  高性能: { radar_turn: 90, scan_range: 1000, weight: 10, cost: 25, power_use: 12 },
  広域: { radar_turn: 30, scan_range: 850, weight: 8, cost: 18, power_use: 10 },
  追尾特化: { radar_turn: 120, scan_range: 450, weight: 6, cost: 18, power_use: 10 },
  受動: { radar_turn: 60, scan_range: 500, weight: 4, cost: 15, power_use: 4, arc_free: true },
};

export const GENERATORS: Record<
  string,
  { en_max: number; en_regen: number; fire_cost_mult: number; weight: number; cost: number; power_use: number }
> = {
  標準ジェネレーター: { en_max: 50, en_regen: 0.08, fire_cost_mult: 1.0, weight: 8, cost: 10, power_use: 0 },
  大容量ジェネレーター: { en_max: 100, en_regen: 0.05, fire_cost_mult: 1.0, weight: 14, cost: 20, power_use: 0 },
  高効率ジェネレーター: { en_max: 50, en_regen: 0.1, fire_cost_mult: 0.55, weight: 8, cost: 20, power_use: 0 },
  急速回復ジェネレーター: { en_max: 35, en_regen: 0.32, fire_cost_mult: 1.0, weight: 10, cost: 20, power_use: 0 },
};

/** build に generator が無い場合の既定（標準ジェネレーター扱い）。 */
export const DEFAULT_GENERATOR = "標準ジェネレーター";

/** センサーの特性メモ（受動はレーダーの向きによらず距離内で検出できる）。 */
export const SENSOR_NOTES: Record<string, string> = {
  受動: "向き不問で検出",
};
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

export const AUX: Record<
  string,
  { weight: number; cost: number; power_use: number; effect: AuxEffect }
> = {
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
};

/** AUX セクションに出す効果の短い説明。 */
export const AUX_EFFECT_LABELS: Record<string, string> = {
  ブースター: "一時加速×1.5",
  追加装甲板: "耐久+15",
  自己修復ユニット: "毎tick回復（上限20）",
  ジャマー: "相手の索敵範囲を減衰",
  冷却装置: "砲の熱の冷却速度×1.6（複数搭載で加算）",
  EMP装置: "300tickごとにパルス。範囲400以内の敵を45tick無力化（索敵・発射不可）",
};

/** 追加装甲板などによる energy_max ボーナスの合算（エンジン build.py と同じ）。 */
export function auxEnergyBonus(auxNames: string[]): number {
  return auxNames.reduce((s, name) => {
    const d = AUX[name];
    return s + (d && "energy_max_bonus" in d.effect ? d.effect.energy_max_bonus : 0);
  }, 0);
}

/** 冷却装置の冷却倍率（エンジン effects.py と同じく 1 + Σ(mult - 1) で合算）。 */
export function auxCoolingMult(auxNames: string[]): number {
  return auxNames.reduce((s, name) => {
    const d = AUX[name];
    return s + (d && "cooling_mult" in d.effect ? d.effect.cooling_mult - 1 : 0);
  }, 1);
}

export interface LocalCheck {
  errors: string[];
  totals: {
    weight: number;
    capacity: number;
    cost: number;
    budget: number;
    aux_count: number;
    aux_slots: number;
    power_use: number;
    power_out: number;
  } | null;
}

/** build.py と同じ集計（即時表示用）。 */
export function checkBuildLocal(b: BuildSel): LocalCheck {
  const fr = FRAMES[b.frame];
  const ar = ARMORS[b.armor];
  const en = ENGINES[b.engine];
  const wp = WEAPONS[b.weapon];
  const se = SENSORS[b.sensor];
  // ジェネレーター未指定（旧 build）は標準ジェネレーター扱いで cost/weight を加算しない（build.py と同じ互換ルール）。
  const genGiven = Boolean(b.generator);
  const gn = GENERATORS[b.generator ?? DEFAULT_GENERATOR];
  if (!fr || !ar || !en || !wp || !se || !gn) return { errors: ["未知の装備が含まれています"], totals: null };
  const auxDefs = b.aux.map((a) => AUX[a]).filter((d) => d != null);
  const weight =
    ar.weight + en.weight + wp.weight + se.weight + (genGiven ? gn.weight : 0) + auxDefs.reduce((s, d) => s + d.weight, 0);
  const cost =
    fr.cost + ar.cost + en.cost + wp.cost + se.cost + (genGiven ? gn.cost : 0) + auxDefs.reduce((s, d) => s + d.cost, 0);
  const power = wp.power_use + se.power_use + gn.power_use + auxDefs.reduce((s, d) => s + d.power_use, 0);
  const errors: string[] = [];
  if (weight > fr.capacity) errors.push(`重量超過: 合計${weight} > 耐荷重${fr.capacity}`);
  if (cost > BUDGET) errors.push(`予算超過: 合計${cost} > 予算${BUDGET}`);
  if (b.aux.length > fr.aux_slots) errors.push(`補助枠超過: ${b.aux.length}個 > 枠${fr.aux_slots}`);
  if (power > en.power_out) errors.push(`電力超過: 消費${power} > 出力${en.power_out}`);
  return {
    errors,
    totals: {
      weight,
      capacity: fr.capacity,
      cost,
      budget: BUDGET,
      aux_count: b.aux.length,
      aux_slots: fr.aux_slots,
      power_use: power,
      power_out: en.power_out,
    },
  };
}

export const MOVE_STYLES = ["orbit", "seesaw", "chase", "wall"] as const;
export const MOVE_STYLE_LABELS: Record<string, string> = {
  orbit: "orbit（周回）",
  seesaw: "seesaw（前後動）",
  chase: "chase（追跡）",
  wall: "wall（壁際）",
};

export const RULES = [
  { id: "1v1", label: "1対1", note: "VMエンジン対応" },
  { id: "2v2", label: "2対2（チーム戦・FFあり・総コスト制）", note: "VMエンジン未実装（サーバー版ルール）" },
  { id: "royale", label: "バトルロイヤル", note: "VMエンジン未実装（サーバー版ルール）" },
] as const;

/* ================= マップ（エンジン 0.6.0 / engine/maps/*.json） =================
   サーバー側 server/src/catalog.ts と同じ定義。募集時の選択肢はルールで絞る。 */

export type BattleMap = Battle["map"];
export type MapObstacle = BattleMap["obstacles"][number];

export interface MapDef {
  id: string;
  name: string;
  version: number;
  rules: string[];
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

/** 指定ルールで選べるマップだけを返す（1v1用マップは 1v1 のときだけ）。 */
export function mapsForRule(rule: string): MapDef[] {
  return MAPS.filter((m) => m.rules.includes(rule));
}

export function findMap(id: string): MapDef | undefined {
  return MAPS.find((m) => m.id === id);
}

/** マップIDから表示名を引く。未知のIDはIDそのもの、null は既定マップ（オープン）。 */
export function mapDisplayName(id: string | null | undefined): string {
  if (!id) return findMap(DEFAULT_MAP_ID)?.name ?? DEFAULT_MAP_ID;
  return findMap(id)?.name ?? id;
}

/** map 情報が無い旧形式の対戦・リプレイ用の既定マップ（遮蔽なし）。 */
export function defaultBattleMap(): BattleMap {
  const def = findMap(DEFAULT_MAP_ID);
  return {
    id: DEFAULT_MAP_ID,
    version: def?.version ?? 1,
    sha256: null,
    obstacles: def ? def.obstacles.map((o) => ({ ...o, blocks: { ...o.blocks } })) : [],
  };
}

export function buildSummary(b: BuildSel): string {
  return `${b.frame} / ${b.armor}（${b.armor_distribution}）/ ${b.engine} / ${b.weapon} / ${b.sensor}${b.aux.length ? ` / ${b.aux.join("・")}` : ""}`;
}
