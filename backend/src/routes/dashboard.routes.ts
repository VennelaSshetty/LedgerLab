import { Router } from "express";

import {
  getDashboardOverviewSnapshot,
  refreshOutboxBacklog,
  refreshKafkaConsumerLag,
} from "../observability/metrics";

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

export default router;