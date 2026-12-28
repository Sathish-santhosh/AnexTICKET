'use client';

import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  Search,
} from 'lucide-react';
import { TableRowsSkeleton } from '@/components/skeleton';

export interface DataTableColumn<T> {
  key: string;
  header: string;
  className?: string;
  headerClassName?: string;
  align?: 'left' | 'center' | 'right';
  sortValue?: (row: T) => string | number | null | undefined;
  render: (row: T) => React.ReactNode;
}

export interface DataTableProps<T> {
  rows: T[];
  columns: DataTableColumn<T>[];
  getRowId: (row: T) => string;
  loading?: boolean;
  skeletonRows?: number;
  emptyTitle?: string;
  emptyDescription?: string;
  minWidthClass?: string;
  title?: React.ReactNode;
  toolbarRight?: React.ReactNode;
  /** Filter controls shown next to the search box (FilterSelect, TabPills…) */
  filters?: React.ReactNode;
  /** Number of active filters; when > 0 a "Clear" link is shown */
  activeFilterCount?: number;
  onClearFilters?: () => void;
  /** Makes the whole row clickable (e.g. open the detail view) */
  onRowClick?: (row: T) => void;
  /* Search */
  searchValue?: string;
  onSearchChange?: (q: string) => void;
  searchPlaceholder?: string;
  searchFilter?: (row: T, query: string) => boolean;
  /* Pagination (client-side by default; pass totalItems + callbacks for server-side) */
  pageSizeOptions?: number[];
  defaultPageSize?: number;
  serverPagination?: {
    page: number;
    pageSize: number;
    total: number;
    onPageChange: (nextPage: number) => void;
    onPageSizeChange: (nextSize: number) => void;
  };
  compact?: boolean;
}

export function DataTable<T>({
  rows,
  columns,
  getRowId,
  loading = false,
  skeletonRows = 6,
  emptyTitle = 'No matching records',
  emptyDescription = 'Try adjusting your search or filter criteria.',
  minWidthClass = 'min-w-[740px]',
  title,
  toolbarRight,
  filters,
  activeFilterCount = 0,
  onClearFilters,
  onRowClick,
  searchValue,
  onSearchChange,
  searchPlaceholder = 'Search table…',
  searchFilter,
  pageSizeOptions = [5, 10, 20, 50],
  defaultPageSize = 10,
  serverPagination,
  compact = false,
}: DataTableProps<T>) {
  const [internalQuery, setInternalQuery] = useState('');
  const [internalPage, setInternalPage] = useState(1);
  const [internalPageSize, setInternalPageSize] = useState(defaultPageSize);
  const [sortState, setSortState] = useState<{ key: string; dir: 'asc' | 'desc' } | null>(null);

  const isControlledSearch = searchValue !== undefined && onSearchChange !== undefined;
  const query = isControlledSearch ? searchValue : internalQuery;

  const setQuery = (next: string) => {
    if (isControlledSearch) onSearchChange(next);
    else setInternalQuery(next);
    if (!serverPagination) setInternalPage(1);
  };

  const page = serverPagination ? serverPagination.page : internalPage;
  const pageSize = serverPagination ? serverPagination.pageSize : internalPageSize;

  const setPage = (next: number) => {
    if (serverPagination) serverPagination.onPageChange(next);
    else setInternalPage(next);
  };

  const setPageSize = (next: number) => {
    if (serverPagination) {
      serverPagination.onPageSizeChange(next);
    } else {
      setInternalPageSize(next);
      setInternalPage(1);
    }
  };

  // Client-side search & sorting
  const processedRows = useMemo(() => {
    let list = rows;
    if (!serverPagination && searchFilter && query.trim()) {
      const q = query.trim().toLowerCase();
      list = list.filter((row) => searchFilter(row, q));
    }
    if (sortState) {
      const col = columns.find((c) => c.key === sortState.key);
      if (col?.sortValue) {
        const getter = col.sortValue;
        const mult = sortState.dir === 'asc' ? 1 : -1;
        list = [...list].sort((a, b) => {
          const av = getter(a) ?? '';
          const bv = getter(b) ?? '';
          if (typeof av === 'number' && typeof bv === 'number') {
            return (av - bv) * mult;
          }
          return String(av).localeCompare(String(bv)) * mult;
        });
      }
    }
    return list;
  }, [rows, query, searchFilter, sortState, columns, serverPagination]);

  const totalItems = serverPagination ? serverPagination.total : processedRows.length;
  const totalPages = Math.max(1, Math.ceil(totalItems / Math.max(1, pageSize)));
  const safePage = Math.min(Math.max(1, page), totalPages);

  useEffect(() => {
    if (!serverPagination && internalPage > totalPages) {
      setInternalPage(totalPages);
    }
  }, [internalPage, totalPages, serverPagination]);

  const pagedRows = useMemo(() => {
    if (serverPagination) return processedRows;
    const start = (safePage - 1) * pageSize;
    return processedRows.slice(start, start + pageSize);
  }, [processedRows, safePage, pageSize, serverPagination]);

  const startIdx = totalItems === 0 ? 0 : (safePage - 1) * pageSize + 1;
  const endIdx = totalItems === 0 ? 0 : Math.min(totalItems, safePage * pageSize);

  const toggleSort = (key: string) => {
    setSortState((prev) => {
      if (!prev || prev.key !== key) return { key, dir: 'asc' };
      if (prev.dir === 'asc') return { key, dir: 'desc' };
      return null;
    });
  };

  // Build crisp page number sequence with ellipsis
  const pageNumbers = useMemo(() => {
    if (totalPages <= 5) {
      return Array.from({ length: totalPages }, (_, i) => i + 1);
    }
    const items: Array<number | 'ellipsis'> = [1];
    const left = Math.max(2, safePage - 1);
    const right = Math.min(totalPages - 1, safePage + 1);
    if (left > 2) items.push('ellipsis');
    for (let p = left; p <= right; p += 1) items.push(p);
    if (right < totalPages - 1) items.push('ellipsis');
    items.push(totalPages);
    return items;
  }, [safePage, totalPages]);

  const showToolbar = Boolean(title || toolbarRight || filters || searchFilter || isControlledSearch);
  const padCell = compact ? 'px-3 py-2.5' : 'px-4 py-3';

  return (
    <div className="at-card flex flex-col overflow-hidden">
      {/* Toolbar */}
      {showToolbar && (
        <div className="flex flex-col justify-between gap-3 border-b border-line bg-canvas-card px-4 py-3.5 lg:flex-row lg:items-center sm:px-5">
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            {title && <div className="mr-1 text-sm font-bold text-ink-950">{title}</div>}
            {(searchFilter || isControlledSearch) && (
              <div className="relative w-full sm:w-72">
                <Search className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-ink-400" />
                <input
                  type="search"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder={searchPlaceholder}
                  aria-label={searchPlaceholder}
                  className="search-pill py-1.5 text-xs"
                />
              </div>
            )}
            {filters}
            {activeFilterCount > 0 && onClearFilters && (
              <button
                type="button"
                onClick={onClearFilters}
                className="rounded-full px-2.5 py-1 text-[11px] font-bold text-signalRed-700 transition hover:bg-signalRed-50"
              >
                Clear filters ({activeFilterCount})
              </button>
            )}
          </div>
          {toolbarRight && <div className="flex flex-wrap items-center gap-2">{toolbarRight}</div>}
        </div>
      )}

      {/* Responsive Table Container */}
      <div className="custom-scrollbar w-full overflow-x-auto">
        {/* `rtable`: below md each row reflows into a labelled card (see globals.css) */}
        <table className={`rtable w-full ${minWidthClass} border-collapse text-left text-xs`}>
          <thead>
            <tr className="border-b border-line bg-canvas-well text-[11px] font-semibold tracking-wide text-ink-400">
              {columns.map((col) => {
                const alignCls =
                  col.align === 'right'
                    ? 'text-right'
                    : col.align === 'center'
                      ? 'text-center'
                      : 'text-left';
                const sortable = Boolean(col.sortValue);
                const activeSort = sortState?.key === col.key ? sortState.dir : null;
                return (
                  <th
                    key={col.key}
                    className={`whitespace-nowrap ${padCell} ${alignCls} ${col.headerClassName ?? ''}`}
                  >
                    {sortable ? (
                      <button
                        type="button"
                        onClick={() => toggleSort(col.key)}
                        className={`inline-flex items-center gap-1 transition hover:text-ink-950 ${
                          col.align === 'right' ? 'flex-row-reverse' : ''
                        }`}
                      >
                        <span>{col.header}</span>
                        {activeSort === 'asc' ? (
                          <ArrowUp className="h-3 w-3 text-royal-700" />
                        ) : activeSort === 'desc' ? (
                          <ArrowDown className="h-3 w-3 text-royal-700" />
                        ) : (
                          <ArrowUpDown className="h-3 w-3 text-ink-400" />
                        )}
                      </button>
                    ) : (
                      col.header
                    )}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {loading ? (
              <TableRowsSkeleton rows={skeletonRows} cols={columns.length} />
            ) : pagedRows.length === 0 ? (
              <tr>
                <td colSpan={columns.length} className="px-6 py-12 text-center">
                  <div className="text-sm font-bold text-ink-950">{emptyTitle}</div>
                  <div className="mt-1 text-xs text-ink-500">{emptyDescription}</div>
                </td>
              </tr>
            ) : (
              pagedRows.map((row) => (
                <tr
                  key={getRowId(row)}
                  onClick={
                    onRowClick
                      ? (e) => {
                          // let buttons / links inside the row do their own thing
                          if ((e.target as HTMLElement).closest('button, a, input, select, textarea, label')) return;
                          onRowClick(row);
                        }
                      : undefined
                  }
                  className={`bg-canvas-card transition-colors duration-150 hover:bg-canvas-well ${onRowClick ? 'cursor-pointer' : ''}`}
                >
                  {columns.map((col) => {
                    const alignCls =
                      col.align === 'right'
                        ? 'text-right'
                        : col.align === 'center'
                          ? 'text-center'
                          : 'text-left';
                    return (
                      <td
                        key={col.key}
                        data-label={col.header}
                        className={`${padCell} ${alignCls} ${col.className ?? ''}`}
                      >
                        <div className="min-w-0">{col.render(row)}</div>
                      </td>
                    );
                  })}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Pagination & Page Size Footer */}
      <div className="flex flex-col justify-between gap-3 border-t border-line bg-canvas-well px-4 py-3 text-xs sm:flex-row sm:items-center sm:px-5">
        <div className="flex flex-wrap items-center gap-3 text-ink-500">
          <span className="tabular-nums font-medium">
            Showing <strong className="text-ink-950">{startIdx}</strong>–
            <strong className="text-ink-950">{endIdx}</strong> of{' '}
            <strong className="text-ink-950">{totalItems}</strong>
          </span>
          <label className="inline-flex items-center gap-1.5">
            <span className="text-[11px] font-medium text-ink-500">Rows per page:</span>
            <select
              value={pageSize}
              onChange={(e) => setPageSize(Number(e.target.value))}
              aria-label="Rows per page"
              className="rounded-lg border border-line bg-canvas-card px-2 py-1 text-xs font-semibold text-ink-950 transition focus:border-royal-700 focus:outline-none"
            >
              {pageSizeOptions.map((opt) => (
                <option key={opt} value={opt}>
                  {opt}
                </option>
              ))}
            </select>
          </label>
        </div>

        <div className="flex flex-wrap items-center gap-1">
          <button
            type="button"
            disabled={safePage <= 1 || loading}
            onClick={() => setPage(1)}
            aria-label="First page"
            className="flex h-8 w-8 items-center justify-center rounded-lg border border-line bg-canvas-card text-ink-500 transition hover:bg-navy-50 hover:text-ink-950 disabled:pointer-events-none disabled:opacity-40"
          >
            <ChevronsLeft className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            disabled={safePage <= 1 || loading}
            onClick={() => setPage(safePage - 1)}
            aria-label="Previous page"
            className="flex h-8 w-8 items-center justify-center rounded-lg border border-line bg-canvas-card text-ink-500 transition hover:bg-navy-50 hover:text-ink-950 disabled:pointer-events-none disabled:opacity-40"
          >
            <ChevronLeft className="h-3.5 w-3.5" />
          </button>
          {pageNumbers.map((item, idx) =>
            item === 'ellipsis' ? (
              <span key={`el-${idx}`} className="px-1.5 text-ink-400">
                …
              </span>
            ) : (
              <button
                key={item}
                type="button"
                onClick={() => setPage(item)}
                className={`tabular-nums flex h-8 min-w-[32px] items-center justify-center rounded-lg px-2 text-xs font-bold transition ${
                  item === safePage
                    ? 'bg-navy-900 text-white shadow-royal'
                    : 'border border-line bg-canvas-card text-ink-500 hover:bg-navy-50 hover:text-ink-950'
                }`}
              >
                {item}
              </button>
            ),
          )}
          <button
            type="button"
            disabled={safePage >= totalPages || loading}
            onClick={() => setPage(safePage + 1)}
            aria-label="Next page"
            className="flex h-8 w-8 items-center justify-center rounded-lg border border-line bg-canvas-card text-ink-500 transition hover:bg-navy-50 hover:text-ink-950 disabled:pointer-events-none disabled:opacity-40"
          >
            <ChevronRight className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            disabled={safePage >= totalPages || loading}
            onClick={() => setPage(totalPages)}
            aria-label="Last page"
            className="flex h-8 w-8 items-center justify-center rounded-lg border border-line bg-canvas-card text-ink-500 transition hover:bg-navy-50 hover:text-ink-950 disabled:pointer-events-none disabled:opacity-40"
          >
            <ChevronsRight className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
}
