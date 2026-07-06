"use client";

import { useCallback, useRef, useState } from "react";

const MAX_FILE_SIZE_MB = 5;
const ACCEPTED_EXTENSIONS = /\.(csv|tsv|txt)$/i;

export interface UploadDropzoneProps {
  onFile: (file: File) => void;
  busy?: boolean;
}

export function UploadDropzone({ onFile, busy = false }: UploadDropzoneProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const accept = useCallback(
    (file: File | undefined) => {
      if (!file) return;
      if (!ACCEPTED_EXTENSIONS.test(file.name)) {
        setError("Only .csv, .tsv and .txt files are supported.");
        return;
      }
      if (file.size > MAX_FILE_SIZE_MB * 1024 * 1024) {
        setError(`File is too large — the maximum is ${MAX_FILE_SIZE_MB} MB.`);
        return;
      }
      if (file.size === 0) {
        setError("This file is empty.");
        return;
      }
      setError(null);
      onFile(file);
    },
    [onFile],
  );

  return (
    <div>
      <div
        role="button"
        tabIndex={0}
        aria-label="Upload a CSV file"
        onClick={() => inputRef.current?.click()}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") inputRef.current?.click();
        }}
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          accept(e.dataTransfer.files[0]);
        }}
        className={`flex cursor-pointer flex-col items-center justify-center gap-3 rounded-2xl border-2 border-dashed px-6 py-16 text-center transition-colors sm:py-20 ${
          dragging
            ? "border-accent bg-accent-soft"
            : "border-hairline bg-surface hover:border-accent hover:bg-accent-soft"
        }`}
      >
        <div
          className="flex h-12 w-12 items-center justify-center rounded-full bg-accent-soft text-2xl"
          aria-hidden="true"
        >
          {busy ? (
            <span className="h-5 w-5 animate-spin rounded-full border-2 border-accent border-t-transparent" />
          ) : (
            "📄"
          )}
        </div>
        <div>
          <p className="font-medium text-ink">
            {busy ? "Reading file…" : "Drag & drop your CSV here"}
          </p>
          <p className="mt-1 text-sm text-ink-3">
            or <span className="font-medium text-accent">browse files</span> — any column
            layout works, AI does the mapping
          </p>
        </div>
        <p className="text-xs text-ink-3">.csv / .tsv / .txt · up to {MAX_FILE_SIZE_MB} MB</p>
        <input
          ref={inputRef}
          type="file"
          accept=".csv,.tsv,.txt,text/csv"
          className="hidden"
          onChange={(e) => {
            accept(e.target.files?.[0]);
            e.target.value = ""; // allow re-selecting the same file
          }}
        />
      </div>
      {error && (
        <p role="alert" className="mt-3 rounded-lg bg-bad-soft px-3 py-2 text-sm text-bad">
          {error}
        </p>
      )}
    </div>
  );
}
