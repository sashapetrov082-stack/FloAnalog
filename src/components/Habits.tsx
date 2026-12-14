"use client";

import { useEffect, useMemo, useState, type ReactNode } from "react";
import { monthGrid } from "@/lib/cycle/calendar";
import { addDays, compareDates, type IsoDate } from "@/lib/cycle/dates";
import { formatDayMonth, formatLong, formatMonthTitle, formatRange, pluralDays, pluralHabits } from "@/lib/format";
import type { GuestData } from "@/lib/guest/store";
import {
  dayProgress,
  HABIT_EMOJIS,
  HABIT_NAME_MAX,
  HABIT_TEMPLATES,
  habitMonthStats,
  isChecked,
  MAX_HABITS,
  monthSummary,
  moveHabit,
  removeHabit,
  shiftMonth,
  sortHabits,
  toggleCheck,
  totalChecks,
  weekdayIndex,
  weekWindow,
  type Habit,
  type HabitChecks,
} from "@/lib/habits";
import { Button } from "./ui";

const WEEKDAYS = ["Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Вс"];

type NewHabit = Pick<Habit, "name" | "emoji" | "goal">;

function monthOf(date: IsoDate): { year: number; month: number } {
  return { year: Number(date.slice(0, 4)), month: Number(date.slice(5, 7)) };
}

function dayTitle(date: IsoDate, today: IsoDate): string {
  if (date === today) return `Сегодня, ${formatDayMonth(date)}`;
  if (date === addDays(today, -1)) return `Вчера, ${formatDayMonth(date)}`;
  return formatLong(date);
}

/** Закрытие по Esc и блокировка прокрутки фона, пока открыто окно. */
function useDialog(onClose: () => void) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = overflow;
    };
  }, [onClose]);
}

/** Кружок дня: обводка заполняется по доле выполненного, полностью выполненный день — зелёный. */
function Ring({ value, className = "", children }: { value: number | null; className?: string; children: ReactNode }) {
  const full = value !== null && value >= 1;
  return (
    <span
      className={`relative flex aspect-square items-center justify-center rounded-full tabular-nums ${
        full ? "bg-fertile font-semibold text-white" : ""
      } ${className}`}
      style={full ? undefined : { background: `conic-gradient(var(--accent) ${(value ?? 0) * 360}deg, var(--border) 0)` }}
    >
      {!full && <span className="absolute inset-[3px] rounded-full bg-surface" aria-hidden />}
      <span className="relative">{children}</span>
    </span>
  );
}

function MonthNav({ title, onPrev, onNext }: { title: string; onPrev: () => void; onNext: (() => void) | null }) {
  return (
    <div className="flex items-center justify-between">
      <Button variant="ghost" className="px-4" onClick={onPrev} aria-label="Предыдущий месяц">
        ‹
      </Button>
      <h2 className="text-lg font-semibold">{title}</h2>
      <Button variant="ghost" className="px-4" disabled={!onNext} onClick={onNext ?? undefined} aria-label="Следующий месяц">
        ›
      </Button>
    </div>
  );
}

function WeekdayRow() {
  return (
    <div className="grid grid-cols-7 text-center text-xs text-muted" aria-hidden>
      {WEEKDAYS.map((d) => (
        <div key={d} className="py-1">
          {d}
        </div>
      ))}
    </div>
  );
}

export function HabitsTab({ data, today, onChange }: { data: GuestData; today: IsoDate; onChange: (d: GuestData) => void }) {
  const habits = useMemo(() => sortHabits(data.habits ?? []), [data.habits]);
  const checks = useMemo(() => data.habitChecks ?? {}, [data.habitChecks]);
  // Один выбранный день на весь экран: от него считаются и неделя, и месяц.
  const [day, setDay] = useState<IsoDate>(today);
  const [mode, setMode] = useState<"day" | "month">("day");
  const [openId, setOpenId] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);

  const save = (next: { habits?: Habit[]; checks?: HabitChecks }) =>
    onChange({ ...data, habits: next.habits ?? habits, habitChecks: next.checks ?? checks });
  const toggle = (date: IsoDate, id: string) => {
    if (compareDates(date, today) > 0) return;
    save({ checks: toggleCheck(checks, date, id) });
  };
  const pick = (date: IsoDate) => setDay(compareDates(date, today) > 0 ? today : date);
  // Все выбранные привычки добавляются одним сохранением — иначе каждая следующая затёрла бы предыдущую.
  const add = (list: NewHabit[]) => {
    const start = habits.reduce((max, x) => Math.max(max, x.position), -1) + 1;
    const fresh = list
      .slice(0, MAX_HABITS - habits.length)
      .map((h, i) => ({ id: crypto.randomUUID(), ...h, position: Math.min(999, start + i) }));
    if (fresh.length) save({ habits: [...habits, ...fresh] });
  };

  const view = monthOf(day);
  const summary = useMemo(
    () => monthSummary(habits, checks, view.year, view.month, today),
    [habits, checks, view.year, view.month, today],
  );
  const progress = dayProgress(habits, checks, day);
  const opened = habits.find((h) => h.id === openId);

  return (
    <>
      <header className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-sm text-muted">Привычки</p>
          <h1 className="text-2xl font-semibold first-letter:uppercase">
            {habits.length === 0
              ? "Трекер привычек"
              : mode === "day"
                ? dayTitle(day, today)
                : formatMonthTitle(view.year, view.month)}
          </h1>
        </div>
        {habits.length > 0 && (
          <button
            type="button"
            aria-label="Добавить привычку"
            onClick={() => setAdding(true)}
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-accent text-2xl leading-none text-accent-foreground"
          >
            +
          </button>
        )}
      </header>

      {habits.length === 0 ? (
        <section className="flex flex-col gap-4 rounded-3xl border border-border bg-surface p-5">
          <p className="text-base">
            Выберите, что хотите делать регулярно, и отмечайте каждый день одним нажатием. Здесь будет видно, как идёт
            неделя и месяц.
          </p>
          <Button onClick={() => setAdding(true)}>Добавить привычки</Button>
        </section>
      ) : (
        <>
          <div className="flex min-h-11 items-center justify-between gap-3">
            {mode === "month" ? (
              <p className="text-base text-muted">
                {summary.percent === null ? "Отметок пока нет" : `Выполнено ${Math.round(summary.percent * 100)}%`}
              </p>
            ) : progress.done === progress.total ? (
              <p className="text-base font-medium text-fertile">
                Всё выполнено · {progress.done} из {progress.total}
              </p>
            ) : (
              <p className="text-base text-muted">
                Выполнено {progress.done} из {progress.total}
              </p>
            )}
            {day !== today && (
              <button
                type="button"
                onClick={() => setDay(today)}
                className="min-h-11 shrink-0 rounded-full border border-border bg-surface px-4 text-sm"
              >
                К сегодняшнему дню
              </button>
            )}
          </div>

          <div className="grid grid-cols-2 gap-1 rounded-2xl bg-border/60 p-1" role="tablist" aria-label="Вид">
            {(["day", "month"] as const).map((m) => (
              <button
                key={m}
                type="button"
                role="tab"
                aria-selected={mode === m}
                onClick={() => setMode(m)}
                className={`min-h-10 rounded-xl text-sm font-medium transition ${
                  mode === m ? "bg-surface text-foreground shadow-sm" : "text-muted"
                }`}
              >
                {m === "day" ? "День" : "Месяц"}
              </button>
            ))}
          </div>

          {mode === "day" ? (
            <>
              <WeekStrip habits={habits} checks={checks} day={day} today={today} onPick={pick} />
              <ul className="flex flex-col rounded-3xl border border-border bg-surface">
                {habits.map((h) => {
                  const done = isChecked(checks, day, h.id);
                  const stats = habitMonthStats(h, checks, view.year, view.month, today);
                  return (
                    <li key={h.id} className="flex items-stretch border-b border-border last:border-0">
                      <button
                        type="button"
                        aria-pressed={done}
                        onClick={() => toggle(day, h.id)}
                        className="flex min-h-16 min-w-0 flex-1 items-center gap-3 py-2 pl-4 text-left"
                      >
                        <span
                          aria-hidden
                          className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full border-2 text-lg font-bold transition ${
                            done ? "border-accent bg-accent text-accent-foreground" : "border-muted/50"
                          }`}
                        >
                          {done ? "✓" : ""}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className={`block truncate text-base ${done ? "text-muted" : ""}`}>
                            <span aria-hidden>{h.emoji || "✅"} </span>
                            {h.name}
                          </span>
                          <span className="block truncate text-xs text-muted">
                            {stats.done} из {stats.goal}
                            <span className="max-[359px]:hidden"> за месяц</span>
                            {stats.streak > 1 ? ` · серия ${pluralDays(stats.streak)} 🔥` : ""}
                          </span>
                        </span>
                      </button>
                      <button
                        type="button"
                        aria-label={`${h.name}: история и настройки`}
                        onClick={() => setOpenId(h.id)}
                        className="flex w-12 shrink-0 items-center justify-center text-2xl text-muted"
                      >
                        ›
                      </button>
                    </li>
                  );
                })}
              </ul>
              <p className="px-1 text-sm text-muted">
                Нажмите на привычку, чтобы отметить. Стрелка справа — история, цель и настройки.
              </p>
            </>
          ) : (
            <>
              <section className="flex flex-col gap-2 rounded-3xl border border-border bg-surface px-0.5 py-2 min-[360px]:p-3">
                <MonthNav
                  title={formatMonthTitle(view.year, view.month)}
                  onPrev={() => pick(shiftMonth(day, -1))}
                  onNext={day.slice(0, 7) === today.slice(0, 7) ? null : () => pick(shiftMonth(day, 1))}
                />
                <WeekdayRow />
                {/* Клетки без промежутков: область нажатия — вся клетка, кружок рисуется внутри с отступом. */}
                <div className="grid grid-cols-7">
                  {monthGrid(view.year, view.month)
                    .flat()
                    .map((date, i) => {
                      if (!date) return <div key={`empty-${i}`} />;
                      const future = compareDates(date, today) > 0;
                      const p = dayProgress(habits, checks, date);
                      return (
                        <button
                          key={date}
                          type="button"
                          disabled={future}
                          aria-label={`${formatDayMonth(date)}${future ? "" : `: ${p.done} из ${p.total}`}${date === today ? ", сегодня" : ""}`}
                          aria-pressed={date === day}
                          onClick={() => {
                            pick(date);
                            setMode("day");
                          }}
                          className={`p-0.5 text-sm ${future ? "opacity-40" : ""}`}
                        >
                          <Ring
                            value={future ? null : p.done / p.total}
                            className={`${date === today ? "font-bold" : ""} ${
                              date === day ? "ring-2 ring-foreground ring-offset-1 ring-offset-surface" : ""
                            }`}
                          >
                            {Number(date.slice(8))}
                          </Ring>
                        </button>
                      );
                    })}
                </div>
                <p className="px-3 pb-1 pt-2 text-xs text-muted min-[360px]:px-2">
                  Обводка показывает, сколько привычек выполнено. Зелёный день — выполнено всё. Нажмите на день, чтобы
                  открыть его.
                </p>
              </section>

              <ul className="flex flex-col rounded-3xl border border-border bg-surface">
                {habits.map((h) => {
                  const s = habitMonthStats(h, checks, view.year, view.month, today);
                  return (
                    <li key={h.id} className="border-b border-border last:border-0">
                      <button
                        type="button"
                        aria-label={`${h.name}: ${s.done} из ${s.goal} за месяц, история и настройки`}
                        onClick={() => setOpenId(h.id)}
                        className="flex min-h-16 w-full flex-col justify-center gap-1.5 px-4 py-3 text-left"
                      >
                        <span className="flex items-baseline justify-between gap-2">
                          <span className="min-w-0 truncate text-base">
                            <span aria-hidden>{h.emoji || "✅"} </span>
                            {h.name}
                          </span>
                          <span className="shrink-0 text-sm tabular-nums text-muted">
                            {s.done} из {s.goal} ›
                          </span>
                        </span>
                        <span className="block h-2 w-full overflow-hidden rounded-full bg-border">
                          <span
                            className={`block h-full rounded-full ${s.ratio >= 1 ? "bg-fertile" : "bg-accent"}`}
                            style={{ width: `${Math.min(100, s.ratio * 100)}%` }}
                          />
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </>
          )}
        </>
      )}

      {opened && (
        <HabitDetail
          key={opened.id}
          habit={opened}
          index={habits.indexOf(opened)}
          count={habits.length}
          checks={checks}
          today={today}
          initialMonth={view}
          onToggle={(date) => toggle(date, opened.id)}
          onUpdate={(patch) => save({ habits: habits.map((h) => (h.id === opened.id ? { ...h, ...patch } : h)) })}
          onMove={(delta) => save({ habits: moveHabit(habits, opened.id, delta) })}
          onRemove={() => {
            save(removeHabit(habits, checks, opened.id));
            setOpenId(null);
          }}
          onClose={() => setOpenId(null)}
        />
      )}
      {adding && <AddHabitDialog habits={habits} onAdd={add} onClose={() => setAdding(false)} />}
    </>
  );
}

/** Семь дней вокруг выбранного: последняя лента заканчивается сегодня, назад листается по семь дней. */
function WeekStrip({
  habits,
  checks,
  day,
  today,
  onPick,
}: {
  habits: Habit[];
  checks: HabitChecks;
  day: IsoDate;
  today: IsoDate;
  onPick: (date: IsoDate) => void;
}) {
  const week = weekWindow(day, today);
  const isCurrentWeek = week[6] === today;
  return (
    <section className="flex flex-col gap-1 rounded-3xl border border-border bg-surface px-0.5 py-2 min-[360px]:p-3">
      <div className="flex items-center justify-between">
        <Button variant="ghost" className="px-4" onClick={() => onPick(addDays(day, -7))} aria-label="Предыдущие 7 дней">
          ‹
        </Button>
        <p className="text-sm font-medium">{formatRange(week[0], week[6])}</p>
        <Button
          variant="ghost"
          className="px-4"
          disabled={isCurrentWeek}
          onClick={() => onPick(addDays(day, 7))}
          aria-label="Следующие 7 дней"
        >
          ›
        </Button>
      </div>
      <div className="grid grid-cols-7" role="radiogroup" aria-label="День">
        {week.map((d) => {
          const p = dayProgress(habits, checks, d);
          return (
            <button
              key={d}
              type="button"
              role="radio"
              aria-checked={d === day}
              aria-label={`${formatDayMonth(d)}: ${p.done} из ${p.total}${d === today ? ", сегодня" : ""}`}
              onClick={() => onPick(d)}
              className={`flex flex-col items-center gap-1 rounded-2xl px-0.5 pb-1.5 pt-1 text-xs ${
                d === day ? "bg-period-soft font-semibold" : "text-muted"
              }`}
            >
              <span className={d === today ? "font-bold text-accent" : ""}>{WEEKDAYS[weekdayIndex(d)]}</span>
              <Ring value={p.done / p.total} className="w-full max-w-9 text-sm text-foreground">
                {Number(d.slice(8))}
              </Ring>
            </button>
          );
        })}
      </div>
    </section>
  );
}

/** Экран одной привычки: её календарь, серия, цель, название, значок, порядок и удаление. Сохраняется сразу. */
function HabitDetail({
  habit,
  index,
  count,
  checks,
  today,
  initialMonth,
  onToggle,
  onUpdate,
  onMove,
  onRemove,
  onClose,
}: {
  habit: Habit;
  index: number;
  count: number;
  checks: HabitChecks;
  today: IsoDate;
  initialMonth: { year: number; month: number };
  onToggle: (date: IsoDate) => void;
  onUpdate: (patch: Partial<Habit>) => void;
  onMove: (delta: -1 | 1) => void;
  onRemove: () => void;
  onClose: () => void;
}) {
  useDialog(onClose);
  const [view, setView] = useState(initialMonth);
  const [name, setName] = useState(habit.name);
  const [confirming, setConfirming] = useState(false);
  const stats = habitMonthStats(habit, checks, view.year, view.month, today);
  const total = totalChecks(checks, habit.id);
  const current = monthOf(today);
  const isCurrentMonth = view.year === current.year && view.month === current.month;
  const shift = (delta: number) =>
    setView(({ year, month }) => {
      const m = year * 12 + month - 1 + delta;
      return { year: Math.floor(m / 12), month: (m % 12) + 1 };
    });
  const emojis = [...new Set([habit.emoji, ...HABIT_EMOJIS])].filter(Boolean);

  return (
    <div role="dialog" aria-modal aria-label={habit.name} className="fixed inset-0 z-20 overflow-y-auto bg-background">
      <div className="mx-auto flex w-full max-w-md flex-col gap-6 px-4 pb-28 pt-6">
        <header className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="text-sm text-muted">Привычка</p>
            <h1 className="text-2xl font-semibold">
              <span aria-hidden>{habit.emoji || "✅"} </span>
              {habit.name}
            </h1>
          </div>
          <Button variant="ghost" className="-mr-3 px-3" onClick={onClose} aria-label="Закрыть">
            ✕
          </Button>
        </header>

        <dl className="grid grid-cols-3 gap-2 text-center">
          {[
            ["Серия", pluralDays(stats.streak)],
            ["За месяц", `${stats.done} из ${stats.goal}`],
            ["Всего", pluralDays(total)],
          ].map(([label, value]) => (
            <div key={label} className="rounded-2xl border border-border bg-surface px-1 py-3">
              <dt className="text-xs text-muted">{label}</dt>
              <dd className="text-base font-semibold tabular-nums">{value}</dd>
            </div>
          ))}
        </dl>

        <section className="flex flex-col gap-2">
          <MonthNav
            title={formatMonthTitle(view.year, view.month)}
            onPrev={() => shift(-1)}
            onNext={isCurrentMonth ? null : () => shift(1)}
          />
          <WeekdayRow />
          <div className="grid grid-cols-7">
            {monthGrid(view.year, view.month)
              .flat()
              .map((date, i) => {
                if (!date) return <div key={`empty-${i}`} />;
                const done = isChecked(checks, date, habit.id);
                const future = compareDates(date, today) > 0;
                return (
                  <button
                    key={date}
                    type="button"
                    disabled={future}
                    aria-pressed={done}
                    aria-label={`${formatDayMonth(date)}${date === today ? ", сегодня" : ""}`}
                    onClick={() => onToggle(date)}
                    className={`p-0.5 text-sm tabular-nums ${future ? "opacity-40" : ""}`}
                  >
                    <span
                      className={`relative flex aspect-square items-center justify-center rounded-full border transition ${
                        done ? "border-accent bg-accent font-semibold text-accent-foreground" : "border-border bg-surface"
                      }`}
                    >
                      {Number(date.slice(8))}
                      {date === today && (
                        <span className="absolute -inset-0.5 rounded-full border-2 border-foreground/70" aria-hidden />
                      )}
                    </span>
                  </button>
                );
              })}
          </div>
          <p className="text-sm text-muted">Нажмите на день, чтобы поставить или снять отметку.</p>
        </section>

        <section className="flex flex-col gap-5 rounded-3xl border border-border bg-surface p-5">
          <label className="flex flex-col gap-2">
            <span className="text-sm text-muted">Название</span>
            <input
              value={name}
              maxLength={HABIT_NAME_MAX}
              onChange={(e) => {
                setName(e.target.value);
                // Пустое название не сохраняем — остаётся прежнее.
                if (e.target.value.trim()) onUpdate({ name: e.target.value.trim() });
              }}
              aria-invalid={!name.trim()}
              className="h-12 min-w-0 rounded-2xl border border-border bg-surface px-4 text-base"
            />
            {!name.trim() && <span className="text-sm text-warning">Название не может быть пустым.</span>}
          </label>
          <EmojiPicker emojis={emojis} value={habit.emoji} onChange={(emoji) => onUpdate({ emoji })} />
          <GoalStepper value={habit.goal} onChange={(goal) => onUpdate({ goal })} />
          {count > 1 && (
            <div className="flex flex-col gap-2">
              <span className="text-sm text-muted">
                Место в списке: {index + 1} из {count}
              </span>
              <div className="grid grid-cols-2 gap-2">
                <Button variant="secondary" disabled={index === 0} onClick={() => onMove(-1)}>
                  ↑ Выше
                </Button>
                <Button variant="secondary" disabled={index === count - 1} onClick={() => onMove(1)}>
                  ↓ Ниже
                </Button>
              </div>
            </div>
          )}
        </section>

        {confirming ? (
          <div className="flex flex-col gap-2">
            <p className="text-sm">Удалить привычку «{habit.name}» и все её отметки? Это нельзя отменить.</p>
            <div className="flex gap-2">
              <Button variant="danger" className="flex-1" onClick={onRemove}>
                Удалить
              </Button>
              <Button variant="secondary" className="flex-1" onClick={() => setConfirming(false)}>
                Отмена
              </Button>
            </div>
          </div>
        ) : (
          <Button variant="danger" onClick={() => setConfirming(true)}>
            Удалить привычку
          </Button>
        )}
      </div>

      <div className="fixed inset-x-0 bottom-0 border-t border-border bg-background/95 px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-3 backdrop-blur">
        <div className="mx-auto max-w-md">
          <Button className="w-full" onClick={onClose}>
            Готово
          </Button>
        </div>
      </div>
    </div>
  );
}

function EmojiPicker({ emojis, value, onChange }: { emojis: string[]; value: string; onChange: (emoji: string) => void }) {
  return (
    <div className="flex flex-col gap-2">
      <span className="text-sm text-muted">Значок</span>
      <div className="grid grid-cols-5 gap-2 min-[360px]:grid-cols-6" role="radiogroup" aria-label="Значок">
        {emojis.map((e) => (
          <button
            key={e}
            type="button"
            role="radio"
            aria-checked={e === value}
            aria-label={e}
            onClick={() => onChange(e)}
            className={`flex aspect-square items-center justify-center rounded-2xl border text-xl ${
              e === value ? "border-accent bg-period-soft" : "border-border bg-surface"
            }`}
          >
            {e}
          </button>
        ))}
      </div>
    </div>
  );
}

function GoalStepper({ value, onChange }: { value: number; onChange: (goal: number) => void }) {
  const button = "h-11 w-11 rounded-2xl border border-border bg-surface text-xl disabled:opacity-40";
  return (
    <div className="flex flex-col gap-2">
      <span className="text-sm text-muted">Цель</span>
      <div className="flex items-center gap-3" role="group" aria-label="Цель">
        <button type="button" className={button} aria-label="Меньше" disabled={value <= 1} onClick={() => onChange(value - 1)}>
          −
        </button>
        <span className="w-8 text-center text-xl font-semibold tabular-nums" aria-live="polite">
          {value}
        </span>
        <button type="button" className={button} aria-label="Больше" disabled={value >= 31} onClick={() => onChange(value + 1)}>
          +
        </button>
        <span className="text-base text-muted">раз в месяц</span>
      </div>
    </div>
  );
}

/**
 * Новые привычки. Нажатие только выбирает: повторное нажатие снимает выбор, а в список привычки
 * попадают лишь по кнопке внизу. Крестик закрывает окно, ничего не добавив.
 */
function AddHabitDialog({ habits, onAdd, onClose }: { habits: Habit[]; onAdd: (list: NewHabit[]) => void; onClose: () => void }) {
  useDialog(onClose);
  const [name, setName] = useState("");
  const [emoji, setEmoji] = useState("✅");
  const [goal, setGoal] = useState(31);
  /** Свои привычки, занесённые в выбор: остаются на экране, даже если выбор с них снят. */
  const [custom, setCustom] = useState<NewHabit[]>([]);
  /** Названия выбранных — в порядке выбора. */
  const [picked, setPicked] = useState<string[]>([]);

  const free = MAX_HABITS - habits.length;
  const templates = HABIT_TEMPLATES.filter((t) => !habits.some((h) => h.name === t.name));
  const options = [...templates, ...custom];
  const draft = name.trim();
  const taken = habits.some((h) => h.name === draft);
  // То, что набрано в поле, тоже добавится по кнопке внизу — отдельно подтверждать не нужно.
  const draftCounts = draft.length > 0 && !taken && !picked.includes(draft) && picked.length < free;
  const count = picked.length + (draftCounts ? 1 : 0);
  const atLimit = count >= free;

  const toggle = (n: string) => setPicked((list) => (list.includes(n) ? list.filter((x) => x !== n) : [...list, n]));
  const keepDraft = () => {
    if (!draftCounts) return;
    if (!templates.some((t) => t.name === draft)) {
      setCustom((list) => [...list.filter((c) => c.name !== draft), { name: draft, emoji, goal }]);
    }
    setPicked((list) => [...list, draft]);
    setName("");
    setEmoji("✅");
    setGoal(31);
  };
  const confirm = () => {
    const chosen = picked.flatMap((n) => options.find((o) => o.name === n) ?? []);
    onAdd(draftCounts ? [...chosen, { name: draft, emoji, goal }] : chosen);
    onClose();
  };

  const chip = (o: NewHabit) => {
    const on = picked.includes(o.name);
    return (
      <button
        key={o.name}
        type="button"
        aria-pressed={on}
        disabled={!on && atLimit}
        onClick={() => toggle(o.name)}
        className={`min-h-11 rounded-full border px-4 py-2 text-left text-sm transition disabled:opacity-40 ${
          on ? "border-accent bg-accent text-accent-foreground" : "border-border bg-surface"
        }`}
      >
        {on ? "✓ " : ""}
        {o.emoji} {o.name}
      </button>
    );
  };

  return (
    <div role="dialog" aria-modal aria-label="Новые привычки" className="fixed inset-0 z-20 overflow-y-auto bg-background">
      <div className="mx-auto flex w-full max-w-md flex-col gap-6 px-4 pb-32 pt-6">
        <header className="flex items-start justify-between gap-2">
          <h1 className="text-2xl font-semibold">Новые привычки</h1>
          <Button variant="ghost" className="-mr-3 px-3" onClick={onClose} aria-label="Закрыть, ничего не добавляя">
            ✕
          </Button>
        </header>

        {free <= 0 ? (
          <p className="text-base text-muted">Можно вести до {MAX_HABITS} привычек. Чтобы добавить новую, удалите одну из текущих.</p>
        ) : (
          <>
            <p className="text-base text-muted">
              Выберите одну или несколько. Нажали не туда — нажмите ещё раз, выбор снимется.
            </p>

            {templates.length > 0 && (
              <section className="flex flex-col gap-3">
                <h2 className="text-base font-semibold">Готовые</h2>
                <div className="flex flex-wrap gap-2">{templates.map(chip)}</div>
              </section>
            )}

            <section className="flex flex-col gap-5 rounded-3xl border border-border bg-surface p-5">
              <h2 className="text-base font-semibold">Своя</h2>
              {custom.length > 0 && <div className="flex flex-wrap gap-2">{custom.map(chip)}</div>}
              <label className="flex flex-col gap-2">
                <span className="text-sm text-muted">Название</span>
                <input
                  value={name}
                  maxLength={HABIT_NAME_MAX}
                  placeholder="Например, зарядка"
                  onChange={(e) => setName(e.target.value)}
                  className="h-12 min-w-0 rounded-2xl border border-border bg-surface px-4 text-base"
                />
                {taken && <span className="text-sm text-warning">Такая привычка у вас уже есть.</span>}
              </label>
              <EmojiPicker emojis={HABIT_EMOJIS} value={emoji} onChange={setEmoji} />
              <GoalStepper value={goal} onChange={setGoal} />
              <Button variant="secondary" disabled={!draftCounts || count >= free} onClick={keepDraft}>
                + Ещё одна своя привычка
              </Button>
            </section>

            {atLimit && (
              <p className="text-sm text-muted">Больше выбрать нельзя: всего можно вести до {MAX_HABITS} привычек.</p>
            )}
          </>
        )}
      </div>

      <div className="fixed inset-x-0 bottom-0 border-t border-border bg-background/95 px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-3 backdrop-blur">
        <div className="mx-auto max-w-md">
          {free <= 0 ? (
            <Button className="w-full" onClick={onClose}>
              Понятно
            </Button>
          ) : (
            <Button className="w-full" disabled={count === 0} onClick={confirm}>
              {count === 0 ? "Ничего не выбрано" : `Добавить ${pluralHabits(count)}`}
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
