"use client";

import type { CsvPreview } from "@/lib/csv-preview";
import { PREVIEW_ROW_LIMIT } from "@/lib/csv-preview";
import { VirtualTable } from "./VirtualTable";

export interface PreviewStepProps {
  file: File;
  preview: CsvPreview;
  onConfirm: () => void;
  onBack: () => void;
}

function formatSize(bytes: number): string {
  return bytes < 1024 * 1024
    ? `${(bytes / 1024).toFixed(1)} KB`
    : `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function PreviewStep({ file, preview, onConfirm, onBack }: PreviewStepProps) {
  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <h2 className="truncate text-lg font-semibold text-ink" title={file.name}>
            {file.name}
          </h2>
          <p className="mt-0.5 text-sm text-ink-3">
            {formatSize(file.size)} · {preview.rows.length.toLocaleString()}
            {preview.truncated ? "+" : ""} rows × {preview.headers.length} columns
          </p>
        </div>
        <div className="flex shrink-0 gap-2">
          <button
            type="button"
            onClick={onBack}
            className="rounded-lg border border-edge bg-surface px-4 py-2 text-sm font-medium text-ink-2 transition-colors hover:bg-accent-soft"
          >
            Choose another file
          </button>
          <button
            type="button"
            onClick={onConfirm}
            className="rounded-lg bg-accent px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-accent-strong"
          >
            Confirm import →
          </button>
        </div>
      </div>

      {preview.truncated && (
        <p className="rounded-lg bg-serious-soft px-3 py-2 text-sm text-serious">
          Preview shows the first {PREVIEW_ROW_LIMIT.toLocaleString()} rows. The import
          itself accepts up to {PREVIEW_ROW_LIMIT.toLocaleString()} data rows.
        </p>
      )}

      <VirtualTable headers={preview.headers} rows={preview.rows} maxHeight={480} />

      <p className="text-xs text-ink-3">
        This is a raw preview of your file — no AI has run yet. Column mapping happens on
        the server after you confirm.
      </p>
    </div>
  );
}
