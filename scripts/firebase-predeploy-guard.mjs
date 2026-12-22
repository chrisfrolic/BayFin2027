#!/usr/bin/env node
/**
 * Blocks accidental Firebase deploys, including raw `firebase deploy`.
 * An operator must set BAYIQ_DEPLOY_APPROVED=bayfin2027 after explicit approval.
 */
const ALLOWED_PROJECT = "bayfin2027";
const target = process.argv[2] || "unknown";
const project = process.env.GCLOUD_PROJECT || process.env.GCP_PROJECT || process.env.FIREBASE_PROJECT || "";
const approved = process.env.BAYIQ_DEPLOY_APPROVED || "";

function fail(message) {
  console.error(`Deploy refused (${target}): ${message}`);
  process.exit(1);
}

if (process.env.VITE_USE_EMULATORS === "true") {
  fail("VITE_USE_EMULATORS=true. Refusing to deploy from an emulator-oriented shell.");
}
if (!project) fail("Firebase project id is missing from the deploy environment.");
if (project !== ALLOWED_PROJECT) fail(`project ${project} is not the documented BayIQ project.`);
if (approved !== ALLOWED_PROJECT) {
  fail("set BAYIQ_DEPLOY_APPROVED=bayfin2027 only after explicit operator approval.");
}

console.log(`Predeploy guard accepted ${target} for ${project}.`);
