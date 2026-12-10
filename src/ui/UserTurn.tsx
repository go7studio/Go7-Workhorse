import { memo, useEffect, useRef, useState } from "react";
import { splitGoalCommand } from "../lib/commands";
import { SlashText } from "./SlashText";
import { attachmentLabel, groupAttachments, imageSrc, isPicture } from "../lib/images";
import { peerPromptParts } from "../lib/session-bridge";
import { useStoreReader, useStoreSelector } from "../lib/store";
import { closeRewindAsk, showRewindAsk } from "./rewind-ask";
import type { ChatImage, ChatMessage } from "../lib/types";
import { ImageZoom } from "./ImageZoom";
import { isMediaNote, MediaNoteCard, noteIsParked, videoNoteFor } from "./MediaFocus";
import { usePhotoEdit } from "./PhotoEdit";
import { useMediaPaintReady } from "./MediaPaint";
import { MdPlayable, MessageBody } from "./MessageBody";
import { copyText } from "../lib/copy-text";
import { TimeStamp } from "./TimeStamp";
import { TurnActions } from "./TurnActions";

function DeferredChatImage({ image }: { image: ChatImage }) {
  const ready = useMediaPaintReady();
  const openPhoto = usePhotoEdit();
  if (!ready) return <span className="say-image-pending" aria-hidden="true" />;
  const src = imageSrc(image);
  return (
    <span className="say-photo">
      <ImageZoom className="say-image" src={src} alt={image.name} />
      <button type="button" className="say-photo-edit" onClick={() => openPhoto(image, src)}>Edit photo</button>
    </span>
  );
}

function DiskMedia({
  file,
  cwd,
  vendorSessionId,
  note,
}: {
  file: ChatImage;
  cwd?: string;
  vendorSessionId?: string;
  note?: ChatImage;
}) {
  const source = file.sourcePath?.trim() ?? "";
  if (file.kind === "audio" && !source && file.data) {
    return <audio className="md-audio" src={imageSrc(file)} controls preload="metadata" aria-label={file.name} />;
  }
  if ((file.kind === "audio" || file.kind === "video") && source) {
    const player = (
      <MdPlayable
        href={source}
        alt={file.name}
        kind={file.kind}
        cwd={cwd}
        vendorSessionId={vendorSessionId}
        caption={false}
      />
    );
    if (!note) return player;
    return (
      <div className="say-video">
        {player}
        <div className="say-video-mark">
          <MediaNoteCard image={note} />
          <em>Modified</em>
        </div>
      </div>
    );
  }
  return (
    <span className="say-file" title={file.name}>
      {file.name}
      <em>{attachmentLabel(file)}</em>
    </span>
  );
}

type UserTurnStore = {
  editing: boolean;
  requestEditMessage: (id: string) => void;
  clearEditMessage: () => void;
  resendFrom: (id: string, text: string) => void;
  forkFrom: (id: string) => void;
  rewindTo: (id: string) => void;
};

const sameUserTurnStore = (left: UserTurnStore, right: UserTurnStore) =>
  left.editing === right.editing &&
  left.requestEditMessage === right.requestEditMessage &&
  left.clearEditMessage === right.clearEditMessage &&
  left.resendFrom === right.resendFrom &&
  left.forkFrom === right.forkFrom &&
  left.rewindTo === right.rewindTo;

export const UserTurn = memo(function UserTurn({
  message,
  readOnly = false,
  cwd,
  vendorSessionId,
}: {
  message: ChatMessage;
  readOnly?: boolean;
  cwd?: string;
  vendorSessionId?: string;
}) {
  const store = useStoreSelector((desk) => ({
    editing: desk.editMessageId === message.id,
    requestEditMessage: desk.requestEditMessage,
    clearEditMessage: desk.clearEditMessage,
    resendFrom: desk.resendFrom,
    forkFrom: desk.forkFrom,
    rewindTo: desk.rewindTo,
  }), sameUserTurnStore);
  const editing = store.editing;
  const [draft, setDraft] = useState(message.text);
  const field = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (!editing) return;
    setDraft(message.text);
    requestAnimationFrame(() => {
      const el = field.current;
      if (!el) return;
      el.focus();
      el.style.height = "0px";
      el.style.height = `${Math.min(el.scrollHeight, 220)}px`;
      el.setSelectionRange(el.value.length, el.value.length);
});
  }, [editing, message.text]);

  if (editing && !readOnly) {
    return (
      <article className="turn user chat" data-turn-id={message.id}>
        <form
          className="prompt-edit"
          onSubmit={(event) => {
            event.preventDefault();
            store.resendFrom(message.id, draft);
          }}
        >
          <textarea
            ref={field}
            value={draft}
            aria-label="Edit prompt"
            onChange={(event) => {
              setDraft(event.target.value);
              const el = event.currentTarget;
              el.style.height = "0px";
              el.style.height = `${Math.min(el.scrollHeight, 220)}px`;
            }}
            onKeyDown={(event) => {
              if (event.key === "Escape") {
                event.preventDefault();
                store.clearEditMessage();
              }
              if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
                event.preventDefault();
                store.resendFrom(message.id, draft);
              }
            }}
          />
          <div className="prompt-edit-actions">
            <button type="button" onClick={() => store.clearEditMessage()}>
              Cancel
            </button>
            <button className="resend" type="submit" disabled={!draft.trim() && !(message.images && message.images.length)}>
              Resend
            </button>
          </div>
        </form>
      </article>
    );
  }

  const peer = peerPromptParts(message);
  const visible = peer?.text ?? message.text;
  const goal = splitGoalCommand(visible);
  return (
    <article className={`turn user chat${peer ? " peer" : ""}`} data-turn-id={message.id}>
      <div className="say-stack">
        <TimeStamp at={message.createdAt} />
        <div className="say">
          {peer ? <span className="peer-from">From {peer.fromTitle}</span> : null}
          {!peer && message.seat ? <span className="peer-from">@{message.seat}</span> : null}
          {message.teamAttachments?.length ? (
            <div className="say-images">
              {message.teamAttachments.map((file) => (
                <span key={file.id} className="say-file" title={file.name}>
                  {file.name}
                  <em>on @{file.on}'s desk</em>
                </span>
              ))}
            </div>
          ) : null}
          {message.images && message.images.length > 0 && (
            <div className="say-images">
              {groupAttachments(message.images).map((group) =>
                group.type === "folder" ? (
                  <span
                    key={`folder:${group.name}`}
                    className="say-file folder"
                    title={`${group.name} · ${group.files.length} files`}
                  >
                    {group.name}
                    <em>
                      {group.files.length} file{group.files.length === 1 ? "" : "s"}
                    </em>
                  </span>
                ) : isMediaNote(group.file) ? (
                  noteIsParked(group.file, message.images ?? [])
                    ? null
                    : <MediaNoteCard key={group.file.id} image={group.file} />
                ) : isPicture(group.file) ? (
                  <DeferredChatImage key={group.file.id} image={group.file} />
                ) : (
                  <DiskMedia key={group.file.id} file={group.file} cwd={cwd} vendorSessionId={vendorSessionId} note={videoNoteFor(group.file, message.images)} />
                ),
              )}
            </div>
          )}
          {goal ? (
            <p className="command-line">
              <SlashText text={goal.name} />
              {goal.rest}
            </p>
          ) : visible.trim() ? (
            <MessageBody text={visible} cwd={cwd} vendorSessionId={vendorSessionId} />
          ) : null}
        </div>
      </div>
      <TurnActions
        actions={
          readOnly
            ? [{ id: "copy", label: "Copy", run: () => copyText(peer?.text ?? message.text) }]
            : [
                ...(peer ? [] : [{ id: "edit", label: "Edit", run: () => store.requestEditMessage(message.id) }]),
                { id: "copy", label: "Copy", run: () => copyText(peer?.text ?? message.text) },
                { id: "fork", label: "Fork", run: () => store.forkFrom(message.id) },
                { id: "rewind", label: "Rewind", run: () => { askRewind(message.id); return false; } },
              ]
        }
      />
    </article>
  );
});

type RewindFlag = Window & { __workhorseOpenRewind?: string };

function askRewind(messageId: string) {
  const flag = window as RewindFlag;
  flag.__workhorseOpenRewind = messageId;
  window.dispatchEvent(new CustomEvent("workhorse-open-rewind", { detail: messageId }));
}

/** One confirm for every prompt, so Rewind opens even when that row is not on screen. */
export function RewindAskHost() {
  const read = useStoreReader();

  useEffect(() => {
    const open = (id: string) => {
      if (!id) {
        closeRewindAsk();
        return;
      }
      const desk = read();
      const active = desk.sessions.find((item) => item.id === desk.activeSessionId);
      const session = active?.messages.some((item) => item.id === id)
        ? active
        : desk.sessions.find((item) => item.messages.some((message) => message.id === id));
      const message = session?.messages.find((item) => item.id === id && item.role === "user");
      if (!message) return;
      showRewindAsk(message.id, message.text, desk);
      const flag = window as RewindFlag;
      if (flag.__workhorseOpenRewind === id) delete flag.__workhorseOpenRewind;
    };
    const flag = window as RewindFlag;
    if (flag.__workhorseOpenRewind) open(flag.__workhorseOpenRewind);
    const onOpen = (event: Event) => {
      const id = (event as CustomEvent<string>).detail;
      if (typeof id === "string") open(id);
    };
    window.addEventListener("workhorse-open-rewind", onOpen);
    return () => window.removeEventListener("workhorse-open-rewind", onOpen);
  }, [read]);

  return null;
}
