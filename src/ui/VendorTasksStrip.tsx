import { useEffect, useState } from "react";
import { formatWorked } from "../lib/turns";
import {
  groupVendorTasks,
  vendorTaskElapsedMs,
  vendorTaskStatusLabel,
  type VendorBackgroundTask,
} from "../lib/vendor-tasks";

function TaskRow({
  task,
  now,
  onStop,
  onDismiss,
}: {
  task: VendorBackgroundTask;
  now: number;
  onStop?: (taskId: string) => void;
  onDismiss?: (taskId: string) => void;
}) {
  const elapsed = formatWorked(vendorTaskElapsedMs(task, now));
  const status = vendorTaskStatusLabel(task.status);
  const live = task.status === "running";
  const tip = [task.command || task.name, task.outputTail].filter(Boolean).join("\n");
  return (
    <div className={`vendor-task${live ? " live" : ""} ${task.status}`} title={tip}>
      <span className="vendor-task-kind">{task.kind === "watcher" ? "Monitor" : "Task"}</span>
      <span className="vendor-task-name">{task.name}</span>
      <span className="vendor-task-meta">
        {elapsed}
        {status ? ` · ${status}` : ""}
      </span>
      {live && onStop ? (
        <button
          type="button"
          className="tiny vendor-task-btn"
          title="Request cancellation of this turn and its workers. The vendor may keep background tasks running."
          aria-label={`Stop turn running ${task.name}`}
          onClick={() => onStop(task.id)}
        >
          Stop turn
        </button>
      ) : !live && onDismiss ? (
        <button
          type="button"
          className="tiny vendor-task-btn"
          aria-label={`Dismiss ${task.name}`}
          onClick={() => onDismiss(task.id)}
        >
          ×
        </button>
      ) : null}
    </div>
  );
}

export function VendorTasksStrip({
  tasks,
  onStop,
  onDismiss,
}: {
  tasks?: VendorBackgroundTask[];
  onStop?: (taskId: string) => void;
  onDismiss?: (taskId: string) => void;
}) {
  const grouped = groupVendorTasks(tasks);
  const live = grouped.tasks.some((item) => item.status === "running") || grouped.watchers.some((item) => item.status === "running");
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!live) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [live]);
  if (grouped.tasks.length === 0 && grouped.watchers.length === 0) return null;
  return (
    <div className="vendor-tasks" role="region" aria-label="Tasks and watchers">
      {grouped.tasks.length > 0 ? (
        <div className="vendor-tasks-group">
          <span className="vendor-tasks-label">Tasks {grouped.tasks.length}</span>
          {grouped.tasks.map((task) => (
            <TaskRow key={task.id} task={task} now={now} onStop={onStop} onDismiss={onDismiss} />
          ))}
        </div>
      ) : null}
      {grouped.watchers.length > 0 ? (
        <div className="vendor-tasks-group">
          <span className="vendor-tasks-label">Watchers {grouped.watchers.length}</span>
          {grouped.watchers.map((task) => (
            <TaskRow key={task.id} task={task} now={now} onStop={onStop} onDismiss={onDismiss} />
          ))}
        </div>
      ) : null}
    </div>
  );
}
