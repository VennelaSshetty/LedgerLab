import { afterEach, describe, expect, it } from "vitest";
import { FaultController } from "../../src/failure-lab/fault.controller";
import { startStressServer } from "../helpers/transfer-stress-fixtures";

describe("Phase 8 Part 6: anomaly detection under Failure Lab fault", () => {
  let server: Awaited<ReturnType<typeof startStressServer>> | undefined;
  let controller: FaultController | undefined;

  afterEach(async () => {
    await controller?.cleanup();
    await server?.close();
  });

  it("detects injected PostgreSQL latency and records zero baseline false positives", async () => {
    controller = new FaultController({ enabled: true });
    server = await startStressServer();

    const scrape = async (): Promise<string> => {
      const response = await fetch(`${server!.baseUrl}/metrics`);
      expect(response.status).toBe(200);
      return response.text();
    };

    const readLatencyAnomaly = (metrics: string): number => {
      const match = metrics.match(
        /ledgerlab_anomalies_detected\{metric="latency"\}\s+([0-9.eE+-]+)/,
      );
      if (!match) throw new Error("Latency anomaly gauge missing from /metrics");
      return Number(match[1]);
    };

    // Warm up the detector and establish a normal baseline.
    let baselineFalsePositives = 0;

    for (let i = 0; i < 12; i++) {
      const metrics = await scrape();
      if (readLatencyAnomaly(metrics) === 1) {
        baselineFalsePositives++;
      }
    }

    expect(
      baselineFalsePositives,
      "Normal baseline requests should not be flagged as anomalies",
    ).toBe(0);

    console.log("Normal baseline samples: 12");
    console.log("Baseline false positives:", baselineFalsePositives);

    const faultStartedAt = Date.now();
    const fault = await controller.injectLatency(
      "ledgerlab-postgres",
      "upstream",
      200,
    );

    let detected = false;
    let detectionDelayMs: number | null = null;

    try {
      const deadline = Date.now() + 15_000;

      while (Date.now() < deadline) {
        await scrape();

        // The middleware records the completed request. A second scrape
        // reads the gauge value updated by that completed request.
        const metrics = await scrape();

        if (readLatencyAnomaly(metrics) === 1) {
          detected = true;
          detectionDelayMs = Date.now() - faultStartedAt;
          break;
        }

        await new Promise((resolve) => setTimeout(resolve, 100));
      }
    } finally {
      await controller.removeFault(fault.id);
    }

    console.log("Fault: PostgreSQL upstream latency 200ms");
    console.log("Detected:", detected);
    console.log("Triggering metric: latency");
    console.log("Detection delay (ms):", detectionDelayMs);
    console.log("Baseline false positives:", baselineFalsePositives);

    expect(detected, "Injected PostgreSQL latency should be detected").toBe(true);
    expect(detectionDelayMs).not.toBeNull();
    expect(detectionDelayMs!).toBeGreaterThanOrEqual(0);
   }, 30_000);
});
