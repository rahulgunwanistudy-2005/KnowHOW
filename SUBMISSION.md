# KNOWHOW ZERO

**Tagline:** Before you hand over the work, find out what's missing.

**Category:** Apps for Software Teams

**Bonus categories:** Best Agents (Rovo), Best app with Atlassian MCP

**Demo video:** _add the public YouTube link_

**Install link:** [Install KNOWHOW ZERO on your Jira site](https://developer.atlassian.com/console/install/321943d2-60e2-4323-ad82-0e9f5f410a1b?signature=AYABeLrT6BHP9Um1HsVqEVKO8BUAAAADAAdhd3Mta21zAEthcm46YXdzOmttczp1cy13ZXN0LTI6NzA5NTg3ODM1MjQzOmtleS83MDVlZDY3MC1mNTdjLTQxYjUtOWY5Yi1lM2YyZGNjMTQ2ZTcAuAECAQB4CxqLTo9l4lqXuFjNim1xJM%2Bp%2F3TVP9xHS2BrU5DRRucB4P9ZpBLFNcLiLGlapEW0TwAAAH4wfAYJKoZIhvcNAQcGoG8wbQIBADBoBgkqhkiG9w0BBwEwHgYJYIZIAWUDBAEuMBEEDGUS6GMRfk%2BqHs%2BvzgIBEIA7TDnIX%2FCBqyN4f9k1S5fIy%2FteEn%2Bai1Obmloy1SCawqiIAuG9IVjEDNGVBlrN%2Bs4alquUJW55rhXqAx0AB2F3cy1rbXMAS2Fybjphd3M6a21zOmV1LXdlc3QtMTo3MDk1ODc4MzUyNDM6a2V5LzQ2MzBjZTZiLTAwYzMtNGRlMi04NzdiLTYyN2UyMDYwZTVjYwC4AQICAHi9bVMAkme4qVQX1fQHo6ePw3H40A7cGfz7yrmSfBWMXgFbQfcQ9oZuqYZgCIabLVsUAAAAfjB8BgkqhkiG9w0BBwagbzBtAgEAMGgGCSqGSIb3DQEHATAeBglghkgBZQMEAS4wEQQM7jwP29S1XvuI6fWSAgEQgDuugAXCEmEIRzDCXNwzOZKSkCXWDDSziEd8QUmzNegpP26kCWOIu9jan6m%2FrX6XQihRNqMx1mKEp%2FsvmAAHYXdzLWttcwBLYXJuOmF3czprbXM6dXMtZWFzdC0xOjcwOTU4NzgzNTI0MzprZXkvNmMxMjBiYTAtNGNkNS00OTg1LWI4MmUtNDBhMDQ5NTJjYzU3ALgBAgIAeDYASx0XCjkny4iLV6vz%2BKtEGSGT6kdt0QRpkn6D%2FlVEAWGcOpwxP1hR9FM58heQe1EAAAB%2BMHwGCSqGSIb3DQEHBqBvMG0CAQAwaAYJKoZIhvcNAQcBMB4GCWCGSAFlAwQBLjARBAwB5ecIiWf7%2BLHDzCoCARCAO7Ay0FRxBsPimhGhW6A1Or%2BZRQjIjxW6yU7x83Qy6KA3wPapNPgr0CXQa5HoDHX2YTv%2FY8XlasZCeVv4AgAAAAAMAAAQAAAAAAAAAAAAAAAAAMotFPmjlCqVEgITXnSTYcX%2F%2F%2F%2F%2FAAAAAQAAAAAAAAAAAAAAAQAAADJXz9sNBKcfTscIANlGOi6zH9xXCnMCTsFMyy3j6V8MeGA0cLPZQVhgsFdpBEHoqQBR7m9VZMUq8ijh%2BVwjp6BPcqM%3D&product=jira&product=confluence)

**Code:** https://github.com/rahulgunwanistudy-2005/KnowHOW

---

**KNOWHOW ZERO replays a fix your team has already made, using only what the team wrote down. Then it puts the answer on the Jira issue: can someone else do this, or an agent?**

![A readiness badge on an open Jira issue](docs/media/badge.jpg)

## Why it matters

The payment ledger is posting twice. Finance needs it fixed by six, and the engineer who fixed it last time is away. There is a ticket and there is a runbook. Nobody knows whether they are enough.

This is common. Researchers studied 133 popular GitHub projects and estimated that 65% would be in trouble if one or two people left. That estimate comes from who wrote which files, and when the researchers asked the developers, only 53% of answers agreed or partly agreed. [Avelino et al., 2016](https://arxiv.org/abs/1604.06766)

Counting who touched the code is an indirect measure. AI agents make the question more urgent, because an agent has only the written record to work from. If a step was never written down, the agent can't ask the person who remembers it.

## What it does

1. **Replays a real fix.** A resolved Jira issue becomes an answer key: the commands, values and ordering the fix depended on. For your own issues, a person reviews and confirms the key first.
2. **Tests a backup.** A backup agent gets the original ticket and your Jira and Confluence knowledge, without the fix. It writes a recovery plan and cites a source for each step.
3. **Shows the gaps.** The Replay puts what the fix needed beside what the backup could prove.
4. **Simulates departures.** Remove people and see which steps go with them. The bus factor is the smallest group whose departure takes the component below your threshold.
5. **Closes the gaps.** Write down a missing step and it becomes a Confluence page linked to the incident. Run the drill again and see whether the score moves.
6. **Warns before the work starts.** Every issue on a measured component shows its readiness in the sidebar. The Rovo agent answers "Can I hand this to an agent?" with the figures and the missing steps.

![The Replay: what the fix needed, and what the backup could prove](docs/media/replay.jpg)

## How it works

![How a drill works](docs/media/how.jpg)

**A citation has to hold up.** A step counts only if the exact command or value appears in the plan and in the passage it cites. The backup runs three times, and a step must be recovered in at least two of them.

**Every drill tests itself.** One control gives the backup the real fix, so it should score high. The other gives it no documents, so it should score near zero. If either control fails, the result is marked unreliable and left out of the component's score.

![Calibration controls on a live drill](docs/media/calibration.jpg)

**The departure result is exact** for up to 22 people. Above that, the app shows a lower and an upper bound and labels them.

**It measures components, never people.** Participants are anonymous in the simulation, and there are no rankings.

## Built on Atlassian

- **Jira:** a global page, an admin page, an issue panel and a sidebar badge on every issue.
- **Confluence:** runbooks are read from it, and recovery notes are written back.
- **Forge:** Custom UI, async queues with saved checkpoints, Forge SQL, Realtime, and Forge LLM with a daily token cap enforced on the server.
- **Rovo:** two agents and five actions.
- **Atlassian MCP:** three read-only tools, with an open-source skill file.

Drills use Forge LLM while there is token budget. If the budget runs out, an admin can let drills finish on a free open model hosted by Groq. That is off by default. When it is on, issue text and matching passages go to Groq, the app's only external address. The Replay names the model that ran.

## Results on a live Jira site

Measured on 22 December 2026 with Kestrel Payments, the fictional demo company the app creates for you. All of these drills ran on the free fallback model.

| Component | Steps a backup could recover | Bus factor | Controls |
| --- | --- | --- | --- |
| Card Auth Gateway | 33% | 1 | Passed |
| Ledger | 36% (4 of 11) | 1 | Passed |
| Settlement Batch | 67% | 1 | Passed |
| Notifications | 100% | Survives any departure | Passed |
| **Ledger, after writing down two steps** | **55% (6 of 11)** | **3** | Passed |

On the Ledger drill, the control with the real fix scored 100% and the control with no documents scored 0%. All three attempts scored 36%. One Ledger drill used about 5,000 tokens and took about 20 seconds.

This is a small demo with four incidents. It shows that the loop works on a live site. It doesn't show how accurate the score is on other teams' incidents.

![Ledger after two recovery notes](docs/media/rerun.jpg)

## Best Agents (Rovo)

**Drill Proctor** answers "Can I hand this to an agent?" On the live site we asked it about an open ledger incident. It called `check_recoverability`, then said no: 55% against a threshold of 80%, with the five steps still missing. It reports only measured figures, and it won't start a drill without your approval.

**Interviewer** picks up a capture task, asks for the missing guidance one question at a time, reads the text back, and saves it only after you approve.

![Drill Proctor answering on an open incident](docs/media/rovo.jpg)

## Best app with Atlassian MCP

`check_recoverability`, `explain_gap` and `list_lost_facts` are declared as Forge MCP tools, so an agent outside Jira can run the same check before it takes a ticket. The open-source skill [`check-before-handoff`](skills/check-before-handoff/SKILL.md) tells an agent how to use them: check first, stop if the component isn't ready, and ask for the missing steps instead of inventing them.

## Try it

You need a Jira site where you are an admin, with Confluence on the same site. A free Atlassian site works.

1. Open the install link, select **Get app**, choose your site and approve the permissions. Install it for Jira, then for Confluence.
2. In Jira, open **Apps → KNOWHOW ZERO**.
3. Choose a test project and a Confluence space, tick **Use the free model**, and select **Create demo company and run drills**. This adds five issues and four runbooks, then runs four drills. This took about two and a half minutes in our test.
4. Open **Ledger** and select **Show the breaking set**.
5. Under **Fix replays**, open **Ledger replay double-posted payments**. Look at **The Replay** and **Calibration**.
6. On a step marked Missing, open **Capture this fact**, write the step with its exact command or value, and select **Write it down**. Then select **Re-run against today**.
7. Open the demo issue **Ledger is double-posting again after this morning's replay**. Find **KNOWHOW ZERO** in the right sidebar.
8. Select **Ask Rovo**, switch to **KNOWHOW ZERO Drill Proctor**, and ask "Can I hand this issue to an agent?"

The free model has a daily limit shared by every site that uses this install. If a drill reports the limit, it says when to try again.

No Jira site to hand? `npm ci && npm run dev` opens the same interface and engine in your browser with sample data and no account.

## What's next

- Test the score on real incidents from more teams.
- Test the historical mode, which replays a fix against the documents as they stood when the incident opened, on a live site.
