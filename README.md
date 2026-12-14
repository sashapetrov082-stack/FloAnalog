# Трекер цикла

Трекер цикла с режимом пары (аналог Flo). План продукта — [`docs/plan.md`](docs/plan.md), правила для ИИ-помощника — [`CLAUDE.md`](CLAUDE.md).

## Запуск

```bash
npm install
cp .env.example .env.local   # ключи ТЕСТОВОГО проекта Supabase
npm run dev                  # http://localhost:3000
```

## Проверки

```bash
npm test             # юнит-тесты: прогноз, привычки, синхронизация
npm run typecheck
npm run lint
scripts/test-db.sh   # миграции и правила доступа на временном Postgres
npm run test:e2e     # сквозные тесты в браузере размером с телефон (сам собирает приложение)
```

Перед первым запуском сквозных тестов: `npx playwright install chromium`.

Тесты привычек и первого запуска работают без сервера. Тесты синхронизации и пары (`e2e/sync.spec.ts`, `e2e/pair.spec.ts`) ходят в ТЕСТОВЫЙ проект Supabase: им нужны `SUPABASE_SERVICE_ROLE_KEY` и `SUPABASE_DB_URL` в `.env.local`, без них они пропускаются. Каждый тест создаёт своих пользователей и удаляет их за собой.

Те же проверки запускает CI (`.github/workflows/ci.yml`) на каждую отправку. Чтобы в CI шли и тесты с аккаунтом, добавьте в секреты репозитория `E2E_SUPABASE_URL`, `E2E_SUPABASE_ANON_KEY`, `E2E_SUPABASE_SERVICE_ROLE_KEY`, `E2E_SUPABASE_DB_URL` — от тестового проекта.

## База данных

Миграции лежат в `supabase/migrations/`. Применить к тестовому проекту: `supabase link` и `supabase db push` (Supabase CLI).

Приложение не является методом контрацепции и не ставит диагнозов.
