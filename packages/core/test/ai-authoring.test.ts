import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";
import { resolveDocument, validateDocument } from "../src/node.js";
import { prepareOperation, type EvaluationScreen } from "../src/evaluate.js";
import { diagnoseBranches } from "../src/branch-diagnostics.js";
import { verifyOperationUnavailable } from "../src/invariant.js";

const root = new URL("../../../experiments/m33-5/", import.meta.url);
const file = fileURLToPath(new URL("share.screen.yaml", root));
const domain = (name: string): unknown => JSON.parse(readFileSync(new URL(name, root), "utf8"));

// Expectations are fixed before authoring. No values are derived from the screen.
const denied = { kind: "denied", reason: "enabled" } as const;
const cases = [
  ["pending", false, denied],
  ["pending", true, denied],
  ["returned", false, denied],
  ["returned", true, denied],
  ["approved", false, { kind: "selected", branch: "internal", to: "confirmInternal" }],
  ["approved", true, { kind: "selected", branch: "external", to: "confirmExternal" }],
] as const;

it("日程案の共有は承認済みだけを許可し、社内と社外の確認先を取り違えない", async () => {
  const validation = await validateDocument(file);
  expect(validation.issues).toEqual([]);
  expect(validation.warnings).toEqual([]);
  const { screen } = (await resolveDocument(file)) as { screen: EvaluationScreen };
  expect(screen.events?.share?.target).toBe("shareButton");
  expect(screen.fields?.shareButton?.eventId).toBe("share");
  const operation = prepareOperation(screen, "share", "shareButton");
  for (const [approval, external, expected] of cases) {
    const input = { state: "review", fields: { approval, external } };
    expect.soft(operation.evaluate(input), JSON.stringify(input)).toEqual(expected);
  }
  const report = diagnoseBranches(screen, "share", domain("all.json"));
  expect
    .soft(report)
    .toMatchObject({
      exhaustive: true,
      evaluatedInputs: 6,
      counts: { selected: 2, denied: 4, noMatch: 0, inconclusive: 0 },
    });
  expect.soft(verifyOperationUnavailable(screen, "share", domain("forbidden.json"))).toMatchObject({
    status: "verified",
    exhaustive: true,
    evaluatedInputs: 4,
    counts: { allowed: 0, denied: 4, inconclusive: 0 },
  });
});
