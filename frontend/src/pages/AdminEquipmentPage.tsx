import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";

import { api, errorMessage } from "../api/client";
import type {
  Equipment,
  EquipmentCreateInput,
  EquipmentUpdateInput,
  User,
} from "../api/types";
import { ConfirmDialog, Dialog } from "../components/Dialog";
import {
  EmptyState,
  ErrorNotice,
  LoadingState,
} from "../components/Feedback";
import { PageHeader } from "../components/PageHeader";
import { formatDateTime } from "../lib/format";

function EquipmentFormDialog({
  equipment,
  onClose,
}: {
  equipment: Equipment | null;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const isEditing = equipment !== null;
  const [name, setName] = useState(equipment?.name ?? "");
  const [assetTag, setAssetTag] = useState(equipment?.asset_tag ?? "");
  const [category, setCategory] = useState(equipment?.category ?? "");
  const [location, setLocation] = useState(equipment?.location ?? "");
  const [description, setDescription] = useState(equipment?.description ?? "");
  const [maxLoanHours, setMaxLoanHours] = useState(equipment?.max_loan_hours ?? 24);
  const [bookingHorizonDays, setBookingHorizonDays] = useState(
    equipment?.booking_horizon_days ?? 30,
  );
  const [isActive, setIsActive] = useState(equipment?.is_active ?? true);
  const [formError, setFormError] = useState<string | null>(null);

  const saveMutation = useMutation({
    mutationFn: async () => {
      if (!name.trim() || !category.trim() || !location.trim()) {
        throw new Error("请填写设备名称、分类和存放地点。");
      }
      if (!/^[A-Za-z0-9._-]{2,64}$/.test(assetTag.trim())) {
        throw new Error("资产编号需为 2–64 位字母、数字、点、下划线或连字符。");
      }
      if (!Number.isInteger(maxLoanHours) || maxLoanHours < 1 || maxLoanHours > 720) {
        throw new Error("单次最长借用时间必须在 1–720 小时之间。");
      }
      if (
        !Number.isInteger(bookingHorizonDays) ||
        bookingHorizonDays < 1 ||
        bookingHorizonDays > 365
      ) {
        throw new Error("可预约天数必须在 1–365 天之间。");
      }
      if (isEditing) {
        const payload: EquipmentUpdateInput = {
          name: name.trim(),
          asset_tag: assetTag.trim(),
          category: category.trim(),
          description: description.trim(),
          location: location.trim(),
          max_loan_hours: maxLoanHours,
          booking_horizon_days: bookingHorizonDays,
          is_active: isActive,
        };
        return api.equipment.update(equipment.id, payload);
      }
      const payload: EquipmentCreateInput = {
        name: name.trim(),
        asset_tag: assetTag.trim(),
        category: category.trim(),
        description: description.trim(),
        location: location.trim(),
        max_loan_hours: maxLoanHours,
        booking_horizon_days: bookingHorizonDays,
      };
      return api.equipment.create(payload);
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["equipment"] });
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
      title={isEditing ? `编辑设备：${equipment.name}` : "新建设备"}
      description="配置设备的存放位置、借用上限与可预约范围。"
      onClose={onClose}
      wide
    >
      <form className="form-stack" onSubmit={handleSubmit}>
        {formError ? (
          <p className="form-error" role="alert">
            {formError}
          </p>
        ) : null}
        <div className="form-grid form-grid--two">
          <label className="field">
            <span>设备名称</span>
            <input
              type="text"
              maxLength={160}
              required
              value={name}
              onChange={(event) => setName(event.target.value)}
            />
          </label>
          <label className="field">
            <span>资产编号</span>
            <input
              type="text"
              maxLength={64}
              pattern="[A-Za-z0-9._-]+"
              required
              value={assetTag}
              onChange={(event) => setAssetTag(event.target.value)}
            />
          </label>
        </div>
        <div className="form-grid form-grid--two">
          <label className="field">
            <span>设备分类</span>
            <input
              type="text"
              maxLength={160}
              required
              value={category}
              onChange={(event) => setCategory(event.target.value)}
            />
          </label>
          <label className="field">
            <span>存放地点</span>
            <input
              type="text"
              maxLength={160}
              required
              value={location}
              onChange={(event) => setLocation(event.target.value)}
            />
          </label>
        </div>
        <label className="field">
          <span>设备说明</span>
          <textarea
            rows={3}
            maxLength={2000}
            value={description}
            onChange={(event) => setDescription(event.target.value)}
          />
        </label>
        <div className="form-grid form-grid--two">
          <label className="field">
            <span>单次最长借用时间（小时）</span>
            <input
              type="number"
              min={1}
              max={720}
              required
              value={maxLoanHours}
              onChange={(event) => setMaxLoanHours(Number(event.target.value))}
            />
          </label>
          <label className="field">
            <span>可提前预约天数</span>
            <input
              type="number"
              min={1}
              max={365}
              required
              value={bookingHorizonDays}
              onChange={(event) => setBookingHorizonDays(Number(event.target.value))}
            />
          </label>
        </div>
        {isEditing ? (
          <label className="checkbox-field">
            <input
              type="checkbox"
              checked={isActive}
              onChange={(event) => setIsActive(event.target.checked)}
            />
            <span>设备处于启用状态，可接受新预约</span>
          </label>
        ) : null}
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
              : isEditing
                ? "保存设备信息"
                : "创建设备"}
          </button>
        </div>
      </form>
    </Dialog>
  );
}

async function fetchAllEquipmentManagers(): Promise<User[]> {
  const items: User[] = [];
  let page = 1;
  let total = 0;
  do {
    const result = await api.users.list({
      role: "equipment_manager",
      is_active: true,
      page,
      page_size: 100,
    });
    items.push(...result.items);
    total = result.total;
    page += 1;
  } while (items.length < total);
  return items;
}

function ManagersDialog({
  equipment,
  onClose,
}: {
  equipment: Equipment;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const [selectedIds, setSelectedIds] = useState(
    () => new Set(equipment.managers.map((manager) => manager.id)),
  );
  const [formError, setFormError] = useState<string | null>(null);

  const managersQuery = useQuery({
    queryKey: ["users", "equipment-managers"],
    queryFn: fetchAllEquipmentManagers,
  });

  const assignMutation = useMutation({
    mutationFn: () => api.equipment.assignManagers(equipment.id, Array.from(selectedIds)),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["equipment"] });
      onClose();
    },
    onError: (error) => setFormError(errorMessage(error)),
  });

  function toggleManager(userId: string) {
    setSelectedIds((current) => {
      const next = new Set(current);
      if (next.has(userId)) {
        next.delete(userId);
      } else {
        next.add(userId);
      }
      return next;
    });
  }

  return (
    <Dialog
      title={`分配设备管理员：${equipment.name}`}
      description="只有被分配的设备管理员或系统管理员可以审批该设备的预约并安排维护。"
      onClose={onClose}
      wide
    >
      <div className="form-stack">
        {formError ? (
          <p className="form-error" role="alert">
            {formError}
          </p>
        ) : null}
        {managersQuery.isPending ? (
          <LoadingState label="正在加载设备管理员…" />
        ) : managersQuery.isError ? (
          <ErrorNotice
            message={errorMessage(managersQuery.error)}
            onRetry={() => managersQuery.refetch()}
          />
        ) : managersQuery.data.length === 0 ? (
          <EmptyState title="暂无可分配的设备管理员">
            请先在用户管理中创建或启用“设备管理员”账号。
          </EmptyState>
        ) : (
          <fieldset className="checkbox-list">
            <legend>选择设备管理员</legend>
            {managersQuery.data.map((manager) => (
              <label className="checkbox-field" key={manager.id}>
                <input
                  type="checkbox"
                  checked={selectedIds.has(manager.id)}
                  onChange={() => toggleManager(manager.id)}
                />
                <span>
                  {manager.full_name}
                  <span className="cell-subtext">{manager.email}</span>
                </span>
              </label>
            ))}
          </fieldset>
        )}
        <div className="dialog-actions">
          <button className="button button--secondary" type="button" onClick={onClose}>
            取消
          </button>
          <button
            className="button button--primary"
            type="button"
            disabled={
              assignMutation.isPending ||
              managersQuery.isPending ||
              managersQuery.isError
            }
            onClick={() => {
              setFormError(null);
              assignMutation.mutate();
            }}
          >
            {assignMutation.isPending ? "正在保存…" : "保存管理员分配"}
          </button>
        </div>
      </div>
    </Dialog>
  );
}

export function AdminEquipmentPage() {
  const queryClient = useQueryClient();
  const [search, setSearch] = useState("");
  const [includeArchived, setIncludeArchived] = useState(false);
  const [formTarget, setFormTarget] = useState<Equipment | "create" | null>(null);
  const [managerTarget, setManagerTarget] = useState<Equipment | null>(null);
  const [archiveTarget, setArchiveTarget] = useState<Equipment | null>(null);
  const [archiveError, setArchiveError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const equipmentQuery = useQuery({
    queryKey: ["equipment", "admin", { search, includeArchived }],
    queryFn: () =>
      api.equipment.list({
        search: search.trim() || undefined,
        include_archived: includeArchived,
      }),
  });

  const archiveMutation = useMutation({
    mutationFn: (equipmentId: string) => api.equipment.archive(equipmentId),
    onSuccess: async (archived) => {
      setArchiveTarget(null);
      setArchiveError(null);
      setSuccessMessage(`设备“${archived.name}”已归档，不再接受新预约。`);
      await queryClient.invalidateQueries({ queryKey: ["equipment"] });
    },
    onError: (error) => setArchiveError(errorMessage(error)),
  });

  return (
    <>
      <PageHeader
        eyebrow="系统管理"
        title="设备管理"
        description="维护设备资料、借用规则、归档状态以及设备管理员分配。"
        actions={
          <button
            className="button button--primary"
            type="button"
            onClick={() => setFormTarget("create")}
          >
            新建设备
          </button>
        }
      />
      {successMessage ? (
        <div className="notice notice--success" role="status">
          {successMessage}
        </div>
      ) : null}
      <section className="filter-bar" aria-label="筛选设备">
        <label className="field field--search">
          <span className="sr-only">搜索设备</span>
          <input
            type="search"
            placeholder="搜索设备名称、资产编号或存放地点"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
        </label>
        <label className="checkbox-field checkbox-field--inline">
          <input
            type="checkbox"
            checked={includeArchived}
            onChange={(event) => setIncludeArchived(event.target.checked)}
          />
          <span>显示已归档设备</span>
        </label>
      </section>

      {equipmentQuery.isPending ? (
        <LoadingState label="正在加载设备列表…" />
      ) : equipmentQuery.isError ? (
        <ErrorNotice
          message={errorMessage(equipmentQuery.error)}
          onRetry={() => equipmentQuery.refetch()}
        />
      ) : equipmentQuery.data.length === 0 ? (
        <EmptyState title="没有匹配的设备">
          可以调整搜索条件，或创建一台新设备。
        </EmptyState>
      ) : (
        <div className="table-wrap">
          <table>
            <caption className="sr-only">设备管理列表</caption>
            <thead>
              <tr>
                <th scope="col">设备</th>
                <th scope="col">分类与地点</th>
                <th scope="col">借用规则</th>
                <th scope="col">设备管理员</th>
                <th scope="col">状态</th>
                <th scope="col">操作</th>
              </tr>
            </thead>
            <tbody>
              {equipmentQuery.data.map((equipment) => (
                <tr key={equipment.id}>
                  <td>
                    <strong>{equipment.name}</strong>
                    <span className="cell-subtext">{equipment.asset_tag}</span>
                  </td>
                  <td>
                    <span>{equipment.category}</span>
                    <span className="cell-subtext">{equipment.location}</span>
                  </td>
                  <td>
                    <span>最长 {equipment.max_loan_hours} 小时</span>
                    <span className="cell-subtext">
                      提前 {equipment.booking_horizon_days} 天可约
                    </span>
                  </td>
                  <td>
                    {equipment.managers.length > 0
                      ? equipment.managers.map((manager) => manager.full_name).join("、")
                      : "暂未分配"}
                  </td>
                  <td>
                    <span
                      className={`badge ${
                        equipment.is_active ? "badge--active" : "badge--archived"
                      }`}
                    >
                      {equipment.is_active ? "使用中" : "已归档"}
                    </span>
                    <span className="cell-subtext">
                      更新于 {formatDateTime(equipment.updated_at)}
                    </span>
                  </td>
                  <td>
                    <div className="row-actions">
                      <button
                        className="button button--secondary button--compact"
                        type="button"
                        onClick={() => setFormTarget(equipment)}
                      >
                        编辑设备
                      </button>
                      <button
                        className="button button--secondary button--compact"
                        type="button"
                        onClick={() => setManagerTarget(equipment)}
                      >
                        分配管理员
                      </button>
                      {equipment.is_active ? (
                        <button
                          className="button button--danger-outline button--compact"
                          type="button"
                          onClick={() => {
                            setArchiveError(null);
                            setArchiveTarget(equipment);
                          }}
                        >
                          归档设备
                        </button>
                      ) : null}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {formTarget ? (
        <EquipmentFormDialog
          key={formTarget === "create" ? "create" : formTarget.id}
          equipment={formTarget === "create" ? null : formTarget}
          onClose={() => setFormTarget(null)}
        />
      ) : null}
      {managerTarget ? (
        <ManagersDialog
          key={managerTarget.id}
          equipment={managerTarget}
          onClose={() => setManagerTarget(null)}
        />
      ) : null}
      {archiveTarget ? (
        <ConfirmDialog
          title="归档这台设备？"
          description={`归档“${archiveTarget.name}”后，它将从普通成员的设备目录中隐藏，也不能再提交新预约。已有记录会保留。`}
          confirmLabel="确认归档设备"
          pending={archiveMutation.isPending}
          error={archiveError}
          destructive
          onClose={() => setArchiveTarget(null)}
          onConfirm={() => archiveMutation.mutate(archiveTarget.id)}
        />
      ) : null}
    </>
  );
}
