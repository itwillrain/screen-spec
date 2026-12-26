// Test-only browser clients. They receive synthetic replies and never contact a server.
export function mountCheckout({ duplicate = false, item = { quantity: 2, limit: 3 }, requireRoute = true }) {
  const button = (name) => document.getElementById(name);
  let state = "ready",
    quote = null;
  const agree = button("CartBody.consent"),
    route = button("CartBody.route");
  const submit = button("Review.submit"),
    next = button("CartBody.next");
  const orders = button("orders");
  const quantity = button("CartBody.item.quantity");
  quantity.min = "1";
  quantity.max = String(item.limit);
  quantity.value = String(item.quantity);
  function paint() {
    next.disabled =
      state !== "ready" ||
      !quantity.checkValidity() ||
      !quote ||
      !agree.checked ||
      (requireRoute && !route.checked);
    submit.disabled = state !== "reviewing" && !(duplicate && state === "ordering");
    button("Review.back").disabled = state !== "reviewing";
    button("status").textContent = state;
  }
  function invalidate() {
    quote = null;
    agree.checked = false;
    paint();
  }
  button("CartBody.retry").onclick = invalidate;
  quantity.oninput = invalidate;
  agree.onchange = paint;
  route.onchange = paint;
  next.onclick = () => {
    state = "reviewing";
    paint();
  };
  button("Review.back").onclick = () => {
    state = "ready";
    paint();
  };
  submit.onclick = () => {
    orders.textContent = String(Number(orders.textContent) + 1);
    state = "ordering";
    paint();
  };
  window.receive = (response) => {
    if (state === "ordering") {
      if (response.kind === "success") state = "completed";
      else if (response.kind === "unknown") state = "checking";
      else {
        state = "ready";
        agree.checked = false;
        if (response.code === "PRICE_CHANGED") invalidate();
      }
    } else if (response.kind === "success") quote = response.result;
    paint();
  };
  paint();
}

export function mountAir({ forget }) {
  let level,
    seen = false;
  const confirm = document.getElementById("acknowledge");
  function paint() {
    confirm.hidden = level !== true || seen;
    document.getElementById("status").textContent =
      level === undefined ? "判定保留" : confirm.hidden ? "案内なし" : "換気";
  }
  document.getElementById("alert").onclick = () => {
    level = true;
    paint();
  };
  document.getElementById("normal").onclick = () => {
    level = false;
    seen = false;
    paint();
  };
  document.getElementById("missing").onclick = () => {
    level = undefined;
    if (forget) seen = false;
    paint();
  };
  confirm.onclick = () => {
    seen = true;
    paint();
  };
  paint();
}
