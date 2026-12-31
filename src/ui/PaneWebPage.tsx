import { useState, useSyncExternalStore } from "react";
import {
  chromeNavigationUrl,
  readPanePage,
  showPanePage,
  subscribePanePage,
  type PanePage,
} from "../lib/browser-access";
import { openBrowserPage, readStartAddress, writeStartAddress } from "./pane-browser";

export function usePanePage(): PanePage | null {
  return useSyncExternalStore(subscribePanePage, readPanePage, readPanePage);
}

function hostnameOf(url: string): string {
  try {
    return new URL(url).hostname || "Web";
  } catch {
    return "Web";
  }
}

/** Open a desk-owned page in the pane. The tab and the tool record are that same page. */
export function openPaneWebPage(raw: string): PanePage | null {
  const url = chromeNavigationUrl(raw);
  if (!url || url === "about:blank") return null;
  const title = hostnameOf(url);
  const page = showPanePage({ url, title, snapshot: `${title}\n${url}` });
  if (!page) return null;
  openBrowserPage({ id: "web", title });
  return page;
}

export function PaneAddress({ initial = "", draftId }: { initial?: string; draftId?: string }) {
  const [value, setValue] = useState(() => draftId ? readStartAddress(draftId) : initial);
  const [error, setError] = useState("");
  return (
    <form
      className="browser-address"
      onSubmit={(event) => {
        event.preventDefault();
        const page = openPaneWebPage(value);
        if (!page) {
          setError("Open an http or https address.");
          return;
        }
        setError("");
      }}
    >
      <input
        aria-label="Address"
        value={value}
        placeholder="https://"
        spellCheck={false}
        onChange={(event) => {
          setValue(event.target.value);
          if (draftId) writeStartAddress(draftId, event.target.value);
        }}
      />
      <button type="submit">Open</button>
      {error ? <span className="browser-address-error">{error}</span> : null}
    </form>
  );
}

/** The web page painted in the browser pane. */
export function PaneWebPage() {
  const page = usePanePage();
  if (!page) return <PaneAddress />;
  return (
    <div className="pane-web-page">
      <PaneAddress key={page.url} initial={page.url} />
      <small className="pane-web-note">Switching tabs or hiding the pane reloads this address on return.</small>
      <iframe
        className="pane-web-frame"
        title={page.title}
        src={page.url}
        data-pane-snapshot={page.snapshot}
        name="workhorse-pane"
      />
    </div>
  );
}
