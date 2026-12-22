import { useEffect, useState, type FormEvent } from "react";
import type {
  Briefing,
  Candidate,
  Component,
  Dashboard,
  Exam,
  Scorecard,
  Settings,
  SetupOptions,
} from "../../../shared/contracts";
import { issueKey, settingsSchema } from "../../../shared/contracts";
import { backend, captureTask, inForge, interview } from "./backend";
import {
  ErrorButton,
  ErrorNotice,
  factor,
  percent,
  Pill,
  shortTime,
  Survival,
  Trend,
} from "./widgets";

export function StartForm({
  component,
  onOpen,
  initialKey = "",
}: {
  component?: Component;
  onOpen: (id: string) => void;
  initialKey?: string;
}) {
  const [key, setKey] = useState(initialKey);
  const [mode, setMode] = useState<"today" | "at_t0">("today");
  const [countExpert, setCountExpert] = useState(true);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function start(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const { id } = await backend.start({
        issueKey: issueKey.parse(key),
        componentId: component?.id,
        countExpert,
        mode,
      });
      onOpen(id);
    } catch (error) {
      setError(
        error instanceof Error
          ? error.message
          : "The drill could not be started.",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <form onSubmit={start} className="start-form">
      <div className="fields">
        <label>
          Resolved issue key
          <input
            value={key}
            onChange={(event) => setKey(event.target.value)}
            placeholder="KPAY-41"
            required
          />
        </label>
        <label>
          Written knowledge
          <select
            value={mode}
            onChange={(event) => setMode(event.target.value as typeof mode)}
          >
            <option value="today">As of today</option>
            <option value="at_t0">At issue opening</option>
          </select>
        </label>
        <button className="button" disabled={busy} type="submit">
          {busy ? "Starting…" : "Run drill"}
        </button>
      </div>
      <label className="check">
        <input
          type="checkbox"
          checked={countExpert}
          onChange={(event) => setCountExpert(event.target.checked)}
        />
        Count the expert’s own writing
      </label>
      {error && <ErrorNotice>{error}</ErrorNotice>}
    </form>
  );
}

/** Creates the demo company on the live site and runs its drills. */
function LiveSetup({
  view,
  onRefresh,
}: {
  view: Dashboard;
  onRefresh: () => Promise<void>;
}) {
  const [options, setOptions] = useState<SetupOptions | null>(null);
  const [error, setError] = useState("");
  const [project, setProject] = useState("");
  const [space, setSpace] = useState("");
  const [allowFree, setAllowFree] = useState(false);
  const hasModel = view.settings.dailyCap > 0 || view.settings.fallback;
  useEffect(() => {
    let alive = true;
    void backend
      .setupOptions()
      .then((value) => {
        if (!alive) return;
        setOptions(value);
        setProject(value.projects[0]?.key ?? "");
      })
      .catch((error: unknown) => {
        if (alive)
          setError(
            error instanceof Error
              ? error.message
              : "Could not read your Jira projects.",
          );
      });
    return () => {
      alive = false;
    };
  }, []);
  if (view.setup?.status === "running")
    return (
      <div className="notice in-progress" role="status">
        <i /> <span>{view.setup.stage}</span>
        <small>Setting up Kestrel Payments. This takes about a minute.</small>
      </div>
    );
  if (error) return <ErrorNotice>{error}</ErrorNotice>;
  if (!options) return <p role="status">Reading your Jira projects…</p>;
  if (!options.projects.length)
    return (
      <ErrorNotice>
        Create a Jira project first, then reload this page.
      </ErrorNotice>
    );
  return (
    <div className="setup">
      {view.setup?.status === "failed" && (
        <ErrorNotice>{view.setup.error ?? "Setup stopped."}</ErrorNotice>
      )}
      <div className="setup-fields">
        <label>
          Jira project
          <select
            value={project}
            onChange={(event) => setProject(event.target.value)}
          >
            {options.projects.map(({ key, name }) => (
              <option key={key} value={key}>
                {name} ({key})
              </option>
            ))}
          </select>
        </label>
        <label>
          Write runbooks to
          <select
            value={space}
            onChange={(event) => setSpace(event.target.value)}
          >
            <option value="">Jira issues in the same project</option>
            {options.spaces.map(({ id, name }) => (
              <option key={id} value={id}>
                Confluence: {name}
              </option>
            ))}
          </select>
        </label>
      </div>
      {!hasModel && view.fallbackReady && (
        <label className="check">
          <input
            type="checkbox"
            checked={allowFree}
            onChange={(event) => setAllowFree(event.target.checked)}
          />
          <span>
            Use the free model. The Forge LLM budget is zero, so drills run on
            an open model hosted by Groq. Issue text and matching passages leave
            Atlassian. You can turn this off in Admin.
          </span>
        </label>
      )}
      <ErrorButton
        label="Create demo company and run drills"
        disabled={!project || !(hasModel || allowFree)}
        action={async () => {
          await backend.seed({
            project,
            space: space || undefined,
            allowFree,
          });
          await onRefresh();
        }}
      />
      <p className="muted">
        Adds nine fictional issues and runbooks to the project you pick, then
        replays four incidents. Choose a test project.
      </p>
    </div>
  );
}

export function Organization({
  view,
  onPick,
  onOpen,
  onRefresh,
}: {
  view: Dashboard;
  onPick: (id: string) => void;
  onOpen: (id: string) => void;
  onRefresh: () => Promise<void>;
}) {
  const measured = view.cards.filter((card) => card.readiness !== null);
  const active = view.cards.reduce(
    (total, card) =>
      total +
      card.exams.filter((exam) =>
        ["queued", "running", "extracting"].includes(exam.status),
      ).length,
    0,
  );
  return (
    <>
      <header className="view-heading org-heading">
        <div>
          <h1>Knowledge continuity</h1>
          <p>
            Replay real fixes to see what your team’s written knowledge can
            recover.
          </p>
        </div>
        {view.demo && <Pill>Local preview</Pill>}
      </header>
      <div className="metrics org-metrics" aria-label="Portfolio overview">
        <div>
          <span className="label">Components</span>
          <strong className="number">{view.cards.length}</strong>
        </div>
        <div>
          <span className="label">Calibrated components</span>
          <strong className="number">
            {measured.length}
            <small> / {view.cards.length}</small>
          </strong>
        </div>
        <div>
          <span className="label">Drills running</span>
          <strong className="number">{active}</strong>
        </div>
        <div>
          <span className="label">Continuity threshold</span>
          <strong className="number">{percent(view.settings.threshold)}</strong>
        </div>
      </div>
      {view.cards.length > 0 &&
        view.setup &&
        view.setup.status !== "done" &&
        view.isAdmin && (
          <section className="section-card empty">
            <LiveSetup view={view} onRefresh={onRefresh} />
          </section>
        )}
      {view.cards.length > 0 ? (
        <section className="section-card">
          <div className="section-title">
            <div>
              <h2>Component exposure</h2>
              <p>Ordered by agent readiness across calibrated exams.</p>
            </div>
          </div>
          <div className="table-scroll">
            <table className="components">
              <thead>
                <tr>
                  <th scope="col">Component</th>
                  <th scope="col">Agent readiness</th>
                  <th scope="col">Bus factor</th>
                  <th scope="col">Recent drills</th>
                  <th scope="col">Last drill</th>
                </tr>
              </thead>
              <tbody>
                {view.cards.map((card) => (
                  <tr key={card.component.id}>
                    <th scope="row">
                      <button
                        className="component-link"
                        onClick={() => onPick(card.component.id)}
                      >
                        <span>{card.component.name}</span>
                        <small>
                          {card.component.project} · {card.reliable} reliable{" "}
                          {card.reliable === 1 ? "exam" : "exams"}
                        </small>
                      </button>
                    </th>
                    <td>
                      <div className="readiness">
                        <strong>{percent(card.readiness)}</strong>
                        {card.readiness !== null && (
                          <i aria-hidden="true">
                            <span
                              style={{ width: `${card.readiness * 100}%` }}
                            />
                          </i>
                        )}
                      </div>
                    </td>
                    <td>
                      <Pill
                        tone={
                          card.busFactor.method === "survives"
                            ? "good"
                            : card.busFactor.count === 1
                              ? "warning"
                              : "neutral"
                        }
                      >
                        {factor(card.busFactor)}
                      </Pill>
                    </td>
                    <td>
                      <Trend values={card.trend} />
                    </td>
                    <td className="muted">
                      {card.exams[0] ? shortTime(card.exams[0].updatedAt) : "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ) : (
        <section className="section-card empty">
          <h2>Run your first continuity drill</h2>
          <p>
            Choose a resolved issue, confirm the facts it depended on, and see
            what a backup can reconstruct.
          </p>
          {view.demo && (
            <ErrorButton
              label="Create demo company"
              action={async () => {
                await backend.seed();
                await onRefresh();
              }}
            />
          )}
          {!view.demo && view.isAdmin && (
            <LiveSetup view={view} onRefresh={onRefresh} />
          )}
        </section>
      )}
      {!view.demo && !view.settings.dailyCap && !view.settings.fallback && (
        <p className="notice">
          No AI model is on yet, so a drill cannot run.{" "}
          {view.isAdmin
            ? "Set a Forge LLM budget or allow the free model in Admin."
            : "Ask a Jira administrator to set a Forge LLM budget."}
        </p>
      )}
      <section className="section-card launch">
        <div className="section-title">
          <div>
            <h2>Replay a specific fix</h2>
            <p>Choose any resolved issue you can access.</p>
          </div>
        </div>
        <StartForm onOpen={onOpen} />
      </section>
    </>
  );
}

export function ComponentView({
  card,
  threshold,
  onOpen,
  onBack,
}: {
  card: Scorecard;
  threshold: number;
  onOpen: (id: string) => void;
  onBack: () => void;
}) {
  const [candidates, setCandidates] = useState<Candidate[] | null>(null);
  const [error, setError] = useState("");
  const [selected, choose] = useState("");
  const [loaded, setLoaded] = useState(false);
  async function load() {
    setError("");
    try {
      setCandidates(await backend.candidates(card.component.id));
      setLoaded(true);
    } catch (error) {
      setError(
        error instanceof Error ? error.message : "Candidate lookup failed.",
      );
    }
  }

  return (
    <>
      <button className="button quiet back" onClick={onBack}>
        ‹ All components
      </button>
      <header className="view-heading">
        <div>
          <span className="eyebrow">
            <code>{card.component.project}</code> <span>•</span> Component
          </span>
          <h1>{card.component.name}</h1>
          <p>Continuity evidence from completed fix replays.</p>
        </div>
        <div className="context-trend">
          <span className="label">Readiness history</span>
          <Trend values={card.trend} />
        </div>
      </header>
      <div className="metrics replay-metrics">
        <div>
          <span className="label">Agent readiness</span>
          <strong className="number">{percent(card.readiness)}</strong>
          {card.interval && (
            <small>
              90% CI {percent(card.interval[0])}–{percent(card.interval[1])}
            </small>
          )}
        </div>
        <div>
          <span className="label">Proven bus factor</span>
          <strong className="number">{factor(card.busFactor)}</strong>
          {card.busFactor.method === "bound" && (
            <small>Lower bound · witness ≤ {card.busFactor.upper}</small>
          )}
        </div>
        <div>
          <span className="label">Reliable exams</span>
          <strong className="number">
            {card.reliable}
            <small> / {card.exams.length}</small>
          </strong>
        </div>
      </div>
      <Survival card={card} threshold={threshold} />
      <section className="section-card">
        <div className="section-title">
          <div>
            <h2>Fix replays</h2>
            <p>Open a drill to review what the backup recovered.</p>
          </div>
        </div>
        {card.exams.length ? (
          <ul className="row-list">
            {card.exams.map((exam) => (
              <li key={exam.id}>
                <button
                  className="component-link"
                  onClick={() => onOpen(exam.id)}
                >
                  <span>{exam.title ?? exam.issueKey}</span>
                  <small>
                    <code>{exam.issueKey}</code> · {shortTime(exam.updatedAt)}
                  </small>
                </button>
                <Pill
                  tone={
                    exam.status === "failed" || exam.reliable === false
                      ? "danger"
                      : exam.reliable
                        ? "good"
                        : "neutral"
                  }
                >
                  {exam.reliable === false
                    ? "Unreliable"
                    : exam.reliable
                      ? percent(exam.readiness)
                      : exam.stage}
                </Pill>
              </li>
            ))}
          </ul>
        ) : (
          <p className="empty compact">This component has no drills yet.</p>
        )}
      </section>
      <section className="section-card launch">
        <div className="section-title">
          <div>
            <h2>Run a new drill</h2>
            <p>Look up a candidate or enter a resolved issue key.</p>
          </div>
          <ErrorButton
            label={loaded ? "Refresh candidates" : "Find candidates"}
            action={load}
            secondary
          />
        </div>
        {error && <ErrorNotice>{error}</ErrorNotice>}
        {candidates &&
          (candidates.length ? (
            <ul className="row-list candidates">
              {candidates.map((candidate) => (
                <li key={candidate.key}>
                  <div>
                    <strong>{candidate.title}</strong>
                    <small>
                      <code>{candidate.key}</code> · {candidate.reason}
                    </small>
                  </div>
                  <button
                    className="button secondary"
                    onClick={() => choose(candidate.key)}
                  >
                    Use issue
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="empty compact">
              No substantive resolved issues were found.
            </p>
          ))}
        <StartForm
          component={card.component}
          onOpen={onOpen}
          initialKey={selected}
          key={selected}
        />
      </section>
    </>
  );
}

export function Admin({
  data,
  refresh,
}: {
  data: Dashboard;
  refresh: () => Promise<void>;
}) {
  const [settings, setSettings] = useState<Settings>(data.settings);
  const [spaces, setSpaces] = useState(data.settings.spaces.join(", "));
  const [project, setProject] = useState("");
  const [name, setName] = useState("");
  const [label, setLabel] = useState("");
  const [seedProject, setSeedProject] = useState("");
  const [notice, setNotice] = useState("");
  if (!data.isAdmin)
    return (
      <ErrorNotice>Jira administrator permission is required.</ErrorNotice>
    );
  return (
    <>
      <header className="view-heading">
        <div>
          <h1>Admin settings</h1>
          <p>Configure sources, components and the Forge LLM spending limit.</p>
        </div>
      </header>
      {notice && (
        <p className="notice good" role="status">
          {notice}
        </p>
      )}
      <section className="section-card admin-section">
        <h2>Setup</h2>
        <div className="setup-grid">
          <div>
            <span className="label">Jira data</span>
            <Pill tone="good">Connected</Pill>
          </div>
          <div>
            <span className="label">Confluence spaces</span>
            <Pill tone={settings.spaces.length ? "good" : "neutral"}>
              {settings.spaces.length
                ? `${settings.spaces.length} configured`
                : "Jira corpus only"}
            </Pill>
          </div>
          <div>
            <span className="label">Forge LLM</span>
            <Pill>
              {settings.dailyCap ? "Budget configured" : "Disabled by budget"}
            </Pill>
          </div>
          <div>
            <span className="label">Free fallback model</span>
            <Pill
              tone={
                !settings.fallback
                  ? "neutral"
                  : data.fallbackReady
                    ? "good"
                    : "warning"
              }
            >
              {!settings.fallback
                ? "Off"
                : data.fallbackReady
                  ? "Ready"
                  : "API key missing"}
            </Pill>
          </div>
        </div>
        <div className="admin-fields">
          <label>
            Confluence space IDs{" "}
            <small>Comma-separated numeric IDs from the connected site</small>
            <input
              value={spaces}
              onChange={(event) => setSpaces(event.target.value)}
            />
          </label>
          <label>
            Jira issue type ID{" "}
            <small>Optional. Capture tasks use Task when this is blank</small>
            <input
              inputMode="numeric"
              value={settings.taskType ?? ""}
              onChange={(event) =>
                setSettings({
                  ...settings,
                  taskType: event.target.value || undefined,
                })
              }
            />
          </label>
          <label>
            Continuity threshold (%)
            <input
              type="number"
              min={5}
              max={100}
              value={Math.round(settings.threshold * 100)}
              onChange={(event) =>
                setSettings({
                  ...settings,
                  threshold: event.target.valueAsNumber / 100,
                })
              }
            />
          </label>
          <label>
            Daily LLM token cap
            <input
              type="number"
              min={0}
              max={5_000_000}
              value={settings.dailyCap}
              onChange={(event) =>
                setSettings({
                  ...settings,
                  dailyCap: event.target.valueAsNumber,
                })
              }
            />
          </label>
          <label>
            Backup strategy
            <select
              value={settings.strategy}
              onChange={(event) =>
                setSettings({
                  ...settings,
                  strategy: event.target.value as Settings["strategy"],
                })
              }
            >
              <option value="tools">Tool-calling search and read</option>
              <option value="single">One call with retrieved context</option>
            </select>
          </label>
          <label className="check">
            <input
              type="checkbox"
              checked={settings.showNames}
              onChange={(event) =>
                setSettings({ ...settings, showNames: event.target.checked })
              }
            />
            Show knower names inside fact details
          </label>
          <label className="check">
            <input
              type="checkbox"
              checked={settings.fallback}
              aria-describedby="fallback-note"
              onChange={(event) =>
                setSettings({ ...settings, fallback: event.target.checked })
              }
            />
            Use a free model when Forge LLM tokens run out
          </label>
        </div>
        <p className="muted" id="fallback-note">
          Drills run on Forge LLM first. With this on, a drill that runs out of
          tokens restarts on an open model hosted by Groq. That sends the issue
          text and matching Jira and Confluence passages to Groq, outside
          Atlassian.
        </p>
        <p className="budget">
          Today’s usage <strong>{data.usedToday.toLocaleString()}</strong> /{" "}
          {settings.dailyCap.toLocaleString()} tokens{" "}
          <span> · Resets at midnight UTC</span>
        </p>
      </section>
      <section className="section-card admin-section">
        <h2>Components</h2>
        <ul className="row-list">
          {settings.components.map((component) => (
            <li key={component.id}>
              <div>
                <strong>{component.name}</strong>
                <small>
                  {component.project}
                  {component.label ? ` · ${component.label}` : ""}
                </small>
              </div>
              <button
                className="button quiet"
                onClick={() =>
                  setSettings({
                    ...settings,
                    components: settings.components.filter(
                      ({ id }) => id !== component.id,
                    ),
                  })
                }
              >
                Remove
              </button>
            </li>
          ))}
        </ul>
        <div className="fields">
          <label>
            Project key
            <input
              value={project}
              onChange={(event) => setProject(event.target.value)}
            />
          </label>
          <label>
            Name
            <input
              value={name}
              onChange={(event) => setName(event.target.value)}
            />
          </label>
          <label>
            Jira label <small>Optional</small>
            <input
              value={label}
              onChange={(event) => setLabel(event.target.value)}
            />
          </label>
          <button
            className="button secondary"
            disabled={!project.trim() || !name.trim()}
            onClick={() => {
              setSettings({
                ...settings,
                components: [
                  ...settings.components,
                  {
                    id: crypto.randomUUID(),
                    project,
                    name,
                    label: label.trim() || undefined,
                  },
                ],
              });
              setProject("");
              setName("");
              setLabel("");
            }}
          >
            Add component
          </button>
        </div>
        <ErrorButton
          label="Save settings"
          action={async () => {
            const checked = settingsSchema.parse({
              ...settings,
              spaces: spaces
                .split(",")
                .map((value) => value.trim())
                .filter(Boolean),
            });
            await backend.saveSettings(checked);
            setSettings(checked);
            setNotice("Settings saved.");
            await refresh();
          }}
        />
      </section>
      <section className="section-card admin-section">
        <h2>Demo company</h2>
        {!data.demo && (
          <label>
            Test project key
            <input
              value={seedProject}
              onChange={(event) => setSeedProject(event.target.value)}
            />
          </label>
        )}
        <div className="actions">
          <ErrorButton
            label="Create demo company"
            action={async () => {
              await backend.seed(
                data.demo ? undefined : { project: seedProject },
              );
              setNotice(
                data.demo
                  ? "Kestrel Payments is ready."
                  : "Creating Kestrel Payments. Follow progress on the Components page.",
              );
              await refresh();
            }}
          />
          {data.demo && (
            <ErrorButton
              label="Reset demo"
              secondary
              action={async () => {
                if (
                  !window.confirm(
                    "Remove the local demo and its captured notes?",
                  )
                )
                  return;
                await backend.resetDemo();
                await refresh();
                setSettings((await backend.dashboard()).settings);
                setSpaces("");
                setNotice("Local demo cleared.");
              }}
            />
          )}
        </div>
      </section>
      <section className="section-card admin-section">
        <h2>Audit log</h2>
        {data.audit.length ? (
          <ul className="row-list">
            {data.audit.map((row, index) => (
              <li key={`${row.at}-${index}`}>
                <div>
                  <strong>{row.action}</strong>
                  <small>
                    {row.target} · {shortTime(row.at)}
                  </small>
                </div>
                <Pill>{row.status}</Pill>
              </li>
            ))}
          </ul>
        ) : (
          <p className="muted">No writes recorded.</p>
        )}
      </section>
    </>
  );
}

/** Shown on an open issue, before someone takes the work. */
function IncidentBriefing({
  value,
  onOpen,
}: {
  value: Briefing;
  onOpen: (id: string) => void;
}) {
  const ready = value.readiness >= value.threshold;
  return (
    <section className="admin-section section-card briefing">
      <Pill tone={ready ? "good" : "warning"}>
        {ready ? "Ready to hand over" : "Not ready to hand over"}
      </Pill>
      <h2>
        {ready
          ? `The team’s notes cover ${value.component}`
          : `${value.lost.length} of ${value.lost.length + value.recovered} steps that fixed ${value.component} before were never written down`}
      </h2>
      <p>
        A backup working from Jira and Confluence recovered{" "}
        <strong>{percent(value.readiness)}</strong> of the last fix. Your
        threshold is {percent(value.threshold)}.
        {!ready &&
          value.busFactor.count === 1 &&
          " One person leaving would break it."}
      </p>
      {value.lost.length > 0 && (
        <>
          <h3>Ask about these before you start</h3>
          <ul className="row-list">
            {value.lost.slice(0, 4).map(({ text, examId, issueKey }) => (
              <li key={`${examId}-${text}`}>
                <button
                  className="component-link"
                  onClick={() => onOpen(examId)}
                >
                  <span>{text.replaceAll("`", "")}</span>
                  <small>
                    From <code>{issueKey}</code>
                  </small>
                </button>
              </li>
            ))}
          </ul>
          {value.lost.length > 4 && (
            <p className="muted">
              {value.lost.length - 4} more in the full drill.
            </p>
          )}
        </>
      )}
    </section>
  );
}

export function IssuePanel({
  issue,
  onOpen,
}: {
  issue: string;
  onOpen: (id: string) => void;
}) {
  const [state, setState] = useState<Awaited<
    ReturnType<typeof backend.issueContext>
  > | null>(null);
  const [error, setError] = useState("");
  const [answer, setAnswer] = useState("");
  const [saved, setSaved] = useState(false);
  useEffect(() => {
    let alive = true;
    void backend
      .issueContext(issue)
      .then((value) => {
        if (alive) setState(value);
      })
      .catch((error: unknown) => {
        if (alive)
          setError(
            error instanceof Error
              ? error.message
              : "Could not read this issue.",
          );
      });
    return () => {
      alive = false;
    };
  }, [issue]);
  if (error) return <ErrorNotice>{error}</ErrorNotice>;
  if (!state) return <p role="status">Reading issue…</p>;
  if (state.capture) {
    const { id, factId, text } = state.capture;
    return (
      <section className="admin-section section-card">
        <h2>Capture recovery guidance</h2>
        <p>{text}</p>
        {saved ? (
          <p className="notice good" role="status">
            Recovery note saved.
          </p>
        ) : (
          <>
            <label>
              Write it down
              <textarea
                rows={4}
                value={answer}
                onChange={(event) => setAnswer(event.target.value)}
              />
            </label>
            <div className="actions">
              <ErrorButton
                label="Save recovery note"
                action={async () => {
                  await captureTask(issue, { id, factId, answer });
                  setSaved(true);
                }}
              />
              {inForge && (
                <ErrorButton
                  label="Ask the Interviewer"
                  secondary
                  action={() => interview(issue, text)}
                />
              )}
            </div>
          </>
        )}
      </section>
    );
  }
  if (state.briefing)
    return <IncidentBriefing value={state.briefing} onOpen={onOpen} />;
  return (
    <section className="admin-section section-card">
      <h2>
        Continuity drill <code>{issue}</code>
      </h2>
      {state.exam && (
        <p>
          <button
            className="text-button"
            onClick={() => onOpen(state.exam!.id)}
          >
            Open latest drill
          </button>{" "}
          · {state.exam.stage}
        </p>
      )}
      {state.resolved ? (
        <ErrorButton
          label="Use this fix as a drill"
          action={async () => {
            const { id } = await backend.start({
              issueKey: issue,
              mode: "today",
              countExpert: true,
            });
            onOpen(id);
          }}
        />
      ) : (
        <p>Resolve this issue before using it as a drill.</p>
      )}
    </section>
  );
}

export const examNeedsUpdates = (exam: Exam) =>
  ["extracting", "queued", "running"].includes(exam.status);
