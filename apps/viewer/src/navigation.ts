// Only an opaque entry ID goes into history. Keep viewport positions in this tab.
const visits = new Map<string, ReturnType<typeof capture>>();
let current = "";
let sequence = 0;
const entryId = () => performance.timeOrigin + "-" + ++sequence;
let restoring = false;
const scrollAreas =
  ".table-scroll, .field-review-main, .design-reference, .field-detail, .tabs, .sidebar, .sidebar-content";
const controls = "a, button, summary, input, select, textarea, [tabindex]";

interface FieldFilters {
  filter: string;
  typeFilter: string;
  eventFilter: string;
  conditionFilter: boolean;
  diagnosticFilter: boolean;
}
let filters: FieldFilters | undefined;
export function trackFilters(value: FieldFilters) {
  filters = value;
  return () => {
    filters = undefined;
  };
}
export function restoredFilters(): FieldFilters | undefined {
  return visits.get(current)?.filters;
}

function capture() {
  const active = document.activeElement;
  let focus = "";
  let child = -1;
  if (active instanceof HTMLElement) {
    if (active.id) focus = "#" + CSS.escape(active.id);
    else {
      const attributes = ["data-screen-element", "data-api-binding", "data-event-id", "data-nav-id"];
      const anchor = active.closest(attributes.map((name) => "[" + name + "]").join(","));
      const name = attributes.find((key) => anchor?.hasAttribute(key));
      if (anchor && name) {
        focus = "[" + name + '="' + CSS.escape(anchor.getAttribute(name)!) + '"]';
        if (active !== anchor) child = Array.from(anchor.querySelectorAll(controls)).indexOf(active);
      }
    }
  }
  const offsets = Array.from(
    document.querySelectorAll(scrollAreas),
    (element) => [element.scrollLeft, element.scrollTop] as const,
  );
  return { filters, focus, child, offsets, x: window.scrollX, y: window.scrollY };
}

function remember() {
  if (!current || restoring) return;
  visits.set(current, capture());
  if (visits.size > 100) {
    const oldest = visits.keys().next().value!;
    visits.delete(oldest);
    fromReview.delete(oldest);
  }
}

const fromReview = new Set<string>();
export function closeReviewField() {
  if (!fromReview.has(current)) return false;
  history.back();
  return true;
}
export function pushLocation(url: URL, reviewField = false) {
  if (url.href === location.href) return;
  remember();
  restoring = false;
  current = entryId();
  if (reviewField) fromReview.add(current);
  history.pushState({ viewer: current }, "", url);
}

const screenChange = "screen-spec:navigate";
export function navigateScreen(path: string, reviewField = false) {
  const url = new URL(path, location.href);
  pushLocation(url, reviewField);
  window.dispatchEvent(new Event(screenChange));
  if (reviewField) return;
  requestAnimationFrame(() => {
    document.getElementById("main-content")?.focus({ preventScroll: true });
    window.scrollTo(0, 0);
  });
}

export function isRestoring() {
  return restoring;
}

export function installNavigation(onPop: () => void) {
  const previous = history.scrollRestoration;
  history.scrollRestoration = "manual";
  current = history.state?.viewer ?? entryId();
  history.replaceState({ ...history.state, viewer: current }, "");
  const pop = () => {
    // A DSL source dialog adds only a hash to the same Viewer visit.
    // Let the native dialog restore focus when that fragment closes.
    if (history.state?.viewer === current) return;
    remember();
    current = history.state?.viewer ?? entryId();
    const entry = current;
    const saved = visits.get(entry);
    restoring = !!saved;
    onPop();
    if (!saved) return;
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        if (entry !== current) return;
        restoring = false;
        const anchor = saved.focus ? document.querySelector<HTMLElement>(saved.focus) : null;
        const target =
          saved.child < 0 ? anchor : anchor?.querySelectorAll<HTMLElement>(controls)[saved.child];
        target?.focus({ preventScroll: true });
        if (!target?.matches(":focus"))
          document.getElementById("main-content")?.focus({ preventScroll: true });
        document.querySelectorAll(scrollAreas).forEach((element, i) => {
          const offset = saved.offsets[i];
          if (offset) element.scrollTo(offset[0], offset[1]);
        });
        window.scrollTo(saved.x, saved.y);
      }),
    );
  };
  window.addEventListener(screenChange, onPop);
  window.addEventListener("popstate", pop);
  return () => {
    window.removeEventListener(screenChange, onPop);
    window.removeEventListener("popstate", pop);
    history.scrollRestoration = previous;
  };
}
