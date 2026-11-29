/**
 * Several delete calls that arrive together become one desk write.
 * A burst used to start one full-state save per chat. The saves piled up,
 * the window stopped answering, and each caller gave up at its own timeout.
 * The hold is long enough to catch one burst and short enough that a single
 * delete still feels immediate.
 */
export function createDeleteLane<T, R>(
  apply: (batch: readonly T[]) => Promise<readonly R[]>,
  holdMs = 75,
): (item: T) => Promise<R> {
  let pending: Array<{ item: T; resolve: (value: R) => void; reject: (error: unknown) => void }> = [];
  let running = false;

  const kick = () => {
    if (running) return;
    running = true;
    void drain();
  };

  async function drain(): Promise<void> {
    try {
      while (pending.length > 0) {
        if (holdMs > 0) await new Promise((resolve) => setTimeout(resolve, holdMs));
        const wave = pending;
        pending = [];
        if (wave.length === 0) continue;
        try {
          const results = await apply(wave.map((row) => row.item));
          wave.forEach((row, index) => {
            row.resolve(results[index] as R);
          });
        } catch (error) {
          for (const row of wave) row.reject(error);
        }
      }
    } finally {
      running = false;
      if (pending.length > 0) kick();
    }
  }

  return (item) =>
    new Promise((resolve, reject) => {
      pending.push({ item, resolve, reject });
      kick();
    });
}
