/** The logo: two curves are the band, the dot is the estimate held inside it. */
export function Mark({ size = 22, dot = "currentColor" }: { size?: number; dot?: string }) {
  return (
    <svg width={size * 1.55} height={size} viewBox="0 0 68 44" aria-hidden="true">
      <path d="M4 22 Q34 -4 64 22 Q34 48 4 22 Z" fill="none" stroke="currentColor" strokeWidth={size < 20 ? 5 : 3.5} />
      <circle cx="34" cy="22" r={size < 20 ? 8 : 6.5} fill={dot} />
    </svg>
  );
}
