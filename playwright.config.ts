import { defineConfig } from "@playwright/test";

// Сквозные тесты: настоящий браузер размером с телефон против собранного приложения.
// Тесты аккаунта и пары ходят в ТЕСТОВЫЙ проект Supabase (ключи — в .env.local) и без ключей пропускаются.
const PORT = 3210;

export default defineConfig({
  testDir: "e2e",
  fullyParallel: false,
  workers: 1,
  timeout: 120_000,
  expect: { timeout: 15_000 },
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["github"], ["list"]] : "list",
  use: {
    baseURL: `http://localhost:${PORT}`,
    browserName: "chromium",
    viewport: { width: 360, height: 760 },
    deviceScaleFactor: 2,
    hasTouch: true,
    isMobile: true,
    locale: "ru-RU",
    // Кэш сервис-воркера мешал бы видеть свежие данные и задерживать запросы.
    serviceWorkers: "block",
    trace: "retain-on-failure",
  },
  // Каждый прогон собирает приложение заново, чтобы тесты не шли по устаревшей сборке.
  webServer: {
    command: `npm run build && npx next start -p ${PORT}`,
    url: `http://localhost:${PORT}`,
    reuseExistingServer: false,
    timeout: 300_000,
  },
});
