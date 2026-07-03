import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { nameTokens, tokenize } from "../artifacts/artifact-loader.js";
import type {
  ArchitectureComponent,
  ArtifactStore,
  Evidence,
} from "../artifacts/artifact-types.js";
import { EvidenceOutputSchema, jsonToolResult } from "./shared.js";

export interface ExplainComponentResult {
  component: string;
  found: boolean;
  artifactId?: string;
  /** Explanation taken verbatim from the artifact — never generated here. */
  explanation?: string;
  responsibilities?: string[];
  dependsOn?: string[];
  evidence?: Evidence[];
  /** Flows (from flow_map artifacts) that mention this component. */
  relatedFlows?: string[];
  availableComponents?: string[];
  note: string;
}

const GROUNDED_NOTE =
  "Every statement above comes verbatim from Open Mind artifacts and is backed by the cited file:line evidence. Nothing is inferred beyond the sources.";

function findComponent(
  store: ArtifactStore,
  name: string,
): { artifactId: string; component: ArchitectureComponent } | undefined {
  const normalized = name.trim().toLowerCase();
  const requestTokens = [...new Set(tokenize(name))];

  for (const artifact of store.artifacts) {
    if (artifact.type !== "architecture") {
      continue;
    }
    for (const component of artifact.components) {
      const exact = component.name.toLowerCase() === normalized;
      const tokens = nameTokens(component.name);
      const tokenMatch =
        requestTokens.length > 0 && requestTokens.every((token) => tokens.has(token));
      if (exact || tokenMatch) {
        return { artifactId: artifact.id, component };
      }
    }
  }
  return undefined;
}

function relatedFlows(store: ArtifactStore, componentName: string): string[] {
  const needle = componentName.toLowerCase();
  return store.entries
    .filter((entry) => entry.kind === "flow" && entry.text.toLowerCase().includes(needle))
    .map((entry) => entry.name);
}

export function explainArchitectureComponent(
  store: ArtifactStore,
  componentName: string,
): ExplainComponentResult {
  const found = findComponent(store, componentName);

  if (!found) {
    const availableComponents = store.artifacts
      .filter((artifact) => artifact.type === "architecture")
      .flatMap((artifact) => artifact.components.map((component) => component.name));
    return {
      component: componentName,
      found: false,
      availableComponents,
      note: "This component is not described by the loaded artifacts. No explanation is generated without source evidence.",
    };
  }

  return {
    component: found.component.name,
    found: true,
    artifactId: found.artifactId,
    explanation: found.component.summary,
    responsibilities: found.component.responsibilities,
    dependsOn: found.component.dependsOn,
    evidence: found.component.evidence,
    relatedFlows: relatedFlows(store, found.component.name),
    note: GROUNDED_NOTE,
  };
}

const outputSchema = {
  component: z.string(),
  found: z.boolean(),
  artifactId: z.string().optional(),
  explanation: z.string().optional(),
  responsibilities: z.array(z.string()).optional(),
  dependsOn: z.array(z.string()).optional(),
  evidence: z.array(EvidenceOutputSchema).optional(),
  relatedFlows: z.array(z.string()).optional(),
  availableComponents: z.array(z.string()).optional(),
  note: z.string(),
};

export function registerExplainArchitectureComponent(
  server: McpServer,
  store: ArtifactStore,
): void {
  server.registerTool(
    "explain_architecture_component",
    {
      title: "Explain an architecture component",
      description:
        "Explain a named architecture component using only source-traceable Open Mind artifacts: summary, responsibilities, dependencies, related flows, and file:line evidence. Returns found=false plus the list of known components when the name is not covered.",
      inputSchema: {
        component: z
          .string()
          .min(1)
          .describe("Component name, e.g. 'WebhookDispatcher' or 'order queue'"),
      },
      outputSchema,
    },
    async ({ component }) => jsonToolResult(explainArchitectureComponent(store, component)),
  );
}
