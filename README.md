# open-mind-mcp-server

**An MCP server that gives AI agents verification-first, source-traceable codebase context — every answer backed by `file:line` evidence, and claims the sources can't back are rejected, not improvised.**

![TypeScript](https://img.shields.io/badge/TypeScript-5.x-3178C6?logo=typescript&logoColor=white)
![MCP](https://img.shields.io/badge/MCP-official%20TypeScript%20SDK-6E56CF)
![Node](https://img.shields.io/badge/Node-%E2%89%A518.17-339933?logo=node.js&logoColor=white)
![Tests](https://img.shields.io/badge/tests-40%20passing-brightgreen)
![License](https://img.shields.io/badge/license-MIT-blue)

```
Agent: validate_claim_against_sources
       { "claim": "The PaymentGateway writes card numbers to Postgres." }

Server: { "verdict": "unsupported",
          "reasoning": "The artifacts describe PaymentGateway but never mention:
                        writes, card, numbers, Postgres. ..." }
```

No API keys. No network. `npm install && npm run demo` and you'll see all five tools answer — and refuse to answer — from bundled sample artifacts.

---

## Why AI agents need source-traceable context

LLM agents working on codebases fail in a predictable way: they answer fluently whether or not they actually know. An agent that "remembers" a retry policy that doesn't exist will confidently build on it, and the error surfaces three steps later as broken code or a wrong architectural decision.

[Open Mind](#how-it-connects-open-mind-to-mcp-agents) attacks this at the source: it generates **deterministic knowledge artifacts** from codebases — glossaries, architecture summaries, flow maps — where every statement carries `file:line` evidence with a verbatim snippet and a confidence score.

This server makes those artifacts usable by agents, with the same discipline enforced at the tool boundary:

- **Evidence over fluency.** Every factual output cites `file:line` evidence. Explanations are served verbatim from artifacts, never generated.
- **Refusal is a feature.** Claims the sources can't back return `unsupported` or `insufficient_evidence` — with the missing terms named, so the agent knows *what* it couldn't verify.
- **Machine-readable everything.** All tool outputs are structured JSON with declared MCP output schemas, designed for agent consumption, not just human reading.

## How it connects Open Mind to MCP agents

Open Mind is an LLM-powered code intelligence tool that turns codebases into source-traceable knowledge artifacts. This repository is the bridge between those artifacts and any [Model Context Protocol](https://modelcontextprotocol.io) client — Claude Code, Claude Desktop, or a custom agent loop.

```
┌─────────────┐
│  Open Mind  │  LLM-powered code intelligence
└──────┬──────┘
       │  deterministic artifacts with file:line evidence
       │  (glossary.json, architecture.json, flow-maps.json)
       ▼
┌──────────────────────┐
│ open-mind-mcp-server │  ◀── this repository
└──────┬───────────────┘
       │  five MCP tools over stdio, structured JSON in/out
       ▼
┌────────────────────────────────┐
│ AI agents                      │
│ (Claude Code, Claude Desktop,  │
│  any MCP-compatible client)    │
└──────┬─────────────────────────┘
       │  cited, verifiable answers
       ▼
┌───────────────────────────────────┐
│ agent-skill-verification-template │
│ downstream skill outputs checked  │
│ against the same source evidence  │
└───────────────────────────────────┘
```

The server loads artifact JSON files at startup, validates them twice (structural schema + citation policy — no artifact is served unless every entry carries a usable relative-path `file:line` citation), builds a normalized search index, and exposes five tools.

## Tools

| Tool | Input | Output |
|---|---|---|
| `list_available_artifacts` | — | Loaded artifacts with type, source repo, and entry counts |
| `search_codebase_context` | `query` | Ranked context entries, each with `file:line` evidence |
| `get_symbol_evidence` | `symbol` | Evidence records: file path, line range, snippet, confidence — or `found: false` with suggestions |
| `explain_architecture_component` | `component` | Verbatim artifact-grounded explanation with responsibilities, dependencies, related flows, evidence |
| `validate_claim_against_sources` | `claim` | `supported` \| `unsupported` \| `insufficient_evidence`, with citations when supported |

## Sample inputs and outputs

Real output from `npm run demo` (trimmed). More in [examples/demo-queries.md](examples/demo-queries.md).

**Looking up a symbol** — `get_symbol_evidence { "symbol": "RetryPolicy" }`:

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
          "snippet": "export const RETRY_DELAYS_MS = [1_000, 4_000, 16_000, 64_000, 256_000];",
          "confidence": 0.92
        }
      ]
    }
  ],
  "suggestions": []
}
```

**A claim the sources support** — `validate_claim_against_sources { "claim": "The WebhookDispatcher retries failed deliveries with exponential backoff." }`:

```json
{
  "verdict": "supported",
  "termCoverage": 1,
  "relatedEntries": ["webhook_delivery_flow", "WebhookDispatcher", "RetryPolicy"],
  "evidence": [
    {
      "filePath": "src/webhooks/webhook-dispatcher.ts",
      "startLine": 18,
      "endLine": 25,
      "snippet": "const delay = RETRY_DELAYS_MS[attempt];\nif (delay === undefined) {\n  return deadLetter.park(event);\n}",
      "confidence": 0.94,
      "citedFor": "WebhookDispatcher"
    }
  ],
  "reasoning": "6 of 6 claim terms appear in artifacts describing webhook_delivery_flow, WebhookDispatcher, RetryPolicy. See the cited file:line evidence."
}
```

**A claim they don't** — `validate_claim_against_sources { "claim": "The PaymentGateway writes card numbers to Postgres." }`:

```json
{
  "verdict": "unsupported",
  "termCoverage": 0.2,
  "matchedTerms": ["PaymentGateway"],
  "missingTerms": ["writes", "card", "numbers", "Postgres"],
  "evidence": [],
  "reasoning": "The artifacts describe PaymentGateway but never mention: writes, card, numbers, Postgres. The loaded sources do not support this claim."
}
```

**A claim outside the sources entirely** returns `"verdict": "insufficient_evidence"` — the server distinguishes *"the sources contradict-or-omit this"* from *"the sources don't cover this subject at all."*

## Quickstart

```bash
git clone <this-repo>
cd open-mind-mcp-server
npm install
npm run build     # compile TypeScript to dist/
npm test          # 40 tests incl. an in-memory MCP client round-trip
npm run demo      # run all five tools offline against the sample artifacts
```

### Use it from Claude Code

```bash
claude mcp add open-mind -- node /absolute/path/to/open-mind-mcp-server/dist/server.js
```

### Use it from Claude Desktop (or any MCP client)

```json
{
  "mcpServers": {
    "open-mind": {
      "command": "node",
      "args": ["/absolute/path/to/open-mind-mcp-server/dist/server.js"]
    }
  }
}
```

### Inspect it interactively

```bash
npx @modelcontextprotocol/inspector node dist/server.js
```

### Point it at your own artifacts

By default the server loads the bundled samples from `examples/sample-open-mind-artifacts/`. To serve real Open Mind output, set:

| Environment variable | Default | Meaning |
|---|---|---|
| `OPEN_MIND_ARTIFACTS_DIR` | bundled samples | Directory scanned for `*.json` artifacts |
| `OPEN_MIND_MAX_RESULTS` | `5` | Default result cap for `search_codebase_context` |
| `LOG_LEVEL` | `info` | `debug` \| `info` \| `warn` \| `error` (JSON logs on stderr) |

Artifacts that fail schema validation or citation policy (absolute paths, missing snippets, bad line ranges, out-of-range confidence) are rejected at load time with structured warnings — the server never serves uncited statements.

## Design principles

1. **Evidence over fluency.** Tools return artifact content and citations; they never compose new prose about the codebase.
2. **File:line citations for factual claims.** `Evidence = { filePath, startLine, endLine?, snippet, confidence }`, enforced by a dedicated citation validator at load time.
3. **Unsupported means unsupported.** The claim validator returns three honest verdicts and never returns `supported` without attached evidence (there's a test for exactly that).
4. **Don't invent architecture.** Unknown components return `found: false` plus the list of components the artifacts *do* describe.
5. **Structured and machine-readable.** Every tool declares an MCP output schema and returns `structuredContent` alongside a JSON text block for text-only clients.

## Project structure

```
src/
├── server.ts                        # MCP wiring (stdio transport, tool registration)
├── config.ts                        # env-driven config, offline defaults
├── artifacts/
│   ├── artifact-types.ts            # zod schemas: evidence, glossary, architecture, flow maps
│   ├── artifact-loader.ts           # load + validate artifacts, build the search index
│   └── sample-artifacts.ts          # embedded fallback copies of the demo artifacts
├── tools/                           # one file per MCP tool (pure logic + registration)
├── validation/
│   ├── citation-validator.ts        # citation policy: relative paths, sane line ranges, ...
│   └── claim-validator.ts           # deterministic supported/unsupported/insufficient logic
└── telemetry/logger.ts              # JSON logs to stderr (stdout belongs to MCP)
examples/
├── sample-open-mind-artifacts/      # the demo artifact JSON files
└── demo-queries.md                  # copy-paste tool calls with expected outputs
tests/                               # vitest: loader, citation policy, tools, MCP round-trip
```

## Limitations (what's demo-level)

Honest scope notes — this is a credible MVP, not a production verification system:

- **The sample artifacts are fictional.** They describe `acme-orders`, an invented order-processing service, and were hand-written in Open Mind's output format. They demonstrate the contract, not a real analysis.
- **Claim validation is lexical, not semantic.** Verdicts come from deterministic term-coverage scoring against candidate entries. It cannot detect negation ("never retries" vs "retries") or paraphrase; a real deployment would layer NLI/entailment checking behind the same tool contract.
- **Search is keyword scoring, not embeddings.** Deliberate for the demo: deterministic, offline, zero dependencies.
- **Citations are validated for shape, not existence.** The server checks citation structure and policy; it does not open the cited files (the analyzed repo isn't present at serve time).

## Roadmap

- [ ] `verify_citation` tool: re-read cited files at serve time and diff snippets against the current working tree
- [ ] Embedding-based retrieval behind the same tool contract (optional, local models only)
- [ ] Entailment-based claim checking with the lexical validator as a fast pre-filter
- [ ] Artifact freshness metadata: flag evidence whose source files changed since generation
- [ ] MCP resources exposing raw artifacts alongside the tools

## Development

```bash
npm run dev    # run the server from source (tsx, stdio)
npm test       # vitest
npm run build  # tsc → dist/
```

CI runs install → build → test → demo on Node 20 and 22 ([.github/workflows/ci.yml](.github/workflows/ci.yml)).

## License

[MIT](LICENSE)
