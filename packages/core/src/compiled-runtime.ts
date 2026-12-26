import { createCompositionRuntime, type CompositionIr } from "./composition-runtime.js";
import { bindArray } from "./array-runtime.js";
import { createIrRuntime, type ScreenIr } from "./ir-runtime.js";
import { createFlowRuntime, type FlowIr } from "./flow-runtime.js";

type RecordInput = Record<string, unknown>;
type ArrayIr = { format: "array-v1" };
/** One dispatch point for trusted compiler output. Each format keeps its own input shape. */
export function createCompiledRuntime(
  ir: CompositionIr,
  initial?: RecordInput,
): ReturnType<typeof createCompositionRuntime>;
export function createCompiledRuntime(
  ir: ScreenIr,
  initial?: RecordInput,
): ReturnType<typeof createIrRuntime>;
export function createCompiledRuntime(ir: FlowIr): ReturnType<typeof createFlowRuntime>;
export function createCompiledRuntime(
  ir: ArrayIr,
  initial: readonly RecordInput[],
): ReturnType<typeof bindArray>;
export function createCompiledRuntime(
  ir: ScreenIr | FlowIr | ArrayIr | CompositionIr,
  initial?: RecordInput | readonly RecordInput[],
) {
  if ("format" in ir) {
    if (ir.format === "composition-v1" && !Array.isArray(initial))
      return createCompositionRuntime(ir, initial as RecordInput | undefined);
    if (ir.format === "array-v1" && Array.isArray(initial)) return bindArray(ir, initial);
    if (ir.format === "flow-v1" && initial === undefined) return createFlowRuntime(ir);
  } else if (ir.version === 1 && !Array.isArray(initial))
    return createIrRuntime(ir, initial as RecordInput | undefined);
  throw new Error("Unsupported IR or initial data");
}
