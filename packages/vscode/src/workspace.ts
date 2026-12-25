import { realpath, stat } from "node:fs/promises";
import { isAbsolute, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";

export async function workspaceFile(root: string, uri: string) {
  const url = new URL(uri);
  if (url.protocol !== "file:" || url.host || url.search || url.hash)
    throw new Error("ローカルファイルのみ参照できます");
  const path = fileURLToPath(url);
  const inside = (dir: string, file: string) => {
    const rel = relative(dir, file);
    if (isAbsolute(rel) || rel === ".." || rel.startsWith(".." + sep))
      throw new Error("ワークスペース外の参照です");
  };
  inside(root, path);
  const actual = await realpath(path);
  inside(await realpath(root), actual);
  if (!(await stat(actual)).isFile()) throw new Error("ファイルを指定してください");
  return actual;
}
