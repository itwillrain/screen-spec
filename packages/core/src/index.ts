// ブラウザ安全な主エントリ（node:fs に依存しない）。
// Node 専用の fs ローダー・validateDocument は "@screen-spec/core/node" を参照。
export { parseSpec, parseYaml, stringifyYaml } from "./parse.js";
export { resolveRefs, findResidualRefs, RefError, type DocumentLoader } from "./resolve.js";
export { validateSpec, type ValidateResult, type ValidationIssue, type ValidationStage } from "./validate.js";
export {
  analyzeScreen,
  analyzeProject,
  analyzeTestData,
  type Diagnostic,
  type DiagnosticSeverity,
  type ProjectScreen,
  type ProjectTestData,
} from "./analyze.js";
export {
  checkApiBinding,
  type ApiContractScreen,
  type ApiContractIssue,
  findOperation,
  hasResponsePath,
  type OpenApiOperation,
  type OpenApiParameter,
} from "./openapi.js";
export {
  buildComponentUsageGraph,
  type ComponentDefinition,
  type ComponentImpact,
  type ComponentKind,
  type ComponentUsage,
  type ComponentUsageGraph,
  type ComponentUsageLocation,
  type ProjectSpecDocument,
} from "./component-usage.js";
export {
  VALIDATION_RULES,
  isKnownRule,
  type ValidationRuleSpec,
  type RuleValueKind,
} from "./validation-rules.js";
export {
  generateTestItems,
  testItemsToMarkdown,
  testItemsToCsv,
  type TestItem,
  type TestCategory,
} from "./testgen.js";
export {
  parseTemplate,
  templateRefs,
  parseCondition,
  type ParsedTemplate,
  type ExprPart,
  type RefExpr,
  type LiteralExpr,
  type ParsedCondition,
  type ConditionNode,
  type Comparison,
  type CompareOp,
  type CondOperand,
} from "./expr.js";
export { diagnoseBranches, type BranchDiagnostic, type BranchDiagnostics } from "./branch-diagnostics.js";
export type { EvaluationInput, EvaluationScreen } from "./evaluate.js";

export {
  verifyOperationUnavailable,
  type InvariantVerification,
  type OperationCounterexample,
} from "./invariant.js";

export {
  calculateBranchCoverage,
  type BranchCoverage,
  type CoveredBranch,
  type FixtureCoverage,
} from "./branch-coverage.js";

export { checkValue, type ScreenValue, type ValueContract, type ValueSource } from "./screen-value.js";

export {
  prepareTransition,
  type TransitionMessage,
  type TransitionRule,
  type TransitionResult,
  type EffectRequest,
} from "./transition.js";

export {
  prepareSequenceSearch,
  type TransitionCase,
  type SequenceReport,
  type SequenceStep,
} from "./sequence.js";

export { generateScreenModule } from "./generate-screen.js";

export {
  compareSpecifications,
  type ImpactCase,
  type SpecificationImpact,
  type SpecificationRevision,
} from "./impact.js";

export {
  branchCandidates,
  counterexampleCandidate,
  generateReplayTests,
  type ReplayCase,
} from "./generate-replay.js";

export { compareIr, verifyIr, type IrObservation, type IrPlan, type IrStep } from "./verify-ir.js";
