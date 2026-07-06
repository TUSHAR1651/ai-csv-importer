"use client";

import { useCallback, useMemo, useState } from "react";

const OVERSCAN = 8;

export interface VirtualTableProps {
  headers: string[];
  rows: string[][];
  /** Fixed row height in px — the virtualization contract. */
  rowHeight?: number;
  maxHeight?: number;
  emptyMessage?: string;
}

/**
 * Dependency-free virtualized table: only the rows near the viewport are
 * mounted, with spacer rows keeping the scrollbar honest. Handles both axes —
 * sticky header, horizontal scroll for wide files — and stays smooth at the
 * 2000-row import cap.
 */
export function VirtualTable({
  headers,
  rows,
  rowHeight = 40,
  maxHeight = 440,
  emptyMessage = "No rows",
}: VirtualTableProps) {
  const [scrollTop, setScrollTop] = useState(0);

  const onScroll = useCallback((event: React.UIEvent<HTMLDivElement>) => {
    setScrollTop(event.currentTarget.scrollTop);
  }, []);

  const range = useMemo(() => {
    const visibleCount = Math.ceil(maxHeight / rowHeight);
    const start = Math.max(0, Math.floor(scrollTop / rowHeight) - OVERSCAN);
    const end = Math.min(rows.length, start + visibleCount + OVERSCAN * 2);
    return { start, end };
  }, [scrollTop, rows.length, rowHeight, maxHeight]);

  if (rows.length === 0) {
    return (
      <div className="rounded-xl border border-edge bg-surface px-4 py-10 text-center text-sm text-ink-3">
        {emptyMessage}
      </div>
    );
  }

  const topSpacer = range.start * rowHeight;
  const bottomSpacer = (rows.length - range.end) * rowHeight;

  return (
    <div
      className="slim-scrollbar overflow-auto overscroll-contain rounded-xl border border-edge bg-surface"
      style={{ maxHeight }}
      onScroll={onScroll}
      role="region"
      aria-label="Data table"
      tabIndex={0}
    >
      <table className="w-full min-w-max border-separate border-spacing-0 text-sm">
        <thead>
          <tr>
            <th className="sticky top-0 z-10 border-b border-hairline bg-surface px-3 py-2.5 text-left font-medium text-ink-3">
              #
            </th>
            {headers.map((header, i) => (
              <th
                key={`${header}-${i}`}
                className="sticky top-0 z-10 min-w-36 max-w-72 truncate border-b border-hairline bg-surface px-3 py-2.5 text-left font-semibold text-ink"
                title={header}
              >
                {header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {topSpacer > 0 && (
            <tr aria-hidden="true">
              <td style={{ height: topSpacer, padding: 0 }} colSpan={headers.length + 1} />
            </tr>
          )}
          {rows.slice(range.start, range.end).map((row, offset) => {
            const rowIndex = range.start + offset;
            return (
              <tr key={rowIndex} className="group">
                <td
                  className="whitespace-nowrap border-b border-hairline px-3 text-ink-3 tabular-nums group-hover:bg-accent-soft"
                  style={{ height: rowHeight }}
                >
                  {rowIndex + 1}
                </td>
                {headers.map((_, colIndex) => (
                  <td
                    key={colIndex}
                    className="max-w-72 truncate whitespace-nowrap border-b border-hairline px-3 text-ink-2 group-hover:bg-accent-soft"
                    style={{ height: rowHeight }}
                    title={row[colIndex] ?? ""}
                  >
                    {row[colIndex] ?? ""}
                  </td>
                ))}
              </tr>
            );
          })}
          {bottomSpacer > 0 && (
            <tr aria-hidden="true">
              <td style={{ height: bottomSpacer, padding: 0 }} colSpan={headers.length + 1} />
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}
