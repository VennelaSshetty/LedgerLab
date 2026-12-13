
import { Router } from "express";
import { getLedgerEntries } from "../services/ledger.service";

const router = Router();

router.get("/", async (req, res) => {
  try {
    const rawLimit = Number(req.query.limit ?? 50);
    const rawOffset = Number(req.query.offset ?? 0);
    const search = String(req.query.search ?? "").trim();

    if (
      !Number.isInteger(rawLimit) ||
      rawLimit < 1 ||
      rawLimit > 100 ||
      !Number.isInteger(rawOffset) ||
      rawOffset < 0 ||
      search.length > 100
    ) {
      return res.status(400).json({
        error: {
          code: "INVALID_LEDGER_QUERY",
          message: "Invalid limit, offset, or search parameter.",
        },
      });
    }

    const data = await getLedgerEntries({
      limit: rawLimit,
      offset: rawOffset,
      search,
    });

    return res.status(200).json({
      count: data.count,
      transferCount: data.transfer_count,
      debitCount: data.debit_count,
      creditCount: data.credit_count,
      totals: {
        debitPaise: data.debit_total_paise,
        creditPaise: data.credit_total_paise,
      },
      limit: rawLimit,
      offset: rawOffset,
      entries: data.entries,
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
