
import { Router } from "express";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";

const router = Router();

router.get("/", async (_req, res) => {
  try {
    const filePath = resolve(
      process.cwd(),
      "reports",
      "incident-analysis",
      "evaluation-summary.json",
    );

    const contents = await readFile(filePath, "utf8");
    const evaluationSummary = JSON.parse(contents.replace(/^\uFEFF/, ""));

    return res.json(evaluationSummary);
  } catch (error) {
    console.error("Failed to load incident analysis:", error);

    return res.status(500).json({
      error: "Unable to load incident analysis evaluation.",
    });
  }
});

export default router;
