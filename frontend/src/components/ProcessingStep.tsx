"use client";

export interface ProcessingStepProps {
  processedRows: number;
  totalRows: number;
  batchesDone: number;
  totalBatches: number;
  importedCount: number;
  skippedCount: number;
  onCancel: () => void;
}

export function ProcessingStep({
  processedRows,
  totalRows,
  batchesDone,
  totalBatches,
  importedCount,
  skippedCount,
  onCancel,
}: ProcessingStepProps) {
  const percent = totalRows > 0 ? Math.round((processedRows / totalRows) * 100) : 0;

  return (
    <div className="mx-auto max-w-xl space-y-6 rounded-2xl border border-edge bg-surface px-6 py-10 text-center">
      <div>
        <div
          className="mx-auto mb-4 h-8 w-8 animate-spin rounded-full border-[3px] border-accent border-t-transparent"
          aria-hidden="true"
        />
        <h2 className="text-lg font-semibold text-ink">AI is mapping your leads…</h2>
        <p className="mt-1 text-sm text-ink-3">
          {totalBatches > 0
            ? `Batch ${Math.min(batchesDone + 1, totalBatches)} of ${totalBatches} · rows are processed in parallel`
            : "Uploading and parsing on the server…"}
        </p>
      </div>

      <div>
        <div
          className="h-2 w-full overflow-hidden rounded-full bg-hairline"
          role="progressbar"
          aria-valuenow={percent}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-label="Import progress"
        >
          <div
            className="h-full rounded-full bg-accent transition-[width] duration-500 ease-out"
            style={{ width: `${percent}%` }}
          />
        </div>
        <div className="mt-2 flex justify-between text-sm">
          <span className="text-ink-2 tabular-nums">
            {processedRows.toLocaleString()} / {totalRows.toLocaleString()} rows
          </span>
          <span className="font-medium text-ink tabular-nums">{percent}%</span>
        </div>
      </div>

      <div className="flex justify-center gap-6 text-sm">
        <span className="flex items-center gap-1.5 text-ink-2">
          <span className="h-2 w-2 rounded-full bg-good" aria-hidden="true" />
          {importedCount.toLocaleString()} imported
        </span>
        <span className="flex items-center gap-1.5 text-ink-2">
          <span className="h-2 w-2 rounded-full bg-serious" aria-hidden="true" />
          {skippedCount.toLocaleString()} skipped
        </span>
      </div>

      <button
        type="button"
        onClick={onCancel}
        className="rounded-lg border border-edge bg-surface px-4 py-2 text-sm font-medium text-ink-2 transition-colors hover:bg-bad-soft hover:text-bad"
      >
        Cancel import
      </button>
    </div>
  );
}
