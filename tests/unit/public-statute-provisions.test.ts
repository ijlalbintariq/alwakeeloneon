import test from 'node:test';
import assert from 'node:assert/strict';
import { publicStatuteProvision, renderStatuteProvision, statuteProvisionUrl } from '../../server/public-statute-provisions';

const row = { id: 302, short_title: 'Example Act <script>alert(1)</script>', section: 'Section 2',
  description: 'First original paragraph.\n\nSecond original paragraph with <b>source text</b> and an ampersand &.',
  punishment: 'As recorded in the source.' };
test('statutory provisions have a namespace distinct from legacy uploaded Acts', () => {
  assert.equal(statuteProvisionUrl(302), 'https://www.alwakeelo.com/statute/current/302');
  for (const id of [-1, 0, 1.2, NaN, Infinity]) assert.throws(() => statuteProvisionUrl(id));
});
test('public statutory reader preserves original text and escapes source HTML', () => {
  const html = renderStatuteProvision(row);
  assert.match(html, /First original paragraph\.\n\nSecond original paragraph with &lt;b&gt;source text&lt;\/b&gt; and an ampersand &amp;\./);
  assert.ok(!html.includes('<script>alert(1)</script>'));
  assert.ok(html.includes('rel="canonical" href="https://www.alwakeelo.com/statute/current/302"'));
  assert.ok(html.includes('content="index,follow"'));
  assert.ok(!html.includes('id="root"'), 'Reader must not be replaced by an unsupported SPA route');
});
test('MCP reference is the same permanent reader and keeps authenticity limitations', () => {
  const result = publicStatuteProvision(row);
  assert.equal(result.description, row.description);
  assert.equal(result.sourceUrl, statuteProvisionUrl(row.id));
  assert.equal(result.source_file, 'statute:302');
  assert.equal(result.sourceVerified, false);
});
