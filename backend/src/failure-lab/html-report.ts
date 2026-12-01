
import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import type { AvailabilityStatistics } from "./recovery-metrics";
import type { VerificationResult } from "../verifier/check-all";

export interface FailureLabReportInput {
  scenario: string;
  baseline: string;
  fault: string;
  recovery: string;
  recoveryTimeMs: number;
  confirmedBy: string;
  availability?: AvailabilityStatistics;
  invariants: VerificationResult[];
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (character) => {
    const entities: Record<string, string> = {
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;",
    };
    return entities[character];
  });
}

export async function writeFailureLabReport(
  input: FailureLabReportInput,
): Promise<string> {
  const directory = resolve("reports/failure-lab");
  await mkdir(directory, { recursive: true });

  const filename =
    input.scenario.toLowerCase().replace(/[^a-z0-9]+/g, "-") + ".html";

  const availability = input.availability
    ? `${input.availability.availabilityPercent.toFixed(2)}% (${input.availability.successful}/${input.availability.attempted} successful operations; ${input.availability.failed} failed)`
    : "Not measured";

  const invariantRows = input.invariants
    .map(
      (item) => `
        <tr>
          <td>${escapeHtml(item.invariant)}</td>
          <td>${escapeHtml(item.name)}</td>
          <td class="${item.status === "PASS" ? "pass" : "fail"}">${escapeHtml(item.status)}</td>
          <td>${escapeHtml(item.message)}</td>
        </tr>`,
    )
    .join("");

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(input.scenario)} - LedgerLab Failure Report</title>
<style>
body { font-family: Arial, sans-serif; max-width: 1000px; margin: 40px auto; padding: 0 20px; color: #222; }
h1 { color: #243b53; }
section { margin: 24px 0; padding: 18px; border: 1px solid #ddd; border-radius: 8px; }
table { width: 100%; border-collapse: collapse; margin-top: 16px; }
th, td { padding: 12px; border: 1px solid #ddd; text-align: left; }
th { background: #f1f5f9; }
.pass { color: #16803c; font-weight: bold; }
.fail { color: #c62828; font-weight: bold; }
small { color: #666; }
</style>
</head>
<body>
<h1>LedgerLab — Failure Lab Report</h1>
<small>Generated: ${new Date().toISOString()}</small>

<section>
<h2>${escapeHtml(input.scenario)}</h2>
<p><strong>Baseline:</strong> ${escapeHtml(input.baseline)}</p>
<p><strong>Fault injected:</strong> ${escapeHtml(input.fault)}</p>
<p><strong>Recovery:</strong> ${escapeHtml(input.recovery)}</p>
<p><strong>Recovery duration:</strong> ${input.recoveryTimeMs.toFixed(2)} ms</p>
<p><strong>Recovery confirmed by:</strong> ${escapeHtml(input.confirmedBy)}</p>
<p><strong>Observed operation availability:</strong> ${escapeHtml(availability)}</p>
</section>

<section>
<h2>Post-recovery invariant verification</h2>
<table>
<thead>
<tr><th>Invariant</th><th>Name</th><th>Status</th><th>Result</th></tr>
</thead>
<tbody>${invariantRows}</tbody>
</table>
</section>
</body>
</html>`;

  const path = resolve(directory, filename);
  await writeFile(path, html, "utf8");

  console.log(`HTML failure report generated: ${path}`);
  return path;
}
