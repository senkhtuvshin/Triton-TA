"use client";
import { useEffect, useRef } from "react";
import { ArrowUp } from "lucide-react";

/**
 * The brik-style question box: a plain input with a big royal-blue arrow
 * block. Hovering the block shows a tilted sticker that says what will happen.
 * Enter sends; Shift+Enter adds a new line.
 */
export default function AskBox({
  value,
  onChange,
  onSubmit,
  placeholder,
  disabled = false,
  busyLabel = "Hang on, still answering",
  autoFocus = false,
}: {
  value: string;
  onChange: (v: string) => void;
  onSubmit: (text: string) => void;
  placeholder: string;
  disabled?: boolean;
  busyLabel?: string;
  autoFocus?: boolean;
}) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const ready = value.trim().length > 0 && !disabled;

  // Grow with the text, up to about six lines.
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 180)}px`;
  }, [value]);

  const send = () => {
    if (ready) onSubmit(value.trim());
  };

  const sticker = disabled ? busyLabel : value.trim() ? "Go ahead, send it" : "Type a question first";

  return (
    <form
      className="flex items-stretch"
      onSubmit={(e) => {
        e.preventDefault();
        send();
      }}
    >
      <label className="sr-only" htmlFor="ask-box">Ask the TA</label>
      <textarea
        id="ask-box"
        ref={ref}
        rows={1}
        value={value}
        autoFocus={autoFocus}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.shiftKey) {
            e.preventDefault();
            send();
          }
        }}
        placeholder={placeholder}
        className="min-h-[3.75rem] min-w-0 flex-1 resize-none border-2 border-r-0 border-[#182B49] bg-white px-4 py-4 text-base leading-snug text-[#182B49] placeholder:text-[#182B49]/45 focus:outline-none focus-visible:bg-[#FFFBEA]"
      />
      <span className="group relative flex">
        <button
          type="submit"
          aria-label="Send"
          aria-disabled={!ready}
          className={`grid w-16 shrink-0 place-items-center border-2 border-[#182B49] text-white transition-colors sm:w-20
            focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1F4FD1]
            ${ready ? "bg-[#1F4FD1] hover:bg-[#183FAA]" : "bg-[#1F4FD1]/80"}`}
        >
          <ArrowUp size={30} strokeWidth={2.5} className="transition-transform duration-200 group-hover:-translate-y-1" />
        </button>
        {/* tilted sticker, like brik's "Go On, Make Something" */}
        <span
          aria-hidden="true"
          className="pointer-events-none absolute -top-9 right-2 -rotate-[5deg] whitespace-nowrap bg-[#DCE6FB] px-3 py-1.5 text-sm font-bold text-[#1F4FD1] opacity-0 transition duration-150 translate-y-1 group-hover:translate-y-0 group-hover:opacity-100 group-focus-within:translate-y-0 group-focus-within:opacity-100"
          style={{ fontFamily: "var(--font-display)" }}
        >
          {sticker}
        </span>
      </span>
    </form>
  );
}
