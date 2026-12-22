# KNOWHOW ZERO

**Category:** Apps for Software Teams  
**Bonus:** Best Agents (Rovo)

## Inspiration

Imagine the engineer who last fixed your payment ledger is unavailable. The incident ticket tells you what went wrong, and the runbook gives you the general procedure. Neither tells you which write mode must be active before you replay the first batch. You can assign someone to recover the ledger, but you still need to know whether the team has recorded what they need.

Authorship is a useful warning. It is an indirect measure of whether a team can do the work again. A study of 133 GitHub projects estimated that 65% had a truck factor of two or less. Only 53% of contributor responses agreed or partly agreed with the estimates. We built KNOWHOW ZERO to examine the specific work that would become difficult and the evidence a backup could use. [Avelino et al.](https://arxiv.org/abs/1604.06766)

## What it does

KNOWHOW ZERO turns a resolved Jira issue into a continuity drill. It reads the fix, proposes a short answer key, and asks an engineer to confirm the requirements. Those requirements can be concrete values, commands, ordering constraints, or reasons a particular sequence matters.

A backup gets the opening issue description and the written knowledge in the selected snapshot. It searches Jira and Confluence, reads the passages it finds, and submits a plan with citations. The exam view pairs each confirmed fact with the evidence the backup produced. It shows the gaps, which ones were asserted without support, and where a teammate can find more context.

The component view answers two different questions. Agent readiness measures what can be recovered from written evidence. The Survival simulation includes people who still hold a missing fact. Toggle participants and the view shows which requirements become unavailable. The component’s modeled bus factor is the smallest departure set that drops continuity below the team’s threshold.

## How we built it

A pure TypeScript engine builds a point-in-time corpus, indexes documents with BM25, validates citations, grades plans and solves the departure problem. Forge adapters supply Jira and Confluence data. A Forge LLM model performs the backup and a judge evaluates conceptual requirements. The deterministic grader checks that required literals occur in a plan step and in the passage it cites. Conceptual recovery requires a supporting quotation that matches the cited text verbatim.

Every graded exam runs three backup trials and two calibration controls. One control supplies the fix record. The other supplies an empty corpus and exposes assertions the backup cannot substantiate. Calibration failures remain visible in the Replay and are excluded from aggregate scores. The exact solver searches subsets through 22 knowers and labels bounds on larger components. Team results stay at component level.

## Atlassian technology

KNOWHOW ZERO is a Forge app. It uses Jira global, issue and admin modules with Custom UI to make a drill available from the issue an engineer is already reading. The Jira and Confluence REST APIs provide the corpus. Forge Async Events handles the long-running backup and grading process. Forge SQL persists checkpoints, the audit trail and the token ledger. Forge Realtime delivers progress, with polling as a fallback. The manifest declares Jira as required and Confluence as optional on the same site.

Every drill starts on Forge LLM. Token budgets run out, so an admin can also allow a fallback: a drill that uses up its Forge LLM tokens restarts on a free open model hosted by Groq. The Replay names the model that ran, and that model's own controls decide whether the result counts. The fallback is off by default. When it runs, issue text and matching passages leave Atlassian for Groq, the only external address in the manifest.

## Best Agents

**Drill Proctor** reads the measured state of a component or issue. It reports reliable results, the mode of the replay and the critical facts a backup could not recover. **Interviewer** helps someone answer a specific Jira capture task. It reads the guidance back for approval before writing the recovery note with provenance.

The agents use five reusable Forge actions. `check_recoverability` is the tool an agent can call before taking a ticket. Its response includes calibration status, measured readiness, threshold and remaining gaps. `explain_gap` retrieves the evidence for a specific drill, while `list_lost_facts` returns the component’s missing requirements. `start_drill` queues answer-key extraction after confirmation. `capture_fact` saves approved guidance from a task. The app also declares the three read actions as Rovo MCP tools for customer-built agents.

## What changed in the demo

In the local Kestrel Payments fixture, Ledger starts with four of eleven critical facts recovered. Two captured notes raise this to six, and the modeled bus factor moves from one to three at the 80% threshold. These figures are produced by rerunning the engine against the updated records. Live Forge model results will be recorded separately after site verification.

## Testing access

The local preview and reproduction steps are in [README](README.md). Forge registration, fresh-site installation, public video and submission are pending. The current verification record is in [QA](docs/QA.md).
