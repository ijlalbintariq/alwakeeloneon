// A user-agent can opt out of access. Never use it to grant privileges.
export function blockBulkCrawl(path: string, agent: string): boolean {
  // Keep canonical HTML discoverable without generating duplicate PDF downloads.
  if (/^\/api\/(?:public\/)?judgments\/[^/]+\/pdf\/?$/i.test(path)
    && /\b(?:Googlebot|Bingbot|Applebot|OAI-SearchBot|PerplexityBot|DuckDuckBot)\b/i.test(agent)) return true;
  return /^\/(?:sitemap(?:[.-]|$)|judgments?(?:\/|$)|preview\/(?:judgments|public\/judgments|p)\/|api\/(?:public\/)?(?:judgments|case-law|citation-search|precedent-graph|judgment-text)(?:\/|$))/i.test(path)
    && /\b(?:GPTBot|ClaudeBot|CCBot|Bytespider|PetalBot|Amazonbot|AhrefsBot|SemrushBot|MJ12bot)\b/i.test(agent);
}
