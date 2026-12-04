/** Original piggy-bank drawings for "a saving landed". Each plays its animation once when mounted. */

/** A: a € coin drops into the piggy's slot, the piggy squashes, a small sparkle. */
export function PiggyDrop({ size = 140 }: { size?: number }) {
  return (
    <svg viewBox="0 0 170 170" width={size} height={size} role="img" aria-label="Saved into your pension" className="shrink-0 overflow-visible">
      <g className="piggy-spark">
        <path d="M85 22 l3 8 8 3 -8 3 -3 8 -3 -8 -8 -3 8 -3z" fill="#FFC857" />
        <circle cx="120" cy="40" r="3" fill="#FF8CC4" />
        <circle cx="52" cy="44" r="2.5" fill="#FF8CC4" />
      </g>
      <g className="piggy-bounce">
        <ellipse cx="85" cy="112" rx="58" ry="42" fill="#FF4FA0" />
        <ellipse cx="139" cy="108" rx="14" ry="12" fill="#FF8CC4" />
        <circle cx="135" cy="107" r="2.4" fill="#100C24" />
        <circle cx="143" cy="107" r="2.4" fill="#100C24" />
        <path d="M58 78 l-6 -18 18 10z" fill="#FF4FA0" />
        <circle cx="112" cy="95" r="3.6" fill="#100C24" />
        <rect x="68" y="70" width="34" height="7" rx="3.5" fill="#100C24" />
        <rect x="52" y="146" width="12" height="16" rx="5" fill="#E23F8C" />
        <rect x="104" y="146" width="12" height="16" rx="5" fill="#E23F8C" />
        <path d="M28 106 q-14 -6 -8 -16 q6 -8 12 2" fill="none" stroke="#FF4FA0" strokeWidth="5" strokeLinecap="round" />
      </g>
      <g className="piggy-coin">
        <circle cx="85" cy="70" r="15" fill="#FFC857" stroke="#E0A83A" strokeWidth="3" />
        <text x="85" y="76" textAnchor="middle" fontFamily="Inter, sans-serif" fontWeight="700" fontSize="16" fill="#7A5A10">
          €
        </text>
      </g>
    </svg>
  );
}

/** C: agent → coin → your piggy, small and sideways. */
export function AgentToPiggy() {
  return (
    <svg viewBox="0 0 150 44" width="150" height="44" aria-hidden="true" className="shrink-0 overflow-visible">
      <rect x="2" y="8" width="30" height="28" rx="8" fill="#3A2E63" stroke="#8A83A6" />
      <circle cx="12" cy="20" r="3" fill="#3DDC97" />
      <circle cx="22" cy="20" r="3" fill="#3DDC97" />
      <rect x="10" y="27" width="14" height="3" rx="1.5" fill="#8A83A6" />
      <g className="piggy-slide">
        <circle cx="40" cy="22" r="8" fill="#FFC857" stroke="#E0A83A" strokeWidth="2" />
      </g>
      <g className="piggy-nod">
        <ellipse cx="132" cy="25" rx="16" ry="12" fill="#FF4FA0" />
        <ellipse cx="146" cy="24" rx="4" ry="3.5" fill="#FF8CC4" />
        <rect x="125" y="13" width="10" height="3" rx="1.5" fill="#100C24" />
      </g>
    </svg>
  );
}
