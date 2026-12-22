# KNOWHOW ZERO verification

## Verified locally

- Strict TypeScript checking, ESLint, the UI token check, Vitest coverage and the production Vite build pass. Both Forge handlers also bundle locally for Node.js 24.
- Property tests compare the departure solver against brute force and verify BM25 term-frequency ranking and literal normalisation. Regression tests cover held-out fix evidence, forged and unread citations, calibration, and queue redelivery and checkpoints.
- The throwaway Forge probe app type-checks, lints and builds. Both manifests and handlers pass the Forge CLI client-side checks using temporary structural test IDs. The main app is now registered. The probe app is not.
- Chromium exercised the built preview over loopback. The local fixture provider uses the same snapshot, retrieval, grading and scoring engine as the Forge path. The walkthrough also checks recovery from a malformed component link and rejects an edited answer with a quote absent from its source.

| Surface | Verified behavior | Screenshot |
| --- | --- | --- |
| Organization | Empty state, demo seed, four components with computed results | [Light organization view](qa/portfolio-light.png) |
| Component | Ledger starts at 36% written readiness and bus factor 1. The breaking set makes three requirements unavailable and continuity falls to 73%. | [Light Survival simulation](qa/survival-light.png) |
| The Replay | Results, evidence, positive and negative controls, two captured notes and a rerun. The rerun recovered 6 of 11 facts, with 55% readiness and bus factor 3. | [Dark Replay](qa/replay-dark.png) |
| Admin | Settings, theme, captured-write audit entries | [Dark admin view](qa/admin-dark.png) |
| Issue panel | Mobile layout, second fixture issue, answer key review and confirmation | [Mobile issue panel](qa/issue-panel-mobile.png) |

Run `npm run coverage` for the local engine and mocked queue checks. To repeat the browser walkthrough with Python Playwright and Chromium installed, serve the built `apps/forge/static/ui/dist` directory on loopback port 4173 and run `python scripts/verify-preview.py`.

## Free model fallback

- Mocked tests cover the switch on the daily cap and on Atlassian's quota error, a full restart on the free model, resuming after a rate limit, and the cases that must send nothing: switch off, no key, or a failure unrelated to tokens.
- Client tests cover JSON and tool requests, short and long rate limits, the shared per-minute allowance, truncated replies and a rejected key.
- The manifest passes the Forge CLI's JSON schema with a placeholder app ID.
- The Admin switch saves and survives a reload. It and the Replay's model label were checked in the local preview, using a temporary provider tag for the label.
- On 22 December 2026, `npm run check:free-model` completed a real drill on sample issue KPAY-41 in 7 seconds with 6 calls. All 10 facts were graded, the positive control scored 80%, the negative control 0%, and recoverability was 40%. That run was local. Drills on an Atlassian site are recorded below.

## Live on an Atlassian site

Tested on 22 December 2026 with development version 2.9.0, on a Jira and Confluence cloud site. The Forge LLM cap was zero, so every drill ran on the free fallback model.

| Check | Result |
| --- | --- |
| One-click demo setup | Created five issues and four runbooks and ran four drills. Running it again made no duplicates. |
| Drill results | Card Auth Gateway 33%, Ledger 36% (4 of 11), Settlement Batch 67%, Notifications 100%. Controls passed on all four. |
| Repeat Ledger drill | 36% again. Attempts scored 36%, 36% and 36%. Positive control 100%, negative control 0%. |
| Survival simulation | The breaking set makes three facts unavailable and takes continuity to 73%. Bus factor 1. |
| Capture and rerun | Two notes saved as Confluence pages. The rerun recovered 6 of 11 (55%), with bus factor 3. |
| Issue sidebar | The open incident showed "36% ready" and its briefing. On the first load the badge appeared only after the panel was opened and closed. |
| Rovo Drill Proctor | Asked about the open incident, it called `check_recoverability` and answered no: 55% against 80%, with the five missing steps. |
| Production version | Version 2.1.0, installed with the CLI on the same site and set up from scratch in a second project. All four drills passed their controls with the same scores: 33%, 36%, 67% and 100%. Setup and drills took about two and a half minutes and about 17 model requests. |
| Admin settings | Scope, model switch and threshold save and survive a reload. |

![Drill Proctor on the live site](media/rovo.jpg)

## Not tested live

| Item | Status |
| --- | --- |
| Installing from the public link on a clean site | Pending. The link is live and its install page opens. |
| Weekly privacy report | Covered by mocked tests. It has not run on a site yet. |
| Drills on Forge LLM | Covered by mocked tests. No paid tokens were used. |
| Interviewer agent and capture tasks | Handlers and manifest in place |
| MCP tools from an outside client | Declared and deployed. The tools share their handlers with the Rovo actions, and only `check_recoverability` has run live. |
| Answer-key extraction from a non-demo issue | Checked in the local preview |
| Historical mode against real page versions | Covered by local tests |
| Realtime delivery on its own | Progress updated live, but polling also runs, so the source was not isolated |
| Dark theme on the site | Checked in the local preview |

`forge lint` reports zero errors and one warning. `app.rovo` metadata becomes mandatory for deployments on 5 January 2027. Forge CLI 14.2.0 rejects the field, so adding it needs a newer CLI.
