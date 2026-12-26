import { publishRoles } from "./publish-roles.mjs";
import { toViewerIr } from "@screen-spec/core/runtime";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { compile, prepareScreens } from "../experiments/dsl-review/compile.mjs";

// Public builds use only checked-in examples and built-in changes. Never read
// SCREEN_REVIEW_AFTER, which can point at private review material.
export function writeDslProject(out) {
  if (!process.env.SCREEN_CHECK) {
    const manifest = fileURLToPath(new URL("../../../crates/screen-model/Cargo.toml", import.meta.url));
    const result = spawnSync(
      "cargo",
      ["build", "--manifest-path", manifest, "--bin", "screen-check", "--locked", "--offline"],
      { stdio: "inherit" },
    );
    if (result.error) throw result.error;
    if (result.status !== 0) throw new Error("screen-check build failed");
  }
  const dir = mkdtempSync(resolve(tmpdir(), "viewer-dsl-"));
  try {
    const { csv, weekly } = prepareScreens(dir);
    const items = [];
    const screens = {};
    mkdirSync(out, { recursive: true });
    for (const [id, kind, example] of [
      ["yabane-exchange", "csv", csv],
      ["yabane-weekly", "weekly", weekly],
      ["yabane-matrix", "matrix", compile("examples/yabane/screens/matrix.screen", 1)],
    ]) {
      if (!example.ir) throw new Error(example.path + ": " + example.diagnostic.message);
      const item = { id, kind, title: example.ir.title };
      items.push({ ...item, fields: toViewerIr(example.ir).items.map((view) => view.id) });
      const screen = { ...item, ...example };
      if (items.length === 1) screens[id] = screen;
      else writeFileSync(resolve(out, id + ".json"), JSON.stringify(screen));
    }
    publishRoles(out, items);
    writeFileSync(resolve(out, "first.json"), JSON.stringify({ items, screens }));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
