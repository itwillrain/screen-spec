import type { ScreenView } from "./screen-view";
import { transitionEvent } from "./connections";
import "./behavior.css";

export function Transitions({
  screen,
  screens,
  onNavigate,
  onEvent,
}: {
  screen: ScreenView;
  screens: ScreenView[];
  onNavigate: (id: string) => void;
  onEvent: (id: string) => void;
}) {
  const incoming = screens.flatMap((source) =>
    source.transitions.filter((t) => t.to === screen.id).map((t) => ({ source, t })),
  );
  const link = (id: string) => {
    const target = screens.find((s) => s.id === id);
    if (!target) return <span className="missing-ref">{id} — 画面を読み込めません</span>;
    if (id === screen.id) return <span>この画面（{id}）</span>;
    return (
      <button className="link" onClick={() => onNavigate(id)}>
        {target.name} <code>{id}</code>
      </button>
    );
  };
  return (
    <div className="route-list">
      {incoming.length > 0 && (
        <section aria-label="遷移元">
          <h2>遷移元</h2>
          {incoming.map(({ source, t }) => (
            <div key={source.id + ":" + t.key}>
              {link(source.id)}
              <code>{t.trigger ?? t.key}</code>
            </div>
          ))}
        </section>
      )}
      {screen.transitions.length > 0 && (
        <section aria-label="遷移先">
          <h2>遷移先</h2>
          {screen.transitions.map((t) => {
            const id = transitionEvent(screen, t.trigger);
            return (
              <div key={t.key}>
                <code>{t.key}</code>
                {id ? (
                  <button className="link" onClick={() => onEvent(id)}>
                    {t.trigger}
                  </button>
                ) : (
                  t.trigger && <span className="missing-ref">{t.trigger} — 起点の操作を特定できません</span>
                )}
                <span>→</span>
                {link(t.to)}
              </div>
            );
          })}
        </section>
      )}
    </div>
  );
}
