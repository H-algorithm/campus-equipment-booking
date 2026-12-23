import { describe, expect, it } from "vitest";

import {
  defaultBookingWindow,
  toIsoUtc,
  toLocalInputFromIso,
} from "./format";

describe("时间转换", () => {
  it("将 datetime-local 的本地时间转换为 UTC ISO 字符串", () => {
    const localValue = "2026-01-15T09:30";
    const expected = new Date(2026, 0, 15, 9, 30, 0, 0).toISOString();

    expect(toIsoUtc(localValue)).toBe(expected);
  });

  it("将服务端 UTC 时间还原为可供 datetime-local 使用的本地时间", () => {
    const iso = "2026-01-15T01:30:00.000Z";
    const localValue = toLocalInputFromIso(iso);

    expect(localValue).toMatch(/^2026-01-15T\d{2}:\d{2}$/);
    expect(toIsoUtc(localValue)).toBe(iso);
  });

  it("拒绝空值和无效时间", () => {
    expect(toIsoUtc("")).toBeNull();
    expect(toIsoUtc("not-a-date")).toBeNull();
    expect(toLocalInputFromIso("not-a-date")).toBe("");
  });

  it("生成位于未来的预约窗口", () => {
    const window = defaultBookingWindow(2);
    const start = toIsoUtc(window.start);
    const end = toIsoUtc(window.end);

    expect(start).not.toBeNull();
    expect(end).not.toBeNull();
    expect(new Date(start!).getTime()).toBeGreaterThan(Date.now());
    expect(new Date(end!).getTime() - new Date(start!).getTime()).toBe(2 * 60 * 60 * 1000);
  });
});
