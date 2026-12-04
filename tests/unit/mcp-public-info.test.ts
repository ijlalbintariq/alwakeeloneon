import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { load } from "cheerio";
import { renderMcpPublicInfo } from "../../server/mcp-public-info";
import {
  MCP_ACCESS_PLANS, MCP_CHATGPT_APP_URL, MCP_COLLECTION_SNAPSHOT, MCP_ENDPOINT, MCP_INFO_DATE, MCP_INFO_URL,
  MCP_PUBLIC_TOOLS, MCP_REST_OPERATIONS,
} from "../../shared/mcp-public-info";
import { ACTS_MANIFEST } from "../../client/src/experimental/data/actsManifest";

test("public MCP tool inventory matches every deployed registration, separately from the REST interface", () => {
  const source = readFileSync(new URL("../../server/mcp-server.ts", import.meta.url), "utf8");
  const names = [...source.matchAll(/server\.registerTool\("([a-z_]+)"/g)].map(match => match[1]);
  assert.equal(names.length, 19);
  assert.deepEqual(MCP_PUBLIC_TOOLS.map(tool => tool.name).sort(), names.sort());
  assert.equal(new Set(names).size, names.length);
  const routes = readFileSync(new URL("../../server/routes.ts", import.meta.url), "utf8");
  const openapi = routes.slice(routes.indexOf("const OPENAPI_SCHEMA ="));
  const operations = [...openapi.matchAll(/"\/api\/mcp\/([a-z_]+)":\s*\{/g)].map(match => match[1]);
  assert.deepEqual([...MCP_REST_OPERATIONS].sort(), operations.sort());
});

test("the statutory section count is checked against catalogue data rather than treating sections as Acts", () => {
  assert.equal(new Set(ACTS_MANIFEST.map(act => act.id)).size, MCP_COLLECTION_SNAPSHOT.actCatalogueEntries);
  assert.equal(ACTS_MANIFEST.reduce((total, act) => total + act.sectionCount, 0), MCP_COLLECTION_SNAPSHOT.statutoryCatalogueSections);
  assert.equal(MCP_COLLECTION_SNAPSHOT.statutoryCatalogueSections, 83117);
  assert.equal(MCP_COLLECTION_SNAPSHOT.actCatalogueEntries, 5887);
});

test("the public reference has dated, linkable answers without authentication or JavaScript", () => {
  const html = renderMcpPublicInfo();
  const $ = load(html);
  for (const id of ["plans", "connection", "tools", "coverage"]) assert.equal($(`#${id}`).length, 1);
  for (const plan of MCP_ACCESS_PLANS) assert.ok($("#plans").text().includes(plan));
  assert.equal($("link[rel=canonical]").attr("href"), MCP_INFO_URL);
  assert.equal($("time").first().attr("datetime"), MCP_INFO_DATE);
  assert.ok($("#connection").text().includes(`${MCP_ENDPOINT}?token=<key>`));
  assert.equal($("#connection a").first().attr("href"), MCP_CHATGPT_APP_URL);
  assert.equal($("#connection a").first().text(), "Open Al Wakeelo in ChatGPT");
  assert.equal($("#tools tbody tr").length, MCP_PUBLIC_TOOLS.length);
  assert.ok($("#coverage").text().includes("235,749"));
  assert.ok($("#coverage").text().includes("682,715"));
  assert.ok($("#coverage").text().includes("Do not add the primary judgment count to that aggregate"));
  assert.ok($("#coverage").text().includes("may overlap"));
  assert.ok($("#coverage").text().includes("not all guaranteed to be returned"));
  assert.equal($("script").length, 0);
  assert.doesNotMatch(html, /600,000\+|aw_live_[a-f0-9]{40,}/);
});
