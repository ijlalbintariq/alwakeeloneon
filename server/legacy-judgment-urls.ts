import { pool } from "./db";
import { getIndexableJudgmentIds } from "./judgment-indexability";
import { decideLegacyJudgmentUrl, type LegacyUrlDecision, type LegacyUrlRow } from "../shared/legacy-judgment-url";

const UUID = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;
export async function lookupLegacyJudgmentUrl(id: string): Promise<LegacyUrlDecision | null> {
  if (!UUID.test(id)) return null;
  const result = await pool.query<LegacyUrlRow>(`SELECT m.status,m.target_id AS "targetId",m.original_citation AS "originalCitation",
    coalesce(j.is_active AND j.canonical_judgment_id IS NULL AND j.text_status='own'
      AND m.source_body_sha256 IS NOT NULL AND (m.source_body_sha256=m.target_body_sha256
        OR (m.reason='verified_case_heading' AND m.proof->>'method' IN ('reported_header_court_parties','docket_court_date_party')))
      AND m.target_body_sha256=encode(sha256(convert_to(j.full_text,'UTF8')),'hex'),false) AS "sourceMatches"
    FROM judgment_legacy_url_map m LEFT JOIN judgments j ON j.id=m.target_id WHERE m.legacy_id=$1`, [id]);
  const decision = decideLegacyJudgmentUrl(id, result.rows[0]);
  if (decision && decision.kind !== "unavailable" && !(await getIndexableJudgmentIds([decision.targetId])).has(decision.targetId)) {
    return { kind: "unavailable", originalCitation: result.rows[0].originalCitation };
  }
  return decision;
}

/** Unregistered duplicate pointers also need text evidence, not just an ID. */
export async function canonicalPointerSharesSource(sourceId: string, targetId: string): Promise<boolean> {
  if (!UUID.test(sourceId) || !UUID.test(targetId)) return false;
  const result = await pool.query(`SELECT length(s.full_text)>200 AND t.is_active AND t.text_status='own'
    AND t.canonical_judgment_id IS NULL AND sha256(convert_to(s.full_text,'UTF8'))=sha256(convert_to(t.full_text,'UTF8')) AS matches
    FROM judgments s JOIN judgments t ON t.id=$2 WHERE s.id=$1`, [sourceId, targetId]);
  return result.rows[0]?.matches === true;
}

export const legacyJudgmentUnavailable = {
  message: "This archived judgment link could not be matched to the same verified source. No different case has been substituted.",
  searchUrl: "/judgments",
};

/** Historical curated sitemap lists must use the same evidence as browser redirects. */
export async function resolveLegacyJudgmentIds(ids: string[]): Promise<string[]> {
  const result: string[] = [];
  for (let start=0;start<ids.length;start+=250) {
    const rows=await pool.query<{id:string}>(`SELECT coalesce(m.target_id,x.id) AS id
      FROM unnest($1::uuid[]) x(id) LEFT JOIN judgment_legacy_url_map m ON m.legacy_id=x.id
      LEFT JOIN judgments j ON j.id=m.target_id WHERE m.legacy_id IS NULL OR
      (m.status='verified' AND j.is_active AND j.text_status='own' AND j.canonical_judgment_id IS NULL
        AND m.source_body_sha256 IS NOT NULL
        AND (m.source_body_sha256=m.target_body_sha256 OR
          (m.reason='verified_case_heading' AND m.proof->>'method' IN ('reported_header_court_parties','docket_court_date_party')))
        AND m.target_body_sha256=encode(sha256(convert_to(j.full_text,'UTF8')),'hex'))`,[ids.slice(start,start+250).filter(id=>UUID.test(id))]);
    result.push(...rows.rows.map(row=>row.id));
  }
  return [...new Set(result)];
}
