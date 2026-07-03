import { fileURLToPath } from "node:url";

/** Runtime configuration. Everything works offline with built-in defaults. */
export interface ServerConfig {
  serverName: string;
  serverVersion: string;
  /** Directory scanned for *.json Open Mind artifacts. */
  artifactsDir: string;
  /** Maximum results returned by search_codebase_context. */
  maxSearchResults: number;
  /** Claim-term coverage at or above which a claim is "supported". */
  supportThreshold: number;
  /** Coverage below which a claim about a known entity is "unsupported". */
  relevanceThreshold: number;
}

/**
 * The bundled demo artifacts. Resolved relative to this module so the
 * default works from both src/ (tsx) and dist/ (compiled) layouts.
 */
export const DEFAULT_ARTIFACTS_DIR = fileURLToPath(
  new URL("../examples/sample-open-mind-artifacts", import.meta.url),
);

export function loadConfig(env: NodeJS.ProcessEnv = process.env): ServerConfig {
  return {
    serverName: "open-mind-mcp-server",
    serverVersion: "0.1.0",
    artifactsDir: env.OPEN_MIND_ARTIFACTS_DIR ?? DEFAULT_ARTIFACTS_DIR,
    maxSearchResults: parsePositiveInt(env.OPEN_MIND_MAX_RESULTS, 5),
    supportThreshold: 0.7,
    relevanceThreshold: 0.35,
  };
}

function parsePositiveInt(raw: string | undefined, fallback: number): number {
  if (raw === undefined) {
    return fallback;
  }
  const value = Number.parseInt(raw, 10);
  return Number.isInteger(value) && value > 0 ? value : fallback;
}
