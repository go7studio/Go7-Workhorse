import { useReceipt } from "../lib/turn-receipts";
import { primaryFolder } from "../lib/project";
import { useEffect, useRef, useState } from "react";
import { customBotEnabled, customBotModels, customEndpoint } from "../lib/custom-bots";
import { makerLabel, modelChipLabel, parseModelId } from "../lib/model-groups";
import { cursorFamilyId } from "../lib/cursor-catalog";
import { agyWatchKey, type AgyWatchKey } from "../lib/agy-usage";
import { cursorWatchLane, type CursorWatchKey } from "../lib/cursor-lane";
import { contextWindowFor, contextWindowsFor, effortsFor, formatWindow, modelName, modelsForPicker, supportsFastMode, withEffort } from "../lib/models";
import { vendorLeftoverBadge } from "../lib/orchestration-ui";
import { hasAttachedLlm, vendorEnabled, vendorLabel, vendorTint } from "../lib/settings";
import { BLENDER_PRESET, presetOn } from "../lib/environment-presets";
import { sessionEnvironmentKind } from "../lib/session-environment";
import { useStoreSelector } from "../lib/store";
import { sameSessionSetupDesk, selectSessionSetupDesk } from "../lib/store-select";
import { leftoverForCard, setupPaintsTide, vendorTidePercent } from "../lib/usage";
import type { EffortLevel, PermissionMode, ProviderId, SandboxProfile } from "../lib/types";
import { computerChoiceForChat, computerModelIsAlways } from "../lib/computer-seat";
import { ComputerSeatCard } from "./ComputerSeatCard";
import { InfoTip } from "./InfoTip";

const PERMISSIONS: { id: PermissionMode; label: string }[] = [
  { id: "ask", label: "Ask each time" },
  { id: "accept-edits", label: "Accept edits" },
  { id: "always-approve", label: "Always allow" },
  { id: "plan", label: "Plan mode" },
];

const SANDBOXES: { id: SandboxProfile; label: string }[] = [
  { id: "off", label: "Full access" },
  { id: "workspace", label: "Workspace only" },
  { id: "read-only", label: "Read-only" },
  { id: "strict", label: "Strict" },
];

const SETUP_VENDORS: Exclude<ProviderId, "custom">[] = ["grok", "codex", "claude", "cursor"];

const MODEL_FILTER_THRESHOLD = 6;

function modelMatchesQuery(haystacks: (string | undefined)[], needle: string): boolean {
  if (!needle) return true;
  return haystacks.some((value) => (value ?? "").toLowerCase().includes(needle));
}

export function SessionSetup({ onClose }: { onClose: () => void }) {
  const {
    session,
    setMode,
    setSandbox,
    setComputer,
    setSessionEffort,
    setSessionFastMode,
    setSessionContextWindow,
    setSessionEnvironment,
    setSessionModel,
    setSessionVendor,
    setSessionRoutingMode,
    openSettings,
    settings,
    projects,
    usage,
    grokPlan,
    codexPlan,
    claudePlan,
    cursorPlan,
    geminiPlan,
    customPlans,
    refreshGrokPlan,
    refreshCodexPlan,
    refreshClaudePlan,
    refreshCursorPlan,
    refreshGeminiPlan,
    refreshCustomPlans,
    folderExists,
    setChatPreset,
  } = useStoreSelector(selectSessionSetupDesk, sameSessionSetupDesk);
  const root = useRef<HTMLDivElement>(null);
  const modelWellRef = useRef<HTMLDivElement>(null);
  const [environmentBusy, setEnvironmentBusy] = useState<"local" | "worktree" | null>(null);
  const [environmentNote, setEnvironmentNote] = useState("");
  const modelScope = `${session?.routingMode ?? ""}:${session?.provider ?? ""}:${session?.customBotId ?? ""}`;
  const [modelScopeSeen, setModelScopeSeen] = useState(modelScope);
  const [modelQuery, setModelQuery] = useState("");
  if (modelScope !== modelScopeSeen) {
    setModelScopeSeen(modelScope);
    if (modelQuery) setModelQuery("");
  }

  useEffect(() => {
    refreshGrokPlan();
    refreshCodexPlan();
    refreshClaudePlan();
    refreshCursorPlan();
    refreshGeminiPlan();
    refreshCustomPlans();
  }, [refreshGrokPlan, refreshCodexPlan, refreshClaudePlan, refreshCursorPlan, refreshGeminiPlan, refreshCustomPlans]);

  useEffect(() => {
    const well = modelWellRef.current;
    if (!well) return;
    const active = well.querySelector('[aria-selected="true"]');
    if (!(active instanceof HTMLElement)) return;
    const wellRect = well.getBoundingClientRect();
    const itemRect = active.getBoundingClientRect();
    if (itemRect.top < wellRect.top) {
      well.scrollTop -= wellRect.top - itemRect.top;
    } else if (itemRect.bottom > wellRect.bottom) {
      well.scrollTop += itemRect.bottom - wellRect.bottom;
    }
  }, [session?.model, session?.provider, session?.routingMode, session?.customBotId, modelQuery]);

  useEffect(() => {
    const onPointer = (event: MouseEvent) => {
      const target = event.target;
      if (!(target instanceof Node)) return;
      if (root.current?.contains(target)) return;
      if (target instanceof Element && target.closest("[data-session-setup]")) return;
      onClose();
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    document.addEventListener("mousedown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [onClose]);

  const receipt = useReceipt(session?.id ?? "");
  if (!session) return null;
  const changingTurn = session.status === "running" || session.status === "needs-input";
  let dispatched = receipt.dispatch;
  if (changingTurn && dispatched) {
    let assistantId: string | undefined;
    for (let i = session.messages.length - 1; i >= 0; i--) {
      const message = session.messages[i];
      if (message.role === "user") break;
      if (message.role === "assistant" && !message.kind) { assistantId = message.id; break; }
    }
    if (assistantId !== dispatched.assistantId) dispatched = undefined;
  }
  const windowAck = receipt.window?.model === session.model && session.provider === "grok" ? receipt.window : undefined;
  const bot = session.customBotId
    ? settings.customBots.find((item) => item.id === session.customBotId)
    : undefined;
  const project = projects.find((item) => item.id === session.projectId);
  const localRoot = primaryFolder(project, folderExists)?.path ?? "";
  const environmentKind = sessionEnvironmentKind(session.environment);
  const chooseEnvironment = async (kind: "local" | "worktree") => {
    setEnvironmentBusy(kind);
    setEnvironmentNote("");
    try {
      const result = await setSessionEnvironment(kind);
      setEnvironmentNote(result.message);
    } finally {
      setEnvironmentBusy(null);
    }
  };
  // A Cursor chat draws on the pool its model bills to. Read as plain
  // "cursor", the tide had no Cursor plan to read and fell back to a budget
  // over both pools, or mapped to the API pool. A Gemini chat draws on
  // Gemini, Argon, or the Claude and GPT pool the same way.
  const focus: ProviderId | `bot:${string}` | CursorWatchKey | AgyWatchKey = bot
    ? `bot:${bot.id}`
    : session.provider === "cursor"
      ? cursorWatchLane(session.model)
      : session.provider === "gemini"
        ? agyWatchKey(session.model)
        : session.provider;
  const tidePlans = { grok: grokPlan, codex: codexPlan, claude: claudePlan, cursor: cursorPlan, gemini: geminiPlan, custom: customPlans };
  const tideRow = { focus, provider: session.provider, key: bot?.id ?? focus };
  const showTide = setupPaintsTide(session.provider, leftoverForCard(tideRow, tidePlans));
  const used = showTide
    ? vendorTidePercent(
        tideRow,
        tidePlans,
        usage ?? [],
        settings.usageBudgets[session.provider],
        bot,
      )
    : undefined;
  const stockTint =
    session.provider !== "custom" ? vendorTint(session.provider, settings.llms[session.provider]) : undefined;
  const vendorColor =
    bot?.color ?? stockTint ?? `var(--${session.provider === "custom" ? "custom" : session.provider})`;
  const thinking = effortsFor(session.provider, session.model);
  // Sheet can show a default level; persist only when the user picks one.
  const shownEffort = thinking.some((item) => item.id === session.effort)
    ? session.effort
    : withEffort(session.provider, session.model, session.effort ?? null);
  const selectedPermission = PERMISSIONS.find((item) => item.id === session.mode) ?? PERMISSIONS[0];
  const selectedSandbox = SANDBOXES.find((item) => item.id === session.sandbox) ?? SANDBOXES[0];
  const routeLabel = session.routingMode === "auto"
    ? `Auto${session.routingDecision?.reason ? ` · ${session.routingDecision.reason}` : ""}`
    : "";
  const contextSizes = contextWindowsFor(session.provider, session.model);
  const selectedWindow = contextWindowFor(
    session.provider,
    session.model,
    bot ? customEndpoint(bot, session.model).contextWindow : undefined,
    session.customBotId,
    session.contextWindow,
  );
  const modelQueryNeedle = modelQuery.trim().toLowerCase();
  const offeredCustom = session.provider === "custom" ? customBotModels(bot) : [];
  const offeredStock =
    session.routingMode !== "auto" && session.provider !== "custom"
      ? modelsForPicker(session.provider)
      : [];
  const customModels = offeredCustom.filter((id) => {
    const parsed = parseModelId(id);
    return modelMatchesQuery([id, modelChipLabel(parsed), parsed.maker ? makerLabel(parsed.maker) : ""], modelQueryNeedle);
  });
  const stockModels = offeredStock.filter((model) =>
    modelMatchesQuery([model.id, modelName(session.provider, model.id)], modelQueryNeedle),
  );
  const offeredModelCount =
    session.routingMode === "auto"
      ? 0
      : session.provider === "custom"
        ? offeredCustom.length
        : offeredStock.length;
  const visibleModelCount =
    session.provider === "custom" ? customModels.length : stockModels.length;
  const showModelFilter = session.routingMode !== "auto" && offeredModelCount > MODEL_FILTER_THRESHOLD;

  return (
    <div
      className={`session-setup vendor-${session.provider}${showTide ? "" : " tide-unknown"}`}
      ref={root}
      data-session-setup
      style={{
        ["--setup-vendor" as string]: vendorColor,
        ...(typeof used === "number" ? { ["--setup-used" as string]: `${Math.round(used)}%` } : {}),
      }}
    >
      <div className="setup-tide" aria-hidden="true">
        <span className="setup-tide-water" />
        <span className="setup-tide-wave one" />
        <span className="setup-tide-wave two" />
        <span className="setup-tide-glint" />
      </div>
      <header className="setup-intro">
        <div>
          <strong>Chat settings</strong>
        </div>
        <button className="setup-close" type="button" aria-label="Close model and chat settings" onClick={onClose}>
          ×
        </button>
      </header>

      <div className="setup-top-grid">
        <section className="setup-card setup-model-card">
          <div className="setup-heading">
            <div>
              <strong>Model</strong>
            </div>
          </div>

          <div className="setup-subgroup">
            <div className="section-label">Provider</div>
            <div className="setup-effort setup-segment setup-vendors" role="listbox" aria-label="Vendor">
              <button
                className={session.routingMode === "auto" ? "on" : undefined}
                type="button"
                aria-selected={session.routingMode === "auto"}
                disabled={changingTurn} onClick={() => setSessionRoutingMode("auto")}
              >
                <span className="setup-provider-dot" aria-hidden="true" />
                Auto
              </button>
              {SETUP_VENDORS.filter((id) => vendorEnabled(settings.llms[id])).map((id) => {
                const on = session.routingMode !== "auto" && session.provider === id;
                const tint = vendorTint(id, settings.llms[id]);
                const pct = vendorLeftoverBadge(id, tidePlans, settings);
                return (
                  <button
                    key={id}
                    className={`${id}${on ? " on" : ""}`}
                    type="button"
                    aria-selected={on}
                    style={tint ? { ["--setup-chip" as string]: tint } : undefined}
                    disabled={changingTurn} onClick={() => setSessionVendor(id)}
                  >
                    <span className="setup-provider-dot" aria-hidden="true" />
                    {vendorLabel(id, settings.llms[id])}
                    {pct ? <span className="setup-vendor-leftover">{pct}</span> : null}
                  </button>
                );
              })}
              {!hasAttachedLlm(settings) && (
                <button type="button" onClick={() => openSettings("llms")}>
                  Attach LLM
                </button>
              )}
              {settings.customBots.filter((bot) => customBotEnabled(bot)).map((bot) => {
                const pct = vendorLeftoverBadge(`bot:${bot.id}`, tidePlans, settings);
                return (
                  <button
                    key={bot.id}
                    className={`custom${session.customBotId === bot.id ? " on" : ""}`}
                    type="button"
                    aria-selected={session.customBotId === bot.id}
                    style={{ ["--setup-chip" as string]: bot.color }}
                    disabled={changingTurn} onClick={() => setSessionVendor("custom", bot.id)}
                  >
                    <span className="setup-provider-dot" aria-hidden="true" />
                    {bot.name}
                    {pct ? <span className="setup-vendor-leftover">{pct}</span> : null}
                  </button>
                );
              })}
            </div>
            {routeLabel ? <p className="setup-note">{routeLabel}</p> : null}
          </div>

          <div className="setup-subgroup setup-models-block">
            <div className="section-label">
              <span>Available models</span>
              {showModelFilter ? (
                <span className="setup-model-count">
                  {modelQueryNeedle ? `${visibleModelCount} of ${offeredModelCount}` : `${offeredModelCount}`}
                </span>
              ) : null}
            </div>
            {showModelFilter ? (
              <input
                type="search"
                className="setup-model-filter"
                placeholder="Filter models"
                aria-label="Filter models"
                value={modelQuery}
                onChange={(event) => setModelQuery(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Escape" && modelQuery) {
                    event.stopPropagation();
                    setModelQuery("");
                  }
                }}
              />
            ) : null}
            {/* A custom chat's models are the ones approved on its own bot, not
                a stock catalogue. One connection can serve several — Synthetic
                sells many behind one key — and this is where a chat picks.
                The well owns scrolling so long lists never stretch the sheet. */}
            <div className="setup-model-well" ref={modelWellRef}>
              {session.routingMode === "auto" ? (
                <div className="setup-auto-card" role="status" aria-live="polite">
                  <div className="setup-label-row">
                    <strong>
                      Auto picks {modelName(session.provider, session.model)}
                    </strong>
                    <InfoTip
                      label="What is Auto routing?"
                      text="Workhorse chooses the connected model with the best fit and headroom for each turn. Pick a provider above to pin a specific model."
                    />
                  </div>
                  {session.routingDecision?.reason ? <span>{session.routingDecision.reason}</span> : null}
                </div>
              ) : session.provider === "custom" ? (
                modelQueryNeedle && customModels.length === 0 ? (
                  <p className="setup-model-empty">No models match.</p>
                ) : (
                  <div className="setup-effort setup-models setup-model-list" role="listbox" aria-label="Model">
                    {customModels.map((id) => {
                      const on = session.model === id;
                      const parsed = parseModelId(id);
                      return (
                        <button
                          key={id}
                          className={on ? "on" : undefined}
                          type="button"
                          aria-selected={on}
                          title={id}
                          disabled={changingTurn} onClick={() => setSessionModel("custom", id, bot?.id)}
                        >
                          <strong>{modelChipLabel(parsed)}</strong>
                          <span>
                            {id === bot?.model
                              ? "default"
                              : parsed.alias
                                ? "routes to best"
                                : parsed.maker
                                  ? makerLabel(parsed.maker)
                                  : ""}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )
              ) : modelQueryNeedle && stockModels.length === 0 ? (
                <p className="setup-model-empty">No models match.</p>
              ) : (
                <div className="setup-effort setup-models setup-model-list" role="listbox" aria-label="Model">
                  {stockModels.map((model) => {
                    const on =
                      session.model === model.id ||
                      (session.provider === "cursor" && cursorFamilyId(session.model) === model.id);
                    return (
                      <button
                        key={model.id}
                        className={on ? "on" : undefined}
                        type="button"
                        aria-selected={on}
                        disabled={changingTurn} onClick={() => setSessionModel(session.provider, model.id)}
                      >
                        <strong>{modelName(session.provider, model.id)}</strong>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </section>

        <div className="setup-compact-stack">
          <section className="setup-card setup-request-card" aria-label="Adapter request">
            <strong>{changingTurn ? "Current turn" : "Last request"}</strong>
            {dispatched ? <span className="row-meta" data-request-model={dispatched.model}>
              {dispatched.provider} · {dispatched.model} · {dispatched.effort ?? "default effort"} · {dispatched.mode ?? "default mode"} · {dispatched.sandbox ?? "default sandbox"} · {dispatched.servers} MCP {dispatched.servers === 1 ? "server" : "servers"}
              {dispatched.contextWindow ? " · " + formatWindow(dispatched.contextWindow) + " requested" : ""}
            </span> : <span className="row-meta">No request recorded in this window yet.</span>}
            <span className="row-meta">{changingTurn
              ? "Finish or stop this turn before switching models, speed or effort. Changing access or Blender stops this turn."
              : "Changes apply to the next request."}</span>
          </section>
          <section className="setup-card setup-environment-card">
            <div className="setup-heading compact">
              <div className="setup-label-row">
                <strong>Workspace</strong>
                <InfoTip
                  label="What is Workspace?"
                  text="Local folder shares your project directory directly. Isolated worktree creates a separate Git branch for this chat."
                />
              </div>
            </div>
            <div className="setup-effort setup-segment setup-environments" role="listbox" aria-label="Environment">
              <button
                className={environmentKind === "local" ? "on" : undefined}
                type="button"
                aria-selected={environmentKind === "local"}
                disabled={changingTurn || environmentKind === "local" || environmentBusy !== null}
                onClick={() => void chooseEnvironment("local")}
              >
                {environmentBusy === "local" ? "Opening…" : "Local folder"}
              </button>
              <button
                className={environmentKind === "worktree" ? "on" : undefined}
                type="button"
                aria-selected={environmentKind === "worktree"}
                disabled={changingTurn || environmentKind === "worktree" || !localRoot || environmentBusy !== null}
                title={localRoot ? "Create an isolated Git worktree for this chat" : "Link a project folder first"}
                onClick={() => void chooseEnvironment("worktree")}
              >
                {environmentBusy === "worktree" ? "Creating…" : "Isolated worktree"}
              </button>
            </div>
            {(environmentNote || localRoot) && (
              <p className="setup-note">
                {environmentNote ||
                  (environmentKind === "worktree" && session.environment?.kind === "worktree"
                    ? session.environment.path
                    : localRoot)}
              </p>
            )}
          </section>

          <section className="setup-card setup-reply-card">
            <div className="setup-heading compact">
              <div>
                <strong>Reply</strong>
              </div>
            </div>
            {session.routingMode !== "auto" && supportsFastMode(session.provider, session.model) && (
              <div className="setup-subgroup">
                <div className="section-label setup-label-row">
                  <span>Fast</span>
                  <InfoTip
                    label="What is Fast?"
                    text={
                      session.provider === "cursor"
                        ? "Prefer Cursor’s faster launch slug when the model lists one."
                        : "Ask the vendor for its faster path when this model offers it."
                    }
                  />
                </div>
                <div className="setup-effort setup-segment setup-fast" role="listbox" aria-label="Fast">
                  <button
                    type="button"
                    className={!session.fastMode ? "on" : undefined}
                    aria-selected={!session.fastMode}
                    disabled={changingTurn} onClick={() => setSessionFastMode(false)}
                  >
                    Off
                  </button>
                  <button
                    type="button"
                    className={session.fastMode ? "on" : undefined}
                    aria-selected={Boolean(session.fastMode)}
                    disabled={changingTurn} onClick={() => setSessionFastMode(true)}
                  >
                    Fast
                  </button>
                </div>
              </div>
            )}
            {/* On Auto the level is picked with the model on every send — quick
                at low, deep at high — so a fixed control here would promise a
                level the next message may not keep. */}
            <div className="setup-subgroup">
              <div className="section-label setup-label-row">
                <span>Reasoning level</span>
                {session.routingMode === "auto" ? (
                  <InfoTip
                    label="What is Reasoning level?"
                    text="Picked with the model for each message. Choose a provider above to set it yourself."
                  />
                ) : null}
              </div>
              {session.routingMode === "auto" ? null : thinking.length > 0 ? (
                <div className="setup-effort setup-segment" role="listbox" aria-label="Thinking">
                  {thinking.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      className={item.id === shownEffort ? "on" : undefined}
                      aria-selected={item.id === shownEffort}
                      disabled={changingTurn} onClick={() => setSessionEffort(item.id as EffortLevel)}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
              ) : null}
            </div>
            {contextSizes.length > 1 && (
              <div className="setup-subgroup">
                <div className="section-label setup-label-row">
                  <span>Context</span>
                  <InfoTip label="What is Context?" text="How much this chat can hold." />
                </div>
                <div className="setup-effort setup-segment setup-context" role="listbox" aria-label="Context window">
                  {contextSizes.map((size) => (
                    <button
                      key={size}
                      type="button"
                      className={size === (windowAck?.effective ?? selectedWindow) ? "on" : undefined}
                      aria-selected={size === (windowAck?.effective ?? selectedWindow)}
                      onClick={() => setSessionContextWindow(size)}
                    >
                      {formatWindow(size)}
                    </button>
                  ))}
                </div>
                <div className="row-meta" role="status" data-context-state={windowAck?.status ?? "next"}>
                  {windowAck?.status === "pending" ? "Requesting " + formatWindow(windowAck.requested) + "…"
                    : windowAck?.status === "accepted" ? "Grok acknowledged " + formatWindow(windowAck.requested) + "."
                    : windowAck?.status === "rejected" ? <>
                      Grok did not confirm {formatWindow(windowAck.requested)}.
                      {windowAck.effective ? " Last confirmed " + formatWindow(windowAck.effective) + "." : " Current size unknown."}
                      {" "}<button type="button" className="tiny" onClick={() => setSessionContextWindow(windowAck.requested)}>Retry</button>
                    </> : "Requested on the next turn."}
                </div>
              </div>
            )}
          </section>

          <section className="setup-card">
            <div className="setup-choice-title setup-label-row">
              <strong>File access</strong>
              <InfoTip
                label="What is File access?"
                text="Full access can write anywhere. Workspace only keeps writes inside the linked folder. Read-only blocks edits. Strict restricts writes and network."
              />
            </div>
            <div className="setup-effort setup-segment" role="radiogroup" aria-label="File access">
              {SANDBOXES.map((item) => (
                <button
                  key={item.id}
                  className={session.sandbox === item.id ? "on" : undefined}
                  type="button"
                  role="radio"
                  aria-checked={session.sandbox === item.id}
                  onClick={() => setSandbox(item.id)}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </section>

          <section className="setup-card setup-blender-card">
            <div className="setup-switch-row">
              <span className="setup-label-row">
                <strong>Blender</strong>
                <InfoTip
                  label="What is Blender?"
                  text={
                    BLENDER_PRESET.permissionWarning ??
                    "Blender stays off until you turn it on here. The next turn can then run Python inside Blender."
                  }
                />
              </span>
              <button
                className={`setup-switch${presetOn(session.presets, "blender") ? " on" : ""}`}
                type="button"
                role="switch"
                aria-checked={presetOn(session.presets, "blender")}
                onClick={() => setChatPreset("blender", !presetOn(session.presets, "blender"))}
              >
                <span className="setup-switch-track" aria-hidden="true" />
                <span>{presetOn(session.presets, "blender") ? "On" : "Off"}</span>
              </button>
            </div>
          </section>
        </div>

        <section className="setup-card setup-access-card">
          <div className="setup-heading">
            <div className="setup-label-row">
              <strong>Access</strong>
              {session.hidden ? (
                <InfoTip
                  label="Worker access seat"
                  text="Copied from the parent chat when this worker started. Changing it here is yours — orchestration cannot retune this seat."
                />
              ) : null}
            </div>
          </div>
          <p className="setup-posture">{selectedPermission.label} · {selectedSandbox.label}</p>
          <div className="setup-block">
            <div className="setup-choice-title setup-label-row">
              <strong>Approval behavior</strong>
              <InfoTip
                label="What is Approval behavior?"
                text="Ask each time confirms tools before running. Accept edits auto-allows file changes. Always allow skips ordinary prompts. Plan mode investigates without editing."
              />
            </div>
            <div className="setup-effort setup-segment" role="radiogroup" aria-label="Approval behavior">
              {PERMISSIONS.map((item) => (
                <button
                  key={item.id}
                  className={session.mode === item.id ? "on" : undefined}
                  type="button"
                  role="radio"
                  aria-checked={session.mode === item.id}
                  onClick={() => setMode(item.id)}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>
          <ComputerSeatCard
            choice={computerChoiceForChat({
              computer: session.computer,
              held: session.computerHold === true,
              modelAlways: computerModelIsAlways(settings.computerAlways, session.provider, session.model, session.customBotId),
            })}
            worker={session.hidden === true}
            onChange={setComputer}
          />
        </section>
      </div>
    </div>
  );
}
