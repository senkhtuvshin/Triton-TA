/**
 * Text split into letters, so hovering a single letter pops it out as a
 * stack of coloured copies (pink, royal blue, gold), the way brik.space's
 * headline does. Words never break mid-word.
 *
 * `lift` also nudges the hovered letter up and tilts it. Leave it off where
 * the letter sits on top of other layers that must stay aligned (the
 * contour headline).
 */
export default function StackedLetters({ text, lift = true, hover = true }: { text: string; lift?: boolean; hover?: boolean }) {
  const words = text.split(" ");
  const cls = hover ? `stack-ch${lift ? " stack-lift" : ""}` : "inline-block";
  return (
    <>
      {words.map((word, w) => (
        <span key={w}>
          <span className="inline-block whitespace-nowrap">
            {[...word].map((ch, i) => (
              <span key={i} className={cls}>
                {ch}
              </span>
            ))}
          </span>
          {w < words.length - 1 ? " " : null}
        </span>
      ))}
    </>
  );
}
