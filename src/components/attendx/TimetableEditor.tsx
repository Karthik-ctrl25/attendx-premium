/**
 * Student self-service timetable editor: fill from a photo with AI, adjust the
 * classes by hand, then save. Nothing is stored until "Save" is pressed.
 */
import { Camera, Loader2, Plus, Trash2 } from "lucide-react";
import { useMemo, useRef, useState } from "react";
import { toast } from "sonner";

import { GlassCard } from "@/components/attendx/GlassCard";
import {
  ISSUE_LABEL,
  draftId,
  extractTimetableFromFile,
  validateSlots,
  type DraftSlot,
  type TimetableIssue,
} from "@/lib/ocr/timetable";
import { DAYS, DAYS_SHORT, type ClassSlot } from "@/lib/types";
import { cn } from "@/lib/utils";

/** Problems that make a class unusable; overlaps and duplicates only warn. */
const BLOCKING: TimetableIssue[] = ["invalid-day", "invalid-time", "reversed-time", "missing-subject"];

export const fromSlot = (s: ClassSlot): DraftSlot => ({
  id: s.id,
  day: s.day,
  start_time: s.start,
  end_time: s.end,
  code: s.code,
  name: s.name,
  faculty: s.faculty,
  room: s.room,
  session: s.session,
  confidence: 0,
  issues: [],
  approved: false,
});

export const toSlot = (d: DraftSlot): ClassSlot => {
  const name = d.name.trim();
  const code = d.code.trim().toUpperCase();
  return {
    id: d.id,
    day: d.day,
    start: d.start_time,
    end: d.end_time,
    // Attendance is tracked per code, so a class without one uses its name.
    code: code || name.toUpperCase(),
    name: name || code,
    faculty: d.faculty.trim(),
    room: d.room.trim(),
    session: d.session === "Lab" ? "Lab" : "Theory",
  };
};

export const blockingCount = (slots: DraftSlot[]) =>
  slots.filter((s) => s.issues.some((i) => BLOCKING.includes(i))).length;

const field =
  "w-full min-w-0 rounded-xl bg-white/80 px-3 py-2 text-[13px] shadow-soft outline-none placeholder:text-muted-foreground/70";

interface Props {
  initial: ClassSlot[];
  hasPersonal: boolean;
  onSave: (slots: ClassSlot[]) => Promise<void>;
  onUseClass: () => Promise<void>;
  onClose: () => void;
}

export function TimetableEditor({ initial, hasPersonal, onSave, onUseClass, onClose }: Props) {
  const [slots, setSlots] = useState<DraftSlot[]>(() => validateSlots(initial.map(fromSlot)));
  const [day, setDay] = useState(() => {
    const today = new Date().getDay();
    return today === 0 ? 1 : today;
  });
  const [stage, setStage] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const busyRef = useRef(false);

  const daySlots = useMemo(
    () => slots.filter((s) => s.day === day),
    [slots, day],
  );
  const blocked = blockingCount(slots);

  const patch = (id: string, change: Partial<DraftSlot>) =>
    setSlots((prev) => validateSlots(prev.map((s) => (s.id === id ? { ...s, ...change } : s))));

  const add = () => {
    const last = daySlots[daySlots.length - 1];
    const start = last?.end_time || "09:00";
    const [h = "09", m = "00"] = start.split(":");
    const end = `${String(Math.min(23, Number(h) + 1)).padStart(2, "0")}:${m}`;
    setSlots((prev) =>
      validateSlots([
        ...prev,
        {
          id: draftId(),
          day,
          start_time: start,
          end_time: end,
          code: "",
          name: "",
          faculty: "",
          room: "",
          session: "Theory",
          confidence: 0,
          issues: [],
          approved: false,
        },
      ]),
    );
  };

  const readPhoto = async (file: File) => {
    if (busyRef.current) return;
    busyRef.current = true;
    setStage("Uploading...");
    try {
      const result = await extractTimetableFromFile(file, setStage);
      setSlots(result.slots);
      const first = result.slots[0];
      if (first) setDay(first.day);
      toast.success(`Found ${result.slots.length} classes — check them and save.`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not read that photo. Try again.");
    } finally {
      busyRef.current = false;
      setStage(null);
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  const save = async () => {
    if (blocked || saving) return;
    setSaving(true);
    try {
      const sorted = [...slots].sort(
        (a, b) => a.day - b.day || a.start_time.localeCompare(b.start_time),
      );
      await onSave(sorted.map(toSlot));
      toast.success("Timetable saved");
      onClose();
    } catch {
      toast.error("Could not save the timetable. Try again.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-end justify-between gap-3 pt-2">
        <div>
          <h1 className="font-display text-3xl font-semibold tracking-tight">Edit timetable</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {slots.length} classes · changes apply only to you
          </p>
        </div>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={onClose}
            className="glass rounded-2xl px-4 py-2 text-sm font-medium text-muted-foreground"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={save}
            disabled={!!blocked || saving || !!stage}
            className="rounded-2xl bg-ink px-5 py-2 text-sm font-medium text-ink-foreground shadow-soft disabled:opacity-50"
          >
            {saving ? "Saving…" : "Save"}
          </button>
        </div>
      </header>

      <GlassCard className="p-4">
        <input
          ref={fileRef}
          type="file"
          accept="image/*,application/pdf"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) void readPhoto(file);
          }}
        />
        <button
          type="button"
          disabled={!!stage}
          onClick={() => fileRef.current?.click()}
          className="flex w-full items-center gap-3 text-left disabled:opacity-70"
        >
          <span className="grid size-11 shrink-0 place-items-center rounded-2xl bg-ink text-ink-foreground shadow-soft">
            {stage ? <Loader2 className="size-5 animate-spin" /> : <Camera className="size-5" />}
          </span>
          <span className="min-w-0">
            <span className="block font-display text-[15px] font-semibold">
              {stage ?? "Fill from a photo"}
            </span>
            <span className="block text-xs text-muted-foreground">
              {stage
                ? "Reading your timetable, this takes a few seconds"
                : "Upload a picture or PDF of the new timetable — it replaces the list below"}
            </span>
          </span>
        </button>
      </GlassCard>

      <div className="flex flex-wrap gap-2">
        {DAYS_SHORT.map((d, i) => {
          const count = slots.filter((s) => s.day === i).length;
          return (
            <button
              key={d}
              type="button"
              onClick={() => setDay(i)}
              className={cn(
                "rounded-2xl px-3.5 py-2 text-sm font-medium transition-all",
                day === i ? "bg-ink text-ink-foreground shadow-soft" : "glass text-muted-foreground",
              )}
            >
              {d}
              {count ? <span className="tnum ml-1.5 opacity-70">{count}</span> : null}
            </button>
          );
        })}
      </div>

      <h2 className="font-display text-lg font-semibold">{DAYS[day]}</h2>

      <div className="grid min-w-0 gap-3 lg:grid-cols-2">
        {daySlots.map((s) => (
          <div
            key={s.id}
            className={cn(
              "glass min-w-0 space-y-2 rounded-3xl p-4",
              s.issues.some((i) => BLOCKING.includes(i)) && "ring-1 ring-destructive/60",
            )}
          >
            <div className="flex items-center gap-2">
              <input
                aria-label="Subject name"
                value={s.name}
                onChange={(e) => patch(s.id, { name: e.target.value })}
                placeholder="Subject name"
                className={cn(field, "font-medium")}
              />
              <button
                type="button"
                aria-label="Remove class"
                onClick={() => setSlots((prev) => validateSlots(prev.filter((x) => x.id !== s.id)))}
                className="grid size-9 shrink-0 place-items-center rounded-xl text-muted-foreground hover:text-destructive"
              >
                <Trash2 className="size-4" />
              </button>
            </div>
            <div className="grid grid-cols-3 gap-2">
              <input
                aria-label="Start time"
                type="time"
                value={s.start_time}
                onChange={(e) => patch(s.id, { start_time: e.target.value })}
                className={cn(field, "tnum")}
              />
              <input
                aria-label="End time"
                type="time"
                value={s.end_time}
                onChange={(e) => patch(s.id, { end_time: e.target.value })}
                className={cn(field, "tnum")}
              />
              <select
                aria-label="Day"
                value={s.day}
                onChange={(e) => patch(s.id, { day: Number(e.target.value) })}
                className={field}
              >
                {DAYS_SHORT.map((d, i) => (
                  <option key={d} value={i}>
                    {d}
                  </option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <input
                aria-label="Subject code"
                value={s.code}
                onChange={(e) => patch(s.id, { code: e.target.value })}
                placeholder="Code (optional)"
                className={field}
              />
              <input
                aria-label="Room"
                value={s.room}
                onChange={(e) => patch(s.id, { room: e.target.value })}
                placeholder="Room"
                className={field}
              />
              <input
                aria-label="Faculty"
                value={s.faculty}
                onChange={(e) => patch(s.id, { faculty: e.target.value })}
                placeholder="Faculty"
                className={field}
              />
              <select
                aria-label="Type"
                value={s.session === "Lab" ? "Lab" : "Theory"}
                onChange={(e) => patch(s.id, { session: e.target.value })}
                className={field}
              >
                <option value="Theory">Theory</option>
                <option value="Lab">Lab</option>
              </select>
            </div>
            {s.issues.length ? (
              <p className="text-[11.5px] text-muted-foreground">
                {s.issues.map((i) => ISSUE_LABEL[i]).join(" · ")}
              </p>
            ) : null}
          </div>
        ))}
        <button
          type="button"
          onClick={add}
          className="glass flex min-h-16 items-center justify-center gap-2 rounded-3xl p-4 text-sm font-medium text-muted-foreground"
        >
          <Plus className="size-4" /> Add class on {DAYS[day]}
        </button>
      </div>

      {blocked ? (
        <p className="text-sm text-destructive">
          {blocked} {blocked === 1 ? "class needs" : "classes need"} a name and valid times before
          saving.
        </p>
      ) : null}

      {hasPersonal ? (
        <button
          type="button"
          onClick={async () => {
            await onUseClass();
            toast.success("Back to your class timetable");
            onClose();
          }}
          className="text-sm text-muted-foreground underline underline-offset-4"
        >
          Discard my timetable and use the class one
        </button>
      ) : null}
    </div>
  );
}
