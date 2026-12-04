/** SwapToRetire mark: the swap's two arrows around a coin ("every swap puts a coin aside"). */
export function Logo({ size = 28 }: { size?: number }) {
  const small = size <= 24;
  const w = small ? 6.5 : 5.5;
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden="true" className="shrink-0">
      <path d="M14 26a19 19 0 0 1 33-9" fill="none" stroke="#FF4FA0" strokeWidth={w} strokeLinecap="round" />
      <path d="M49 9v10H39" fill="none" stroke="#FF4FA0" strokeWidth={w} strokeLinecap="round" strokeLinejoin="round" />
      <path d="M50 38a19 19 0 0 1-33 9" fill="none" stroke="#FF8CC4" strokeWidth={w} strokeLinecap="round" />
      <path d="M15 55V45h10" fill="none" stroke="#FF8CC4" strokeWidth={w} strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="32" cy="32" r="11" fill="#FFC857" />
      <circle cx="32" cy="32" r="8.2" fill="none" stroke="#E0A83A" strokeWidth="1.4" />
      {!small && <path d="M27.2 28.6a6 6 0 0 1 5.2-3.4" fill="none" stroke="#FFF3C9" strokeWidth="2" strokeLinecap="round" />}
    </svg>
  );
}
