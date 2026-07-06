export interface StatCardProps {
  label: string;
  value: string;
  /** Small identity dot next to the label; value text stays in ink. */
  tone?: "neutral" | "accent" | "good" | "serious";
}

const DOT_TONES: Record<NonNullable<StatCardProps["tone"]>, string> = {
  neutral: "bg-ink-3",
  accent: "bg-accent",
  good: "bg-good",
  serious: "bg-serious",
};

export function StatCard({ label, value, tone = "neutral" }: StatCardProps) {
  return (
    <div className="rounded-xl border border-edge bg-surface px-4 py-3.5">
      <div className="flex items-center gap-2">
        <span className={`h-2 w-2 rounded-full ${DOT_TONES[tone]}`} aria-hidden="true" />
        <span className="text-xs font-medium uppercase tracking-wide text-ink-3">{label}</span>
      </div>
      <div className="mt-1.5 text-2xl font-semibold text-ink sm:text-3xl">{value}</div>
    </div>
  );
}
