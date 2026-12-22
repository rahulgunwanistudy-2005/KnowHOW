import { useEffect, useState, type ReactNode } from "react";
import { simulate, type BusFactor, type Fact } from "@knowhow/engine";
import type { Scorecard } from "../../../shared/contracts";

export const percent = (value: number | null | undefined) =>
  value == null
    ? "—"
    : new Intl.NumberFormat(undefined, {
        style: "percent",
        maximumFractionDigits: 0,
      }).format(value);

export const shortTime = (value: string) =>
  new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(value));

export const factor = (value: BusFactor) => {
  if (value.method === "survives") return "Survives any departure";
  if (value.method === "unmeasured") return "—";
  return value.method === "bound" ? `≥ ${value.count}` : String(value.count);
};

export function ErrorNotice({ children }: { children: ReactNode }) {
  return (
    <p role="alert" className="notice danger">
      {children}
    </p>
  );
}

export function Pill({
  children,
  tone = "neutral",
}: {
  children: ReactNode;
  tone?: "neutral" | "good" | "warning" | "danger";
}) {
  return <span className={`pill ${tone}`}>{children}</span>;
}

export function ErrorButton({
  label,
  action,
  secondary = false,
  disabled = false,
  children,
}: {
  label: string;
  action: () => Promise<unknown>;
  secondary?: boolean;
  disabled?: boolean;
  children?: ReactNode;
}) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  return (
    <span className="async-action">
      <button
        className={secondary ? "button secondary" : "button"}
        disabled={pending || disabled}
        onClick={async () => {
          setPending(true);
          setError("");
          try {
            await action();
          } catch (error) {
            setError(
              error instanceof Error ? error.message : "The request failed.",
            );
          } finally {
            setPending(false);
          }
        }}
      >
        {pending ? "Working…" : label}
        {children}
      </button>
      {error && (
        <span role="alert" className="inline-error">
          {error}
        </span>
      )}
    </span>
  );
}

export function Trend({
  values,
}: {
  values: { at: string; readiness: number }[];
}) {
  if (!values.length) return <span className="muted">Awaiting a drill</span>;
  return (
    <div
      className="trend"
      role="img"
      aria-label={`Agent readiness history: ${values.map(({ readiness }) => percent(readiness)).join(", ")}`}
    >
      {values.map(({ at, readiness }, index) => (
        <span
          key={`${at}-${index}`}
          style={{ height: `${Math.max(5, readiness * 100)}%` }}
          title={`${percent(readiness)} on ${shortTime(at)}`}
        />
      ))}
    </div>
  );
}

export function FactText({ text }: { text: string }) {
  return (
    <>
      {text
        .split(/(`[^`]+`)/g)
        .map((part, index) =>
          part.startsWith("`") && part.endsWith("`") ? (
            <code key={index}>{part.slice(1, -1)}</code>
          ) : (
            part
          ),
        )}
    </>
  );
}

export function Survival({
  card,
  threshold,
}: {
  card: Scorecard;
  threshold: number;
}) {
  const [departed, setDeparted] = useState<string[]>([]);
  useEffect(() => {
    setDeparted([]);
  }, [card.component.id]);
  const participants = [
    ...new Set(
      card.survival.flatMap(({ facts }) =>
        facts.flatMap(({ knowers }) => knowers),
      ),
    ),
  ];
  const facts = card.survival.flatMap(({ facts }) => facts);
  const { lost, recoverability } = simulate(card.survival, new Set(departed));
  const lostSet = new Set(lost);
  const crossed = recoverability !== null && recoverability + 1e-12 < threshold;
  const labels =
    card.busFactor.method === "bound"
      ? "Show a breaking set"
      : "Show the breaking set";
  const witness = new Set<string>(card.busFactor.lost);
  const breaking = facts.filter(({ id }) => witness.has(id));

  return (
    <section
      className="survival section-card"
      aria-labelledby="survival-heading"
    >
      <div className="section-title">
        <div>
          <h2 id="survival-heading">Survival simulation</h2>
          <p>
            Remove participants to see which critical facts become unavailable.
          </p>
        </div>
        {card.survival.length > 0 && (
          <Pill tone={crossed ? "danger" : "good"}>
            {crossed ? "Below threshold" : "Meets threshold"}
          </Pill>
        )}
      </div>
      {!card.survival.length ? (
        <p className="empty compact">
          Run a calibrated drill to simulate departures.
        </p>
      ) : (
        <>
          <div className="simulation-metric">
            <div>
              <span className="label">Recoverability</span>
              <strong aria-live="polite" className="number">
                {percent(recoverability)}
              </strong>
            </div>
            <div className="simulation-scale">
              <div
                className="scale-track"
                role="meter"
                aria-label="Continuity recoverability"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={Math.round((recoverability ?? 0) * 100)}
              >
                <span
                  className={crossed ? "bar danger-bar" : "bar"}
                  style={{ width: `${(recoverability ?? 0) * 100}%` }}
                />
                <span
                  className="threshold-mark"
                  style={{ left: `${threshold * 100}%` }}
                />
              </div>
              <div className="scale-labels">
                <span>0%</span>
                <span>Threshold {percent(threshold)}</span>
                <span>100%</span>
              </div>
            </div>
          </div>
          <ul className="fact-strip" aria-label="Critical facts">
            {facts.map((fact, index) => (
              <li
                key={fact.id}
                className={
                  lostSet.has(fact.id)
                    ? "lost"
                    : fact.recovered
                      ? "written"
                      : "held"
                }
                title={fact.text}
              >
                <span aria-hidden="true">
                  {String(index + 1).padStart(2, "0")}
                </span>
                <span className="sr-only">
                  {fact.text}{" "}
                  {lostSet.has(fact.id)
                    ? "Unavailable"
                    : fact.recovered
                      ? "Written and recovered"
                      : "Held by remaining participants"}
                </span>
              </li>
            ))}
          </ul>
          <div className="legend">
            <span>
              <i className="written" />
              Written and recovered
            </span>
            <span>
              <i className="held" />
              Held by participants
            </span>
            <span>
              <i className="lost" />
              Unavailable
            </span>
          </div>
          <div className="participants" aria-label="Who is still available">
            {participants.map((name) => (
              <button
                key={name}
                type="button"
                aria-pressed={!departed.includes(name)}
                className="participant"
                onClick={() =>
                  setDeparted((value) =>
                    value.includes(name)
                      ? value.filter((id) => id !== name)
                      : [...value, name],
                  )
                }
              >
                <span aria-hidden="true" className="participant-mark">
                  {name.split(" ").at(-1)?.padStart(2, "0")}
                </span>
                <span>
                  {name}
                  <small>
                    {departed.includes(name) ? "Departed" : "Available"}
                  </small>
                </span>
              </button>
            ))}
          </div>
          <div className="simulation-footer">
            <div>
              <span className="label">Proven bus factor</span>
              <strong>{factor(card.busFactor)}</strong>
            </div>
            <div className="actions">
              {card.busFactor.breakingSet.length > 0 && (
                <button
                  className="button secondary"
                  onClick={() => setDeparted(card.busFactor.breakingSet)}
                >
                  {labels}
                </button>
              )}
              <button
                className="button quiet"
                disabled={!departed.length}
                onClick={() => setDeparted([])}
              >
                Reset simulation
              </button>
            </div>
          </div>
          {lost.length ? (
            <details open>
              <summary>
                {lost.length} unavailable {lost.length === 1 ? "fact" : "facts"}
              </summary>
              <ul>
                {facts
                  .filter(({ id }) => lostSet.has(id))
                  .map(({ id, text }) => (
                    <li key={id}>
                      <FactText text={text} />
                    </li>
                  ))}
              </ul>
            </details>
          ) : (
            breaking.length > 0 && (
              <details>
                <summary>{breaking.length} facts in a breaking set</summary>
                <ul>
                  {breaking.map(({ id, text }) => (
                    <li key={id}>
                      <FactText text={text} />
                    </li>
                  ))}
                </ul>
              </details>
            )
          )}
        </>
      )}
    </section>
  );
}

export function FactEditor({
  value,
  set,
}: {
  value: Fact;
  set: (value: Fact) => void;
}) {
  return (
    <div className="fact-editor">
      <label>
        Fact
        <textarea
          rows={2}
          value={value.text}
          onChange={(event) => set({ ...value, text: event.target.value })}
        />
      </label>
      <div className="fields">
        <label>
          Kind
          <select
            value={value.kind}
            onChange={(event) =>
              set({ ...value, kind: event.target.value as Fact["kind"] })
            }
          >
            {["literal", "procedural", "config", "rationale"].map((kind) => (
              <option key={kind}>{kind}</option>
            ))}
          </select>
        </label>
        <label className="grow">
          Required literals
          <input
            key={value.id}
            defaultValue={value.literals.join("; ")}
            onChange={(event) =>
              set({
                ...value,
                literals: event.target.value
                  .split(";")
                  .map((part) => part.trim())
                  .filter(Boolean),
              })
            }
          />
        </label>
        <label className="check">
          <input
            type="checkbox"
            checked={value.critical}
            onChange={(event) =>
              set({ ...value, critical: event.target.checked })
            }
          />
          Critical
        </label>
      </div>
      <label>
        Exact resolution quote
        <textarea
          rows={2}
          value={value.quote}
          onChange={(event) => set({ ...value, quote: event.target.value })}
        />
      </label>
    </div>
  );
}
