"use client";

import { useMemo, useState } from "react";
import { downloadImportedCsv, downloadSkippedCsv } from "@/lib/download";
import {
  CRM_FIELDS,
  type ImportSummary,
  type LeadRecord,
  type SkippedRecord,
} from "@/lib/types";
import { StatCard } from "./StatCard";
import { VirtualTable } from "./VirtualTable";

export interface ResultsStepProps {
  summary: ImportSummary | null;
  imported: LeadRecord[];
  skipped: SkippedRecord[];
  /** Set when the run ended with an error event / broken stream. */
  error: string | null;
  onRestart: () => void;
}

const SKIP_LABELS: Record<SkippedRecord["reason_code"], string> = {
  MISSING_CONTACT: "No contact info",
  AI_FAILED: "AI failed",
  EMPTY_ROW: "Empty row",
};

export function ResultsStep({ summary, imported, skipped, error, onRestart }: ResultsStepProps) {
  const [tab, setTab] = useState<"imported" | "skipped">("imported");

  const importedRows = useMemo(
    () => imported.map((record) => CRM_FIELDS.map((field) => String(record[field] ?? ""))),
    [imported],
  );
  const skippedRows = useMemo(
    () =>
      skipped.map((record) => [
        String(record.row_index + 1),
        SKIP_LABELS[record.reason_code],
        record.reason,
        Object.entries(record.raw)
          .filter(([, value]) => value)
          .map(([key, value]) => `${key}: ${value}`)
          .join(" · "),
      ]),
    [skipped],
  );

  const durationSec = summary ? (summary.durationMs / 1000).toFixed(1) : "—";
  const totalRows = summary?.totalRows ?? imported.length + skipped.length;

  return (
    <div className="space-y-4">
      {error && (
        <div role="alert" className="rounded-xl bg-bad-soft px-4 py-3 text-sm text-bad">
          <span className="font-semibold">Import ended early: </span>
          {error}
          {imported.length + skipped.length > 0 && " Partial results are shown below."}
        </div>
      )}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Total rows" value={totalRows.toLocaleString()} tone="accent" />
        <StatCard label="Imported" value={imported.length.toLocaleString()} tone="good" />
        <StatCard label="Skipped" value={skipped.length.toLocaleString()} tone="serious" />
        <StatCard label="Duration" value={`${durationSec}s`} />
      </div>

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex rounded-lg border border-edge bg-surface p-0.5" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={tab === "imported"}
            onClick={() => setTab("imported")}
            className={`rounded-md px-3.5 py-1.5 text-sm font-medium transition-colors ${
              tab === "imported" ? "bg-accent-soft text-accent" : "text-ink-3 hover:text-ink"
            }`}
          >
            Imported ({imported.length.toLocaleString()})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === "skipped"}
            onClick={() => setTab("skipped")}
            className={`rounded-md px-3.5 py-1.5 text-sm font-medium transition-colors ${
              tab === "skipped" ? "bg-accent-soft text-accent" : "text-ink-3 hover:text-ink"
            }`}
          >
            Skipped ({skipped.length.toLocaleString()})
          </button>
        </div>

        <div className="flex shrink-0 gap-2">
          <button
            type="button"
            onClick={() =>
              tab === "imported" ? downloadImportedCsv(imported) : downloadSkippedCsv(skipped)
            }
            disabled={tab === "imported" ? imported.length === 0 : skipped.length === 0}
            className="rounded-lg border border-edge bg-surface px-4 py-2 text-sm font-medium text-ink-2 transition-colors hover:bg-accent-soft disabled:cursor-not-allowed disabled:opacity-50"
          >
            ⬇ Download {tab} CSV
          </button>
          <button
            type="button"
            onClick={onRestart}
            className="rounded-lg bg-accent px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-accent-strong"
          >
            Import another file
          </button>
        </div>
      </div>

      {tab === "imported" ? (
        <VirtualTable
          key="imported"
          headers={[...CRM_FIELDS]}
          rows={importedRows}
          maxHeight={480}
          emptyMessage="No records were imported."
        />
      ) : (
        <VirtualTable
          key="skipped"
          headers={["row", "reason", "detail", "original data"]}
          rows={skippedRows}
          maxHeight={480}
          emptyMessage="Nothing was skipped — every row imported cleanly. 🎉"
        />
      )}
    </div>
  );
}
