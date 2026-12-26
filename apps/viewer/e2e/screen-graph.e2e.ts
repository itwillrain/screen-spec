import { parseYaml } from "@screen-spec/core";
import { expect, test } from "@playwright/test";

for (const width of [320, 375, 1280]) {
  test("画面間遷移をキーボードでたどり、戻ると契機に復帰 " + width, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.goto("/");
    await page.getByRole("button", { name: /画面間遷移・図/ }).press("Enter");
    const list = page.getByRole("list", { name: "画面間遷移の一覧" });
    const target = list.getByRole("button", { name: "Role一覧画面から openRole で Role詳細画面へ" });
    await expect(target).toBeVisible();
    await expect(page.getByText(/遷移情報未取得.*CSV取り込み/)).toBeVisible();
    const graph = page.getByRole("img", { name: "画面間遷移図" });
    await expect(graph.locator("g.edgeLabel")).toContainText(["openRole"]);
    await expect(graph.locator(".node")).not.toContainText(["CSV取り込み"]);
    if (width < 400) await expect(page.getByText(/図は左右にスクロール/)).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    await target.focus();
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/screen=role-detail/);
    await page.goBack();
    await expect(target).toBeFocused();
    const back = list.getByRole("button", { name: "Role詳細画面から back で Role一覧画面へ" });
    await back.focus();
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/screen=role-list/);
    await page.goBack();
    await expect(back).toBeFocused();
  });
}

test("DSL索引の同一始終点の2契機、明示0件、未取得、参照先不明を区別", async ({ page }) => {
  await page.route("**/dsl/first.json", async (route) => {
    const json = await (await route.fetch()).json();
    json.items[0].transitions = [
      { key: "first", to: "yabane-weekly", trigger: "apply" },
      { key: "second", to: "yabane-weekly", trigger: "retry" },
      { key: "third", to: "missing", trigger: "cancelMissing" },
    ];
    json.items[1].transitions = [];
    await route.fulfill({ json });
  });
  await page.goto("/");
  await page.getByRole("button", { name: /画面間遷移・図/ }).press("Enter");
  const graph = page.getByRole("img", { name: "画面間遷移図" });
  for (const label of ["apply", "retry", "cancelMissing"]) {
    await expect(graph.locator("g.edgeLabel").filter({ hasText: new RegExp("^" + label + "$") })).toHaveCount(
      1,
    );
  }
  await expect(page.getByText(/遷移先なし.*週別アサイン/)).toBeVisible();
  await expect(page.getByText(/遷移情報未取得.*2名/)).toBeVisible();
  await expect(page.getByText("参照先不明（missing）")).toBeVisible();
  await expect(
    page.getByRole("button", { name: /CSV取り込みから (apply|retry) で 週別アサインへ/ }),
  ).toHaveCount(2);
});

test("図の読込失敗時も一覧から移動できる", async ({ page }) => {
  await page.route("**/mermaid.core-*.js", (route) => route.abort());
  await page.goto("/");
  await page.getByRole("button", { name: /画面間遷移・図/ }).press("Enter");
  await expect(page.getByText(/画面遷移図の描画に失敗/)).toBeVisible();
  await page.getByRole("button", { name: "Role一覧画面から openRole で Role詳細画面へ" }).click();
  await expect(page).toHaveURL(/screen=role-detail/);
});

test("画面定義と図・一覧の始点、契機、行先が重複数まで一致する", async ({ page, request }) => {
  const paths: string[] = await (await request.get("/specs/manifest.json")).json();
  type Definition = {
    id: string;
    name: string;
    transitions?: Record<string, { to: string; trigger?: string }>;
  };
  const definitions = await Promise.all(
    paths.map(async (path) => {
      const text = await (await request.get("/specs/" + path)).text();
      return (parseYaml(text) as { screen: Definition }).screen;
    }),
  );
  const ids = new Map(definitions.map((s) => [s.name, s.id]));
  const expected = definitions
    .flatMap((s) =>
      Object.entries(s.transitions ?? {}).map(([key, t]) => [s.id, t.trigger || key, t.to].join("/")),
    )
    .sort();
  await page.goto("/");
  await page.getByRole("button", { name: /画面間遷移・図/ }).press("Enter");
  const graph = page.getByRole("img", { name: "画面間遷移図" });
  await expect(graph).toBeVisible();
  const readGraph = async () => {
    // Mermaid embeds the source and target node keys in each edge ID.
    const edges = await graph.evaluate((svg) =>
      Array.from(svg.querySelectorAll("path.flowchart-link"), (edge) => {
        const key = edge.getAttribute("data-id")!;
        const [, from, to] = key.split("_");
        const name = (id: string) => svg.querySelector('g.node[id*="-flowchart-' + id + '-"]')!.textContent!;
        const trigger = svg.querySelector('g.edgeLabel [data-id="' + key + '"]')!.textContent!;
        return [name(from), trigger, name(to)];
      }),
    );
    return edges.map(([from, trigger, to]) => [ids.get(from), trigger, ids.get(to)].join("/")).sort();
  };
  const readList = () =>
    page
      .locator(".graph-routes li")
      .evaluateAll((rows) =>
        rows
          .map((row) =>
            [
              row.getAttribute("data-from"),
              row.querySelector("code")!.textContent,
              row.getAttribute("data-to"),
            ].join("/"),
          )
          .sort(),
      );
  expect(await readGraph()).toEqual(expected);
  expect(await readList()).toEqual(expected);

  await page.route("**/dsl/first.json", async (route) => {
    const json = await (await route.fetch()).json();
    const role = json.items.find((item: Definition) => item.id === "role-list");
    const edge = role.transitions.find((t: { trigger: string }) => t.trigger === "openRole");
    expect(edge.to).toBe("role-detail");
    edge.to = "user-list";
    await route.fulfill({ json });
  });
  await page.reload();
  await page.getByRole("button", { name: /画面間遷移・図/ }).press("Enter");
  await expect(graph).toBeVisible();
  const changed = expected
    .map((row) => (row === "role-list/openRole/role-detail" ? "role-list/openRole/user-list" : row))
    .sort();
  expect(changed).not.toEqual(expected);
  expect(await readGraph()).toEqual(changed);
  expect(await readList()).toEqual(changed);
});
