# MCP catalogue clarification — 4 December 2026

## Deployment scope

The production base was verified against `https://www.alwakeelo.com/health`: `cff7f50d9c59793082d5add39a214139c16470b7`, matching GitHub main. The unfinished Standard AI workspace was preserved separately as local WIP commit `47f6ecdd0ec3e07d31aced0f48e6f5ecfa00fe13`. That commit is not a parent of this production branch and must not be pushed or merged as part of this clarification. No chat model, reasoning, allowance, checkout, Safepay or database schema change belongs to this patch.

The owner explicitly confirmed that MCP/API access should remain available on every plan, subject to existing limits. Production's key-creation and transport authentication routes already permit every authenticated plan. The empty integration-name field, rather than a free-plan entitlement check, disabled the Settings button. Pricing's Chamber-only MCP row was inconsistent with that behaviour. The form now starts with an editable name and explains the required field; the backend access policy and quotas are unchanged. Displayed/copied URLs use the canonical www endpoint.

## Inventory evidence

Read-only database counts, observed 2026-12-04 at 14:32 UTC:

| Scope | Count |
| --- | ---: |
| Primary judgment catalogue, stored records | 235,749 |
| Active primary judgment records | 212,982 |
| Secondary case-law entries, potentially overlapping | 224,799 |
| Structured statute records | 88,002 |
| Statutory sections in the static Acts catalogue | 83,117 |
| Unique Acts catalogue IDs | 5,887 |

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

Hello,

Thank you for flagging the inconsistencies. We have clarified the integration reference:

1. Personal MCP keys and API access are available on Free Starter, Standard, Pro, Chamber and Enterprise, subject to the account's existing usage limits and permissions. A Chamber subscription is not required. The Settings key button requires a nonempty integration name; that is not a free-plan restriction. Details: https://www.alwakeelo.com/mcp-info#plans

2. Please publish https://www.alwakeelo.com/api/mcp as the canonical Streamable HTTP MCP endpoint. Authentication supports a bearer API key; clients using a token URL can use https://www.alwakeelo.com/api/mcp?token=<key>. Publish a placeholder only. There are 19 MCP tools, rather than four; the six-operation HTTP/OpenAPI interface is a separate, smaller interface. Full list and connection details: https://www.alwakeelo.com/mcp-info#tools and https://www.alwakeelo.com/mcp-info#connection

3. Our dated inventory is https://www.alwakeelo.com/mcp-info#coverage. As of 4 December 2026, the primary judgment catalogue contains 235,749 stored records, including 212,982 active primary records. The website's Acts catalogue contains 83,117 statutory sections across 5,887 catalogue entries. The page separately identifies overlapping collections and structured statute records. Please use these scoped, dated figures instead of treating the earlier 600,000+ marketing figure as a verified count of distinct available judgments.

Regards,
Al Wakeelo
