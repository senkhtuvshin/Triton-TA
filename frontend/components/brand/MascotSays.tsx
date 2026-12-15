import type React from "react";

/**
 * A mascot with a speech bubble beside it (Sun God on the calendar, Warren
 * Bear on Progress). The whole row is a `group`, so hovering it plays the
 * mascot's landmark animation. The bubble's shadow turns coral when `urgent`.
 */
export default function MascotSays({
  mascot,
  name,
  text,
  urgent = false,
}: {
  mascot: React.ReactNode;
  name: string;
  text: string;
  urgent?: boolean;
}) {
  return (
    <div className="group flex items-end gap-3">
      <span className="shrink-0">{mascot}</span>
      <div
        className="relative mb-3 max-w-xl border-2 border-[#182B49] bg-white px-4 py-2.5"
        style={{ boxShadow: `4px 4px 0 ${urgent ? "#F25C78" : "#FFCD00"}` }}
        aria-live="polite"
      >
        {/* tail pointing at the mascot */}
        <span
          className="absolute -left-[9px] bottom-3 h-4 w-4 rotate-45 border-b-2 border-l-2 border-[#182B49] bg-white"
          aria-hidden="true"
        />
        <p className="text-xs font-bold text-[#182B49]/60" style={{ fontFamily: "var(--font-display)" }}>
          {name} says
        </p>
        <p className="mt-0.5 font-bold leading-snug">{text}</p>
      </div>
    </div>
  );
}
