#!/usr/bin/env node
import { pathToFileURL } from "node:url";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { ArtifactLoadError, loadArtifactStore } from "./artifacts/artifact-loader.js";
import type { ArtifactStore } from "./artifacts/artifact-types.js";
import { loadConfig, SAMPLE_ARTIFACTS_DIR, type ServerConfig } from "./config.js";
import { logger } from "./telemetry/logger.js";
import { registerExplainArchitectureComponent } from "./tools/explain-architecture-component.js";
import { registerGetSymbolEvidence } from "./tools/get-symbol-evidence.js";
import { registerListAvailableArtifacts } from "./tools/list-available-artifacts.js";
import { registerSearchCodebaseContext } from "./tools/search-codebase-context.js";
import { registerValidateClaimAgainstSources } from "./tools/validate-claim-against-sources.js";

/**
 * Build a fully wired MCP server. Exported separately from main() so tests
 * can connect it to an in-memory transport.
 */
export function createServer(config: ServerConfig, store: ArtifactStore): McpServer {
  const server = new McpServer({ name: config.serverName, version: config.serverVersion });

  registerListAvailableArtifacts(server, store);
  registerSearchCodebaseContext(server, store, config);
  registerGetSymbolEvidence(server, store);
  registerExplainArchitectureComponent(server, store);
  registerValidateClaimAgainstSources(server, store, config);

  return server;
}

/**
 * Load the configured artifacts, falling back to the bundled samples when
 * the configured directory cannot be loaded. The fallback keeps zero-config
 * startup working; the warning makes the substitution visible.
 */
export function loadStoreWithFallback(config: ServerConfig): ArtifactStore {
  try {
    return loadArtifactStore(config.artifactsDir, { sourceRoot: config.sourceRoot });
  } catch (error) {
    if (!(error instanceof ArtifactLoadError) || config.artifactsDir === SAMPLE_ARTIFACTS_DIR) {
      throw error;
    }
    logger.warn("artifacts_fallback_to_samples", {
      artifacts_dir: config.artifactsDir,
      failure_reason: error.message,
    });
    return loadArtifactStore(SAMPLE_ARTIFACTS_DIR);
  }
}

async function main(): Promise<void> {
  const config = loadConfig();
  const store = loadStoreWithFallback(config);
  const server = createServer(config, store);

  await server.connect(new StdioServerTransport());
  logger.info("server_started", {
    name: config.serverName,
    version: config.serverVersion,
    artifacts_dir: store.dir,
    repository_name: store.manifest.repository.name,
    contextEntries: store.entries.length,
  });
}

const invokedDirectly =
  process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href;

if (invokedDirectly) {
  main().catch((error: unknown) => {
    logger.error("server_failed", { failure_reason: (error as Error).message });
    process.exit(1);
  });
}
