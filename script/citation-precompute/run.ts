/**
 * Independent citation precomputation command.
 *
 * Reads existing judgments and citation_links (read-only) and, when asked,
 * writes ONLY the new tables citation_precomputed_incoming and
 * citation_precompute_runs. It does not touch judgments, citation_links,
 * public APIs, the reader UI or the MCP.
 *
 * Usage (from the Web repo root):
 *   npx tsx script/citation-precompute/run.ts --migrate
 *   npx tsx script/citation-precompute/run.ts --limit=25            # dry run
 *   npx tsx script/citation-precompute/run.ts --judgment=<uuid>     # dry run
 *   npx tsx script/citation-precompute/run.ts --apply --limit=25
 *
 * DATABASE_URL / PGHOST are the existing connection variables. No new
 * environment variable is used.
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { pool } from "../../server/db";
import {
  classifyIncomingForTarget,
  summarizeDecisions,
  type CaseIdentityRow,
  type IncomingDecision,
  type IncomingLinkRow,
} from "../../server/citation-precompute/incoming";

const HERE = dirname(fileURLToPath(import.meta.url));
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function arg(name: string): string | undefined {
  const prefix = `--${name}=`;
  const hit = process.argv.find((value) => value.startsWith(prefix));
  return hit ? hit.slice(prefix.length) : undefined;
}
const flag = (name: string) => process.argv.includes(`--${name}`);

const APPLY = flag("apply");
const MIGRATE = flag("migrate");
const JUDGMENT = arg("judgment");
const LIMIT = Number(arg("limit") || 25);
const VERBOSE = flag("verbose");

if (!Number.isInteger(LIMIT) || LIMIT < 1 || LIMIT > 500) {
  console.error("--limit must be an integer from 1 to 500");
  process.exit(2);
}
if (JUDGMENT && !UUID_RE.test(JUDGMENT)) {
  console.error("--judgment must be a UUID");
  process.exit(2);
}

type Queryable = { query: (text: string, values?: unknown[]) => Promise<{ rows: any[] }> };

const CASE_SELECT = `
  SELECT j.id,
         j.citation_string AS citation,
         j.title,
         COALESCE(c.name, j.court_name_snapshot, '') AS court,
         left(COALESCE(j.full_text, ''), 16000) AS opening,
         j.text_status AS "textStatus",
         j.text_true_citation AS "textTrueCitation",
         j.is_active AS "isActive",
         j.canonical_judgment_id AS "canonicalJudgmentId"
  FROM judgments j
  LEFT JOIN courts_ref c ON c.id = j.court_id`;

async function loadTargets(db: Queryable): Promise<string[]> {
  if (JUDGMENT) return [JUDGMENT];
  const { rows } = await db.query(
    `SELECT DISTINCT target_judgment_id AS id
       FROM citation_links
      ORDER BY target_judgment_id
      LIMIT $1`,
    [LIMIT],
  );
  return rows.map((row) => String(row.id));
}

async function loadCases(db: Queryable, ids: string[]): Promise<Map<string, CaseIdentityRow>> {
  const map = new Map<string, CaseIdentityRow>();
  const unique = [...new Set(ids)];
  for (let offset = 0; offset < unique.length; offset += 200) {
    const chunk = unique.slice(offset, offset + 200);
    const { rows } = await db.query(`${CASE_SELECT} WHERE j.id = ANY($1::uuid[])`, [chunk]);
    for (const row of rows as CaseIdentityRow[]) map.set(String(row.id), row);
  }
  return map;
}

async function precomputeTarget(
  db: Queryable,
  targetId: string,
): Promise<{ targetId: string; decisions: IncomingDecision[]; skipped?: string }> {
  const cases = await loadCases(db, [targetId]);
  const target = cases.get(targetId);
  if (!target) return { targetId, decisions: [], skipped: "target_missing" };

  const { rows } = await db.query(
    `SELECT l.id,
            l.source_judgment_id AS "sourceJudgmentId",
            l.citation_type AS "citationType",
            l.treatment,
            l.citation_text AS "citationText",
            left(l.context_excerpt, 1000) AS "contextExcerpt"
       FROM citation_links l
      WHERE l.target_judgment_id = $1
      ORDER BY CASE COALESCE(l.treatment, '')
                 WHEN 'overruled' THEN 0
                 WHEN 'distinguished' THEN 1
                 WHEN 'relied_upon' THEN 2
                 ELSE 3 END, l.id`,
    [targetId],
  );
  const links = rows as IncomingLinkRow[];
  if (!links.length) return { targetId, decisions: [] };

  const citing = await loadCases(db, links.map((link) => link.sourceJudgmentId));
  const decisions = classifyIncomingForTarget(target, links, citing);
  return { targetId, decisions };
}

async function main() {
  if (!pool) {
    console.error("Database configuration is missing. Set the existing DATABASE_URL / PGHOST.");
    process.exit(1);
  }
  const db = pool as Queryable;

  if (MIGRATE) {
    await db.query(readFileSync(join(HERE, "schema.sql"), "utf8"));
    console.log(JSON.stringify({ migrated: true, tables: ["citation_precompute_runs", "citation_precomputed_incoming"] }));
    if (!JUDGMENT && process.argv.length <= 2) {
      await pool.end();
      return;
    }
  }

  const targets = await loadTargets(db);
  const results: Array<{ targetId: string; decisions: IncomingDecision[]; skipped?: string }> = [];
  for (const targetId of targets) results.push(await precomputeTarget(db, targetId));

  const all = results.flatMap((item) => item.decisions);
  const summary = summarizeDecisions(all);

  if (APPLY) {
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const run = await client.query(
        `INSERT INTO citation_precompute_runs(mode, targets, confirmed, unconfirmed, details)
         VALUES ('apply', $1, $2, $3, $4::jsonb) RETURNING id`,
        [targets.length, summary.confirmed, summary.unconfirmed, JSON.stringify({ reasons: summary.reasons, skipped: results.filter((r) => r.skipped) })],
      );
      const runId = run.rows[0].id;
      const ids = results.filter((r) => !r.skipped).map((r) => r.targetId);
      if (ids.length) {
        await client.query("DELETE FROM citation_precomputed_incoming WHERE target_judgment_id = ANY($1::uuid[])", [ids]);
      }
      for (const item of results) {
        if (item.skipped) continue;
        for (const decision of item.decisions) {
          await client.query(
            `INSERT INTO citation_precomputed_incoming
              (link_id, run_id, target_judgment_id, source_judgment_id, status, reason,
               citation_type, treatment, citation_text, context_excerpt,
               citing_citation, citing_title, citing_court)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)
             ON CONFLICT (link_id) DO UPDATE SET
               run_id = EXCLUDED.run_id,
               target_judgment_id = EXCLUDED.target_judgment_id,
               source_judgment_id = EXCLUDED.source_judgment_id,
               status = EXCLUDED.status,
               reason = EXCLUDED.reason,
               citation_type = EXCLUDED.citation_type,
               treatment = EXCLUDED.treatment,
               citation_text = EXCLUDED.citation_text,
               context_excerpt = EXCLUDED.context_excerpt,
               citing_citation = EXCLUDED.citing_citation,
               citing_title = EXCLUDED.citing_title,
               citing_court = EXCLUDED.citing_court,
               computed_at = now()`,
            [decision.linkId, runId, decision.targetJudgmentId, decision.sourceJudgmentId, decision.status, decision.reason,
              decision.citationType, decision.treatment, decision.citationText, decision.contextExcerpt,
              decision.citingCitation, decision.citingTitle, decision.citingCourt],
          );
        }
      }
      await client.query("UPDATE citation_precompute_runs SET finished_at = now() WHERE id = $1", [runId]);
      await client.query("COMMIT");
      console.log(JSON.stringify({ mode: "apply", runId, targets: targets.length, ...summary }));
    } catch (error) {
      await client.query("ROLLBACK").catch(() => {});
      throw error;
    } finally {
      client.release();
    }
  } else {
    console.log(JSON.stringify({
      mode: "dry-run",
      targets: targets.length,
      skipped: results.filter((r) => r.skipped),
      ...summary,
      perTarget: results.filter((r) => !r.skipped).map((r) => ({ targetId: r.targetId, ...summarizeDecisions(r.decisions) })),
    }, null, VERBOSE ? 2 : 0));
  }

  await pool.end();
}

main().catch((error) => {
  console.error(error?.message || String(error));
  process.exit(1);
});
