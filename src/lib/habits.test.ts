import { describe, expect, it } from "vitest";
import {
  dayProgress,
  habitMonthStats,
  monthDays,
  monthSummary,
  moveHabit,
  removeHabit,
  shiftMonth,
  sortHabits,
  streak,
  toggleCheck,
  totalChecks,
  weekdayIndex,
  weekWindow,
  type Habit,
  type HabitChecks,
} from "./habits";

const water: Habit = { id: "w", name: "Вода", emoji: "💧", goal: 31, position: 0 };
const read: Habit = { id: "r", name: "Читать", emoji: "📚", goal: 10, position: 1 };

describe("привычки", () => {
  it("отметка и снятие, пустые дни удаляются", () => {
    let c: HabitChecks = {};
    c = toggleCheck(c, "2026-01-05", "w");
    c = toggleCheck(c, "2026-01-05", "r");
    expect(c).toEqual({ "2026-01-05": ["w", "r"] });
    c = toggleCheck(toggleCheck(c, "2026-01-05", "w"), "2026-01-05", "r");
    expect(c).toEqual({});
  });

  it("серия: подряд до сегодня, или до вчера, если сегодня ещё не отмечено", () => {
    const c: HabitChecks = { "2026-01-03": ["w"], "2026-01-04": ["w"], "2026-01-05": ["w"], "2026-01-01": ["w"] };
    expect(streak(c, "w", "2026-01-05")).toBe(3);
    expect(streak(c, "w", "2026-01-06")).toBe(3);
    expect(streak(c, "w", "2026-01-07")).toBe(0);
  });

  it("статистика привычки за месяц: цель можно перевыполнить", () => {
    const c: HabitChecks = Object.fromEntries(monthDays(2026, 1).slice(0, 16).map((d) => [d, ["r"]]));
    const s = habitMonthStats(read, c, 2026, 1, "2026-01-20");
    expect([s.done, s.goal, s.ratio]).toEqual([16, 10, 1.6]);
    expect(monthDays(2026, 2)).toHaveLength(28);
  });

  it("проценты по дням, неделям и месяцу — без будущих дней", () => {
    const c: HabitChecks = {
      "2026-01-01": ["w", "r"],
      "2026-01-02": ["w"],
      "2026-01-08": ["w"],
      "2026-01-20": ["w", "r"], // будущее — не считается
    };
    const m = monthSummary([water, read], c, 2026, 1, "2026-01-10");
    expect(m.days[0].percent).toBe(1);
    expect(m.days[1].percent).toBe(0.5);
    expect(m.days[19].percent).toBeNull();
    expect(m.percent).toBeCloseTo(4 / 20);
    expect(monthSummary([], c, 2026, 1, "2026-01-10").percent).toBeNull();
  });

  it("цель «31 раз» в коротком месяце — каждый день этого месяца", () => {
    const c: HabitChecks = Object.fromEntries(monthDays(2026, 4).map((d) => [d, ["w"]]));
    const s = habitMonthStats(water, c, 2026, 4, "2026-04-30");
    expect([s.done, s.goal, s.ratio]).toEqual([30, 30, 1]);
    expect(habitMonthStats(water, {}, 2026, 2, "2026-02-10").goal).toBe(28);
    expect(habitMonthStats(read, {}, 2026, 2, "2026-02-10").goal).toBe(10);
  });

  it("лента из семи дней заканчивается сегодня и листается назад целыми окнами", () => {
    expect(weekdayIndex("2026-12-14")).toBe(0);
    expect(weekdayIndex("2026-12-20")).toBe(6);
    const current = ["2026-12-08", "2026-12-09", "2026-12-10", "2026-12-11", "2026-12-12", "2026-12-13", "2026-12-14"];
    expect(weekWindow("2026-12-14", "2026-12-14")).toEqual(current);
    // Любой день окна даёт то же окно — выбор дня не сдвигает ленту.
    expect(weekWindow("2026-12-08", "2026-12-14")).toEqual(current);
    expect(weekWindow("2026-12-07", "2026-12-14").at(-1)).toBe("2026-12-07");
    expect(weekWindow("2026-12-07", "2026-12-14")[0]).toBe("2026-12-01");
    // Стык лет и дата из будущего.
    expect(weekWindow("2026-12-30", "2027-01-02")).toContain("2027-01-01");
    expect(weekWindow("2026-12-20", "2026-12-14")).toEqual(current);
  });

  it("сдвиг на месяц: число сохраняется или прижимается к концу месяца", () => {
    expect(shiftMonth("2026-12-14", -1)).toBe("2026-11-14");
    expect(shiftMonth("2026-03-31", -1)).toBe("2026-02-28");
    expect(shiftMonth("2028-03-31", -1)).toBe("2028-02-29");
    expect(shiftMonth("2026-12-14", 1)).toBe("2027-01-14");
    expect(shiftMonth("2026-01-31", -1)).toBe("2025-12-31");
    expect(shiftMonth("2026-01-31", 1)).toBe("2026-02-28");
  });

  it("отметки за день считаются только по существующим привычкам", () => {
    const c: HabitChecks = { "2026-01-05": ["w", "удалённая"], "2026-01-06": ["w", "r"], "2026-01-07": ["r"] };
    expect(dayProgress([water, read], c, "2026-01-05")).toEqual({ done: 1, total: 2 });
    expect(dayProgress([water, read], c, "2026-01-08")).toEqual({ done: 0, total: 2 });
    expect(totalChecks(c, "w")).toBe(2);
    expect(totalChecks(c, "нет")).toBe(0);
  });

  it("удаление вместе с отметками и порядок", () => {
    const r = removeHabit([water, read], { "2026-01-01": ["w", "r"], "2026-01-02": ["r"] }, "r");
    expect(r).toEqual({ habits: [water], checks: { "2026-01-01": ["w"] } });
    const moved = moveHabit([water, read], "r", -1);
    expect(sortHabits(moved).map((h) => h.id)).toEqual(["r", "w"]);
    expect(moveHabit([water, read], "w", -1)).toEqual([water, read]);
  });
});
