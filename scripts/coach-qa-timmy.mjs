/**
 * Rerun Timmy's 8 coach questions from the 2026-11-29 QA.
 * Local checks only: the questions are not sent to the model.
 */
import { spawnSync } from "node:child_process";

const result = spawnSync("npx", ["vitest", "run", "tests/coach-methodology.test.ts"], {
  stdio: "inherit",
});

process.exit(result.status ?? 1);
