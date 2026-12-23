import type { ReactNode } from "react";

import type { ReservationStatus } from "../api/types";
import { statusLabels } from "../lib/format";

export function LoadingState({ label = "正在加载…" }: { label?: string }) {
  return (
    <div className="state-panel" role="status">
      <span className="spinner" aria-hidden="true" />
      <span>{label}</span>
    </div>
  );
}

export function ErrorNotice({
  message,
  onRetry,
}: {
  message: string;
  onRetry?: () => void;
}) {
  return (
    <div className="notice notice--error" role="alert">
      <span>{message}</span>
      {onRetry ? (
        <button className="button button--secondary button--compact" type="button" onClick={onRetry}>
          重新加载
        </button>
      ) : null}
    </div>
  );
}

export function EmptyState({
  title,
  children,
}: {
  title: string;
  children?: ReactNode;
}) {
  return (
    <div className="state-panel state-panel--empty">
      <h2>{title}</h2>
      {children ? <p>{children}</p> : null}
    </div>
  );
}

interface PaginationProps {
  page: number;
  pageSize: number;
  total: number;
  onPageChange: (page: number) => void;
}

export function Pagination({ page, pageSize, total, onPageChange }: PaginationProps) {
  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  if (pageCount <= 1) {
    return null;
  }
  return (
    <nav className="pagination" aria-label="分页">
      <button
        className="button button--secondary"
        type="button"
        disabled={page <= 1}
        onClick={() => onPageChange(page - 1)}
      >
        上一页
      </button>
      <span aria-live="polite">
        第 {page} / {pageCount} 页，共 {total} 条
      </span>
      <button
        className="button button--secondary"
        type="button"
        disabled={page >= pageCount}
        onClick={() => onPageChange(page + 1)}
      >
        下一页
      </button>
    </nav>
  );
}

export function StatusBadge({ status }: { status: ReservationStatus }) {
  return (
    <span className={`badge badge--${status.toLowerCase()}`}>
      {statusLabels[status]}
    </span>
  );
}
