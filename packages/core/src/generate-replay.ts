import type { BranchCoverage } from "./branch-coverage.js";
import type { EvaluationInput } from "./evaluate.js";
import { isScalar } from "./input-domain.js";

/** Actions are stable driver IDs. A reviewer supplies one observation per action. */
export interface ReplayCase {
  id: string;
  initial: EvaluationInput;
  actions: readonly string[];
  expected?: readonly string[];
}

export function branchCandidates(coverage: BranchCoverage): ReplayCase[] {
  return coverage.branches.flatMap((branch) =>
    branch.status === "selectable" && !branch.covered && branch.missingExample
      ? [
          {
            id: coverage.eventId + "/" + branch.id,
            initial: branch.missingExample,
            actions: [coverage.eventId],
          },
        ]
      : [],
  );
}

export function counterexampleCandidate(
  id: string,
  initial: EvaluationInput,
  controls: readonly string[],
  trace: readonly number[],
): ReplayCase {
  if (!trace.length || new Set(trace).size !== trace.length)
    throw new Error("Expected distinct M25 action indices");
  const actions = Array.from(trace, (index) => {
    if (!Number.isSafeInteger(index) || index < 0 || index >= controls.length || !controls[index])
      throw new Error("Invalid M25 action index");
    return controls[index];
  });
  return { id, initial, actions };
}

function encode(example: ReplayCase) {
  const { id, initial, actions, expected } = example;
  if (!actions.length || !Array.from(actions).every((a) => typeof a === "string" && a.length > 0))
    throw new Error("Invalid actions: " + id);
  if (!Object.values(initial.fields).every(isScalar)) throw new Error("Expected scalar fields: " + id);
  if (expected === undefined) return;
  if (
    !Array.isArray(expected) ||
    expected.length !== actions.length ||
    !Array.from(expected).every((e) => typeof e === "string")
  )
    throw new Error("Expected one observation per action: " + id);
  // JSON.parse keeps keys like __proto__ as own data, not object initializer syntax.
  const { state, actor, fields, externalAvailability } = initial;
  return JSON.stringify(
    JSON.stringify({ initial: { state, actor, fields, externalAvailability }, actions, expected }),
  );
}

/** Emit standalone ESM suites for a sibling driver.mjs, without executing authored data. */
export function generateReplayTests(cases: readonly ReplayCase[]) {
  const ids = new Set<string>();
  const pending: string[] = [];
  const vitest = ['import {test,expect} from "vitest";'];
  const playwright = ['import {test,expect} from "@playwright/test";'];
  for (const example of cases) {
    const { id } = example;
    if (!id || ids.has(id)) throw new Error("Missing or duplicate replay ID: " + id);
    ids.add(id);
    const payload = encode(example);
    if (payload === undefined) {
      pending.push(id);
      const skip = "test.skip(" + JSON.stringify(id + " [missing expectation]") + ", async () => {});";
      vitest.push(skip);
      playwright.push(skip);
      continue;
    }
    const setup = "  const {initial,actions,expected}=JSON.parse(" + payload + ");";
    const title = JSON.stringify(id);
    vitest.push(
      "test(" + title + ", async () => {",
      setup,
      "  const dispatch=await start(initial);",
      "  for(const [i,action] of actions.entries()){",
      '    expect(await dispatch(action), "step "+(i+1)+" "+action).toBe(expected[i]);',
      "  }",
      "});",
    );
    playwright.push(
      "test(" + title + ", async ({page}) => {",
      setup,
      "  await mount(page,initial);",
      "  for(const [i,action] of actions.entries()){",
      "    await page.getByTestId(action).click();",
      '    const observation=page.getByTestId("observation");',
      '    await expect(observation).toHaveAttribute("data-step",String(i+1));',
      '    await expect(observation).toHaveAttribute("data-value",expected[i]);',
      "  }",
      "});",
    );
  }
  if (pending.length < cases.length) {
    vitest.splice(1, 0, 'import {start} from "./driver.mjs";');
    playwright.splice(1, 0, 'import {mount} from "./driver.mjs";');
  }
  return { vitest: vitest.join("\n") + "\n", playwright: playwright.join("\n") + "\n", pending };
}
