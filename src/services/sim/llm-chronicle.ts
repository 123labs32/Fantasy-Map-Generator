import type { SimChronicleEntry } from "@/model/sim/sim-world";

export type LlmChronicleFormatter = (events: readonly SimChronicleEntry[], worldName: string) => Promise<string>;

let customFormatter: LlmChronicleFormatter | null = null;

/** Register an optional user-provided LLM formatter (e.g. Ollama or API key provider) */
export function registerLlmChronicleFormatter(formatter: LlmChronicleFormatter | null): void {
  customFormatter = formatter;
}

/** Format chronicle entries into readable prose; uses local deterministic template when no LLM plugin is registered */
export async function formatChronicleProse(
  events: readonly SimChronicleEntry[],
  worldName = "The Known World"
): Promise<string> {
  if (customFormatter) {
    try {
      return await customFormatter(events, worldName);
    } catch {
      // Fall back gracefully to local deterministic prose
    }
  }
  if (!events.length) return `No notable events have yet been recorded in ${worldName}.`;
  return events
    .slice(0, 30)
    .map(e => `Year ${e.year} (${e.kind}): ${e.text}.`)
    .join("\n");
}
