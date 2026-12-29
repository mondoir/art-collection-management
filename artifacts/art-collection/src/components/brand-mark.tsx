export function Mark({ className = "h-8 w-8" }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={className} fill="none">
      <rect x="1" y="1" width="30" height="30" rx="3" stroke="currentColor" strokeOpacity=".35" />
      <path d="M8 24 V9 L16 18 L24 9 V24" stroke="hsl(var(--sidebar-primary))" strokeWidth="2" strokeLinejoin="round" />
      <circle cx="16" cy="26" r="1.3" fill="hsl(var(--sidebar-primary))" />
    </svg>
  );
}
