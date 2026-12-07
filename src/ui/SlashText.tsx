import { useCallback, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { commandsForBubbles, slashBubbleCommand, slashBubbleLabel, slashDraftParts } from "../lib/commands";
import { StoreRuntimeContext } from "../lib/store-context";
import type { Command, DeskSkill } from "../lib/types";
import { announceInfoTip, InfoPop, subscribeInfoTips, type InfoAnchor } from "./InfoTip";

const EMPTY_SKILLS: DeskSkill[] = [];
const subscribeNothing = () => () => {};

/** File chips render this without a desk store. Skill commands need the store. */
function useBubbleSkills(): DeskSkill[] {
  const runtime = useContext(StoreRuntimeContext);
  const cache = useRef<{ store: object; value: DeskSkill[] } | null>(null);
  const read = useCallback(() => {
    if (!runtime) return EMPTY_SKILLS;
    const store = runtime.getSnapshot();
    const hit = cache.current;
    if (hit?.store === store) return hit.value;
    const next = store.deskSkills;
    cache.current = { store, value: next };
    return next;
  }, [runtime]);
  return useSyncExternalStore(runtime?.subscribe ?? subscribeNothing, read, read);
}

const TIP_ID = "slash-bubble";

function SlashBubble({ name, hint }: { name: string; hint: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const closeTimer = useRef<number | null>(null);
  const [anchor, setAnchor] = useState<InfoAnchor | null>(null);
  const label = `What is ${name}?`;
  const text = hint.trim();

  useEffect(() => {
    const stop = subscribeInfoTips((id) => {
      if (id !== TIP_ID) setAnchor(null);
    });
    return () => {
      stop();
      if (closeTimer.current != null) window.clearTimeout(closeTimer.current);
    };
  }, []);

  const cancelClose = () => {
    if (closeTimer.current == null) return;
    window.clearTimeout(closeTimer.current);
    closeTimer.current = null;
  };
  const scheduleClose = () => {
    cancelClose();
    closeTimer.current = window.setTimeout(() => setAnchor(null), 180);
  };
  const open = () => {
    const box = ref.current?.getBoundingClientRect();
    if (!box || !text) return;
    cancelClose();
    announceInfoTip(TIP_ID);
    setAnchor({ left: box.left, top: box.top, right: box.right, bottom: box.bottom, width: box.width, height: box.height });
  };

  return (
    <>
      <span
        ref={ref}
        className={`slash-bubble${anchor ? " is-hot" : ""}`}
        onMouseEnter={open}
        onMouseLeave={scheduleClose}
      >
        {name}
      </span>
      {anchor && text ? (
        <InfoPop
          label={label}
          text={text}
          anchor={anchor}
          onPointerEnter={cancelClose}
          onPointerLeave={scheduleClose}
        />
      ) : null}
    </>
  );
}

/** Paint finished `/command` names as the same pill the composer uses. */
export function SlashText({ text, commands }: { text: string; commands?: Command[] }) {
  const skills = useBubbleSkills();
  const known = useMemo(() => commands ?? commandsForBubbles(skills), [commands, skills]);
  const parts = slashDraftParts(text);
  if (!parts.some((part) => part.command && slashBubbleCommand(part.text, known))) return <>{text}</>;
  return (
    <>
      {parts.map((part, index) => {
        const command = part.command ? slashBubbleCommand(part.text, known) : undefined;
        if (!command) return <span key={index}>{part.text}</span>;
        return <SlashBubble key={index} name={slashBubbleLabel(part.text)} hint={command.hint} />;
      })}
    </>
  );
}
