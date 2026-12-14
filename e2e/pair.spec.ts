import { expect, test, type Page } from "@playwright/test";
import { createUser, deleteUser, hasBackend, newDevice, signIn, sql, tab, today, type TestUser } from "./helpers";

test.skip(!hasBackend, "нужны ключи тестового проекта Supabase в .env.local");

const SECRET_NOTE = "СЕКРЕТНАЯ ЗАМЕТКА";

let owner: TestUser | undefined;
let partner: TestUser | undefined;

test.afterEach(async () => {
  await deleteUser(owner);
  await deleteUser(partner);
  owner = partner = undefined;
});

/** Экран партнёра обновляется по кнопке — нажимаем, пока не появится нужное. */
async function refreshUntil(page: Page, check: () => Promise<void>): Promise<void> {
  await expect(async () => {
    await page.getByRole("button", { name: "Обновить" }).click();
    await check();
  }).toPass({ timeout: 30_000, intervals: [1000, 2000, 3000] });
}

test("пара: партнёр видит только то, что включила владелица, и теряет доступ после отключения", async ({ browser }) => {
  owner = await createUser({ name: "Аня", birthDate: "1995-01-01" });
  partner = await createUser({ name: "Иван", birthDate: "1994-01-01" });
  const ownerId = owner.id;
  const partnerId = partner.id;

  // У владелицы есть данные: месячные и журнал дня с личной заметкой и температурой.
  const day = today();
  await sql("insert into public.periods (user_id, start_date, end_date) values ($1, ($2::date - 10)::date, ($2::date - 6)::date)", [ownerId, day]);
  await sql(
    "insert into public.day_logs (user_id, date, symptoms, moods, note, temperature) values ($1, $2, '{headache}', '{calm}', $3, 36.6)",
    [ownerId, day, SECRET_NOTE],
  );

  const o = await newDevice(browser);
  await o.page.getByRole("button", { name: "У меня уже есть аккаунт — войти" }).click();
  await signIn(o.page, owner);
  await expect(o.page.getByText("день цикла")).toBeVisible({ timeout: 30_000 });
  // Приложение владелицы само кладёт на сервер опорные даты прогноза для партнёра.
  await expect
    .poll(async () => (await sql("select 1 from public.predictions where user_id = $1", [ownerId])).length, { timeout: 30_000 })
    .toBe(1);

  // Владелица получает одноразовый код; в базе лежит только его хэш.
  await tab(o.page, "Пара");
  await o.page.getByRole("button", { name: "Получить код приглашения" }).click();
  const code = (await o.page.locator("main p.text-3xl").innerText()).trim();
  expect(code).toMatch(/^[A-Z2-9]{8}$/);
  expect(
    await sql("select code_hash = convert_to($2, 'UTF8') as plain from public.invite_codes where owner_id = $1", [ownerId, code]),
  ).toEqual([{ plain: false }]);

  // Партнёр входит по кнопке «Я партнёр» и сразу попадает во вкладку «Пара».
  const p = await newDevice(browser);
  await p.page.getByRole("button", { name: "Я партнёр — у меня есть код" }).click();
  await signIn(p.page, partner);
  const main = p.page.locator("main");
  await expect(p.page.getByRole("heading", { name: "У меня есть код" })).toBeVisible({ timeout: 30_000 });

  // Неверный код не подключает.
  await p.page.getByLabel("Код приглашения").fill("ZZZZZZZZ");
  await p.page.getByRole("button", { name: "Подключиться" }).click();
  await expect(p.page.getByText("Код неверный или устарел")).toBeVisible();

  // Верный код можно ввести строчными буквами; подключение ждёт подтверждения.
  await p.page.getByLabel("Код приглашения").fill(code.toLowerCase());
  await p.page.getByRole("button", { name: "Подключиться" }).click();
  await expect(p.page.getByRole("heading", { name: "Ждём подтверждения" })).toBeVisible();
  // До подтверждения данные партнёру не отдавались ни разу.
  expect(await sql("select 1 from public.access_log where viewer_id = $1", [partnerId])).toHaveLength(0);

  // Владелица видит запрос и разрешает. По умолчанию открыт только прогноз.
  await expect(o.page.getByRole("heading", { name: "Иван хочет подключиться" })).toBeVisible({ timeout: 20_000 });
  await o.page.getByRole("button", { name: "Разрешить" }).click();
  await expect(o.page.getByRole("heading", { name: "Что видит Иван" })).toBeVisible();
  const sw = (label: string) => o.page.getByRole("switch", { name: label });
  await expect(sw("Фаза и прогноз месячных")).toHaveAttribute("aria-checked", "true");
  for (const label of ["Фертильные дни и овуляция", "Даты месячных", "Настроение из журнала", "Симптомы из журнала"]) {
    await expect(sw(label)).toHaveAttribute("aria-checked", "false");
  }

  // Партнёр: экран открывается сам; видны фаза и прогноз — и ничего больше.
  await expect(p.page.getByRole("heading", { name: "Аня", level: 1 })).toBeVisible({ timeout: 30_000 });
  await expect(main.getByText("день цикла")).toBeVisible();
  await expect(main.getByText("Следующие месячные")).toBeVisible();
  await expect(main.getByText("Фертильное окно")).toHaveCount(0);
  await expect(main.getByText("Последние месячные")).toHaveCount(0);
  await expect(main.getByText("Последние дни")).toHaveCount(0);
  await expect(main).not.toContainText("Головная боль");
  await expect(main).not.toContainText("Спокойствие");
  // Вкладок своего цикла у партнёра нет.
  await expect(p.page.getByRole("navigation").getByRole("button", { name: "Сегодня" })).toHaveCount(0);
  await expect(p.page.getByRole("navigation").getByRole("button", { name: "Календарь" })).toHaveCount(0);

  // Владелица включает симптомы — партнёр видит симптомы, но не настроение.
  await sw("Симптомы из журнала").click();
  await refreshUntil(p.page, async () => {
    await expect(main.getByText("Головная боль")).toBeVisible({ timeout: 2000 });
  });
  await expect(main).not.toContainText("Спокойствие");

  // Включает даты месячных и фертильные дни.
  await sw("Даты месячных").click();
  await sw("Фертильные дни и овуляция").click();
  await refreshUntil(p.page, async () => {
    await expect(main.getByText("Последние месячные")).toBeVisible({ timeout: 2000 });
    await expect(main.getByText("Фертильное окно")).toBeVisible({ timeout: 2000 });
  });

  // Выключает симптомы — у партнёра они пропадают.
  await sw("Симптомы из журнала").click();
  await refreshUntil(p.page, async () => {
    await expect(main.getByText("Головная боль")).toHaveCount(0, { timeout: 2000 });
  });

  // Даже когда открыты и симптомы, и настроение, личная заметка и температура партнёру не уходят.
  await sw("Симптомы из журнала").click();
  await sw("Настроение из журнала").click();
  await refreshUntil(p.page, async () => {
    await expect(main.getByText("Спокойствие")).toBeVisible({ timeout: 2000 });
  });
  const answer = p.page.waitForResponse((r) => r.url().includes("/rpc/get_partner_view") && r.status() === 200);
  await p.page.getByRole("button", { name: "Обновить" }).click();
  const response = await answer;
  const body = await response.text();
  expect(body).toContain("headache");
  expect(body).toContain("calm");
  expect(body).not.toContain(SECRET_NOTE);
  expect(body).not.toContain("36.6");
  expect(body).not.toContain("temperature");
  expect(body).not.toContain("note");
  await expect(main).not.toContainText(SECRET_NOTE);

  // Прямой запрос партнёра к таблицам владелицы, в обход приложения: правила доступа не отдают ни строки.
  const request = response.request();
  const headers = { apikey: (await request.headerValue("apikey"))!, authorization: (await request.headerValue("authorization"))! };
  expect(headers.authorization).toMatch(/^Bearer /);
  const rest = response.url().slice(0, response.url().indexOf("/rpc/"));
  for (const table of ["day_logs", "periods", "predictions", "daily_status", "habits"]) {
    const direct = await fetch(`${rest}/${table}?user_id=eq.${ownerId}&select=*`, { headers });
    expect(direct.status, table).toBe(200);
    expect(await direct.json(), table).toEqual([]);
  }
  // Свои строки тем же способом партнёр получает — значит, запрос рабочий, а пусто именно из-за правил.
  const own = await fetch(`${rest}/profiles?select=id`, { headers });
  expect(await own.json()).toEqual([{ id: partnerId }]);

  // Просмотры записаны в журнал, который видит владелица.
  const [{ n: views }] = await sql<{ n: number }>("select count(*)::int n from public.access_log where viewer_id = $1", [partnerId]);
  expect(views).toBeGreaterThan(0);
  await o.page.reload();
  await tab(o.page, "Пара");
  await expect(o.page.getByText("Последний раз смотрел(а) ваши данные")).toBeVisible({ timeout: 20_000 });

  // Владелица отключает партнёра — он сразу теряет доступ.
  await o.page.getByRole("button", { name: "Отключить партнёра" }).click();
  await o.page.getByRole("button", { name: "Отключить партнёра" }).click();
  await expect(o.page.getByRole("heading", { name: "Пригласить партнёра" })).toBeVisible();
  await p.page.getByRole("button", { name: "Обновить" }).click();
  await expect(p.page.getByRole("heading", { name: "У меня есть код" })).toBeVisible({ timeout: 20_000 });
  await expect(main).not.toContainText("день цикла");
  const after = await fetch(`${rest}/rpc/get_partner_view`, { method: "POST", headers: { ...headers, "content-type": "application/json" }, body: "{}" });
  expect(await after.json()).toBeNull();

  // Использованный код второй раз не срабатывает.
  await p.page.getByLabel("Код приглашения").fill(code);
  await p.page.getByRole("button", { name: "Подключиться" }).click();
  await expect(p.page.getByText("Код неверный или устарел")).toBeVisible();

  await o.context.close();
  await p.context.close();
});
