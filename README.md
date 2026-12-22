# KNOWHOW ZERO

> Other tools count who touched the code. KNOWHOW ZERO replays the fix.

KNOWHOW ZERO gives software teams a way to check whether someone else can repeat a real fix using Jira and Confluence. It also tells engineering leads how much of that fix a backup agent can recover from the written record.

Avelino and colleagues estimated a truck factor of two or less for 65% of 133 popular GitHub projects. When they asked contributors to assess the estimates, 53% of responses agreed or partly agreed. CodeScene offers off-boarding simulation based on contributions to code. They estimate concentration from who touched what. We replay a real fix against the written record and measure what survives. [A Novel Approach for Estimating Truck Factors](https://arxiv.org/abs/1604.06766) · [CodeScene off-boarding simulation](https://docs.enterprise.codescene.io/versions/7.0.5/guides/simulations/offboarding-simulator.html)

## Try the local preview

```sh
npm ci
npm run dev
```

Open the URL printed by Vite. Select **Create demo company**, open **Ledger** and select **Show the breaking set**. Open **Ledger replay double-posted payments** to see evidence and calibration. The preview uses fictional records, a deterministic fixture provider and the production engine. It runs entirely in the browser.

To replay the measured improvement, write two recovery notes for the facts that mention `ledger_replay_lock` and `LEDGER_WRITE_MODE=shadow`. Include the action as well as the literal. **Re-run against today** changes readiness from 4 of 11 to 6 of 11 and bus factor from 1 to 3 in the local Kestrel Payments fixture. The Notifications component shows what happens when every critical fact is already written and recoverable. See [QA](docs/QA.md) for the test record.

## Try it on Jira

You need to be an admin of a Jira site with Confluence on the same site.

1. [Install the app](https://developer.atlassian.com/console/install/321943d2-60e2-4323-ad82-0e9f5f410a1b?signature=AYABeLrT6BHP9Um1HsVqEVKO8BUAAAADAAdhd3Mta21zAEthcm46YXdzOmttczp1cy13ZXN0LTI6NzA5NTg3ODM1MjQzOmtleS83MDVlZDY3MC1mNTdjLTQxYjUtOWY5Yi1lM2YyZGNjMTQ2ZTcAuAECAQB4CxqLTo9l4lqXuFjNim1xJM%2Bp%2F3TVP9xHS2BrU5DRRucB4P9ZpBLFNcLiLGlapEW0TwAAAH4wfAYJKoZIhvcNAQcGoG8wbQIBADBoBgkqhkiG9w0BBwEwHgYJYIZIAWUDBAEuMBEEDGUS6GMRfk%2BqHs%2BvzgIBEIA7TDnIX%2FCBqyN4f9k1S5fIy%2FteEn%2Bai1Obmloy1SCawqiIAuG9IVjEDNGVBlrN%2Bs4alquUJW55rhXqAx0AB2F3cy1rbXMAS2Fybjphd3M6a21zOmV1LXdlc3QtMTo3MDk1ODc4MzUyNDM6a2V5LzQ2MzBjZTZiLTAwYzMtNGRlMi04NzdiLTYyN2UyMDYwZTVjYwC4AQICAHi9bVMAkme4qVQX1fQHo6ePw3H40A7cGfz7yrmSfBWMXgFbQfcQ9oZuqYZgCIabLVsUAAAAfjB8BgkqhkiG9w0BBwagbzBtAgEAMGgGCSqGSIb3DQEHATAeBglghkgBZQMEAS4wEQQM7jwP29S1XvuI6fWSAgEQgDuugAXCEmEIRzDCXNwzOZKSkCXWDDSziEd8QUmzNegpP26kCWOIu9jan6m%2FrX6XQihRNqMx1mKEp%2FsvmAAHYXdzLWttcwBLYXJuOmF3czprbXM6dXMtZWFzdC0xOjcwOTU4NzgzNTI0MzprZXkvNmMxMjBiYTAtNGNkNS00OTg1LWI4MmUtNDBhMDQ5NTJjYzU3ALgBAgIAeDYASx0XCjkny4iLV6vz%2BKtEGSGT6kdt0QRpkn6D%2FlVEAWGcOpwxP1hR9FM58heQe1EAAAB%2BMHwGCSqGSIb3DQEHBqBvMG0CAQAwaAYJKoZIhvcNAQcBMB4GCWCGSAFlAwQBLjARBAwB5ecIiWf7%2BLHDzCoCARCAO7Ay0FRxBsPimhGhW6A1Or%2BZRQjIjxW6yU7x83Qy6KA3wPapNPgr0CXQa5HoDHX2YTv%2FY8XlasZCeVv4AgAAAAAMAAAQAAAAAAAAAAAAAAAAAMotFPmjlCqVEgITXnSTYcX%2F%2F%2F%2F%2FAAAAAQAAAAAAAAAAAAAAAQAAADJXz9sNBKcfTscIANlGOi6zH9xXCnMCTsFMyy3j6V8MeGA0cLPZQVhgsFdpBEHoqQBR7m9VZMUq8ijh%2BVwjp6BPcqM%3D&product=jira&product=confluence) for Jira and Confluence. For your own deployment, follow [Forge setup](#forge-setup-and-limits).
2. Open **Apps → KNOWHOW ZERO**, choose a test project and a Confluence space, and select **Create demo company and run drills**. With no Forge LLM budget, tick **Use the free model** as well.
3. Open **Ledger**, select **Show the breaking set**, then open the replay to see the evidence and both controls.
4. Capture a missing step and select **Re-run against today**.
5. Open the demo issue **Ledger is double-posting again after this morning's replay** to see its readiness badge, then ask the **KNOWHOW ZERO Drill Proctor** in Rovo if you can hand it over.
6. To use your own incident, open a resolved issue, select **Use this fix as a drill**, and confirm the extracted facts.

![The Replay on a live Jira site](docs/media/replay.jpg)

## How it works

```mermaid
flowchart LR
    J[Jira issue, comments and history] --> A[Forge adapters]
    C[Confluence pages and versions] --> A
    U[Jira Custom UI and Rovo actions] --> R[Forge resolvers]
    R --> Q[Forge async queue]
    Q --> A
    A --> E[Pure TypeScript engine]
    E --> B[BM25 and citation-backed plan]
    B --> G[Literal grader and semantic judge]
    G --> S[Calibration and departure solver]
    E <--> L[Forge LLM]
    L -. tokens used up, if an admin allows .-> F[Free model on Groq]
    F -.-> E
    S --> D[Forge SQL drill checkpoints]
    D --> R
```

- **Answer key.** The extractor proposes atomic facts and exact quotes. A human edits and confirms the key. The backup gets the issue’s opening summary and description. Post-opening Confluence pages linked from the issue can inform the key and are excluded from backup snapshots.
- **Corpus.** Jira comments and Confluence pages feed the lexical index. The historical mode selects versions at issue opening, reconstructs Jira descriptions when prior text is available, and omits comments edited since the cutoff. Both modes exclude the exam issue, duplicate or causal links, and documents linking directly to the issue.
- **Grading.** The backup searches and reads under a ten-call limit. The single-call mode supplies BM25 results up front. Required literals must match both the plan and cited text. The semantic judge returns a quote, which the engine verifies verbatim in the cited passage. Recovery requires agreement in two of three trials.
- **Calibration.** The positive control includes the fix record. The negative control has an empty corpus, and its score counts key facts the backup asserted even without evidence. Exams with positive recovery below 80% or negative assertions above 20% are excluded from component scores.
- **Continuity.** A recovered fact survives every departure. Other critical facts survive while at least one evidenced knower remains. The bus factor is the smallest departure set that takes average continuity across the component’s reliable exams below the configured threshold. Exact subset search covers up to 22 knowers. Beyond that, the UI reports a conservative lower bound and a concrete breaking-set upper bound. Agent readiness ignores knowers and measures written recoverability alone.
- **Capture.** Write a recovery note with provenance or create a Jira task for an evidenced knower. The Interviewer collects guidance and uses the same capture service as the issue panel. A later run measures the expanded corpus.

## Built on Atlassian, with a fallback

KNOWHOW ZERO is built on Atlassian's platform from end to end. Forge runs the app, queues the drills and stores the results. Drills use Forge LLM while there is token budget.

Token budgets run out, and a half-finished drill tells a team nothing. If an admin turns on the fallback, a drill that uses up the daily cap or Atlassian's hourly quota restarts on a free open model hosted by Groq. All its trials, controls and grading then use that provider, so its own calibration decides whether the result counts. The Replay shows which model ran.

The fallback is off by default. When it runs, the issue text, the resolution being graded and the matching Jira and Confluence passages go to Groq, outside Atlassian. Groq's [services agreement](https://console.groq.com/docs/legal/services-agreement) bars it from training on them without the customer's permission, and it [does not retain inference data by default](https://console.groq.com/docs/your-data), though it may log some for up to 30 days for reliability or abuse checks. The manifest declares `api.groq.com` as its only external address. Because of that address, the app does not claim the Runs on Atlassian badge.

To enable it, create a free Groq key, store it, redeploy, then turn on the switch in **KNOWHOW ZERO settings**. The CLI prompts for the value.

```sh
cd apps/forge
forge variables set --environment development --encrypt GROQ_API_KEY
forge deploy -e development
```

The free plan's limits are shared by every site that uses the key. A drill that hits a short limit waits and resumes from its saved trials. One that hits the daily limit stops and says when to retry. To try the free model without Forge, copy `.env.example` to `.env`, add the key and run `npm run check:free-model`.

## Forge setup and limits

Use Node.js 24 with a patch supported by your Forge CLI. Build from the repo root. Register the app once from `apps/forge` to populate the manifest ID.

```sh
npm ci
npm run typecheck
npm run lint
npm run coverage
npm run build
cd apps/forge
forge register "KNOWHOW ZERO"
forge lint
forge deploy -e development
forge install -e development --product jira --site YOUR_DEV_SITE.atlassian.net
```

The Jira global page presents component evidence. The issue panel starts drills and completes capture tasks. The Jira admin page manages the scope, budget, threshold and visibility. Async Events runs extraction and grading. Realtime signals state changes, and the UI also polls durable state. Forge SQL stores exams, trial checkpoints, settings, usage and write audit entries. The site-wide token cap starts at zero and resets at midnight UTC. [Forge distribution](https://developer.atlassian.com/platform/forge/distribute-your-apps/)

Results are component-level with no person rankings. Participant controls are anonymous. Names appear inside fact details and assigned capture tasks, with an admin privacy setting for fact details. Forge drills read Jira and Confluence via the initiating user’s permissions and stay scoped to that account.

The demo company is fictional. Its answer keys and participants come with the app, so its drills start without a review step. Drills on your own issues always need a confirmed answer key. The demo needs a project with an issue type and a Done transition. Snapshot and dashboard caps bound processing, and snapshot warnings show incomplete history. The live results, and what has not been tested on a site yet, are in [QA](docs/QA.md).

Agents outside Jira can use the three read-only MCP tools with the [check-before-handoff](skills/check-before-handoff/SKILL.md) skill.

[MIT License](LICENSE)
