"use client";

import { useCallback, useReducer, useRef, useState } from "react";
import { PreviewStep } from "@/components/PreviewStep";
import { ProcessingStep } from "@/components/ProcessingStep";
import { ResultsStep } from "@/components/ResultsStep";
import { Stepper } from "@/components/Stepper";
import { ThemeToggle } from "@/components/ThemeToggle";
import { UploadDropzone } from "@/components/UploadDropzone";
import { ApiRequestError, importCsv } from "@/lib/api";
import { parseCsvPreview, type CsvPreview } from "@/lib/csv-preview";
import type { ImportEvent, ImportSummary, LeadRecord, SkippedRecord } from "@/lib/types";

type Step = "upload" | "preview" | "processing" | "results";

interface State {
  step: Step;
  file: File | null;
  preview: CsvPreview | null;
  progress: {
    processedRows: number;
    totalRows: number;
    totalBatches: number;
    batchesDone: number;
  };
  imported: LeadRecord[];
  skipped: SkippedRecord[];
  summary: ImportSummary | null;
  error: string | null;
}

type Action =
  | { type: "FILE_ACCEPTED"; file: File; preview: CsvPreview }
  | { type: "START_IMPORT" }
  | { type: "EVENT"; event: ImportEvent }
  | { type: "STREAM_FAILED"; message: string }
  | { type: "CANCELLED" }
  | { type: "RESET" };

const INITIAL: State = {
  step: "upload",
  file: null,
  preview: null,
  progress: { processedRows: 0, totalRows: 0, totalBatches: 0, batchesDone: 0 },
  imported: [],
  skipped: [],
  summary: null,
  error: null,
};

function byRow<T extends { row_index: number }>(a: T, b: T): number {
  return a.row_index - b.row_index;
}

function reducer(state: State, action: Action): State {
  switch (action.type) {
    case "FILE_ACCEPTED":
      return { ...INITIAL, step: "preview", file: action.file, preview: action.preview };
    case "START_IMPORT":
      return {
        ...state,
        step: "processing",
        progress: { processedRows: 0, totalRows: 0, totalBatches: 0, batchesDone: 0 },
        imported: [],
        skipped: [],
        summary: null,
        error: null,
      };
    case "EVENT":
      return applyEvent(state, action.event);
    case "STREAM_FAILED":
      return { ...state, step: "results", error: action.message };
    case "CANCELLED":
      return { ...state, step: "preview", error: null };
    case "RESET":
      return INITIAL;
  }
}

function applyEvent(state: State, event: ImportEvent): State {
  switch (event.type) {
    case "start":
      return {
        ...state,
        progress: {
          processedRows: 0,
          totalRows: event.totalRows,
          totalBatches: event.totalBatches,
          batchesDone: 0,
        },
      };
    case "batch":
      return {
        ...state,
        progress: {
          ...state.progress,
          processedRows: event.processedRows,
          batchesDone: state.progress.batchesDone + 1,
        },
        imported: [...state.imported, ...event.imported],
        skipped: [...state.skipped, ...event.skipped],
      };
    case "done":
      // The done event is self-contained and authoritative.
      return {
        ...state,
        step: "results",
        imported: [...event.imported].sort(byRow),
        skipped: [...event.skipped].sort(byRow),
        summary: event.summary,
        error: null,
      };
    case "error":
      return {
        ...state,
        step: "results",
        imported: [...state.imported].sort(byRow),
        skipped: [...state.skipped].sort(byRow),
        error: event.message,
      };
  }
}

const STEP_INDEX: Record<Step, number> = { upload: 0, preview: 1, processing: 2, results: 3 };

export default function Home() {
  const [state, dispatch] = useReducer(reducer, INITIAL);
  const [readingFile, setReadingFile] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  // Latest file, reachable from the stable startImport callback.
  const fileRef = useRef<File | null>(null);
  fileRef.current = state.file;

  const handleFile = useCallback(async (file: File) => {
    setReadingFile(true);
    setPreviewError(null);
    try {
      const preview = await parseCsvPreview(file);
      dispatch({ type: "FILE_ACCEPTED", file, preview });
    } catch (error) {
      setPreviewError(error instanceof Error ? error.message : "Could not read this file.");
    } finally {
      setReadingFile(false);
    }
  }, []);

  const startImport = useCallback(async () => {
    const file = fileRef.current;
    if (!file) return;
    const controller = new AbortController();
    abortRef.current = controller;
    dispatch({ type: "START_IMPORT" });

    let sawTerminalEvent = false;
    try {
      for await (const event of importCsv(file, controller.signal)) {
        if (event.type === "done" || event.type === "error") sawTerminalEvent = true;
        dispatch({ type: "EVENT", event });
      }
      if (!sawTerminalEvent) {
        dispatch({
          type: "STREAM_FAILED",
          message: "The connection closed before the import finished.",
        });
      }
    } catch (error) {
      if (controller.signal.aborted) {
        dispatch({ type: "CANCELLED" });
      } else {
        dispatch({
          type: "STREAM_FAILED",
          message:
            error instanceof ApiRequestError
              ? error.message
              : "Something went wrong while streaming results.",
        });
      }
    } finally {
      abortRef.current = null;
    }
  }, []);

  const cancelImport = useCallback(() => abortRef.current?.abort(), []);

  return (
    <div className="mx-auto flex min-h-screen w-full max-w-7xl flex-col px-4 py-6 sm:px-6">
      <header className="mb-8 flex items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-accent text-lg font-bold text-white">
            G
          </div>
          <div>
            <h1 className="text-base font-semibold leading-tight text-ink">
              GrowEasy CSV Importer
            </h1>
            <p className="text-xs text-ink-3">Any CSV in, CRM-ready leads out</p>
          </div>
        </div>
        <div className="flex items-center gap-3">
          <div className="hidden md:block">
            <Stepper activeIndex={STEP_INDEX[state.step]} />
          </div>
          <ThemeToggle />
        </div>
      </header>

      <div className="mb-6 md:hidden">
        <Stepper activeIndex={STEP_INDEX[state.step]} />
      </div>

      <main className="flex-1">
        {state.step === "upload" && (
          <div className="mx-auto max-w-2xl">
            <UploadDropzone onFile={handleFile} busy={readingFile} />
            {previewError && (
              <p role="alert" className="mt-3 rounded-lg bg-bad-soft px-3 py-2 text-sm text-bad">
                {previewError}
              </p>
            )}
            <div className="mt-8 grid gap-3 text-sm text-ink-2 sm:grid-cols-3">
              <div className="rounded-xl border border-edge bg-surface p-4">
                <p className="font-medium text-ink">1 · Upload anything</p>
                <p className="mt-1 text-ink-3">
                  Facebook leads, Google Ads exports, CRM dumps, hand-made sheets.
                </p>
              </div>
              <div className="rounded-xl border border-edge bg-surface p-4">
                <p className="font-medium text-ink">2 · Preview instantly</p>
                <p className="mt-1 text-ink-3">
                  Check the raw rows before anything is processed.
                </p>
              </div>
              <div className="rounded-xl border border-edge bg-surface p-4">
                <p className="font-medium text-ink">3 · AI maps the fields</p>
                <p className="mt-1 text-ink-3">
                  Columns are matched to the GrowEasy CRM schema in batches, live.
                </p>
              </div>
            </div>
          </div>
        )}

        {state.step === "preview" && state.file && state.preview && (
          <PreviewStep
            file={state.file}
            preview={state.preview}
            onConfirm={startImport}
            onBack={() => dispatch({ type: "RESET" })}
          />
        )}

        {state.step === "processing" && (
          <ProcessingStep
            processedRows={state.progress.processedRows}
            totalRows={state.progress.totalRows || state.preview?.rows.length || 0}
            batchesDone={state.progress.batchesDone}
            totalBatches={state.progress.totalBatches}
            importedCount={state.imported.length}
            skippedCount={state.skipped.length}
            onCancel={cancelImport}
          />
        )}

        {state.step === "results" && (
          <ResultsStep
            summary={state.summary}
            imported={state.imported}
            skipped={state.skipped}
            error={state.error}
            onRestart={() => dispatch({ type: "RESET" })}
          />
        )}
      </main>

      <footer className="mt-10 border-t border-hairline pt-4 text-center text-xs text-ink-3">
        GrowEasy assignment — AI-powered CSV importer. Rows without an email or mobile
        number are skipped per spec.
      </footer>
    </div>
  );
}
