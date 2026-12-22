#!/usr/bin/env node
/**
 * Pre-deployment guard. Defaults to verification only.
 * This script never deploys unless --execute is passed, and even then it
 * refuses ambiguous project or target selection.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const ALLOWED_PROJECT = "bayfin2027";
const ALLOWED_TARGETS = new Set(["firestore:rules", "storage", "functions", "hosting"]);

function arg(name) {
  const index = process.argv.indexOf(name);
  if (index === -1) return "";
  return process.argv[index + 1] ?? "";
}

function fail(message) {
  console.error(`Deploy refused: ${message}`);
  process.exit(1);
}

const projectFlag = arg("--project") || process.env.FIREBASE_PROJECT || "";
const only = arg("--only");
const execute = process.argv.includes("--execute");
const firebaserc = JSON.parse(readFileSync(resolve(".firebaserc"), "utf8"));
const defaultProject = firebaserc?.projects?.default ?? "";

if (!projectFlag) fail("pass --project <id>. The Firebase CLI default is not treated as safe.");
if (projectFlag !== ALLOWED_PROJECT) fail(`project ${projectFlag} is not the documented BayIQ project.`);
if (defaultProject && defaultProject !== projectFlag) fail(`.firebaserc default ${defaultProject} does not match --project ${projectFlag}.`);
if (!only) fail("pass --only firestore:rules | storage | functions | hosting. Combined or hosting-only defaults are refused.");
if (!ALLOWED_TARGETS.has(only)) fail(`target ${only} is not an allowed BayIQ release target.`);
if (process.env.VITE_USE_EMULATORS === "true" && execute) {
  fail("VITE_USE_EMULATORS=true. Refusing to deploy from an emulator-oriented shell.");
}

console.log(`Project: ${projectFlag}`);
console.log(`Target: ${only}`);
console.log(execute ? "Mode: execute requested" : "Mode: verify only (no deploy)");

if (!execute) {
  console.log("No production change was made. Re-run with --execute only after explicit operator approval.");
  process.exit(0);
}

fail("Production deploy is blocked in this workspace until an operator runs the documented command after approval.");
