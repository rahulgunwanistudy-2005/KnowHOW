import {
  literalCandidates,
  type Document,
  type Fact,
  type Issue,
  type Passage,
} from "@knowhow/engine";
import type { Component } from "./contracts";

const project = "KPAY";
const opened = "2026-10-14T09:00:00.000Z";
const resolved = "2026-10-14T15:00:00.000Z";
const written = "2026-10-12T09:00:00.000Z";

const people = {
  priya: "Priya",
  mei: "Mei",
  jordan: "Jordan",
  tomas: "Tomás",
  ella: "Ella",
  sam: "Sam",
  diego: "Diego",
  nour: "Nour",
  ivy: "Ivy",
};
type Person = keyof typeof people;

export const demoComponents: Component[] = [
  { id: "ledger", project, name: "Ledger", label: "ledger" },
  { id: "auth", project, name: "Card Auth Gateway", label: "card-auth" },
  { id: "settlement", project, name: "Settlement Batch", label: "settlement" },
  {
    id: "notifications",
    project,
    name: "Notifications",
    label: "notifications",
  },
];

type FixtureFact = { text: string; written: boolean; reviewers?: Person[] };
const ledger: FixtureFact[] = [
  { text: "Pause replay with `LEDGER_REPLAY_ENABLED=false`.", written: true },
  {
    text: "Load the event watermark from `ledger_last_good_sequence`.",
    written: true,
  },
  { text: "Run verification with `ledger_validate --dry-run`.", written: true },
  { text: "Compare the journal against `ledger_daily_totals`.", written: true },
  {
    text: "Hold the advisory lock `ledger_replay_lock` throughout reconciliation.",
    written: false,
  },
  {
    text: "Set `LEDGER_WRITE_MODE=shadow` before the first replay batch.",
    written: false,
  },
  {
    text: "Rebuild deduplication keys using `ledger_reconcile_v2`.",
    written: false,
  },
  {
    text: "Apply the backfill in `ledger_sequence_order`.",
    written: false,
    reviewers: ["mei", "jordan"],
  },
  {
    text: "Pin reconciliation to `LEDGER_REPLAY_SCHEMA=v2.3.1`.",
    written: false,
    reviewers: ["mei", "jordan"],
  },
  {
    text: "Quarantine partial events in `ledger_replay_quarantine`.",
    written: false,
    reviewers: ["mei", "jordan"],
  },
  {
    text: "Clear the replay buffer with `ledger_flush --verified`.",
    written: false,
    reviewers: ["mei", "jordan"],
  },
];
const specs: {
  key: string;
  title: string;
  component: number;
  resolver: Person;
  facts: FixtureFact[];
}[] = [
  {
    key: "KPAY-41",
    title: "Ledger replay double-posted payments",
    component: 0,
    resolver: "priya",
    facts: ledger,
  },
  {
    key: "KPAY-55",
    title: "Certificate rotation interrupted card authorizations",
    component: 1,
    resolver: "ella",
    facts: [
      { text: "Check traffic with `auth_health --dry-run`.", written: true },
      {
        text: "Stage the replacement chain in `auth_peer_allowlist` before rotation.",
        written: false,
      },
      {
        text: "Use the `auth_cert_fallback` route until every gateway accepts the chain.",
        written: false,
        reviewers: ["sam"],
      },
    ],
  },
  {
    key: "KPAY-67",
    title: "Settlement cut-off used the wrong timezone",
    component: 2,
    resolver: "tomas",
    facts: [
      {
        text: "Inspect the cut-off from `settlement_cycle_log`.",
        written: true,
      },
      {
        text: "Set `SETTLEMENT_TZ_OVERRIDE=UTC` before starting the batch.",
        written: false,
      },
      { text: "Requeue jobs in `settlement_cutoff_review`.", written: true },
    ],
  },
  {
    key: "KPAY-81",
    title: "Duplicate receipts after a notification worker restart",
    component: 3,
    resolver: "ivy",
    facts: [
      {
        text: "Fence duplicate sends with `NOTIFICATION_DEDUPE=true`.",
        written: true,
      },
      { text: "Replay only entries in `notify_unsent_events`.", written: true },
    ],
  },
];

/** An unresolved incident, so the issue panel has something to warn about. */
export const demoIncident = {
  title: "Ledger is double-posting again after this morning's replay",
  description:
    "Customers were charged once but the ledger shows two postings. Finance needs the balances corrected before the 18:00 close.",
  label: "ledger",
};

const fictional = (id: Person) => ({
  id: `demo:${id}`,
  name: `${people[id]} (fictional)`,
});
/** The fictional engineer who last edited a demo runbook. */
export const demoWriter = (runbook: Document) =>
  fictional(runbook.author as Person);
/** The fix record as separate comments, one per fictional engineer. */
export const demoThread = (key: string) => {
  const spec = specs.find((entry) => entry.key === key)!;
  const reviewers = [
    ...new Set(spec.facts.flatMap(({ reviewers }) => reviewers ?? [])),
  ];
  return [
    {
      author: fictional(spec.resolver),
      text: spec.facts.map(({ text }) => text).join("\n"),
    },
    ...reviewers.map((id) => ({
      author: fictional(id),
      text: spec.facts
        .filter(({ reviewers }) => reviewers?.includes(id))
        .map(({ text }) => text)
        .join("\n"),
    })),
  ];
};

/** The demo's own answer key, checked against the comments that were written. */
export const demoAnswerKey = (key: string, source: Passage): Fact[] =>
  specs
    .find((entry) => entry.key === key)!
    .facts.map(({ text }, index) => ({
      id: `fact-${index + 1}`,
      text,
      kind: "literal",
      literals: [...text.matchAll(/`([^`]+)`/g)].flatMap((match) =>
        literalCandidates(match[0]).slice(0, 1),
      ),
      critical: true,
      sourceId: source.id,
      quote: text,
    }));

function passage(
  id: string,
  title: string,
  text: string,
  author: Person,
  at: string,
): Passage {
  return { id, title, text, ref: id, at, author, authorName: people[author] };
}

export function demoFixtures() {
  const issues = specs.map((spec) => ({
    componentId: demoComponents[spec.component].id,
    issue: {
      key: spec.key,
      project,
      title: spec.title,
      description: `Investigate ${spec.title.toLowerCase()}. Prepare a safe recovery plan.`,
      at: opened,
      resolvedAt: resolved,
      resolver: spec.resolver,
      resolverName: people[spec.resolver],
      relatedKeys: [],
      resolution: [
        passage(
          `${spec.key}/resolution`,
          "Resolver's fix",
          spec.facts.map(({ text }) => text).join("\n"),
          spec.resolver,
          resolved,
        ),
        ...Object.keys(people).flatMap((id) => {
          const review = spec.facts.filter(({ reviewers }) =>
            reviewers?.includes(id as Person),
          );
          return review.length
            ? [
                passage(
                  `${spec.key}/review-${id}`,
                  "Reviewer confirmation",
                  review.map(({ text }) => text).join("\n"),
                  id as Person,
                  resolved,
                ),
              ]
            : [];
        }),
      ],
    } satisfies Issue,
  }));
  const docs: Document[] = [];
  for (const spec of specs) {
    const component = demoComponents[spec.component];
    const runbook = `runbook-${component.id}`;
    const title = `${component.name} recovery runbook`;
    const known = spec.facts.filter((fact) => fact.written);
    docs.push({
      ...passage(
        `${runbook}-v1`,
        title,
        `<h2>${spec.title}</h2>${known.map(({ text }) => `<p>${text}</p>`).join("")}`,
        "mei",
        written,
      ),
      ref: runbook,
      version: 1,
      source: "confluence",
    });
    docs.push({
      ...passage(
        `${runbook}-v2`,
        title,
        `<h2>${spec.title}</h2><p>Open an incident before running recovery.</p>${known.map(({ text }) => `<p>${text}</p>`).join("")}`,
        "jordan",
        "2026-10-13T09:00:00.000Z",
      ),
      ref: runbook,
      version: 2,
      source: "confluence",
    });
    const referenceTitles = [
      "Architecture",
      "Onboarding",
      "Incident review policy",
      "Ownership",
    ];
    referenceTitles.forEach((section, i) => {
      const ref = `${component.id}-ref-${i}`;
      for (const version of [1, 2]) {
        docs.push({
          ...passage(
            `${ref}-v${version}`,
            `${component.name} ${section}`,
            `<h2>${section}</h2><p>Review the ${component.name} escalation channel before changing the recovery process.</p>${version === 2 ? "<p>Keep the incident timeline in the ticket.</p>" : ""}`,
            ["sam", "diego", "nour", "ivy"][i] as Person,
            written,
          ),
          ref,
          source: "confluence",
          version,
        });
      }
    });
  }
  return { issues, docs };
}
