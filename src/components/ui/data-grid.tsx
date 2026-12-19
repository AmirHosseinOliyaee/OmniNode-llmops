'use client';

import { useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { ArrowUp, ArrowUpDown, ChevronLeft, ChevronRight } from 'lucide-react';

import { cn } from '@/lib/utils/cn';
import type { TableSortState } from '@/types/common';

/** One column definition of the generic grid. */
export interface DataGridColumn<TData, TSortField extends string = string> {
  /** Stable identifier used as the React key. */
  readonly id: string;
  readonly header: string;
  /** Enables header sorting when combined with {@link DataGridColumn.sortValue}. */
  readonly sortField?: TSortField;
  /** Value used for the client-side comparison of this column. */
  readonly sortValue?: (row: TData) => string | number;
  readonly align?: 'left' | 'right' | 'center';
  readonly headerClassName?: string;
  readonly cellClassName?: string;
  readonly cell: (row: TData) => ReactNode;
}

export interface DataGridProps<TData, TSortField extends string = string> {
  readonly data: readonly TData[];
  readonly columns: readonly DataGridColumn<TData, TSortField>[];
  readonly getRowKey: (row: TData) => string;
  /** Controlled sort; omit to let the grid own the sort state. */
  readonly sortState?: TableSortState<TSortField>;
  readonly onSortChange?: (next: TableSortState<TSortField>) => void;
  /** Rows per page; the footer is only rendered when this is provided. */
  readonly pageSize?: number;
  readonly emptyTitle?: string;
  readonly emptyDescription?: string;
  /** Optional recovery control rendered under the empty-state copy. */
  readonly emptyAction?: ReactNode;
  readonly rowClassName?: (row: TData) => string | undefined;
  readonly ariaLabel?: string;
  readonly className?: string;
}

const ALIGN_CLASS: Readonly<Record<'left' | 'right' | 'center', string>> = {
  left: 'text-left',
  right: 'text-right',
  center: 'text-center',
};

const compareValues = (left: string | number, right: string | number): number => {
  if (typeof left === 'number' && typeof right === 'number') {
    return left - right;
  }
  return String(left).localeCompare(String(right), 'en', { numeric: true });
};

/**
 * Strictly typed, client-side table with sortable headers and pagination.
 *
 * Sorting is opt-in per column: a column participates when it declares both a
 * `sortField` and a `sortValue` accessor. When `sortState` is omitted the grid
 * keeps the sort in local state, so consumers can use it uncontrolled.
 */
export function DataGrid<TData, TSortField extends string = string>({
  data,
  columns,
  getRowKey,
  sortState,
  onSortChange,
  pageSize,
  emptyTitle = 'No records',
  emptyDescription = 'Nothing matches the current filters.',
  emptyAction,
  rowClassName,
  ariaLabel,
  className,
}: DataGridProps<TData, TSortField>) {
  const [internalSort, setInternalSort] = useState<TableSortState<TSortField> | null>(null);
  const [pageIndex, setPageIndex] = useState(0);

  const effectiveSort = sortState ?? internalSort;

  const sortedRows = useMemo<readonly TData[]>(() => {
    if (effectiveSort === null) {
      return data;
    }

    const column = columns.find((candidate) => candidate.sortField === effectiveSort.field);
    const accessor = column?.sortValue;
    if (accessor === undefined) {
      return data;
    }

    const factor = effectiveSort.direction === 'asc' ? 1 : -1;
    return [...data].sort(
      (left, right) => compareValues(accessor(left), accessor(right)) * factor,
    );
  }, [data, columns, effectiveSort]);

  const totalCount = sortedRows.length;
  const resolvedPageSize = pageSize === undefined ? totalCount || 1 : Math.max(1, pageSize);
  const pageCount = Math.max(1, Math.ceil(totalCount / resolvedPageSize));
  const currentPage = Math.min(pageIndex, pageCount - 1);
  const pageStart = currentPage * resolvedPageSize;
  const pageRows = sortedRows.slice(pageStart, pageStart + resolvedPageSize);
  const rangeStart = totalCount === 0 ? 0 : pageStart + 1;
  const rangeEnd = Math.min(totalCount, pageStart + pageRows.length);

  const handleSort = (column: DataGridColumn<TData, TSortField>): void => {
    if (column.sortField === undefined || column.sortValue === undefined) {
      return;
    }

    const isSameField = effectiveSort?.field === column.sortField;
    const direction: 'asc' | 'desc' =
      isSameField && effectiveSort.direction === 'asc' ? 'desc' : 'asc';
    const next: TableSortState<TSortField> = { field: column.sortField, direction };

    if (onSortChange !== undefined) {
      onSortChange(next);
    } else {
      setInternalSort(next);
      setPageIndex(0);
    }
  };

  return (
    <div
      className={cn(
        'overflow-hidden rounded-lg border border-hairline bg-surface shadow-[0_1px_2px_rgba(16,18,22,0.04)] dark:shadow-none',
        className,
      )}
    >
      <div className="overflow-x-auto">
        <table
          aria-label={ariaLabel}
          className="w-full min-w-[720px] border-collapse text-left"
        >
          <thead>
            <tr className="border-b border-hairline bg-surface-subtle/60">
              {columns.map((column) => {
                const isSortable = column.sortField !== undefined && column.sortValue !== undefined;
                const isActive = effectiveSort?.field === column.sortField;
                const ariaSort =
                  column.sortField === undefined
                    ? undefined
                    : isActive
                      ? effectiveSort?.direction === 'asc'
                        ? 'ascending'
                        : 'descending'
                      : 'none';
                const SortIcon = isActive ? ArrowUp : ArrowUpDown;
                const isDescending = isActive && effectiveSort?.direction === 'desc';

                return (
                  <th
                    key={column.id}
                    scope="col"
                    aria-sort={ariaSort}
                    className={cn(
                      'whitespace-nowrap px-3 py-2 text-xs font-medium uppercase tracking-[0.08em] text-ink-muted',
                      ALIGN_CLASS[column.align ?? 'left'],
                      column.headerClassName,
                    )}
                  >
                    {isSortable ? (
                      <button
                        type="button"
                        onClick={() => handleSort(column)}
                        className={cn(
                          'inline-flex items-center gap-1 rounded-[3px] text-xs font-medium uppercase tracking-[0.08em] transition-colors',
                          isActive ? 'text-ink' : 'text-ink-muted hover:text-ink',
                        )}
                      >
                        <span>{column.header}</span>
                        <SortIcon
                          className={cn(
                            'size-3 shrink-0 transition-transform duration-150',
                            isActive ? 'text-ink-secondary' : 'text-ink-muted/70',
                            isDescending && 'rotate-180',
                          )}
                          aria-hidden="true"
                        />
                      </button>
                    ) : (
                      <span>{column.header}</span>
                    )}
                  </th>
                );
              })}
            </tr>
          </thead>

          <tbody>
            {pageRows.length === 0 ? (
              <tr>
                <td colSpan={columns.length} className="px-4 py-12">
                  <div className="mx-auto max-w-sm text-center">
                    <p className="text-sm font-medium text-ink">{emptyTitle}</p>
                    <p className="mt-1 text-xs leading-relaxed text-ink-muted">
                      {emptyDescription}
                    </p>
                    {emptyAction === undefined ? null : (
                      <div className="mt-3 flex justify-center">{emptyAction}</div>
                    )}
                  </div>
                </td>
              </tr>
            ) : (
              pageRows.map((row) => (
                <tr
                  key={getRowKey(row)}
                  className={cn(
                    'border-b border-hairline last:border-b-0 transition-colors duration-150 hover:bg-surface-subtle/50',
                    rowClassName?.(row),
                  )}
                >
                  {columns.map((column) => (
                    <td
                      key={column.id}
                      className={cn(
                        'px-3 py-2.5 align-middle text-xs text-ink',
                        ALIGN_CLASS[column.align ?? 'left'],
                        column.cellClassName,
                      )}
                    >
                      {column.cell(row)}
                    </td>
                  ))}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {pageSize === undefined ? null : (
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-hairline bg-surface-subtle/40 px-3 py-2">
          <p className="text-xs text-ink-muted">
            Showing{' '}
            <span className="font-mono tabular-nums text-ink-secondary">
              {rangeStart}–{rangeEnd}
            </span>{' '}
            of <span className="font-mono tabular-nums text-ink-secondary">{totalCount}</span>
          </p>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setPageIndex(Math.max(0, currentPage - 1))}
              disabled={currentPage === 0}
              className="inline-flex h-8 items-center gap-1 rounded-[4px] border border-hairline bg-surface px-2.5 text-xs font-medium text-ink-secondary transition-all duration-150 hover:border-hairline-strong hover:bg-surface-subtle hover:text-ink active:scale-[0.98] disabled:pointer-events-none disabled:opacity-45 sm:h-6.5 sm:px-2"
            >
              <ChevronLeft className="size-3" aria-hidden="true" />
              Previous
            </button>
            <span className="px-1 font-mono text-xs tabular-nums text-ink-muted">
              {currentPage + 1} / {pageCount}
            </span>
            <button
              type="button"
              onClick={() => setPageIndex(Math.min(pageCount - 1, currentPage + 1))}
              disabled={currentPage >= pageCount - 1}
              className="inline-flex h-8 items-center gap-1 rounded-[4px] border border-hairline bg-surface px-2.5 text-xs font-medium text-ink-secondary transition-all duration-150 hover:border-hairline-strong hover:bg-surface-subtle hover:text-ink active:scale-[0.98] disabled:pointer-events-none disabled:opacity-45 sm:h-6.5 sm:px-2"
            >
              Next
              <ChevronRight className="size-3" aria-hidden="true" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
