import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterAll, beforeAll, describe, it } from "vitest";
import { assertFails, initializeTestEnvironment, type RulesTestEnvironment } from "@firebase/rules-unit-testing";
import { getBytes, ref, uploadBytes } from "firebase/storage";

describe("storage deny-all rules", () => {
  let env: RulesTestEnvironment;

  beforeAll(async () => {
    env = await initializeTestEnvironment({
      projectId: "bayfin2027-storage",
      storage: {
        rules: readFileSync(resolve("storage.rules"), "utf8"),
        host: "127.0.0.1",
        port: 9199,
      },
    });
  });

  afterAll(async () => {
    await env.cleanup();
  });

  it("denies unauthenticated and authenticated storage access", async () => {
    const anon = env.unauthenticatedContext().storage();
    const user = env.authenticatedContext("admin", { email: "admin@targetbay.dev", email_verified: true }).storage();
    const payload = new Uint8Array([1, 2, 3]);
    await assertFails(uploadBytes(ref(anon, "secret.txt"), payload));
    await assertFails(getBytes(ref(anon, "secret.txt")));
    await assertFails(uploadBytes(ref(user, "secret.txt"), payload));
    await assertFails(getBytes(ref(user, "secret.txt")));
  });
});
