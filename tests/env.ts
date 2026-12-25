import { randomBytes } from "node:crypto";

const local = (key: string, value: string) => {
  process.env[key] ??= value;
};
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL ?? "postgres://postgres@127.0.0.1:54329/alugence_test";
process.env.APP_ENV = "test";
local("LOG_LEVEL", "silent");
local("ENCRYPTION_KEY", randomBytes(32).toString("base64"));
local("PERSON_HASH_SALT", "test-salt");
