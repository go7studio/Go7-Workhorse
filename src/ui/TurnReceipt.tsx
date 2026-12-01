import { memo, useState } from "react";
import { brainCaption } from "../lib/session";
import { useStoreSelector, type Store } from "../lib/store";
import { buildTurnReceipt, workerMatchesMarker, type TurnReceiptWorker } from "../lib/turn-receipt";
import type { TranscriptBlock } from "../lib/turns";
import { formatVerificationBadge } from "../lib/worker-verify";
import { crewWorkerName } from "./WorkPopout";

function sameStringList(left: string[] | undefined, right: string[] | undefined): boolean {
  if (left === right) return true;
  if ((left?.length ?? 0) !== (right?.length ?? 0)) return false;
  return (left ?? []).every((item, index) => item === right?.[index]);
}

function sameReceiptWorkers(left: TurnReceiptWorker[], right: TurnReceiptWorker[]): boolean {
  if (left === right) return true;
  if (left.length !== right.length) return false;
  return left.every((item, index) => {
    const other = right[index];
    return (
      item.childId === other?.childId &&
      item.name === other?.name &&
      item.model === other?.model &&
      item.status === other?.status &&
      item.folder === other?.folder &&
      item.leftInFolder === other?.leftInFolder &&
      sameStringList(item.changedFiles, other?.changedFiles) &&
      sameStringList(item.conflictFiles, other?.conflictFiles) &&
      item.verification?.label === other?.verification?.label &&
      item.verification?.tone === other?.verification?.tone &&
      item.verification?.title === other?.verification?.title
    );
  });
}

function receiptWorkersFromStore(
  store: Store,
  subagents: Extract<TranscriptBlock, { type: "reply" }>["subagents"],
): TurnReceiptWorker[] {
  return subagents.map((marker) => {
    const child = marker.subagentSessionId
      ? store.sessions.find((item) => item.id === marker.subagentSessionId)
      : undefined;
    const sameRun = workerMatchesMarker(marker, child);
    const verification = sameRun ? formatVerificationBadge(child?.agentRun?.verification) : null;
    const model = child
      ? brainCaption(
          {
            provider: child.provider,
            model: child.model,
            ...(child.customBotId ? { customBotId: child.customBotId } : {}),
          },
          store.settings.customBots,
          store.settings.llms,
        ).name
      : undefined;
    const status = sameRun
      ? child?.agentRun?.status || child?.status || marker.toolStatus || "completed"
      : marker.toolStatus || "completed";
    const folder = sameRun
      ? (child?.environment?.kind === "worktree" ? child.environment.path : child?.boundFolder)
      : undefined;
    const changedFiles = sameRun ? child?.agentRun?.changedFiles : undefined;
    const conflictFiles = sameRun ? child?.agentRun?.conflictFiles : undefined;
    const leftInFolder = sameRun ? child?.agentRun?.leftInFolder?.files : undefined;
    return {
      childId: marker.subagentSessionId ?? marker.id,
      name: crewWorkerName(marker, child),
      ...(model ? { model } : {}),
      status,
      ...(folder ? { folder } : {}),
      ...(changedFiles?.length ? { changedFiles } : {}),
      ...(conflictFiles?.length ? { conflictFiles } : {}),
      ...(typeof leftInFolder === "number" && leftInFolder > 0 ? { leftInFolder } : {}),
      ...(verification ? { verification } : {}),
    };
  });
}

function workerCountSummary(workers: TurnReceiptWorker[]): string {
  const done = workers.filter((w) => w.status === "completed" || w.status === "done" || w.status === "idle").length;
  const failed = workers.filter((w) => w.status === "failed" || w.verification?.tone === "fail").length;
  if (failed > 0) return `${workers.length} ${workers.length === 1 ? "worker" : "workers"} · ${failed} failed`;
  if (done === workers.length) return `${workers.length} ${workers.length === 1 ? "worker" : "workers"}`;
  return `${done}/${workers.length} workers`;
}

function formatWorkerStatusTag(status: string): string {
  if (status === "timed-out") return "timed out";
  if (status === "budget-exceeded") return "stopped";
  return status;
}

export const TurnReceipt = memo(function TurnReceipt({
  block,
  cwd,
  onOpenFile,
  onOpenThread,
}: {
  block: Extract<TranscriptBlock, { type: "reply" }>;
  cwd?: string;
  onOpenFile?: (filePath: string) => void;
  onOpenThread?: (sessionId: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const workers = useStoreSelector(
    (store) => receiptWorkersFromStore(store, block.subagents),
    sameReceiptWorkers,
  );
  const receipt = buildTurnReceipt(block, { cwd, workers });
  if (!receipt) return null;

  return (
    <div className="turn-receipt" data-verify={receipt.verifyState}>
      <button
        type="button"
        className="turn-receipt-bar"
        aria-expanded={open}
        onClick={() => setOpen((current) => !current)}
      >
        <span className="turn-receipt-summary">
          {receipt.files.length > 0 ? (
            <span className="turn-receipt-chip">
              {receipt.files.length} {receipt.files.length === 1 ? "file" : "files"} edited
            </span>
          ) : null}
          {receipt.verifyLabel ? (
            <span className={`turn-receipt-badge ${receipt.verifyTone}`}>
              {receipt.verifyLabel}
            </span>
          ) : null}
          {receipt.workers.length > 0 ? (
            <span className="turn-receipt-chip">{workerCountSummary(receipt.workers)}</span>
          ) : null}
          {receipt.conflicts.length > 0 ? (
            <span className="turn-receipt-badge warn">
              {receipt.conflicts.length} {receipt.conflicts.length === 1 ? "overlap" : "overlaps"}
            </span>
          ) : null}
          {receipt.uncommittedCount > 0 ? (
            <span className="turn-receipt-chip">
              {receipt.uncommittedCount} uncommitted {receipt.uncommittedCount === 1 ? "file" : "files"}{" "}
              {receipt.uncommittedWorktrees === 1 ? "in 1 worktree" : `across ${receipt.uncommittedWorktrees} worktrees`}
            </span>
          ) : null}
        </span>
        <span className="turn-receipt-toggle" aria-hidden="true">
          {open ? "Hide ⌄" : "Receipt ›"}
        </span>
      </button>

      {open ? (
        <div className="turn-receipt-body">
          {receipt.files.length > 0 ? (
            <div className="turn-receipt-group">
              <div className="turn-receipt-heading">Files ({receipt.files.length})</div>
              <div className="turn-receipt-list">
                {receipt.files.map((file) => (
                  <button
                    key={file.path}
                    type="button"
                    className="turn-receipt-item turn-receipt-file"
                    title={file.path}
                    onClick={() => onOpenFile?.(file.path)}
                  >
                    <span className="turn-receipt-path">{file.displayPath}</span>
                    <span className={`turn-receipt-tag${file.failed ? " fail" : ""}`}>
                      {file.failed ? "failed" : file.kind}
                      {file.edits > 1 ? ` ×${file.edits}` : ""}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          ) : null}

          {receipt.commands.length > 0 || receipt.verifyState === "unverified" ? (
            <div className="turn-receipt-group">
              <div className="turn-receipt-heading">Checks & commands</div>
              {receipt.verifyState === "unverified" ? (
                <p className="turn-receipt-note">
                  No test, build, or typecheck command ran in this turn.
                </p>
              ) : null}
              {receipt.commands.length > 0 ? (
                <div className="turn-receipt-list">
                  {receipt.commands.map((cmd) => (
                    <div key={cmd.id} className="turn-receipt-item turn-receipt-cmd">
                      <span className={`turn-receipt-cmd-state ${cmd.status}`}>
                        {cmd.status === "passed" ? "pass" : cmd.status === "failed" ? "fail" : "live"}
                      </span>
                      <code title={cmd.label}>{cmd.label}</code>
                    </div>
                  ))}
                </div>
              ) : null}
            </div>
          ) : null}

          {receipt.workers.length > 0 ? (
            <div className="turn-receipt-group">
              <div className="turn-receipt-heading">Crew ({receipt.workers.length})</div>
              <div className="turn-receipt-list">
                {receipt.workers.map((worker) => (
                  <button
                    key={worker.childId}
                    type="button"
                    className="turn-receipt-item turn-receipt-worker"
                    onClick={() => onOpenThread?.(worker.childId)}
                  >
                    <span className="turn-receipt-worker-name">{worker.name}</span>
                    {worker.model ? <span className="turn-receipt-tag">{worker.model}</span> : null}
                    <span className={`turn-receipt-tag${worker.status === "failed" || worker.verification?.tone === "fail" ? " fail" : ""}`}>
                      {formatWorkerStatusTag(worker.status)}
                    </span>
                    {worker.leftInFolder && worker.leftInFolder > 0 ? (
                      <span className="turn-receipt-tag">{worker.leftInFolder} uncommitted</span>
                    ) : null}
                    {worker.verification ? (
                      <span className={`verify-badge ${worker.verification.tone}`} title={worker.verification.title}>
                        {worker.verification.label}
                      </span>
                    ) : null}
                  </button>
                ))}
              </div>
            </div>
          ) : null}

          {receipt.conflicts.length > 0 ? (
            <div className="turn-receipt-group">
              <div className="turn-receipt-heading">Overlaps ({receipt.conflicts.length})</div>
              <div className="turn-receipt-list">
                {receipt.conflicts.map((conflictPath) => (
                  <div key={conflictPath} className="turn-receipt-item turn-receipt-file">
                    <span className="turn-receipt-path">{conflictPath}</span>
                    <span className="turn-receipt-tag">overlap</span>
                  </div>
                ))}
              </div>
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
});
