import { useCallback, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import type { Dashboard, Exam } from "../../../shared/contracts";
import { applyTheme, backend, inForge, surface, watchExam } from "./backend";
import { Replay } from "./replay";
import {
  Admin,
  ComponentView,
  examNeedsUpdates,
  IssuePanel,
  Organization,
} from "./screens";
import { ErrorButton, ErrorNotice } from "./widgets";
import "./style.css";

const currentPath = () => window.location.hash.slice(1) || "/";
const go = (path: string) => {
  window.location.hash = path;
};
const examPath = (id: string) => `/exam/${id}`;
const componentPath = (id: string) => `/component/${encodeURIComponent(id)}`;

function App() {
  const [context, setContext] = useState<Awaited<
    ReturnType<typeof surface>
  > | null>(null);
  const [theme, setTheme] = useState<"light" | "dark">(() =>
    !inForge && localStorage.getItem("knowhow-theme") === "dark"
      ? "dark"
      : "light",
  );
  const [path, setPath] = useState(currentPath);
  const [dashboard, setDashboard] = useState<Dashboard | null>(null);
  const [exam, setExam] = useState<Exam | null>(null);
  const [error, setError] = useState("");
  const [examError, setExamError] = useState("");
  const [examReload, setExamReload] = useState(0);
  const admin = path === "/admin" || context?.kind === "admin";
  const examId = path.startsWith("/exam/") ? path.slice(6) : null;
  const card = dashboard?.cards.find(
    ({ component }) => componentPath(component.id) === path,
  );

  const refresh = useCallback(async () => {
    try {
      setDashboard(await backend.dashboard());
      setError("");
    } catch (error) {
      setError(
        error instanceof Error
          ? error.message
          : "The dashboard failed to load.",
      );
    }
  }, []);

  // Keep the overview live while setup or a drill is running.
  const working =
    dashboard?.setup?.status === "running" ||
    dashboard?.cards.some(({ exams }) =>
      exams.some(({ status }) =>
        ["queued", "running", "extracting"].includes(status),
      ),
    );
  useEffect(() => {
    if (!inForge || !working || examId) return;
    const timer = setTimeout(() => void refresh(), 5000);
    return () => clearTimeout(timer);
  }, [dashboard, working, examId, refresh]);

  useEffect(() => {
    const onHash = () => setPath(currentPath());
    window.addEventListener("hashchange", onHash);
    void surface()
      .then(setContext)
      .catch(() => setError("Forge context is unavailable."));
    return () => window.removeEventListener("hashchange", onHash);
  }, []);
  useEffect(() => {
    void applyTheme(theme).catch(() => undefined);
    if (!inForge) localStorage.setItem("knowhow-theme", theme);
  }, [theme]);
  useEffect(() => {
    if (context && context.kind !== "issue") void refresh();
  }, [context, refresh, path]);
  useEffect(() => {
    if (!examId) {
      setExam(null);
      return;
    }
    setExamError("");
    let active = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let stopWatching: (() => void) | undefined;
    let refreshing = false;
    async function update() {
      if (!active || refreshing) return;
      clearTimeout(timer);
      refreshing = true;
      try {
        const value = await backend.exam(examId!);
        if (!active) return;
        setExam(value);
        setExamError("");
        // The interval stays active so user-triggered reruns also receive updates.
        timer = setTimeout(
          () => void update(),
          examNeedsUpdates(value) ? (stopWatching ? 8000 : 2000) : 6000,
        );
      } catch (error) {
        if (!active) return;
        setExamError(
          error instanceof Error ? error.message : "The drill failed to load.",
        );
      } finally {
        refreshing = false;
      }
    }
    void update();
    void watchExam(examId, () => void update())
      .then((stop) => {
        if (active) stopWatching = stop;
        else stop?.();
      })
      .catch(() => undefined);
    return () => {
      active = false;
      stopWatching?.();
      clearTimeout(timer);
    };
  }, [examId, examReload]);

  return (
    <>
      <a
        className="skip"
        href="#main"
        onClick={(event) => {
          event.preventDefault();
          document.getElementById("main")?.focus();
        }}
      >
        Skip to content
      </a>
      {/* Jira already names the app above the issue panel. */}
      {!(inForge && context?.kind === "issue") && (
        <header className="topbar">
          <div className="topbar-inner">
            <button className="brand" onClick={() => go("/")}>
              <span className="brand-mark" aria-hidden="true">
                <i />
                <i />
                <i />
              </span>
              <span>
                KNOWHOW<span className="brand-zero"> ZERO</span>
              </span>
            </button>
            {context?.kind !== "issue" && (
              <nav aria-label="Main navigation">
                <button
                  aria-current={!admin ? "page" : undefined}
                  onClick={() => go("/")}
                >
                  Components
                </button>
                {dashboard?.isAdmin && (
                  <button
                    aria-current={admin ? "page" : undefined}
                    onClick={() => go("/admin")}
                  >
                    Admin
                  </button>
                )}
              </nav>
            )}
            {!inForge && (
              <button
                className="button quiet theme-button"
                onClick={() => setTheme(theme === "light" ? "dark" : "light")}
              >
                {theme === "light" ? "Dark theme" : "Light theme"}
              </button>
            )}
          </div>
        </header>
      )}
      <main
        id="main"
        tabIndex={-1}
        className={context?.kind === "issue" ? "shell issue-shell" : "shell"}
      >
        {error && (
          <div>
            <ErrorNotice>{error}</ErrorNotice>
            <ErrorButton secondary label="Try again" action={refresh} />
          </div>
        )}
        {examId ? (
          examError ? (
            <>
              <ErrorNotice>{examError}</ErrorNotice>
              <button
                className="button secondary"
                onClick={() => setExamReload((count) => count + 1)}
              >
                Try loading the drill again
              </button>
            </>
          ) : exam?.id === examId ? (
            <Replay
              key={exam.id}
              exam={exam}
              onSave={setExam}
              onBack={() =>
                go(
                  context?.kind === "issue"
                    ? "/"
                    : componentPath(exam.componentId),
                )
              }
            />
          ) : (
            <p role="status">Loading drill…</p>
          )
        ) : context?.kind === "issue" ? (
          <IssuePanel
            issue={context.issueKey}
            onOpen={(id) => go(examPath(id))}
          />
        ) : dashboard ? (
          admin ? (
            <Admin data={dashboard} refresh={refresh} />
          ) : card ? (
            <ComponentView
              key={card.component.id}
              card={card}
              threshold={dashboard.settings.threshold}
              onOpen={(id) => go(examPath(id))}
              onBack={() => go("/")}
            />
          ) : (
            <Organization
              view={dashboard}
              onPick={(id) => go(componentPath(id))}
              onOpen={(id) => go(examPath(id))}
              onRefresh={refresh}
            />
          )
        ) : (
          !error && <p role="status">Loading knowledge continuity…</p>
        )}
      </main>
    </>
  );
}

createRoot(document.getElementById("root")!).render(<App />);
