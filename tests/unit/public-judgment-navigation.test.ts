import test, { after, afterEach, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import React, { act } from "react";
import { Router } from "wouter";

const dom = new JSDOM('<html><head><meta name="robots" content="index,follow"><link id="canonical-link" rel="canonical"></head><body><div id="root"></div></body></html>', { url: "https://example.test/" });
const originalFetch = globalThis.fetch;
Object.assign(globalThis, { window: dom.window, document: dom.window.document, IS_REACT_ACT_ENVIRONMENT: true,
  // tsx uses classic JSX for components that Vite compiles with the automatic runtime.
  React, navigator: dom.window.navigator });
const { createRoot } = await import("react-dom/client");
const { default: Reader } = await import("../../client/src/experimental/pages/PreviewPublicJudgment");
const { FormattedJudgmentText } = await import("../../client/src/components/formatted-judgment-text");
let root: ReturnType<typeof createRoot>;
type Pending = { signal?: AbortSignal | null; resolve: (value: any) => void; reject: (reason: Error) => void };
let pending: Map<string, Pending>;
const one = "00000000-0000-4000-8000-000000000001";
const two = "00000000-0000-4000-8000-000000000002";

function record(id: string, title: string, extra: Record<string, any> = {}) {
  return { id, title, citation: id === one ? "2024 SCMR 1085" : "2025 SCMR 999", court: "Supreme Court",
    petitioner: null, respondent: null, decisionDate: null, headnotes: null,
    previewText: `Judgment of ${title}`, previewWordCount: 5, totalWordCount: 5, isPreview: false, isTruncated: false,
    textIntegrity: "own", citations: { made: [], received: [] }, ...extra };
}
async function show(id: string) {
  await act(async () => root.render(React.createElement(Router, { hook: () => ["/", () => {}] }, React.createElement(Reader, { id }))));
}
async function respond(id: string, data: any) {
  await act(async () => pending.get(id)!.resolve({ ok: true, json: async () => data }));
}
beforeEach(() => {
  pending = new Map();
  // Deliberately allow aborted fetches to resolve, exercising the stale-response guard too.
  globalThis.fetch = ((url: string, options?: RequestInit) => new Promise((resolve, reject) => {
    pending.set(decodeURIComponent(url.split("/").at(-1)!), { signal: options?.signal, resolve, reject });
  })) as typeof fetch;
  root = createRoot(document.getElementById("root")!);
});
afterEach(async () => {
  await act(async () => root.unmount());
  globalThis.fetch = originalFetch;
});
after(() => dom.window.close());

test("late judgment responses cannot replace the case at the current URL", async () => {
  await show(one);
  await show(two);
  assert.equal(pending.get(one)!.signal?.aborted, true);
  await respond(two, record(two, "New Case vs State"));
  await respond(one, record(one, "Old Case vs State"));
  assert.equal(document.querySelector("h1")?.textContent?.trim(), "New Case vs State");
  assert.doesNotMatch(document.body.textContent || "", /Old Case/);
  assert.match(document.title, /New Case/);
  assert.equal(document.querySelector("#canonical-link")?.getAttribute("href"), `https://www.alwakeelo.com/judgment/current/${two}`);
});

test("navigation removes the previous judgment and its metadata while the next case loads", async () => {
  await show(one);
  await respond(one, record(one, "Old Case vs State"));
  await show(two);
  assert.doesNotMatch(document.body.textContent || "", /Old Case/);
  assert.doesNotMatch(document.title, /Old Case/);
  assert.equal(document.querySelector('script[type="application/ld+json"]'), null);
  assert.match(document.querySelector('meta[name="robots"]')?.getAttribute("content") || "", /noindex/);
  await respond(two, record(two, "New Case vs State"));
});

test("an obsolete request error cannot replace a successfully loaded judgment", async () => {
  await show(one);
  await show(two);
  await respond(two, record(two, "New Case vs State"));
  await act(async () => pending.get(one)!.reject(new Error("Old request failed")));
  assert.match(document.querySelector("h1")?.textContent || "", /New Case/);
  assert.doesNotMatch(document.body.textContent || "", /Old request failed/);
});

test("the public reader cannot link the current citation to an incoming citing judgment", async () => {
  await show(one);
  await respond(one, record(one, "Current Case vs State", {
    previewText: "2024 SCMR 1085\n\nReferences include 2025 SCMR 999.",
    citations: { made: [], received: [{ citationText: "2024 SCMR 1085", linkedCitation: "2025 SCMR 999", linkedJudgmentId: two }] },
  }));
  const links = [...document.querySelectorAll("a")];
  assert.equal(links.find(a => a.textContent === "2024 SCMR 1085")?.getAttribute("href"), "/citation-search?q=2024%20SCMR%201085");
  assert.equal(links.find(a => a.textContent === "2025 SCMR 999")?.getAttribute("href"), `/judgment/current/${two}`);
});

test("unconfirmed text and PDF remain accessible without publishing confirmed-case metadata", async () => {
  await show(one);
  await respond(one, record(one, "Unconfirmed Case", {
    textIntegrity: "unknown", textWarning: "Identity unconfirmed", contentFormat: "text_and_pdf", pdfUrl: "https://example.test/original.pdf",
  }));
  assert.match(document.body.textContent || "", /Judgment of Unconfirmed Case/);
  assert.match(document.body.textContent || "", /Identity unconfirmed/);
  assert.equal(document.querySelector('script[type="application/ld+json"]'), null);
  assert.match(document.querySelector('meta[name="robots"]')?.getAttribute("content") || "", /noindex/);
});

test("PDF-only records keep their original PDF and noindex warning", async () => {
  await show(one);
  await respond(one, record(one, "Unconfirmed Case", {
    previewText: "", textIntegrity: "missing", textWarning: "PDF identity unconfirmed", contentFormat: "pdf", pdfUrl: "https://example.test/original.pdf",
  }));
  assert.equal(document.querySelector("iframe")?.getAttribute("src"), "https://example.test/original.pdf");
  assert.match(document.body.textContent || "", /PDF identity unconfirmed/);
  assert.equal(document.querySelector('script[type="application/ld+json"]'), null);
});

test("citation lookups use the resolved judgment UUID in canonical metadata", async () => {
  await show("2024-SCMR-1085");
  await respond("2024-SCMR-1085", record(one, "Resolved Case vs State"));
  assert.equal(document.querySelector("#canonical-link")?.getAttribute("href"), `https://www.alwakeelo.com/judgment/current/${one}`);
  assert.match(document.title, /Resolved Case/);
});

test("formatted judgment text can change between empty and loaded without changing hook order", async () => {
  for (const text of ["", "2024 SCMR 1085", "", "Plain judgment text"]) {
    await act(async () => root.render(React.createElement(Router, { hook: () => ["/", () => {}] }, React.createElement(FormattedJudgmentText, { text }))));
    assert.match(document.body.textContent || "", new RegExp(text || "Text is not available"));
  }
});

test("public reader exposes a citable summary and one accurate schema graph", async () => {
  const initialSchema = document.createElement("script");
  initialSchema.id = "server-judgment-jsonld";
  initialSchema.type = "application/ld+json";
  initialSchema.textContent = '{"@type":"WebPage","name":"Initial server record"}';
  document.head.appendChild(initialSchema);
  await show(one);
  assert.equal(document.getElementById("server-judgment-jsonld"), null);
  await respond(one, record(one, "Example Case", { decisionDate: "2024-01-15" }));
  const summary = document.querySelector('[aria-label="Judgment citation and verification"]');
  assert.match(summary?.textContent || "", /Example Case.*2024 SCMR 1085.*Supreme Court.*2024-01-15/);
  assert.equal(summary?.querySelector("a")?.getAttribute("href"), `https://www.alwakeelo.com/judgment/current/${one}`);
  const scripts = document.querySelectorAll('script[type="application/ld+json"]');
  assert.equal(scripts.length, 1);
  const graph = JSON.parse(scripts[0].textContent || "{}")["@graph"];
  assert.equal(graph[1]["@type"], "CreativeWork");
  assert.equal(graph[1].creator["@type"], "GovernmentOrganization");
  assert.equal(graph[1].dateCreated, "2024-01-15");
  assert.equal(graph[0].name, document.title);
});

function installBootstrap(data: any) {
  const block = document.createElement("div");
  block.id = "seo-prerender";
  const payload = document.createElement("script");
  payload.id = "public-judgment-data";
  payload.type = "application/json";
  payload.textContent = JSON.stringify(data);
  block.appendChild(payload);
  document.body.appendChild(block);
}

test("initial HTML record stays visible and indexable during a delayed or failed API refresh", async () => {
  installBootstrap(record(one, "Server-rendered case"));
  document.querySelector('meta[name="robots"]')!.setAttribute("content", "index,follow");
  const changes: string[] = [];
  const observer = new dom.window.MutationObserver(() => changes.push(document.querySelector('meta[name="robots"]')!.getAttribute("content") || ""));
  observer.observe(document.head, { attributes: true, subtree: true, attributeFilter: ["content"] });
  try {
    await show(one);
    assert.match(document.querySelector("h1")?.textContent || "", /Server-rendered case/);
    assert.equal(document.getElementById("seo-prerender"), null);
    await act(async () => pending.get(one)!.resolve({ ok: false, status: 503 }));
    assert.match(document.querySelector("h1")?.textContent || "", /Server-rendered case/);
    assert.ok(changes.every(value => !value.includes("noindex")));
    assert.doesNotMatch(document.body.textContent || "", /Failed to load judgment/);
  } finally { observer.disconnect(); }
});

test("an unavailable or newly unverified record still loses indexability after bootstrap", async () => {
  installBootstrap(record(one, "Server-rendered case"));
  await show(one);
  await respond(one, record(one, "Identity unverified", { textIntegrity: "unknown" }));
  assert.match(document.querySelector('meta[name="robots"]')!.getAttribute("content") || "", /noindex/);
  assert.equal(document.querySelector('[aria-label="Judgment citation and verification"]'), null);
});

test("bootstrap for another URL cannot leak a previous case into the requested page", async () => {
  installBootstrap(record(one, "Wrong bootstrap case"));
  await show(two);
  assert.doesNotMatch(document.body.textContent || "", /Wrong bootstrap case/);
  await respond(two, record(two, "Requested case"));
  assert.match(document.querySelector("h1")?.textContent || "", /Requested case/);
});

test("a removed record cannot remain indexable just because it was in initial HTML", async () => {
  installBootstrap(record(one, "Retired case"));
  await show(one);
  await act(async () => pending.get(one)!.resolve({ ok: false, status: 404 }));
  assert.doesNotMatch(document.querySelector("h1")?.textContent || "", /Retired case/);
  assert.match(document.querySelector('meta[name="robots"]')!.getAttribute("content") || "", /noindex/);
  assert.equal(document.querySelector('script[type="application/ld+json"]'), null);
});
