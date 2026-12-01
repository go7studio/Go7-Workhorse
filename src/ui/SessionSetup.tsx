import { primaryFolder } from "../lib/project";
import { useEffect, useRef, useState } from "react";
import { customBotEnabled, customBotModels } from "../lib/custom-bots";
import { makerLabel, modelChipLabel, parseModelId } from "../lib/model-groups";
import { cursorFamilyId } from "../lib/cursor-catalog";
import { agyWatchKey, type AgyWatchKey } from "../lib/agy-usage";
import { cursorWatchLane, type CursorWatchKey } from "../lib/cursor-lane";
import { contextWindowFor, contextWindowsFor, defaultModel, effortsFor, formatWindow, modelName, modelsForPicker, supportsFastMode, withEffort } from "../lib/models";
import { vendorLeftoverBadge } from "../lib/orchestration-ui";
import { hasAttachedLlm, vendorEnabled, vendorLabel, vendorTint } from "../lib/settings";
import { BLENDER_PRESET, presetOn } from "../lib/environment-presets";
import { sessionEnvironmentKind } from "../lib/session-environment";
import { useActiveSession, useStore } from "../lib/store";
import { leftoverForCard, setupPaintsTide, vendorTidePercent } from "../lib/usage";
import type { EffortLevel, PermissionMode, ProviderId, SandboxProfile } from "../lib/types";
import { computerChoiceForChat, computerModelIsAlways } from "../lib/computer-seat";
import { ComputerSeatCard } from "./ComputerSeatCard";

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

function modelListed(needle: string, ...parts: string[]): boolean {
  if (!needle) return true;
  return parts.some((part) => part.toLowerCase().includes(needle));
}

export function SessionSetup({ onClose }: { onClose: () => void }) {
  const session = useActiveSession();
  const {
    setMode,
    setSandbox,
    setComputer,
    setSessionEffort,
    setSessionFastMode,
    setSessionContextWindow,
    setSessionEnvironment,
    setSessionModel,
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
  } = useStore();
  const root = useRef<HTMLDivElement>(null);
  const modelWellRef = useRef<HTMLDivElement>(null);
  const [environmentBusy, setEnvironmentBusy] = useState<"local" | "worktree" | null>(null);
  const [environmentNote, setEnvironmentNote] = useState("");
  const modelScope = `${session?.routingMode ?? ""}:${session?.provider ?? ""}:${session?.customBotId ?? ""}`;
  const [modelQuery, setModelQuery] = useState("");
  const [modelScopeSeen, setModelScopeSeen] = useState(modelScope);
  if (modelScopeSeen !== modelScope) {
    setModelScopeSeen(modelScope);
    setModelQuery("");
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

  useEffect(() => {
    const well = modelWellRef.current;
    const selected = well?.querySelector<HTMLElement>('[aria-selected="true"]');
    if (!well || !selected) return;
    const wellRect = well.getBoundingClientRect();
    const selectedRect = selected.getBoundingClientRect();
    if (selectedRect.top < wellRect.top) well.scrollTop -= wellRect.top - selectedRect.top;
    else if (selectedRect.bottom > wellRect.bottom) well.scrollTop += selectedRect.bottom - wellRect.bottom;
  }, [session?.model, session?.provider, session?.customBotId, session?.routingMode, modelQuery]);

  if (!session) return null;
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
    undefined,
    session.customBotId,
    session.contextWindow,
  );
  const modelQueryNeedle = modelQuery.trim().toLowerCase();
  const offeredStock =
    session.routingMode !== "auto" && session.provider !== "custom" ? modelsForPicker(session.provider) : [];
  const offeredCustom = session.provider === "custom" ? customBotModels(bot) : [];
  const stockModels = offeredStock.filter((model) =>
    modelListed(modelQueryNeedle, model.id, modelName(session.provider, model.id)),
  );
  const customModels = offeredCustom.filter((id) => {
    const parsed = parseModelId(id);
    return modelListed(
      modelQueryNeedle,
      id,
      modelChipLabel(parsed),
      parsed.maker ? makerLabel(parsed.maker) : "",
    );
  });
  const showModelFilter = offeredStock.length > 6 || offeredCustom.length > 6;
  const offeredCount = offeredStock.length + offeredCustom.length;
  const visibleCount = stockModels.length + customModels.length;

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
                onClick={() => setSessionRoutingMode("auto")}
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
                    onClick={() => setSessionModel(id, defaultModel(id).id)}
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
                    onClick={() =>
                      // Keep the model the chat is already on when this connection
                      // serves it, so switching back does not silently demote a
                      // chat from an approved model to the bot's default.
                      setSessionModel("custom", customBotModels(bot).includes(session.model) ? session.model : bot.model, bot.id)
                    }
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
              {session.routingMode !== "auto" && offeredCount > 0 ? (
                <span className="setup-model-count">
                  {modelQueryNeedle ? `${visibleCount} of ${offeredCount}` : offeredCount}
                </span>
              ) : null}
            </div>
            {showModelFilter ? (
              <input
                className="setup-model-filter"
                type="search"
                value={modelQuery}
                placeholder="Filter models"
                aria-label="Filter models"
                onChange={(event) => setModelQuery(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Escape" && modelQuery) {
                    event.stopPropagation();
                    event.preventDefault();
                    setModelQuery("");
                  }
                }}
              />
            ) : null}
            {/* A custom chat's models are the ones approved on its own bot, not
                a stock catalogue. One connection can serve several — Synthetic
                sells many behind one key — and this is where a chat picks.
                The well keeps the sheet one size; a long catalogue scrolls. */}
            <div className="setup-model-well" ref={modelWellRef}>
              {session.routingMode === "auto" ? (
                <div className="setup-auto-card" role="status" aria-live="polite">
                  <strong>
                    Auto picks {modelName(session.provider, session.model)}
                  </strong>
                  <span>
                    {session.routingDecision?.reason
                      || "Workhorse chooses the connected model with the best fit and headroom for each turn."}
                  </span>
                  <em>Choose a provider above to pin a specific model.</em>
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
                          onClick={() => setSessionModel("custom", id, bot?.id)}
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
                        onClick={() => setSessionModel(session.provider, model.id)}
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
          <section className="setup-card setup-environment-card">
            <div className="setup-heading compact">
              <div>
                <strong>Workspace</strong>
              </div>
            </div>
            <div className="setup-effort setup-segment setup-environments" role="listbox" aria-label="Environment">
              <button
                className={environmentKind === "local" ? "on" : undefined}
                type="button"
                aria-selected={environmentKind === "local"}
                disabled={environmentBusy !== null}
                onClick={() => void chooseEnvironment("local")}
              >
                {environmentBusy === "local" ? "Opening…" : "Local folder"}
              </button>
              <button
                className={environmentKind === "worktree" ? "on" : undefined}
                type="button"
                aria-selected={environmentKind === "worktree"}
                disabled={!localRoot || environmentBusy !== null}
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
                <div className="section-label">Fast</div>
                <div className="setup-effort setup-segment setup-fast" role="listbox" aria-label="Fast">
                  <button
                    type="button"
                    className={!session.fastMode ? "on" : undefined}
                    aria-selected={!session.fastMode}
                    onClick={() => setSessionFastMode(false)}
                  >
                    Off
                  </button>
                  <button
                    type="button"
                    className={session.fastMode ? "on" : undefined}
                    aria-selected={Boolean(session.fastMode)}
                    onClick={() => setSessionFastMode(true)}
                  >
                    Fast
                  </button>
                </div>
                <p className="row-meta">
                  {session.provider === "cursor"
                    ? "Prefer Cursor’s faster launch slug when the model lists one."
                    : "Ask the vendor for its faster path when this model offers it."}
                </p>
              </div>
            )}
            {/* On Auto the level is picked with the model on every send — quick
                at low, deep at high — so a fixed control here would promise a
                level the next message may not keep. */}
            <div className="setup-subgroup">
              <div className="section-label">Reasoning level</div>
              {session.routingMode === "auto" ? (
                <p className="row-meta">Picked with the model for each message. Choose a provider above to set it yourself.</p>
              ) : thinking.length > 0 ? (
                <div className="setup-effort setup-segment" role="listbox" aria-label="Thinking">
                  {thinking.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      className={item.id === shownEffort ? "on" : undefined}
                      aria-selected={item.id === shownEffort}
                      onClick={() => setSessionEffort(item.id as EffortLevel)}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
              ) : null}
            </div>
            {contextSizes.length > 1 && (
              <div className="setup-subgroup">
                <div className="section-label">Context</div>
                <div className="setup-effort setup-segment setup-context" role="listbox" aria-label="Context window">
                  {contextSizes.map((size) => (
                    <button
                      key={size}
                      type="button"
                      className={size === selectedWindow ? "on" : undefined}
                      aria-selected={size === selectedWindow}
                      onClick={() => setSessionContextWindow(size)}
                    >
                      {formatWindow(size)}
                    </button>
                  ))}
                </div>
                <p className="row-meta">How much this chat can hold.</p>
              </div>
            )}
          </section>

          <section className="setup-card">
            <div className="setup-choice-title">
              <strong>File access</strong>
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
              <strong>Blender</strong>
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
            <p className="setup-lede">{BLENDER_PRESET.permissionWarning}</p>
          </section>
        </div>

        <section className="setup-card setup-access-card">
          <div className="setup-heading">
            <div>
              <strong>Access</strong>
            </div>
          </div>
          <p className="setup-posture">{selectedPermission.label} · {selectedSandbox.label}</p>
          {session.hidden ? (
            <p className="setup-lede">
              Copied from the parent chat when this worker started. Changing it here is yours — orchestration cannot retune this seat.
            </p>
          ) : null}
          <div className="setup-block">
            <div className="setup-choice-title">
              <strong>Approval behavior</strong>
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
