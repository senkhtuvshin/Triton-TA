"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Plus } from "lucide-react";
import { useCourse } from "@/lib/CourseContext";
import { STATUS_LABELS } from "@/lib/types";
import type { HomeworkError, ErrorStatus, DeepDiveResponse } from "@/lib/types";
import { getHomeworkErrors, logHomeworkError, updateErrorStatus, getDeepDive } from "@/lib/api";
import StackedLetters from "@/components/ui/StackedLetters";
import MascotSays from "@/components/brand/MascotSays";
import { WarrenBear } from "@/components/brand/Landmarks";
import { warrenBearLine } from "@/lib/warrenBear";
import PixelScene from "@/components/brand/PixelScene";
import { GROVE_SCENE } from "@/components/brand/scenes";

// ── Shared styling ───────────────────────────────────────────────────────

const focusRing =
  "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1F4FD1]";
const displayFont = { fontFamily: "var(--font-display)" };

/** Status colours: coral to clear, gold in review, sea glass when mastered. */
const STATUS_COLOUR: Record<ErrorStatus, string> = {
  unresolved: "#F25C78",
  reviewing:  "#FFCD00",
  mastered:   "#7EC8B8",
};
const STATUS_ORDER: ErrorStatus[] = ["unresolved", "reviewing", "mastered"];

function prettyTopic(topic: string): string {
  return topic.replace(/_/g, " ");
}

function Loading({ label }: { label: string }) {
  return (
    <div className="flex items-center gap-1.5 py-2" aria-label={label}>
      <span className="h-2.5 w-2.5 animate-bounce bg-[#182B49] [animation-delay:0ms]" />
      <span className="h-2.5 w-2.5 animate-bounce bg-[#1F4FD1] [animation-delay:150ms]" />
      <span className="h-2.5 w-2.5 animate-bounce bg-[#FFCD00] [animation-delay:300ms]" />
    </div>
  );
}

// ── Recovery plan (3 steps, so numbering is real) ────────────────────────

function RecoveryPlan({ plan }: { plan: DeepDiveResponse }) {
  const steps = [
    { label: "Refresh the concept", content: plan.refresher },
    { label: "Try this problem", content: plan.simplified_problem },
    { label: "Re-read this part of your notes", content: plan.pdf_pointer },
  ];
  return (
    <ol className="mt-4 space-y-3">
      {steps.map((step, i) => (
        <li key={step.label} className="grid grid-cols-[2rem_1fr] gap-3">
          <span className="grid h-8 w-8 place-items-center bg-[#182B49] text-sm font-bold text-white" style={displayFont}>
            {i + 1}
          </span>
          <div>
            <p className="font-bold">{step.label}</p>
            <p className="mt-0.5 leading-relaxed text-[#182B49]/80">{step.content}</p>
          </div>
        </li>
      ))}
    </ol>
  );
}

// ── The selected mistake ─────────────────────────────────────────────────

function MistakeDetail({
  err,
  courseId,
  onStatusChange,
}: {
  err: HomeworkError;
  courseId: string;
  onStatusChange: (updated: HomeworkError) => void;
}) {
  const [statusSaving, setStatusSaving] = useState<ErrorStatus | null>(null);
  const [plan,         setPlan]         = useState<DeepDiveResponse | null>(null);
  const [planLoading,  setPlanLoading]  = useState(false);
  const [planError,    setPlanError]    = useState<string | null>(null);

  // A different mistake was picked: forget the previous one's plan.
  useEffect(() => {
    setPlan(null);
    setPlanError(null);
    setPlanLoading(false);
  }, [err.id]);

  const setStatus = async (status: ErrorStatus) => {
    if (!err.id || status === err.status) return;
    setStatusSaving(status);
    try {
      onStatusChange(await updateErrorStatus(courseId, err.id, status));
    } catch (e) {
      console.error(e);
    } finally {
      setStatusSaving(null);
    }
  };

  const makePlan = async () => {
    if (!err.id) return;
    setPlanLoading(true);
    setPlanError(null);
    try {
      setPlan(await getDeepDive(courseId, err.id));
    } catch (e) {
      setPlanError(
        e instanceof Error
          ? `The recovery plan didn't load: ${e.message}. Check that Ollama is running, then try again.`
          : "The recovery plan didn't load. Check that Ollama is running, then try again.",
      );
    } finally {
      setPlanLoading(false);
    }
  };

  return (
    <article
      className="border-2 border-[#182B49] bg-white p-5"
      style={{ boxShadow: `6px 6px 0 ${STATUS_COLOUR[err.status]}` }}
      aria-labelledby="mistake-title"
    >
      <p className="text-sm font-bold text-[#182B49]/60">
        {err.homework_id}, problem {err.problem}
        {err.attempts > 1 ? `, ${err.attempts} attempts` : ""}
      </p>
      <h2 id="mistake-title" className="mt-1 text-2xl font-bold capitalize leading-tight" style={displayFont}>
        {prettyTopic(err.topic)}
      </h2>
      {err.subtopic && <p className="mt-1 capitalize text-[#182B49]/70">{prettyTopic(err.subtopic)}</p>}
      {err.description && <p className="mt-3 leading-relaxed">{err.description}</p>}

      {/* Where it stands: pick a status directly */}
      <p className="mt-5 text-sm font-bold text-[#182B49]/60" id="status-label">Where it stands</p>
      <div className="mt-2 flex border-2 border-[#182B49]" role="group" aria-labelledby="status-label">
        {STATUS_ORDER.map((s) => {
          const current = err.status === s;
          return (
            <button
              key={s}
              type="button"
              onClick={() => setStatus(s)}
              aria-pressed={current}
              disabled={statusSaving !== null}
              className={`flex-1 border-r-2 border-[#182B49] px-2 py-2 text-sm font-bold transition-colors last:border-r-0 disabled:cursor-wait ${focusRing}
                ${current ? "text-[#182B49]" : "bg-white text-[#182B49]/55 hover:bg-[#EEF3FD] hover:text-[#182B49]"}`}
              style={current ? { background: STATUS_COLOUR[s] } : undefined}
            >
              {statusSaving === s ? "Saving…" : STATUS_LABELS[s]}
            </button>
          );
        })}
      </div>

      {/* Recovery plan */}
      {err.status !== "mastered" && (
        <div className="mt-6 border-t-2 border-[#182B49]/10 pt-5">
          {!plan && !planLoading && (
            <button
              type="button"
              onClick={makePlan}
              className={`border-2 border-[#182B49] bg-[#1F4FD1] px-4 py-2 font-bold text-white transition hover:-translate-y-0.5 hover:shadow-[3px_3px_0_#182B49] ${focusRing}`}
            >
              Make a recovery plan
            </button>
          )}
          {planLoading && (
            <>
              <p className="text-sm font-bold text-[#182B49]/70">Writing a 3-step plan from your notes…</p>
              <Loading label="Making a recovery plan" />
            </>
          )}
          {planError && <p className="mt-2 text-sm font-bold text-[#C8324F]">{planError}</p>}
          {plan && (
            <>
              <h3 className="text-lg font-bold" style={displayFont}>Your recovery plan</h3>
              <RecoveryPlan plan={plan} />
            </>
          )}
        </div>
      )}
    </article>
  );
}

// ── Log-a-mistake form ───────────────────────────────────────────────────

const EMPTY_FORM = { homework_id: "", problem: "", topic: "", subtopic: "", description: "" };

function LogMistakeForm({
  courseCode,
  onSave,
  onCancel,
}: {
  courseCode: string;
  onSave: (form: typeof EMPTY_FORM) => Promise<void>;
  onCancel: () => void;
}) {
  const [form, setForm] = useState(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = (k: keyof typeof EMPTY_FORM) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
    setForm((f) => ({ ...f, [k]: e.target.value }));

  const field =
    "w-full border-2 border-[#182B49] bg-white px-3 py-2 text-[#182B49] placeholder:text-[#182B49]/40 focus:outline-none focus-visible:bg-[#FFFBEA]";
  const label = "mb-1 block text-sm font-bold text-[#182B49]/75";

  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault();
        if (!form.homework_id.trim() || !form.problem.trim() || !form.topic.trim()) return;
        setSaving(true);
        setError(null);
        try {
          await onSave(form);
        } catch (err) {
          setError(err instanceof Error ? err.message : "The mistake wasn't saved. Try again.");
        } finally {
          setSaving(false);
        }
      }}
      className="mt-6 max-w-3xl border-2 border-[#182B49] bg-white p-5 shadow-[6px_6px_0_#FFCD00]"
      aria-labelledby="log-title"
    >
      <h2 id="log-title" className="text-lg font-bold" style={displayFont}>Log a mistake in {courseCode}</h2>
      <div className="mt-4 grid gap-4 sm:grid-cols-2">
        <div>
          <label htmlFor="m-hw" className={label}>Homework</label>
          <input id="m-hw" required autoFocus value={form.homework_id} onChange={set("homework_id")} placeholder="HW3" className={field} />
        </div>
        <div>
          <label htmlFor="m-problem" className={label}>Problem</label>
          <input id="m-problem" required value={form.problem} onChange={set("problem")} placeholder="4b" className={field} />
        </div>
        <div>
          <label htmlFor="m-topic" className={label}>Topic</label>
          <input id="m-topic" required value={form.topic} onChange={set("topic")} placeholder="Chain rule" className={field} />
        </div>
        <div>
          <label htmlFor="m-sub" className={label}>Subtopic (optional)</label>
          <input id="m-sub" value={form.subtopic} onChange={set("subtopic")} placeholder="Inner function" className={field} />
        </div>
      </div>
      <div className="mt-4">
        <label htmlFor="m-desc" className={label}>What went wrong? (optional)</label>
        <textarea id="m-desc" rows={2} value={form.description} onChange={set("description")}
                  placeholder="I forgot to multiply by the inner derivative." className={`${field} resize-none`} />
      </div>
      {error && <p className="mt-3 text-sm font-bold text-[#C8324F]">{error}</p>}
      <div className="mt-5 flex items-center gap-3">
        <button
          type="submit"
          disabled={saving}
          className={`border-2 border-[#182B49] bg-[#1F4FD1] px-4 py-2 font-bold text-white transition hover:-translate-y-0.5 hover:shadow-[3px_3px_0_#182B49] disabled:opacity-50 ${focusRing}`}
        >
          {saving ? "Saving…" : "Save mistake"}
        </button>
        <button type="button" onClick={onCancel} className={`px-2 py-2 font-bold text-[#182B49]/70 underline-offset-4 hover:underline ${focusRing}`}>
          Cancel
        </button>
      </div>
    </form>
  );
}

// ── Page ─────────────────────────────────────────────────────────────────

export default function ProgressPage() {
  const { courseId, currentCourse } = useCourse();
  const courseCode = currentCourse?.code ?? courseId.replace(/_/g, " ").toUpperCase();

  const [errors,     setErrors]     = useState<HomeworkError[]>([]);
  const [loading,    setLoading]    = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [showForm,   setShowForm]   = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const fetchErrors = useCallback(() => {
    setLoading(true);
    setLoadFailed(false);
    getHomeworkErrors(courseId)
      .then((d) => setErrors(d.errors))
      .catch((e) => { console.error(e); setLoadFailed(true); })
      .finally(() => setLoading(false));
  }, [courseId]);

  useEffect(() => { fetchErrors(); }, [fetchErrors]);

  // Open mistakes first, then in review, then mastered.
  const ordered = useMemo(
    () => STATUS_ORDER.flatMap((s) => errors.filter((e) => e.status === s)),
    [errors],
  );
  const selected = ordered.find((e) => e.id === selectedId) ?? ordered[0] ?? null;
  const count = (s: ErrorStatus) => errors.filter((e) => e.status === s).length;
  const open = count("unresolved");

  const headline = loading
    ? " "
    : errors.length === 0
      ? "Nothing logged yet."
      : open === 0
        ? "Nothing left to clear."
        : `${open} mistake${open === 1 ? "" : "s"} to clear.`;

  const handleStatusChange = (updated: HomeworkError) => {
    setErrors((prev) => prev.map((e) => (e.id === updated.id ? updated : e)));
  };

  const handleSave = async (form: typeof EMPTY_FORM) => {
    const created = await logHomeworkError(courseId, {
      ...form,
      status: "unresolved",
      resolved: false,
      attempts: 1,
    });
    setErrors((prev) => [...prev, created]);
    setSelectedId(created.id ?? null);
    setShowForm(false);
  };

  return (
    <div
      className="relative h-full overflow-y-auto bg-[var(--page)] text-[#182B49]"
      style={{ fontFamily: "var(--font-reading), system-ui, sans-serif" }}
    >
      <PixelScene bits={GROVE_SCENE} />
      <div className="relative mx-auto max-w-6xl px-5 pb-16 pt-20 sm:px-10">
        {/* ── Header ───────────────────────────────────────────── */}
        <div className="flex flex-wrap items-end justify-between gap-6">
          <div>
            <p className="text-sm font-bold text-[#182B49]/60">Progress in {courseCode}</p>
            <h1 className="mt-1 text-[clamp(2rem,5vw,3.5rem)] font-bold leading-[1.1] tracking-tight" style={displayFont}>
              <StackedLetters text={headline} />
            </h1>
            {errors.length > 0 && (
              <p className="mt-3 text-lg text-[#182B49]/75">
                {count("unresolved")} unresolved, {count("reviewing")} in review, {count("mastered")} mastered.
              </p>
            )}
            {!loading && !loadFailed && (
              <div className="mt-5">
                <MascotSays mascot={<WarrenBear size={80} />} name="Warren Bear" {...warrenBearLine(errors, courseCode)} />
              </div>
            )}
          </div>
          {!showForm && (
            <span className="group relative">
              <button
                type="button"
                onClick={() => setShowForm(true)}
                className={`flex h-11 items-center gap-1.5 border-2 border-[#182B49] bg-[#1F4FD1] px-4 font-bold text-white transition hover:-translate-y-0.5 hover:shadow-[3px_3px_0_#182B49] ${focusRing}`}
              >
                <Plus size={18} strokeWidth={2.5} /> Log a mistake
              </button>
              <span
                aria-hidden="true"
                className="pointer-events-none absolute -bottom-9 right-1 rotate-[4deg] whitespace-nowrap bg-[#DCE6FB] px-3 py-1.5 text-sm font-bold text-[#1F4FD1] opacity-0 transition duration-150 group-hover:opacity-100"
                style={displayFont}
              >
                Write it down while it&apos;s fresh
              </span>
            </span>
          )}
        </div>

        {showForm && (
          <LogMistakeForm courseCode={courseCode} onSave={handleSave} onCancel={() => setShowForm(false)} />
        )}

        {/* ── Body ─────────────────────────────────────────────── */}
        {loading ? (
          <div className="mt-12"><Loading label="Loading your mistakes" /></div>
        ) : loadFailed ? (
          <p className="mt-12 max-w-[60ch] font-bold text-[#C8324F]">
            Your mistakes didn&apos;t load. Check that the backend is running, then{" "}
            <button type="button" onClick={fetchErrors} className={`underline underline-offset-4 ${focusRing}`}>try again</button>.
          </p>
        ) : errors.length === 0 ? (
          <p className="mt-6 max-w-[60ch] text-[#182B49]/70">
            Logged mistakes also help elsewhere: King Triton brings them up when they&apos;re relevant, and Sun God
            flags the week before an exam they show up on.
          </p>
        ) : (
          <div className="mt-12 grid gap-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,26rem)]">
            {/* Brik-style stacked list: the selected mistake is dark and nudged right, the rest faded */}
            <ul aria-label="Your mistakes" className="min-w-0">
              {ordered.map((err) => {
                const isSelected = selected?.id === err.id;
                return (
                  <li key={err.id}>
                    <button
                      type="button"
                      onClick={() => setSelectedId(err.id ?? null)}
                      aria-current={isSelected ? "true" : undefined}
                      className={`group flex w-full items-start gap-3 py-1.5 text-left transition-all duration-200 ${focusRing}
                        ${isSelected ? "translate-x-4 text-[#182B49]" : "text-[#182B49]/25 hover:translate-x-2 hover:text-[#182B49]/60"}`}
                    >
                      <span
                        className="mt-[0.55em] h-3 w-3 shrink-0"
                        style={{ background: STATUS_COLOUR[err.status], opacity: isSelected ? 1 : 0.6 }}
                        aria-hidden="true"
                      />
                      <span className="min-w-0">
                        <span
                          className={`block break-words text-[clamp(1.5rem,3.2vw,2.6rem)] font-bold capitalize leading-tight ${err.status === "mastered" ? "line-through decoration-2" : ""}`}
                          style={displayFont}
                        >
                          {prettyTopic(err.topic)}
                        </span>
                        <span className="block truncate text-sm font-bold">
                          {err.homework_id} #{err.problem}
                          <span className="sr-only">, {STATUS_LABELS[err.status]}</span>
                        </span>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>

            {selected && (
              <MistakeDetail err={selected} courseId={courseId} onStatusChange={handleStatusChange} />
            )}
          </div>
        )}
      </div>
    </div>
  );
}
