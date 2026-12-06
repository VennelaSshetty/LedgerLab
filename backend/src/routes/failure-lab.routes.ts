
import { Router } from "express";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import {
  getScenarioRun,
  startScenarioRun,
  isScenarioId,
} from "../failure-lab/scenario-runner";

const router = Router();

const allowedScenarios = [
  "database-latency",
  "database-connection-drop",
  "api-crash",
  "consumer-crash",
  "publisher-crash",
  "kafka-broker-outage",
];

router.post("/run/:scenarioId", (req, res) => {
  const scenarioId = req.params.scenarioId;

  if (!isScenarioId(scenarioId)) {
    return res.status(400).json({
      error: "Unknown Failure Lab scenario.",
    });
  }

  try {
    const run = startScenarioRun(scenarioId);

    return res.status(202).json(run);
  } catch (error) {
    return res.status(409).json({
      error:
        error instanceof Error
          ? error.message
          : "Unable to start experiment.",
    });
  }
});

router.get("/runs/:runId", (req, res) => {
  const run = getScenarioRun(req.params.runId);

  if (!run) {
    return res.status(404).json({
      error: "Experiment run not found.",
    });
  }

  return res.json(run);
});

router.get("/runs/:runId/report", (req, res) => {
  const run = getScenarioRun(req.params.runId);

  if (!run?.reportUrl) {
    return res.status(404).json({
      error: "Experiment report is not available.",
    });
  }

  const reportNames: Record<string, string> = {
    "database-latency": "database-latency.html",
    "database-connection-drop": "database-connection-drop.html",
    "api-crash": "api-crash.html",
    "consumer-crash": "consumer-crash.html",
    "publisher-crash": "publisher-crash.html",
    "kafka-broker-outage": "kafka-broker-outage.html",
  };

  const filename = reportNames[run.scenarioId];
  const reportPath = resolve(
    process.cwd(),
    "reports/failure-lab",
    filename,
  );

  if (!existsSync(reportPath)) {
    return res.status(404).json({
      error: "Generated report file not found.",
    });
  }

  return res.sendFile(reportPath);
});

export default router;
