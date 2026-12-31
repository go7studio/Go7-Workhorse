import { memo, useCallback, useSyncExternalStore, useEffect, useLayoutEffect, useRef, useState, type ReactNode, type SyntheticEvent } from "react";
import { crewWorkerLive } from "../lib/crew-live";
import { crewActivity } from "../lib/crew-tray";
import { collapseToolText, splitToolLine, toolIsFinished } from "../lib/grok-events";
import { unsquashSentences } from "../lib/markdown";
import { toolDetailPreview, workerCanReassign, workerCanRetry } from "../lib/orchestration-ui";
import { deskInk } from "../lib/settings";
import { brainCaption, brainStamp } from "../lib/session";
import { useStoreSelector, type Store } from "../lib/store";
import { sameSubagentRowDesk, selectSubagentRowDesk } from "../lib/store-select";
import { hasUnresolvedToolFailure, workerMatchesMarker } from "../lib/turn-receipt";
import { subagentTurns, workerNameFromTitle, workerTaskTitle } from "../lib/subagents";
import { describePeerTool, prettyToolStatus, prettyToolTitle, talkingToSummary, toolNameKey } from "../lib/tool-labels";
import {
  closedWorkSummary,
  displayWorkSteps,
  earlierWorkLabel,
  formatWorked,
  groupWorkRows,
  toolLineTimeLabel,
  isActiveWorkRow,
  packWorkRows,
  namedCrewSummary,
  namedWorkSummary,
  keepSubagentChip,
  resolveWorkedMs,
  workPopState,
  type CrewSummaryWorker,
  type DisplayWorkStep,
  type GroupedWorkRow,
  type TranscriptBlock,
} from "../lib/turns";
import type { ChatMessage } from "../lib/types";
import { formatVerificationBadge } from "../lib/worker-verify";
import { MessageBody } from "./MessageBody";
import type { ReadingPlace } from "../lib/reading-place";
import { foldChoice, observeWorkedOpen, rememberFoldChoice, rememberWorkedOpen, workedIsOpen } from "./worked-open";
import { ReassignMenu } from "./ReassignMenu";
import { TimeStamp } from "./TimeStamp";

function toolStatusFailed(status: string | undefined): boolean {
  return prettyToolStatus(status) === "failed" || status === "failed";
}

/** Same identity the nested sidebar shows: `Name · slice`, never a slice fragment. */
export function workerFoldLabel(
  marker: { fromTitle?: string; text?: string },
  child?: { title?: string; workerName?: string } | null,
): string {
  const stored = child?.title?.trim();
  if (stored) return stored;
  const slice = (marker.fromTitle || marker.text || "").trim();
  const name = child?.workerName?.trim();
  if (name && slice && slice !== name) return workerTaskTitle(name, slice);
  return slice || name || "Subagent";
}

/** First name on the closed work line: Hazel, not the slice. */
export function crewWorkerName(
  marker: { fromTitle?: string; text?: string },
  child?: { title?: string; workerName?: string } | null,
): string {
  const named =
    child?.workerName?.trim() ||
    workerNameFromTitle(child?.title ?? "") ||
    workerNameFromTitle(marker.fromTitle || marker.text || "");
  if (named) return named;
  const label = workerFoldLabel(marker, child);
  return label.split("·", 1)[0]?.trim() || "Subagent";
}

function crewWorkerFailed(
  marker: ChatMessage,
  child?: { agentRun?: { status?: string; executionOwner?: string } } | null,
  live = false,
): boolean {
  return (
    !live &&
    child?.agentRun?.executionOwner !== "parent" &&
    child?.agentRun?.status !== "interrupted" &&
    (marker.toolStatus === "failed" || child?.agentRun?.status === "failed")
  );
}

function crewWorkersFromStore(store: Store, threads: ChatMessage[]): CrewSummaryWorker[] {
  return threads.flatMap((marker) => {
    const rawChild = store.sessions.find((item) => item.id === marker.subagentSessionId);
    const child = workerMatchesMarker(marker, rawChild) ? rawChild : undefined;
    if (!keepSubagentChip(marker, child)) return [];
    const live = crewWorkerLive(marker, child);
    return [{
      name: crewWorkerName(marker, child ?? rawChild),
      live,
      failed: crewWorkerFailed(marker, child, live),
    }];
  });
}

function sameCrewWorkers(left: CrewSummaryWorker[], right: CrewSummaryWorker[]): boolean {
  if (left === right) return true;
  if (left.length !== right.length) return false;
  return left.every((item, index) => {
    const other = right[index];
    return item.name === other?.name && Boolean(item.live) === Boolean(other?.live) && Boolean(item.failed) === Boolean(other?.failed);
  });
}

function toolStatusText(status: string, time?: string): string {
  if (status && time) return `${status} · ${time}`;
  return status || time || "";
}

function ToolLine({ tool, peer, now }: { tool: ChatMessage; peer?: boolean; now: number }) {
  const [open, setOpen] = useState(false);
  const [shown, setShown] = useState(false);
  const busy = useRef(false);
  const hideTimer = useRef(0);
  const line = splitToolLine(collapseToolText(tool.text, tool.toolStatus));
  const info = describePeerTool(line.title, line.detail);
  const title = info?.title || prettyToolTitle(line.title);
  const rawStatus = line.status || tool.toolStatus || "";
  const status = toolStatusText(rawStatus ? prettyToolStatus(rawStatus) : "", toolLineTimeLabel(tool, now));
  const detail = info ? "" : line.detail;
  const live = !toolIsFinished(tool.toolStatus);
  const failed = toolStatusFailed(rawStatus) || toolStatusFailed(tool.toolStatus);
  const preview = toolDetailPreview(tool);
  if (!preview) {
    return (
      <p data-step-id={tool.id} className={`tool-line${live ? " live" : " done"}${peer || info ? " peer" : ""}${failed ? " failed" : ""}`}>
        <span className="tool-name" title={title}>
          {title}
        </span>
        {status && <span className={`tool-status${failed ? " failed" : ""}`}>{status}</span>}
        {detail && <span className="tool-loc">{detail}</span>}
      </p>
    );
  }
  return (
    <div className="tool-line-wrap" data-step-id={tool.id}>
      <button
        type="button"
        className={`tool-line tool-line-btn${live ? " live" : " done"}${peer || info ? " peer" : ""}${failed ? " failed" : ""}${open ? " open" : ""}`}
        aria-expanded={shown}
        onClick={() => {
          if (busy.current) return;
          busy.current = true;
          window.clearTimeout(hideTimer.current);
          if (shown) {
            setShown(false);
            hideTimer.current = window.setTimeout(() => {
              setOpen(false);
              busy.current = false;
            }, 160);
            return;
          }
          setOpen(true);
          requestAnimationFrame(() => {
            setShown(true);
            window.setTimeout(() => {
              busy.current = false;
            }, 160);
          });
        }}
      >
        <span className="tool-name" title={title}>
          {title}
        </span>
        {status && <span className={`tool-status${failed ? " failed" : ""}`}>{status}</span>}
        {detail && <span className="tool-loc">{detail}</span>}
        <span className="tool-caret" aria-hidden="true">{open ? "⌄" : "›"}</span>
      </button>
      {open ? (
        <div className={`tool-detail${shown ? " is-open" : ""}`}>
          <div className="tool-detail-clip">
            <pre className="tool-detail-box">{preview}</pre>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function useRevealOpen(reveal: boolean, delay: number, choiceKey: string, search?: ReadingPlace["search"]) {
  const [open, setOpen] = useState(() => foldChoice(choiceKey) ?? false);
  const fold = useRef<HTMLDetailsElement>(null);
  const did = useRef(false);
  const userToggled = useRef(foldChoice(choiceKey) !== undefined);
  const programOpen = useRef<boolean | null>(null);
  useLayoutEffect(() => {
    if (!search || !fold.current) return;
    // A search for this step is an explicit request to read it.
    userToggled.current = true;
    rememberFoldChoice(choiceKey, true);
    fold.current.open = true;
    setOpen(true);
  }, [search, choiceKey]);
  useLayoutEffect(() => {
    if (userToggled.current) {
      if (!search && fold.current && fold.current.open !== open) fold.current.open = open;
      return;
    }
    if (reveal) {
      if (did.current) return;
      const openNow = () => {
        if (did.current || userToggled.current) return;
        did.current = true;
        if (fold.current) {
          fold.current.dataset.autoOpen = "1";
          programOpen.current = true;
          fold.current.open = true;
        }
        setOpen(true);
      };
      if (delay <= 0) {
        openNow();
        return;
      }
      const timer = window.setTimeout(openNow, delay);
      return () => window.clearTimeout(timer);
    }
    if (did.current && !userToggled.current) {
      did.current = false;
      if (fold.current?.open) {
        fold.current.dataset.autoOpen = "1";
        programOpen.current = false;
        fold.current.open = false;
      }
      setOpen(false);
    }
  }, [reveal, delay]);
  const onToggle = (event: SyntheticEvent<HTMLDetailsElement>) => {
    const next = event.currentTarget.open;
    if (programOpen.current === next) {
      programOpen.current = null;
    } else {
      programOpen.current = null;
      userToggled.current = true;
      rememberFoldChoice(choiceKey, next);
    }
    setOpen(next);
  };
  return { open, onToggle, fold };
}

function toolKind(title: string): "read" | "search" | "command" | "edit" | "other" {
  const name = title.toLowerCase();
  if (/search|grep|find/.test(name)) return "search";
  if (/edit|write|patch|strreplace|apply/.test(name)) return "edit";
  if (/read|list|open/.test(name)) return "read";
  if (/execute|command|shell|powershell|bash/.test(name)) return "command";
  return "other";
}

function leadCount(count: number, one: string, many: string, followOne: string, followMany: string, first: boolean): string {
  if (first) return count === 1 ? one : many;
  return count === 1 ? followOne : followMany;
}

/** One tagline for a burst. The lines stay folded until the person opens them. */
function toolGroupLabel(items: Array<{ step: { message: ChatMessage } }>): string {
  let reads = 0;
  let searches = 0;
  let commands = 0;
  let edits = 0;
  let other = 0;
  for (const item of items) {
    const line = splitToolLine(item.step.message.text);
    const kind = toolKind(prettyToolTitle(line.title) || line.title);
    if (kind === "read") reads += 1;
    else if (kind === "search") searches += 1;
    else if (kind === "command") commands += 1;
    else if (kind === "edit") edits += 1;
    else other += 1;
  }
  const parts: string[] = [];
  const push = (count: number, one: string, many: string, followOne: string, followMany: string) => {
    if (!count) return;
    parts.push(leadCount(count, one, many, followOne, followMany, parts.length === 0));
  };
  push(edits, "Edited 1 file", `Edited ${edits} files`, "edited 1 file", `edited ${edits} files`);
  push(reads, "Explored 1 file", `Explored ${reads} files`, "explored 1 file", `explored ${reads} files`);
  push(searches, "1 search", `${searches} searches`, "1 search", `${searches} searches`);
  push(commands, "Ran 1 command", `Ran ${commands} commands`, "ran 1 command", `ran ${commands} commands`);
  push(other, "1 other step", `${other} other steps`, "1 other step", `${other} other steps`);
  return parts.length > 0 ? parts.join(", ") : "Tools";
}

function useWorkedOpen(sessionId: string, blockId: string) {
  const subscribe = useCallback((notify: () => void) => observeWorkedOpen(sessionId, blockId, notify), [sessionId, blockId]);
  const open = useSyncExternalStore(subscribe, () => workedIsOpen(sessionId, blockId), () => false);
  const onToggle = (event: SyntheticEvent<HTMLDetailsElement>) => {
    rememberWorkedOpen(sessionId, blockId, event.currentTarget.open);
  };
  return { open, onToggle };
}

function useArrive(delay: number, instant: boolean) {
  const [on, setOn] = useState(instant);
  useLayoutEffect(() => {
    if (instant) return;
    let frame = 0;
    const timer = window.setTimeout(() => {
      frame = requestAnimationFrame(() => setOn(true));
    }, delay);
    return () => {
      window.clearTimeout(timer);
      cancelAnimationFrame(frame);
    };
  }, [delay, instant]);
  return on;
}

function Arrive({
  delay = 0,
  instant = false,
  className,
  children,
}: {
  delay?: number;
  instant?: boolean;
  className?: string;
  children: ReactNode;
}) {
  const on = useArrive(delay, instant);
  return <div className={`work-arrive${on ? " is-in" : ""}${className ? ` ${className}` : ""}`}>{children}</div>;
}

function Tagline({ text, instant = false }: { text: string; instant?: boolean }) {
  const [on, setOn] = useState(instant);
  useLayoutEffect(() => {
    if (instant) return;
    const id = requestAnimationFrame(() => setOn(true));
    return () => cancelAnimationFrame(id);
  }, [instant]);
  return <span className={`work-label work-tagline${on ? " is-in" : ""}`}>{text}</span>;
}

function ComeOut({ max, ms = 160, children }: { max: number; ms?: number; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const [settled, setSettled] = useState(false);
  useLayoutEffect(() => {
    const id = requestAnimationFrame(() => setOpen(true));
    return () => cancelAnimationFrame(id);
  }, []);
  useEffect(() => {
    if (!open || settled) return;
    const timer = window.setTimeout(() => setSettled(true), ms + 24);
    return () => window.clearTimeout(timer);
  }, [open, settled, ms]);
  return (
    <div
      className={`work-come${open ? " is-open" : ""}${settled ? " is-settled" : ""}`}
      style={{
        ["--come-max" as string]: `${max}px`,
        ...(ms === 160 ? {} : { transition: `max-height ${ms}ms var(--ease), opacity ${ms}ms var(--ease)` }),
      }}
    >
      {children}
    </div>
  );
}

function ThoughtBlock({
  text,
  live,
  id,
  choiceKey,
  search,
  reveal = false,
  openDelay = 0,
  smooth = false,
}: {
  text: string;
  live: boolean;
  id: string;
  choiceKey: string;
  search?: ReadingPlace["search"];
  reveal?: boolean;
  openDelay?: number;
  /** Grow with the rest of a finished block, on the same clock. */
  smooth?: boolean;
}) {
  const { open, onToggle, fold } = useRevealOpen(reveal, openDelay, choiceKey, search);
  return (
    <details
      key={id}
      ref={fold}
      className={`work-fold${live ? " thought-live" : ""}`}
      onToggle={onToggle}
    >
      <summary className={`work-label${live ? " thought-live-label" : ""}`}>{live ? "Thinking" : "Thought"}</summary>
      {open ? (
        <ComeOut max={smooth ? Math.min(220 + text.length, 640) : 320} ms={smooth ? 480 : 160}>
          <div className="thought">
            <MessageBody text={unsquashSentences(text)} />
          </div>
        </ComeOut>
      ) : null}
    </details>
  );
}

function workRowKey(row: GroupedWorkRow, index: number): string {
  if (row.type === "thought") return row.step.id;
  if (row.type === "tools") return row.items[0]?.step.message.id ?? `tools-${index}`;
  return row.step.message.id;
}

function workRowContains(row: GroupedWorkRow, id: string): boolean {
  if (row.type === "tools") return row.items.some(item => item.step.message.id === id);
  return (row.type === "thought" ? row.step.id : row.step.message.id) === id;
}

function SubagentRow({
  marker,
  now,
  onOpenThread,
}: {
  marker: ChatMessage;
  now: number;
  onOpenThread?: (id: string) => void;
}) {
  const store = useStoreSelector(
    (s) => selectSubagentRowDesk(s, marker.subagentSessionId),
    sameSubagentRowDesk,
  );
  const { child, planStep, settings } = store;
  const matchedChild = workerMatchesMarker(marker, child) ? child : undefined;
  const [open, setOpen] = useState(false);
  const childLive = matchedChild
    ? crewWorkerLive(marker, matchedChild)
    : !child && marker.toolStatus === "running";
  const title = workerFoldLabel(marker, child);
  const failed =
    !childLive &&
    matchedChild?.agentRun?.executionOwner !== "parent" &&
    matchedChild?.agentRun?.status !== "interrupted" &&
    (marker.toolStatus === "failed" || matchedChild?.agentRun?.status === "failed");
  const ink = child ? deskInk(child, settings) : undefined;
  const brain = child
    ? brainCaption(brainStamp(child), settings.customBots, settings.llms)
    : undefined;
  const childMs = childLive ? now - marker.createdAt : undefined;
  const turns = open ? subagentTurns(
    child,
    marker.createdAt,
    !matchedChild && child?.agentRun?.startedAt && child.agentRun.startedAt > marker.createdAt
      ? child.agentRun.startedAt
      : undefined,
  ) : [];
  const role = matchedChild?.agentRun?.role;
  const roleBadge = role === "auditor" ? "Auditor" : role === "helper" ? "Helper" : "";
  const paths = matchedChild?.agentRun?.paths;
  const constraints = matchedChild?.agentRun?.constraints;
  const verifyBadge = formatVerificationBadge(matchedChild?.agentRun?.verification);
  const hasMeta = Boolean(roleBadge || verifyBadge || (matchedChild && planStep) || paths?.length || constraints?.length);
  const liveLine = open && matchedChild && childLive ? crewActivity(matchedChild) : "";
  const showLiveLine = Boolean(liveLine && liveLine !== "No activity yet");
  const statusLabel = childLive
    ? matchedChild?.status === "needs-input"
      ? "needs you"
      : `working · ${formatWorked(childMs ?? 0)}`
    : matchedChild?.agentRun?.executionOwner === "parent"
      ? "parent took over"
      : matchedChild?.agentRun?.status === "interrupted"
        ? "interrupted"
        : matchedChild?.agentRun?.status === "cancelled" || marker.toolStatus === "cancelled"
          ? "cancelled"
          : matchedChild?.agentRun?.status === "timed-out"
            ? "timed out"
            : matchedChild?.agentRun?.status === "budget-exceeded"
              ? "stopped"
              : failed
                ? "failed"
                : "done";
  return (
    <div className={`subagent-preview work-step${failed ? " failed" : ""}${open ? " open" : ""}`} data-kind="subagent" data-step-id={marker.id}>
      <div className="tool-line subagent-head">
        <button
          type="button"
          className="subagent-open"
          aria-expanded={open}
          onClick={() => setOpen((value) => !value)}
        >
          <span
            className={`dot ${child?.provider ?? "custom"}`}
            style={ink ? { background: ink, color: ink } : undefined}
            aria-hidden="true"
          />
          <span className="tool-name">{title}</span>
          {brain ? <span className="subagent-model">{[brain.name, matchedChild?.effort ?? child?.effort].filter(Boolean).join(" · ")}</span> : null}
          <span className={`tool-status${failed ? " failed" : ""}`}>
            {statusLabel}
          </span>
          {hasMeta ? (
            <span className="subagent-meta">
              {roleBadge ? <span className="subagent-role">{roleBadge}</span> : null}
              {verifyBadge ? <span className={`verify-badge ${verifyBadge.tone}`} title={verifyBadge.title}>{verifyBadge.label}</span> : null}
              {matchedChild && planStep ? <span className="subagent-task">{planStep.title}</span> : null}
              {paths?.length ? <span className="subagent-scope">Paths: {paths.join(" · ")}</span> : null}
              {constraints?.length ? <span className="subagent-scope">{constraints.join(" · ")}</span> : null}
            </span>
          ) : null}
        </button>
        {matchedChild?.agentRun?.status === "interrupted" && child ? (
          <button
            type="button"
            className="tiny subagent-resume"
            title="Send this worker's brief again and carry on from what it already did"
            onClick={() => store.resumeAgentRun(child.id)}
          >
            Resume
          </button>
        ) : null}
        {matchedChild && workerCanRetry(matchedChild) ? (
          <button
            type="button"
            className="tiny subagent-resume"
            title="Retry this worker slice cleanly from its brief"
            onClick={() => store.retryAgentRun(matchedChild.id)}
          >
            Retry
          </button>
        ) : null}
        {matchedChild && workerCanReassign(matchedChild) ? (
          <ReassignMenu
            worker={matchedChild}
            onReassign={(candidate) =>
              store.reassignAgentRun(matchedChild.id, {
                provider: candidate.provider,
                model: candidate.model,
                customBotId: candidate.customBotId,
              })
            }
          />
        ) : null}
      </div>
      <div className="subagent-thread-slot" aria-hidden={!open}>
        {open ? <div className="subagent-thread">
          {turns.length === 0 && !showLiveLine ? (
            <p className="tool-line live">
              <span className="tool-name">Waiting for the other agent</span>
            </p>
          ) : (
            <>
              {turns.map((turn) =>
                turn.role === "user" ? (
                  <article key={turn.id} className="turn user chat peer subagent-turn">
                    <div className="say">
                      <span className="peer-from">From {turn.fromTitle || "another agent"}</span>
                      {turn.text.trim() ? <MessageBody text={turn.text} vendorSessionId={child?.vendorSessionId} /> : null}
                    </div>
                  </article>
                ) : (
                  <article key={turn.id} className="turn assistant reply subagent-turn">
                    <div className="say final">
                      {turn.text.trim() ? (
                        <MessageBody text={unsquashSentences(turn.text)} vendorSessionId={child?.vendorSessionId} />
                      ) : (
                        <p className="work-draft-text">Still working</p>
                      )}
                    </div>
                  </article>
                ),
              )}
              {showLiveLine ? (
                <p className="tool-line live subagent-live-activity">
                  <span className="tool-name">{liveLine}</span>
                </p>
              ) : null}
            </>
          )}
          {onOpenThread && marker.subagentSessionId ? (
            <button type="button" className="peer-open" onClick={() => onOpenThread(marker.subagentSessionId!)}>
              Open conversation
            </button>
          ) : null}
        </div> : null}
      </div>
    </div>
  );
}

function isSpawnTool(tool: ChatMessage): boolean {
  const key = toolNameKey(splitToolLine(tool.text).title);
  return key === "spawn_agent" || key === "request_vendor";
}

function isPeerTool(tool: ChatMessage): boolean {
  const line = splitToolLine(tool.text);
  return Boolean(describePeerTool(line.title, line.detail));
}

function WorkRow({
  row,
  rowIndex,
  choiceKey,
  search,
  active,
  reveal = false,
  delay = 0,
  openDelay = 0,
  smooth = false,
  visible,
  threads,
  onOpenThread,
  now,
}: {
  row: GroupedWorkRow;
  rowIndex: number;
  choiceKey: string;
  search?: ReadingPlace["search"];
  active: boolean;
  /** Only the step in progress opens automatically. */
  reveal?: boolean;
  delay?: number;
  openDelay?: number;
  /** Ease this row open on the same clock as the rest of a finished block. */
  smooth?: boolean;
  visible: DisplayWorkStep[];
  threads: ChatMessage[];
  onOpenThread?: (id: string) => void;
  now: number;
}) {
  const toolsFold = useRevealOpen(reveal && row.type === "tools" && row.items.length > 1, openDelay, choiceKey, search);
  if (row.type === "thought") {
    return (
      <div key={row.step.id} className="work-step" data-kind="thought" data-step-id={row.step.id}>
        <Arrive delay={delay} instant={smooth}>
          <ThoughtBlock text={row.step.text} live={active} id={row.step.id} choiceKey={choiceKey} search={search} reveal={reveal} openDelay={openDelay} smooth={smooth} />
        </Arrive>
      </div>
    );
  }
  if (row.type === "compact") {
    return (
      <p key={row.step.message.id} className="tool-line done work-step" data-kind="compact" data-step-id={row.step.message.id} style={{ animationDelay: `${delay}ms` }}>
        <span className="tool-name">Compact</span>
        <span className="tool-loc">{row.step.message.text}</span>
      </p>
    );
  }
  if (row.type === "subagent") {
    return <SubagentRow marker={row.step.message} now={now} onOpenThread={onOpenThread} />;
  }
  const count = row.items.length;
  const firstId = row.items[0]?.step.message.id ?? `tools-${rowIndex}`;
  if (count === 1) {
    const only = row.items[0]!.step.message;
    return (
      <div key={firstId} className="work-step" data-kind="tool">
        <Arrive delay={delay} instant={smooth}>
          <ToolLine tool={only} peer={isPeerTool(only)} now={now} />
          {active && toolIsFinished(only.toolStatus) ? (
            <p className="tool-line live">
              <span className="tool-name">Thinking</span>
            </p>
          ) : null}
        </Arrive>
      </div>
    );
  }
  const label = toolGroupLabel(row.items);
  const lines = toolsFold.open && row.items.map((item) => {
          const step = item.step;
          const index = item.index;
          const peer = isPeerTool(step.message);
          const line = splitToolLine(step.message.text);
          const info = describePeerTool(line.title, line.detail);
          const showOpen =
            Boolean(onOpenThread) &&
            (info?.kind === "ask" || info?.kind === "call") &&
            !visible.slice(0, index).some((prev) => {
              if (prev.type !== "tool") return false;
              const earlier = describePeerTool(
                splitToolLine(prev.message.text).title,
                splitToolLine(prev.message.text).detail,
              );
              return earlier?.kind === "ask" || earlier?.kind === "call";
            });
          return (
            <Arrive key={step.message.id} instant={smooth}>
              {peer &&
              !visible.slice(0, index).some((prev) => prev.type === "tool" && isPeerTool(prev.message)) ? (
                <div className="peer-work">
                  <span className="peer-work-label">Other chats</span>
                  <ToolLine tool={step.message} peer now={now} />
                </div>
              ) : (
                <ToolLine tool={step.message} peer={peer} now={now} />
              )}
              {showOpen && threads[0]?.subagentSessionId ? (
                <button
                  type="button"
                  className="peer-open"
                  onClick={() => onOpenThread?.(threads[0]!.subagentSessionId!)}
                >
                  Open conversation
                </button>
              ) : showOpen ? (
                <button
                  type="button"
                  className="peer-open"
                  onClick={() => onOpenThread?.(`pending:${step.message.id}`)}
                >
                  Open conversation
                </button>
              ) : null}
            </Arrive>
          );
  });
  return (
    <Arrive delay={delay} instant={smooth}>
      <details key={firstId} ref={toolsFold.fold} className="work-fold work-step" data-kind="tool" onToggle={toolsFold.onToggle}>
        <summary>
          <Tagline text={label} instant={smooth} />
        </summary>
        <div className="work-fold-body">
          {toolsFold.open ? (
            <ComeOut max={Math.min(36 * count + 24, 420)} ms={smooth ? 480 : 160}>
              {lines}
            </ComeOut>
          ) : null}
        </div>
      </details>
    </Arrive>
  );
}

function hideSpawnTool(message: ChatMessage, hasThreads: boolean): boolean {
  if (!hasThreads) return false;
  if (isSpawnTool(message)) return true;
  const info = describePeerTool(splitToolLine(message.text).title, splitToolLine(message.text).detail);
  return info?.kind === "call" || info?.kind === "ask";
}

export const WorkPopout = memo(function WorkPopout({
  sessionId,
  search,
  block,
  peeled,
  startedAt,
  workedMs,
  live,
  onOpenThread,
  onRevealSpilled,
}: {
  sessionId: string;
  search?: ReadingPlace["search"];
  block: Extract<TranscriptBlock, { type: "reply" }>;
  peeled?: { thought: string; body: string };
  startedAt: number;
  workedMs?: number;
  live: boolean;
  onOpenThread?: (id: string) => void;
  /** Ask the pane to read spilled steps into view state, not the saved session. */
  onRevealSpilled?: () => void;
}) {
  const [now, setNow] = useState(Date.now());
  const [earlierOpen, setEarlierOpen] = useState(false);
  const choicePrefix = sessionId + "\0" + block.assistant.id + "\0";
  const { open: bodyOpen, onToggle: onBodyToggle } = useWorkedOpen(sessionId, block.assistant.id);
  const threads = block.subagents.filter((marker) => keepSubagentChip(marker));
  const tools = block.tools;
  const crewWorkers = useStoreSelector((store) => crewWorkersFromStore(store, threads), sameCrewWorkers);
  const anyChildLive = crewWorkers.some((worker) => worker.live) || threads.some((marker) => marker.toolStatus === "running");
  const foldLive = live || anyChildLive;
  useEffect(() => {
    if (!live && !anyChildLive) return;
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), 1_000);
    return () => window.clearInterval(timer);
  }, [live, anyChildLive]);
  const workTools = threads.length ? tools.filter((tool) => !isSpawnTool(tool)) : tools;
  const answering = Boolean(peeled?.body.trim());
  const hasInner = Boolean(peeled?.thought.trim() || block.assistant.thought?.trim()) || block.steps.some((step) => step.type !== "tool" || !hideSpawnTool(step.message, threads.length > 0));
  const steps = bodyOpen && hasInner ? displayWorkSteps(block, { live, peeled }) : [];
  const visible = steps.filter((step) => {
    if (step.type === "tool" && hideSpawnTool(step.message, threads.length > 0)) return false;
    if (step.type === "subagent" && !keepSubagentChip(step.message)) return false;
    return true;
  });
  const hasWork = hasInner || foldLive;
  const stamp = <TimeStamp at={startedAt} />;
  const packed = packWorkRows(groupWorkRows(visible));
  const rows = packed.tail;
  const earlier = packed.earlier;
  const review = !foldLive;
  const searchEarlier = Boolean(search && earlier.some(row => workRowContains(row, search.step)));
  useLayoutEffect(() => {
    if (searchEarlier) setEarlierOpen(true);
  }, [search, searchEarlier]);
  if (!hasWork) return stamp;

  const elapsed = foldLive
    ? now - startedAt
    : resolveWorkedMs(
        startedAt,
        workedMs,
        [...tools, ...block.compacts, ...threads].map((message) => message.createdAt),
      );
  const label = foldLive
    ? `Working · ${formatWorked(elapsed ?? 0)}`
    : elapsed != null
    ? `Worked for ${formatWorked(elapsed)}`
    : "Worked";
  const peerTools = workTools.filter((tool) => isPeerTool(tool));
  const talking = talkingToSummary(peerTools);
  const nonPeerTools = talking ? workTools.filter((tool) => !isPeerTool(tool)) : workTools;
  const crew = namedCrewSummary(crewWorkers, { live: live || anyChildLive });
  const waiting = live && !hasInner && !answering && !talking && !crewWorkers.length;
  const toolsSummary = waiting
    ? "Waiting for response"
    : crewWorkers.length === 0 ? namedWorkSummary(nonPeerTools, { live, allowThinking: !talking && !answering }) : undefined;
  const summary = closedWorkSummary({ label, talking, crew, tools: toolsSummary });
  const state = workPopState({
    live: live || anyChildLive,
    failed: crewWorkers.some((worker) => worker.failed) || hasUnresolvedToolFailure(workTools),
  });

  return (
    <details
      className="work-pop"
      open={bodyOpen}
      data-state={state}
      onToggle={(event) => {
        onBodyToggle(event);
        if (!event.currentTarget.open) setEarlierOpen(false);
        if (event.currentTarget.open) onRevealSpilled?.();
      }}
    >
      <summary>
        <span className="work-summary-text">{summary}</span>
        {stamp}
      </summary>
      {bodyOpen && hasInner ? (
        <div className="work-body" style={review ? { animationDuration: "480ms" } : undefined}>
          {earlier.length > 0 ? (
            <details className="work-fold work-step" data-kind="earlier" open={earlierOpen} onToggle={event => setEarlierOpen(event.currentTarget.open)}>
              <summary className="work-label">{earlierWorkLabel(earlier)}</summary>
              <div className="work-fold-body">
                {earlierOpen ? earlier.map((row, rowIndex) => (
                  <WorkRow
                    key={workRowKey(row, rowIndex)}
                    row={row}
                    rowIndex={rowIndex}
                    choiceKey={choicePrefix + workRowKey(row, rowIndex)}
                    search={search && workRowContains(row, search.step) ? search : undefined}
                    active={false}
                    reveal={false}
                    visible={visible}
                    threads={threads}
                    onOpenThread={onOpenThread}
                    now={now}
                  />
                )) : null}
              </div>
            </details>
          ) : null}
          {rows.map((row, rowIndex) => {
            const active = isActiveWorkRow(rows, rowIndex, live, answering);
            return (
              <WorkRow
                key={workRowKey(row, rowIndex)}
                row={row}
                rowIndex={rowIndex}
                choiceKey={choicePrefix + workRowKey(row, rowIndex)}
                search={search && workRowContains(row, search.step) ? search : undefined}
                active={active}
                reveal={active}
                delay={0}
                openDelay={review || !active ? 0 : 200}
                smooth={review}
                visible={visible}
                threads={threads}
                onOpenThread={onOpenThread}
                now={now}
              />
            );
          })}
        </div>
      ) : null}
    </details>
  );
});
