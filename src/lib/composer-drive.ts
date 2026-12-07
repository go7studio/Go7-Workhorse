export type ComposerDrive = {
  id: number;
  sessionId: string;
  text: string;
  caret: number;
  /** Run the composer's Enter key on this draft after the caret is in place. */
  enter?: boolean;
  /** Highlighted palette row. Enter uses this instead of the top match. */
  highlight?: number;
  /** Open the description pop on the first finished command bubble. */
  tip?: boolean;
};

let current: ComposerDrive | null = null;
let seq = 0;
const listeners = new Set<(drive: ComposerDrive) => void>();

export function currentComposerDrive(): ComposerDrive | null {
  return current;
}

export function driveComposer(input: Omit<ComposerDrive, "id">): ComposerDrive {
  const drive = { ...input, id: ++seq };
  current = drive;
  for (const listener of listeners) listener(drive);
  return drive;
}

export function subscribeComposerDrive(listener: (drive: ComposerDrive) => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
