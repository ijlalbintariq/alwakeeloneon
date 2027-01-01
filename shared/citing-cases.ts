export interface CitingCase {
  id: number;
  citationType: string;
  contextExcerpt: string | null;
  citationText: string;
  linkedJudgmentId: string;
  linkedCitation: string;
  linkedTitle: string;
}

export interface CitingCasesPage {
  items: CitingCase[];
  totalVerified: number;
  totalMatching: number;
  nextOffset: number | null;
  version: string;
  reason: 'no_stored_links' | 'no_verified_cases' | 'identity_unverified' | null;
}
