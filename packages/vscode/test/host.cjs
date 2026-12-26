/* VS Code loads extension tests through CommonJS. */
/* oxlint-disable typescript/no-require-imports */
const assert = require("node:assert/strict");
const path = require("node:path");
const { setTimeout: delay } = require("node:timers/promises");
const vscode = require("vscode");

exports.run = async () => {
  const doc = await vscode.workspace.openTextDocument(
    path.resolve(__dirname, "../../../examples/yabane/screens/weekly.screen"),
  );
  assert.equal(doc.languageId, "screen-spec");
  const editor = await vscode.window.showTextDocument(doc);
  await vscode.extensions.getExtension("itwillrain.screen-spec-vscode").activate();
  const source = doc.getText();
  assert.ok(source.includes("bind cell.override"));
  const offset = source.indexOf("bind cell.override") + 10;
  const start = doc.positionAt(offset);
  async function replace(length, value) {
    assert.ok(
      await editor.edit((edit) =>
        edit.replace(new vscode.Range(start, doc.positionAt(offset + length)), value),
      ),
    );
  }
  async function waitFor(test) {
    for (let n = 0; n < 100; n++) {
      if (test(vscode.languages.getDiagnostics(doc.uri))) return;
      await delay(100);
    }
    assert.fail(JSON.stringify(vscode.languages.getDiagnostics(doc.uri)));
  }
  await replace(8, "wrong");
  await waitFor((ds) => ds.some((d) => d.code === "not-draft" && d.range.start.isEqual(start)));
  const list = await vscode.commands.executeCommand("vscode.executeCompletionItemProvider", doc.uri, start);
  assert.ok(list.items.some((i) => i.label === "override"));
  await replace(5, "override");
  await waitFor((ds) => ds.length === 0);
  const defs = await vscode.commands.executeCommand("vscode.executeDefinitionProvider", doc.uri, start);
  assert.ok(
    defs.some(
      (d) =>
        d.uri?.toString() === doc.uri.toString() &&
        doc.offsetAt(d.range.start) === source.indexOf("override: percent"),
    ),
  );
  console.log("VS Code Screen Spec OK");
  if (process.env.RUNNER_TEMP)
    require("node:fs").writeFileSync(
      path.join(process.env.RUNNER_TEMP, "editor-result"),
      "VS Code Screen Spec OK",
    );
};
