import { useDelivery } from "../lib/permission-delivery";
import { modeLabel, sandboxLabel } from "../lib/commands";
import { permissionCardSubject } from "../lib/orchestration-ui";
import { describeElevation } from "../lib/permissions";
import { providerById } from "../lib/providers";
import { deskInk, vendorLabel } from "../lib/settings";
import { useStoreSelector } from "../lib/store";
import { samePermissionBarDesk, selectPermissionBarDesk } from "../lib/store-select";
import { formatPermissionDetail, permissionActionLabel } from "../lib/tool-labels";

export function PermissionCard() {
  const {
    request,
    queueCount,
    child,
    parent,
    settings,
    activeSessionId,
    answerPermission,
    selectSession,
  } = useStoreSelector(selectPermissionBarDesk, samePermissionBarDesk);
  const delivery = useDelivery(request);
  const sending = delivery === "sending";
  if (!request) return null;
  const provider = providerById(request.provider);
  const stock = request.provider !== "custom" ? settings.llms[request.provider] : undefined;
  const label =
    request.provider !== "custom"
      ? vendorLabel(request.provider, stock)
      : settings.customBots.find((bot) => bot.id === child?.customBotId)?.name ?? provider.name;
  const tint = child ? deskInk(child, settings) : undefined;
  const subject = permissionCardSubject(child, parent, label);
  const elevate = request.kind === "elevate" && request.elevate;
  const action = permissionActionLabel(request.tool);
  const detail = [
    elevate && child && request.elevate ? describeElevation(child, request.elevate) : "",
    formatPermissionDetail(request.detail, request.path),
    request.preview ?? "",
  ]
    .filter(Boolean)
    .join(" — ");
  const nextMode = request.elevate?.mode ? modeLabel(request.elevate.mode) : null;
  const nextBox = request.elevate?.sandbox ? sandboxLabel(request.elevate.sandbox) : null;
  const canOpenWorker = Boolean(request.sessionId && request.sessionId !== activeSessionId && child);

  return (
    <div
      className={`palette-overlay permission-overlay${elevate ? " elevate-overlay" : ""}`}
      role="dialog"
      aria-modal="true"
    >
      <div className={`permission-card${elevate ? " elevate-card" : ""}`}>
        <div className="session-who">
          <span className={`dot ${request.provider}`} style={tint ? { background: tint } : undefined} />
          <span className="eyebrow">
            {elevate ? `${label} · Elevate` : `${label} · ${modeLabel(child?.mode ?? "ask")}`}
          </span>
          {subject.role ? <span className="permission-role">{subject.role}</span> : null}
          {queueCount > 1 ? (
            <span className="permission-queue">1 of {queueCount} waiting</span>
          ) : null}
        </div>
        {subject.isSubagent && subject.parentTitle ? (
          <span className="permission-parent">From {subject.parentTitle}</span>
        ) : null}
        <strong>{elevate ? `${subject.who} needs more access` : `${subject.who} wants to ${action}`}</strong>
        {detail ? <span className="permission-detail">{detail}</span> : null}
        {sending && <span role="status">Sending decision…</span>}
        {delivery === "failed" && <span role="alert">Couldn’t confirm delivery. Choose again to retry.</span>}
        <div className="actions">
          {canOpenWorker ? (
            <button className="tiny permission-jump" type="button" onClick={() => selectSession(request.sessionId)}>
              Open worker
            </button>
          ) : null}
          <button className="tiny deny" type="button" disabled={sending} onClick={() => answerPermission(request.id, "deny")}>
            Deny
          </button>
          {elevate ? (
            <button className="primary" type="button" disabled={sending} onClick={() => answerPermission(request.id, "session")}>
              {nextMode && nextBox ? `Elevate to ${nextMode} · ${nextBox}` : "Elevate"}
            </button>
          ) : (
            <>
              <button className="ghost" type="button" disabled={sending} onClick={() => answerPermission(request.id, "once")}>
                Allow once
              </button>
              <button className="primary" type="button" disabled={sending} onClick={() => answerPermission(request.id, "session")}>
                Allow for session
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
