import fs from "node:fs";

const required = [
  "VITE_FIREBASE_API_KEY",
  "VITE_FIREBASE_AUTH_DOMAIN",
  "VITE_FIREBASE_PROJECT_ID",
  "VITE_FIREBASE_STORAGE_BUCKET",
  "VITE_FIREBASE_MESSAGING_SENDER_ID",
  "VITE_FIREBASE_APP_ID",
];

const envPath = ".env.production";
if (!fs.existsSync(envPath)) {
  console.error("Production build needs .env.production with the Firebase project keys.");
  process.exit(1);
}

const values = Object.fromEntries(
  fs
    .readFileSync(envPath, "utf8")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith("#") && line.includes("="))
    .map((line) => {
      const index = line.indexOf("=");
      return [line.slice(0, index), line.slice(index + 1)];
    }),
);

const missing = required.filter((key) => !values[key]);
if (missing.length > 0) {
  console.error(`Production build is missing ${missing.join(", ")} in .env.production.`);
  process.exit(1);
}
