// A user-agent can opt out of access. Never use it to grant privileges.
export function blockBulkCrawl(path: string, agent: string): boolean {
  return /^\/(?:sitemap(?:[.-]|$)|judgments?(?:\/|$)|preview\/(?:judgments|public\/judgments|p)\/|api\/(?:public\/)?(?:judgments|case-law|citation-search|precedent-graph|judgment-text)(?:\/|$))/i.test(path)
    && /\b(?:GPTBot|ClaudeBot|CCBot|Bytespider|PetalBot|Amazonbot|AhrefsBot|SemrushBot|MJ12bot)\b/i.test(agent);
}
