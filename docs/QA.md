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
- On 22 December 2026, `npm run check:free-model` completed a real drill on sample issue KPAY-41 in 7 seconds with 6 calls. All 10 facts were graded, the positive control scored 80%, the negative control 0%, and recoverability was 40%. That run was local. A drill on an Atlassian site is still pending.

## Live Forge gates

| Gate | Status |
| --- | --- |
| New Forge app ID, deployment and install link | Registered and deployed to the development environment on 22 December 2026. Installation pending a site. |
| Optional Confluence and historical versions | Probe UI built. Live S1 and S2 pending. |
| Billable tool loop and Realtime delivery | Probe UI built. Live S3 and S5 pending. Token budget and redelivery paths covered locally. |
| Free model fallback | Local drill passed. Pending a drill on the development site with the token cap at zero. |
| Jira comment property | Probe UI built. Live S4 pending. |
| Clean-site walkthrough | Pending install link and a second site |
| Rovo action execution and Interviewer | Manifest and handlers implemented. Live agent verification pending. |
| Full `forge lint` | Main app: zero errors, one warning. `app.rovo` metadata becomes mandatory for deployments on 5 January 2027, and Forge CLI 14.2.0 rejects the field, so adding it needs a newer CLI. Probe app: client-side checks only. |
| Public video and Devpost submission | Draft assets are in [VIDEO_SCRIPT.md](../VIDEO_SCRIPT.md) and [SUBMISSION.md](../SUBMISSION.md). Publishing remains pending. |

On the fresh test site, connect Confluence, create a demo or select a resolved issue, confirm its answer key, wait for the drill, then inspect calibration and evidence in both themes. Set the token cap to zero with the fallback off and confirm the budget message. Use a deliberately incomplete positive control to verify that the unreliable state stays visible and is excluded from scoring. Restore the desired budget, capture a missing fact and re-run. Follow the [platform-probe matrix](../spikes/forge-platform/README.md) for individual receipts.
