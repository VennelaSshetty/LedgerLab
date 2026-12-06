
import { Router } from "express";
import { getAllLedgerEntries } from "../services/ledger.service";

const router = Router();

router.get("/", async (_req, res) => {
  try {
    const entries = await getAllLedgerEntries();

    return res.status(200).json({
      count: entries.length,
      entries,
    });
  } catch (error) {
    console.error("Ledger retrieval error:", error);

    return res.status(500).json({
      error: {
        code: "INTERNAL_SERVER_ERROR",
        message: "Unable to retrieve ledger entries.",
      },
    });
  }
});

export default router;
