import { useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";

export type Source = { path: string; source: string; revision: string };
const currentHash = () => window.location.hash;
const navigationEvent = "review-route";
const session = crypto.randomUUID();

function subscribe(update: () => void) {
  window.addEventListener("hashchange", update);
  window.addEventListener(navigationEvent, update);
  return () => {
    window.removeEventListener("hashchange", update);
    window.removeEventListener(navigationEvent, update);
  };
}

function navigate(hash: string, replace = false) {
  if (replace) history.replaceState({ ...history.state, review: undefined }, "", hash);
  else history.pushState({ ...history.state, review: session }, "", hash);
  window.dispatchEvent(new Event(navigationEvent));
}

// An old field URL has no source revision. Resolve its ID against the
// currently loaded program once, then share a revision-bound URL.
export function replaceFieldLocation(name: string, revision: string, line: number) {
  const url = new URL(location.href);
  url.searchParams.delete("field");
  url.searchParams.delete("tab");
  url.hash = name + "/" + revision + "/L" + line;
  navigate(url.href, true);
}

export function useReviewLocation<Name extends string>(names: Name[], initial: Name) {
  const hash = useSyncExternalStore(subscribe, currentHash);
  const [id, revision, anchor, ...rest] = hash.slice(1).split("/");
  const known = names.includes(id as Name);
  const name = known ? (id as Name) : initial;

  const line = Number(anchor?.slice(1));
  const select = (next: Name) => navigate("#" + next);
  function close() {
    if (history.state?.review === session) history.back();
    else navigate("#" + name, true);
  }
  function locate(example?: Source) {
    let warning;
    if (hash && !known) warning = "指定された例が見つかりません。最初の例を表示します。";
    else if (example && revision !== undefined) {
      if (revision !== example.revision)
        warning = "原文の版が異なります。現在の定義と操作結果を確認し直してください。";
      else if (rest.length || !/^L[1-9]\d*$/.test(anchor ?? "") || line > example.source.split("\n").length)
        warning = "指定された行が見つかりません。";
    }
    return { warning, line: !warning && anchor ? line : undefined };
  }
  return { name, select, close, locate };
}

export function SourceButton({
  name,
  example,
  line,
  label,
}: {
  name: string;
  example: Source;
  line?: number;
  label?: string;
}) {
  if (!line) return null;
  return (
    <button aria-haspopup="dialog" onClick={() => navigate(`#${name}/${example.revision}/L${line}`)}>
      {label ?? "DSLの定義へ"}
    </button>
  );
}

export function SourceDialog({ example, line, close }: { example: Source; line: number; close: () => void }) {
  const [notice, setNotice] = useState("");
  async function copyLink() {
    try {
      const url = new URL(location.href);
      const screen = url.searchParams.get("screen");
      url.search = "";
      if (screen) url.searchParams.set("screen", screen);
      await navigator.clipboard.writeText(url.href);
      setNotice("定義のURLをコピーしました。");
    } catch {
      setNotice("コピーできません。アドレスバーからURLをコピーしてください。");
    }
  }
  const dialog = useRef<HTMLDialogElement>(null);
  const target = useRef<HTMLLIElement>(null);
  useLayoutEffect(() => {
    const node = dialog.current!;
    if (history.state?.review !== session)
      node.closest("main")?.querySelector<HTMLButtonElement>("nav button[aria-pressed=true]")?.focus();
    node.showModal();
    target.current?.scrollIntoView({ block: "center" });
    return () => node.close();
  }, [line, example]);
  return (
    <dialog
      ref={dialog}
      aria-labelledby="location"
      aria-describedby="definition"
      onCancel={(event) => {
        event.preventDefault();
        close();
      }}
    >
      <h2 id="location">
        {example.path} ・ {line}行目
      </h2>
      <div className="actions">
        <button onClick={close}>{history.state?.review === session ? "理由に戻る" : "例に戻る"}</button>
        <button onClick={copyLink}>定義のURLをコピー</button>
      </div>
      <p role="status">{notice || "同じ版のローカル環境で開けます。入力値や操作結果は含みません。"}</p>
      <ol>
        {example.source.split(/\r?\n/).map((text, index) =>
          index + 1 === line ? (
            <li key={index} id="definition" ref={target}>
              {text}
            </li>
          ) : (
            <li key={index}>{text}</li>
          ),
        )}
      </ol>
    </dialog>
  );
}
