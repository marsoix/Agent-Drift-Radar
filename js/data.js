/* ============================================================
   AgentDriftRadar — Local drift-event dataset
   Rich, engineering-focused events for AI agent interfaces
   (APIs, MCP servers, CLIs). Every entry documents what broke,
   why it silently tricks LLM tool-calling, and how to harden
   agent code against it.
   ============================================================ */
const driftEvents = [
  {
    id: 'evt-001',
    toolName: 'Stripe',
    slug: 'stripe',
    type: 'API',
    category: 'Payments',
    status: 'Drift',
    severity: 'High',
    lastChecked: '2026-12-18T14:20:00Z',
    changeType: 'Response shape drift',
    summary: 'The PaymentIntent object now nests shipping information under `shipping_details` instead of the top-level `shipping` field in API version 2026-12-18. Agent code reading `paymentIntent.shipping.address` receives `undefined`.',
    impactOnAgents: 'Autonomous billing agents that extract shipping addresses from PaymentIntent responses silently fail address validation, causing fulfillment workflows to skip orders or retry indefinitely without surfacing an error.',
    mitigationSteps: [
      'Pin the Stripe API version in your agent HTTP client using the `Stripe-Version` header.',
      'Read shipping from `paymentIntent.shipping_details.address` and treat `shipping` as legacy/null.',
      'Add a schema guard that asserts required shipping fields exist before acting on payment results.'
    ],
    retryRules: 'Retry idempotent payment lookups with exponential backoff; never retry non-idempotent payment-intent creation without checking idempotency-key state.',
    beforeAfter: {
      before: {
        id: 'pi_1RgHg2eZvKYlo2Cx0i9f9kB9',
        object: 'payment_intent',
        amount: 2500,
        currency: 'usd',
        shipping: {
          name: 'Ada Lovelace',
          address: { line1: '123 Main St', city: 'San Francisco', postal_code: '94103' }
        },
        status: 'succeeded'
      },
      after: {
        id: 'pi_1RgHg2eZvKYlo2Cx0i9f9kB9',
        object: 'payment_intent',
        amount: 2500,
        currency: 'usd',
        shipping: null,
        shipping_details: {
          name: 'Ada Lovelace',
          address: { line1: '123 Main St', city: 'San Francisco', postal_code: '94103' }
        },
        status: 'succeeded'
      }
    }
  },
  {
    id: 'evt-002',
    toolName: 'Notion',
    slug: 'notion',
    type: 'API',
    category: 'Knowledge Base',
    status: 'Breaking',
    severity: 'Critical',
    lastChecked: '2026-12-17T09:05:00Z',
    changeType: 'Auth header update',
    summary: 'Notion now requires the `Notion-Version` version header on every request. Requests without it fall back to the 2022-06-22 API version, which returns deprecated property schemas (e.g. `select` where `multi_select` is expected).',
    impactOnAgents: 'Agents calling `/databases/{id}/query` without a version header silently receive legacy property types, corrupting knowledge-base writes and producing misclassified pages in agent context.',
    mitigationSteps: [
      'Send `Notion-Version: 2026-06-16` on every request.',
      'Pin the version in your MCP server / agent configuration.',
      'Validate response shape against a local JSON schema before inserting data into agent context.'
    ],
    retryRules: 'Fail fast on 400 `Invalid request: Notion-Version header is required`; do not retry without adding the version header.',
    beforeAfter: {
      before: {
        request: { headers: {} },
        response: { status: 200, object: 'database', properties: { tags: { type: 'select' } } }
      },
      after: {
        request: { headers: { 'Notion-Version': '2026-06-16' } },
        response: { status: 200, object: 'database', properties: { tags: { type: 'multi_select' } } }
      }
    }
  },
  {
    id: 'evt-003',
    toolName: 'Resend',
    slug: 'resend',
    type: 'API',
    category: 'Email',
    status: 'Drift',
    severity: 'Medium',
    lastChecked: '2026-12-16T20:40:00Z',
    changeType: 'Pagination cursor change',
    summary: 'Resend’s `/emails` list endpoint now returns a base64-encoded JSON cursor instead of an opaque string. Agents paginating with the previous cursor format receive `422 Unprocessable Entity`.',
    impactOnAgents: 'Email-delivery verification loops in agents break mid-pagination, leaving delivery status unverified and causing duplicate sends or missed bounce handling.',
    mitigationSteps: [
      'Treat `next_cursor` as an opaque token — do not parse, reconstruct, or trim it.',
      'Pass the cursor exactly as returned in the `cursor` query parameter.',
      'Add retry logic for `422` responses on pagination endpoints.'
    ],
    retryRules: 'On `422`, reset pagination to page 1 and alert; do not retry with the malformed cursor.',
    beforeAfter: {
      before: { data: [{ id: 'email_123' }], next_cursor: 'eyJpZCI6ImltYWlsXzEyMyJ9' },
      after: { data: [{ id: 'email_123' }], next_cursor: 'eyJpZCI6ImltYWlsXzEyMyIsInYiOjJ9' }
    }
  },
  {
    id: 'evt-004',
    toolName: 'Brave Search',
    slug: 'brave-search',
    type: 'API',
    category: 'Search',
    status: 'Drift',
    severity: 'High',
    lastChecked: '2026-12-15T11:15:00Z',
    changeType: 'Response shape drift',
    summary: 'Brave Search moved the AI-generated answer from `results[].summary` to a top-level `answer.summary` node. Agents reading per-result `summary` now receive `undefined`.',
    impactOnAgents: 'Research agents that cite per-snippet summaries silently drop source attribution, producing unsourced claims in final answers and breaking citation traceability.',
    mitigationSteps: [
      'Read `answer.summary` for the synthesized answer and `results[].description` for per-result snippets.',
      'Assert `results.length > 0` before extracting snippets.',
      'Log the response shape on the first request of each session to catch drift early.'
    ],
    retryRules: 'No retry needed for shape drift; update the response parser and re-run the affected query.',
    beforeAfter: {
      before: { query: 'llm tool use', results: [{ title: '...', summary: 'Agents use tools...' }] },
      after: { query: 'llm tool use', answer: { summary: 'Agents use tools...' }, results: [{ title: '...', description: 'Agents use tools...' }] }
    }
  },
  {
    id: 'evt-005',
    toolName: 'Tavily',
    slug: 'tavily',
    type: 'API',
    category: 'Search',
    status: 'Drift',
    severity: 'Medium',
    lastChecked: '2026-12-14T16:50:00Z',
    changeType: 'Rate-limit change',
    summary: 'Tavily lowered the free-tier rate limit from 1,000 to 100 requests per day. Agents running background research now hit `HTTP 429` mid-workflow.',
    impactOnAgents: 'Long-running research agents exhaust their daily quota within minutes and fail silently when retry logic is absent, leaving reports incomplete.',
    mitigationSteps: [
      'Check `X-RateLimit-Remaining` before each call.',
      'Queue search requests with exponential backoff on `429`.',
      'Cache search results per query for 24 hours to avoid duplicate calls.'
    ],
    retryRules: 'Honor `Retry-After` on `429`; back off exponentially with jitter; surface quota exhaustion to the user rather than failing silently.',
    beforeAfter: {
      before: { headers: { 'X-RateLimit-Limit': '1000', 'X-RateLimit-Remaining': '998' }, data: { results: [{ title: 'LLM tool use' }] } },
      after: { headers: { 'X-RateLimit-Limit': '100', 'X-RateLimit-Remaining': '0' }, status: 429, error: { message: 'Rate limit exceeded' } }
    }
  },
  {
    id: 'evt-006',
    toolName: 'Linear',
    slug: 'linear',
    type: 'API',
    category: 'Issue Tracking',
    status: 'Healthy',
    severity: 'Low',
    lastChecked: '2026-12-18T08:00:00Z',
    changeType: 'No schema change detected',
    summary: 'Linear’s GraphQL API returned the expected schema for `Issue`, `priorityLevel`, and `Team` types. No drift detected since the last check.',
    impactOnAgents: 'Ticket-triage agents can continue reading `issue.priorityLevel` without code changes; no silent failures expected.',
    mitigationSteps: [
      'Continue using `issue.priorityLevel` (not the deprecated `issue.priority`).',
      'Re-validate on the next scheduled check cycle.'
    ],
    retryRules: 'Standard idempotent GraphQL retry policy applies; no special rules.',
    beforeAfter: null
  },
  {
    id: 'evt-007',
    toolName: 'Slack',
    slug: 'slack',
    type: 'MCP',
    category: 'Collaboration',
    status: 'Drift',
    severity: 'High',
    lastChecked: '2026-12-13T13:10:00Z',
    changeType: 'MCP tool rename',
    summary: 'The Slack MCP server renamed `slack.post_message` to `slack.chat_postMessage`. Agent tool-calling schemas cached at deploy time still reference the old name.',
    impactOnAgents: 'Agents attempting to post notifications receive `Unknown tool` errors and silently drop messages, breaking alert delivery to on-call channels.',
    mitigationSteps: [
      'Refresh MCP `tools/list` definitions at agent startup, not only at deploy time.',
      'Wrap tool calls in try/catch and fall back to a direct Slack REST call.',
      'Monitor `tools/list` changes and alert on drift.'
    ],
    retryRules: 'On `Unknown tool`, re-fetch `tools/list` once and retry with the corrected name; alert if the name keeps changing.',
    beforeAfter: {
      before: { tools: [{ name: 'slack.post_message', description: 'Post a message to a channel' }] },
      after: { tools: [{ name: 'slack.chat_postMessage', description: 'Post a message to a channel' }] }
    }
  },
  {
    id: 'evt-008',
    toolName: 'Supabase',
    slug: 'supabase',
    type: 'API',
    category: 'Database',
    status: 'Drift',
    severity: 'Medium',
    lastChecked: '2026-12-12T17:45:00Z',
    changeType: 'Auth header update',
    summary: 'Supabase deprecated the `apikey` header in favor of `Authorization: Bearer <anon-key>`. Requests carrying only `apikey` now return `401 Unauthorized`.',
    impactOnAgents: 'Database-read agents using legacy header authentication fail silently, leaving dashboards and agent context stale.',
    mitigationSteps: [
      'Switch to the `Authorization: Bearer` header.',
      'Rotate service-role keys through a secrets manager.',
      'Assert `200` responses before inserting data into agent context.'
    ],
    retryRules: 'Do not retry `401` automatically; rotate credentials and re-test before resuming reads.',
    beforeAfter: {
      before: { headers: { apikey: 'sb_publishable_xyz' }, status: 200 },
      after: { headers: { Authorization: 'Bearer sb_publishable_xyz' }, status: 200 }
    }
  },
  {
    id: 'evt-009',
    toolName: 'GitHub',
    slug: 'github',
    type: 'CLI',
    category: 'Source Control',
    status: 'Breaking',
    severity: 'High',
    lastChecked: '2026-12-11T10:30:00Z',
    changeType: 'CLI command change',
    summary: '`gh api` now defaults to pretty-printed JSON and the `--jq` flag behavior changed for nested fields. Scripts parsing raw output break.',
    impactOnAgents: 'CLI-driven agents that parse `gh api` output for PR metadata receive formatted text instead of JSON, fail `JSON.parse`, and halt CI workflows.',
    mitigationSteps: [
      'Use `gh api --jq` with explicit field selectors.',
      'Pin the `gh` version in agent Docker images.',
      'Validate parsed output against a JSON schema before acting.'
    ],
    retryRules: "Retry once with `--jq '.[]'` if output is not valid JSON; alert on repeated parse failures.",
    beforeAfter: {
      before: { command: 'gh api repos/owner/repo/pulls', output: "[{\"number\":42,\"title\":\"Fix auth\"}]" },
      after: { command: 'gh api repos/owner/repo/pulls', output: '[\n  {\n    "number": 42,\n    "title": "Fix auth"\n  }\n]' }
    }
  },
  {
    id: 'evt-010',
    toolName: 'OpenAI',
    slug: 'openai',
    type: 'API',
    category: 'LLM',
    status: 'Breaking',
    severity: 'Critical',
    lastChecked: '2026-12-10T07:20:00Z',
    changeType: 'Response shape drift',
    summary: 'OpenAI deprecated `choices[].message.function_call` in favor of `choices[].message.tool_calls`. Agents reading `.function_call` receive `undefined`.',
    impactOnAgents: 'Function-calling agents silently stop executing tools and return plain text instead of structured actions, collapsing multi-step workflows to single-turn responses.',
    mitigationSteps: [
      'Read `tool_calls[].function.name` and `tool_calls[].function.arguments`.',
      'Add a response-shape assertion requiring `tool_calls` presence for tool-use turns.',
      'Pin the model version and test the tool-calling path in CI.'
    ],
    retryRules: 'If `tool_calls` is absent on a tool-choice=required turn, retry once with `tool_choice=required`; surface repeated failures to the user.',
    beforeAfter: {
      before: { choices: [{ message: { role: 'assistant', function_call: { name: 'get_weather', arguments: '{}' } } }] },
      after: { choices: [{ message: { role: 'assistant', tool_calls: [{ type: 'function', function: { name: 'get_weather', arguments: '{}' } }] } }] }
    }
  },
  {
    id: 'evt-011',
    toolName: 'SendGrid',
    slug: 'sendgrid',
    type: 'API',
    category: 'Email',
    status: 'Healthy',
    severity: 'Low',
    lastChecked: '2026-12-18T06:00:00Z',
    changeType: 'No schema change detected',
    summary: 'SendGrid’s `/mail/send` endpoint responded with the expected schema and rate-limit headers. Transactional email delivery remains stable.',
    impactOnAgents: 'Notification agents sending account-verification and welcome emails can rely on current rate limits; no code changes required.',
    mitigationSteps: [
      'Continue respecting `X-RateLimit-Remaining` and `Retry-After`.',
      'Re-validate on the next scheduled check cycle.'
    ],
    retryRules: 'Standard exponential backoff with jitter on `429`; no special rules.',
    beforeAfter: null
  },
  {
    id: 'evt-012',
    toolName: 'AWS',
    slug: 'aws',
    type: 'CLI',
    category: 'Cloud Infrastructure',
    status: 'Drift',
    severity: 'Medium',
    lastChecked: '2026-12-09T14:10:00Z',
    changeType: 'CLI command change',
    summary: '`aws s3api list-objects-v2` now paginates using a new `ContinuationToken` encoding. Scripts reusing the old token format receive `InvalidToken` errors.',
    impactOnAgents: 'Infrastructure agents enumerating bucket objects silently stop after the first page, missing files and reporting incomplete state to orchestrators.',
    mitigationSteps: [
      'Pass `ContinuationToken` exactly as returned — do not transform or truncate it.',
      'Loop until `IsTruncated` is `false`.',
      'Validate the S3 API response shape before feeding object lists to agents.'
    ],
    retryRules: 'On `InvalidToken`, restart pagination from page 1 and alert; do not retry the stale token.',
    beforeAfter: {
      before: { command: 'aws s3api list-objects-v2 --bucket data --continuation-token OLD_FORMAT', IsTruncated: true },
      after: { command: 'aws s3api list-objects-v2 --bucket data --continuation-token NEW_ENCODED_TOKEN', IsTruncated: false }
    }
  },
  {
    id: 'evt-013',
    toolName: 'Stripe',
    slug: 'stripe-cli',
    type: 'CLI',
    category: 'Payments',
    status: 'Drift',
    severity: 'Low',
    lastChecked: '2026-12-08T19:55:00Z',
    changeType: 'Pagination cursor change',
    summary: '`stripe customers list --starting-after` now expects a URL-safe cursor instead of the raw customer ID. Old scripts passing the ID directly receive empty pages.',
    impactOnAgents: 'Billing agents reconciling customer lists miss records, producing incorrect dunning and revenue figures.',
    mitigationSteps: [
      'Use `--limit` with `--starting-after` set to the previous page’s last `data[].id`.',
      'Do not transform or truncate the cursor.',
      'Assert each page returns the expected record count.'
    ],
    retryRules: 'If a page returns zero records but more are expected, re-fetch with `--starting-after` from the last known ID.',
    beforeAfter: {
      before: { command: 'stripe customers list --starting-after cus_123', data: [{ id: 'cus_123' }] },
      after: { command: 'stripe customers list --starting-after eyJpZCI6ImN1c18xMjMifQ', data: [{ id: 'cus_123' }] }
    }
  },
  {
    id: 'evt-014',
    toolName: 'Discord',
    slug: 'discord',
    type: 'API',
    category: 'Collaboration',
    status: 'Drift',
    severity: 'Low',
    lastChecked: '2026-12-07T12:00:00Z',
    changeType: 'Field deprecation',
    summary: 'Discord deprecated `guild.members[].nick` in favor of `guild.members[].member.nick`. Agents flattening member lists lose nickname data.',
    impactOnAgents: 'Community-moderation agents addressing users by nickname fall back to usernames, reducing personalization and user trust.',
    mitigationSteps: [
      'Read `member.nick` with a fallback to the legacy `nick` field.',
      'Flatten nested member objects before caching in agent memory.',
      'Add unit tests for the member-list response shape.'
    ],
    retryRules: 'No retry; update the member-list parser and re-sync the cache.',
    beforeAfter: {
      before: { members: [{ user: { username: 'ada' }, nick: 'AdaL' }] },
      after: { members: [{ user: { username: 'ada' }, member: { nick: 'AdaL' } }] }
    }
  }
];
