import type { EvidenceBundle, EvidenceItem } from "./evidence.collector";
import type { AiIncidentAnalysis } from "./ollama.client";

export interface GroundingIssue {
  field: string;
  code:
    | "UNKNOWN_EVIDENCE_ID"
    | "IRRELEVANT_EVIDENCE"
    | "UNSUPPORTED_CLAIM"
    | "NUMERIC_MISMATCH"
    | "UNSUPPORTED_LOSS_CLAIM"
    | "UNSUPPORTED_TIMESTAMP";
  message: string;
}

export interface GroundingResult {
  accepted: boolean;
  issues: GroundingIssue[];
}

const STOP_WORDS = new Set([
  "the", "and", "for", "with", "from", "that", "this",
  "was", "were", "has", "have", "had", "are", "is",
  "during", "after", "before", "while", "into", "onto",
  "its", "their", "they", "then", "than", "when",
  "successfully", "success", "failed", "failure",
]);

function normalizeWord(word: string): string {
  return word.toLowerCase()
    .replace(/(ing|ed|es|s)$/, "");
}

function words(value: string): string[] {
  return value
    .toLowerCase()
    .match(/[a-z]{3,}/g)
    ?.map(normalizeWord)
    .filter((word) => !STOP_WORDS.has(word)) ?? [];
}

function evidenceText(item: EvidenceItem): string {
  const raw = JSON.stringify(item.data);

  return raw
    // Remove Windows and Unix file paths.
    .replace(/[A-Za-z]:\\[^\s"'<>]+/g, " ")
    .replace(/(?:\/[\w.-]+)+\/[\w.-]+/g, " ")
    // Remove filenames that could accidentally contain incident keywords.
    .replace(/\b[\w.-]+\.(?:html|json|csv|log|txt)\b/gi, " ");
}

function containsNumber(
  claim: string,
  evidence: string,
): boolean {
  const numbers = claim.match(/\d+(?:\.\d+)?/g) ?? [];

  return numbers.every((number) => {
    const numericValue = Number(number);

    if (evidence.match(/\d+(?:\.\d+)?/g)?.some(
      (candidate) => Number(candidate) === numericValue,
    )) {
      return true;
    }

    // Allow equivalent recovery durations:
    // 12649.5864 ms = 12.6495864 seconds.
    const duration = claim.match(
      /(\d+(?:\.\d+)?)\s*(ms|milliseconds?|seconds?|secs?|minutes?|mins?)/i,
    );

    if (!duration) return false;

    const value = Number(duration[1]);
    const unit = duration[2].toLowerCase();

    const claimedMs =
      unit.startsWith("ms") || unit.startsWith("millisecond")
        ? value
        : unit.startsWith("min")
          ? value * 60_000
          : value * 1_000;

    const evidenceMs = evidence.match(
      /recoveryTimeMs["']?\s*:\s*(\d+(?:\.\d+)?)/i,
    );

    if (!evidenceMs) return false;

    // Half-second tolerance for rounded duration statements.
    return Math.abs(claimedMs - Number(evidenceMs[1])) <= 500;
  });
}

function hasUnsupportedLossClaim(text: string): boolean {
  return /\b(no|zero|without|none|never)\b.{0,35}\b(financial|money|data)\s+(loss|losses|damage|corruption)\b/i
    .test(text);
}

function hasTimestamp(text: string): boolean {
  return /\b\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z\b/i
    .test(text);
}

function checkText(
  field: string,
  text: string,
  citedEvidence: EvidenceItem[],
  issues: GroundingIssue[],
): void {
  if (hasUnsupportedLossClaim(text)) {
    issues.push({
      field,
      code: "UNSUPPORTED_LOSS_CLAIM",
      message: "Absence of evidence does not establish that financial or data loss did not occur.",
    });
  }

  const evidence = citedEvidence.map(evidenceText).join(" ");

  if (!containsNumber(text, evidence)) {
    issues.push({
      field,
      code: "NUMERIC_MISMATCH",
      message: "A numerical value in this statement does not match its cited evidence.",
    });
  }

  if (hasTimestamp(text)) {
    const timestamps = citedEvidence.map((item) => item.timestamp);
    const supported = timestamps.some((timestamp) =>
      text.includes(timestamp),
    );

    if (!supported) {
      issues.push({
        field,
        code: "UNSUPPORTED_TIMESTAMP",
        message: "The timestamp is not present in the cited evidence.",
      });
    }
  }

  const claimWords = [...new Set(words(text))];

  if (claimWords.length === 0) return;

  const evidenceWords = new Set(words(evidence));

  const overlap = claimWords.filter((word) =>
    evidenceWords.has(word),
  );

  // Conservative lexical support check.
  // A claim needs at least two meaningful matching terms.
  if (overlap.length < Math.min(2, claimWords.length)) {
    issues.push({
      field,
      code: "UNSUPPORTED_CLAIM",
      message: "The cited evidence does not contain enough matching information to support this statement.",
    });
  }
}

export function validateGrounding(
  analysis: AiIncidentAnalysis,
  bundle: EvidenceBundle,
): GroundingResult {
   const issues: GroundingIssue[] = [];

  // Reject analyses that contain no verifiable claims.
  if (analysis.claims.length === 0) {
    issues.push({
      field: "claims",
      code: "UNSUPPORTED_CLAIM",
      message: "The analysis contains no verifiable evidence-backed claims.",
    });
  }

  const evidenceById = new Map(
    bundle.items.map((item) => [item.evidence_id, item]),
  );

  for (const [index, claim] of analysis.claims.entries()) {
    const field = `claims[${index}]`;

    if (claim.evidenceIds.length === 0) {
      issues.push({
        field,
        code: "UNSUPPORTED_CLAIM",
        message: "Every factual claim must cite supporting evidence.",
      });
      continue;
    }

    const cited: EvidenceItem[] = [];

    for (const id of claim.evidenceIds) {
      const item = evidenceById.get(id);

      if (!item) {
        issues.push({
          field,
          code: "UNKNOWN_EVIDENCE_ID",
          message: `Evidence ID ${id} does not exist.`,
        });
      } else {
        cited.push(item);
      }
    }

    if (cited.length !== claim.evidenceIds.length) continue;

const claimIssues: GroundingIssue[] = [];

checkText(field, claim.claim, cited, claimIssues);

if (claimIssues.length > 0) {
  issues.push({
    field,
    code: "IRRELEVANT_EVIDENCE",
    message: "The combined cited evidence does not sufficiently support this claim.",
  });
}
  }

  // Check narrative fields for unsupported numbers, timestamps and
  // claims that incorrectly assert no financial or data loss.
  const allEvidenceText = bundle.items.map(evidenceText).join(" ");

  const narrativeFields = [
    ["summary", analysis.summary],
    ["likelyRootCause", analysis.likelyRootCause],
    ["impactAssessment", analysis.impactAssessment],
    ["recoveryAssessment", analysis.recoveryAssessment],
  ] as const;

  for (const [field, value] of narrativeFields) {
    // Explicit uncertainty is not an unsupported factual assertion.
    if (/unknown|insufficient evidence/i.test(value)) {
      continue;
    }

    if (hasUnsupportedLossClaim(value)) {
      issues.push({
        field,
        code: "UNSUPPORTED_LOSS_CLAIM",
        message:
          "Absence of evidence does not establish that financial or data loss did not occur.",
      });
    }

    if (!containsNumber(value, allEvidenceText)) {
      issues.push({
        field,
        code: "NUMERIC_MISMATCH",
        message:
          "A numerical value in this statement does not match the available evidence.",
      });
    }

    if (hasTimestamp(value)) {
      const supported = bundle.items.some((item) =>
        value.includes(item.timestamp),
      );

      if (!supported) {
        issues.push({
          field,
          code: "UNSUPPORTED_TIMESTAMP",
          message:
            "The timestamp is not present in the available evidence.",
        });
      }
    }
  }

  return {
    accepted: issues.length === 0,
    issues,
  };
}