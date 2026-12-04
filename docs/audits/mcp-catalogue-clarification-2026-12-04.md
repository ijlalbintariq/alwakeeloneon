# MCP catalogue clarification — 4 December 2026

## Deployment scope

The production base was verified against `https://www.alwakeelo.com/health`: `cff7f50d9c59793082d5add39a214139c16470b7`, matching GitHub main. The unfinished Standard AI workspace was preserved separately as local WIP commit `47f6ecdd0ec3e07d31aced0f48e6f5ecfa00fe13`. That commit is not a parent of this production branch and must not be pushed or merged as part of this clarification. No chat model, reasoning, allowance, checkout, Safepay or database schema change belongs to this patch.

The owner explicitly confirmed that MCP/API access should remain available on every plan, subject to existing limits. Production's key-creation and transport authentication routes already permit every authenticated plan. The empty integration-name field, rather than a free-plan entitlement check, disabled the Settings button. Pricing's Chamber-only MCP row was inconsistent with that behaviour. The form now starts with an editable name and explains the required field; the backend access policy and quotas are unchanged. Displayed/copied URLs use the canonical www endpoint.

## Inventory evidence

Read-only database counts, observed 2026-12-04 at 14:32 UTC:

| Scope | Count |
| --- | ---: |
| Combined legal knowledge records (platform aggregate; checked 15:32 UTC) | 682,715 |
| Primary judgment catalogue, stored records (included in that aggregate) | 235,749 |
| Active primary judgment records | 212,982 |
| Secondary case-law entries, potentially overlapping | 224,799 |
| Structured statute records | 88,002 |
| Statutory sections in the static Acts catalogue | 83,117 |
| Unique Acts catalogue IDs | 5,887 |

The existing public platform-metrics endpoint reported 682,715 at 2026-12-04T15:32:09.042Z. Its totalKnowledge calculation sums GitHub-sourced knowledge, admin knowledge, case-law entries, statute documents and primary judgment records. This is the broader knowledge index record count, not a deduplicated number of judgments, unique source files or vector chunks. The 235,749 primary judgment records are already included in that aggregate, so the figures must not be added. The homepage retains the larger figure with the label “Legal knowledge records” alongside “Stored judgment records”.

The primary and secondary case-law collections were not combined as distinct judgments. The previous 600,000+ claim was not substantiated as a deduplicated available-judgment total and is not repeated in the corrected MCP documentation/server card. Other marketing pages are outside this patch. Counts describe stored inventory; not all stored records pass runtime identity/availability checks, and no independent authenticity or current-law certification is implied.

Database counts used `BEGIN READ ONLY`, a local statement timeout, and aggregate metadata queries only, without fetching judgment bodies or changing stored records. The raw audit is `/tmp/alwakeelo-mcp-public-count-audit-2026-12-04.json`. Catalogue counts were obtained from the production revision's `ACTS_MANIFEST`: entry count, unique IDs and sum of `sectionCount`.

The deployed server registers 19 MCP tools. Its OpenAPI HTTP interface exposes six operations. A contract test checks the documentation lists against actual registrations and OpenAPI paths to prevent the previous four-tool summary from becoming the purported full list again.

## Public references

The server-rendered page needs neither JavaScript nor authentication and makes no database request per visit:

- Plans and key access: https://www.alwakeelo.com/mcp-info#plans
- Canonical connection address: https://www.alwakeelo.com/mcp-info#connection
- Complete tools: https://www.alwakeelo.com/mcp-info#tools
- Dated collection inventory: https://www.alwakeelo.com/mcp-info#coverage
- Machine-readable server card: https://www.alwakeelo.com/.well-known/mcp/server-card.json
- HTTP OpenAPI schema: https://www.alwakeelo.com/api/mcp/openapi.json

Client setup pages share the same guide and remove unverified official plugin-store/Gemini Spark menu claims. This does not add or remove a server capability or change the old production chat pipeline.

## Suggested reply — not sent

Subject: Al Wakeelo MCP — access, tools and collection counts

Hello ThomasMore team,

Thank you for flagging the inconsistencies. We have clarified our public documentation and pricing information.

1. MCP keys and API access are available on Free Starter, Standard, Pro, Chamber and Enterprise, subject to existing account limits and permissions. A Chamber subscription is not required. The Settings key-generation button requires an integration name; we have clarified the field and added a default name. Public details: https://www.alwakeelo.com/mcp-info#plans

2. Please publish https://www.alwakeelo.com/api/mcp as the canonical Streamable HTTP endpoint. Authentication supports a bearer API key, or https://www.alwakeelo.com/api/mcp?token=<key> for clients using token URLs. Publish a placeholder only. The full MCP server has 19 tools; the four you listed are its core research tools. The separate HTTP/OpenAPI interface exposes six operations. Connection details: https://www.alwakeelo.com/mcp-info#connection — complete list: https://www.alwakeelo.com/mcp-info#tools

Our ChatGPT app link is: https://chatgpt.com/plugins/plugin_asdk_app_6a5599c512688191b3d5ac9900069b26

3. The two collection figures describe different scopes. As of 4 December 2026:

- 682,715 legal knowledge records across the platform's combined collections: our broader document/index record count.
- 235,749 stored records in the primary judgment catalogue, including 212,982 active primary records. This catalogue is included in the larger aggregate.
- 83,117 statutory sections across 5,887 Act catalogue entries.

The larger aggregate includes judgment records, case-law entries, statute documents and other legal knowledge. Collections may overlap, so it should not be described as 682,715 distinct judgments, and the two record counts should not be added together. The dated inventory and counting scope are public here: https://www.alwakeelo.com/mcp-info#coverage

We are also testing our first locally trained LLM, with release planned for January 2027. Once released, we will share its public technical and access details for possible inclusion in your catalogue.

Best regards,
Al Wakeelo Team
support@alwakeelo.com
