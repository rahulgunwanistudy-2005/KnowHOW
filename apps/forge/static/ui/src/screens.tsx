import { useEffect, useState, type FormEvent } from "react";
import type {
  Candidate,
  Component,
  Dashboard,
  Exam,
  Scorecard,
  Settings,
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
            <a className="button secondary" href="#/admin">
              Configure components
            </a>
          )}
        </section>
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
            Jira issue type ID <small>Capture tasks and Jira Runbooks</small>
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
              await backend.seed(seedProject || undefined);
              setNotice(
                data.demo
                  ? "Kestrel Payments is ready."
                  : "Kestrel Payments seed job queued.",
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
