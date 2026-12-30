import test from "node:test";
import assert from "node:assert/strict";
import { decideLegacyJudgmentUrl } from "../../shared/legacy-judgment-url";
const old = "11111111-1111-4111-8111-111111111111", current = "22222222-2222-4222-8222-222222222222";
test("unchanged URLs retain their verified source, including metadata corrections", () => {
  assert.deepEqual(decideLegacyJudgmentUrl(old, { status: "verified", targetId: old, sourceMatches: true, originalCitation: "Wrong old label" }), { kind: "current", targetId: old });
});
test("an exact-source recovered identifier redirects to its verified owner", () => {
  assert.deepEqual(decideLegacyJudgmentUrl(old, { status: "verified", targetId: current, sourceMatches: true }), { kind: "redirect", targetId: current });
});
test("similar citations, unavailable text and later source changes cannot authorize redirects", () => {
  for (const row of [{ status: "unavailable", targetId: current, sourceMatches: false }, { status: "verified", targetId: current, sourceMatches: false }, { status: "verified", targetId: null, sourceMatches: true }]) {
    assert.equal(decideLegacyJudgmentUrl(old, row)?.kind, "unavailable");
  }
  assert.equal(decideLegacyJudgmentUrl(old), null);
});
