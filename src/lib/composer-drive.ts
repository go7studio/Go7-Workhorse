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
  /** Dev verification of file references already linked to a check project. */
  attachPaths?: string[];
};

export type ComposerStage = {
  id: number;
  sessionId: string;
  text?: string;
  attachPaths?: string[];
};

/** A newly keyed composer can mount before its parent's layout cleanup. */
export function stageForSession(stage: ComposerStage | null, sessionId: string): ComposerStage | null {
  return stage?.sessionId === sessionId ? stage : null;
}

let current: ComposerDrive | null = null;
let seq = 0;
const listeners = new Set<(drive: ComposerDrive) => void>();

/** A remount must never replace a newer draft or send the same Enter again. */
export function takeComposerDrive(id: number): boolean {
  if (current?.id !== id) return false;
  current = null;
  return true;
}

export function driveComposer(input: Omit<ComposerDrive, "id">): ComposerDrive {
  const drive = { ...input, id: ++seq };
  current = drive;
  for (const listener of listeners) listener(drive);
  return drive;
}

export function subscribeComposerDrive(listener: (drive: ComposerDrive) => void): () => void {
  listeners.add(listener);
  if (current) listener(current);
  return () => {
    listeners.delete(listener);
  };
}
