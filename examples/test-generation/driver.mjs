// Standalone demo application shared between the unit runner and the page.
// Neither the specification nor the reviewed observations are inputs.
function application({ initial, broken, browser }) {
  let state = initial.state;
  let pending;
  let candidate;
  let step = 0;
  function dispatch(action) {
    switch (action) {
      case "edit":
        if (initial.fields.role !== "viewer") state = "editing";
        break;
      case "read-A":
      case "refresh-B":
        pending = action === "read-A" ? "A" : "B";
        state = "reading";
        candidate = undefined;
        break;
      case "success-A":
      case "success-B": {
        const id = action === "success-A" ? "A" : "B";
        if (broken || pending === id) {
          candidate = id;
          state = "preview";
          pending = undefined;
        }
        break;
      }
      default:
        throw new Error("Unknown action " + action);
    }
    return [state, pending ?? candidate].filter(Boolean).join(":");
  }
  if (!browser) return dispatch;
  const output = document.createElement("output");
  output.dataset.testid = "observation";
  document.body.append(output);
  for (const action of ["edit", "read-A", "refresh-B", "success-A", "success-B"]) {
    const button = document.createElement("button");
    button.dataset.testid = action;
    button.textContent = action;
    button.onclick = () => {
      const value = dispatch(action);
      output.textContent = value;
      output.dataset.value = value;
      output.dataset.step = String(++step);
    };
    document.body.append(button);
  }
}
export function start(initial) {
  return application({ initial, broken: process.env.REPLAY_FAULT === "1", browser: false });
}
export async function mount(page, initial) {
  await page.setContent("<!doctype html><title>Replay</title><body></body>");
  await page.evaluate(application, { initial, broken: process.env.REPLAY_FAULT === "1", browser: true });
}
