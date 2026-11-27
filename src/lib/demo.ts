export type DemoEnvironment = "production" | "staging";

export interface QuickDemoPersona {
  email: string;
  pass: string;
}

export interface QuickDemoAccounts {
  farmer: QuickDemoPersona;
  tech: QuickDemoPersona;
  admin: QuickDemoPersona;
}

export interface DemoEnvOverrides {
  supabaseUrl?: string | null;
  appEnv?: string | null;
}

export const STAGING_PROJECT_REF = "ubqgvhcfmrvnmrbllcom";
export const PRODUCTION_PROJECT_REF = "hwdrypkvszwrcraujctw";

export const PRODUCTION_DEMO_ACCOUNTS: QuickDemoAccounts = {
  farmer: { email: "farmer.nagpur@terrabyte.demo", pass: "TerraByte@2026" },
  tech: { email: "tech.nagpur@terrabyte.demo", pass: "TerraByte@2026" },
  admin: { email: "admin.nagpur@terrabyte.demo", pass: "TerraByte@2026" },
};

export const STAGING_DEMO_ACCOUNTS: QuickDemoAccounts = {
  farmer: { email: "farmer.staging@terrabyte.app", pass: "TerraByte2026!Staging" },
  tech: { email: "tech.staging@terrabyte.app", pass: "TerraByte2026!Staging" },
  admin: { email: "admin.staging@terrabyte.app", pass: "TerraByte2026!Staging" },
};

function readRuntimeEnvValue(
  key: "VITE_SUPABASE_URL" | "SUPABASE_URL" | "VITE_APP_ENV" | "MODE",
): string {
  const viteEnv =
    typeof import.meta !== "undefined" && import.meta.env
      ? (import.meta.env as Record<string, unknown>)
      : undefined;
  const viteVal = viteEnv?.[key];
  if (typeof viteVal === "string" && viteVal.trim().length > 0) {
    return viteVal.trim();
  }

  const nodeEnv = typeof process !== "undefined" && process.env ? process.env : undefined;
  const nodeVal = nodeEnv?.[key];
  if (typeof nodeVal === "string" && nodeVal.trim().length > 0) {
    return nodeVal.trim();
  }

  return "";
}

/**
 * Resolves the active quick-demo environment cleanly:
 * - Returns "production" whenever targeting hwdrypkvszwrcraujctw or by default.
 * - Returns "staging" ONLY when VITE_SUPABASE_URL / SUPABASE_URL targets
 *   ubqgvhcfmrvnmrbllcom, or when VITE_APP_ENV (or Vite MODE) is "staging"
 *   without a Production project URL.
 */
export function resolveDemoEnvironment(overrides?: DemoEnvOverrides): DemoEnvironment {
  const supabaseUrl = (
    overrides?.supabaseUrl ??
    (readRuntimeEnvValue("VITE_SUPABASE_URL") || readRuntimeEnvValue("SUPABASE_URL"))
  )
    .trim()
    .toLowerCase();

  const appEnv = (
    overrides?.appEnv ??
    (readRuntimeEnvValue("VITE_APP_ENV") || readRuntimeEnvValue("MODE"))
  )
    .trim()
    .toLowerCase();

  if (supabaseUrl.includes(PRODUCTION_PROJECT_REF)) {
    return "production";
  }

  if (supabaseUrl.includes(STAGING_PROJECT_REF) || appEnv === "staging") {
    return "staging";
  }

  return "production";
}

export function isStagingDemoEnvironment(overrides?: DemoEnvOverrides): boolean {
  return resolveDemoEnvironment(overrides) === "staging";
}

export function getQuickDemoAccounts(overrides?: DemoEnvOverrides): QuickDemoAccounts {
  return isStagingDemoEnvironment(overrides) ? STAGING_DEMO_ACCOUNTS : PRODUCTION_DEMO_ACCOUNTS;
}
