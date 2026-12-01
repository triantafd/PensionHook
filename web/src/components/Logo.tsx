export function Logo({ size = 28 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 28 28" aria-hidden="true" className="shrink-0">
      <circle cx="14" cy="14" r="12" fill="none" stroke="#FF4FA0" strokeWidth="2.5" />
      <path d="M9 15.5l3.5 3.5L19 10" fill="none" stroke="#FF4FA0" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
