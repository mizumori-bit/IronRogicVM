import { integer, real, sqliteTable, text } from "drizzle-orm/sqlite-core";

export const profile = sqliteTable("profile", {
  id: integer("id").primaryKey(),
  name: text("name").notNull(),
  rating: real("rating").notNull(),
  wins: integer("wins").notNull().default(0),
  losses: integer("losses").notNull().default(0),
  draws: integer("draws").notNull().default(0),
});

export const loadout = sqliteTable("loadout", {
  id: integer("id").primaryKey(),
  buildJson: text("build_json").notNull(),
  ordersJson: text("orders_json").notNull(),
});

export const presets = sqliteTable("presets", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull(),
  buildJson: text("build_json").notNull(),
  ordersJson: text("orders_json").notNull(),
  createdAt: integer("created_at").notNull(),
});

export const session = sqliteTable("session", {
  id: integer("id").primaryKey(),
  state: text("state", {
    enum: ["lobby", "searching", "cancelling", "battle"],
  })
    .notNull()
    .default("lobby"),
  role: text("role"),
  rule: text("rule"),
  mapId: text("map_id"),
  rounds: integer("rounds"),
  desiredMin: real("desired_min"),
  desiredMax: real("desired_max"),
  note: text("note"),
  startedAt: integer("started_at"),
  battleJson: text("battle_json"),
});

export const requests = sqliteTable("requests", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  kind: text("kind", { enum: ["recruit", "cancel"] }).notNull(),
  payloadJson: text("payload_json").notNull(),
  status: text("status", { enum: ["pending", "done"] })
    .notNull()
    .default("pending"),
  createdAt: integer("created_at").notNull(),
  handledAt: integer("handled_at"),
});

export const replays = sqliteTable("replays", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  playedAt: integer("played_at").notNull(),
  opponentName: text("opponent_name").notNull(),
  opponentRating: real("opponent_rating"),
  myRatingAfter: real("my_rating_after"),
  result: text("result", { enum: ["win", "loss", "draw"] }).notNull(),
  roundsFor: integer("rounds_for").notNull(),
  roundsAgainst: integer("rounds_against").notNull(),
  scoreFor: real("score_for").notNull(),
  scoreAgainst: real("score_against").notNull(),
  seed: integer("seed"),
  rule: text("rule").notNull().default("1v1"),
  mapId: text("map_id"),
  mapJson: text("map_json"),
  logHash: text("log_hash"),
  myBuildJson: text("my_build_json").notNull(),
  oppBuildJson: text("opp_build_json"),
  roundsJson: text("rounds_json"),
  // tick ログ（tickFrameSchema 形式の JSON）。tick の無い旧リプレイは null。
  ticksJson: text("ticks_json"),
  tickStep: integer("tick_step"),
  arenaW: integer("arena_w"),
  arenaH: integer("arena_h"),
  tps: integer("tps"),
  myId: integer("my_id"),
});
