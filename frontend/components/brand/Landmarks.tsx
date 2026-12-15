/**
 * Small UCSD landmark icons for the menu and page mascots, drawn as simple
 * original flat shapes in our palette (homages, not reproductions):
 *
 *  - Geisel Library: the stepped, glassy tower
 *  - Sun God: the bright winged bird on its arch
 *  - Fallen Star: the little house tipping off a rooftop edge
 *  - Warren Bear: a bear made of granite boulders
 *
 * Each animates when an ancestor with the `group` class is hovered or focused
 * (see the "Landmark icons" block in globals.css). All are 48 × 48.
 */

type IconProps = { size?: number; className?: string };

const svgProps = (size: number, className = "") => ({
  width: size,
  height: size,
  viewBox: "0 0 48 48",
  className,
  "aria-hidden": true as const,
});

export function Geisel({ size = 48, className }: IconProps) {
  // Tiers get wider going up, like the real building; windows light up on hover.
  const tiers = [
    { y: 8, w: 40 }, { y: 15, w: 34 }, { y: 22, w: 28 }, { y: 29, w: 20 },
  ];
  return (
    <svg {...svgProps(size, className)}>
      <rect x="21" y="36" width="6" height="9" fill="#5B6B8C" />
      <rect x="10" y="44" width="28" height="3" fill="#B9BEC9" />
      {tiers.map((t, i) => (
        <g key={t.y}>
          <rect x={24 - t.w / 2} y={t.y} width={t.w} height="6" fill="#182B49" />
          {Array.from({ length: Math.floor(t.w / 5) }, (_, k) => (
            <rect
              key={k}
              className="lm-window"
              style={{ animationDelay: `${(i * 3 + k) * 60}ms` }}
              x={24 - t.w / 2 + 2 + k * 5}
              y={t.y + 2}
              width="3"
              height="2"
              fill="#8EB1EA"
            />
          ))}
        </g>
      ))}
      <rect x="20" y="3" width="8" height="5" fill="#182B49" />
    </svg>
  );
}

export function SunGod({ size = 48, className }: IconProps) {
  return (
    <svg {...svgProps(size, className)}>
      {/* concrete arch */}
      <path d="M7 47 L7 33 Q24 21 41 33 L41 47 L34 47 L34 36 Q24 29 14 36 L14 47 Z" fill="#B9BEC9" />
      {/* wings: flap from the shoulders on hover */}
      <g className="lm-wing-l" style={{ transformOrigin: "20px 20px" }}>
        <path d="M21 21 Q9 15 4 3 Q14 7 22 16 Z" fill="#1F4FD1" />
        <path d="M18 17 Q11 12 8 6 Q14 9 19 14 Z" fill="#7EC8B8" />
      </g>
      <g className="lm-wing-r" style={{ transformOrigin: "28px 20px" }}>
        <path d="M27 21 Q39 15 44 3 Q34 7 26 16 Z" fill="#F25C78" />
        <path d="M30 17 Q37 12 40 6 Q34 9 29 14 Z" fill="#FFCD00" />
      </g>
      {/* body, belly spots, head and beak */}
      <ellipse cx="24" cy="21" rx="6" ry="7" fill="#FFCD00" />
      <circle cx="22" cy="20" r="1.6" fill="#F25C78" />
      <circle cx="26" cy="23" r="1.6" fill="#1F4FD1" />
      <circle cx="23.5" cy="25" r="1.1" fill="#7EC8B8" />
      <circle cx="24" cy="11" r="4" fill="#F25C78" />
      <path d="M27.5 11 L31 12.5 L27.5 13 Z" fill="#FF9F45" />
      <circle cx="25" cy="10.5" r="0.9" fill="#182B49" />
    </svg>
  );
}

export function FallenStar({ size = 48, className }: IconProps) {
  return (
    <svg {...svgProps(size, className)}>
      {/* the building edge it hangs off */}
      <rect x="1" y="26" width="20" height="21" fill="#B9BEC9" />
      <rect x="4" y="30" width="4" height="4" fill="#8EB1EA" />
      <rect x="11" y="30" width="4" height="4" fill="#8EB1EA" />
      <rect x="4" y="38" width="4" height="4" fill="#8EB1EA" />
      <rect x="11" y="38" width="4" height="4" fill="#8EB1EA" />
      {/* the little house, tipping over the edge */}
      <g className="lm-house" style={{ transformOrigin: "18px 27px" }}>
        <g transform="rotate(-14 18 27)">
          <rect x="16" y="15" width="24" height="12" fill="#8EB1EA" />
          <path d="M14 15 L28 5 L42 15 Z" fill="#1F4FD1" />
          <rect x="34" y="6" width="3" height="6" fill="#5B6B8C" />
          <rect x="20" y="19" width="4" height="8" fill="#FFFFFF" />
          <rect x="29" y="18" width="6" height="5" fill="#FFFFFF" />
          <rect x="31.5" y="18" width="1" height="5" fill="#1F4FD1" />
        </g>
      </g>
    </svg>
  );
}

export function WarrenBear({ size = 48, className }: IconProps) {
  return (
    <svg {...svgProps(size, className)}>
      <g className="lm-bear" style={{ transformOrigin: "24px 46px" }}>
        {/* boulders: legs, body, arms, head, ears */}
        <ellipse cx="15" cy="42" rx="7" ry="5" fill="#8D96A6" />
        <ellipse cx="33" cy="42" rx="7" ry="5" fill="#8D96A6" />
        <ellipse cx="24" cy="31" rx="12" ry="11" fill="#A7AFBD" />
        <ellipse cx="13" cy="30" rx="4.5" ry="6" fill="#8D96A6" />
        <ellipse cx="35" cy="30" rx="4.5" ry="6" fill="#8D96A6" />
        <circle cx="24" cy="14" r="8" fill="#B9BEC9" />
        <circle cx="17.5" cy="7.5" r="3" fill="#8D96A6" />
        <circle cx="30.5" cy="7.5" r="3" fill="#8D96A6" />
        <ellipse cx="24" cy="17" rx="3.5" ry="2.5" fill="#8D96A6" />
        <circle cx="24" cy="16" r="1.2" fill="#182B49" />
        <circle cx="21" cy="12" r="1" fill="#182B49" />
        <circle cx="27" cy="12" r="1" fill="#182B49" />
        {/* boulder seams */}
        <path d="M18 25 Q24 29 30 25 M16 35 Q24 39 32 35" stroke="#8D96A6" strokeWidth="1.2" fill="none" />
      </g>
    </svg>
  );
}
