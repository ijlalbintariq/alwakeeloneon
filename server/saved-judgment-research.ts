import { pool } from './db';
import { assessJudgmentIdentity, citationCanLinkDirectly, citationIdentifiesJudgment } from './citation-verify';

export function savedNoteSummary(row: any, sourceHash: string) {
  if (!row || row.state !== 'draft' || row.source_sha256 !== sourceHash || !row.note) return null;
  const note = row.note;
  return { result: String(note.decision || ''), legalPrinciples: note.ratio_decidendi ? [String(note.ratio_decidendi)] : [],
    keyFindings: note.summary ? [String(note.summary)] : [], significance: '',
    provenance: 'saved_bulk_ai_draft', reviewStatus: 'unreviewed_ai_draft', flags: row.flags || [],
    evidence: [note.decision_evidence, note.ratio_evidence].filter(Boolean),
    sourceConflicts: note.source_conflicts || [], tags: note.tags || [] };
}

async function savedNoteRow(id: string) {
  const { rows } = await pool.query(`SELECT n.*,j.is_active,j.citation_string AS citation,j.title,
    j.court_name_snapshot AS court,j.text_status AS "textStatus",j.text_true_citation AS "textTrueCitation",
    left(j.full_text,16000) AS opening,encode(sha256(convert_to(j.full_text,'UTF8')),'hex') AS current_hash
    FROM judgments j LEFT JOIN judgment_saved_notes n ON n.judgment_id=j.id WHERE j.id=$1`, [id]);
  const row = rows[0];
  return row;
}

export async function getSavedJudgmentSummary(id: string) {
  const row = await savedNoteRow(id);
  return row?.is_active === true && assessJudgmentIdentity(row).textIntegrity === 'own' ? savedNoteSummary(row, row.current_hash) : null;
}

export function savedCitationNote(row: any) {
  const note = row?.proposal;
  if (row?.state !== 'analyzed' || row?.quote_current !== true || note?.actor !== 'issuing_court' || note?.treatment_subject !== 'cited_case'
    || row?.evidence_checked?.treatment_quote_matched !== true || row?.evidence_checked?.verified_target_citation !== true
    || !['relied_upon','distinguished','overruled'].includes(note?.treatment) || typeof note?.quote !== 'string'
    || !note.quote.trim() || note.quote.trim().split(/\s+/).length > 90) return null;
  return { treatment: note.treatment, quote: String(note.quote), reviewStatus: 'unreviewed_ai_proposal' };
}

export async function getSavedCitationNote(root: string, linkId: number) {
  const { rows } = await pool.query(`SELECT a.state,a.proposal,a.evidence_checked,l.citation_text,
    json_build_object('citation',s.citation_string,'title',s.title,'court',s.court_name_snapshot,'opening',left(s.full_text,16000),'textStatus',s.text_status,'textTrueCitation',s.text_true_citation) AS source,
    json_build_object('citation',t.citation_string,'title',t.title,'court',t.court_name_snapshot,'opening',left(t.full_text,16000),'textStatus',t.text_status,'textTrueCitation',t.text_true_citation) AS target,
    strpos(regexp_replace(s.full_text,'[[:space:]]+',' ','g'),regexp_replace(a.proposal->>'quote','[[:space:]]+',' ','g'))>0 AS quote_current
    FROM citation_links l JOIN citation_audit_proposals a ON a.id='link:'||l.id::text
    JOIN judgments s ON s.id=l.source_judgment_id JOIN judgments t ON t.id=l.target_judgment_id
    WHERE l.id=$2 AND (l.source_judgment_id=$1 OR l.target_judgment_id=$1)
      AND s.is_active AND t.is_active AND s.text_status='own' AND t.text_status='own'
      AND s.canonical_judgment_id IS NULL AND t.canonical_judgment_id IS NULL`,[root,linkId]);
  const row = rows[0];
  if (!row || assessJudgmentIdentity(row.source).textIntegrity !== 'own' || assessJudgmentIdentity(row.target).textIntegrity !== 'own'
    || !citationCanLinkDirectly(row.citation_text) || !citationIdentifiesJudgment(row.citation_text,row.target)) return null;
  return savedCitationNote(row);
}

export async function getSavedJudgmentResearch(id: string) {
  const row = await savedNoteRow(id);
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
