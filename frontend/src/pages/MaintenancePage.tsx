import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState, type FormEvent } from "react";

import { api, errorMessage } from "../api/client";
import type {
  Equipment,
  Maintenance,
  MaintenanceCreateInput,
  MaintenanceUpdateInput,
} from "../api/types";
import { useAuth } from "../auth/useAuth";
import { ConfirmDialog, Dialog } from "../components/Dialog";
import {
  EmptyState,
  ErrorNotice,
  LoadingState,
} from "../components/Feedback";
import { PageHeader } from "../components/PageHeader";
import {
  defaultBookingWindow,
  formatDateTime,
  toIsoUtc,
  toLocalInputFromIso,
} from "../lib/format";

type MaintenanceDialogState =
  | { mode: "create" }
  | { mode: "edit"; item: Maintenance }
  | null;

function MaintenanceFormDialog({
  equipment,
  state,
  onClose,
}: {
  equipment: Pick<Equipment, "id" | "name" | "asset_tag">[];
  state: Exclude<MaintenanceDialogState, null>;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const initialWindow = useMemo(
    () =>
      state.mode === "edit"
        ? {
            start: toLocalInputFromIso(state.item.starts_at),
            end: toLocalInputFromIso(state.item.ends_at),
          }
        : defaultBookingWindow(4),
    [state],
  );
  const [equipmentId, setEquipmentId] = useState(
    state.mode === "edit" ? state.item.equipment.id : (equipment[0]?.id ?? ""),
  );
  const [reason, setReason] = useState(state.mode === "edit" ? state.item.reason : "");
  const [start, setStart] = useState(initialWindow.start);
  const [end, setEnd] = useState(initialWindow.end);
  const [formError, setFormError] = useState<string | null>(null);

  const saveMutation = useMutation({
    mutationFn: async () => {
      const startsAt = toIsoUtc(start);
      const endsAt = toIsoUtc(end);
      if (!equipmentId) {
        throw new Error("请选择设备。");
      }
      if (reason.trim().length < 3) {
        throw new Error("请填写至少 3 个字的维护原因。");
      }
      if (!startsAt || !endsAt || new Date(endsAt) <= new Date(startsAt)) {
        throw new Error("请选择有效的开始和结束时间，且结束时间必须晚于开始时间。");
      }
      if (state.mode === "edit") {
        const payload: MaintenanceUpdateInput = {
          reason: reason.trim(),
          starts_at: startsAt,
          ends_at: endsAt,
        };
        return api.maintenance.update(state.item.id, payload);
      }
      const payload: MaintenanceCreateInput = {
        equipment_id: equipmentId,
        reason: reason.trim(),
        starts_at: startsAt,
        ends_at: endsAt,
      };
      return api.maintenance.create(payload);
    },
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["maintenance"] }),
        queryClient.invalidateQueries({ queryKey: ["equipment"] }),
      ]);
      onClose();
    },
    onError: (error) => setFormError(errorMessage(error)),
  });

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError(null);
    saveMutation.mutate();
  }

  return (
    <Dialog
      title={state.mode === "edit" ? "编辑维护窗口" : "新建维护窗口"}
      description="维护期间，该设备不会接受与之重叠的新预约。"
      onClose={onClose}
      wide
    >
      <form className="form-stack" onSubmit={handleSubmit}>
        {formError ? (
          <p className="form-error" role="alert">
            {formError}
          </p>
        ) : null}
        <label className="field">
          <span>设备</span>
          <select
            value={equipmentId}
            disabled={state.mode === "edit"}
            required
            onChange={(event) => setEquipmentId(event.target.value)}
          >
            <option value="">请选择设备</option>
            {equipment.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}（{item.asset_tag}）
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>维护原因</span>
          <textarea
            rows={3}
            minLength={3}
            maxLength={1000}
            required
            placeholder="说明维护、校准或检修内容"
            value={reason}
            onChange={(event) => setReason(event.target.value)}
          />
        </label>
        <div className="form-grid form-grid--two">
          <label className="field">
            <span>开始时间</span>
            <input
              type="datetime-local"
              required
              value={start}
              onChange={(event) => setStart(event.target.value)}
            />
          </label>
          <label className="field">
            <span>结束时间</span>
            <input
              type="datetime-local"
              required
              value={end}
              onChange={(event) => setEnd(event.target.value)}
            />
          </label>
        </div>
        <div className="dialog-actions">
          <button className="button button--secondary" type="button" onClick={onClose}>
            取消
          </button>
          <button
            className="button button--primary"
            type="submit"
            disabled={saveMutation.isPending}
          >
            {saveMutation.isPending
              ? "正在保存…"
              : state.mode === "edit"
                ? "保存维护窗口"
                : "创建维护窗口"}
          </button>
        </div>
      </form>
    </Dialog>
  );
}

export function MaintenancePage() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const [dialogState, setDialogState] = useState<MaintenanceDialogState>(null);
  const [deleteTarget, setDeleteTarget] = useState<Maintenance | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const equipmentQuery = useQuery({
    queryKey: ["equipment", "maintenance-options"],
    queryFn: () => api.equipment.list({ include_archived: true }),
  });
  const maintenanceQuery = useQuery({
    queryKey: ["maintenance", "list"],
    queryFn: () => api.maintenance.list(),
  });

  const manageableEquipment = useMemo(() => {
    const all = equipmentQuery.data ?? [];
    if (user?.role === "admin") {
      return all;
    }
    return all.filter((item) => item.managers.some((manager) => manager.id === user?.id));
  }, [equipmentQuery.data, user]);
  const activeManageableEquipment = useMemo(
    () => manageableEquipment.filter((item) => item.is_active),
    [manageableEquipment],
  );
  const manageableIds = useMemo(
    () => new Set(manageableEquipment.map((item) => item.id)),
    [manageableEquipment],
  );
  const visibleWindows = useMemo(() => {
    const all = maintenanceQuery.data ?? [];
    return user?.role === "admin"
      ? all
      : all.filter((item) => manageableIds.has(item.equipment.id));
  }, [maintenanceQuery.data, manageableIds, user?.role]);

  const deleteMutation = useMutation({
    mutationFn: (windowId: string) => api.maintenance.remove(windowId),
    onSuccess: async () => {
      setDeleteTarget(null);
      setDeleteError(null);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["maintenance"] }),
        queryClient.invalidateQueries({ queryKey: ["equipment"] }),
      ]);
    },
    onError: (error) => setDeleteError(errorMessage(error)),
  });

  return (
    <>
      <PageHeader
        eyebrow="设备运营"
        title="维护安排"
        description="安排设备检修、保养与校准时段，避免与有效预约发生冲突。"
        actions={
          <button
            className="button button--primary"
            type="button"
            disabled={activeManageableEquipment.length === 0}
            onClick={() => setDialogState({ mode: "create" })}
          >
            新建维护窗口
          </button>
        }
      />

      {equipmentQuery.isPending || maintenanceQuery.isPending ? (
        <LoadingState label="正在加载维护安排…" />
      ) : equipmentQuery.isError ? (
        <ErrorNotice
          message={errorMessage(equipmentQuery.error)}
          onRetry={() => equipmentQuery.refetch()}
        />
      ) : maintenanceQuery.isError ? (
        <ErrorNotice
          message={errorMessage(maintenanceQuery.error)}
          onRetry={() => maintenanceQuery.refetch()}
        />
      ) : manageableEquipment.length === 0 ? (
        <EmptyState title="暂无可管理的设备">
          系统管理员将设备分配给您后，您可以在这里创建维护窗口。
        </EmptyState>
      ) : visibleWindows.length === 0 ? (
        <EmptyState title="暂无维护安排">
          当前没有维护窗口，可以新建一个计划维护时段。
        </EmptyState>
      ) : (
        <div className="table-wrap">
          <table>
            <caption className="sr-only">维护窗口列表</caption>
            <thead>
              <tr>
                <th scope="col">设备</th>
                <th scope="col">维护原因</th>
                <th scope="col">开始时间</th>
                <th scope="col">结束时间</th>
                <th scope="col">创建人</th>
                <th scope="col">操作</th>
              </tr>
            </thead>
            <tbody>
              {visibleWindows.map((window) => (
                <tr key={window.id}>
                  <td>
                    <strong>{window.equipment.name}</strong>
                    <span className="cell-subtext">
                      {window.equipment.asset_tag}
                      {!window.equipment.is_active ? " · 已归档" : ""}
                    </span>
                  </td>
                  <td className="cell-clamped">{window.reason}</td>
                  <td>{formatDateTime(window.starts_at)}</td>
                  <td>{formatDateTime(window.ends_at)}</td>
                  <td>{window.created_by?.full_name ?? "系统"}</td>
                  <td>
                    <div className="row-actions">
                      <button
                        className="button button--secondary button--compact"
                        type="button"
                        onClick={() => setDialogState({ mode: "edit", item: window })}
                      >
                        编辑维护窗口
                      </button>
                      <button
                        className="button button--danger-outline button--compact"
                        type="button"
                        onClick={() => {
                          setDeleteError(null);
                          setDeleteTarget(window);
                        }}
                      >
                        删除维护窗口
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {dialogState ? (
        <MaintenanceFormDialog
          key={dialogState.mode === "edit" ? dialogState.item.id : "create"}
          equipment={
            dialogState.mode === "edit"
              ? [dialogState.item.equipment, ...activeManageableEquipment].filter(
                  (item, index, list) =>
                    list.findIndex((candidate) => candidate.id === item.id) === index,
                )
              : activeManageableEquipment
          }
          state={dialogState}
          onClose={() => setDialogState(null)}
        />
      ) : null}

      {deleteTarget ? (
        <ConfirmDialog
          title="删除这个维护窗口？"
          description={`将删除 ${deleteTarget.equipment.name} 自 ${formatDateTime(
            deleteTarget.starts_at,
          )} 起的维护安排。`}
          confirmLabel="确认删除维护窗口"
          pending={deleteMutation.isPending}
          error={deleteError}
          destructive
          onClose={() => setDeleteTarget(null)}
          onConfirm={() => deleteMutation.mutate(deleteTarget.id)}
        />
      ) : null}
    </>
  );
}
