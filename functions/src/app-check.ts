export function appCheckEnforced(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.BAYIQ_ENFORCE_APP_CHECK === "true";
}

export function missingAppCheck(request: { app?: unknown }, env: NodeJS.ProcessEnv = process.env): boolean {
  return appCheckEnforced(env) && !request.app;
}
