
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  generateAiIncidentAnalysis,
  type AiIncidentAnalysis,
} from "../../src/incident-analysis/ollama.client";
import { generateIncidentReport } from "../../src/incident-analysis/incident.generator";
import type { EvidenceBundle } from "../../src/incident-analysis/evidence.collector";

const report = generateIncidentReport({
  scenario: "database-latency",
  baseline: "Database operating normally",
  fault: "Artificial database latency injected",
  recovery: "Fault removed",
  recoveryTimeMs: 1200,
  confirmedBy: "Recovery check passed",
  invariants: [],
});

const evidence: EvidenceBundle = {
  collected_at: "2026-12-02T09:00:00.000Z",
  items: [
    {
      evidence_id: "EV-001",
      type: "timeline",
      source: "failure-lab-test",
      timestamp: "2026-12-02T09:00:00.000Z",
      data: { stage: "fault-injected", description: "Database latency injected" },
    },
  ],
};

const validAnalysis: AiIncidentAnalysis = {
  summary: "Database latency was injected during the test.",
  likelyRootCause: "Artificial latency in the database connection path.",
  impactAssessment: "Database operations experienced increased latency.",
  recoveryAssessment: "The fault was removed and recovery was confirmed.",
  claims: [
    {
      claim: "Database latency was injected.",
      evidenceIds: ["EV-001"],
    },
  ],
  limitations: [],
};

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("Ollama incident analysis client", () => {
  it("parses a valid structured AI response", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(
        JSON.stringify({
          message: { content: JSON.stringify(validAnalysis) },
        }),
        { status: 200 },
      ),
    );

    vi.stubGlobal("fetch", fetchMock);

    const result = await generateAiIncidentAnalysis(report, evidence);

    expect(result).toEqual(validAnalysis);
    expect(fetchMock).toHaveBeenCalledOnce();

    const request = JSON.parse(fetchMock.mock.calls[0][1]?.body as string);
    expect(request.model).toBe("qwen2.5:3b");
    expect(request.format).toMatchObject({
  type: "object",
  properties: {
    summary: { type: "string" },
    likelyRootCause: { type: "string" },
    impactAssessment: { type: "string" },
    recoveryAssessment: { type: "string" },
    claims: { type: "array" },
    limitations: { type: "array" },
  },
});
    expect(request.stream).toBe(false);
  });

  it("rejects malformed JSON from the model", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn<typeof fetch>().mockResolvedValue(
        new Response(
          JSON.stringify({ message: { content: "not valid JSON" } }),
          { status: 200 },
        ),
      ),
    );

    await expect(
      generateAiIncidentAnalysis(report, evidence),
    ).rejects.toThrow("Ollama returned invalid JSON");
  });

  it("rejects an invalid AI response structure", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn<typeof fetch>().mockResolvedValue(
        new Response(
          JSON.stringify({
            message: {
              content: JSON.stringify({ summary: "Missing required fields" }),
            },
          }),
          { status: 200 },
        ),
      ),
    );

    await expect(
      generateAiIncidentAnalysis(report, evidence),
    ).rejects.toThrow("invalid likelyRootCause");
  });

  it("reports when Ollama is unavailable", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn<typeof fetch>().mockResolvedValue(
        new Response("Ollama unavailable", { status: 503 }),
      ),
    );

    await expect(
      generateAiIncidentAnalysis(report, evidence),
    ).rejects.toThrow("Ollama request failed (503)");
  });

  it("aborts requests that exceed the configured timeout", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockImplementation(
      (_input, init) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => {
            reject(new DOMException("Aborted", "AbortError"));
          });
        }),
    );

    vi.stubGlobal("fetch", fetchMock);

    await expect(
      generateAiIncidentAnalysis(report, evidence, {
        timeoutMs: 10,
      }),
    ).rejects.toThrow("timed out after 10 ms");
  });
});
