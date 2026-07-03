# Demo queries

Copy-paste tool calls for every tool, with the outputs they produce against
the bundled sample artifacts (fictional `acme-orders` service — see the
README's "Limitations" section).

Three ways to run them:

- `npm run demo` — runs all of the calls below in one go, offline.
- `npx @modelcontextprotocol/inspector node dist/server.js` — interactive UI.
- Add the server to an MCP client (Claude Code / Claude Desktop) and ask the
  agent to use the tools.

Outputs below are trimmed (`...`) where evidence arrays are long; field names
and values are otherwise exactly what the server returns.

---

## 1. list_available_artifacts

```json
{}
```

```json
{
  "source": ".../examples/sample-open-mind-artifacts",
  "artifactCount": 3,
  "artifacts": [
    {
      "id": "architecture-acme-orders",
      "type": "architecture",
      "title": "Architecture summary for acme-orders",
      "sourceRepo": "github.com/acme/acme-orders",
      "generatedAt": "2026-06-28T14:12:00Z",
      "generator": "open-mind@0.4.2 (demo output)",
      "entryCount": 5
    },
    { "id": "flow-maps-acme-orders", "type": "flow_map", "entryCount": 2, "...": "..." },
    { "id": "glossary-acme-orders", "type": "glossary", "entryCount": 4, "...": "..." }
  ]
}
```

## 2. search_codebase_context

```json
{ "query": "idempotency duplicate orders" }
```

```json
{
  "query": "idempotency duplicate orders",
  "resultCount": 5,
  "results": [
    {
      "name": "IdempotencyKey",
      "kind": "glossary_term",
      "artifactId": "glossary-acme-orders",
      "artifactType": "glossary",
      "summary": "A client-supplied unique key sent on order creation requests. The API stores the key together with the first response and replays that response for repeated submissions, preventing duplicate orders.",
      "score": 5,
      "matchedTerms": ["idempotency", "duplicate", "order"],
      "evidence": [
        {
          "filePath": "src/api/middleware/idempotency.ts",
          "startLine": 12,
          "endLine": 19,
          "snippet": "const key = req.header(\"Idempotency-Key\");\nif (key && (await keyStore.has(key))) {\n  return res.status(200).json(await keyStore.getResponse(key));\n}",
          "confidence": 0.95
        }
      ]
    },
    { "name": "order_checkout_flow", "kind": "flow", "score": 4, "...": "..." },
    { "name": "OrderApi", "kind": "architecture_component", "score": 4, "...": "..." }
  ]
}
```

A query with no coverage returns an empty, honest result:

```json
{ "query": "kubernetes ingress annotations" }
```

```json
{
  "query": "kubernetes ingress annotations",
  "resultCount": 0,
  "results": [],
  "note": "No matching context entries. Try terms from list_available_artifacts output."
}
```

## 3. get_symbol_evidence

```json
{ "symbol": "RetryPolicy" }
```

```json
{
  "symbol": "RetryPolicy",
  "found": true,
  "matchCount": 1,
  "matches": [
    {
      "name": "RetryPolicy",
      "kind": "glossary_term",
      "artifactId": "glossary-acme-orders",
      "evidence": [
        {
          "filePath": "src/webhooks/retry-policy.ts",
          "startLine": 6,
          "endLine": 11,
          "snippet": "export const RETRY_DELAYS_MS = [1_000, 4_000, 16_000, 64_000, 256_000];\nexport const MAX_ATTEMPTS = RETRY_DELAYS_MS.length;",
          "confidence": 0.92
        }
      ]
    }
  ],
  "suggestions": []
}
```

An unknown symbol is not guessed at — the server says so and points at near
misses:

```json
{ "symbol": "OrderService" }
```

```json
{
  "symbol": "OrderService",
  "found": false,
  "matchCount": 0,
  "matches": [],
  "suggestions": ["InventoryService", "order_checkout_flow", "OrderApi", "OrderLedger", "OrderQueue"]
}
```

## 4. explain_architecture_component

```json
{ "component": "WebhookDispatcher" }
```

```json
{
  "component": "WebhookDispatcher",
  "found": true,
  "artifactId": "architecture-acme-orders",
  "explanation": "Delivers order lifecycle events to subscriber endpoints and retries failed deliveries with exponential backoff as defined by the RetryPolicy. Exhausted events are parked in the dead-letter queue.",
  "responsibilities": [
    "Deliver order events to registered subscriber endpoints",
    "Apply the RetryPolicy backoff schedule to failed deliveries",
    "Park exhausted events in the dead-letter queue"
  ],
  "dependsOn": ["OrderQueue"],
  "evidence": [
    {
      "filePath": "src/webhooks/webhook-dispatcher.ts",
      "startLine": 18,
      "endLine": 25,
      "snippet": "const delay = RETRY_DELAYS_MS[attempt];\nif (delay === undefined) {\n  return deadLetter.park(event);\n}\nawait scheduler.enqueue(event, delay);",
      "confidence": 0.94
    }
  ],
  "relatedFlows": ["order_checkout_flow", "webhook_delivery_flow"],
  "note": "Every statement above comes verbatim from Open Mind artifacts and is backed by the cited file:line evidence. Nothing is inferred beyond the sources."
}
```

Unknown components are refused, with the known ones listed:

```json
{ "component": "BillingEngine" }
```

```json
{
  "component": "BillingEngine",
  "found": false,
  "availableComponents": ["OrderApi", "OrderQueue", "PaymentGateway", "WebhookDispatcher", "InventoryService"],
  "note": "This component is not described by the loaded artifacts. No explanation is generated without source evidence."
}
```

## 5. validate_claim_against_sources

### supported — the sources back the claim

```json
{ "claim": "The WebhookDispatcher retries failed deliveries with exponential backoff." }
```

```json
{
  "claim": "The WebhookDispatcher retries failed deliveries with exponential backoff.",
  "verdict": "supported",
  "termCoverage": 1,
  "matchedTerms": ["WebhookDispatcher", "retries", "failed", "deliveries", "exponential", "backoff"],
  "missingTerms": [],
  "relatedEntries": ["webhook_delivery_flow", "WebhookDispatcher", "RetryPolicy"],
  "evidence": [
    {
      "filePath": "src/webhooks/webhook-dispatcher.ts",
      "startLine": 18,
      "endLine": 25,
      "snippet": "const delay = RETRY_DELAYS_MS[attempt];\nif (delay === undefined) {\n  return deadLetter.park(event);\n}\nawait scheduler.enqueue(event, delay);",
      "confidence": 0.94,
      "citedFor": "WebhookDispatcher"
    },
    { "filePath": "src/webhooks/retry-policy.ts", "startLine": 6, "citedFor": "RetryPolicy", "...": "..." }
  ],
  "reasoning": "6 of 6 claim terms appear in artifacts describing webhook_delivery_flow, WebhookDispatcher, RetryPolicy. See the cited file:line evidence."
}
```

### unsupported — the sources cover the subject but not the claimed behavior

```json
{ "claim": "The PaymentGateway writes card numbers to Postgres." }
```

```json
{
  "claim": "The PaymentGateway writes card numbers to Postgres.",
  "verdict": "unsupported",
  "termCoverage": 0.2,
  "matchedTerms": ["PaymentGateway"],
  "missingTerms": ["writes", "card", "numbers", "Postgres"],
  "relatedEntries": ["PaymentGateway"],
  "evidence": [],
  "reasoning": "The artifacts describe PaymentGateway but never mention: writes, card, numbers, Postgres. The loaded sources do not support this claim."
}
```

### insufficient_evidence — the sources don't cover the subject at all

```json
{ "claim": "The deployment pipeline signs container images with cosign." }
```

```json
{
  "claim": "The deployment pipeline signs container images with cosign.",
  "verdict": "insufficient_evidence",
  "termCoverage": 0,
  "matchedTerms": [],
  "missingTerms": ["deployment", "pipeline", "signs", "container", "images", "cosign"],
  "relatedEntries": [],
  "evidence": [],
  "reasoning": "No loaded artifact mentions any entity from this claim, so the sources can neither confirm nor refute it."
}
```
