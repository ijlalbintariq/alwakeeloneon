import {
  MCP_ACCESS_PLANS, MCP_CHATGPT_APP_URL, MCP_COLLECTION_SNAPSHOT as counts, MCP_ENDPOINT,
  MCP_INFO_DATE, MCP_INFO_URL, MCP_OPENAPI_URL, MCP_PUBLIC_TOOLS, MCP_REST_OPERATIONS,
} from "../shared/mcp-public-info";

const escapeHtml = (value: string | number) => String(value).replace(/[&<>"']/g, char => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
}[char]!));
const number = (value: number) => value.toLocaleString("en-US");

/** Static public reference: readable without login, cookies, JavaScript or a database request. */
export function renderMcpPublicInfo(): string {
  const inventory = [
    ["Legal knowledge records across collections (platform aggregate)", counts.knowledgeRecords],
    ["Stored records in the primary judgment catalogue", counts.judgmentRecords],
    ["Active primary judgment records (subset of the above)", counts.activePrimaryJudgmentRecords],
    ["Secondary case-law entries (may overlap the judgment catalogue)", counts.secondaryCaseLawEntries],
    ["Structured statute database records", counts.structuredStatuteRecords],
    ["Statutory sections in the website's Acts catalogue", counts.statutoryCatalogueSections],
    ["Act catalogue entries", counts.actCatalogueEntries],
  ] as const;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Al Wakeelo MCP: plans, tools and dated collection counts</title>
<meta name="description" content="Public reference for Al Wakeelo MCP and API access: supported plans, connection endpoint, full tool list and collection inventory dated 4 December 2026.">
<meta name="robots" content="index,follow"><link rel="canonical" href="${MCP_INFO_URL}">
<style>body{margin:0;background:#f8faf9;color:#172b23;font:16px/1.65 system-ui,sans-serif}main{max-width:1000px;margin:auto;padding:32px 20px}a{color:#105b38}nav{display:flex;gap:20px;flex-wrap:wrap}section{background:white;border:1px solid #dce6df;border-radius:14px;padding:24px;margin:24px 0;scroll-margin-top:20px}h1,h2{line-height:1.25}h1{font-size:2.2rem}code{font-size:.88em;overflow-wrap:anywhere}pre{background:#eef4f0;padding:16px;overflow:auto;border-radius:8px}.table{overflow-x:auto}#tools table{min-width:640px}#tools th code{white-space:nowrap}table{width:100%;border-collapse:collapse}th,td{text-align:left;padding:12px;border-bottom:1px solid #e0e8e3;vertical-align:top}caption{text-align:left;font-weight:600;padding-bottom:12px}.note{color:#465d51}footer{margin:32px 0} @media(max-width:600px){section{padding:16px}h1{font-size:1.8rem}}</style></head><body><main>
<a href="/">Al Wakeelo</a><h1>MCP integration and API reference</h1>
<p>Information checked on <time datetime="${MCP_INFO_DATE}">4 December 2026</time>.</p>
<nav aria-label="Page sections"><a href="#plans">Plans and keys</a><a href="#connection">Connection</a><a href="#tools">All tools</a><a href="#coverage">Collection counts</a></nav>
<section id="plans"><h2>Which plans include an MCP key and API access?</h2>
<p><strong>All plans: ${MCP_ACCESS_PLANS.map(escapeHtml).join(", ")}.</strong> An authenticated account can generate a personal API key in <a href="/settings">Settings</a>. A Chamber subscription is not required to create a key or connect.</p>
<p>Enter an integration name before selecting <strong>Generate API Key</strong>. The button is disabled while the name is empty or a request is pending; that state is not a paid-plan restriction.</p>
<p>Keys do not grant unlimited usage or additional account permissions. MCP and HTTP API operations use the existing account and feature limits shared with the app. Free trial allowances do not reset monthly. Paid account limits follow the current subscription. See <a href="/pricing">pricing</a> and the account's usage display.</p>
<p>Account-owned case files, notes, diary and upload operations require the relevant account access. The list below includes tools that read information and tools that create or update account data.</p></section>
<section id="connection"><h2>Which address should an integration catalogue publish?</h2>
<p>ChatGPT app: <a href="${MCP_CHATGPT_APP_URL}" target="_blank" rel="noopener noreferrer">Open Al Wakeelo in ChatGPT</a>.</p>
<p>Canonical remote MCP endpoint, using Streamable HTTP:</p><pre><code>${MCP_ENDPOINT}</code></pre>
<p>Authenticate with <code>Authorization: Bearer &lt;key&gt;</code>. For clients configured through a token-bearing URL, this form is supported:</p>
<pre><code>${MCP_ENDPOINT}?token=&lt;key&gt;</code></pre>
<p>Publish the endpoint or a placeholder template, never an actual API key. Use the <code>www</code> address directly to avoid a redirect. Compatible clients can also use the server's advertised OAuth flow.</p>
<p>The separate HTTP API is documented by the public <a href="${MCP_OPENAPI_URL}">OpenAPI schema</a>. It currently exposes ${MCP_REST_OPERATIONS.length} operations: ${MCP_REST_OPERATIONS.map(name => `<code>${name}</code>`).join(", ")}. This is a smaller interface than MCP's full tool list.</p></section>
<section id="tools"><h2>Complete MCP tool list (${MCP_PUBLIC_TOOLS.length})</h2>
<p>The four commonly listed research tools are not the full integration. An authenticated MCP client's <code>tools/list</code> response is the runtime source of truth.</p>
<div class="table"><table><caption>Tools registered in the deployed MCP server</caption><thead><tr><th scope="col">Tool</th><th scope="col">Group</th><th scope="col">Purpose</th></tr></thead><tbody>
${MCP_PUBLIC_TOOLS.map(tool => `<tr><th scope="row"><code>${tool.name}</code></th><td>${tool.group}</td><td>${escapeHtml(tool.description)}</td></tr>`).join("\n")}
</tbody></table></div><p>Search results and citation relationships are research aids, not independent proof of a judgment's authenticity, legal holding or current treatment.</p></section>
<section id="coverage"><h2>Dated collection inventory</h2><p>Catalogue snapshot: <time datetime="${counts.observedAt}">4 December 2026, 14:32 UTC</time>. Platform aggregate checked: <time datetime="${counts.knowledgeRecordsObservedAt}">${escapeHtml(new Date(counts.knowledgeRecordsObservedAt).toLocaleString("en-GB", { dateStyle: "long", timeStyle: "short", timeZone: "UTC" }))} UTC</time>. These are separate collections and overlapping subsets, not additive counts of distinct judgments.</p>
<div class="table"><table><caption>Observed inventory and its scope</caption><thead><tr><th scope="col">Collection</th><th scope="col">Records</th></tr></thead><tbody>
${inventory.map(([label, value]) => `<tr><th scope="row">${escapeHtml(label)}</th><td>${number(value)}</td></tr>`).join("\n")}
</tbody></table></div>
<p><strong>${number(counts.knowledgeRecords)} is the platform-wide legal knowledge record count; ${number(counts.judgmentRecords)} is the primary judgment catalogue within it.</strong> The aggregate sums records from imported legal knowledge, admin-curated legal knowledge, secondary case-law entries, statute documents and the primary judgment catalogue. It is not a count of distinct judgments or unique source files. Do not add the primary judgment count to that aggregate; the statutory section and catalogue figures use different units too.</p>
<p>The judgment, case-law and structured-statute figures were counted in a read-only production database audit. The Acts catalogue contains <strong>83,117 statutory sections across 5,887 catalogue entries</strong>, checked by summing its section counts and counting its unique catalogue IDs. “83,117 statutes” should not be interpreted as 83,117 separate Acts.</p>
<p class="note">The primary catalogue and secondary case-law index can overlap. No deduplicated total across all indexes is asserted here. Active records are not all guaranteed to be returned: identity checks, record availability, permissions and query relevance still apply. Inventory counts do not certify source authenticity or current law. This dated snapshot is not a live counter.</p></section>
<footer><a href="/preview/mcp">Client setup guide</a> · <a href="/.well-known/mcp/server-card.json">Machine-readable server card</a> · <a href="mailto:support@alwakeelo.com">support@alwakeelo.com</a></footer>
</main></body></html>`;
}
