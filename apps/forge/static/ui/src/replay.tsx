import { useState } from "react";
import { type Fact } from "@knowhow/engine";
import type { Exam } from "../../../shared/contracts";
import { backend, inForge, interview, openSource } from "./backend";
import {
  ErrorButton,
  ErrorNotice,
  FactEditor,
  FactText,
  percent,
  Pill,
  shortTime,
} from "./widgets";

const locationLabel = {
  documented: "Documented",
  scattered: "Scattered",
  ticket_only: "Ticket-only",
};
const outcome = {
  recovered: { title: "Recovered", tone: "good" },
  unsupported: { title: "Guessed", tone: "warning" },
  missing: { title: "Missing", tone: "danger" },
} as const;

function AnswerKey({
  exam,
  onSave,
}: {
  exam: Exam;
  onSave: (exam: Exam) => void;
}) {
  const [draft, setDraft] = useState(exam.facts);
  const setFact = (fact: Fact) =>
    setDraft((value) =>
      value.map((entry) => (entry.id === fact.id ? fact : entry)),
    );
  const sources = exam.issue?.resolution ?? [];

  if (exam.status !== "confirm")
    return (
      <div className="answer-key">
        {exam.confirmedAt && (
          <p className="muted">
            Confirmed {shortTime(exam.confirmedAt)} · {exam.extractor}
          </p>
        )}
        <ol>
          {exam.facts.map((fact) => (
            <li key={fact.id}>
              <FactText text={fact.text} />{" "}
              {fact.critical && <Pill>Critical</Pill>}
              <blockquote>{fact.quote}</blockquote>
            </li>
          ))}
        </ol>
      </div>
    );

  return (
    <div className="answer-key">
      <div className="section-title">
        <div>
          <h2>Confirm the answer key</h2>
          <p>
            Keep the requirements the fix depended on. Each fact needs an exact
            quote from the resolution.
          </p>
        </div>
        <Pill>{draft.filter(({ critical }) => critical).length} critical</Pill>
      </div>
      {!draft.length && (
        <p className="notice">
          No facts were extracted. Add facts from the resolution below.
        </p>
      )}
      {draft.map((fact) => (
        <section key={fact.id} className="draft-fact">
          <FactEditor value={fact} set={setFact} />
          <label>
            Resolution source
            <select
              value={fact.sourceId}
              onChange={(event) =>
                setFact({ ...fact, sourceId: event.target.value })
              }
            >
              {sources.map(({ id, title, ref }) => (
                <option key={id} value={id}>
                  {title} · {ref}
                </option>
              ))}
            </select>
          </label>
          <details>
            <summary>Read source text</summary>
            <blockquote>
              {sources.find(({ id }) => id === fact.sourceId)?.text}
            </blockquote>
          </details>
          <button
            className="button quiet"
            onClick={() =>
              setDraft((value) => value.filter(({ id }) => id !== fact.id))
            }
          >
            Drop fact
          </button>
        </section>
      ))}
      <div className="actions">
        {sources.length > 0 && (
          <button
            className="button secondary"
            disabled={draft.length >= 25}
            onClick={() =>
              setDraft((value) => [
                ...value,
                {
                  id: crypto.randomUUID(),
                  text: "",
                  quote: "",
                  sourceId: sources[0].id,
                  literals: [],
                  kind: "procedural",
                  critical: true,
                },
              ])
            }
          >
            Add fact
          </button>
        )}
        <ErrorButton
          label="Confirm and run drill"
          action={async () =>
            onSave(await backend.confirm({ id: exam.id, facts: draft }))
          }
        />
      </div>
    </div>
  );
}

function Capture({
  exam,
  fact,
  onSave,
}: {
  exam: Exam;
  fact: Fact;
  onSave: (exam: Exam) => void;
}) {
  const [answer, setAnswer] = useState("");
  const [saved, setSaved] = useState(false);
  const task = exam.captureTasks?.[fact.id];
  return (
    <details className="capture">
      <summary>Capture this fact</summary>
      {saved ? (
        <p role="status" className="notice good">
          Recovery note saved. Re-run against today’s documents to measure it.
        </p>
      ) : (
        <>
          <label>
            Recovery guidance
            <textarea
              rows={3}
              value={answer}
              onChange={(event) => setAnswer(event.target.value)}
              placeholder="Record the command, ordering or rationale a teammate needs."
            />
          </label>
          <div className="actions">
            <ErrorButton
              label="Write it down"
              action={async () => {
                if (answer.trim().length < 12)
                  throw new Error(
                    "Enter at least 12 characters of recovery guidance.",
                  );
                onSave(
                  await backend.capture({
                    id: exam.id,
                    factId: fact.id,
                    answer,
                  }),
                );
                setSaved(true);
              }}
            />
            {!task && (
              <ErrorButton
                label="Create capture task"
                secondary
                action={async () =>
                  onSave(await backend.createCaptureTask(exam.id, fact.id))
                }
              />
            )}
          </div>
          {task && (
            <div className="actions">
              {inForge ? (
                <button
                  className="text-button"
                  onClick={() => void openSource(`/browse/${task}`)}
                >
                  {task}
                </button>
              ) : (
                <a href={`?issue=${task}`}>{task}</a>
              )}
              {inForge && (
                <ErrorButton
                  label="Ask the Interviewer"
                  secondary
                  action={() => interview(task, fact.text)}
                />
              )}
            </div>
          )}
        </>
      )}
    </details>
  );
}

function Findings({
  exam,
  onSave,
}: {
  exam: Exam;
  onSave: (exam: Exam) => void;
}) {
  const result = exam.result;
  if (!result)
    return (
      <p className="empty">
        Run the drill to see how the backup reconstructed the fix.
      </p>
    );
  return (
    <div
      className="replay-table"
      aria-label="Confirmed facts compared with backup evidence"
    >
      <div className="replay-header">
        <span>Confirmed fix</span>
        <span>Backup reconstruction</span>
      </div>
      {exam.facts.map((fact, index) => {
        const mark = result.verdicts.find(({ factId }) => factId === fact.id);
        const place = result.locations.find(({ factId }) => factId === fact.id);
        const hit = mark?.evidence;
        const chunk = result.chunks.find(({ id }) => id === hit?.chunkId);
        const verdict = outcome[mark?.outcome ?? "missing"];
        return (
          <article key={fact.id} className="replay-row">
            <div className="fact-side">
              <span className="serial">
                {String(index + 1).padStart(2, "0")}
              </span>
              <div>
                <h3>
                  <FactText text={fact.text} />
                </h3>
                <div className="tag-row">
                  {fact.critical && <Pill>Critical</Pill>}
                  {place && <Pill>{locationLabel[place.state]}</Pill>}
                </div>
                {place?.knowers.length ? (
                  <details className="knowers">
                    <summary>Evidence of who holds this fact</summary>
                    <ul>
                      {place.knowers.map(({ id, name, ref }, number) => (
                        <li key={id}>
                          {name ?? `Participant ${number + 1}`} ·{" "}
                          <code>{ref}</code>
                        </li>
                      ))}
                    </ul>
                  </details>
                ) : null}
              </div>
            </div>
            <div className="backup-side">
              <Pill tone={verdict.tone}>{verdict.title}</Pill>
              {mark?.assertion && (
                <p className="backup-assertion">
                  <FactText text={mark.assertion} />
                </p>
              )}
              <small>{mark?.rationale ?? "This fact has no verdict."}</small>
              {hit && chunk && (
                <blockquote>
                  <FactText text={hit.quote} />
                  <footer>
                    {chunk.url && inForge ? (
                      <button
                        className="text-button"
                        onClick={() => void openSource(chunk.url!)}
                      >
                        {chunk.title}
                      </button>
                    ) : (
                      chunk.title
                    )}
                    {chunk.version !== undefined && (
                      <span> · v{chunk.version}</span>
                    )}
                  </footer>
                </blockquote>
              )}
              {mark?.outcome !== "recovered" && fact.critical && (
                <Capture exam={exam} fact={fact} onSave={onSave} />
              )}
            </div>
          </article>
        );
      })}
    </div>
  );
}

export function Replay({
  exam,
  onSave,
  onBack,
}: {
  exam: Exam;
  onSave: (value: Exam) => void;
  onBack: () => void;
}) {
  const [tab, setTab] = useState("replay");
  const result = exam.result;
  const displayedMode = result ? (exam.resultMode ?? exam.mode) : exam.mode;
  const running = ["queued", "running", "extracting"].includes(exam.status);
  const trials = result?.trials ?? [];
  const tokenCount = trials.reduce(
    (sum, trial) => sum + trial.usage.input + trial.usage.output,
    0,
  );
  const active =
    exam.status === "confirm" ||
    (!result && exam.status === "failed" && tab === "key")
      ? "key"
      : tab;

  return (
    <>
      <button className="button quiet back" onClick={onBack}>
        ‹ Component
      </button>
      <header className="view-heading">
        <div>
          <span className="eyebrow">
            <code>{exam.issueKey}</code> <span>•</span>{" "}
            {displayedMode === "today"
              ? "Today’s documentation"
              : "At issue opening"}
          </span>
          <h1>{exam.issue?.title ?? "Drill in progress"}</h1>
          <p>Replay the fix against the written record.</p>
        </div>
        {(exam.status === "complete" || exam.status === "failed") && (
          <ErrorButton
            label={
              exam.status === "failed" ? "Retry drill" : "Re-run against today"
            }
            action={async () => onSave(await backend.rerun(exam.id))}
          />
        )}
      </header>
      {running && (
        <div className="notice in-progress" role="status">
          <i /> <span>{exam.stage}</span>
          <small>
            Started {shortTime(exam.startedAt)}
            {result ? " · Showing the previous completed result" : ""}
            {exam.tokens ? ` · ${exam.tokens.toLocaleString()} tokens` : ""}
          </small>
        </div>
      )}
      {exam.error && (
        <ErrorNotice>
          {exam.stage} · {exam.error}
          {result ? " Showing the previous completed result." : ""}
        </ErrorNotice>
      )}
      {exam.warnings.length > 0 && (
        <details className="notice">
          <summary>Snapshot notes</summary>
          <ul>
            {exam.warnings.map((warning) => (
              <li key={warning}>{warning}</li>
            ))}
          </ul>
        </details>
      )}
      {result && (
        <>
          <div className="metrics replay-metrics">
            <div>
              <span className="label">Agent readiness</span>
              <strong className="number">
                {percent(result.recoverability)}
              </strong>
            </div>
            <div>
              <span className="label">Critical facts recovered</span>
              <strong className="number">
                {
                  result.verdicts.filter(
                    ({ outcome, factId }) =>
                      outcome === "recovered" &&
                      exam.facts.some(
                        (fact) => fact.id === factId && fact.critical,
                      ),
                  ).length
                }
                <small> / {result.examples}</small>
              </strong>
            </div>
            <div>
              <span className="label">Calibration</span>
              <Pill tone={result.reliable ? "good" : "danger"}>
                {result.reliable ? "Passed" : "Unreliable"}
              </Pill>
            </div>
            {exam.resultProvider && (
              <div>
                <span className="label">Model</span>
                <Pill>
                  {exam.resultProvider === "free"
                    ? "Free fallback · Groq"
                    : "Forge LLM"}
                </Pill>
              </div>
            )}
          </div>
          {!result.reliable && (
            <ErrorNotice>
              Calibration failed. This exam is excluded from component scores.
            </ErrorNotice>
          )}
        </>
      )}
      <section className="section-card replay" aria-label="The Replay">
        <nav className="tabs" aria-label="Drill sections">
          {[
            ["replay", "The Replay"],
            ["trace", "How the backup searched"],
            ["calibration", "Calibration"],
            ["key", "Answer key"],
          ].map(([id, label]) => (
            <button
              key={id}
              aria-pressed={active === id}
              disabled={exam.status === "confirm" && id !== "key"}
              onClick={() => setTab(id)}
            >
              {label}
            </button>
          ))}
        </nav>
        {active === "replay" && <Findings exam={exam} onSave={onSave} />}
        {active === "key" && (
          <AnswerKey
            exam={exam}
            key={`${exam.id}:${exam.confirmedAt ?? exam.status}`}
            onSave={onSave}
          />
        )}
        {active === "trace" && (
          <div className="tab-panel">
            <h2>Search receipts</h2>
            {!trials.length && (
              <p>Search traces appear after the backup runs.</p>
            )}
            {tokenCount > 0 && (
              <p>
                {tokenCount.toLocaleString()} model tokens across all trials and
                controls.
              </p>
            )}
            {trials.map((trial) => (
              <details key={`${trial.kind}-${trial.number}`}>
                <summary>
                  {trial.kind.replaceAll("_", " ")} {trial.number} ·{" "}
                  {trial.trace.length} calls ·{" "}
                  {(trial.elapsedMs / 1000).toFixed(1)}s
                </summary>
                <ol className="trace">
                  {trial.trace.map((step, index) => (
                    <li key={index}>
                      <code>{step.tool}</code>
                      <pre>{JSON.stringify(step.input, null, 2)}</pre>
                      {step.returned.length > 0 && (
                        <small>{step.returned.join(" · ")}</small>
                      )}
                    </li>
                  ))}
                </ol>
                {trial.plan.unknowns.length > 0 && (
                  <>
                    <h3>Unknowns</h3>
                    <ul>
                      {trial.plan.unknowns.map((value) => (
                        <li key={value}>{value}</li>
                      ))}
                    </ul>
                  </>
                )}
              </details>
            ))}
          </div>
        )}
        {active === "calibration" && (
          <div className="tab-panel">
            <h2>Calibration controls</h2>
            {!result ? (
              <p>Control results appear after grading.</p>
            ) : (
              <>
                <dl className="calibration">
                  <div>
                    <dt>Positive control</dt>
                    <dd>{percent(result.positive)}</dd>
                    <small>Resolution supplied · minimum 80%</small>
                  </div>
                  <div>
                    <dt>Negative control</dt>
                    <dd>{percent(result.negative)}</dd>
                    <small>Empty corpus · maximum 20% asserted</small>
                  </div>
                  <div>
                    <dt>Trial recoverability</dt>
                    <dd>{result.trialScores.map(percent).join(" / ")}</dd>
                    <small>Three independent backup attempts</small>
                  </div>
                </dl>
                <p>
                  A fact is recovered when at least two backup trials
                  substantiate it.
                </p>
              </>
            )}
          </div>
        )}
      </section>
    </>
  );
}
