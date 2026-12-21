# KNOWHOW ZERO Platform Probes

This throwaway Forge app tests the APIs the product depends on. Each probe has its own action and pass criteria. The page shows API receipts and never supplies substitute results.

## Register and install

1. Use Node.js 24 and [install and sign in to the Forge CLI](https://developer.atlassian.com/platform/forge/getting-started/).
2. From this directory run `npm ci`, `npm run typecheck`, `npm run lint` and `npm run build`.
3. Run `forge register "KNOWHOW ZERO Platform Probes"` once to add the app ID to `manifest.yml`. Run `forge lint` and `forge deploy -e development`.
4. Install on the development Jira site with `forge install -e development --product jira --site YOUR_DEV_SITE.atlassian.net`. Connect Confluence on the same site. [App compatibility](https://developer.atlassian.com/platform/forge/app-compatibility/)
5. For S1, also deploy this throwaway app to production, enable sharing in the Forge developer console and install from the link on the clean test site. [Forge distribution](https://developer.atlassian.com/platform/forge/distribute-your-apps/)

## Run the probes

Open **Apps → KNOWHOW ZERO Platform Probes** in Jira. Use synthetic fixtures on the test site.

| Probe | Pass evidence | Fallback if the live check fails |
| --- | --- | --- |
| S1 · Cross-product installation | On the clean site, install through the link into Jira and connect Confluence. Enter a readable page's numeric ID. **Read page** shows its ID, title and current version. | Jira-only knowledge source with a Runbooks issue type |
| S2 · Historical Confluence bodies | Publish a page with `KZ-VERSION-ONE`, then replace it and publish twice, leaving `KZ-VERSION-THREE` in version 3. **Compare versions** returns versions 1 and 3 with `matchesFixture: true`. | Current snapshot mode |
| S3 · Tool calling on a queue | With Forge LLM billing enabled, **Run billed LLM probe** returns a complete receipt for `read_fixture` followed by `submit_plan`, with measured input and output token counts. | Single Forge LLM call with retrieved context if chat works and tool calling fails |
| S4 · Jira comment property | On a test issue add a comment containing `KZ-PERSONA-FIXTURE`. Enter the issue key and numeric comment ID. **Write and verify property** returns `matchesFixture: true`. This writes `knowhow.persona` on that fixture comment. | SQL persona map keyed by comment ID |
| S5 · Queue to browser Realtime | **Send queue event** returns a complete S5 receipt with transport `Realtime`. A stored receipt confirms queue execution only. | Poll for status every two seconds |

Record observations in [ADR 001](../../docs/adr/001-spikes.md). Keep the app ID separate from the product registration.
