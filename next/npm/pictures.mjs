export function pending(d) {
  const seen = new Set(),
    out = [];
  for (const p of d.pages || []) {
    if (p.check) out.push("画像の差替を確認");
    if (!Object.keys(p.boxes).length) out.push("枠のない画像があります");
    for (const [id, [x, y, w, h]] of Object.entries(p.boxes)) {
      if (
        seen.has(id) ||
        !d.fields.some((f) => f[0] === id) ||
        x < 0 ||
        y < 0 ||
        w <= 0 ||
        h <= 0 ||
        x + w > p.w ||
        y + h > p.h
      )
        out.push(id + " の枠を修正");
      seen.add(id);
    }
  }
  const missing = d.fields.filter(([id, name]) => !seen.has(id) || d.names?.[id] !== name);
  if (missing.length) out.push("未対応・名称変更 " + missing.length + "件（" + missing[0][0] + " ほか）");
  if (!d.pages?.length) out.push("画面デザイン画像を登録");
  return [...new Set(out)];
}
export function store(key, value) {
  if (
    document.querySelector("meta[name=sqlite],meta[name=files]") ||
    document.querySelector("meta[name=workspace]").content === "team"
  ) {
    return import("./session.mjs").then(({ request }) =>
      value
        ? request("images", { key, value }, "PUT")
        : request("images?key=" + encodeURIComponent(key)).then((x) => x.value),
    );
  }
  return new Promise((ok, no) => {
    const req = indexedDB.open(
      "screen-spec-images-" + document.querySelector("meta[name=workspace]").content,
      1,
    );
    req.onupgradeneeded = () => req.result.createObjectStore("png");
    req.onerror = () => no(req.error);
    req.onsuccess = () => {
      const db = req.result,
        tx = db.transaction("png", value ? "readwrite" : "readonly"),
        s = tx.objectStore("png");
      const r = value ? s.add(value, key) : s.get(key);
      tx.oncomplete = () => {
        db.close();
        r.result ? ok(r.result) : no(Error("画像なし"));
      };
      tx.onabort = () => {
        db.close();
        no(tx.error);
      };
    };
  });
}
export async function source(key) {
  if (key.startsWith("customer-")) return "./images/" + key + ".png";
  return store(key);
}
export async function images(d) {
  return Promise.all(
    (d.pages || []).map(async (p) => {
      let src = await source(p.key);
      if (src.startsWith("./")) {
        const r = await fetch(src);
        if (!r.ok) throw Error();
        const file = await r.blob();
        src = await new Promise((ok, no) => {
          const f = new FileReader();
          f.onload = () => ok(f.result);
          f.onerror = no;
          f.readAsDataURL(file);
        });
      }
      const im = new Image();
      im.src = src;
      await im.decode();
      if (im.naturalWidth !== p.w || im.naturalHeight !== p.h) throw Error();
      return src;
    }),
  );
}
export async function freeze(d) {
  const src = await images(d);
  return Promise.all(
    d.pages.map(async (p, i) => {
      if (!p.key.startsWith("customer-")) return p;
      const key = crypto.randomUUID();
      await store(key, src[i]);
      return { ...p, key };
    }),
  );
}
