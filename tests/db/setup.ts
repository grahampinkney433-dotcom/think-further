import { migrate } from "../../scripts/lib/migrate";

export default async function setup() {
  await migrate(process.env.TEST_DATABASE_URL ?? "postgres://postgres@127.0.0.1:54329/alugence_test", true);
}
