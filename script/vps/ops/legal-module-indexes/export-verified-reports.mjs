import { once } from "node:events";
import { verifiedReportedCitations } from "./server/citation-verify.ts";
import { pool } from "./server/db.ts";

try {
  let after = "00000000-0000-0000-0000-000000000000";
  for (;;) {
    const { rows } = await pool.query(
      "SELECT id, title, citation_string AS citation, court_name_snapshot AS court, text_status AS \"textStatus\", left(full_text,16000) AS opening " +
      "FROM judgments WHERE is_active AND canonical_judgment_id IS NULL AND text_status='own' AND id>$1 " +
      "AND left(full_text,3500) ~* 'reported[[:space:]]+as[[:space:]]*:' ORDER BY id LIMIT 1000", [after],
    );
    if (!rows.length) break;
    after = rows.at(-1).id;
    for (const row of rows) {
      const reports = verifiedReportedCitations(row);
      if (reports.length < 2) continue;
      if (!process.stdout.write(JSON.stringify([row.id, row.court, reports]) + "\n")) await once(process.stdout, "drain");
    }
  }
} finally {
  await pool.end();
}
