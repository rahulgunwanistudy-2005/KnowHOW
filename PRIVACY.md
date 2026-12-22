# KNOWHOW ZERO privacy policy

Last updated: 22 December 2026

KNOWHOW ZERO is a Forge app for Jira and Confluence. It checks whether a past fix can be repeated from what a team has written down.

## What the app reads

It reads Jira issues, comments and issue history, and Confluence pages. Drills run with the permissions of the person who starts them.

## What the app stores

Results are stored in Forge SQL, on Atlassian's infrastructure, separately for each site. Stored records can include:

- the text of the replayed issue and the Jira and Confluence passages used in a drill
- drill results, answer keys, settings, and a log of notes the app wrote
- Atlassian account IDs and display names of people who wrote, resolved or own that content

The app does not collect passwords or payment details, and it has no advertising or analytics.

## Who receives data

- **Atlassian** hosts the app and its storage. If your admin sets a token budget, drills also use Atlassian's Forge LLM service.
- **Groq** receives data only if your admin turns on the free fallback model. It then receives issue text, the fix being checked and matching Jira and Confluence passages. These can contain personal data that people wrote in them. The option is off by default. See Groq's [data policy](https://console.groq.com/docs/your-data).
- **The developer** can see app logs, which record a random drill ID and the drill's progress. Error messages from the platform can also appear there. A site admin can turn off this access at admin.atlassian.com.

Data is not sold, and it is not shared with anyone else.

## How long data is kept

Records stay while the app is installed. After you uninstall it, Atlassian deletes the app's storage under its [data lifecycle](https://developer.atlassian.com/platform/forge/storage-reference/hosted-storage-data-lifecycle/). Issues and pages the app created in Jira and Confluence stay there until you delete them.

Once a week, the app reports the account IDs it stores to Atlassian. If an account has been closed, the app deletes that person's own records and removes their ID and name from other records. If their details have changed, it removes the stored name.

## Your choices

An admin can hide names in results, turn the free model off, or uninstall the app. To ask for data to be removed, open an issue on the [support page](https://github.com/rahulgunwanistudy-2005/KnowHOW/issues). That page is public, so please leave personal details out of it.
