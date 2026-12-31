/** Serialize work for one chat. Keep only unsettled queues, even on failure.
 * An older completion cannot remove a successor that is already queued. */
export function enqueueSession<T>(
  tails: Map<string, Promise<void>>,
  id: string,
  task: () => Promise<T>,
): Promise<T> {
  const run = (tails.get(id) ?? Promise.resolve()).then(task);
  const release = () => {
    if (tails.get(id) === tail) tails.delete(id);
  };
  const tail = run.then(release, release);
  tails.set(id, tail);
  return run;
}
