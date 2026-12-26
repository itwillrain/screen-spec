import { readFileSync } from "node:fs";

export function workload(extra) {
  const doc = JSON.parse(
    readFileSync(new URL("../packages/core/test/fixtures/exchange-v01.view.json", import.meta.url), "utf8"),
  );
  const { fields, events, layout } = doc.screen;
  for (let i = 1; i <= extra; i++) {
    const target = "applyButton" + i;
    const eventId = "apply" + i;
    fields[target] = { ...fields.applyButton, eventId };
    events[eventId] = { ...events.apply, target };
    layout.sections[0].fields.push(target);
  }
  return JSON.stringify(doc);
}

export function regression(before, after, floor) {
  return after >= before * 1.2 && after - before >= floor;
}
