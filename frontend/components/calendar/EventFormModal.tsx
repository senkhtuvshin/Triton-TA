"use client";
import { useState } from "react";
import { addCalendarEvent } from "@/lib/api";
import type { CalendarEvent } from "@/lib/types";
import { CALENDAR_EVENT_TYPES, EVENT_LABELS, isCalendarEventType } from "@/lib/types";

const field =
  "w-full border-2 border-[#182B49] bg-white px-3 py-2 text-[#182B49] placeholder:text-[#182B49]/40 focus:outline-none focus-visible:bg-[#FFFBEA]";
const label = "mb-1 block text-sm font-bold text-[#182B49]/75";
const focusRing =
  "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1F4FD1]";

/**
 * Add an event to a course's calendar, used by the Calendar page and the
 * course hub. With `prefill` it confirms a draft the AI found without a date.
 */
export default function EventFormModal({
  courseId,
  prefill,
  onSave,
  onClose,
}: {
  courseId: string;
  prefill?: Partial<CalendarEvent>;
  onSave: (event: CalendarEvent) => void;
  onClose: () => void;
}) {
  const [title,  setTitle]  = useState(prefill?.title ?? "");
  const [type,   setType]   = useState<string>(prefill?.type ?? "ASSIGNMENT");
  const [date,   setDate]   = useState(prefill?.due_date && prefill.due_date !== "TBD" ? prefill.due_date : "");
  const [weight, setWeight] = useState(prefill?.weight ?? 0);
  const [desc,   setDesc]   = useState(prefill?.description ?? "");
  const [saving, setSaving] = useState(false);
  const [error,  setError]  = useState<string | null>(null);

  const handleSave = async () => {
    if (!title.trim()) { setError("Give the event a title."); return; }
    setSaving(true);
    setError(null);
    try {
      const ev = await addCalendarEvent(courseId, {
        title: title.trim(),
        type,
        due_date: date || "TBD",
        weight,
        description: desc.trim(),
      });
      onSave(ev);
      onClose();
    } catch (e) {
      setError(e instanceof Error ? `It wasn't saved: ${e.message}` : "It wasn't saved. Try again.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#182B49]/40 p-4"
      onClick={(e) => e.target === e.currentTarget && onClose()}
      onKeyDown={(e) => e.key === "Escape" && onClose()}
    >
      <form
        role="dialog"
        aria-modal="true"
        aria-labelledby="event-form-title"
        onSubmit={(e) => { e.preventDefault(); handleSave(); }}
        className="w-full max-w-md border-2 border-[#182B49] bg-white p-6 text-[#182B49] shadow-[8px_8px_0_#FFCD00]"
        style={{ fontFamily: "var(--font-reading), system-ui, sans-serif" }}
      >
        <h3 id="event-form-title" className="text-xl font-bold" style={{ fontFamily: "var(--font-display)" }}>
          {prefill ? "Give this a date" : "Add an event"}
        </h3>
        {prefill && (
          <p className="mt-2 text-sm text-[#182B49]/70">
            This was found in what you pasted, but without a clear date. Set one to put it on your calendar.
          </p>
        )}

        <div className="mt-5 space-y-4">
          <div>
            <label htmlFor="ev-title" className={label}>Title</label>
            <input id="ev-title" autoFocus placeholder="Unit 6 reflection" value={title}
                   onChange={(e) => setTitle(e.target.value)} className={field} />
          </div>
          <div className="flex gap-3">
            <div className="flex-1">
              <label htmlFor="ev-type" className={label}>Type</label>
              <select
                id="ev-type"
                value={type}
                onChange={(e) => { if (isCalendarEventType(e.target.value)) setType(e.target.value); }}
                className={field}
              >
                {CALENDAR_EVENT_TYPES.map((t) => (
                  <option key={t} value={t}>{EVENT_LABELS[t]}</option>
                ))}
              </select>
            </div>
            <div className="flex-1">
              <label htmlFor="ev-date" className={label}>Date</label>
              <input id="ev-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} className={field} />
            </div>
          </div>
          <div>
            <label htmlFor="ev-weight" className={label}>Share of your grade (%)</label>
            <input id="ev-weight" type="number" min={0} max={100} value={weight}
                   onChange={(e) => setWeight(Number(e.target.value))} className={`${field} w-28`} />
          </div>
          <div>
            <label htmlFor="ev-desc" className={label}>Notes (optional)</label>
            <textarea id="ev-desc" value={desc} onChange={(e) => setDesc(e.target.value)} rows={2}
                      className={`${field} resize-none`} />
          </div>
        </div>

        {error && <p className="mt-3 text-sm font-bold text-[#C8324F]">{error}</p>}

        <div className="mt-6 flex items-center justify-end gap-3">
          <button type="button" onClick={onClose}
                  className={`px-3 py-2 font-bold text-[#182B49]/70 underline-offset-4 hover:underline ${focusRing}`}>
            Cancel
          </button>
          <button
            type="submit"
            disabled={!title.trim() || saving}
            className={`border-2 border-[#182B49] bg-[#1F4FD1] px-4 py-2 font-bold text-white transition hover:-translate-y-0.5 hover:shadow-[3px_3px_0_#182B49] disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:translate-y-0 disabled:hover:shadow-none ${focusRing}`}
          >
            {saving ? "Saving…" : prefill ? "Save to calendar" : "Add event"}
          </button>
        </div>
      </form>
    </div>
  );
}
