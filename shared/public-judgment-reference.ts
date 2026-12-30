const UUID = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;
export function publicJudgmentReference(input: string): { kind: 'current' | 'legacy' | 'citation'; value: string } {
  const value = String(input || '').trim();
  if (value.length > 1200 || !value) throw new RangeError('Invalid judgment reference');
  if (value.startsWith('https://') || value.startsWith('http://') || value.startsWith('/')) {
    const url = new URL(value, 'https://www.alwakeelo.com');
    if (url.protocol !== 'https:' || !['www.alwakeelo.com', 'alwakeelo.com'].includes(url.hostname) || url.port || url.username || url.password) {
      throw new RangeError('Use an Alwakeelo judgment URL');
    }
    const match = /^\/judgments?\/(?:(current)\/)?([^/]+)\/?$/.exec(url.pathname);
    if (!match) throw new RangeError('Invalid public judgment URL');
    const id = decodeURIComponent(match[2]);
    if (UUID.test(id)) return {kind: match[1] ? 'current' : 'legacy', value: id.toLowerCase()};
    if (match[1]) throw new RangeError('A current judgment URL requires its UUID');
    return {kind: 'citation', value: id.replace(/[-_]+/g, ' ').trim()};
  }
  return {kind: UUID.test(value) ? 'current' : 'citation', value};
}
