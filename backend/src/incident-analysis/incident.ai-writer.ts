import { readFile, writeFile } from "node:fs/promises";
import { dirname, parse, resolve } from "node:path";
import {
  generateAiIncidentAnalysis,
  type OllamaClientOptions,
} from "./ollama.client";
import { validateGrounding } from "./grounding.validator";
import type { IncidentReport } from "./incident.generator";
import type { EvidenceBundle } from "./evidence.collector";

interface StoredIncidentReport {
  runId: string;
  report: IncidentReport;
  evidence: EvidenceBundle;
}

export async function writeAiIncidentAnalysis(
  reportPath: string,
  options: OllamaClientOptions = {},
): Promise<string> {
  const absolutePath = resolve(reportPath);
  const raw = await readFile(absolutePath, "utf8");
  const stored = JSON.parse(raw) as StoredIncidentReport;

  if (
    !stored.runId ||
    !stored.report ||
    !Array.isArray(stored.evidence?.items)
  ) {
    throw new Error("Invalid deterministic incident report file.");
  }

  const analysis = await generateAiIncidentAnalysis(
    stored.report,
    stored.evidence,
    options,
  );

  const grounding = validateGrounding(analysis, stored.evidence);

  const outputPath = resolve(
    dirname(absolutePath),
    `${parse(absolutePath).name}.ai-analysis.json`,
  );

  await writeFile(
    outputPath,
    JSON.stringify(
      {
        runId: stored.runId,
        generatedAt: new Date().toISOString(),
        model: options.model ?? "qwen2.5:3b",
        accepted: grounding.accepted,
        grounding,
        analysis,
      },
      null,
      2,
    ),
    "utf8",
  );

  return outputPath;
}