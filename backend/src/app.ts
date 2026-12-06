import express from "express";
import accountsRouter from "./routes/accounts.routes";
import transfersRouter from "./routes/transfers.routes";
import naiveTransfersRouter from "./routes/naive-transfers.routes";
import { isNaiveModeEnabled } from "./config/naive-mode";
import {
  metricsMiddleware,
  refreshOutboxBacklog,
  refreshKafkaConsumerLag,
  refreshReconciliationMismatches,
  refreshHttpErrorRate,
  registry,
} from "./observability/metrics";
import dashboardRouter from "./routes/dashboard.routes";
import ledgerRouter from "./routes/ledger.routes";
import reconciliationRouter from "./routes/reconciliation.routes";
import failureLabRouter from "./routes/failure-lab.routes";
import incidentAnalysisRouter from "./routes/incident-analysis.routes";

const app = express();

app.use(metricsMiddleware);

app.get("/metrics", async (_req, res, next) => {
  try {
    refreshHttpErrorRate();

    await Promise.all([
      refreshOutboxBacklog().catch(() => undefined),
      refreshKafkaConsumerLag().catch(() => undefined),
      refreshReconciliationMismatches().catch(() => undefined),
    ]);

    res.set("Content-Type", registry.contentType);
    res.end(await registry.metrics());
  } catch (error) {
    next(error);
  }
});

app.use(express.json());

app.get("/health", (_req, res) => {
  res.status(200).json({
    status: "ok",
    service: "LedgerLab",
  });
});

app.use("/api/accounts", accountsRouter);
app.use("/api/transfers", transfersRouter);
app.use("/api/dashboard", dashboardRouter);
app.use("/api/ledger", ledgerRouter);
app.use("/api/reconciliation", reconciliationRouter);
app.use("/api/failure-lab", failureLabRouter);
app.use("/api/incident-analysis", incidentAnalysisRouter);

if (isNaiveModeEnabled) {
  app.use("/api/naive-transfers", naiveTransfersRouter);
}

export default app;