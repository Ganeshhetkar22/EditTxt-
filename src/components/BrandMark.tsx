export function BrandMark({ className = 'w-7 h-7' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 40 40"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="edittxt-grad" x1="2" y1="2" x2="38" y2="38" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#7C5CFF" />
          <stop offset="100%" stopColor="#14B8A6" />
        </linearGradient>
      </defs>
      <rect x="1.5" y="1.5" width="37" height="37" rx="9" fill="#0F172A" stroke="url(#edittxt-grad)" strokeWidth="2" />
      <path d="M11 13.5H26.5V16.8H20.4V29H17.1V16.8H11V13.5Z" fill="#F8FAFC" />
      <path
        d="M25.5 22.5L29.5 26.5L25.5 30.5"
        stroke="#14B8A6"
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="29" cy="15" r="2" fill="#7C5CFF" />
    </svg>
  );
}
