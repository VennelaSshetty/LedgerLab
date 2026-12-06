
import { Router } from "express";

import {
  getDashboardOverviewSnapshot,
  refreshOutboxBacklog,
  refreshKafkaConsumerLag,
} from "../observability/metrics";

import { checkAllInvariants } from "../verifier/check-all";
import { getReconciliationSnapshot } from "../services/reconciliation-data.service";
import { reconcileBalances } from "../services/reconciliation.service";

const router = Router();

router.get("/overview", async (_req, res, next) => {
  try {
    await Promise.allSettled([
      refreshOutboxBacklog(),
      refreshKafkaConsumerLag(),
    ]);

    const overview = await getDashboardOverviewSnapshot();

    return res.status(200).json(overview);
  } catch (error) {
    next(error);
  }
});

router.get("/verification", async (_req, res, next) => {
  try {
    const [invariants, snapshot] = await Promise.all([
      checkAllInvariants(),
      getReconciliationSnapshot(),
    ]);

    const reconciliation = reconcileBalances(snapshot);

    const reconciliationStatus =
      reconciliation.totalAccounts === 0
        ? "NOT VERIFIED"
        : reconciliation.issues.length === 0
          ? "PASS"
          : "FAIL";

    return res.status(200).json({
      observedAt: new Date().toISOString(),
      invariants,
      reconciliation: {
        ...reconciliation,
        status: reconciliationStatus,
      },
    });
  } catch (error) {
    next(error);
  }
});

export default router;
