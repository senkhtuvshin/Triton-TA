import StackedLetters from "@/components/ui/StackedLetters";

/**
 * A headline drawn with concentric outlines around the letters. The text is
 * stacked several times, widest stroke first, so each layer leaves a ring.
 * Only the h1's label is read by screen readers; the layers are hidden.
 *
 * Hovering a letter pops it out as stacked coloured copies (brik.space's
 * effect). Only the top layer reacts, without moving, so the rings stay aligned.
 */
// Widths in em so the rings scale with the headline.
const RINGS: { width: number; color: string }[] = [
  { width: 0.34, color: "#182B49" },
  { width: 0.27, color: "var(--page)" },
  { width: 0.2,  color: "#FFCD00" },
  { width: 0.13, color: "var(--page)" },
  { width: 0.06, color: "#182B49" },
];

export default function ContourHeadline({ text, style }: { text: string; style?: React.CSSProperties }) {
  return (
    <h1
      className="grid pl-[0.17em] font-bold leading-[1.32] tracking-[0.01em] [&>*]:[grid-area:1/1]"
      style={style}
      aria-label={text}
    >
      {RINGS.map((r) => (
        <span key={r.width} aria-hidden="true" style={{ color: r.color, WebkitTextStroke: `${r.width}em ${r.color}` }}>
          <StackedLetters text={text} hover={false} />
        </span>
      ))}
      <span aria-hidden="true" style={{ color: "var(--page)" }}>
        <StackedLetters text={text} lift={false} />
      </span>
    </h1>
  );
}
