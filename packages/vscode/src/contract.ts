import { isAbsolute, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { isMap, isScalar, parseDocument } from "yaml";

// Only inspect inline operations. Never expand aliases or follow $ref.
function operation(text: string, name: string) {
  if (text.length > 4 * 1024 * 1024) return;
  const doc = parseDocument(text, { schema: "core" });
  const paths = doc.get("paths");
  if (doc.errors.length || !String(doc.get("openapi")).startsWith("3.") || !isMap(paths)) return;
  let match;
  for (const path of paths.items) {
    if (!isScalar(path.key) || !String(path.key.value).startsWith("/") || !isMap(path.value)) continue;
    for (const method of ["get", "post", "put", "patch", "delete", "options", "head", "trace"]) {
      const id = path.value.getIn([method, "operationId"], true);
      if (!isScalar(id) || id.value !== name || !id.range) continue;
      if (match) return;
      const start = id.range[0] + Number(/["']/.test(text[id.range[0]]));
      if (text.slice(start, start + name.length) !== name) return;
      match = { start, end: start + name.length };
    }
  }
  return match;
}

export async function contractDefinition<D extends { getText(): string }>(
  call: string,
  root: string | undefined,
  load: (uri: string) => Promise<D>,
) {
  if (!root) return;
  try {
    const split = call.lastIndexOf(".");
    if (split < 1) return;
    const service = call.slice(0, split);
    const map: unknown = JSON.parse(process.env.SCREEN_SPEC_OPENAPI ?? "{}");
    if (!map || typeof map !== "object" || !Object.hasOwn(map, service)) return;
    const file = (map as Record<string, unknown>)[service];
    if (typeof file !== "string" || isAbsolute(file) || !/\.(?:ya?ml|json)$/i.test(file)) return;
    // Both clients check the workspace boundary (including symlinks) before reading.
    const doc = await load(pathToFileURL(resolve(root, file)).href);
    const span = operation(doc.getText(), call.slice(split + 1));
    if (span) return { doc, ...span };
  } catch {
    // Unavailable or malformed editor mapping / contract.
    return;
  }
}
