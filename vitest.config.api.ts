import { defineConfig } from 'vitest/config';
// API (serverless) tests live in api/**. Kept at the repo root so no stray
// config file inside api/ is built as a Vercel function (Hobby plan caps at 12).
export default defineConfig({
  test: {
    include: ['api/**/*.spec.ts'],
    environment: 'node',
  },
});
