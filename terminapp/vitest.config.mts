import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // Datenbank-Tests laufen nur, wenn TEST_DATABASE_URL gesetzt ist (eigene, leere Datenbank!)
    env: process.env.TEST_DATABASE_URL ? { DATABASE_URL: process.env.TEST_DATABASE_URL } : {},
    fileParallelism: false,
  },
});
