import { describe, expect, it } from "vitest";
import { fetchAll, PAGE_SIZE } from "./remote";

/** Сервер с `total` строк, который отдаёт не больше `cap` строк за запрос. */
function server(total: number, cap: number) {
  const calls: [number, number][] = [];
  const page = async (from: number, to: number) => {
    calls.push([from, to]);
    const end = Math.min(total, to + 1, from + cap);
    return { data: Array.from({ length: Math.max(0, end - from) }, (_, i) => from + i), error: null, count: total };
  };
  return { page, calls };
}

describe("чтение всех строк с сервера", () => {
  it("мало строк — один запрос", async () => {
    const s = server(37, 1000);
    expect(await fetchAll(s.page)).toHaveLength(37);
    expect(s.calls).toEqual([[0, PAGE_SIZE - 1]]);
  });

  it("строк больше, чем отдаёт сервер за раз, — читает все и по порядку", async () => {
    const s = server(2103, 1000);
    const all = await fetchAll(s.page);
    expect(all).toHaveLength(2103);
    expect(all).toEqual(Array.from({ length: 2103 }, (_, i) => i));
    expect(s.calls).toHaveLength(3);
  });

  it("ровно на границе и пустая таблица — без лишних запросов", async () => {
    const exact = server(2000, 1000);
    expect(await fetchAll(exact.page)).toHaveLength(2000);
    expect(exact.calls).toHaveLength(2);
    const empty = server(0, 1000);
    expect(await fetchAll(empty.page)).toEqual([]);
    expect(empty.calls).toHaveLength(1);
  });

  it("сервер настроен отдавать меньше 1000 строк — всё равно читает все", async () => {
    const s = server(1234, 500);
    expect(await fetchAll(s.page)).toHaveLength(1234);
    expect(s.calls.map(([from]) => from)).toEqual([0, 500, 1000]);
  });

  it("таблицы ещё нет — null, другая ошибка — исключение", async () => {
    const missing = async () => ({ data: null, error: { message: "нет таблицы", code: "PGRST205" }, count: null });
    expect(await fetchAll(missing)).toBeNull();
    const broken = async () => ({ data: null, error: { message: "сеть" }, count: null });
    await expect(fetchAll(broken)).rejects.toThrow("сеть");
  });
});
