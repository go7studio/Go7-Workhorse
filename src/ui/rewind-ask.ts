export type RewindAskDesk = {
  rewindTo: (id: string) => void;
  resendFrom: (id: string, text: string) => void;
};

export function closeRewindAsk() {
  document.getElementById("rewind-ask")?.remove();
}

/** The confirm card. Built on the page so it shows for a click and for a desk check. */
export function showRewindAsk(id: string, text: string, desk: RewindAskDesk) {
  closeRewindAsk();
  const root = document.createElement("div");
  root.id = "rewind-ask";
  root.className = "palette-overlay permission-overlay";
  root.setAttribute("role", "dialog");
  root.setAttribute("aria-modal", "true");
  root.setAttribute("aria-label", "Rewind");
  const card = document.createElement("div");
  card.className = "permission-card rewind-card";
  const title = document.createElement("strong");
  title.textContent = "Rewind to this prompt?";
  const detail = document.createElement("span");
  detail.textContent = "Later messages are removed, and files those turns changed go back. Rewind and Resend sends this prompt again.";
  const actions = document.createElement("div");
  actions.className = "actions";
  const cancel = document.createElement("button");
  cancel.className = "tiny";
  cancel.type = "button";
  cancel.textContent = "Cancel";
  cancel.addEventListener("click", () => closeRewindAsk());
  const rewind = document.createElement("button");
  rewind.className = "ghost";
  rewind.type = "button";
  rewind.textContent = "Rewind";
  rewind.addEventListener("click", () => {
    closeRewindAsk();
    desk.rewindTo(id);
  });
  const resend = document.createElement("button");
  resend.className = "primary";
  resend.type = "button";
  resend.textContent = "Rewind and Resend";
  resend.addEventListener("click", () => {
    closeRewindAsk();
    desk.resendFrom(id, text);
  });
  actions.append(cancel, rewind, resend);
  card.append(title, detail, actions);
  root.append(card);
  document.body.append(root);
}
