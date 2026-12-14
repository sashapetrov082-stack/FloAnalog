import { readFileSync } from "node:fs";
import { expect, type Browser, type BrowserContext, type Locator, type Page } from "@playwright/test";
import { Client } from "pg";

// --- Ключи тестового проекта ---

function loadEnv(): Record<string, string> {
  const env: Record<string, string> = {};
  try {
    for (const line of readFileSync(".env.local", "utf8").split(/\r?\n/)) {
      const m = line.match(/^\s*([A-Z_]+)\s*=\s*(.*)$/);
      if (m && m[2].trim()) env[m[1]] = m[2].trim();
    }
  } catch {
    // Файла нет — остаются переменные окружения (так в CI).
  }
  for (const key of ["NEXT_PUBLIC_SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY", "SUPABASE_DB_URL"]) {
    if (process.env[key]) env[key] = process.env[key]!;
  }
  return env;
}

const env = loadEnv();
const BASE = env.NEXT_PUBLIC_SUPABASE_URL ?? "";
const SECRET = env.SUPABASE_SERVICE_ROLE_KEY ?? "";
const DB_URL = env.SUPABASE_DB_URL ?? "";

/** Есть ли всё нужное для тестов с аккаунтом. Без этого они пропускаются. */
export const hasBackend = Boolean(BASE && SECRET && DB_URL);

// --- Тестовая база: служебные запросы мимо приложения ---

export async function sql<T = Record<string, unknown>>(query: string, params: unknown[] = []): Promise<T[]> {
  const client = new Client({ connectionString: DB_URL, ssl: { rejectUnauthorized: false }, connectionTimeoutMillis: 20_000 });
  await client.connect();
  try {
    return (await client.query(query, params)).rows as T[];
  } finally {
    await client.end().catch(() => undefined);
  }
}

async function admin<T>(method: string, path: string, body?: unknown): Promise<T> {
  const response = await fetch(BASE + path, {
    method,
    headers: { apikey: SECRET, Authorization: `Bearer ${SECRET}`, "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!response.ok) throw new Error(`${method} ${path}: HTTP ${response.status}`);
  const text = await response.text();
  return (text ? JSON.parse(text) : null) as T;
}

export interface TestUser {
  id: string;
  email: string;
}

/** Пользователь тестового проекта. Имя и дата рождения нужны для режима пары. */
export async function createUser(profile?: { name: string; birthDate: string }): Promise<TestUser> {
  const email = `e2e-${crypto.randomUUID().slice(0, 12)}@example.com`;
  const user = await admin<{ id: string }>("POST", "/auth/v1/admin/users", { email, email_confirm: true });
  if (profile) {
    await sql("update public.profiles set display_name = $1, birth_date = $2 where id = $3", [profile.name, profile.birthDate, user.id]);
  }
  return { id: user.id, email };
}

export async function deleteUser(user: TestUser | undefined): Promise<void> {
  if (user) await admin("DELETE", `/auth/v1/admin/users/${user.id}`).catch(() => undefined);
}

// --- Устройства и экраны ---

/** Отдельный «телефон»: свой браузерный профиль, свои данные на устройстве. */
export async function newDevice(browser: Browser): Promise<{ context: BrowserContext; page: Page }> {
  const context = await browser.newContext();
  const page = await context.newPage();
  // Письмо со входом не отправляем: код берём через служебный ключ тестового проекта.
  await page.route("**/auth/v1/otp**", (route) => {
    const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*" };
    if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
    return route.fulfill({ status: 200, headers: { ...cors, "content-type": "application/json" }, body: "{}" });
  });
  await page.goto("/");
  return { context, page };
}

export async function tab(page: Page, name: string): Promise<void> {
  await page.getByRole("navigation").getByRole("button", { name }).click();
}

/** Проходит анкету первого запуска без даты месячных. */
export async function skipOnboarding(page: Page): Promise<void> {
  await page.getByRole("button", { name: "Начать" }).click();
  await page.getByRole("button", { name: "Не помню" }).click();
  await page.getByRole("button", { name: "Дальше" }).click();
  await page.getByRole("button", { name: "Готово" }).click();
}

/** Вход в открытом окне «Вход». */
export async function signIn(page: Page, user: TestUser): Promise<void> {
  const dialog = page.getByRole("dialog", { name: "Вход" });
  await dialog.locator("input[type=email]").fill(user.email);
  await dialog.locator("input[type=checkbox]").check();
  await dialog.getByRole("button", { name: "Получить код" }).click();
  await expect(dialog.getByLabel("Код из письма")).toBeVisible();
  const link = await admin<{ email_otp?: string; properties?: { email_otp?: string } }>("POST", "/auth/v1/admin/generate_link", {
    type: "magiclink",
    email: user.email,
  });
  const code = link.email_otp ?? link.properties?.email_otp;
  if (!code) throw new Error("тестовый проект не вернул код входа");
  await dialog.getByLabel("Код из письма").fill(code);
  await dialog.getByRole("button", { name: "Войти", exact: true }).click();
  await expect(dialog).toHaveCount(0, { timeout: 20_000 });
}

/** Ждёт, пока всё отправится на сервер. */
export async function waitSynced(page: Page): Promise<void> {
  await tab(page, "Настройки");
  await expect(page.getByText("Все данные сохранены в аккаунте")).toBeVisible({ timeout: 30_000 });
}

/** Строки привычек на вкладке «Привычки» в режиме «День». */
export function habitRows(page: Page): Locator {
  return page.locator("main ul li button[aria-pressed]");
}

/** Названия привычек на экране; отмеченные — с «✓» в конце. */
export async function shownHabits(page: Page): Promise<string[]> {
  await tab(page, "Привычки");
  await expect(page.getByRole("tab", { name: "День" })).toBeVisible();
  // Одним обращением к странице: список может перерисоваться, пока его читают по строке.
  return habitRows(page).evaluateAll((rows) =>
    rows.map((row) => {
      const name = (row.querySelector("span.truncate")?.textContent ?? "").replace(/\s+/g, " ").trim();
      return name + (row.getAttribute("aria-pressed") === "true" ? " ✓" : "");
    }),
  );
}

/** Открывает окно новых привычек, выбирает готовые и подтверждает. */
export async function addHabits(page: Page, names: string[], first = false): Promise<void> {
  await page.getByRole("button", { name: first ? "Добавить привычки" : "Добавить привычку" }).click();
  const dialog = page.getByRole("dialog");
  for (const name of names) await dialog.getByRole("button", { name }).click();
  await dialog.locator("button.w-full").last().click();
  await expect(dialog).toHaveCount(0);
}

/** Привычки и число отметок пользователя на сервере. */
export async function serverHabits(userId: string): Promise<{ names: string[]; checks: number }> {
  const habits = await sql<{ name: string }>("select name from public.habits where user_id = $1 order by position, name", [userId]);
  const [{ n }] = await sql<{ n: number }>("select count(*)::int n from public.habit_checks where user_id = $1", [userId]);
  return { names: habits.map((h) => h.name), checks: n };
}

/** Сегодня по часам этой машины — так же считает приложение в браузере. */
export function today(): string {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}
