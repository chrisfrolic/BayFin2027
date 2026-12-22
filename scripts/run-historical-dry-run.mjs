#!/usr/bin/env node
import { spawnSync } from "node:child_process";

function run(args) {
  const result = spawnSync(process.execPath, args, { stdio: "inherit", env: process.env });
  if (result.status !== 0) process.exit(result.status ?? 1);
}

run(["scripts/seed-historical-emulator.mjs"]);
run(["scripts/sanitize-historical-financials.mjs"]);
run(["scripts/sanitize-historical-financials.mjs", "--apply"]);
run(["scripts/sanitize-historical-financials.mjs"]);
