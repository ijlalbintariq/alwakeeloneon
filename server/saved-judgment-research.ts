import { pool } from './db';
import { assessJudgmentIdentity } from './citation-verify';

export function savedNoteSummary(row: any, sourceHash: string) {
  if (!row || row.state !== 'draft' || row.source_sha256 !== sourceHash || !row.note) return null;
  const note = row.note;
  return { result: String(note.decision || ''), legalPrinciples: note.ratio_decidendi ? [String(note.ratio_decidendi)] : [],
    keyFindings: note.summary ? [String(note.summary)] : [], significance: '',
    provenance: 'saved_bulk_ai_draft', reviewStatus: 'unreviewed_ai_draft', flags: row.flags || [],
    evidence: [note.decision_evidence, note.ratio_evidence].filter(Boolean),
    sourceConflicts: note.source_conflicts || [], tags: note.tags || [] };
}

export async function getSavedJudgmentResearch(id: string) {
  const { rows } = await pool.query(`SELECT n.*,j.is_active,j.citation_string AS citation,j.title,
    j.court_name_snapshot AS court,j.text_status AS "textStatus",j.text_true_citation AS "textTrueCitation",
    left(j.full_text,16000) AS opening,encode(sha256(convert_to(j.full_text,'UTF8')),'hex') AS current_hash
    FROM judgments j LEFT JOIN judgment_saved_notes n ON n.judgment_id=j.id WHERE j.id=$1`, [id]);
  const row = rows[0];
  const audit = await pool.query(`SELECT a.id,a.kind,a.state,a.proposal,a.evidence_checked,a.error,
    l.source_judgment_id AS "sourceJudgmentId",l.target_judgment_id AS "targetJudgmentId"
    FROM citation_links l JOIN citation_audit_proposals a ON a.id='link:'||l.id::text
    WHERE l.source_judgment_id=$1 OR l.target_judgment_id=$1 ORDER BY a.id LIMIT 100`, [id]);
  const jobs = await pool.query('SELECT job,states,attempts,accounted_usd FROM research_job_status ORDER BY job');
  const identityOwn = row?.is_active === true && assessJudgmentIdentity(row).textIntegrity === 'own';
  return { summary: identityOwn ? savedNoteSummary(row,row?.current_hash) : null,
    noteStatus: !row?.judgment_id ? 'not_available' : row.source_sha256 !== row.current_hash ? 'source_changed' : row.state,
    auditProposals: audit.rows, auditCoverage: 'up_to_100_link_proposals', jobs: jobs.rows,
    note: 'Saved AI drafts and audit proposals are not human-approved findings. They do not replace source text or change citation treatment labels. No AI generation is performed by this read.' };
}
