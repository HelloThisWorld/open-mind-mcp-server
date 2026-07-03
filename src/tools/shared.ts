import { z } from "zod";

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
  filePath: z.string(),
  startLine: z.number().int(),
  endLine: z.number().int().optional(),
  snippet: z.string(),
  confidence: z.number(),
});
