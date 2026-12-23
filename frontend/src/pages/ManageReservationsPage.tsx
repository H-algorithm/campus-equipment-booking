import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";

import { api, errorMessage } from "../api/client";
import type { Reservation, ReservationStatus } from "../api/types";
import { Dialog } from "../components/Dialog";
import {
  EmptyState,
  ErrorNotice,
  LoadingState,
  Pagination,
  StatusBadge,
} from "../components/Feedback";
import { PageHeader } from "../components/PageHeader";
import { formatDateTime, statusLabels } from "../lib/format";

type TransitionAction = "approve" | "reject" | "checkout" | "return";

interface TransitionTarget {
  reservation: Reservation;
  action: TransitionAction;
}

const PAGE_SIZE = 25;

const ACTION_COPY: Record<
  TransitionAction,
  { title: string; label: string; description: (reservation: Reservation) => string }
> = {
  approve: {
    title: "批准预约",
    label: "批准预约",
    description: (reservation) =>
      `批准 ${reservation.requester.full_name} 对 ${reservation.equipment.name} 的预约申请。`,
  },
  reject: {
    title: "拒绝预约",
    label: "拒绝预约",
    description: (reservation) =>
      `拒绝 ${reservation.requester.full_name} 对 ${reservation.equipment.name} 的预约申请。`,
  },
  checkout: {
    title: "办理设备借出",
    label: "办理借出",
    description: (reservation) =>
      `确认已将 ${reservation.equipment.name} 交给 ${reservation.requester.full_name}。`,
  },
  return: {
    title: "登记设备归还",
    label: "登记归还",
    description: (reservation) =>
      `确认 ${reservation.requester.full_name} 已归还 ${reservation.equipment.name}。`,
  },
};

function TransitionDialog({
  target,
  pending,
  error,
  onClose,
  onSubmit,
}: {
  target: TransitionTarget;
  pending: boolean;
  error: string | null;
  onClose: () => void;
  onSubmit: (note: string) => void;
}) {
  const [note, setNote] = useState("");
  const copy = ACTION_COPY[target.action];
  const supportsNote = target.action === "approve" || target.action === "reject";

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    onSubmit(note.trim());
  }

  return (
    <Dialog
      title={copy.title}
      description={copy.description(target.reservation)}
      onClose={onClose}
    >
      <form className="form-stack" onSubmit={handleSubmit}>
        <dl className="summary-list">
          <div>
            <dt>使用时段</dt>
            <dd>
              {formatDateTime(target.reservation.starts_at)} 至{" "}
              {formatDateTime(target.reservation.ends_at)}
            </dd>
          </div>
          <div>
            <dt>预约用途</dt>
            <dd>{target.reservation.purpose}</dd>
          </div>
        </dl>
        {error ? (
          <p className="form-error" role="alert">
            {error}
          </p>
        ) : null}
        {supportsNote ? (
          <label className="field">
            <span>{target.action === "reject" ? "拒绝说明（可选）" : "审批备注（可选）"}</span>
            <textarea
              rows={3}
              maxLength={1000}
              value={note}
              onChange={(event) => setNote(event.target.value)}
            />
          </label>
        ) : null}
        <div className="dialog-actions">
          <button className="button button--secondary" type="button" onClick={onClose}>
            取消
          </button>
          <button
            className={`button ${
              target.action === "reject" ? "button--danger" : "button--primary"
            }`}
            type="submit"
            disabled={pending}
          >
            {pending ? "正在处理…" : copy.label}
          </button>
        </div>
      </form>
    </Dialog>
  );
}

export function ManageReservationsPage() {
  const queryClient = useQueryClient();
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [page, setPage] = useState(1);
  const [target, setTarget] = useState<TransitionTarget | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const reservationsQuery = useQuery({
    queryKey: ["reservations", "manage", { page, search, statusFilter }],
    queryFn: () =>
      api.reservations.manage({
        page,
        page_size: PAGE_SIZE,
        search: search.trim() || undefined,
        status: statusFilter ? [statusFilter as ReservationStatus] : undefined,
      }),
  });

  const transitionMutation = useMutation({
    mutationFn: ({
      reservationId,
      action,
      note,
    }: {
      reservationId: string;
      action: TransitionAction;
      note: string | null;
    }) => api.reservations.transition(reservationId, action, note),
    onSuccess: async (_, variables) => {
      const label = ACTION_COPY[variables.action].label;
      setTarget(null);
      setActionError(null);
      setSuccessMessage(`操作“${label}”已完成。`);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["reservations"] }),
        queryClient.invalidateQueries({ queryKey: ["equipment"] }),
      ]);
    },
    onError: (error) => setActionError(errorMessage(error)),
  });

  function openAction(reservation: Reservation, action: TransitionAction) {
    setActionError(null);
    setSuccessMessage(null);
    setTarget({ reservation, action });
  }

  return (
    <>
      <PageHeader
        eyebrow="设备运营"
        title="预约管理"
        description="处理所负责设备的预约申请，并登记设备借出与归还。"
      />
      {successMessage ? (
        <div className="notice notice--success" role="status">
          {successMessage}
        </div>
      ) : null}
      <section className="filter-bar" aria-label="筛选预约">
        <label className="field field--search">
          <span className="sr-only">搜索预约</span>
          <input
            type="search"
            placeholder="搜索设备、资产编号或用途"
            value={search}
            onChange={(event) => {
              setSearch(event.target.value);
              setPage(1);
            }}
          />
        </label>
        <label className="field field--compact">
          <span className="sr-only">预约状态</span>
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
        <LoadingState label="正在加载待处理预约…" />
      ) : reservationsQuery.isError ? (
        <ErrorNotice
          message={errorMessage(reservationsQuery.error)}
          onRetry={() => reservationsQuery.refetch()}
        />
      ) : reservationsQuery.data.items.length === 0 ? (
        <EmptyState title="没有符合条件的预约">
          新的预约申请会出现在这里。
        </EmptyState>
      ) : (
        <>
          <div className="table-wrap">
            <table>
              <caption className="sr-only">可管理的预约</caption>
              <thead>
                <tr>
                  <th scope="col">申请人</th>
                  <th scope="col">设备</th>
                  <th scope="col">使用时段</th>
                  <th scope="col">用途</th>
                  <th scope="col">状态</th>
                  <th scope="col">操作</th>
                </tr>
              </thead>
              <tbody>
                {reservationsQuery.data.items.map((reservation) => (
                  <tr key={reservation.id}>
                    <td>
                      <strong>{reservation.requester.full_name}</strong>
                      <span className="cell-subtext">{reservation.requester.email}</span>
                    </td>
                    <td>
                      <span>{reservation.equipment.name}</span>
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
                      <div className="row-actions">
                        {reservation.status === "PENDING" ? (
                          <>
                            <button
                              className="button button--primary button--compact"
                              type="button"
                              onClick={() => openAction(reservation, "approve")}
                            >
                              批准预约
                            </button>
                            <button
                              className="button button--danger-outline button--compact"
                              type="button"
                              onClick={() => openAction(reservation, "reject")}
                            >
                              拒绝预约
                            </button>
                          </>
                        ) : null}
                        {reservation.status === "APPROVED" ? (
                          <button
                            className="button button--primary button--compact"
                            type="button"
                            onClick={() => openAction(reservation, "checkout")}
                          >
                            办理借出
                          </button>
                        ) : null}
                        {reservation.status === "CHECKED_OUT" ? (
                          <button
                            className="button button--primary button--compact"
                            type="button"
                            onClick={() => openAction(reservation, "return")}
                          >
                            登记归还
                          </button>
                        ) : null}
                        {!["PENDING", "APPROVED", "CHECKED_OUT"].includes(
                          reservation.status,
                        ) ? (
                          <span className="cell-subtext">流程已结束</span>
                        ) : null}
                      </div>
                    </td>
                  </tr>
                ))}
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

      {target ? (
        <TransitionDialog
          key={`${target.reservation.id}-${target.action}`}
          target={target}
          pending={transitionMutation.isPending}
          error={actionError}
          onClose={() => setTarget(null)}
          onSubmit={(note) =>
            transitionMutation.mutate({
              reservationId: target.reservation.id,
              action: target.action,
              note: note || null,
            })
          }
        />
      ) : null}
    </>
  );
}
