import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import {
  generateIncidentReport,
  type IncidentReportInput,
} from "./incident.generator";
import {
  collectIncidentEvidence,
  createIncidentEvidenceRecorder,
} from "./evidence.collector";
import { getAnomalyEvidenceSnapshot } from "../observability/metrics";

export { createIncidentEvidenceRecorder } from "./evidence.collector";

type CapturedLog = {
  timestamp: string;
  level: "info" | "warn" | "error";
  message: string;
};

const capturedLogs: CapturedLog[] = [];
let consumedLogCount = 0;

function formatLog(args: unknown[]): string {
  return args.map((arg) => {
    if (arg instanceof Error) return `${arg.name}: ${arg.message}`;
    if (typeof arg === "string") return arg;
    try {
      return JSON.stringify(arg) ?? String(arg);
    } catch {
      return String(arg);
    }
  }).join(" ");
}

function captureConsole(
  level: "info" | "warn" | "error",
  original: (...args: unknown[]) => void,
): (...args: unknown[]) => void {
  return (...args: unknown[]) => {
    const message = formatLog(args);

    if (!message.startsWith("Incident analysis report:")) {
      capturedLogs.push({
        timestamp: new Date().toISOString(),
        level,
        message,
      });
    }

    original(...args);
  };
}

const originalLog = console.log.bind(console);
const originalWarn = console.warn.bind(console);
const originalError = console.error.bind(console);

console.log = captureConsole("info", originalLog);
console.warn = captureConsole("warn", originalWarn);
console.error = captureConsole("error", originalError);

export async function writeIncidentReport(
  input: IncidentReportInput,
): Promise<string> {
  const recorder = createIncidentEvidenceRecorder();

  // Preserve the actual time at which each test-process log was emitted.
  const newLogs = capturedLogs.slice(consumedLogCount);
  consumedLogCount = capturedLogs.length;

  for (const entry of newLogs) {
    recorder.log(entry.level, entry.message);
    recorder.timeline("observed-log", entry.message);
  }

  recorder.timeline("report-generation", `Generating report for ${input.scenario}`);

  const report = generateIncidentReport(input);
  const evidence = collectIncidentEvidence(
    input,
    getAnomalyEvidenceSnapshot(),
    recorder.snapshot(),
  );

  const outputDirectory = resolve(process.cwd(), "reports", "incident-analysis");
  await mkdir(outputDirectory, { recursive: true });

  const runId = crypto.randomUUID();
  const filePath = resolve(outputDirectory, `${input.scenario}-${runId}.json`);

  await writeFile(
    filePath,
    JSON.stringify({ runId, report, evidence }, null, 2),
    "utf8",
  );

  originalLog("Incident analysis report:", filePath);
  return filePath;
}
