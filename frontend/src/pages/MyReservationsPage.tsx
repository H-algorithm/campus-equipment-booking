import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { api, errorMessage } from "../api/client";
import type { Reservation, ReservationStatus } from "../api/types";
import { ConfirmDialog } from "../components/Dialog";
import {
  EmptyState,
  ErrorNotice,
  LoadingState,
  Pagination,
  StatusBadge,
} from "../components/Feedback";
import { PageHeader } from "../components/PageHeader";
import { formatDateTime, statusLabels } from "../lib/format";

const PAGE_SIZE = 20;

export function MyReservationsPage() {
  const queryClient = useQueryClient();
  const [statusFilter, setStatusFilter] = useState("");
  const [page, setPage] = useState(1);
  const [cancelTarget, setCancelTarget] = useState<Reservation | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const reservationsQuery = useQuery({
    queryKey: ["reservations", "mine", { page, statusFilter }],
    queryFn: () =>
      api.reservations.mine({
        page,
        page_size: PAGE_SIZE,
        status: statusFilter ? [statusFilter as ReservationStatus] : undefined,
      }),
  });

  const cancelMutation = useMutation({
    mutationFn: (reservationId: string) =>
      api.reservations.transition(reservationId, "cancel"),
    onSuccess: async () => {
      setCancelTarget(null);
      setActionError(null);
      await queryClient.invalidateQueries({ queryKey: ["reservations"] });
    },
    onError: (error) => setActionError(errorMessage(error)),
  });

  return (
    <>
      <PageHeader
        eyebrow="我的使用记录"
        title="我的预约"
        description="跟踪预约审批、设备借出与归还进度。待审批或已批准的预约可以取消。"
      />
      <section className="filter-bar" aria-label="筛选预约">
        <label className="field field--compact">
          <span>预约状态</span>
          <select
            value={statusFilter}
            onChange={(event) => {
              setStatusFilter(event.target.value);
              setPage(1);
            }}
          >
            <option value="">全部状态</option>
            {(Object.keys(statusLabels) as ReservationStatus[]).map((status) => (
              <option key={status} value={status}>
                {statusLabels[status]}
              </option>
            ))}
          </select>
        </label>
      </section>

      {reservationsQuery.isPending ? (
        <LoadingState label="正在加载预约记录…" />
      ) : reservationsQuery.isError ? (
        <ErrorNotice
          message={errorMessage(reservationsQuery.error)}
          onRetry={() => reservationsQuery.refetch()}
        />
      ) : reservationsQuery.data.items.length === 0 ? (
        <EmptyState title="还没有预约记录">
          前往设备目录选择设备，检查可用时段后提交第一笔预约。
        </EmptyState>
      ) : (
        <>
          <div className="table-wrap">
            <table>
              <caption className="sr-only">我的预约记录</caption>
              <thead>
                <tr>
                  <th scope="col">设备</th>
                  <th scope="col">使用时段</th>
                  <th scope="col">用途</th>
                  <th scope="col">状态</th>
                  <th scope="col">审批信息</th>
                  <th scope="col">操作</th>
                </tr>
              </thead>
              <tbody>
                {reservationsQuery.data.items.map((reservation) => {
                  const canCancel =
                    reservation.status === "PENDING" || reservation.status === "APPROVED";
                  return (
                    <tr key={reservation.id}>
                      <td>
                        <strong>{reservation.equipment.name}</strong>
                        <span className="cell-subtext">{reservation.equipment.asset_tag}</span>
                      </td>
                      <td>
                        <span>{formatDateTime(reservation.starts_at)}</span>
                        <span className="cell-subtext">
                          至 {formatDateTime(reservation.ends_at)}
                        </span>
                      </td>
                      <td className="cell-clamped">{reservation.purpose}</td>
                      <td>
                        <StatusBadge status={reservation.status} />
                      </td>
                      <td>
                        {reservation.reviewer ? (
                          <>
                            <span>{reservation.reviewer.full_name}</span>
                            {reservation.review_note ? (
                              <span className="cell-subtext">{reservation.review_note}</span>
                            ) : null}
                          </>
                        ) : (
                          <span className="cell-subtext">尚未处理</span>
                        )}
                      </td>
                      <td>
                        {canCancel ? (
                          <button
                            className="button button--danger-outline button--compact"
                            type="button"
                            onClick={() => {
                              setActionError(null);
                              setCancelTarget(reservation);
                            }}
                          >
                            取消预约
                          </button>
                        ) : (
                          <span className="cell-subtext">无可用操作</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <Pagination
            page={page}
            pageSize={PAGE_SIZE}
            total={reservationsQuery.data.total}
            onPageChange={setPage}
          />
        </>
      )}

      {cancelTarget ? (
        <ConfirmDialog
          title="取消这笔预约？"
          description={`将取消 ${cancelTarget.equipment.name} 在 ${formatDateTime(
            cancelTarget.starts_at,
          )} 开始的预约。取消后无法恢复。`}
          confirmLabel="确认取消预约"
          pending={cancelMutation.isPending}
          error={actionError}
          destructive
          onClose={() => setCancelTarget(null)}
          onConfirm={() => cancelMutation.mutate(cancelTarget.id)}
        />
      ) : null}
    </>
  );
}
