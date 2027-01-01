import type { Express } from "express";
import { createHash } from 'node:crypto';
import { pool } from './db';
import { JudgmentDetailCache } from './judgment-detail-cache';
import { classifyIncomingLink, targetProblem, type CaseIdentityRow, type IncomingLinkRow } from './citation-precompute/incoming';
import { equivalentCaseIds } from './precedent-case-groups';
import type { CitingCase, CitingCasesPage } from '../shared/citing-cases';

export type VerifiedCitingCases = {
  items: CitingCase[];
  storedLinks: number;
  unverifiedLinks: number;
  reason: CitingCasesPage['reason'];
  version: string;
};

const priority = (treatment: string) => ['overruled', 'distinguished', 'relied_upon'].indexOf(treatment);
export function verifiedCitingCases(target: CaseIdentityRow, links: IncomingLinkRow[], sources: Map<string, CaseIdentityRow>): VerifiedCitingCases {
  const problem = targetProblem(target);
  const accepted = problem ? [] : links.filter(link => classifyIncomingLink(link, sources.get(link.sourceJudgmentId), target).status === 'confirmed');
  const sourceIds = [...new Set(accepted.map(link => link.sourceJudgmentId))];
  const identities = [target, ...sourceIds.filter(id => id !== target.id).map(id => sources.get(id)!)].map(row => ({
    ...row, citation: row.citation || '', title: row.title || '', court: row.court || '', opening: row.opening || '', textStatus: row.textStatus || '',
  }));
  const groups = equivalentCaseIds(identities);
  const items = new Map<string, CitingCase>();
  for (const link of accepted) {
    const id = groups.get(link.sourceJudgmentId) || link.sourceJudgmentId;
    if (id === target.id) continue;
    const source = sources.get(id)!;
    // A recorded treatment without a passage is not a supported treatment.
    const treatment = link.contextExcerpt?.trim() && ['overruled', 'distinguished', 'relied_upon'].includes(link.treatment || '') ? link.treatment! : 'referred_to';
    const item = { id: link.id, citationType: treatment, contextExcerpt: link.contextExcerpt || null,
      citationText: link.citationText, linkedJudgmentId: id, linkedCitation: source.citation!, linkedTitle: source.title || '' };
    const before = items.get(id);
    const rank = (value: string) => priority(value) < 0 ? 3 : priority(value);
    if (!before || rank(treatment) < rank(before.citationType) || (rank(treatment) === rank(before.citationType) && link.id < before.id)) items.set(id, item);
  }
  const ordered = [...items.values()].sort((a, b) => {
    const rank = (value: string) => priority(value) < 0 ? 3 : priority(value);
    return rank(a.citationType) - rank(b.citationType) || a.linkedJudgmentId.localeCompare(b.linkedJudgmentId);
  });
  const reason = problem ? 'identity_unverified' : !links.length ? 'no_stored_links' : !ordered.length ? 'no_verified_cases' : null;
  return { items: ordered, storedLinks: links.length, unverifiedLinks: links.length - accepted.length, reason,
    version: createHash('sha256').update(JSON.stringify([target.id, ordered, reason])).digest('hex') };
}

export function citingCasesPage(all: VerifiedCitingCases, options: { offset?: number; limit?: number; q?: string; treatment?: string; version?: string } = {}): CitingCasesPage {
  if (options.version && options.version !== all.version) throw Object.assign(new Error('The citing-case list changed. Refresh the list.'), { status: 409 });
  const offset = options.offset ?? 0, limit = options.limit ?? 25;
  if (!Number.isSafeInteger(offset) || offset < 0 || !Number.isSafeInteger(limit) || limit < 1 || limit > 100) throw Object.assign(new Error('Invalid citing-case page.'), { status: 400 });
  const query = (options.q || '').trim().toLocaleLowerCase();
  const filtered = all.items.filter(item => (!options.treatment || options.treatment === 'all' || item.citationType === options.treatment)
    && (!query || `${item.linkedCitation} ${item.linkedTitle}`.toLocaleLowerCase().includes(query)));
  return { items: filtered.slice(offset, offset + limit), totalVerified: all.items.length, totalMatching: filtered.length,
    nextOffset: offset + limit < filtered.length ? offset + limit : null, version: all.version, reason: all.reason };
}

const cache = new JudgmentDetailCache<VerifiedCitingCases>(32 * 1024 * 1024, 300_000, Date.now, 8 * 1024 * 1024);
const caseSelect = `SELECT j.id,j.citation_string AS citation,j.title,coalesce(c.name,j.court_name_snapshot,'') AS court,
  left(j.full_text,16000) AS opening,j.text_status AS "textStatus",j.text_true_citation AS "textTrueCitation",
  j.is_active AS "isActive",j.canonical_judgment_id AS "canonicalJudgmentId"
  FROM judgments j LEFT JOIN courts_ref c ON c.id=j.court_id`;

export async function getVerifiedCitingCases(id: string): Promise<VerifiedCitingCases | undefined> {
  return cache.get(id, async () => {
    const { rows: targets } = await pool.query(`${caseSelect} WHERE j.id=$1`, [id]);
    if (!targets.length) return undefined;
    const { rows: links } = await pool.query(`SELECT id,source_judgment_id AS "sourceJudgmentId",citation_type AS "citationType",
      treatment,citation_text AS "citationText",left(context_excerpt,1000) AS "contextExcerpt"
      FROM citation_links WHERE target_judgment_id=$1 ORDER BY id`, [id]);
    if (targetProblem(targets[0])) return verifiedCitingCases(targets[0], links, new Map());
    const ids = [...new Set<string>(links.map((row: IncomingLinkRow) => row.sourceJudgmentId))];
    const sources = new Map<string, CaseIdentityRow>();
    for (let start = 0; start < ids.length; start += 200) {
      const { rows } = await pool.query(`${caseSelect} WHERE j.id=ANY($1::uuid[])`, [ids.slice(start, start + 200)]);
      for (const row of rows) sources.set(row.id, row);
    }
    return verifiedCitingCases(targets[0], links, sources);
  });
}

export function registerCitingCasesRoute(app: Express, load = getVerifiedCitingCases) {
  app.get("/api/public/judgments/:id/citing-cases", async (req, res) => {
    const id = String(req.params.id || '');
    if (!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id)) return res.status(400).json({ message: 'Invalid judgment ID.' });
    const { offset = '0', limit = '25', q = '', treatment = 'all', version } = req.query;
    if (Object.keys(req.query).some(key => !['offset', 'limit', 'q', 'treatment', 'version'].includes(key))
      || ![offset, limit, q, treatment].every(value => typeof value === 'string') || (version !== undefined && typeof version !== 'string')
      || !/^\d+$/.test(String(offset)) || !/^\d+$/.test(String(limit)) || String(q).length > 200
      || !['all', 'referred_to', 'relied_upon', 'distinguished', 'overruled'].includes(String(treatment))) return res.status(400).json({ message: 'Invalid citing-case filters.' });
    try {
      const all = await load(id);
      if (!all) return res.status(404).json({ message: 'Judgment not found.' });
      res.setHeader('Cache-Control', 'private, no-store');
      return res.json(citingCasesPage(all, { offset: Number(offset), limit: Number(limit), q: String(q), treatment: String(treatment), version: version as string | undefined }));
    } catch (error: any) {
      return res.status(error.status === 400 || error.status === 409 ? error.status : 503).json({ message: error.status ? error.message : 'Citing cases are temporarily unavailable. Please retry.' });
    }
  });

}
