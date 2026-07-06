const STEPS = ["Upload", "Preview", "Process", "Results"] as const;

export function Stepper({ activeIndex }: { activeIndex: number }) {
  return (
    <ol className="flex items-center gap-1 sm:gap-2" aria-label="Import steps">
      {STEPS.map((label, index) => {
        const state =
          index < activeIndex ? "done" : index === activeIndex ? "active" : "todo";
        return (
          <li key={label} className="flex items-center gap-1 sm:gap-2">
            {index > 0 && <span className="h-px w-4 bg-hairline sm:w-8" aria-hidden="true" />}
            <span
              className={`flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium sm:text-sm ${
                state === "active"
                  ? "bg-accent-soft text-accent"
                  : state === "done"
                    ? "text-good"
                    : "text-ink-3"
              }`}
              aria-current={state === "active" ? "step" : undefined}
            >
              <span
                className={`flex h-4 w-4 items-center justify-center rounded-full text-[10px] font-semibold sm:h-5 sm:w-5 sm:text-xs ${
                  state === "active"
                    ? "bg-accent text-white"
                    : state === "done"
                      ? "bg-good text-white"
                      : "bg-hairline text-ink-2"
                }`}
              >
                {state === "done" ? "✓" : index + 1}
              </span>
              <span className="hidden sm:inline">{label}</span>
            </span>
          </li>
        );
      })}
    </ol>
  );
}
