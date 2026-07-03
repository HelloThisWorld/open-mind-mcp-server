/**
 * Offline demo: runs every tool in-process against the bundled sample
 * artifacts and prints the structured JSON each tool would return over MCP.
 *
 * Run with: npm run demo
 */
import { loadArtifacts } from "./artifacts/artifact-loader.js";
import { loadConfig } from "./config.js";
import { explainArchitectureComponent } from "./tools/explain-architecture-component.js";
import { getSymbolEvidence } from "./tools/get-symbol-evidence.js";
import { listAvailableArtifacts } from "./tools/list-available-artifacts.js";
import { searchCodebaseContext } from "./tools/search-codebase-context.js";
import { validateClaimAgainstSources } from "./tools/validate-claim-against-sources.js";

const config = loadConfig();
const store = loadArtifacts(config.artifactsDir);

function section(call: string, payload: unknown): void {
  console.log(`\n=== ${call} ===`);
  console.log(JSON.stringify(payload, null, 2));
}

console.log("open-mind-mcp-server demo — sample tool outputs");
console.log(`Artifacts loaded from: ${store.source}`);

section("list_available_artifacts {}", listAvailableArtifacts(store));

section(
  'search_codebase_context { "query": "idempotency duplicate orders" }',
  searchCodebaseContext(store, config, { query: "idempotency duplicate orders" }),
);

section('get_symbol_evidence { "symbol": "RetryPolicy" }', getSymbolEvidence(store, "RetryPolicy"));

section(
  'explain_architecture_component { "component": "WebhookDispatcher" }',
  explainArchitectureComponent(store, "WebhookDispatcher"),
);

section(
  'validate_claim_against_sources { "claim": "The WebhookDispatcher retries failed deliveries with exponential backoff." }',
  validateClaimAgainstSources(
    store,
    config,
    "The WebhookDispatcher retries failed deliveries with exponential backoff.",
  ),
);

section(
  'validate_claim_against_sources { "claim": "The PaymentGateway writes card numbers to Postgres." }',
  validateClaimAgainstSources(store, config, "The PaymentGateway writes card numbers to Postgres."),
);

section(
  'validate_claim_against_sources { "claim": "The deployment pipeline signs container images with cosign." }',
  validateClaimAgainstSources(
    store,
    config,
    "The deployment pipeline signs container images with cosign.",
  ),
);
