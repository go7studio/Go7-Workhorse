import { lazy, Suspense, useEffect } from "react";
import { setInspectOpen, useInspectOpen } from "./lib/inspect-mode";
import { useStoreReader, useStoreSelector, type Store } from "./lib/store";
import { requestBrowserWidth } from "./ui/pane-browser";
import { resolvedTheme } from "./lib/theme";
import { selectSurface, titlebarLabel } from "./lib/surface";
import { EditContextMenu } from "./ui/EditContextMenu";
import { NewProjectSheet } from "./ui/NewProjectSheet";
import { ChromeAccessCard } from "./ui/ChromeAccessCard";
import { PermissionCard } from "./ui/PermissionBar";
import { ProjectHome } from "./ui/ProjectHome";
import { ReferenceSheet } from "./ui/ReferenceSheet";
import { SessionPane } from "./ui/SessionPane";
import { RewindAskHost } from "./ui/UserTurn";
import { Sidebar } from "./ui/Sidebar";
import { WatchNotices } from "./ui/WatchNotices";
import { Welcome } from "./ui/Welcome";
import { WorkshopRail } from "./ui/WorkshopRail";
import { isWorkshopSurface } from "./lib/workshop-pack";

const InspectWorkspace = lazy(() =>
  import("./ui/InspectWorkspace").then((mod) => ({ default: mod.InspectWorkspace })),
);
const AddBot = lazy(() => import("./ui/AddBot").then((mod) => ({ default: mod.AddBot })));
const Settings = lazy(() => import("./ui/Settings").then((mod) => ({ default: mod.Settings })));
const WorkshopBreakout = lazy(() =>
  import("./ui/WorkshopBreakout").then((mod) => ({ default: mod.WorkshopBreakout })),
);

type AppView = {
  theme: Store["theme"];
  panel: Store["panel"];
  sidebarWidth: number;
  projectName?: string;
  sessionTitle?: string;
  hasProject: boolean;
  hasSession: boolean;
};

function selectAppView(store: Store): AppView {
  const project = store.projects.find((item) => item.id === store.activeProjectId);
  const session = store.sessions.find((item) => item.id === store.activeSessionId);
  return {
    theme: store.theme,
    panel: store.panel,
    sidebarWidth: store.sidebarWidth,
    projectName: project?.name,
    sessionTitle: session?.title,
    hasProject: Boolean(project),
    hasSession: Boolean(session),
  };
}

function sameAppView(left: AppView, right: AppView): boolean {
  return (
    left.theme === right.theme &&
    left.panel === right.panel &&
    left.sidebarWidth === right.sidebarWidth &&
    left.projectName === right.projectName &&
    left.sessionTitle === right.sessionTitle &&
    left.hasProject === right.hasProject &&
    left.hasSession === right.hasSession
  );
}

export function App() {
  const view = useStoreSelector(selectAppView, sameAppView);
  const readStore = useStoreReader();
  const inspect = useInspectOpen();

  useEffect(() => {
    if (window.location.hash === "#inspect") setInspectOpen(true);
  }, []);

  useEffect(() => {
    return window.workhorse?.onBrowserResize?.((width) => {
      const store = readStore();
      const open = store.sessions.some((item) => item.id === store.activeSessionId);
      const id = open ? store.activeSessionId : store.sessions[0]?.id;
      if (id && id !== store.activeSessionId) store.selectSession(id);
      window.setTimeout(() => requestBrowserWidth(width), 0);
    });
  }, [readStore]);

  useEffect(() => {
    const apply = () => {
      document.documentElement.dataset.theme = resolvedTheme(
        view.theme,
        window.matchMedia("(prefers-color-scheme: dark)").matches,
      );
    };
    apply();
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    media.addEventListener("change", apply);
    return () => media.removeEventListener("change", apply);
  }, [view.theme]);

  if (isWorkshopSurface()) {
    return (
      <Suspense fallback={null}>
        <WorkshopBreakout />
      </Suspense>
    );
  }

  if (inspect) {
    return (
      <div className="app">
        <Suspense fallback={null}>
          <InspectWorkspace />
        </Suspense>
        <PermissionCard />
        <EditContextMenu />
      </div>
    );
  }

  const surface = selectSurface({
    panel: view.panel,
    hasProject: view.hasProject,
    hasSession: view.hasSession,
  });
  const title = titlebarLabel(view.projectName, view.sessionTitle, view.panel);

  return (
    <div className="app">
      <header className="titlebar">
        <span>{title}</span>
      </header>
      <div className="workspace" style={{ ["--sidebar" as string]: `${view.sidebarWidth}px` }}>
        <Sidebar />
        <main className="main">
          <Suspense fallback={null}>
            {surface === "settings" && <Settings />}
            {surface === "add-bot" && <AddBot />}
          </Suspense>
          {surface === "welcome" && <Welcome />}
          {surface === "session" && <SessionPane />}
          {surface === "project-home" && <ProjectHome />}
        </main>
        {surface === "session" && <WorkshopRail />}
      </div>
      <PermissionCard />
      <RewindAskHost />
      <ChromeAccessCard />
      <WatchNotices hidden={surface === "project-home"} />
      <NewProjectSheet />
      <ReferenceSheet />
      <EditContextMenu />
    </div>
  );
}
