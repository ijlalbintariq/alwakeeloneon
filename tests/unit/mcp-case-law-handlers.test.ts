import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import ts from "typescript";
import { verifiedJudgmentCitation, verifiedJudgmentTitle, assessJudgmentIdentity, judgmentPdfUrl, judgmentSourceUrl, judgmentGeneratedPdfUrl, getCanonicalPublicSiteUrl, prepareJudgmentDetail, citationMatchesCourt, citationIdentifiesJudgment, citationCanLinkDirectly } from "../../server/citation-verify";
import { extractSubstantiveSummary } from "../../server/storage";

const source = ts.createSourceFile("mcp-server.ts", fs.readFileSync("server/mcp-server.ts", "utf8"), ts.ScriptTarget.Latest, true);
function handler(name: string, deps: Record<string, any>): (input: any) => Promise<any> {
  let callback: ts.Expression | undefined;
  const visit = (node: ts.Node) => {
    if (ts.isCallExpression(node) && node.expression.getText(source) === "server.registerTool" && node.arguments[0]?.getText(source) === JSON.stringify(name)) callback = node.arguments.at(-1);
    ts.forEachChild(node, visit);
  };
  visit(source);
  assert.ok(callback, `missing MCP tool ${name}`);
  const js = ts.transpileModule(`(${callback.getText(source)})`, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
  return new Function(...Object.keys(deps), `return ${js}`)(...Object.values(deps));
}
const base = { verifiedJudgmentCitation, verifiedJudgmentTitle, getSavedJudgmentResearch: async () => ({summary:null,auditProposals:[],jobs:[]}), VERSION: "test", SOURCE: "test", RETRIEVAL_VERSION: "test", PUBLIC_SITE: "https://example.test", judgmentGeneratedPdfUrl, recordMcpActivity: async () => {}, getAuthenticatedUserId: () => "test", enforceQuota: async () => {}, logToolUsage: async () => {} };
const opening = `Court Name: Supreme Court\nTitle: Ahmad Khan vs State\nReported As: 2024 SCMR 1085\nResult: allowed\n${"Judgment body. ".repeat(40)}`;
const row = { id: "record", citation: "2024 SCMR 1085", title: "Ahmad Khan vs State", court: "Supreme Court", textStatus: "own", opening };

test("MCP search title, source link and detail remain bound to the same judgment across both retrieval paths", async () => {
  const record = { ...row, id: "00000000-0000-4000-8000-000000000001", fullText: opening };
  for (const judgmentId of [record.id, undefined]) {
    const search = handler("search_case_law", {
      ...base, judgments: {}, sql: () => "", inArray: () => "", judgmentSourceUrl,
      assessJudgmentIdentity, citationMatchesCourt, judgmentPdfUrl, extractSubstantiveSummary,
      db: { select: () => ({ from: () => ({ where: async () => [record] }) }) },
      resolveJudgment: async () => record,
      retrieveLibraryCaseLaw: async () => ({ rows: [{ id: 123, judgmentId, citation: record.citation,
        title: "WRONG INDEX TITLE", summary: "WRONG INDEX SUMMARY", sourceUrl: "https://example.test/wrong-case" }] }),
    });
    const result = (await search({ query: record.citation, limit: 5, includeUnverified: false })).structuredContent.judgments[0];
    const get = handler("get_judgment", { ...base, storage: { getJudgmentDetail: async (id: string) => id === record.id ? record : undefined },
      protectJudgmentDetail: async () => prepareJudgmentDetail(record, record), judgmentSourceUrl });
    const detail = (await get({ id: result.sourceUrl.split("/").at(-1) })).structuredContent;
    assert.equal(result.sourceUrl, judgmentSourceUrl(record.id));
    assert.equal(result.title, record.title);
    assert.equal(result.title, detail.title);
    assert.equal(result.citation, detail.citation);
    assert.equal(result.sourceUrl, detail.sourceUrl);
    assert.equal(detail.fullText, opening);
    assert.doesNotMatch(JSON.stringify(result), /WRONG INDEX|wrong-case/);
  }
});

test("MCP detail returns the same source-qualified PLD citation as search", async () => {
  const ownOpening = opening.replace('2024 SCMR 1085', 'P L D 2026 Supreme Court 91');
  const record = { ...row, id: '00000000-0000-4000-8000-000000000001', citation: '2026 PLD 91', fullText: ownOpening, opening: ownOpening };
  const get = handler('get_judgment', { ...base, storage: { getJudgmentDetail: async () => record },
    protectJudgmentDetail: async () => prepareJudgmentDetail(record, record), judgmentSourceUrl });
  const result = (await get({ id: record.id })).structuredContent;
  assert.equal(result.citation, verifiedJudgmentCitation(record));
  assert.equal(result.citation, 'PLD 2026 Supreme Court 91');
  assert.equal(result.fullText, ownOpening);
});

test("MCP search withholds mismatches and never uses index summaries", async () => {
  const deps = { ...base, judgments: {}, sql: () => "", resolveJudgment: async () => row, judgmentSourceUrl: () => "link", assessJudgmentIdentity, citationMatchesCourt, judgmentPdfUrl, extractSubstantiveSummary, retrieveLibraryCaseLaw: async () => ({ rows: [{ id: 1, citation: row.citation, summary: "WRONG INDEX SUMMARY" }] }) };
  const search = handler("search_case_law", deps);
  const good = (await search({ query: "test", limit: 5, includeUnverified: false })).structuredContent;
  assert.equal(good.judgments[0].verified, true);
  assert.equal(good.judgments[0].sourceVerified, false);
  assert.doesNotMatch(JSON.stringify(good), /WRONG INDEX SUMMARY/);
  row.title = "Different Person vs State";
  try {
    const hidden = (await search({ query: "test", limit: 5, includeUnverified: false })).structuredContent;
    assert.equal(hidden.judgments.length, 0);
    const lead = (await search({ query: "test", limit: 5, includeUnverified: true })).structuredContent.judgments[0];
    assert.equal(lead.verified, false);
    assert.equal(lead.title, undefined);
    assert.equal(lead.summary, undefined);
  } finally { row.title = "Ahmad Khan vs State"; }
});

test("MCP detail returns PDF-only records without claiming readable or verified text", async () => {
  const record = { id: "00000000-0000-4000-8000-000000000001", citation: "2024 SCMR 1085", title: "Ahmad Khan vs State", court: "Supreme Court", fullText: "", pdfUrl: "https://example.com/case.pdf" };
  const get = handler("get_judgment", { ...base, storage: { getJudgmentDetail: async () => record }, protectJudgmentDetail: async () => prepareJudgmentDetail(record, { opening: "", textStatus: null }), judgmentSourceUrl: () => "link" });
  const result = (await get({ id: record.id })).structuredContent;
  assert.equal(result.contentFormat, "pdf");
  assert.equal(result.pdfUrl, record.pdfUrl);
  assert.equal(result.pdfKind, "original");
  assert.equal(result.fullText, undefined);
  assert.equal(result.textIntegrity, "missing");
  assert.equal(result.title, undefined);
});

test("unconfirmed text remains inspectable without attaching an unchecked case title", async () => {
  const record = { id: "00000000-0000-4000-8000-000000000001", citation: "2024 SCMR 1085", title: "Unconfirmed Party vs State", court: "Supreme Court", fullText: "Stored text without usable identity headers. ".repeat(20), pdfUrl: null };
  const get = handler("get_judgment", { ...base, storage: { getJudgmentDetail: async () => record }, protectJudgmentDetail: async () => prepareJudgmentDetail(record, { opening: record.fullText, textStatus: "unknown" }), judgmentSourceUrl: () => "link" });
  const result = (await get({ id: record.id })).structuredContent;
  assert.equal(result.textIntegrity, "unknown");
  assert.equal(result.fullText, record.fullText);
  assert.equal(result.title, undefined);
  assert.equal(result.courtName, undefined);
  assert.ok(result.textWarning);
});

test("MCP research never verifies arbitrary context through citation existence", async () => {
  const research = handler("legal_research", { ...base, gatherKnowledgeWithHits: async () => ({contextString:"2024 SCMR 1085: unrelated holding",caseLawHits:[]}), buildResearchCitationReport: async () => ({citations:[{citation:"2024 SCMR 1085",verified:false}],unverified:["2024 SCMR 1085"],banner:"Context excerpts are unverified"}) });
  const result = (await research({ query: "test" })).structuredContent;
  assert.equal(result.citations[0].verified, false);
  assert.match(result.context, /Context excerpts are unverified/);
});

test("search storage preserves PDF-only and plain-text leads while dropping conflicts", async () => {
  const storageSource = ts.createSourceFile("storage.ts", fs.readFileSync("server/storage.ts", "utf8"), ts.ScriptTarget.Latest, true);
  const declaration = storageSource.statements.find(node => ts.isFunctionDeclaration(node) && node.name?.text === "applyJudgmentTextIntegrity");
  assert.ok(declaration);
  const records = [
    { ...row, id: "00000000-0000-4000-8000-000000000001", opening: "", pdfUrl: "https://example.com/case.pdf" },
    { ...row, id: "00000000-0000-4000-8000-000000000002", opening: "Plain stored judgment text. ".repeat(20), pdfUrl: null },
    { ...row, id: "00000000-0000-4000-8000-000000000003", title: "Different Person vs State", pdfUrl: "https://example.com/wrong.pdf" },
  ];
  const deps = { verifiedJudgmentTitle, db: { select: () => ({ from: () => ({ where: async () => records }) }) }, judgments: {}, sql: () => "", inArray: () => "", UUID_RE: /^[0-9a-f-]{36}$/i, assessJudgmentIdentity, judgmentPdfUrl, extractSubstantiveSummary };
  const js = ts.transpileModule(`(${declaration.getText(storageSource).replace(/^export\s+/, "")})`, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
  const apply = new Function(...Object.keys(deps), `return ${js}`)(...Object.values(deps));
  const result = await apply(records.map(record => ({ judgmentId: record.id, summary: "WRONG INDEX SUMMARY" })));
  assert.equal(result.length, 2);
  assert.equal(result[0].pdfUrl, "https://example.com/case.pdf");
  assert.equal(result[0].textIntegrity, "unverified");
  assert.equal(result[0].summary, "");
  assert.equal(result[1].textIntegrity, "unverified");
  assert.doesNotMatch(JSON.stringify(result), /WRONG INDEX SUMMARY|wrong.pdf/);
});

test("MCP search and detail reject malformed captions and accept wrapped citations", async () => {
  const cases = [
    { citation: "2014 CLD 755", title: "In the matter of vs NOT Case No", header: "CONTINENTAL INSURANCE COMPANY LIMITED: In the matter of vs NOT", report: "2014 CLD 755, 2014 CLD 686", accepted: false },
    { citation: "2021 PCRLJ 242", title: "call for further investigation. Reliance is placed on the dictum laid down by this Court in the case of Khalid Hussain and 6 others v. Asif Iqbal and 2 others", header: "Khalid Hussain and 6 others vs Asif Iqbal and 2 others", report: "2021 P Cr. L J 242", accepted: false },
    { citation: "2019 PSC 631", title: "Dr. Tariq Iqbal vs Government of KPK", header: "Dr. Tariq Iqbal vs Government of KPK", report: "2019 SCMR 859, 2019 SCP\n260, 2019 P.S.C. 631", accepted: true },
  ];
  for (const item of cases) {
    const opening = `Court Name: Supreme Court\nTitle: ${item.header}\nReported As: ${item.report}\nResult: disposed\n${"Stored judgment body. ".repeat(30)}`;
    const record = { ...row, id: "00000000-0000-4000-8000-000000000001", citation: item.citation, title: item.title, opening, fullText: opening };
    const search = handler("search_case_law", { ...base, judgments: {}, sql: () => "", resolveJudgment: async () => record, judgmentSourceUrl: () => "link", assessJudgmentIdentity, citationMatchesCourt, judgmentPdfUrl, extractSubstantiveSummary, retrieveLibraryCaseLaw: async () => ({ rows: [{ id: 1, citation: item.citation }] }) });
    const result = (await search({ query: item.citation, limit: 5, includeUnverified: false })).structuredContent;
    assert.equal(result.judgments.length, item.accepted ? 1 : 0);
    const get = handler("get_judgment", { ...base, storage: { getJudgmentDetail: async () => record }, protectJudgmentDetail: async () => prepareJudgmentDetail(record, record), judgmentSourceUrl: () => "link" });
    const detail = (await get({ id: record.id })).structuredContent;
    assert.equal(detail.contentFormat, item.accepted ? "text" : "unavailable");
    assert.equal(detail.fullText, item.accepted ? opening : undefined);
    assert.equal(detail.title, item.accepted ? item.title : undefined);
  }
});

test("MCP search never substitutes another court for an explicitly qualified query", async () => {
  const record = { ...row, citation: "1972 PLD 70", court: "High Court of Azad Jammu and Kashmir", opening: opening.replace("Supreme Court", "High Court of Azad Jammu and Kashmir").replace("2024 SCMR 1085", "PLD 1972 Azad J & K 70") };
  const search = handler("search_case_law", { ...base, judgments: {}, sql: () => "", resolveJudgment: async () => record, judgmentSourceUrl: () => "link", assessJudgmentIdentity, citationMatchesCourt, judgmentPdfUrl, extractSubstantiveSummary, retrieveLibraryCaseLaw: async () => ({ rows: [{ id: 1, citation: record.citation }] }) });
  assert.equal((await search({ query: "PLD 1972 SC 70", limit: 5, includeUnverified: true })).structuredContent.judgments.length, 0);
  assert.equal((await search({ query: "PLD 1972 Azad J & K 70", limit: 5, includeUnverified: false })).structuredContent.judgments[0].verified, true);
});

test("judge profiles withhold conflicting titles and bind matching titles to UUID links", async () => {
  const good = { ...row, id: "00000000-0000-4000-8000-000000000001", year: 2024 };
  const bad = { ...good, id: "00000000-0000-4000-8000-000000000002", title: "Different Person vs State" };
  const profile = handler("get_judge_profile", {
    ...base, judgments: {}, judgeCaseLinks: {}, count: () => 0, eq: () => "", desc: () => "", sql: () => ({ as() { return this; } }),
    assessJudgmentIdentity, judgmentSourceUrl: (id: string) => `https://example.test/judgments/${id}`,
    db: { select: () => ({ from: () => ({
      where: () => ({ groupBy: async () => [{ name: "Example Judge", caseCount: 2, courts: [row.court] }] }),
      innerJoin: () => ({ where: () => ({ orderBy: () => ({ limit: async () => [good, bad] }) }) }),
    }) }) },
  });
  const cases = (await profile({ name: "Example Judge" })).structuredContent.judge.recentCases;
  assert.equal(cases.length, 1);
  assert.equal(cases[0].id, good.id);
  assert.equal(cases[0].title, good.title);
  assert.equal(cases[0].sourceUrl, `https://example.test/judgments/${good.id}`);
  assert.doesNotMatch(JSON.stringify(cases), /Different Person/);
});


test("precedent edges require a matching citation as well as both case identities", async () => {
  const root={id:'11111111-1111-4111-8111-111111111111',citation:'2024 SCMR 1085',title:'Ahmad vs State',court:'Supreme Court',isActive:true};
  const other={otherId:'22222222-2222-4222-8222-222222222222',otherCitation:'2025 SCMR 10',otherCourt:'Supreme Court',otherTitle:'Ali vs State',citationType:'referred_to'};
  const values=[[root],[{...other,citationText:'2025 SCMR 10'},{...other,citationText:'2025 SCMR 11'}],[{...other,citationText:root.citation},{...other,citationText:'2024 SCMR 999'}],[{n:2}],[{n:2}]];
  const db={select:()=>{const rows=values.shift()||[];const chain:any={then:(resolve:any,reject:any)=>Promise.resolve(rows).then(resolve,reject)};for(const name of ['from','innerJoin','where','orderBy','limit'])chain[name]=()=>chain;return chain;}};
  const graph=handler('get_precedent_graph',{...base,db,judgments:{},citationLinks:{},eq(){},count(){},sql:()=>'',getValidatedJudgmentIntegrity:async()=>new Map([[root.id,'own'],[other.otherId,'own']]),citationIdentifiesJudgment,citationCanLinkDirectly,loadPendingCitationMentions:async()=>({mentions:[],total:0}),searchBulletinSummaries:async()=>[],collapsePrecedentCases:async(nodes:any[],edges:any[])=>({nodes,edges,duplicatesCollapsed:0})});
  const result=(await graph({judgment:root.id,limit:10})).structuredContent;
  assert.deepEqual(result.edges.map((edge:any)=>edge.reliable),[true,false,true,false]);
  assert.equal(result.unreliableEdges,2);
});

test("MCP statute search uses semantic query understanding and stops when understanding is unavailable", async () => {
  let ready = true;
  let retrievals = 0;
  const search = handler("search_statutes", {
    ...base,
    linkStatuteResults: async (rows: any[]) => rows,
    understandLegalQuery: async () => ready ? {status:"ready",intent:{normalized:"family court maintenance financial means",topics:[{id:"family"}]}} : {status:"unavailable"},
    runRetrieval: async (intent: any) => {
      retrievals++;
      assert.equal(intent.normalized,"family court maintenance financial means");
      assert.equal(intent.topics[0].id,"family");
      assert.equal(intent.needsCaseLaw,false);
      assert.equal(intent.needsStatutes,true);
      return {statutes:[]};
    },
  });
  await search({query:"What law covers that?",limit:5});
  ready = false;
  await assert.rejects(search({query:"What law covers that?",limit:5}),/intent could not be established/);
  assert.equal(retrievals,1);
});

test("MCP URL helpers normalize apex alwakeelo.com to canonical www.alwakeelo.com", () => {
  const prevPublicSite = process.env.PUBLIC_SITE_URL;
  const prevVitePublicSite = process.env.VITE_PUBLIC_SITE_URL;
  try {
    process.env.PUBLIC_SITE_URL = "https://alwakeelo.com";
    delete process.env.VITE_PUBLIC_SITE_URL;
    assert.equal(getCanonicalPublicSiteUrl(), "https://www.alwakeelo.com");
    assert.equal(
      judgmentSourceUrl("191a4499-1ed9-43e2-91e7-bc813bb6e1f0"),
      "https://www.alwakeelo.com/judgment/current/191a4499-1ed9-43e2-91e7-bc813bb6e1f0",
    );
    assert.equal(
      judgmentGeneratedPdfUrl("191a4499-1ed9-43e2-91e7-bc813bb6e1f0"),
      "https://www.alwakeelo.com/api/public/judgments/191a4499-1ed9-43e2-91e7-bc813bb6e1f0/pdf?current=1",
    );

    process.env.PUBLIC_SITE_URL = "http://alwakeelo.com/";
    assert.equal(getCanonicalPublicSiteUrl(), "https://www.alwakeelo.com");
  } finally {
    if (prevPublicSite === undefined) delete process.env.PUBLIC_SITE_URL;
    else process.env.PUBLIC_SITE_URL = prevPublicSite;
    if (prevVitePublicSite === undefined) delete process.env.VITE_PUBLIC_SITE_URL;
    else process.env.VITE_PUBLIC_SITE_URL = prevVitePublicSite;
  }
});

test("judgment PDF route overrides restrictive CSP so Chrome inline PDF viewer works", () => {
  const routesSource = fs.readFileSync("server/routes.ts", "utf8");
  const idx = routesSource.indexOf("const handleJudgmentPdfDownload");
  assert.ok(idx !== -1);
  const snippet = routesSource.slice(idx, routesSource.indexOf('app.get("/api/public/judgments/:id/pdf"', idx));
  assert.match(snippet, /res\.setHeader\("X-Frame-Options",\s*"SAMEORIGIN"\)/);
  assert.match(snippet, /res\.setHeader\("Content-Security-Policy",\s*"frame-ancestors 'self'"\)/);
  assert.match(snippet, /res\.setHeader\("Content-Type",\s*"application\/pdf"\)/);
});

test('MCP fills the requested result count after duplicate resolution, not before it',async()=>{
 const ids=Array.from({length:5},(_,i)=>`00000000-0000-4000-8000-${String(i+1).padStart(12,'0')}`);
 const records=ids.map(id=>({...row,id}));let requested=0;
 const candidates=[records[0],records[0],records[0],...records.slice(1)].map((r,i)=>({id:i,judgmentId:r.id,citation:r.citation}));
 const search=handler('search_case_law',{...base,judgments:{},sql:()=>'',inArray:()=>'',judgmentSourceUrl,citationMatchesCourt,assessJudgmentIdentity,judgmentPdfUrl,extractSubstantiveSummary,
 db:{select:()=>({from:()=>({where:async()=>records})})},retrieveLibraryCaseLaw:async(options:any)=>{requested=options.limit;return {rows:candidates};}});
 const result=(await search({query:'bail',limit:5,includeUnverified:false})).structuredContent;
 assert.equal(requested,15);assert.equal(result.judgments.length,5);assert.equal(new Set(result.judgments.map((r:any)=>r.id)).size,5);
});

test('MCP returns a verified unreported judgment by UUID without inventing a citation',async()=>{
 const record={id:'00000000-0000-4000-8000-000000000001',citation:'',title:'Ahmad Khan vs The State',court:'Supreme Court of Pakistan',textStatus:'own',
 opening:`Court Name: Supreme Court of Pakistan\nTitle: Ahmad Khan vs The State\nCase No.: Civil Appeal No. 12 of 2024\nDate of Judgment: 2024-06-06\nJUDGMENT\n${'The court considered the original record. '.repeat(25)}`};
 const search=handler('search_case_law',{...base,judgments:{},sql:()=>'',inArray:()=>'',judgmentSourceUrl,citationMatchesCourt,assessJudgmentIdentity,judgmentPdfUrl,extractSubstantiveSummary,
 db:{select:()=>({from:()=>({where:async()=>[record]})})},retrieveLibraryCaseLaw:async()=>({rows:[{judgmentId:record.id,citation:''}]}),
 resolveJudgment:async()=>{assert.fail('An unreported UUID must not use a citation lookup');}});
 const result=(await search({query:'Ahmad Khan',limit:5,includeUnverified:false})).structuredContent;
 assert.equal(result.relevanceReviewed,false);assert.equal(result.judgments.length,1);
 assert.equal(result.judgments[0].id,record.id);assert.equal(result.judgments[0].citation,'');assert.equal(result.judgments[0].verified,true);
});


test('MCP preserves the selected source-verified relevance passage rather than replacing it with an introduction',async()=>{
 const record={...row,id:'00000000-0000-4000-8000-000000000001'};
 const passage='The original judgment discussed the evidence supporting bail before arrest.';
 const search=handler('search_case_law',{...base,judgments:{},sql:()=>'',inArray:()=>'',judgmentSourceUrl,citationMatchesCourt,assessJudgmentIdentity,judgmentPdfUrl,extractSubstantiveSummary,
 db:{select:()=>({from:()=>({where:async()=>[record]})})},retrieveLibraryCaseLaw:async()=>({rows:[{judgmentId:record.id,citation:record.citation,summary:passage,sourcePassageVerified:true}],relevanceReviewed:true})});
 const result=(await search({query:'pre-arrest bail',limit:5,includeUnverified:false})).structuredContent;
 assert.equal(result.relevanceReviewed,true);assert.equal(result.judgments[0].summary,passage);assert.equal(result.judgments[0].snippet,passage);
});
