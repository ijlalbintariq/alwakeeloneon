/** Public documentation of the deployed MCP integration, separate from chat model configuration. */
export const MCP_ENDPOINT = "https://www.alwakeelo.com/api/mcp";
export const MCP_INFO_URL = "https://www.alwakeelo.com/mcp-info";
export const MCP_OPENAPI_URL = `${MCP_ENDPOINT}/openapi.json`;
export const MCP_CHATGPT_APP_URL = "https://chatgpt.com/plugins/plugin_asdk_app_6a5599c512688191b3d5ac9900069b26";
export const MCP_INFO_DATE = "2026-12-04";

export const MCP_ACCESS_PLANS = ["Free Starter", "Standard", "Pro", "Chamber", "Enterprise"] as const;

export const MCP_PUBLIC_TOOLS = [
  { name: "search_case_law", group: "Research", description: "Search stored Pakistani case law." },
  { name: "search_statutes", group: "Research", description: "Search statutory provisions and Acts." },
  { name: "get_judgment", group: "Research", description: "Read an available judgment record and its canonical source links." },
  { name: "legal_research", group: "Research", description: "Retrieve legal research context for the connected AI client." },
  { name: "search_judges", group: "Research", description: "Search the indexed judges directory." },
  { name: "get_judge_profile", group: "Research", description: "Read an indexed judge profile." },
  { name: "get_precedent_graph", group: "Research", description: "Explore stored citation relationships." },
  { name: "read_court_docket", group: "Research", description: "Read supported court docket information." },
  { name: "draft_petition", group: "Drafting", description: "Generate a petition draft for legal review." },
  { name: "draft_contract", group: "Drafting", description: "Generate a contract draft for legal review." },
  { name: "list_case_files", group: "Case files", description: "List case files accessible to the account." },
  { name: "get_case_details", group: "Case files", description: "Read an accessible case file." },
  { name: "create_case_file", group: "Case files", description: "Create a case file in the account." },
  { name: "add_case_note", group: "Case files", description: "Add a note to an accessible case file." },
  { name: "list_diary_entries", group: "Court diary", description: "List accessible court diary entries." },
  { name: "add_diary_entry", group: "Court diary", description: "Create a court diary entry." },
  { name: "update_diary_status", group: "Court diary", description: "Update an accessible diary entry." },
  { name: "upload_case_document", group: "Uploads", description: "Upload a document to an accessible case file." },
  { name: "request_document_upload", group: "Uploads", description: "Request a document upload session." },
] as const;

/** The HTTP/OpenAPI interface exposes a smaller set than MCP tools/list. */
export const MCP_REST_OPERATIONS = [
  "search_case_law", "search_statutes", "get_judgment", "legal_research", "draft_petition", "draft_contract",
] as const;

/** Dated inventory, not a count of independently authenticated, distinct legal decisions. */
export const MCP_COLLECTION_SNAPSHOT = {
  observedAt: "2026-12-04T14:32:07.033Z",
  knowledgeRecords: 682715,
  knowledgeRecordsObservedAt: "2026-12-04T15:32:09.042Z",
  judgmentRecords: 235749,
  activePrimaryJudgmentRecords: 212982,
  secondaryCaseLawEntries: 224799,
  structuredStatuteRecords: 88002,
  statutoryCatalogueSections: 83117,
  actCatalogueEntries: 5887,
} as const;
