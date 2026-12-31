import { createInterface } from 'node:readline';
import { assessJudgmentIdentity, parseCitation, canonJournalCode, verifiedReportedCitations } from '../../server/citation-verify';
import { readJudgmentHeader, assessJudgmentIdentity as assessArchiveIdentity } from '../../server/archive-citation-core';
import { legacyCourtDocument, courtDecisionDate } from '../../server/legacy-court-envelope';

for await (const line of createInterface({ input: process.stdin, crlfDelay: Infinity })) {
  if (!line.trim()) continue;
  const row = JSON.parse(line);
  const identity = assessJudgmentIdentity({ citation: row.citation || '', title: row.title || '',
    court: row.court || '', opening: row.full_text || '', textStatus: 'own' });
  const header = readJudgmentHeader(row.full_text || '');
  const parsed = parseCitation(row.citation || '', new Set([canonJournalCode(row.journal || '')]));
  let native: any = null;
  const extracted = legacyCourtDocument(row.full_text || '');
  if (extracted) {
    const heading = readJudgmentHeader(extracted.body);
    const assessment = assessJudgmentIdentity({ citation: '', title: heading.title || '', court: row.court || '',
      opening: extracted.body, textStatus: 'own' });
    native = { header: heading, court: row.court, identity: assessment, archiveIdentity: assessArchiveIdentity({citation:'',title:heading.title||'',court:row.court||'',opening:extracted.body,textStatus:'own'}), offset: extracted.offset, decisionDate: courtDecisionDate(extracted.body) };
  }
  console.log(JSON.stringify({ id: row.id, identity, archiveIdentity: assessArchiveIdentity({citation:row.citation||'',title:row.title||'',court:row.court||'',opening:row.full_text||'',textStatus:'own'}), header, parsed, native, verifiedReports: identity.textIntegrity==='own' ? verifiedReportedCitations({citation:row.citation||'',title:row.title||'',court:row.court||'',opening:row.full_text||'',textStatus:'own'}) : [] }));
}
