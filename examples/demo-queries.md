# Demo queries

Copy-paste tool calls for every tool, with the outputs they produce against
the bundled sample artifacts. The samples are real Open Mind output, generated
from Open Mind's fixture repository (`fixtures/sample-repo`, a tiny
order-processing service).

Three ways to run them:

- `npm run demo` — runs all of the calls below in one go, offline.
- `npx @modelcontextprotocol/inspector node dist/server.js` — interactive UI.
- Add the server to an MCP client (Claude Code / Claude Desktop) and ask the
  agent to use the tools.

Outputs below are trimmed (`...`) where arrays are long; field names and
values are otherwise exactly what the server returns.

---

## 1. list_available_artifacts

```json
{}
```

```json
{
  "status": "ok",
  "artifacts": [
    { "type": "glossary", "file": "glossary.json", "entryCount": 10 },
    { "type": "architecture", "file": "architecture.json", "entryCount": 4 },
    { "type": "flows", "file": "flows.json", "entryCount": 2 },
    { "type": "source-index", "file": "source-index.json", "entryCount": 12 }
  ],
  "repository": { "name": "sample-repo", "commit": null }
}
```

## 2. search_codebase_context

```json
{ "query": "payment retry backoff" }
```

```json
{
  "status": "ok",
  "query": "payment retry backoff",
  "results": [
    {
      "type": "glossary",
      "name": "RetryPolicy",
      "description": "The exponential backoff schedule for failed event deliveries: attempts wait 1s, 4s, 16s, 64s, then 256s before the event is parked in the dead letter queue (DLQ).",
      "evidence": [
        {
          "file": "docs/GLOSSARY.md",
          "line": 11,
          "snippet": "- **RetryPolicy**: The exponential backoff schedule for failed event deliveries: ..."
        }
      ],
      "confidence": "high"
    },
    "..."
  ]
}
```

A query nothing in the artifacts covers returns `"status": "no_results"` with
an empty `results` array — never invented matches.

## 3. get_symbol_evidence

```json
{ "symbol": "RetryPolicy" }
```

```json
{
  "status": "supported",
  "symbol": "RetryPolicy",
  "evidence": [
    {
      "file": "docs/GLOSSARY.md",
      "line": 11,
      "snippet": "- **RetryPolicy**: The exponential backoff schedule for failed event deliveries: ..."
    }
  ],
  "confidence": "high"
}
```

An unknown symbol is an honest miss:

```json
{ "symbol": "QuantumFluxCapacitor" }
```

```json
{
  "status": "insufficient_evidence",
  "symbol": "QuantumFluxCapacitor",
  "evidence": [],
  "confidence": "low"
}
```

## 4. explain_architecture_component

```json
{ "component": "src/events" }
```

```json
{
  "status": "supported",
  "component": "src/events",
  "answer": "Directory module 'src/events' with 4 file(s), 71 line(s) of TypeScript, and 8 extracted definition(s).",
  "responsibilities": [
    "Defines parkInDeadLetterQueue (function) in src/events/dead-letter-queue.ts",
    "Defines EventPublisher (class) in src/events/event-publisher.ts",
    "..."
  ],
  "evidence": [
    {
      "file": "src/events/dead-letter-queue.ts",
      "line": 11,
      "snippet": "export function parkInDeadLetterQueue(event: OrderCreatedEvent): void {"
    }
  ],
  "confidence": "medium"
}
```

An unknown component returns `"status": "insufficient_evidence"` and names the
components the artifacts DO describe, so the agent can re-ask precisely.

## 5. validate_claim_against_sources

A claim the sources support:

```json
{ "claim": "The EventPublisher retries failed deliveries and parks exhausted events in the dead letter queue." }
```

```json
{
  "status": "supported",
  "claim": "The EventPublisher retries failed deliveries and parks exhausted events in the dead letter queue.",
  "matchedTerms": ["EventPublisher", "retries", "failed", "deliveries", "parks", "exhausted", "events", "dead", "letter", "queue"],
  "evidence": [
    {
      "file": "docs/GLOSSARY.md",
      "line": 8,
      "snippet": "- **EventPublisher**: Delivers domain events to subscribers with at-least-once semantics; ..."
    },
    "..."
  ],
  "reason": "10 of 10 claim terms appear in artifacts describing EventPublisher, RetryPolicy, parkInDeadLetterQueue. See the cited file:line evidence.",
  "confidence": "high"
}
```

A claim about a known entity but unknown behavior:

```json
{ "claim": "The PaymentGateway writes cardholder data to Postgres." }
```

```json
{
  "status": "unsupported",
  "claim": "The PaymentGateway writes cardholder data to Postgres.",
  "matchedTerms": ["PaymentGateway"],
  "evidence": [],
  "reason": "The artifacts describe PaymentGateway but never mention: writes, cardholder, data, Postgres. The loaded sources do not support this claim.",
  "confidence": "medium"
}
```

A claim entirely outside the sources:

```json
{ "claim": "The deployment pipeline signs container images with cosign." }
```

```json
{
  "status": "insufficient_evidence",
  "claim": "The deployment pipeline signs container images with cosign.",
  "matchedTerms": [],
  "evidence": [],
  "reason": "No loaded artifact mentions any entity from this claim, so the sources can neither confirm nor refute it.",
  "confidence": "low"
}
```
