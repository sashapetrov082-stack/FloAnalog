// Чтение и запись данных аккаунта в Supabase. Доступ ограничен правилами RLS:
// клиент видит и меняет только свои строки.

import type { SupabaseClient } from "@supabase/supabase-js";
import type { GuestData } from "@/lib/guest/store";
import { parseGuestData, parseMode, parseTemperature } from "@/lib/guest/store";
import type { DayLog, DayLogs } from "@/lib/journal";
import type { SyncOps } from "./diff";

function check<T>(result: { data: T; error: { message: string } | null }): T {
  if (result.error) throw new Error(result.error.message);
  return result.data;
}

function rows<T>(result: { data: T | null; error: { message: string } | null }): T {
  const data = check(result);
  if (data === null) throw new Error("Пустой ответ сервера");
  return data;
}

/** Таблицы ещё нет (не выполнена миграция) — для необязательных частей вроде привычек. */
function missingTable(error: { code?: string } | null): boolean {
  return error?.code === "42P01" || error?.code === "PGRST205";
}

/** Сколько строк просим за один запрос. Сервер может отдать и меньше — поэтому сверяемся с общим числом. */
export const PAGE_SIZE = 1000;

interface Page<T> {
  data: T[] | null;
  error: { message: string; code?: string } | null;
  count: number | null;
}

/**
 * Все строки запроса. Сервер отдаёт не больше 1000 строк за раз, поэтому читаем частями,
 * пока не наберётся общее число. Запрос должен идти с `{ count: "exact" }` и постоянным порядком строк.
 * null — таблицы ещё нет (не выполнена миграция).
 */
export async function fetchAll<T>(page: (from: number, to: number) => PromiseLike<Page<T>>): Promise<T[] | null> {
  const all: T[] = [];
  for (;;) {
    const result = await page(all.length, all.length + PAGE_SIZE - 1);
    if (missingTable(result.error)) return null;
    const chunk = rows(result);
    all.push(...chunk);
    if (chunk.length === 0 || all.length >= (result.count ?? Infinity)) return all;
  }
}

async function fetchHabits(sb: SupabaseClient, userId: string): Promise<Pick<GuestData, "habits" | "habitChecks">> {
  const [habits, checks] = await Promise.all([
    // Привычек не больше двадцати — здесь хватает одного запроса.
    sb.from("habits").select("id, name, emoji, goal, position").eq("user_id", userId),
    fetchAll<{ habit_id: string; date: string }>((from, to) =>
      sb
        .from("habit_checks")
        .select("habit_id, date", { count: "exact" })
        .eq("user_id", userId)
        .order("date")
        .order("habit_id")
        .range(from, to),
    ),
  ]);
  if (missingTable(habits.error) || checks === null) return {};
  const habitChecks: Record<string, string[]> = {};
  for (const c of checks) (habitChecks[c.date] ??= []).push(c.habit_id);
  return { habits: rows(habits), habitChecks };
}

function required<T>(list: T[] | null): T[] {
  if (list === null) throw new Error("На сервере нет нужной таблицы");
  return list;
}

export async function fetchAccountData(sb: SupabaseClient, userId: string): Promise<GuestData> {
  const [profile, periods, logs, habits] = await Promise.all([
    sb.from("profiles").select("*").eq("id", userId).single(),
    fetchAll<{ start_date: string; end_date: string | null }>((from, to) =>
      sb
        .from("periods")
        .select("start_date, end_date", { count: "exact" })
        .eq("user_id", userId)
        .order("start_date")
        .range(from, to),
    ),
    fetchAll<{
      date: string;
      flow: DayLog["flow"];
      symptoms: string[] | null;
      moods: string[] | null;
      note: string | null;
      temperature: unknown;
      ovulation_test: DayLog["ovulationTest"];
    }>((from, to) =>
      sb
        .from("day_logs")
        .select("date, flow, symptoms, moods, note, temperature, ovulation_test", { count: "exact" })
        .eq("user_id", userId)
        .order("date")
        .range(from, to),
    ),
    fetchHabits(sb, userId),
  ]);
  const p = rows(profile);
  const dayLogs: DayLogs = {};
  for (const l of required(logs)) {
    dayLogs[l.date] = {
      flow: l.flow,
      symptoms: l.symptoms ?? [],
      moods: l.moods ?? [],
      note: l.note ?? "",
      // numeric из Postgres приходит строкой.
      temperature: parseTemperature(l.temperature),
      ovulationTest: l.ovulation_test ?? null,
    };
  }
  const data = parseGuestData({
    version: 2,
    settings: {
      cycleLength: p.avg_cycle_length,
      periodLength: p.avg_period_length,
      mode: parseMode(p.mode),
      pregnancyLmp: p.pregnancy_lmp ?? null,
    },
    periods: required(periods).map((r) => ({ start: r.start_date, end: r.end_date })),
    dayLogs,
    ...habits,
  });
  if (!data) throw new Error("Сервер вернул данные в неожиданном формате");
  return data;
}

export async function pushOps(sb: SupabaseClient, userId: string, ops: SyncOps): Promise<void> {
  if (ops.settings) {
    check(
      await sb
        .from("profiles")
        .update({
          avg_cycle_length: ops.settings.cycleLength,
          avg_period_length: ops.settings.periodLength,
          mode: ops.settings.mode ?? "cycle",
          // Колонка появилась позже (миграция 20261022000000_pregnancy) — шлём, только если она нужна.
          ...(ops.settings.mode === "pregnancy" || ops.settings.pregnancyLmp
            ? { pregnancy_lmp: ops.settings.pregnancyLmp ?? null }
            : {}),
        })
        .eq("id", userId),
    );
  }
  // Сначала удаления: перенос начала месячных — это удаление старой строки и вставка новой.
  if (ops.deletePeriodStarts.length > 0) {
    check(await sb.from("periods").delete().eq("user_id", userId).in("start_date", ops.deletePeriodStarts));
  }
  if (ops.upsertPeriods.length > 0) {
    check(
      await sb.from("periods").upsert(
        ops.upsertPeriods.map((p) => ({ user_id: userId, start_date: p.start, end_date: p.end ?? null })),
        { onConflict: "user_id,start_date" },
      ),
    );
  }
  if (ops.deleteLogDates.length > 0) {
    check(await sb.from("day_logs").delete().eq("user_id", userId).in("date", ops.deleteLogDates));
  }
  if (ops.upsertLogs.length > 0) {
    check(
      await sb.from("day_logs").upsert(
        ops.upsertLogs.map(([date, l]) => ({
          user_id: userId,
          date,
          flow: l.flow ?? null,
          symptoms: l.symptoms,
          moods: l.moods,
          note: l.note || null,
          temperature: l.temperature ?? null,
          ovulation_test: l.ovulationTest ?? null,
          updated_at: new Date().toISOString(),
        })),
        { onConflict: "user_id,date" },
      ),
    );
  }
  if (ops.upsertHabits.length > 0) {
    check(
      await sb.from("habits").upsert(
        ops.upsertHabits.map((h) => ({
          id: h.id,
          user_id: userId,
          name: h.name,
          emoji: h.emoji || null,
          goal: h.goal,
          position: h.position,
          updated_at: new Date().toISOString(),
        })),
        { onConflict: "id" },
      ),
    );
  }
  if (ops.addChecks.length > 0) {
    check(
      await sb.from("habit_checks").upsert(
        ops.addChecks.map(([habitId, date]) => ({ user_id: userId, habit_id: habitId, date })),
        { onConflict: "habit_id,date", ignoreDuplicates: true },
      ),
    );
  }
  for (const [habitId, date] of ops.removeChecks) {
    check(await sb.from("habit_checks").delete().eq("habit_id", habitId).eq("date", date));
  }
  if (ops.deleteHabitIds.length > 0) {
    check(await sb.from("habits").delete().in("id", ops.deleteHabitIds));
  }
}

/** Отмечает согласие на обработку данных о здоровье (один раз, при первом входе). */
export async function recordHealthConsent(sb: SupabaseClient, userId: string): Promise<void> {
  check(
    await sb
      .from("profiles")
      .update({ health_data_consent_at: new Date().toISOString() })
      .eq("id", userId)
      .is("health_data_consent_at", null),
  );
}

export async function deleteAccount(sb: SupabaseClient): Promise<void> {
  check(await sb.rpc("delete_my_account"));
}
