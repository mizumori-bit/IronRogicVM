// 起こし用シグナルファイルと tick 取り込みファイルのための特権関数。
// 通常のアクションはファイルへ触れないので、ファイル操作はここに閉じ込める。
// - ironrogic-signal.txt: ロビー（miyuzemei-norobi）の home-signal.txt と同じ仕組み。
//   サーバーが Space のディレクトリ（app.db のある場所）に未処理依頼の有無を書き出し、
//   VM 側の signalwaiter がその変化を見張って Muse を起こす。
// - tick-import.json: VM 側が tick ログ（ticksCompact 等）を置くファイル。
//   beginBattleFromFile が読み取り、取り込み成功後にリネームして再利用を防ぐ。
//   パスはこの2ファイルに固定し、任意パスの読み書きはしない。

import { readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { definePrivilegedContracts, definePrivilegedHandlers, z } from "@hatch/space-sdk";

export const privileged = definePrivilegedContracts({
  writeSignal: {
    request: z.object({
      spaceDir: z.string(),
      value: z.enum(["firing", "idle"]),
    }),
    response: z.object({ ok: z.boolean() }),
    capabilities: ["filesystem.write"],
    timeoutMs: 10000,
  },
  // tick-import.json の本文を読む。reason: missing=ファイルが無い /
  // read_error=読み取り失敗（権限など）。どちらも ok=false。
  readTickImport: {
    request: z.object({
      spaceDir: z.string(),
    }),
    response: z.object({
      ok: z.boolean(),
      text: z.string().nullable(),
      reason: z.enum(["missing", "read_error"]).nullable(),
    }),
    capabilities: ["filesystem.read"],
    timeoutMs: 30000,
  },
  // 取り込み済みの tick-import.json を tick-import.used.json へリネームし、
  // 次の対戦で古い tick が再利用されるのを防ぐ。失敗しても ok=false を返すだけ。
  consumeTickImport: {
    request: z.object({
      spaceDir: z.string(),
    }),
    response: z.object({ ok: z.boolean() }),
    capabilities: ["filesystem.write"],
    timeoutMs: 10000,
  },
});

export const privilegedHandlers = definePrivilegedHandlers(privileged, {
  async writeSignal(args) {
    const target = join(args.spaceDir, "ironrogic-signal.txt");
    // 既に正しい値なら書き直さない（ファイルが無ければ作る）。
    // 正は常にファイル自体（DB に「前回書いた値」の控えを持たない：ロビーの障害事例）。
    try {
      const current = await readFile(target, "utf8");
      if (current === args.value) return { ok: true };
    } catch {
      // まだ無いので、下で作る
    }
    // signalwaiter が読みかけの半端な値を見ないよう、一時ファイルに書いてから差し替える。
    // 中身は firing / idle の1語だけ（改行なし）。
    const tmp = `${target}.tmp`;
    await writeFile(tmp, args.value, "utf8");
    await rename(tmp, target);
    return { ok: true };
  },
  async readTickImport(args) {
    const target = join(args.spaceDir, "tick-import.json");
    try {
      const text = await readFile(target, "utf8");
      return { ok: true, text, reason: null };
    } catch (e) {
      const code = (e as { code?: unknown })?.code;
      return {
        ok: false,
        text: null,
        reason: code === "ENOENT" ? ("missing" as const) : ("read_error" as const),
      };
    }
  },
  async consumeTickImport(args) {
    const target = join(args.spaceDir, "tick-import.json");
    try {
      await rename(target, join(args.spaceDir, "tick-import.used.json"));
      return { ok: true };
    } catch {
      return { ok: false };
    }
  },
});
