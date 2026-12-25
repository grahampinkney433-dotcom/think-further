import { devEnv } from "../scripts/dev-env";
/** Points every provider at a mock server. */
export const mockEnv = (url: string) => {
  const { DATABASE_URL: _d, APP_ENV: _a, DISABLE_RATE_LIMITS: _r, ENCRYPTION_KEY: _e, PERSON_HASH_SALT: _s, SUPABASE_URL: _u, ...rest } = devEnv;
  Object.assign(process.env, rest, { MOCK_BASE_URL: url, APP_URL: "http://localhost:9" });
};
