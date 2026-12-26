// ブラウザ内で spec を解決して表示用ビューモデルを組み立てる。
// core はブラウザ安全なエントリ（parse / resolveRefs / validateSpec）だけを使う。
import {
  parseSpec,
  parseYaml,
  resolveRefs,
  validateSpec,
  findOperation,
  hasResponsePath,
  generateTestItems,
  type DocumentLoader,
  type OpenApiOperation,
  type TestItem,
  type ProjectTestData,
  type ComponentUsageGraph,
  buildComponentUsageGraph,
} from "@screen-spec/core";

interface FieldValidationView {
  value?: unknown;
  rule: string;
  message?: string;
}

interface FieldOptionView {
  value: unknown;
  label: string;
}

export interface DiagnosticView {
  severity: "error" | "warning";
  stage: string;
  path: string;
  message: string;
}

export interface FieldView {
  key: string;
  label: string;
  text?: string;
  eventId?: string;
  type: string;
  required: boolean;
  width?: string;
  visibleWhen?: string;
  enabledWhen?: string;
  default?: unknown;
  placeholder?: string;
  binding?: {
    options?: {
      source: string;
      valuePath: string;
      labelPath: string;
      apiBinding?: string;
      responsePath?: string;
      pathStatus?: "valid" | "invalid" | "unverifiable";
    };
    loading?: { source: string };
  };
  design?: DesignView;
  validations: FieldValidationView[];
  options: FieldOptionView[];
  /** フィールド自体が $ref 由来なら、その参照文字列 */
  origin?: string;
}

interface LayoutItemView {
  kind: "field" | "component";
  key: string;
}

interface LayoutSectionView {
  id?: string;
  title?: string;
  region?: string;
  columns: number;
  items: LayoutItemView[];
  fieldKeys: string[];
}

interface LayoutView {
  sections: LayoutSectionView[];
}

interface StateNode {
  key: string;
  name?: string;
  initial: boolean;
}

interface StateEdge {
  from: string;
  to: string;
  label?: string;
}

export interface StateMachineView {
  states: StateNode[];
  edges: StateEdge[];
}

interface ExpectedMessageView {
  kind: string;
  text?: string;
  key?: string;
}

interface FieldExpectationView {
  field: string;
  value?: unknown;
  expression?: string;
  visible?: boolean;
  enabled?: boolean;
}

export interface ExpectationView {
  state?: string;
  navigate?: string;
  message?: ExpectedMessageView;
  fields: FieldExpectationView[];
}

export interface EventOutcomeView {
  to?: string;
  navigate?: string;
  expects?: ExpectationView;
}

interface ErrorCaseView extends EventOutcomeView {
  status?: number;
  code?: string;
}

export interface EventBranchView extends EventOutcomeView {
  id: string;
  when?: string;
  otherwise: boolean;
  apiCall?: string;
  onSuccess?: EventOutcomeView;
  onError?: EventOutcomeView & { cases: ErrorCaseView[] };
}

interface EventContextView {
  name: string;
  type: string;
  description?: string;
}

export interface EventView {
  key: string;
  trigger?: string;
  target?: string;
  context: EventContextView[];
  from?: string;
  to?: string;
  apiCall?: string;
  expects?: ExpectationView;
  onSuccess?: EventOutcomeView;
  onError?: EventOutcomeView & { cases: ErrorCaseView[] };
  branches: EventBranchView[];
}

interface ScreenDataView {
  key: string;
  description?: string;
  producers: Array<{
    apiBinding: string;
    responsePath: string;
    pathStatus?: "valid" | "invalid" | "unverifiable";
  }>;
}

export interface ApiBindingView {
  key: string;
  operationId: string;
  specRef: string;
  requestMappings: Array<{ scope: string; key: string; expr: string }>;
  responseMappings: Array<{
    target: string;
    expr: string;
    pathStatus?: "valid" | "invalid" | "unverifiable";
  }>;
  /** specRef を解決した絶対 URL（Redoc/Swagger UI 連携用） */
  specUrl?: string;
  /** specRef を解決して得た実 operation（見つかれば） */
  operation?: OpenApiOperation;
}

interface TransitionView {
  key: string;
  to: string;
  trigger?: string;
}

interface DesignRegionView {
  x: number;
  y: number;
  width: number;
  height: number;
}

interface DesignMappingView {
  target: string;
  regions: DesignRegionView[];
}

interface DesignImageView {
  url: string;
  caption?: string;
  mappings: DesignMappingView[];
}

interface DesignView {
  figma?: string;
  images: DesignImageView[];
  links: Array<{ label?: string; url: string }>;
}

interface ParamView {
  name: string;
  type?: string;
  required?: boolean;
  default?: unknown;
  description?: string;
  enum?: unknown[];
}

interface ParamsView {
  path: ParamView[];
  query: ParamView[];
}

interface RoleAccessView {
  role: string;
  screenView?: boolean;
  /** フィールドキー→{view,edit}（"*" 既定を含む） */
  fields: Record<string, { view?: boolean; edit?: boolean }>;
  /** イベントキー→{execute}（"*" 既定を含む） */
  events: Record<string, { execute?: boolean }>;
}

export interface AccessControlView {
  roles: RoleAccessView[];
}

export interface UIInstanceView {
  key: string;
  componentId?: string;
  componentRef?: string;
  bindings: Array<{ target: string; source?: string; value?: unknown }>;
  events: Array<{ fieldEvent: string; screenEvent: string }>;
  visibleWhen?: string;
}

export interface ScreenView {
  id: string;
  name: string;
  group?: string;
  description?: string;
  route?: string;
  params?: ParamsView;
  accessControl?: AccessControlView;
  fields: FieldView[];
  uiInstances: UIInstanceView[];
  layout?: LayoutView;
  design?: DesignView;
  stateMachine?: StateMachineView;
  events: EventView[];
  apiBindings: ApiBindingView[];
  screenData: ScreenDataView[];
  transitions: TransitionView[];
  testItems: TestItem[];
  warnings: string[];
  diagnostics: DiagnosticView[];
  valid: boolean;
  issueCount: number;
  sourceUri: string;
  /** エントリ spec の原文（Raw YAML 表示用） */
  rawText: string;
  /** 横断解析（analyzeProject）用の解決済み screen オブジェクト */
  resolvedScreen: unknown;
  /** 概要画面の横断解析へ渡す、読み込み済みtestData文書群。 */
  projectTestData: ProjectTestData[];
  componentGraph: ComponentUsageGraph;
}

interface RawField {
  $ref?: string;
  label?: string;
  text?: string;
  eventId?: string;
  eventContext?: Record<string, { type?: string; description?: string }>;
  type?: string;
  required?: boolean;
  width?: string;
  visibleWhen?: string;
  enabledWhen?: string;
  default?: unknown;
  placeholder?: string;
  design?: RawDesign;
  validations?: Array<{ rule?: string; value?: unknown; message?: string }>;
  options?: Array<{ value?: unknown; label?: string }>;
}

interface RawLayout {
  sections?: Array<{
    id?: string;
    title?: string;
    region?: string;
    columns?: number;
    fields?: string[];
    items?: Array<{ field?: string; component?: string }>;
  }>;
}

interface RawUIInstance {
  component?: { $ref?: string; name?: string; fields?: Record<string, RawField> };
  bindings?: Record<string, { source?: string; value?: unknown }>;
  events?: Record<string, string>;
  visibleWhen?: string;
}

interface RawState {
  name?: string;
  initial?: boolean;
}

interface RawEvent {
  from?: string;
  to?: string;
  trigger?: string | { component?: string; event?: string };
  target?: string;
  action?: { apiCall?: string };
  expects?: RawExpectation;
  onSuccess?: RawEventOutcome;
  onError?: RawEventOutcome & { cases?: RawErrorCase[] };
  branches?: RawEventBranch[];
}

interface RawExpectedMessage {
  kind?: string;
  text?: string;
  key?: string;
}

interface RawFieldExpectation {
  value?: unknown;
  expression?: string;
  visible?: boolean;
  enabled?: boolean;
}

interface RawExpectation {
  state?: string;
  navigate?: string;
  message?: RawExpectedMessage;
  fields?: Record<string, RawFieldExpectation>;
}

interface RawEventOutcome {
  to?: string;
  navigate?: string;
  expects?: RawExpectation;
}

interface RawEventBranch extends RawEventOutcome {
  id?: string;
  when?: string;
  otherwise?: boolean;
  action?: { apiCall?: string };
  onSuccess?: RawEventOutcome;
  onError?: RawEventOutcome & { cases?: RawErrorCase[] };
}

interface RawErrorCase extends RawEventOutcome {
  when?: { status?: number; code?: string };
}

interface RawApiBinding {
  openapi?: { operationId?: string; specRef?: string };
  request?: Record<string, Record<string, string>>;
  response?: { mapping?: Record<string, string> };
}

interface RawFieldBinding {
  options?: { source?: string; item?: { value?: string; label?: string } };
  loading?: { source?: string };
}

interface RawTransition {
  to?: string;
  trigger?: string;
}

interface RawDesign {
  figma?: string;
  images?: Array<{
    url?: string;
    caption?: string;
    mappings?: Array<{
      target?: string;
      regions?: Array<{ x?: number; y?: number; width?: number; height?: number }>;
    }>;
  }>;
  links?: Array<{ label?: string; url?: string }>;
}

interface RawParam {
  type?: string;
  required?: boolean;
  default?: unknown;
  description?: string;
  enum?: unknown[];
}

interface RawParams {
  path?: Record<string, RawParam>;
  query?: Record<string, RawParam>;
}

function buildParams(params: RawParams | undefined): ParamsView | undefined {
  if (!params) return undefined;
  const toList = (m: Record<string, RawParam> | undefined): ParamView[] =>
    Object.entries(m ?? {}).map(([name, p]) => ({
      name,
      type: p.type,
      required: p.required,
      default: p.default,
      description: p.description,
      enum: p.enum,
    }));
  const path = toList(params.path);
  const query = toList(params.query);
  if (path.length === 0 && query.length === 0) return undefined;
  return { path, query };
}

interface SpecDoc {
  screen?: {
    id?: string;
    name?: string;
    group?: string;
    description?: string;
    route?: string;
    design?: RawDesign;
    layout?: RawLayout;
    params?: RawParams;
    accessControl?: {
      roles?: Record<
        string,
        {
          screen?: { view?: boolean };
          fields?: Record<string, { view?: boolean; edit?: boolean }>;
          events?: Record<string, { execute?: boolean }>;
        }
      >;
    };
    fields?: Record<string, RawField>;
    ui?: Record<string, RawUIInstance>;
    data?: Record<string, { description?: string; schema?: unknown }>;
    fieldBindings?: Record<string, RawFieldBinding>;
    states?: Record<string, RawState>;
    events?: Record<string, RawEvent>;
    apiBindings?: Record<string, RawApiBinding>;
    transitions?: Record<string, RawTransition>;
  };
  testData?: {
    screen?: string;
    fixtures?: unknown[];
  };
}

function buildAccessControl(screen: SpecDoc["screen"]): AccessControlView | undefined {
  const roles = screen?.accessControl?.roles;
  if (!roles || Object.keys(roles).length === 0) return undefined;
  return {
    roles: Object.entries(roles).map(([role, ac]) => ({
      role,
      screenView: ac.screen?.view,
      fields: ac.fields ?? {},
      events: ac.events ?? {},
    })),
  };
}

function buildApiBindings(screen: SpecDoc["screen"]): ApiBindingView[] {
  const bindings = screen?.apiBindings;
  if (!bindings) return [];
  return Object.entries(bindings).map(([key, b]) => {
    const requestMappings: ApiBindingView["requestMappings"] = [];
    for (const scope of ["path", "query", "body"] as const) {
      const entries = b.request?.[scope];
      if (entries) {
        for (const [k, expr] of Object.entries(entries)) {
          requestMappings.push({ scope, key: k, expr: String(expr) });
        }
      }
    }
    const responseMappings = Object.entries(b.response?.mapping ?? {}).map(([target, expr]) => ({
      target,
      expr: String(expr),
    }));
    return {
      key,
      operationId: String(b.openapi?.operationId ?? ""),
      specRef: String(b.openapi?.specRef ?? ""),
      requestMappings,
      responseMappings,
    };
  });
}

function buildLayout(layout: RawLayout | undefined): LayoutView | undefined {
  const sections = layout?.sections;
  if (!Array.isArray(sections) || sections.length === 0) return undefined;
  return {
    sections: sections.map((sec) => ({
      id: sec.id,
      title: sec.title,
      region: sec.region,
      columns: typeof sec.columns === "number" && sec.columns >= 1 ? sec.columns : 1,
      items: Array.isArray(sec.items)
        ? sec.items
            .map((item): LayoutItemView | undefined =>
              item.field
                ? { kind: "field", key: item.field }
                : item.component
                  ? { kind: "component", key: item.component }
                  : undefined,
            )
            .filter((item): item is LayoutItemView => item !== undefined)
        : (sec.fields ?? []).map((key): LayoutItemView => ({ kind: "field", key: String(key) })),
      fieldKeys: Array.isArray(sec.items)
        ? sec.items.flatMap((item) => (item.field ? [item.field] : []))
        : Array.isArray(sec.fields)
          ? sec.fields.map(String)
          : [],
    })),
  };
}

function buildDesign(design: RawDesign | undefined): DesignView | undefined {
  if (!design) return undefined;
  const images = (design.images ?? [])
    .filter((i) => typeof i.url === "string")
    .map((i) => ({
      url: String(i.url),
      caption: i.caption,
      mappings: (i.mappings ?? [])
        .filter((mapping) => typeof mapping.target === "string")
        .map((mapping) => ({
          target: String(mapping.target),
          regions: (mapping.regions ?? [])
            .filter((region) =>
              [region.x, region.y, region.width, region.height].every((value) => typeof value === "number"),
            )
            .map((region) => ({ x: region.x!, y: region.y!, width: region.width!, height: region.height! })),
        })),
    }));
  const links = (design.links ?? [])
    .filter((l) => typeof l.url === "string")
    .map((l) => ({ label: l.label, url: String(l.url) }));
  if (!design.figma && images.length === 0 && links.length === 0) return undefined;
  return { figma: design.figma, images, links };
}

function eventTriggerLabel(trigger: RawEvent["trigger"]): string | undefined {
  if (typeof trigger === "string") return trigger;
  if (trigger?.component && trigger.event) return `${trigger.component}.${trigger.event}`;
  return undefined;
}

function buildStateMachine(screen: SpecDoc["screen"]): StateMachineView | undefined {
  const states = screen?.states;
  if (!states || Object.keys(states).length === 0) return undefined;

  const nodes: StateNode[] = Object.entries(states).map(([key, v]) => ({
    key,
    name: v?.name,
    initial: v?.initial === true,
  }));

  const edges: StateEdge[] = [];
  for (const [key, ev] of Object.entries(screen?.events ?? {})) {
    const trigger = eventTriggerLabel(ev.trigger);
    if (ev.from && ev.to)
      edges.push({ from: ev.from, to: ev.to, label: trigger ? `${key} (${trigger})` : key });
    for (const branch of ev.branches ?? []) {
      if (!ev.from || !branch.to) continue;
      const condition = branch.otherwise === true ? "otherwise" : (branch.when ?? "?");
      edges.push({
        from: ev.from,
        to: branch.to,
        label: key + "/" + (branch.id ?? "?") + " (" + condition + ")",
      });
      if (branch.onSuccess?.to)
        edges.push({ from: branch.to, to: branch.onSuccess.to, label: (branch.id ?? "?") + ".onSuccess" });
      if (branch.onError?.to)
        edges.push({ from: branch.to, to: branch.onError.to, label: (branch.id ?? "?") + ".onError" });
      for (const errorCase of branch.onError?.cases ?? []) {
        if (errorCase.to)
          edges.push({ from: branch.to, to: errorCase.to, label: (branch.id ?? "?") + ".onError" });
      }
    }
    if (ev.to && ev.onSuccess?.to) edges.push({ from: ev.to, to: ev.onSuccess.to, label: "onSuccess" });
    if (ev.to && ev.onError?.to) edges.push({ from: ev.to, to: ev.onError.to, label: "onError" });
    for (const errorCase of ev.onError?.cases ?? []) {
      if (!ev.to || !errorCase.to) continue;
      const conditions = [
        errorCase.when?.status !== undefined ? String(errorCase.when.status) : undefined,
        errorCase.when?.code,
      ].filter(Boolean);
      edges.push({ from: ev.to, to: errorCase.to, label: `onError ${conditions.join(" / ")}` });
    }
  }
  return { states: nodes, edges };
}

function buildExpectation(raw: RawExpectation | undefined): ExpectationView | undefined {
  if (!raw) return undefined;
  const message = raw.message?.kind
    ? { kind: raw.message.kind, text: raw.message.text, key: raw.message.key }
    : undefined;
  const fields = Object.entries(raw.fields ?? {}).map(([field, expected]) => ({ field, ...expected }));
  return { state: raw.state, navigate: raw.navigate, message, fields };
}

function buildOutcome(raw: RawEventOutcome | undefined): EventOutcomeView | undefined {
  if (!raw) return undefined;
  return { to: raw.to, navigate: raw.navigate, expects: buildExpectation(raw.expects) };
}

function buildErrorOutcome(
  raw: (RawEventOutcome & { cases?: RawErrorCase[] }) | undefined,
): (EventOutcomeView & { cases: ErrorCaseView[] }) | undefined {
  if (!raw) return undefined;
  return {
    ...buildOutcome(raw),
    cases: (raw.cases ?? []).map((errorCase) => ({
      ...buildOutcome(errorCase),
      status: errorCase.when?.status,
      code: errorCase.when?.code,
    })),
  };
}

function buildEventContext(screen: SpecDoc["screen"], event: RawEvent): EventContextView[] {
  let fields: RawField[] = [];
  if (event.target) {
    const field = screen?.fields?.[event.target];
    if (field) fields = [field];
  } else if (typeof event.trigger === "object" && event.trigger.component && event.trigger.event) {
    const component = screen?.ui?.[event.trigger.component]?.component;
    fields = Object.values(component?.fields ?? {}).filter(
      (field) => field.eventId === (typeof event.trigger === "object" ? event.trigger.event : undefined),
    );
  }
  const context = new Map<string, EventContextView>();
  for (const field of fields)
    for (const [name, value] of Object.entries(field.eventContext ?? {}))
      context.set(name, { name, type: value.type ?? "unknown", description: value.description });
  return [...context.values()];
}

function buildEvents(screen: SpecDoc["screen"]): EventView[] {
  return Object.entries(screen?.events ?? {}).map(([key, event]) => ({
    key,
    context: buildEventContext(screen, event),
    trigger: eventTriggerLabel(event.trigger),
    target: event.target,
    from: event.from,
    to: event.to,
    apiCall: event.action?.apiCall,
    expects: buildExpectation(event.expects),
    onSuccess: buildOutcome(event.onSuccess),
    onError: buildErrorOutcome(event.onError),
    branches: (event.branches ?? []).map((branch, index) => ({
      id: branch.id ?? String(index + 1),
      when: branch.when,
      otherwise: branch.otherwise === true,
      to: branch.to,
      navigate: branch.navigate,
      apiCall: branch.action?.apiCall,
      expects: buildExpectation(branch.expects),
      onSuccess: buildOutcome(branch.onSuccess),
      onError: buildErrorOutcome(branch.onError),
    })),
  }));
}

/**
 * entryUri から spec を取得し、$ref 解決＋検証してビューモデルを返す。
 * @param entryUri エントリ spec の絶対 URL
 * @param load URI からテキストを取得するローダー（ブラウザは fetch）
 */
export async function buildScreenView(
  entryUri: string,
  load: DocumentLoader,
  testDataDocuments: Array<{ document: SpecDoc; source?: string }> = [],
): Promise<ScreenView> {
  const rawText = await load(entryUri);
  return buildParsedView(entryUri, load, testDataDocuments, rawText, parseSpec(rawText, entryUri) as SpecDoc);
}

async function buildParsedView(
  entryUri: string,
  load: DocumentLoader,
  testDataDocuments: Array<{ document: SpecDoc; source?: string }>,
  rawText: string,
  raw: SpecDoc,
): Promise<ScreenView> {
  const result = await validateSpec(rawText, entryUri, load);
  // 不正な画面でも表示できるよう、解決に失敗したら未解決の raw にフォールバックする。
  let resolved: SpecDoc = raw;
  try {
    resolved = (await resolveRefs(raw, entryUri, load)) as SpecDoc;
  } catch {
    resolved = raw;
  }

  // apiBindings の specRef を解決して実 operation を紐付ける。
  const apiBindings = buildApiBindings(resolved.screen);
  const openapiCache = new Map<string, unknown>();
  for (const b of apiBindings) {
    if (!b.specRef || !b.operationId) continue;
    try {
      const url = new URL(b.specRef, entryUri).href;
      b.specUrl = url;
      if (!openapiCache.has(url)) openapiCache.set(url, parseYaml(await load(url)));
      const openapi = openapiCache.get(url);
      b.operation = findOperation(openapi, b.operationId);
      for (const mapping of b.responseMappings) {
        const exists = hasResponsePath(openapi, b.operationId, mapping.expr);
        mapping.pathStatus = exists === true ? "valid" : exists === false ? "invalid" : "unverifiable";
      }
    } catch {
      // 取得/解決に失敗しても表示は継続（検証側で warning 済み）
    }
  }

  const screenData: ScreenDataView[] = Object.entries(resolved.screen?.data ?? {}).map(([key, data]) => ({
    key,
    description: data.description,
    producers: apiBindings.flatMap((api) =>
      api.responseMappings
        .filter((mapping) => mapping.target === `data.${key}`)
        .map((mapping) => ({
          apiBinding: api.key,
          responsePath: mapping.expr,
          pathStatus: mapping.pathStatus,
        })),
    ),
  }));

  const rawFields = raw.screen?.fields ?? {};
  const resolvedFields = resolved.screen?.fields ?? {};

  // 記述順（YAML の挿入順）＝表示順（決定 #6）
  const fields: FieldView[] = Object.keys(resolvedFields).map((key) => {
    const rf = resolvedFields[key] as RawField;
    const rawField = rawFields[key] as RawField | undefined;
    const origin = rawField && typeof rawField.$ref === "string" ? rawField.$ref : undefined;
    const fieldBinding = resolved.screen?.fieldBindings?.[key];
    const optionsSource = fieldBinding?.options?.source;
    const dataTarget = optionsSource?.startsWith("data.") ? optionsSource : undefined;
    const producer = dataTarget
      ? apiBindings
          .flatMap((api) => api.responseMappings.map((mapping) => ({ api, mapping })))
          .find(({ mapping }) => mapping.target === dataTarget)
      : undefined;
    const binding = fieldBinding
      ? {
          options:
            fieldBinding.options && optionsSource
              ? {
                  source: optionsSource,
                  valuePath: String(fieldBinding.options.item?.value ?? ""),
                  labelPath: String(fieldBinding.options.item?.label ?? ""),
                  apiBinding: producer?.api.key,
                  responsePath: producer?.mapping.expr,
                  pathStatus: producer?.mapping.pathStatus,
                }
              : undefined,
          loading: fieldBinding.loading?.source ? { source: fieldBinding.loading.source } : undefined,
        }
      : undefined;
    const validations: FieldValidationView[] = (rf.validations ?? []).map((v) => ({
      rule: String(v.rule ?? ""),
      value: v.value,
      message: v.message,
    }));
    return {
      key,
      label: String(rf.label ?? ""),
      text: typeof rf.text === "string" ? rf.text : undefined,
      eventId: typeof rf.eventId === "string" ? rf.eventId : undefined,
      type: String(rf.type ?? ""),
      required: Boolean(rf.required),
      width: typeof rf.width === "string" ? rf.width : undefined,
      visibleWhen: typeof rf.visibleWhen === "string" ? rf.visibleWhen : undefined,
      enabledWhen: typeof rf.enabledWhen === "string" ? rf.enabledWhen : undefined,
      default: rf.default,
      placeholder: typeof rf.placeholder === "string" ? rf.placeholder : undefined,
      binding,
      design: buildDesign(rf.design),
      validations,
      options: (rf.options ?? []).map((option) => ({
        value: option.value,
        label: String(option.label ?? option.value ?? ""),
      })),
      origin,
    };
  });

  const matchingTestData = testDataDocuments
    .map(({ document }) => document.testData)
    .filter((testData) => testData?.screen === resolved.screen?.id);
  const fixtureIds = new Set<string>();
  const combinedFixtures = matchingTestData
    .flatMap((testData) => testData?.fixtures ?? [])
    .filter((fixture) => {
      const id =
        fixture !== null && typeof fixture === "object" ? (fixture as { id?: unknown }).id : undefined;
      if (typeof id !== "string") return true;
      if (fixtureIds.has(id)) return false;
      fixtureIds.add(id);
      return true;
    });
  const combinedTestData =
    matchingTestData.length > 0
      ? {
          screen: resolved.screen?.id,
          fixtures: combinedFixtures,
        }
      : undefined;

  return {
    id: String(resolved.screen?.id ?? ""),
    name: String(resolved.screen?.name ?? ""),
    group: resolved.screen?.group,
    description: resolved.screen?.description,
    route: resolved.screen?.route,
    params: buildParams(resolved.screen?.params),
    accessControl: buildAccessControl(resolved.screen),
    fields,
    uiInstances: Object.entries(raw.screen?.ui ?? {}).map(([key, instance]) => {
      const componentRef = instance.component?.$ref;
      let componentId: string | undefined;
      if (componentRef) {
        const target = new URL(componentRef, entryUri);
        componentId = `${target.href.split("#")[0]}${target.hash}`;
      }
      return {
        key,
        componentId,
        componentRef,
        bindings: Object.entries(instance.bindings ?? {}).map(([target, binding]) => ({
          target,
          source: binding.source,
          value: binding.value,
        })),
        events: Object.entries(instance.events ?? {}).map(([fieldEvent, screenEvent]) => ({
          fieldEvent,
          screenEvent,
        })),
        visibleWhen: instance.visibleWhen,
      };
    }),
    layout: buildLayout(resolved.screen?.layout),
    design: buildDesign(resolved.screen?.design),
    stateMachine: buildStateMachine(resolved.screen),
    events: buildEvents(resolved.screen),
    apiBindings,
    screenData,
    transitions: Object.entries(resolved.screen?.transitions ?? {}).map(([key, t]) => ({
      key,
      to: String(t.to ?? ""),
      trigger: t.trigger,
    })),
    testItems: generateTestItems(resolved.screen, combinedTestData),
    warnings: result.warnings.map((w) => w.message),
    diagnostics: [
      ...result.issues.map((issue) => ({ ...issue, severity: "error" as const })),
      ...result.warnings.map((issue) => ({ ...issue, severity: "warning" as const })),
    ],
    valid: result.valid,
    issueCount: result.issues.length,
    sourceUri: entryUri,
    rawText,
    resolvedScreen: resolved.screen,
    projectTestData: projectFixtures(testDataDocuments),
    componentGraph: { components: [], usages: [], impacts: [], instanceImpacts: [], diagnostics: [] },
  };
}

/**
 * マニフェスト（spec ファイル名の配列）を読み、全画面のビューモデルを構築する。
 * @param specsBaseUri specs ディレクトリの絶対 URL（末尾スラッシュ）
 */
export async function loadAllScreens(specsBaseUri: string, read: DocumentLoader): Promise<ScreenView[]> {
  return (await loadViewerProject(specsBaseUri, read)).screens;
}

// A DSL-only project still has test data, even with an empty YAML manifest.
export async function loadViewerProject(specsBaseUri: string, read: DocumentLoader) {
  // 参照解決、検証、一覧構築で同じスナップショットを使う。再読込時には共有しない。
  const documents = new Map<string, Promise<string>>();
  const load: DocumentLoader = (uri) => {
    const cached = documents.get(uri);
    if (cached) return cached;
    const pending = Promise.resolve(read(uri));
    documents.set(uri, pending);
    return pending;
  };
  const manifestText = await load(new URL("manifest.json", specsBaseUri).href);
  const files = JSON.parse(manifestText) as string[];
  if (
    !Array.isArray(files) ||
    files.some(
      (file) => typeof file !== "string" || !new URL(file, specsBaseUri).pathname.endsWith(".view.json"),
    )
  )
    throw Error("画面一覧には .view.json のみ指定できます");
  // Missing manifest is supported for older deployments. Once a file is
  // listed, report its failure without discarding unrelated fixture documents.
  const unreadable: string[] = [];
  let testDataFiles: string[] = [];
  try {
    const raw = await load(new URL("test-data-manifest.json", specsBaseUri).href);
    try {
      const list: unknown = JSON.parse(raw);
      if (Array.isArray(list) && list.every((path) => typeof path === "string")) testDataFiles = list;
      else unreadable.push("test-data-manifest.json");
    } catch {
      unreadable.push("test-data-manifest.json");
    }
  } catch {
    // Legacy deployments may omit the fixture manifest entirely.
  }
  const results = await Promise.allSettled(
    testDataFiles.map(async (source) => {
      const document = parseYaml(await load(new URL(source, specsBaseUri).href)) as SpecDoc;
      if (
        !document?.testData ||
        typeof document.testData.screen !== "string" ||
        !document.testData.screen.trim() ||
        !Array.isArray(document.testData.fixtures) ||
        !document.testData.fixtures.every(validFixture)
      )
        throw new Error(source);
      return { document, source };
    }),
  );
  const testDataDocuments: Array<{ document: SpecDoc; source: string }> = [];
  results.forEach((result, i) => {
    if (result.status === "fulfilled") testDataDocuments.push(result.value);
    else unreadable.push(testDataFiles[i]);
  });
  let componentFiles: string[] = [];
  try {
    componentFiles = JSON.parse(
      await load(new URL("component-manifest.json", specsBaseUri).href),
    ) as string[];
  } catch {
    // component manifest は後方互換のため任意。
  }
  // 共有定義は各画面の参照解決でも使う。同じ読込キャッシュを先に温める。
  const [componentDocuments, entries] = await Promise.all([
    Promise.all(
      componentFiles.map(async (file) => {
        const uri = new URL(file, specsBaseUri).href;
        return { uri, document: parseYaml(await load(uri)) };
      }),
    ),
    Promise.all(
      files.map(async (file) => {
        const uri = new URL(file, specsBaseUri).href;
        const rawText = await load(uri);
        const document = parseSpec(rawText, uri) as SpecDoc;
        // 全ファイルの取得を待たず、届いた画面から検証する。結果はmanifest順に揃う。
        const screen = await buildParsedView(uri, load, testDataDocuments, rawText, document);
        return { uri, document, screen };
      }),
    ),
  ]);
  const componentGraph = buildComponentUsageGraph([...entries, ...componentDocuments]);
  const screens = entries.map(({ screen }) => {
    screen.componentGraph = componentGraph;
    return screen;
  });
  return { screens, projectTestData: projectFixtures(testDataDocuments), componentGraph, unreadable };
}

/** ブラウザ向けの fetch ローダー。 */
export const fetchLoader: DocumentLoader = async (uri) => {
  const res = await fetch(uri);
  if (!res.ok) {
    throw new Error(`fetch ${uri} failed: ${res.status}`);
  }
  return res.text();
};

function projectFixtures(documents: Array<{ document: SpecDoc; source?: string }>): ProjectTestData[] {
  return documents
    .filter(({ document }) => document.testData !== undefined)
    .map(({ document, source }) => ({ testData: document.testData, source }));
}

function validFixture(value: unknown) {
  if (
    !value ||
    typeof value !== "object" ||
    !("id" in value) ||
    typeof value.id !== "string" ||
    !value.id.trim()
  )
    return false;
  if (!("expected" in value)) return true;
  const expected = value.expected;
  if (!expected || typeof expected !== "object" || Array.isArray(expected)) return false;
  return (
    !("fields" in expected) ||
    (expected.fields !== null && typeof expected.fields === "object" && !Array.isArray(expected.fields))
  );
}
