import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import ts from "typescript";

const filename = new URL("../../server/storage.ts", import.meta.url);
const source = ts.createSourceFile("storage.ts", fs.readFileSync(filename, "utf8"), ts.ScriptTarget.ESNext, true);
const klass = source.statements.find(node => ts.isClassDeclaration(node) && node.name?.text === "DatabaseStorage") as ts.ClassDeclaration;
const method = klass.members.find(node => ts.isMethodDeclaration(node) && node.name.getText(source) === "loadJudgmentDetail")!;
const js = ts.transpileModule(`class Reader { ${method.getText(source)} }`, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;

test("detail fetch selects one body and bounded citation headers while retaining identity checks", async () => {
  const projections: any[] = [], limits: number[] = [];
  const root = { id: "root", fullText: "formatted body", hasFormattedText: true, isActive: true, citation: "citation", title: "Mehr Rehman vs The Justice of Peace (West), Islamabad, etc", courtName: "Court" };
  const made = Array.from({ length: 26 }, (_, i) => ({ id: i, linkedJudgmentId: `made-${i}`, citationText: "citation" }));
  const received = Array.from({ length: 26 }, (_, i) => ({ id: i, linkedJudgmentId: `received-${i}`, citationText: "citation" }));
  const links = [...made, ...received].map((link, i) => ({ id: link.linkedJudgmentId, isActive: true, title: "Linked", citation: "citation", court: "Court", opening: i === 0 ? "mismatched" : "matching", canonicalJudgmentId: i === 1 ? "other" : null }));
  const batches = [[root], made, received, links];
  let linkedFilter: string[] = [];
  const db = { select(projection: any) {
    const index = projections.length; projections.push(projection);
    const chain: any = { from: () => chain, innerJoin: () => chain, leftJoin: () => chain, where: () => chain,
      orderBy: () => chain, limit: (n: number) => { limits.push(n); return chain; },
      then: (resolve: any, reject: any) => Promise.resolve(index === 3 ? links.filter(link => linkedFilter.includes(link.id)) : batches[index]).then(resolve, reject) };
    return chain;
  } };
  const table = (name: string) => new Proxy({}, { get: (_, key) => `${name}.${String(key)}` });
  const tag = (parts: TemplateStringsArray, ...values: any[]) => parts.reduce((text, part, i) => text + part + (values[i] ?? ""), "");
  let checked = 0;
  const deps = { db, judgments: table("judgments"), lawJournals: table("journals"), courtsRef: table("courts"), citationLinks: table("links"), sql: tag,
    eq: () => null, inArray: (_column: unknown, ids: string[]) => { linkedFilter = ids; return null; }, desc: () => null, cleanCaseTitle: () => { throw new Error("Party names must not be trimmed before verification"); },
    loadPendingCitationMentions: async () => ({ mentions: [], total: 0 }),
    assessJudgmentIdentity: (row: any) => { checked++; return { textIntegrity: row.opening === "matching" ? "own" : "mislabeled" }; },
    citationCanLinkDirectly: () => true, citationIdentifiesJudgment: () => true };
  const reader = new Function(...Object.keys(deps), `${js};return new Reader()`)(...Object.values(deps));
  const result = await reader.loadJudgmentDetail("root", true);
  assert.equal(result.title, root.title);
  assert.equal(projections[0].formattedText, undefined);
  assert.match(projections[0].fullText, /coalesce\(nullif\(judgments.formattedText/);
  assert.deepEqual(limits, [1, 26, 26]);
  assert.match(projections[3].opening, /left\(judgments.fullText,4000\)/);
  assert.equal(linkedFilter.length, 50);
  assert.equal(checked, 49, "Canonical neighbour must not become a direct link");
  assert.equal(result.citations.made.length, 25);
  assert.equal(result.citations.made[0].linkedJudgmentId, null, "An identity conflict stays unlinked");
  assert.equal(result.citations.made[1].linkedJudgmentId, null, "A noncanonical record stays unlinked");
  assert.equal(result.citations.truncated, true);
  assert.equal(result.fullText, "formatted body");
  assert.equal(result.formattedText, "formatted body");
});

test("protection is installed after sessions and before judgment handlers", () => {
  const routes = fs.readFileSync(new URL("../../server/routes.ts", import.meta.url), "utf8");
  const installed = routes.indexOf("app.use(judgmentTrafficLimiter)");
  assert.ok(installed > routes.indexOf("await setupAuth(app)"));
  assert.ok(installed < routes.indexOf('app.get("/api/judgments/:id"'));
  assert.ok(installed < routes.indexOf('app.get(["/judgment/:slug"'));
});

test("both public MCP transports apply account protection after key authentication and before dispatch", () => {
  const text = fs.readFileSync(new URL("../../server/routes.ts", import.meta.url), "utf8");
  const restStart = text.indexOf("async function verifyMcpToken(");
  const restEnd = text.indexOf('app.get("/api/mcp/openapi.json"', restStart);
  const rest = text.slice(restStart, restEnd);
  assert.ok(rest.indexOf("req.mcpUserId = apiKeyRecord.userId") < rest.indexOf("return judgmentTrafficLimiter(req, res, next)"));
  assert.ok(rest.includes("return judgmentTrafficLimiter(req, res, next)"));
  const transport = text.slice(text.indexOf('// ── MCP Unified Route'));
  const guard = transport.indexOf("if (!await allowMcpJudgmentRequest(req, res, apiKeyRecord.userId)) return;");
  assert.ok(guard > transport.indexOf("await storage.getApiKeyByHash(keyHash)"));
  assert.ok(guard < transport.indexOf("await transport.handleRequest(req, res, req.body)"));
});
