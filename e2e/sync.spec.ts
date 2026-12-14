import { expect, test } from "@playwright/test";
import {
  addHabits,
  createUser,
  deleteUser,
  habitRows,
  hasBackend,
  newDevice,
  serverHabits,
  shownHabits,
  signIn,
  skipOnboarding,
  sql,
  tab,
  waitSynced,
  type TestUser,
} from "./helpers";

test.skip(!hasBackend, "нужны ключи тестового проекта Supabase в .env.local");

let user: TestUser | undefined;

test.beforeEach(async () => {
  user = await createUser();
});

test.afterEach(async () => {
  await deleteUser(user);
  user = undefined;
});

test("привычки синхронизируются между устройствами", async ({ browser }) => {
  const u = user!;

  // А: гость добавляет привычки и входит в аккаунт — они переезжают на сервер.
  const a = await newDevice(browser);
  await skipOnboarding(a.page);
  await tab(a.page, "Привычки");
  await addHabits(a.page, ["Пить воду", "Медитация", "Тренировка"], true);
  await habitRows(a.page).nth(0).click();
  expect(await serverHabits(u.id)).toEqual({ names: [], checks: 0 });
  await tab(a.page, "Настройки");
  await a.page.getByRole("button", { name: "Войти или создать аккаунт" }).click();
  await signIn(a.page, u);
  await waitSynced(a.page);
  expect(await serverHabits(u.id)).toEqual({ names: ["Пить воду", "Медитация", "Тренировка"], checks: 1 });

  // Б: входит в тот же аккаунт и видит то же самое.
  const b = await newDevice(browser);
  await b.page.getByRole("button", { name: "У меня уже есть аккаунт — войти" }).click();
  await signIn(b.page, u);
  expect(await shownHabits(b.page)).toEqual(["💧 Пить воду ✓", "🧘 Медитация", "💪 Тренировка"]);

  // Б: отметка, новое название, удаление.
  await habitRows(b.page).nth(1).click();
  await b.page.getByRole("button", { name: "Тренировка: история и настройки" }).click();
  await b.page.getByRole("dialog").getByLabel("Название").fill("Тренировка дома");
  await b.page.getByRole("dialog").getByRole("button", { name: "Готово" }).click();
  await b.page.getByRole("button", { name: "Пить воду: история и настройки" }).click();
  await b.page.getByRole("dialog").getByRole("button", { name: "Удалить привычку" }).click();
  await b.page.getByRole("dialog").getByRole("button", { name: "Удалить", exact: true }).click();
  await waitSynced(b.page);
  expect(await serverHabits(u.id)).toEqual({ names: ["Медитация", "Тренировка дома"], checks: 1 });

  // А: после перезагрузки видит изменения Б; удалённое не возвращается ни на экран, ни на сервер.
  await a.page.reload();
  await waitSynced(a.page);
  expect(await shownHabits(a.page)).toEqual(["🧘 Медитация ✓", "💪 Тренировка дома"]);
  expect((await serverHabits(u.id)).names).toEqual(["Медитация", "Тренировка дома"]);

  await a.context.close();
  await b.context.close();
});

test("правка во время загрузки не возвращает удалённое на другом устройстве", async ({ browser }) => {
  const u = user!;
  const a = await newDevice(browser);
  await skipOnboarding(a.page);
  await tab(a.page, "Привычки");
  await addHabits(a.page, ["Медитация", "Тренировка"], true);
  await tab(a.page, "Настройки");
  await a.page.getByRole("button", { name: "Войти или создать аккаунт" }).click();
  await signIn(a.page, u);
  await waitSynced(a.page);

  // Б: удаляет одну привычку и добавляет другую.
  const b = await newDevice(browser);
  await b.page.getByRole("button", { name: "У меня уже есть аккаунт — войти" }).click();
  await signIn(b.page, u);
  await tab(b.page, "Привычки");
  await b.page.getByRole("button", { name: "Медитация: история и настройки" }).click();
  await b.page.getByRole("dialog").getByRole("button", { name: "Удалить привычку" }).click();
  await b.page.getByRole("dialog").getByRole("button", { name: "Удалить", exact: true }).click();
  await addHabits(b.page, ["Читать книгу"]);
  await waitSynced(b.page);
  expect(await serverHabits(u.id)).toEqual({ names: ["Тренировка", "Читать книгу"], checks: 0 });

  // А: открывает приложение со старой копией и ставит отметку, пока данные сервера ещё не пришли.
  const held: (() => Promise<void>)[] = [];
  let holding = true;
  await a.page.route("**/rest/v1/**", (route) => {
    if (holding && route.request().method() === "GET") held.push(() => route.continue());
    else return route.continue();
  });
  await a.page.reload({ waitUntil: "domcontentloaded" });
  await tab(a.page, "Привычки");
  await habitRows(a.page).filter({ hasText: "Тренировка" }).click();
  await a.page.waitForTimeout(1500);
  holding = false;
  await Promise.all(held.map((go) => go()));
  await a.page.unroute("**/rest/v1/**");

  await expect.poll(async () => (await serverHabits(u.id)).checks, { timeout: 30_000 }).toBe(1);
  await waitSynced(a.page);
  expect(await serverHabits(u.id)).toEqual({ names: ["Тренировка", "Читать книгу"], checks: 1 });
  expect(await shownHabits(a.page)).toEqual(["💪 Тренировка ✓", "📚 Читать книгу"]);

  await a.context.close();
  await b.context.close();
});

test("открытое приложение подтягивает изменения с другого устройства, когда к нему возвращаются", async ({ browser }) => {
  const u = user!;
  const a = await newDevice(browser);
  await a.page.getByRole("button", { name: "У меня уже есть аккаунт — войти" }).click();
  await signIn(a.page, u);
  await tab(a.page, "Привычки");
  await addHabits(a.page, ["Медитация"], true);
  await waitSynced(a.page);

  // На «другом устройстве» появляется привычка и отметка.
  const id = crypto.randomUUID();
  await sql("insert into public.habits (id, user_id, name, emoji, goal, position) values ($1, $2, 'Сон до 23:00', '😴', 31, 5)", [id, u.id]);
  await sql("insert into public.habit_checks (user_id, habit_id, date) values ($1, $2, current_date)", [u.id, id]);

  // Приложение не перезагружали: достаточно вернуться в него (чаще раза в 15 секунд сервер не опрашивается).
  await tab(a.page, "Привычки");
  await expect(habitRows(a.page)).toHaveCount(1);
  await a.page.waitForTimeout(16_000);
  await a.page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await expect(habitRows(a.page)).toHaveCount(2, { timeout: 20_000 });
  expect(await shownHabits(a.page)).toEqual(["🧘 Медитация", "😴 Сон до 23:00 ✓"]);

  await a.context.close();
});

test("без сети отметка сохраняется на устройстве и уходит на сервер, когда связь возвращается", async ({ browser }) => {
  const u = user!;
  const a = await newDevice(browser);
  await a.page.getByRole("button", { name: "У меня уже есть аккаунт — войти" }).click();
  await signIn(a.page, u);
  await tab(a.page, "Привычки");
  await addHabits(a.page, ["Медитация"], true);
  await waitSynced(a.page);

  await a.context.setOffline(true);
  await tab(a.page, "Привычки");
  await habitRows(a.page).first().click();
  await tab(a.page, "Настройки");
  await expect(a.page.getByText("Нет связи — изменения отправятся позже")).toBeVisible({ timeout: 30_000 });
  expect((await serverHabits(u.id)).checks).toBe(0);

  await a.context.setOffline(false);
  await expect(a.page.getByText("Все данные сохранены в аккаунте")).toBeVisible({ timeout: 30_000 });
  expect((await serverHabits(u.id)).checks).toBe(1);

  await a.context.close();
});

test("длинная история загружается целиком: больше тысячи отметок", async ({ browser }) => {
  const u = user!;
  for (const [i, name] of ["Вода", "Книга", "Сон"].entries()) {
    await sql("insert into public.habits (id, user_id, name, emoji, goal, position) values ($1, $2, $3, '✅', 31, $4)", [
      crypto.randomUUID(),
      u.id,
      name,
      i,
    ]);
  }
  await sql(
    "insert into public.habit_checks (user_id, habit_id, date) " +
      "select $1::uuid, h.id, (current_date - g)::date from public.habits h cross join generate_series(1, 700) g where h.user_id = $1::uuid",
    [u.id],
  );
  // История журнала и месячных тоже длиннее одной порции.
  await sql(
    "insert into public.day_logs (user_id, date, moods) select $1::uuid, (current_date - g)::date, '{calm}' from generate_series(1, 1200) g",
    [u.id],
  );
  const { checks } = await serverHabits(u.id);
  expect(checks).toBe(2100);

  const a = await newDevice(browser);
  await a.page.getByRole("button", { name: "У меня уже есть аккаунт — войти" }).click();
  await signIn(a.page, u);
  await waitSynced(a.page);
  const cached = await a.page.evaluate(
    (uid) =>
      new Promise<{ checks: number; logs: number }>((resolve, reject) => {
        const open = indexedDB.open("floanalog", 1);
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const request = open.result.transaction("guest", "readonly").objectStore("guest").get(`account:${uid}`);
          request.onsuccess = () => {
            const data = request.result.data;
            const all = Object.values(data.habitChecks ?? {}) as string[][];
            resolve({ checks: all.reduce((sum, ids) => sum + ids.length, 0), logs: Object.keys(data.dayLogs).length });
          };
          request.onerror = () => reject(request.error);
        };
      }),
    u.id,
  );
  expect(cached).toEqual({ checks: 2100, logs: 1200 });

  // Отметка на этом устройстве не стирает старые на сервере.
  await tab(a.page, "Привычки");
  await habitRows(a.page).first().click();
  await waitSynced(a.page);
  expect((await serverHabits(u.id)).checks).toBe(2101);

  await a.context.close();
});
