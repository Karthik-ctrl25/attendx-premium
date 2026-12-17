import { describe, expect, it } from "vitest";

import { morningDigest, morningDue } from "./reminders";
import type { AppMeta, ClassSlot } from "./types";

const meta = (patch: Partial<AppMeta> = {}): AppMeta => ({
  setupComplete: true,
  studentName: "K",
  university: "CMR University",
  createdAt: 0,
  ...patch,
});

const slot = (day: number, start: string, name: string, room = ""): ClassSlot => ({
  id: `${day}-${start}`,
  day,
  start,
  end: "23:00",
  code: name.toUpperCase(),
  name,
  faculty: "",
  room,
  session: "Theory",
});

// Thursday 17 Dec 2026
const at = (h: number, m: number) => new Date(2026, 11, 17, h, m);

describe("morning class notification", () => {
  it("is due from 7:00 AM by default, not before", () => {
    expect(morningDue(meta(), at(6, 59))).toBe(false);
    expect(morningDue(meta(), at(7, 0))).toBe(true);
  });

  it("fires only once per day and respects the off switch", () => {
    expect(morningDue(meta({ lastMorningDate: "2026-12-17" }), at(9, 0))).toBe(false);
    expect(morningDue(meta({ morningReminderEnabled: false }), at(9, 0))).toBe(false);
  });

  it("lists only that day's classes, in time order", () => {
    const tt = [slot(4, "11:00", "Physics"), slot(4, "09:00", "Maths", "204"), slot(5, "09:00", "DSA")];
    expect(morningDigest(tt, at(7, 0))).toEqual({
      title: "2 classes today",
      body: "09:00 Maths (204)\n11:00 Physics",
    });
  });

  it("stays silent on a day with no classes", () => {
    expect(morningDigest([slot(5, "09:00", "DSA")], at(7, 0))).toBeNull();
  });
});
