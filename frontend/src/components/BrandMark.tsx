export function BrandMark({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 32 32"
      className={className}
      aria-hidden="true"
      focusable="false"
    >
      <rect width="32" height="32" rx="8" fill="var(--color-raised)" />
      <rect
        x="0.75"
        y="0.75"
        width="30.5"
        height="30.5"
        rx="7.25"
        fill="none"
        stroke="var(--color-accent)"
        strokeOpacity="0.3"
      />
      <circle
        cx="16"
        cy="16"
        r="10.5"
        fill="none"
        stroke="var(--color-accent)"
        strokeOpacity="0.35"
        strokeWidth="1.4"
      />
      <path d="M16 5.5 20.6 16H16Z" fill="var(--color-accent)" />
      <path
        d="M16 26.5 11.4 16H16Z"
        fill="var(--color-accent)"
        fillOpacity="0.45"
      />
      <path
        d="M16 5.5 11.4 16H16Z"
        fill="var(--color-accent)"
        fillOpacity="0.75"
      />
      <path
        d="M16 26.5 20.6 16H16Z"
        fill="var(--color-accent)"
        fillOpacity="0.2"
      />
      <circle cx="16" cy="16" r="1.5" fill="var(--color-bg)" />
    </svg>
  );
}
