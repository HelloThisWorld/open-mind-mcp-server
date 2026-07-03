import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ArtifactStore } from "../artifacts/artifact-types.js";
import { logger } from "../telemetry/logger.js";

/**
 * Every tool returns the same payload twice, as required for broad MCP
 * client compatibility:
 *  - structuredContent: machine-readable JSON for agents
 *  - content[0].text:   the same JSON serialized for text-only clients
 */
export function jsonToolResult<T extends object>(payload: T): {
  content: Array<{ type: "text"; text: string }>;
  structuredContent: Record<string, unknown>;
} {
  return {
    content: [{ type: "text", text: JSON.stringify(payload, null, 2) }],
    structuredContent: payload as unknown as Record<string, unknown>,
  };
}

/** Evidence as it appears in tool outputs (mirrors artifact evidence). */
export const EvidenceOutputSchema = z.object({
  file: z.string(),
  line: z.number().int(),
  snippet: z.string(),
});

/** Confidence as it appears in tool outputs. */
export const ConfidenceOutputSchema = z.enum(["high", "medium", "low"]);

export interface ToolMeta {
  title: string;
  description: string;
  inputSchema: Record<string, z.ZodType>;
  outputSchema: Record<string, z.ZodType>;
}

/**
 * Register a tool whose handler returns a plain JSON payload with a `status`
 * field. Wraps the handler with structured telemetry: every invocation logs
 * tool_name, artifacts_dir, repository_name, status, and failure_reason.
 */
export function registerJsonTool<Args, Result extends { status: string }>(
  server: McpServer,
  store: ArtifactStore,
  name: string,
  meta: ToolMeta,
  handler: (args: Args) => Result,
): void {
  server.registerTool(name, meta, async (args: unknown) => {
    const context = {
      tool_name: name,
      artifacts_dir: store.dir,
      repository_name: store.manifest.repository.name,
    };
    try {
      const payload = handler(args as Args);
      logger.info("tool_call", { ...context, status: payload.status });
      return jsonToolResult(payload);
    } catch (error) {
      logger.error("tool_call", {
        ...context,
        status: "error",
        failure_reason: (error as Error).message,
      });
      throw error;
    }
  });
}
