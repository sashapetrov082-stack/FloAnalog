"use client";

import { useState } from "react";
import { monthGrid } from "@/lib/cycle/calendar";
import { addDays, compareDates, type IsoDate } from "@/lib/cycle/dates";
import { DEFAULT_CYCLE_LENGTH, DEFAULT_PERIOD_LENGTH } from "@/lib/cycle/predict";
import type { GuestData } from "@/lib/guest/store";
import { formatDayMonth, formatLong, formatMonthName, pluralDays } from "@/lib/format";
import { Button, Disclaimer, Stepper } from "./ui";

type Step = "welcome" | "last-period" | "cycle" | "period";
const STEPS: Step[] = ["welcome", "last-period", "cycle", "period"];

const WEEKDAYS = ["Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Вс"];

/** Номер месяца подряд от начала эры — чтобы сравнивать и листать месяцы. */
function monthIndex(date: IsoDate): number {
  return Number(date.slice(0, 4)) * 12 + Number(date.slice(5, 7)) - 1;
}

/**
 * Выбор дня прямо в календаре, от `min` до `max`. Год не спрашиваем и не показываем:
 * промежуток короткий, месяц в нём называет дату однозначно.
 */
function DayPicker({
  value,
  min,
  max,
  onChange,
}: {
  value: IsoDate | null;
  min: IsoDate;
  max: IsoDate;
  onChange: (date: IsoDate) => void;
}) {
  const [view, setView] = useState(() => monthIndex(value ?? max));
  const year = Math.floor(view / 12);
  const month = (view % 12) + 1;
  return (
    <div className="flex flex-col gap-2 rounded-3xl border border-border bg-surface p-3">
      <div className="flex items-center justify-between">
        <Button
          variant="ghost"
          className="px-4"
          disabled={view <= monthIndex(min)}
          onClick={() => setView(view - 1)}
          aria-label="Предыдущий месяц"
        >
          ‹
        </Button>
        <h2 className="text-lg font-semibold" aria-live="polite">
          {formatMonthName(month)}
        </h2>
        <Button
          variant="ghost"
          className="px-4"
          disabled={view >= monthIndex(max)}
          onClick={() => setView(view + 1)}
          aria-label="Следующий месяц"
        >
          ›
        </Button>
      </div>
      <div className="grid grid-cols-7 gap-1 text-center text-xs text-muted" aria-hidden>
        {WEEKDAYS.map((d) => (
          <div key={d} className="py-1">
            {d}
          </div>
        ))}
      </div>
      <div className="grid grid-cols-7 gap-1">
        {monthGrid(year, month)
          .flat()
          .map((date, i) => {
            if (!date) return <div key={`empty-${i}`} />;
            const outside = compareDates(date, min) < 0 || compareDates(date, max) > 0;
            const selected = date === value;
            return (
              <button
                key={date}
                type="button"
                disabled={outside}
                aria-pressed={selected}
                aria-label={`${formatDayMonth(date)}${date === max ? ", сегодня" : ""}`}
                onClick={() => onChange(date)}
                className={`relative flex aspect-square items-center justify-center rounded-full text-base tabular-nums transition ${
                  selected ? "bg-period font-semibold text-white" : ""
                } ${outside ? "opacity-30" : ""}`}
              >
                {Number(date.slice(8))}
                {date === max && <span className="absolute inset-0.5 rounded-full border-2 border-foreground/70" aria-hidden />}
              </button>
            );
          })}
      </div>
    </div>
  );
}

export function Onboarding({
  today,
  onDone,
  onSignIn,
  onPartner,
}: {
  today: IsoDate;
  onDone: (data: GuestData) => void;
  onSignIn: (() => void) | null;
  /** «Я партнёр»: вход в аккаунт и сразу вкладка «Пара». */
  onPartner: (() => void) | null;
}) {
  const [step, setStep] = useState<Step>("welcome");
  const [lastPeriod, setLastPeriod] = useState<IsoDate | null>(null);
  const [cycleLength, setCycleLength] = useState(DEFAULT_CYCLE_LENGTH);
  const [periodLength, setPeriodLength] = useState(DEFAULT_PERIOD_LENGTH);

  const index = STEPS.indexOf(step);
  const next = () => setStep(STEPS[index + 1]);
  const back = () => setStep(STEPS[index - 1]);

  const finish = () =>
    onDone({
      version: 2,
      settings: { cycleLength, periodLength },
      periods: lastPeriod ? [{ start: lastPeriod, end: null }] : [],
      dayLogs: {},
    });

  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col px-4 py-8">
      {index > 0 && (
        <div className="mb-8 flex items-center gap-3">
          <Button variant="ghost" className="-ml-3 px-3" onClick={back} aria-label="Назад">
            ←
          </Button>
          <div className="flex flex-1 gap-1.5" aria-hidden>
            {STEPS.slice(1).map((s, i) => (
              <div key={s} className={`h-1.5 flex-1 rounded-full ${i < index ? "bg-accent" : "bg-border"}`} />
            ))}
          </div>
        </div>
      )}

      {step === "welcome" && (
        <div className="flex flex-1 flex-col justify-center gap-6">
          <h1 className="text-4xl font-semibold tracking-tight">Трекер цикла</h1>
          <p className="text-lg text-muted">
            Календарь месячных, прогноз и подсказки. Три вопроса — и прогноз готов.
          </p>
          <p className="rounded-2xl bg-fertile-soft p-4 text-sm">
            Регистрация не нужна. Пока вы не создадите аккаунт, данные хранятся только на этом устройстве.
          </p>
          <Button onClick={next}>Начать</Button>
          {onSignIn && (
            <Button variant="ghost" onClick={onSignIn}>
              У меня уже есть аккаунт — войти
            </Button>
          )}
          {onPartner && (
            <Button variant="ghost" onClick={onPartner}>
              Я партнёр — у меня есть код
            </Button>
          )}
          <Disclaimer />
        </div>
      )}

      {step === "last-period" && (
        <div className="flex flex-1 flex-col gap-6">
          <h1 className="text-2xl font-semibold">Когда начались последние месячные?</h1>
          <DayPicker value={lastPeriod} min={addDays(today, -90)} max={today} onChange={setLastPeriod} />
          <p className="text-base text-muted first-letter:uppercase" aria-live="polite">
            {lastPeriod ? `Первый день: ${formatLong(lastPeriod)}` : "Нажмите на первый день месячных."}
          </p>
          <div className="mt-auto flex flex-col gap-3">
            <Button onClick={next} disabled={!lastPeriod}>
              Дальше
            </Button>
            <Button
              variant="ghost"
              onClick={() => {
                setLastPeriod(null);
                next();
              }}
            >
              Не помню — отмечу, когда начнутся
            </Button>
          </div>
        </div>
      )}

      {step === "cycle" && (
        <div className="flex flex-1 flex-col gap-6">
          <h1 className="text-2xl font-semibold">Сколько дней обычно длится цикл?</h1>
          <p className="text-muted">От первого дня одних месячных до первого дня следующих. Чаще всего 24–35 дней.</p>
          <Stepper
            label="Длина цикла"
            value={cycleLength}
            min={15}
            max={60}
            onChange={setCycleLength}
            unit={pluralDays}
          />
          <div className="mt-auto flex flex-col gap-3">
            <Button onClick={next}>Дальше</Button>
            <Button
              variant="ghost"
              onClick={() => {
                setCycleLength(DEFAULT_CYCLE_LENGTH);
                next();
              }}
            >
              Не знаю — пусть будет 28
            </Button>
          </div>
        </div>
      )}

      {step === "period" && (
        <div className="flex flex-1 flex-col gap-6">
          <h1 className="text-2xl font-semibold">Сколько дней обычно идут месячные?</h1>
          <Stepper
            label="Длина месячных"
            value={periodLength}
            min={1}
            max={14}
            onChange={setPeriodLength}
            unit={pluralDays}
          />
          <p className="text-muted">Прогноз станет точнее, когда вы отметите несколько циклов.</p>
          <div className="mt-auto flex flex-col gap-3">
            <Button onClick={finish}>Готово</Button>
          </div>
        </div>
      )}
    </main>
  );
}
