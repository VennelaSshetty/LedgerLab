import {
  Counter,
  Gauge,
  Histogram,
  Registry,
} from "@prometheus-io/client";

import { pool } from "../db/pool";

import type { RequestHandler } from "express";

import { KafkaJS } from "@confluentinc/kafka-javascript";

import { getReconciliationSnapshot } from "../services/reconciliation-data.service";
import { reconcileBalances } from "../services/reconciliation.service";
import { AnomalyDetector, type AnomalyResult } from "./anomaly-detector";

export const registry = new Registry();

const TRANSFER_RATE_WINDOW_MS = 60_000;
const MAX_LATENCY_SAMPLES = 10_000;

type TimedSample = {
  timestamp: number;
  value: number;
};

const successfulTransferTimestamps: number[] = [];
const latencySamples: TimedSample[] = [];

function pruneTransferSamples(now: number): void {
  while (
    successfulTransferTimestamps.length > 0 &&
    successfulTransferTimestamps[0] <= now - TRANSFER_RATE_WINDOW_MS
  ) {
    successfulTransferTimestamps.shift();
  }
}

function recordSuccessfulTransfer(timestamp: number): void {
  successfulTransferTimestamps.push(timestamp);
  pruneTransferSamples(timestamp);
}

function recordLatencySample(timestamp: number, durationSeconds: number): void {
  latencySamples.push({
    timestamp,
    value: durationSeconds,
  });

  if (latencySamples.length > MAX_LATENCY_SAMPLES) {
    latencySamples.shift();
  }
}

const latencyDetector = new AnomalyDetector();
const errorRateDetector = new AnomalyDetector();
const outboxDetector = new AnomalyDetector();

export interface AnomalyEvidenceSnapshot {
  metric: "latency" | "error_rate" | "outbox_backlog";
  value: number;
  movingAverage: number;
  zScore: number | null;
  isAnomaly: boolean;
  sampleCount: number;
  observedAt: string;
}

const latestAnomalyEvidence = new Map<
  AnomalyEvidenceSnapshot["metric"],
  AnomalyEvidenceSnapshot
>();

export function getAnomalyEvidenceSnapshot(): AnomalyEvidenceSnapshot[] {
  return Array.from(latestAnomalyEvidence.values()).map((item) => ({
    ...item,
  }));
}

export interface DashboardOverviewSnapshot {
  transfersPerSecond: number;
  p99LatencyMs: number | null;
  outboxBacklog: number | null;
  consumerLag: number | null;
  observedAt: string;
}

export async function getDashboardOverviewSnapshot(): Promise<DashboardOverviewSnapshot> {
  const now = Date.now();

  pruneTransferSamples(now);

  const sortedLatencies = latencySamples
    .map((sample) => sample.value)
    .sort((a, b) => a - b);

  const p99Index = Math.ceil(sortedLatencies.length * 0.99) - 1;

const [outboxMetrics, kafkaMetrics] = await Promise.all([
  outboxBacklog.get(),
  kafkaConsumerLag.get(),
]);

  const backlogAvailable = outboxBacklogAvailable;
const lagAvailable = kafkaConsumerLagAvailable;

  return {
    transfersPerSecond:
      successfulTransferTimestamps.length / (TRANSFER_RATE_WINDOW_MS / 1000),

    p99LatencyMs:
      sortedLatencies.length > 0
        ? sortedLatencies[p99Index] * 1000
        : null,

    outboxBacklog: backlogAvailable
      ? outboxMetrics.values.reduce((total, item) => total + item.value, 0)
      : null,

    consumerLag: lagAvailable
      ? kafkaMetrics.values.reduce((total, item) => total + item.value, 0)
      : null,

    observedAt: new Date(now).toISOString(),
  };
}

const anomaliesDetected = new Gauge({
  name: "ledgerlab_anomalies_detected",
  help: "Current anomaly state by metric (1 = anomaly, 0 = normal).",
  labelNames: ["metric"],
  registers: [registry],
});

const anomalyEvents = new Counter({
  name: "ledgerlab_anomaly_events_total",
  help: "Number of newly detected anomaly episodes.",
  labelNames: ["metric"],
  registers: [registry],
});

const previousAnomalyState = new Map<string, boolean>();

for (const metric of ["latency", "error_rate", "outbox_backlog"]) {
  anomaliesDetected.set({ metric }, 0);
  previousAnomalyState.set(metric, false);
}

function recordAnomaly(
  metric: AnomalyEvidenceSnapshot["metric"],
  result: AnomalyResult,
  sampleCount: number,
): void {
  latestAnomalyEvidence.set(metric, {
    metric,
    observedAt: new Date().toISOString(),
    value: result.value,
    movingAverage: result.movingAverage,
    zScore: result.zScore,
    isAnomaly: result.isAnomaly,
    sampleCount,
  });

  anomaliesDetected.set({ metric }, result.isAnomaly ? 1 : 0);

  const wasAnomaly = previousAnomalyState.get(metric) ?? false;

  if (result.isAnomaly && !wasAnomaly) {
    anomalyEvents.inc({ metric });
  }

  previousAnomalyState.set(metric, result.isAnomaly);
}

const httpRequestsTotal = new Counter({
  name: "ledgerlab_http_requests_total",
  help: "Total number of HTTP requests.",
  labelNames: ["method", "route", "status_code"],
  registers: [registry],
});

const kafka = new KafkaJS.Kafka({
  kafkaJS: {
    clientId: "ledgerlab-metrics",
    brokers: (process.env.KAFKA_BROKERS ?? "127.0.0.1:9092")
      .split(",")
      .map((broker) => broker.trim())
      .filter(Boolean),
  },
});

const kafkaAdmin = kafka.admin();

const kafkaConsumerLag = new Gauge({
  name: "ledgerlab_kafka_consumer_lag",
  help: "Number of Kafka messages waiting to be consumed.",
  labelNames: ["partition"],
  registers: [registry],
});

const httpRequestDuration = new Histogram({
  name: "ledgerlab_http_request_duration_seconds",
  help: "HTTP request duration in seconds.",
  labelNames: ["method", "route", "status_code"],
  buckets: [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5],
  registers: [registry],
});

const outboxBacklog = new Gauge({
  name: "ledgerlab_outbox_backlog",
 help: "Number of pending and processing outbox events.",
  labelNames: ["status"],
  registers: [registry],
});

outboxBacklog.set({ status: "PENDING" }, 0);
outboxBacklog.set({ status: "PROCESSING" }, 0);

const reconciliationMismatches = new Gauge({
  name: "ledgerlab_reconciliation_mismatches",
  help: "Number of reconciliation issues detected.",
  registers: [registry],
});

let lastReconciliationRefresh = 0;

export async function refreshReconciliationMismatches(): Promise<void> {
  if (Date.now() - lastReconciliationRefresh < 30_000) {
    return;
  }

  const snapshot = await getReconciliationSnapshot();
  const result = reconcileBalances(snapshot);

  reconciliationMismatches.set(result.issues.length);
  lastReconciliationRefresh = Date.now();
}

let outboxBacklogAvailable = false;
let kafkaConsumerLagAvailable = false;

export async function refreshOutboxBacklog(): Promise<void> {
  const result = await pool.query<{ status: string; count: string }>(
    `
SELECT status, COUNT(*)::text AS count
FROM outbox
WHERE status IN ('PENDING', 'PROCESSING')
GROUP BY status
`,
  );

  outboxBacklog.reset();

  outboxBacklog.set({ status: "PENDING" }, 0);
  outboxBacklog.set({ status: "PROCESSING" }, 0);

  let totalBacklog = 0;

for (const row of result.rows) {
  const count = Number(row.count);

  outboxBacklog.set(
    { status: row.status },
    count,
  );

  totalBacklog += count;
}

const backlogResult = outboxDetector.observe(totalBacklog);

// In refreshOutboxBacklog()
recordAnomaly(
  "outbox_backlog",
  backlogResult,
  outboxDetector.sampleCount,
);

outboxBacklogAvailable = true;
}

let requestSamples = 0;
let errorSamples = 0;

export function refreshHttpErrorRate(): void {
  if (requestSamples === 0) {
    return;
  }

  const errorRate = errorSamples / requestSamples;

  const result = errorRateDetector.observe(errorRate);

  // In refreshHttpErrorRate()
recordAnomaly(
  "error_rate",
  result,
  errorRateDetector.sampleCount,
);

  requestSamples = 0;
  errorSamples = 0;
}

export const metricsMiddleware: RequestHandler = (
  req,
  res,
  next,
) => {
  const start = process.hrtime.bigint();

  res.on("finish", () => {
    const route = req.route
      ? `${req.baseUrl}${req.route.path}`
      : "unmatched";

    const labels = {
      method: req.method,
      route,
      status_code: String(res.statusCode),
    };

    const durationSeconds =
      Number(process.hrtime.bigint() - start) / 1_000_000_000;

    httpRequestsTotal.inc(labels);
httpRequestDuration.observe(labels, durationSeconds);

const observedAt = Date.now();

// Count only newly created transfers.
// 200 responses are idempotent replays, not new transfers.
if (
  req.method === "POST" &&
  route === "/api/transfers/" &&
  res.statusCode === 201
) {
  recordSuccessfulTransfer(observedAt);
}

// Exclude monitoring and health-check traffic from dashboard latency.
if (
  route !== "/metrics" &&
  route !== "/health" &&
  !route.startsWith("/api/dashboard")
) {
  recordLatencySample(observedAt, durationSeconds);
}

requestSamples++;

if (res.statusCode >= 400) {
  errorSamples++;
}

const latencyResult = latencyDetector.observe(durationSeconds);

// In metricsMiddleware
recordAnomaly(
  "latency",
  latencyResult,
  latencyDetector.sampleCount,
);
  });

  next();
};

let kafkaLagRefreshInFlight: Promise<void> | null = null;


async function refreshKafkaConsumerLagInternal(): Promise<void> {
  const topic = process.env.KAFKA_TOPIC ?? "ledger.transfer-events.v1";
  const groupId =
    process.env.KAFKA_CONSUMER_GROUP_ID ??
    "ledgerlab-account-projections-v1";

  await kafkaAdmin.connect();

  try {
    const latestOffsets = await kafkaAdmin.fetchTopicOffsets(topic);

    // A new consumer group may not have committed offsets yet.
    // Treat missing offsets as zero instead of aborting metric refresh.
    const groupOffsets = await kafkaAdmin
      .fetchOffsets({
        groupId,
        topics: [topic],
      })
      .catch(() => []);

    const committedPartitions = groupOffsets.find(
      (item) => item.topic === topic,
    )?.partitions ?? [];

    const committedByPartition = new Map(
      committedPartitions.map((item) => [
        item.partition,
        BigInt(item.offset) < 0n ? 0n : BigInt(item.offset),
      ]),
    );

    kafkaConsumerLag.reset();

    for (const item of latestOffsets) {
      const latest = BigInt(item.high);
      const committed = committedByPartition.get(item.partition) ?? 0n;
      const lag = latest > committed ? latest - committed : 0n;

      kafkaConsumerLag.set(
        { partition: String(item.partition) },
        Number(lag),
      );
    }

    kafkaConsumerLagAvailable = true;
  } finally {
    await kafkaAdmin.disconnect();
  }
}


export function refreshKafkaConsumerLag(): Promise<void> {
  if (!kafkaLagRefreshInFlight) {
    kafkaLagRefreshInFlight = refreshKafkaConsumerLagInternal().finally(() => {
      kafkaLagRefreshInFlight = null;
    });
  }

  return kafkaLagRefreshInFlight;
}

