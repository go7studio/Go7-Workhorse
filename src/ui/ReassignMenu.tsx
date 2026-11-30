import { useEffect, useRef, useState } from "react";
import { reassignCandidates, type ReassignCandidate } from "../lib/orchestration-ui";
import { useStoreSelector, type Store } from "../lib/store";
import type { Session } from "../lib/types";

function selectReassignCatalog(store: Store) {
  return {
    settings: store.settings,
    grok: store.grokPlan,
    codex: store.codexPlan,
    claude: store.claudePlan,
    cursor: store.cursorPlan,
    custom: store.customPlans,
  };
}

function sameReassignCatalog(
  left: ReturnType<typeof selectReassignCatalog>,
  right: ReturnType<typeof selectReassignCatalog>,
) {
  return (
    left.settings === right.settings &&
    left.grok === right.grok &&
    left.codex === right.codex &&
    left.claude === right.claude &&
    left.cursor === right.cursor &&
    left.custom === right.custom
  );
}

export function ReassignMenu({
  worker,
  label = "Reassign",
  align = "right",
  onReassign,
}: {
  worker: Pick<Session, "provider" | "model" | "customBotId">;
  label?: string;
  align?: "left" | "right";
  onReassign: (candidate: ReassignCandidate) => void;
}) {
  const catalog = useStoreSelector(selectReassignCatalog, sameReassignCatalog);
  const candidates = reassignCandidates(worker, catalog.settings, {
    grok: catalog.grok,
    codex: catalog.codex,
    claude: catalog.claude,
    cursor: catalog.cursor,
    custom: catalog.custom,
  });
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        setOpen(false);
      }
    };
    window.addEventListener("mousedown", onPointerDown);
    window.addEventListener("keydown", onKeyDown, true);
    return () => {
      window.removeEventListener("mousedown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown, true);
    };
  }, [open]);

  if (candidates.length === 0) return null;

  return (
    <div ref={wrapRef} className="reassign-wrap">
      <button
        type="button"
        className="tiny"
        aria-expanded={open}
        aria-haspopup="menu"
        title="Reassign this slice onto another connected vendor"
        onClick={() => setOpen((value) => !value)}
      >
        {label} ▾
      </button>
      {open ? (
        <div className={`reassign-menu${align === "left" ? " left" : ""}`} role="menu" aria-label="Reassign worker">
          {candidates.map((candidate) => (
            <button
              key={candidate.key}
              type="button"
              className="reassign-item"
              role="menuitem"
              onClick={() => {
                setOpen(false);
                onReassign(candidate);
              }}
            >
              <span className="reassign-label">{candidate.label}</span>
              {candidate.badge ? <span className="reassign-badge">{candidate.badge}</span> : null}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}
