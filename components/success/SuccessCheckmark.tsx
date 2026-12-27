export function SuccessCheckmark() {
  return (
    <svg
      viewBox="0 0 48 48"
      className="h-10 w-10 text-white"
      fill="none"
      aria-hidden="true"
    >
      <circle
        cx="24"
        cy="24"
        r="22"
        className="stroke-current opacity-25"
        strokeWidth="2"
      />
      <path
        d="m14 24 7 7 14-15"
        className="success-checkmark-path"
        stroke="currentColor"
        strokeWidth="3.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
