import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type {
  ArchitectureComponent,
  ArtifactStore,
  Confidence,
  Evidence,
} from "../artifacts/artifact-types.js";
import { ConfidenceOutputSchema, EvidenceOutputSchema, registerJsonTool } from "./shared.js";

export interface ExplainArchitectureComponentResult {
  status: "supported" | "insufficient_evidence";
  component: string;
  /** Served verbatim from the artifact — never generated here. */
  answer: string;
  responsibilities: string[];
  evidence: Evidence[];
  confidence: Confidence;
}

const MAX_KNOWN_COMPONENTS_LISTED = 10;

function findComponent(store: ArtifactStore, name: string): ArchitectureComponent | undefined {
  const normalized = name.trim().toLowerCase();
  return store.architecture.components.find(
    (component) => component.name.toLowerCase() === normalized,
  );
}

export function explainArchitectureComponent(
  store: ArtifactStore,
  componentName: string,
): ExplainArchitectureComponentResult {
  const component = findComponent(store, componentName);

  if (component === undefined) {
    // Honest miss. The answer names what the artifacts DO describe so the
    // agent can re-ask precisely — it never invents an explanation.
    const known = store.architecture.components
      .map((item) => item.name)
      .slice(0, MAX_KNOWN_COMPONENTS_LISTED);
    const knownText =
      known.length > 0
        ? ` Components the loaded artifacts do describe: ${known.join(", ")}.`
        : " The loaded artifacts describe no architecture components.";
    return {
      status: "insufficient_evidence",
      component: componentName,
      answer:
        `The loaded artifacts do not describe an architecture component named ` +
        `"${componentName}".${knownText}`,
      responsibilities: [],
      evidence: [],
      confidence: "low",
    };
  }

  return {
    status: "supported",
    component: component.name,
    answer: component.description,
    responsibilities: component.responsibilities,
    evidence: component.evidence,
    confidence: component.confidence,
  };
}

const outputSchema = {
  status: z.enum(["supported", "insufficient_evidence"]),
  component: z.string(),
  answer: z.string(),
  responsibilities: z.array(z.string()),
  evidence: z.array(EvidenceOutputSchema),
  confidence: ConfidenceOutputSchema,
};

export function registerExplainArchitectureComponent(
  server: McpServer,
  store: ArtifactStore,
): void {
  registerJsonTool(
    server,
    store,
    "explain_architecture_component",
    {
      title: "Explain an architecture component",
      description:
        "Explain an architecture component using only the loaded Open Mind artifacts: the verbatim component description, its responsibilities, and file:line evidence. Returns status=insufficient_evidence (with the list of components that ARE described) for unknown components — it never invents architecture.",
      inputSchema: {
        component: z
          .string()
          .min(1)
          .describe("Component name to explain, e.g. 'src/services'"),
      },
      outputSchema,
    },
    ({ component }: { component: string }) => explainArchitectureComponent(store, component),
  );
}
