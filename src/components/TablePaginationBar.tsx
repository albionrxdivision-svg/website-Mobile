import React, { useEffect, useMemo, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
} from 'lucide-react';

export interface TablePaginationState<T> {
  page: number;
  setPage: React.Dispatch<React.SetStateAction<number>>;
  pageSize: number; // 0 means All
  setPageSize: (size: number) => void;
  totalItems: number;
  totalPages: number;
  startIndex: number; // 0-based inclusive
  endIndex: number; // 0-based exclusive
  paginatedItems: T[];
}

export const DEFAULT_PAGE_SIZE_OPTIONS = [10, 20, 50, 100, 0] as const;

export function useTablePagination<T>(
  items: T[],
  defaultPageSize = 20
): TablePaginationState<T> {
  const [page, setPage] = useState(1);
  const [pageSize, setPageSizeState] = useState(defaultPageSize);

  const totalItems = items.length;
  const effectivePageSize = pageSize > 0 ? pageSize : Math.max(totalItems, 1);
  const totalPages = Math.max(1, Math.ceil(totalItems / effectivePageSize));

  useEffect(() => {
    setPage((prev) => (prev > totalPages ? totalPages : prev < 1 ? 1 : prev));
  }, [totalPages]);

  const setPageSize = (size: number) => {
    setPageSizeState(size);
    setPage(1);
  };

  const safePage = Math.min(Math.max(1, page), totalPages);
  const startIndex = totalItems === 0 ? 0 : (safePage - 1) * effectivePageSize;
  const endIndex =
    totalItems === 0 ? 0 : pageSize === 0 ? totalItems : Math.min(totalItems, startIndex + pageSize);

  const paginatedItems = useMemo(() => {
    if (pageSize === 0) return items;
    return items.slice(startIndex, endIndex);
  }, [items, pageSize, startIndex, endIndex]);

  return {
    page: safePage,
    setPage,
    pageSize,
    setPageSize,
    totalItems,
    totalPages,
    startIndex,
    endIndex,
    paginatedItems,
  };
}

export interface TablePaginationBarProps {
  totalItems: number;
  page: number;
  pageSize: number; // 0 means All
  onPageChange: (page: number) => void;
  onPageSizeChange: (size: number) => void;
  pageSizeOptions?: ReadonlyArray<number>;
  className?: string;
}

export const TablePaginationBar: React.FC<TablePaginationBarProps> = ({
  totalItems,
  page,
  pageSize,
  onPageChange,
  onPageSizeChange,
  pageSizeOptions = DEFAULT_PAGE_SIZE_OPTIONS,
  className = '',
}) => {
  const effectivePageSize = pageSize > 0 ? pageSize : Math.max(totalItems, 1);
  const totalPages = Math.max(1, Math.ceil(totalItems / effectivePageSize));
  const safePage = Math.min(Math.max(1, page), totalPages);
  const from = totalItems === 0 ? 0 : (safePage - 1) * effectivePageSize + 1;
  const to =
    totalItems === 0
      ? 0
      : pageSize === 0
        ? totalItems
        : Math.min(totalItems, safePage * pageSize);

  const canPrev = safePage > 1 && totalItems > 0;
  const canNext = safePage < totalPages && totalItems > 0;

  return (
    <div
      className={`no-print flex flex-wrap items-center justify-end gap-4 sm:gap-6 border-t border-slate-200 bg-white px-4 py-2.5 text-xs text-slate-600 shadow-[0_2px_6px_rgba(15,23,42,0.08)] ${className}`}
    >
      <div className="flex items-center gap-2">
        <span className="whitespace-nowrap text-[11px] sm:text-xs font-medium text-slate-500">
          Items per page:
        </span>
        <div className="relative inline-flex items-center">
          <select
            aria-label="Items per page"
            value={pageSize}
            onChange={(e) => onPageSizeChange(Number(e.target.value))}
            className="appearance-none bg-transparent border-0 border-b border-slate-400 pr-5 pl-1 py-0.5 text-xs font-medium text-slate-800 focus:border-slate-700 focus:outline-none cursor-pointer min-w-[46px]"
          >
            {pageSizeOptions.map((opt) => (
              <option key={opt} value={opt}>
                {opt === 0 ? 'All' : opt}
              </option>
            ))}
          </select>
          <span
            aria-hidden="true"
            className="pointer-events-none absolute right-0.5 text-[9px] text-slate-600"
          >
            ▾
          </span>
        </div>
      </div>

      <span className="whitespace-nowrap font-mono-num text-[11px] sm:text-xs font-medium text-slate-600">
        {totalItems === 0 ? '0 - 0 of 0' : `${from} - ${to} of ${totalItems}`}
      </span>

      <div className="inline-flex items-center gap-0.5 sm:gap-1">
        <button
          type="button"
          onClick={() => onPageChange(1)}
          disabled={!canPrev}
          title="First page"
          aria-label="First page"
          className="inline-flex h-7 w-7 items-center justify-center rounded text-slate-700 hover:bg-slate-100 disabled:text-slate-300 disabled:hover:bg-transparent cursor-pointer disabled:cursor-default transition-colors"
        >
          <ChevronsLeft className="h-4 w-4" />
        </button>
        <button
          type="button"
          onClick={() => onPageChange(safePage - 1)}
          disabled={!canPrev}
          title="Previous page"
          aria-label="Previous page"
          className="inline-flex h-7 w-7 items-center justify-center rounded text-slate-700 hover:bg-slate-100 disabled:text-slate-300 disabled:hover:bg-transparent cursor-pointer disabled:cursor-default transition-colors"
        >
          <ChevronLeft className="h-4 w-4" />
        </button>
        <button
          type="button"
          onClick={() => onPageChange(safePage + 1)}
          disabled={!canNext}
          title="Next page"
          aria-label="Next page"
          className="inline-flex h-7 w-7 items-center justify-center rounded text-slate-700 hover:bg-slate-100 disabled:text-slate-300 disabled:hover:bg-transparent cursor-pointer disabled:cursor-default transition-colors"
        >
          <ChevronRight className="h-4 w-4" />
        </button>
        <button
          type="button"
          onClick={() => onPageChange(totalPages)}
          disabled={!canNext}
          title="Last page"
          aria-label="Last page"
          className="inline-flex h-7 w-7 items-center justify-center rounded text-slate-700 hover:bg-slate-100 disabled:text-slate-300 disabled:hover:bg-transparent cursor-pointer disabled:cursor-default transition-colors"
        >
          <ChevronsRight className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
};
