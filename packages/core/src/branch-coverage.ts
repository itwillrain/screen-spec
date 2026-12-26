import { resolveOperation, type OperationScreen } from "./compiled-operation.js";
import { diagnoseBranches, type BranchDiagnostic, type BranchDiagnostics } from "./branch-diagnostics.js";
import { type EvaluationInput, type OperationResult } from "./evaluate.js";
import { isRecord, isScalar, readDomain } from "./input-domain.js";

export interface FixtureCoverage {
  fixtureId: string;
  input: EvaluationInput;
  result: OperationResult | { kind: "out-of-domain"; reference: string };
}

export interface CoveredBranch {
  id: string;
  status: BranchDiagnostic["status"];
  /** 分母に含まれる Branch で、Fixture が実際に選択したもの。 */
  covered: boolean;
  fixtureIds: string[];
  /** 未確認の Branch を選択した M8 の入力例。期待値ではない。 */
  missingExample?: EvaluationInput;
}

export interface BranchCoverage {
  eventId: string;
  coveredBranches: number;
  selectableBranches: number;
  /** 0〜1。分母ゼロなら null。 */
  ratio: number | null;
  /** 上限・判定不能のない定義域か。網羅率そのものとは別。 */
  domainComplete: boolean;
  diagnostics: BranchDiagnostics;
  counts: {
    selected: number;
    denied: number;
    noMatch: number;
    inconclusive: number;
    outOfDomain: number;
    outsideDiagnosed: number;
  };
  fixtures: FixtureCoverage[];
  branches: CoveredBranch[];
}

/** 明示された given 内のパスだけを読み、expected や任意のプロトタイプを参照しない。 */
function readGivenPath(given: unknown, path: readonly string[]): unknown {
  let value = given;
  for (const key of path) {
    if (typeof value !== "object" || value === null || !Object.hasOwn(value, key)) return undefined;
    value = (value as Record<string, unknown>)[key];
  }
  return value;
}

/** 検証・参照解決済み単一画面と、その画面の testData 文書本体から Branch Coverage を算出する。 */
export function calculateBranchCoverage(
  screen: OperationScreen & { id: string },
  eventId: string,
  rawConfig: unknown,
  testData: readonly unknown[],
): BranchCoverage {
  if (
    !isRecord(rawConfig) ||
    Object.keys(rawConfig).some((key) => key !== "domain" && key !== "fixtureFields")
  ) {
    throw new Error("Invalid Branch Coverage configuration");
  }
  const domain = readDomain(rawConfig.domain);
  if ("states" in screen && screen.states && !Object.hasOwn(screen.states, domain.state))
    throw new Error(`Unknown state "${domain.state}"`);
  const mapping = rawConfig.fixtureFields;
  if (!isRecord(mapping) || Object.keys(mapping).length !== domain.fields.length) {
    throw new Error("fixtureFields must map exactly the Input Domain fields");
  }
  // 候補集合と given のパスを一度準備する。Fixture の値から定義域を推定しない。
  const projections = domain.fields.map(([field, candidates]) => {
    const path = Object.hasOwn(mapping, field) ? mapping[field] : undefined;
    if (
      !Array.isArray(path) ||
      !path.length ||
      !Array.from(path).every((part) => typeof part === "string" && part.length > 0)
    ) {
      throw new Error(`Invalid fixtureFields.${field} path`);
    }
    return { field, path: path as string[], candidates: new Set<unknown>(candidates) };
  });
  const diagnostics = diagnoseBranches(screen, eventId, rawConfig.domain);
  const { operation } = resolveOperation(screen, eventId, domain);
  const selectable = new Set(
    diagnostics.branches.filter((branch) => branch.status === "selectable").map((branch) => branch.id),
  );
  const selected = new Map<string, Set<string>>();
  const counts: BranchCoverage["counts"] = {
    selected: 0,
    denied: 0,
    noMatch: 0,
    inconclusive: 0,
    outOfDomain: 0,
    outsideDiagnosed: 0,
  };
  const fixtures: FixtureCoverage[] = [];
  for (const document of testData) {
    if (!isRecord(document) || document.screen !== screen.id || !Array.isArray(document.fixtures)) {
      throw new Error(`Expected testData for Screen "${screen.id}"`);
    }
    for (const fixture of document.fixtures) {
      if (!isRecord(fixture) || typeof fixture.id !== "string" || !fixture.id)
        throw new Error("Invalid Fixture ID");
      const entries: Array<[string, unknown]> = [];
      let failure: FixtureCoverage["result"] | undefined;
      for (const { field, path, candidates } of projections) {
        const value = readGivenPath(fixture.given, path);
        if (value === undefined || !isScalar(value)) {
          failure ??= {
            kind: "inconclusive",
            reason: value === undefined ? "missing-input" : "type-mismatch",
            reference: `fields.${field}`,
          };
          continue;
        }
        entries.push([field, value]);
        if (!candidates.has(value)) failure ??= { kind: "out-of-domain", reference: `fields.${field}` };
      }
      const input: EvaluationInput = {
        state: domain.state,
        actor: domain.actor,
        externalAvailability: domain.externalAvailability,
        fields: Object.fromEntries(entries),
      };
      const result = failure ?? operation.evaluate(input);
      fixtures.push({ fixtureId: fixture.id, input, result });
      switch (result.kind) {
        case "selected": {
          counts.selected += 1;
          if (result.branch !== undefined && selectable.has(result.branch)) {
            const ids = selected.get(result.branch) ?? new Set<string>();
            ids.add(fixture.id);
            selected.set(result.branch, ids);
          } else counts.outsideDiagnosed += 1;
          break;
        }
        case "denied":
          counts.denied += 1;
          break;
        case "no-match":
          counts.noMatch += 1;
          break;
        case "inconclusive":
          counts.inconclusive += 1;
          break;
        case "out-of-domain":
          counts.outOfDomain += 1;
          break;
      }
    }
  }
  const branches: CoveredBranch[] = diagnostics.branches.map((branch) => ({
    id: branch.id,
    status: branch.status,
    covered: selected.has(branch.id),
    fixtureIds: [...(selected.get(branch.id) ?? [])],
    missingExample:
      branch.status === "selectable" && !selected.has(branch.id) ? branch.selectedExample : undefined,
  }));
  return {
    eventId,
    coveredBranches: selected.size,
    selectableBranches: selectable.size,
    ratio: selectable.size === 0 ? null : selected.size / selectable.size,
    domainComplete:
      diagnostics.exhaustive &&
      diagnostics.counts.inconclusive === 0 &&
      diagnostics.branches.every(
        (branch) => branch.status !== "inconclusive" && branch.unknownConditionCount === 0,
      ),
    diagnostics,
    counts,
    fixtures,
    branches,
  };
}
