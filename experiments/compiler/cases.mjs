import assert from "node:assert/strict";

const good = `screen csv preview applied
field count number
field ready boolean
input apply preview -> applied when count != 0
input retry applied -> preview when ready == true`;
const expected = "apply 0 1 0 != n:0\nretry 1 0 1 == b:true\n";
export const cases = [
  [good, expected],
  [good.replace("count != 0", "count != false"), "E_TYPE:4"],
  [good.replace("ready == true", "ready == 1"), "E_TYPE:5"],
  [good.replace("-> applied", "-> missing"), "E_STATE:4"],
  [good.replace("when count", "when missing"), "E_FIELD:4"],
  [good.replace("input retry", "input apply"), "E_DUPLICATE:5"],
  [good.replace("field ready", "field count"), "E_DUPLICATE:3"],
  [good.replace("->", "=>"), "E_PARSE:4"],
  [good.replace("!= 0", "!= 0xFF"), "E_TYPE:4"],
  [good.replace("boolean", "object"), "E_PARSE:3"],
  [good.replace("preview applied", "preview preview"), "E_DUPLICATE:1"],
  ["", "E_PARSE:1"],
];
export function fixture(n) {
  const lines = ["screen scale editing applied"],
    ir = [];
  for (let i = 0; i < n; i++) {
    lines.push("field f" + i + " number");
    ir.push("e" + i + " 0 1 " + i + " != n:0\n");
  }
  for (let i = 0; i < n; i++) lines.push("input e" + i + " editing -> applied when f" + i + " != 0");
  return [lines.join("\n"), ir.join("")];
}
export function verify(compile) {
  for (const [source, want] of [...cases, fixture(300), fixture(54000)]) assert.equal(compile(source), want);
}
