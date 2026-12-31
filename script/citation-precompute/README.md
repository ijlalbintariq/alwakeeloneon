# Independent citation precomputation (incoming / "cited by")

This feature is separate from the running application. It adds new tables and
a command. It does not change the website, the reader UI, the MCP, existing
APIs or the spending rules.

## Problem it records

The reader hides an incoming citation link when a strict check fails, and it
checks only the first 25 incoming rows. This feature computes the same check
for every incoming row and stores the result: `confirmed`, or `unconfirmed`
with a reason. Nothing is hidden.

## Files (all new)

- `server/citation-precompute/incoming.ts` — pure classifier. Imports the
  existing `citation-verify` functions; does not change them.
- `script/citation-precompute/schema.sql` — two new tables and two indexes.
- `script/citation-precompute/run.ts` — command. Dry run by default.
- `script/citation-precompute/README.md` — this file.
- `tests/unit/citation-precompute-incoming.test.ts` — unit tests.

No existing file is modified.

## Use (from the Web repo root)

```bash
npx tsx script/citation-precompute/run.ts --migrate          # create new tables
npx tsx script/citation-precompute/run.ts --judgment=<uuid>  # dry run, one case
npx tsx script/citation-precompute/run.ts --limit=25         # dry run, 25 cases
npx tsx script/citation-precompute/run.ts --apply --limit=25 # write new tables
```

The command reads existing connection variables (`DATABASE_URL`, `PGHOST`).
It does not create or change any environment variable.

`--apply` writes only `citation_precompute_runs` and
`citation_precomputed_incoming`, in one transaction. It replaces rows only for
the targets in that run.

## Read the result

```sql
SELECT status, reason, count(*)
  FROM citation_precomputed_incoming
 WHERE target_judgment_id = '<uuid>'
 GROUP BY status, reason
 ORDER BY count(*) DESC;
```

## Reasons

| Reason | Meaning |
| --- | --- |
| `ok` | Confirmed. Same rule as the reader. |
| `target_text_unverified` | The open case text is not verified (`own`). The reader hides every link. |
| `target_inactive`, `target_duplicate` | The open case is inactive or not the canonical record. |
| `citing_missing`, `citing_inactive`, `citing_duplicate` | The citing judgment cannot be shown. |
| `citing_text_unverified` | The citing case text is not verified (`own`). |
| `citation_not_directly_linkable` | Citation text lacks a court-qualified PLD or section. |
| `citation_does_not_identify_target` | Citation text does not match this case (year, journal, page, court). |

## Remove

Delete the five new files and drop the two new tables:

```sql
DROP TABLE IF EXISTS citation_precomputed_incoming;
DROP TABLE IF EXISTS citation_precompute_runs;
```

Or, in Git, delete the `feature/citation-precompute` branch. The main branch
was not changed.

## Not done on purpose (needs your approval)

- Showing these rows in the reader (`server/storage.ts`, `PrecedentGraph.tsx`).
- Any public API or MCP change.
- Any background timer on a server.
