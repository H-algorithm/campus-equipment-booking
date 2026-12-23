import { useQuery } from "@tanstack/react-query";
import { useState } from "react";

import { api, errorMessage } from "../api/client";
import {
  EmptyState,
  ErrorNotice,
  LoadingState,
  Pagination,
} from "../components/Feedback";
import { PageHeader } from "../components/PageHeader";
import { formatDateTime, toIsoUtc } from "../lib/format";

const PAGE_SIZE = 50;

export function AdminAuditPage() {
  const [page, setPage] = useState(1);
  const [action, setAction] = useState("");
  const [entityType, setEntityType] = useState("");
  const [fromInput, setFromInput] = useState("");
  const [toInput, setToInput] = useState("");

  const fromIso = toIsoUtc(fromInput);
  const toIso = toIsoUtc(toInput);
  const dateError =
    (fromInput && !fromIso) || (toInput && !toIso)
      ? "请选择完整且有效的起止时间。"
      : fromIso && toIso && new Date(toIso) < new Date(fromIso)
        ? "结束时间不能早于开始时间。"
        : null;

  const auditQuery = useQuery({
    queryKey: ["audit", { page, action, entityType, fromIso, toIso }],
    enabled: dateError === null,
    queryFn: () =>
      api.audit.list({
        page,
        page_size: PAGE_SIZE,
        action: action.trim() || undefined,
        entity_type: entityType.trim() || undefined,
        from: fromIso ?? undefined,
        to: toIso ?? undefined,
      }),
  });

  function resetFilters() {
    setAction("");
    setEntityType("");
    setFromInput("");
    setToInput("");
    setPage(1);
  }

  return (
    <>
      <PageHeader
        eyebrow="系统管理"
        title="审计日志"
        description="查询登录、账号、设备、预约与维护操作记录，便于追踪关键状态变更。"
      />
      <section className="filter-grid" aria-label="筛选审计日志">
        <label className="field">
          <span>操作类型</span>
          <input
            type="text"
            placeholder="例如 reservation.created"
            value={action}
            onChange={(event) => {
              setAction(event.target.value);
              setPage(1);
            }}
          />
        </label>
        <label className="field">
          <span>实体类型</span>
          <input
            type="text"
            placeholder="例如 reservation"
            value={entityType}
            onChange={(event) => {
              setEntityType(event.target.value);
              setPage(1);
            }}
          />
        </label>
        <label className="field">
          <span>开始时间</span>
          <input
            type="datetime-local"
            value={fromInput}
            onChange={(event) => {
              setFromInput(event.target.value);
              setPage(1);
            }}
          />
        </label>
        <label className="field">
          <span>结束时间</span>
          <input
            type="datetime-local"
            value={toInput}
            onChange={(event) => {
              setToInput(event.target.value);
              setPage(1);
            }}
          />
        </label>
        <div className="filter-grid__actions">
          <button className="button button--secondary" type="button" onClick={resetFilters}>
            清空筛选条件
          </button>
        </div>
      </section>

      {dateError ? (
        <ErrorNotice message={dateError} />
      ) : auditQuery.isPending ? (
        <LoadingState label="正在加载审计日志…" />
      ) : auditQuery.isError ? (
        <ErrorNotice
          message={errorMessage(auditQuery.error)}
          onRetry={() => auditQuery.refetch()}
        />
      ) : auditQuery.data.items.length === 0 ? (
        <EmptyState title="没有匹配的审计记录">
          可以调整操作类型、实体类型或时间范围。
        </EmptyState>
      ) : (
        <>
          <div className="table-wrap">
            <table>
              <caption className="sr-only">审计日志列表</caption>
              <thead>
                <tr>
                  <th scope="col">时间</th>
                  <th scope="col">操作人</th>
                  <th scope="col">操作</th>
                  <th scope="col">对象</th>
                  <th scope="col">详情</th>
                </tr>
              </thead>
              <tbody>
                {auditQuery.data.items.map((event) => (
                  <tr key={event.id}>
                    <td className="cell-nowrap">{formatDateTime(event.created_at)}</td>
                    <td>
                      {event.actor ? (
                        <>
                          <span>{event.actor.full_name}</span>
                          <span className="cell-subtext">{event.actor.email}</span>
                        </>
                      ) : (
                        "系统"
                      )}
                    </td>
                    <td>
                      <code>{event.action}</code>
                    </td>
                    <td>
                      <span>{event.entity_type}</span>
                      {event.entity_id ? (
                        <span className="cell-subtext cell-id">{event.entity_id}</span>
                      ) : null}
                    </td>
                    <td>
                      <code className="audit-details">
                        {JSON.stringify(event.details)}
                      </code>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Pagination
            page={page}
            pageSize={PAGE_SIZE}
            total={auditQuery.data.total}
            onPageChange={setPage}
          />
        </>
      )}
    </>
  );
}
