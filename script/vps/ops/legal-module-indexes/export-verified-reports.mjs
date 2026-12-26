import { once } from "node:events";
import { verifiedReportedCitations } from "./server/citation-verify.ts";
import { pool } from "./server/db.ts";

const client = await pool.connect();
try {
  await client.query("BEGIN READ ONLY");
  await client.query("SET LOCAL application_name = 'alwakeelo-verified-report-export'");
  await client.query(`DECLARE report_headers NO SCROLL CURSOR FOR
    SELECT id,title,citation_string AS citation,court_name_snapshot AS court,
           'own' AS "textStatus",left(full_text,16000) AS opening
    FROM judgments
    WHERE is_active AND canonical_judgment_id IS NULL AND text_status='own'
      AND left(full_text,3500) ~* 'reported[[:space:]]+as[[:space:]]*:'`);
  for (;;) {
    const { rows } = await client.query("FETCH FORWARD 1000 FROM report_headers");
    if (!rows.length) break;
    for (const row of rows) {
      const reports = verifiedReportedCitations(row);
      if (reports.length < 2) continue;
      if (!process.stdout.write(JSON.stringify([row.id, row.court, reports]) + "\n")) await once(process.stdout, "drain");
    }
  }
  await client.query("COMMIT");
} finally {
  client.release();
  await pool.end();
}
