import test from "node:test";
import assert from "node:assert/strict";
import {
  classifyIncomingLink,
  classifyIncomingForTarget,
  summarizeDecisions,
  targetProblem,
  type CaseIdentityRow,
  type IncomingLinkRow,
} from "../../server/citation-precompute/incoming";

const openingFor = (citation: string) =>
  `Court Name: Supreme Court\nTitle: Ahmad Khan vs State\nReported As: ${citation}\nResult: allowed\n${"Actual judicial reasoning. ".repeat(20)}`;

function ownCase(id: string, citation: string, extra: Partial<CaseIdentityRow> = {}): CaseIdentityRow {
  return {
    id,
    citation,
    title: "Ahmad Khan vs State",
    court: "Supreme Court",
    opening: openingFor(citation),
    textStatus: "own",
    textTrueCitation: null,
    isActive: true,
    canonicalJudgmentId: null,
    ...extra,
  };
}

const target = ownCase("00000000-0000-4000-8000-000000000001", "2024 SCMR 1085");
const citing = ownCase("00000000-0000-4000-8000-000000000002", "2025 SCMR 77");

function link(extra: Partial<IncomingLinkRow> = {}): IncomingLinkRow {
  return {
    id: 1,
    sourceJudgmentId: citing.id,
    citationType: "relied_upon",
    treatment: "relied_upon",
    citationText: "2024 SCMR 1085",
    contextExcerpt: "The court relied on Ahmad Khan vs State.",
    ...extra,
  };
}

test("a valid incoming link is confirmed with the citing case details", () => {
  const decision = classifyIncomingLink(link(), citing, target);
  assert.equal(decision.status, "confirmed");
  assert.equal(decision.reason, "ok");
  assert.equal(decision.citingCitation, "2025 SCMR 77");
  assert.equal(decision.citingTitle, "Ahmad Khan vs State");
});

test("an unverified citing judgment is kept as unconfirmed, not dropped", () => {
  const blocked = { ...citing, textStatus: "unknown", opening: "short" };
  const decision = classifyIncomingLink(link(), blocked, target);
  assert.equal(decision.status, "unconfirmed");
  assert.equal(decision.reason, "citing_text_unverified");
  assert.equal(decision.citingCitation, "2025 SCMR 77");
});

test("an unverified open case reports the target reason for every link", () => {
  const blocked = { ...target, opening: "short" };
  assert.equal(targetProblem(blocked), "target_text_unverified");
  const decision = classifyIncomingLink(link(), citing, blocked);
  assert.equal(decision.status, "unconfirmed");
  assert.equal(decision.reason, "target_text_unverified");
});

test("a PLD citation without a court cannot link directly", () => {
  const decision = classifyIncomingLink(link({ citationText: "PLD 2024 1085" }), citing, target);
  assert.equal(decision.status, "unconfirmed");
  assert.equal(decision.reason, "citation_not_directly_linkable");
});

test("a citation for a different case stays unconfirmed with its reason", () => {
  const decision = classifyIncomingLink(link({ citationText: "2024 SCMR 9999" }), citing, target);
  assert.equal(decision.status, "unconfirmed");
  assert.equal(decision.reason, "citation_does_not_identify_target");
});

test("a missing or duplicate citing case is kept with a reason", () => {
  assert.equal(classifyIncomingLink(link(), undefined, target).reason, "citing_missing");
  const duplicate = { ...citing, canonicalJudgmentId: target.id };
  assert.equal(classifyIncomingLink(link(), duplicate, target).reason, "citing_duplicate");
  const inactive = { ...citing, isActive: false };
  assert.equal(classifyIncomingLink(link(), inactive, target).reason, "citing_inactive");
});

test("all incoming rows are returned in input order, never cut to 25", () => {
  const links = Array.from({ length: 30 }, (_, index) => link({ id: index + 1 }));
  const map = new Map([[citing.id, citing]]);
  const decisions = classifyIncomingForTarget(target, links, map);
  assert.equal(decisions.length, 30);
  assert.deepEqual(decisions.map((item) => item.linkId), links.map((item) => item.id));
  const totals = summarizeDecisions(decisions);
  assert.equal(totals.total, 30);
  assert.equal(totals.confirmed, 30);
  assert.equal(totals.unconfirmed, 0);
});

test("summary counts confirmed and every unconfirmed reason", () => {
  const decisions = [
    classifyIncomingLink(link({ id: 1 }), citing, target),
    classifyIncomingLink(link({ id: 2, citationText: "PLD 2024 1085" }), citing, target),
    classifyIncomingLink(link({ id: 3 }), undefined, target),
  ];
  const totals = summarizeDecisions(decisions);
  assert.equal(totals.total, 3);
  assert.equal(totals.confirmed, 1);
  assert.equal(totals.unconfirmed, 2);
  assert.equal(totals.reasons.citation_not_directly_linkable, 1);
  assert.equal(totals.reasons.citing_missing, 1);
});
