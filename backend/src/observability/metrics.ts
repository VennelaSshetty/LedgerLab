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

export const registry = new Registry();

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

  for (const row of result.rows) {
    outboxBacklog.set(
      { status: row.status },
      Number(row.count),
    );
  }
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
  });

  next();
};

export async function refreshKafkaConsumerLag(): Promise<void> {
  const topic = process.env.KAFKA_TOPIC ?? "ledger.transfer-events.v1";
  const groupId =
    process.env.KAFKA_CONSUMER_GROUP_ID ??
    "ledgerlab-account-projections-v1";

  await kafkaAdmin.connect();

  try {
    const [latestOffsets, groupOffsets] = await Promise.all([
      kafkaAdmin.fetchTopicOffsets(topic),
      kafkaAdmin.fetchOffsets({
        groupId,
        topics: [topic],
      }),
    ]);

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
  } finally {
    await kafkaAdmin.disconnect();
  }
}
