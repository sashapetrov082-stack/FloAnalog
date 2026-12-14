import { expect, test } from "@playwright/test";
import { habitRows, shownHabits, skipOnboarding, tab } from "./helpers";

// Гостевой режим: сервер не нужен, данные лежат на устройстве.

test("первый запуск: день выбирается в календаре, год не спрашивается", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Начать" }).click();
  const main = page.locator("main");

  await expect(page.locator("input[type=date]")).toHaveCount(0);
  // В заголовке календаря только название месяца.
  await expect(main.locator("h2")).toHaveText(/^[А-Яа-яё]+$/);
  await expect(main.getByRole("button", { name: "Дальше" })).toBeDisabled();
  await expect(main.getByRole("button", { name: "Следующий месяц" })).toBeDisabled();

  // Сегодня выбрать можно всегда; подпись называет день без года.
  await main.locator("button[aria-label$=', сегодня']").click();
  await expect(main.locator("p[aria-live]")).toHaveText(/^Первый день: [а-яё]+, \d{1,2} [а-яё]+$/);
  await main.getByRole("button", { name: "Дальше" }).click();
  await main.getByRole("button", { name: "Дальше" }).click();
  await main.getByRole("button", { name: "Готово" }).click();
  await expect(page.getByText("день цикла")).toBeVisible();
});

test("привычки: выбор можно снять, крестик ничего не добавляет", async ({ page }) => {
  await page.goto("/");
  await skipOnboarding(page);
  await tab(page, "Привычки");
  await page.getByRole("button", { name: "Добавить привычки" }).click();
  const dialog = page.getByRole("dialog");
  const confirm = dialog.locator("button.w-full").last();
  await expect(confirm).toHaveText("Ничего не выбрано");
  await expect(confirm).toBeDisabled();

  const water = dialog.getByRole("button", { name: "Пить воду" });
  await water.click();
  await expect(confirm).toHaveText("Добавить 1 привычку");
  await water.click();
  await expect(water).toHaveAttribute("aria-pressed", "false");
  await expect(confirm).toBeDisabled();

  await water.click();
  await dialog.getByRole("button", { name: "Медитация" }).click();
  await dialog.getByRole("button", { name: "Закрыть, ничего не добавляя" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Добавить привычки" })).toBeVisible();
});

test("привычки: добавить, отметить, изменить, удалить — и всё переживает перезагрузку", async ({ page }) => {
  await page.goto("/");
  await skipOnboarding(page);
  await tab(page, "Привычки");
  await page.getByRole("button", { name: "Добавить привычки" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "Пить воду" }).click();
  await dialog.getByRole("button", { name: "Медитация" }).click();
  await dialog.getByLabel("Название").fill("Зарядка");
  await dialog.getByRole("radio", { name: "💪" }).click();
  await dialog.locator("button.w-full").last().click();
  expect(await shownHabits(page)).toEqual(["💧 Пить воду", "🧘 Медитация", "💪 Зарядка"]);

  await habitRows(page).nth(0).click();
  await expect(page.locator("main").getByText("Выполнено 1 из 3")).toBeVisible();
  await habitRows(page).nth(1).click();
  await habitRows(page).nth(2).click();
  await expect(page.locator("main").getByText("Всё выполнено · 3 из 3")).toBeVisible();
  await habitRows(page).nth(2).click();

  // Месяц: день открывается нажатием, в будущее листать нельзя.
  await page.getByRole("tab", { name: "Месяц" }).click();
  await expect(page.getByRole("button", { name: "Следующий месяц" })).toBeDisabled();
  await page.locator("main button[aria-label$=', сегодня']").click();
  await expect(page.getByRole("tab", { name: "День" })).toHaveAttribute("aria-selected", "true");

  // Экран привычки: отметка в её календаре, новое название, порядок.
  await page.getByRole("button", { name: "Зарядка: история и настройки" }).click();
  const detail = page.getByRole("dialog");
  const cell = detail.locator("button[aria-label$=', сегодня']");
  await expect(cell).toHaveAttribute("aria-pressed", "false");
  await cell.click();
  await expect(cell).toHaveAttribute("aria-pressed", "true");
  await detail.getByLabel("Название").fill("Зарядка утром");
  await detail.getByRole("button", { name: "↑ Выше" }).click();
  await detail.getByRole("button", { name: "Готово" }).click();
  expect(await shownHabits(page)).toEqual(["💧 Пить воду ✓", "💪 Зарядка утром ✓", "🧘 Медитация ✓"]);

  await page.reload();
  expect(await shownHabits(page)).toEqual(["💧 Пить воду ✓", "💪 Зарядка утром ✓", "🧘 Медитация ✓"]);

  await page.getByRole("button", { name: "Медитация: история и настройки" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Удалить привычку" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Удалить", exact: true }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(await shownHabits(page)).toEqual(["💧 Пить воду ✓", "💪 Зарядка утром ✓"]);
});

for (const width of [320, 360]) {
  test(`привычки на ширине ${width}: ничего не вылезает, нажимать удобно`, async ({ page }) => {
    await page.setViewportSize({ width, height: 760 });
    await page.goto("/");
    await skipOnboarding(page);
    await tab(page, "Привычки");
    await page.getByRole("button", { name: "Добавить привычки" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Пить воду" }).click();

    const check = async (where: string) => {
      const report = await page.evaluate(() => {
        const small = [...document.querySelectorAll<HTMLElement>("main button, [role=dialog] button")]
          .filter((b) => b.offsetParent !== null)
          .map((b) => ({ label: b.getAttribute("aria-label") ?? b.innerText.trim().slice(0, 30), box: b.getBoundingClientRect() }))
          .filter((b) => b.box.width < 40 || b.box.height < 40)
          .map((b) => `${b.label} ${Math.round(b.box.width)}×${Math.round(b.box.height)}`);
        return { small, overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth };
      });
      expect(report.overflow, `${where}: страница шире экрана`).toBeLessThanOrEqual(0);
      expect(report.small, `${where}: кнопки меньше 40 px`).toEqual([]);
    };

    await check("окно добавления");
    await page.getByRole("dialog").locator("button.w-full").last().click();
    await check("день");
    await page.getByRole("tab", { name: "Месяц" }).click();
    await check("месяц");
    await page.getByRole("button", { name: /Пить воду: .*история и настройки/ }).click();
    await check("экран привычки");
  });
}
