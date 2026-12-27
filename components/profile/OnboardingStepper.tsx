export function OnboardingStepper({
  step,
}: {
  step: number;
}) {
  const steps = ["Basics", "Preferences", "Delivery"];
  return (
    <ol
      className="grid grid-cols-3 gap-2"
      aria-label={`Onboarding progress, step ${step + 1} of ${steps.length}`}
    >
      {steps.map((label, index) => (
        <li key={label} className="min-w-0">
          <div
            className={`h-1.5 rounded-full ${
              index <= step ? "bg-emerald-600" : "bg-stone-200"
            }`}
          />
          <p
            className={`mt-2 text-xs font-bold ${
              index === step ? "text-emerald-800" : "text-stone-400"
            }`}
          >
            {index + 1}. {label}
          </p>
        </li>
      ))}
    </ol>
  );
}
