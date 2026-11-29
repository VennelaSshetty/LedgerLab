import { defineConfig } from "vitest/config";

process.env.POSTGRES_DB = "ledgerlab_test";

export default defineConfig({
  test: {},
});
