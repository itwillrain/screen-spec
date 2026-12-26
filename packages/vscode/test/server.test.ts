import { dir as editorDir } from "./analyzer.js";
import { randomUUID } from "node:crypto";
import { execFileSync, spawn } from "node:child_process";
import { writeFileSync, rmSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";
import { build } from "esbuild";
import {
  createProtocolConnection,
  StreamMessageReader,
  StreamMessageWriter,
  InitializeRequest,
  DidOpenTextDocumentNotification,
  DidCloseTextDocumentNotification,
  CompletionRequest,
  DefinitionRequest,
  PublishDiagnosticsNotification,
  DidChangeTextDocumentNotification,
  type PublishDiagnosticsParams,
} from "vscode-languageserver/node.js";
import { TextDocument } from "vscode-languageserver-textdocument";

it.each(["vim-lsp", "standard"])(
  "stdio %s で補完・診断・未保存の参照先を共有する",
  { timeout: 15000 },
  async (name) => {
    const root = new URL("../../../", import.meta.url);
    const result = await build({
      entryPoints: [fileURLToPath(new URL("../src/server.ts", import.meta.url))],
      bundle: true,
      platform: "node",
      write: false,
    });

    const file = editorDir + "dist/test-" + randomUUID() + ".cjs";
    writeFileSync(file, result.outputFiles[0].contents);
    const settings = JSON.parse(
      execFileSync(
        process.execPath,
        [fileURLToPath(new URL("experiments/admin-migration/editor.mjs", root))],
        { encoding: "utf8" },
      ),
    ) as { effects: Record<string, string>; openapi: Record<string, string> };
    const proc = spawn(process.execPath, [file, "--stdio"], {
      stdio: ["pipe", "pipe", "inherit"],
      env: {
        ...process.env,
        SCREEN_SPEC_EFFECTS: JSON.stringify(settings.effects),
        SCREEN_SPEC_OPENAPI: JSON.stringify({ ...settings.openapi, Store: "examples/openapi/users.yaml" }),
      },
    });
    const client = createProtocolConnection(
      new StreamMessageReader(proc.stdout),
      new StreamMessageWriter(proc.stdin),
      console,
    );
    const sent: PublishDiagnosticsParams[] = [];
    client.onNotification(PublishDiagnosticsNotification.type, (p) => sent.push(p));
    client.listen();
    try {
      const init = await client.sendRequest(InitializeRequest.type, {
        clientInfo: { name },
        processId: null,
        rootUri: root.href,
        capabilities: {},
      });
      expect(init.capabilities.definitionProvider).toBe(true);
      const uri = new URL("Shop.screen", root).href;
      const prefix = 'screen Shop "店" { state { initial ready, done } button next "🛒購入" -> ';
      const text =
        prefix + "checkout draft { agreed bool = false } action checkout: ready -> done require agreed }";
      const column = (value: string) => (name === "vim-lsp" ? Array.from(value).length : value.length);
      const dslPos = { textDocument: { uri }, position: { line: 0, character: column(prefix) } };
      await client.sendNotification(DidOpenTextDocumentNotification.type, {
        textDocument: { uri, text, languageId: "screen-spec", version: 1 },
      });
      expect(await client.sendRequest(CompletionRequest.type, dslPos)).toMatchObject([{ label: "checkout" }]);
      expect(await client.sendRequest(DefinitionRequest.type, dslPos)).toMatchObject({
        uri,
        range: { start: { line: 0, character: column(text.slice(0, text.lastIndexOf("checkout"))) } },
      });
      for (const key of ["done", "ready", "agreed"]) {
        const at = {
          textDocument: { uri },
          position: { line: 0, character: column(text.slice(0, text.lastIndexOf(key))) },
        };
        const result = await client.sendRequest(CompletionRequest.type, at);
        if (key !== "agreed") expect(result).toMatchObject([{ label: "ready" }, { label: "done" }]);
        else expect(result).toContainEqual(expect.objectContaining({ label: key }));
        expect(await client.sendRequest(DefinitionRequest.type, at)).toMatchObject({
          uri,
          range: { start: { line: 0, character: column(text.slice(0, text.indexOf(key))) } },
        });
      }
      await client.sendNotification(DidChangeTextDocumentNotification.type, {
        textDocument: { uri, version: 2 },
        contentChanges: [{ text: text.replace("checkout", "checout") }],
      });
      await expect
        .poll(() => sent.find((p) => p.uri === uri && p.version === 2)?.diagnostics)
        .toMatchObject([{ code: "action", range: { start: dslPos.position } }]);
      const api = new URL("examples/openapi/users.yaml", root).href;
      const contract = '{"openapi":"3.1.0","paths":{"/🛒":{"get":{"operationId":"quote"}}}}';
      const caller = new URL("Cart.screen", root).href;
      const call = 'screen Cart "🛒" { action buy: ready { call Store.quote() {';
      for (const [key, body, languageId] of [
        [api, contract, "json"],
        [caller, call, "screen-spec"],
      ]) {
        await client.sendNotification(DidOpenTextDocumentNotification.type, {
          textDocument: { uri: key, text: body, languageId, version: 1 },
        });
      }
      const request = {
        textDocument: { uri: caller },
        position: { line: 0, character: column(call.split("quote")[0]) },
      };
      expect(await client.sendRequest(DefinitionRequest.type, request)).toMatchObject({
        uri: api,
        range: { start: { line: 0, character: column(contract.split("quote")[0]) } },
      });
      await client.sendNotification(DidChangeTextDocumentNotification.type, {
        textDocument: { uri: api, version: 2 },
        contentChanges: [{ text: contract.replace("quote", "removed") }],
      });
      expect(await client.sendRequest(DefinitionRequest.type, request)).toBeNull();
      await client.sendNotification(DidCloseTextDocumentNotification.type, { textDocument: { uri: api } });
      const disk = readFileSync(new URL(api), "utf8");
      await client.sendNotification(DidChangeTextDocumentNotification.type, {
        textDocument: { uri: caller, version: 2 },
        contentChanges: [{ text: call.replace("quote", "updateUserById") }],
      });
      expect(await client.sendRequest(DefinitionRequest.type, request)).toMatchObject({
        uri: api,
        range: {
          start: TextDocument.create(api, "yaml", 1, disk).positionAt(disk.indexOf("updateUserById")),
        },
      });
      for (const [sample, token, code] of [
        ["weekly", "editable inPeriod", "unknown-name"],
        ["exchange", "copy count", "unknown-field"],
      ]) {
        const path = new URL("examples/yabane/" + sample + ".screen", root);
        const valid = readFileSync(path, "utf8").replace(/\r?\n/g, "\r\n");
        const broken = valid.replace(token, token.split(" ")[0] + " missingField");
        const doc = TextDocument.create(path.href, "screen-spec", 1, broken);
        await client.sendNotification(DidOpenTextDocumentNotification.type, {
          textDocument: { uri: path.href, text: broken, languageId: doc.languageId, version: 1 },
        });
        const diagnostics = (version: number) =>
          sent.find((p) => p.uri === path.href && p.version === version)?.diagnostics;
        await expect
          .poll(() => diagnostics(1))
          .toMatchObject([{ code, range: { start: doc.positionAt(broken.indexOf("missingField")) } }]);
        await client.sendNotification(DidChangeTextDocumentNotification.type, {
          textDocument: { uri: path.href, version: 2 },
          contentChanges: [{ text: valid }],
        });
        await expect.poll(() => diagnostics(2)).toEqual([]);
      }
      for (const [sample, prefix, field, declaration, code] of [
        ["weekly", "bind cell.", "override", "override: percent", "not-draft"],
        ["exchange", "importCsv.received.", "count", "count = 0", "unknown-received"],
      ]) {
        const path = new URL("examples/yabane/screens/" + sample + ".screen", root);
        const textDocument = { uri: path.href };
        const valid = readFileSync(path, "utf8").replace(/\r?\n/g, "\r\n");
        const broken = valid.replace(prefix + field, prefix + "missingField");
        const doc = TextDocument.create(path.href, "screen-spec", 1, broken);
        const position = doc.positionAt(broken.indexOf("missingField"));
        const query = { textDocument, position };
        const diagnostics = (version: number) =>
          sent.find((p) => p.uri === path.href && p.version === version)?.diagnostics;
        await client.sendNotification(DidOpenTextDocumentNotification.type, {
          textDocument: { ...textDocument, text: broken, languageId: doc.languageId, version: 1 },
        });
        await expect.poll(() => diagnostics(1)).toMatchObject([{ code, range: { start: position } }]);
        expect(await client.sendRequest(CompletionRequest.type, query)).toContainEqual(
          expect.objectContaining({ label: field }),
        );
        expect(await client.sendRequest(DefinitionRequest.type, query)).toBeNull();
        await client.sendNotification(DidChangeTextDocumentNotification.type, {
          textDocument: { ...textDocument, version: 2 },
          contentChanges: [{ text: valid }],
        });
        await expect.poll(() => diagnostics(2)).toEqual([]);
        expect(await client.sendRequest(DefinitionRequest.type, query)).toMatchObject({
          uri: path.href,
          range: { start: doc.positionAt(valid.indexOf(declaration)) },
        });
      }
      for (const [sample, action] of [
        ["audit/log", "search"],
        ["permissions/role-list", "search"],
        ["permissions/role-detail", "showUsers"],
        ["notifications/list", "changePage"],
        ["notifications/detail", "archive"],
        ["notifications/edit", "save"],
        ["users/list", "changePageSize"],
        ["users/edit", "submit"],
      ]) {
        const path = new URL("examples/pages/" + sample + ".screen", root);
        const valid = readFileSync(path, "utf8").replace(/\r?\n/g, "\r\n");
        const doc = TextDocument.create(path.href, "screen-spec", 1, valid);
        const start = valid.indexOf("-> " + action) + 3;
        expect(start).toBeGreaterThan(2);
        const position = doc.positionAt(start);
        const query = { textDocument: { uri: path.href }, position };
        const broken = valid.slice(0, start) + "missingAction" + valid.slice(start + action.length);
        const diagnostics = (version: number) =>
          sent.find((p) => p.uri === path.href && p.version === version)?.diagnostics;
        await client.sendNotification(DidOpenTextDocumentNotification.type, {
          textDocument: { uri: path.href, text: broken, languageId: doc.languageId, version: 1 },
        });
        await expect
          .poll(() => diagnostics(1))
          .toMatchObject([{ code: "action", range: { start: position } }]);
        await client.sendNotification(DidChangeTextDocumentNotification.type, {
          textDocument: { uri: path.href, version: 2 },
          contentChanges: [{ text: valid }],
        });
        await expect.poll(() => diagnostics(2)).toEqual([]);
        expect(await client.sendRequest(DefinitionRequest.type, query)).toMatchObject({
          uri: path.href,
          range: { start: doc.positionAt(valid.indexOf("action " + action) + 7) },
        });
        for (const match of valid.matchAll(/call (\w+)\.(\w+)\(/g)) {
          const [, service, op] = match;
          const url = new URL(settings.openapi[service], root);
          const source = readFileSync(url, "utf8");
          const offset = source.indexOf("operationId: " + op);
          expect(offset).toBeGreaterThan(-1);
          const target = TextDocument.create(url.href, "yaml", 1, source);
          expect(
            await client.sendRequest(DefinitionRequest.type, {
              ...query,
              position: doc.positionAt(match.index + 6 + service.length),
            }),
          ).toMatchObject({ uri: url.href, range: { start: target.positionAt(offset + 13) } });
        }
        await client.sendNotification(DidCloseTextDocumentNotification.type, {
          textDocument: query.textDocument,
        });
      }
      if (name === "vim-lsp") return;
      async function open(path: string, transform = (s: string) => s) {
        const uri = new URL(path, root);
        const text = transform(readFileSync(uri, "utf8"));
        const doc = TextDocument.create(uri.href, "yaml", 1, text);
        await client.sendNotification(DidOpenTextDocumentNotification.type, {
          textDocument: { uri: uri.href, text, version: 1, languageId: "yaml" },
        });
        return {
          textDocument: { uri: uri.href },
          text,
          at: (needle: string) => doc.positionAt(text.indexOf(needle)),
        };
      }
      const form = await open(
        "packages/vscode/test/fixtures/form.screen.yaml",
        (s) => "# 保存📅\r\n" + s.replaceAll("\n", "\r\n").replace("eventId: saveForm", "eventId: badEvent"),
      );
      const pos = { textDocument: form.textDocument, position: form.at("badEvent") };
      expect(await client.sendRequest(CompletionRequest.type, pos)).toEqual([
        expect.objectContaining({ label: "saveForm" }),
      ]);
      await expect
        .poll(() =>
          sent
            .at(-1)
            ?.diagnostics.some(
              (d) => d.range.start.line === pos.position.line && d.message.includes("badEvent"),
            ),
        )
        .toBe(true);
      await client.sendNotification(DidChangeTextDocumentNotification.type, {
        textDocument: { ...form.textDocument, version: 2 },
        contentChanges: [{ text: form.text.replace("badEvent", "saveForm") }],
      });
      await expect.poll(() => sent.at(-1)?.version).toBe(2);
      expect(sent.at(-1)?.diagnostics).toEqual([]);
      const edit = await open("packages/vscode/test/fixtures/reference.screen.yaml");
      const fields = await open("examples/components/fields.yaml", (s) => "\n\n" + s);
      expect(
        await client.sendRequest(DefinitionRequest.type, {
          textDocument: edit.textDocument,
          position: edit.at("EmailField"),
        }),
      ).toMatchObject({ ...fields.textDocument, range: { start: fields.at("EmailField") } });
      await expect.poll(() => sent.find((p) => p.uri === edit.textDocument.uri)?.diagnostics).toEqual([]);
      await client.sendNotification(DidChangeTextDocumentNotification.type, {
        textDocument: { ...fields.textDocument, version: 2 },
        contentChanges: [{ text: fields.text.replace("EmailField", "Removed") }],
      });
      await expect
        .poll(() => sent.some((p) => p.uri === edit.textDocument.uri && p.diagnostics.length > 0))
        .toBe(true);
      await client.sendNotification(DidChangeTextDocumentNotification.type, {
        textDocument: { ...fields.textDocument, version: 3 },
        contentChanges: [{ text: fields.text }],
      });
      await expect
        .poll(() => sent.filter((p) => p.uri === edit.textDocument.uri).at(-1)?.diagnostics)
        .toEqual([]);
      expect(sent.some((p) => p.uri === fields.textDocument.uri)).toBe(false);
    } finally {
      client.dispose();
      proc.kill();
      rmSync(file, { force: true });
    }
  },
);
