import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useState, type FormEvent } from "react";

import { api, errorMessage } from "../api/client";
import type {
  Availability,
  Equipment,
  ReservationCreateInput,
} from "../api/types";
import { Dialog } from "../components/Dialog";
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
} from "../lib/format";

interface BookingRange {
  startsAt: string;
  endsAt: string;
}

function parseBookingRange(start: string, end: string): BookingRange | string {
  const startsAt = toIsoUtc(start);
  const endsAt = toIsoUtc(end);
  if (!startsAt || !endsAt) {
    return "请选择完整的开始时间和结束时间。";
  }
  if (new Date(endsAt) <= new Date(startsAt)) {
    return "结束时间必须晚于开始时间。";
  }
  return { startsAt, endsAt };
}

function BookingDialog({
  equipment,
  onClose,
  onBooked,
}: {
  equipment: Equipment;
  onClose: () => void;
  onBooked: () => void;
}) {
  const queryClient = useQueryClient();
  const defaults = useMemo(
    () => defaultBookingWindow(Math.min(2, equipment.max_loan_hours)),
    [equipment.max_loan_hours],
  );
  const [start, setStart] = useState(defaults.start);
  const [end, setEnd] = useState(defaults.end);
  const [purpose, setPurpose] = useState("");
  const [availability, setAvailability] = useState<Availability | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    setAvailability(null);
  }, [start, end]);

  const availabilityMutation = useMutation({
    mutationFn: (range: BookingRange) =>
      api.equipment.availability(equipment.id, range.startsAt, range.endsAt),
    onSuccess: (result) => {
      setAvailability(result);
      setFormError(null);
    },
    onError: (error) => setFormError(errorMessage(error)),
  });

  const reservationMutation = useMutation({
    mutationFn: (payload: ReservationCreateInput) => api.reservations.create(payload),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["reservations"] }),
        queryClient.invalidateQueries({ queryKey: ["equipment"] }),
      ]);
      onBooked();
    },
    onError: (error) => setFormError(errorMessage(error)),
  });

  function currentRange(): BookingRange | null {
    const parsed = parseBookingRange(start, end);
    if (typeof parsed === "string") {
      setFormError(parsed);
      return null;
    }
    setFormError(null);
    return parsed;
  }

  function handleCheckAvailability() {
    const range = currentRange();
    if (!range) {
      return;
    }
    availabilityMutation.mutate(range);
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (purpose.trim().length < 3) {
      setFormError("请填写至少 3 个字的预约用途。");
      return;
    }
    if (!availability?.available) {
      setFormError("请先检查并确认所选时段可以预约。");
      return;
    }
    const range = currentRange();
    if (!range) {
      return;
    }
    reservationMutation.mutate({
      equipment_id: equipment.id,
      starts_at: range.startsAt,
      ends_at: range.endsAt,
      purpose: purpose.trim(),
    });
  }

  return (
    <Dialog
      title={`预约 ${equipment.name}`}
      description={`${equipment.asset_tag} · ${equipment.location} · 单次最长 ${equipment.max_loan_hours} 小时`}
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
            <span>开始时间</span>
            <input
              type="datetime-local"
              value={start}
              onChange={(event) => setStart(event.target.value)}
              required
            />
          </label>
          <label className="field">
            <span>结束时间</span>
            <input
              type="datetime-local"
              value={end}
              onChange={(event) => setEnd(event.target.value)}
              required
            />
          </label>
        </div>
        <div className="inline-actions">
          <button
            className="button button--secondary"
            type="button"
            disabled={availabilityMutation.isPending}
            onClick={handleCheckAvailability}
          >
            {availabilityMutation.isPending ? "正在检查…" : "检查时段可用性"}
          </button>
          {availability ? (
            availability.available ? (
              <span className="availability availability--ok" role="status">
                所选时段可以预约
              </span>
            ) : (
              <span className="availability availability--blocked" role="status">
                {availability.reservation_conflict
                  ? "该时段已有有效预约"
                  : "该时段处于维护窗口"}
              </span>
            )
          ) : null}
        </div>
        <label className="field">
          <span>预约用途</span>
          <textarea
            rows={4}
            minLength={3}
            maxLength={1000}
            required
            placeholder="例如：课程项目拍摄、实验数据采集……"
            value={purpose}
            onChange={(event) => setPurpose(event.target.value)}
          />
        </label>
        <p className="field-hint">
          提交后状态为“待审批”，设备管理员批准后方可借出。
        </p>
        <div className="dialog-actions">
          <button className="button button--secondary" type="button" onClick={onClose}>
            关闭
          </button>
          <button
            className="button button--primary"
            type="submit"
            disabled={!availability?.available || reservationMutation.isPending}
          >
            {reservationMutation.isPending ? "正在提交…" : "提交预约申请"}
          </button>
        </div>
      </form>
    </Dialog>
  );
}

export function EquipmentPage() {
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("");
  const [selectedEquipment, setSelectedEquipment] = useState<Equipment | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const catalogQuery = useQuery({
    queryKey: ["equipment", "catalog"],
    queryFn: () => api.equipment.list(),
  });
  const equipmentQuery = useQuery({
    queryKey: ["equipment", "list", { search, category }],
    queryFn: () =>
      api.equipment.list({
        search: search.trim() || undefined,
        category: category || undefined,
      }),
  });

  const categories = useMemo(
    () =>
      Array.from(new Set((catalogQuery.data ?? []).map((item) => item.category))).sort(
        (left, right) => left.localeCompare(right, "zh-CN"),
      ),
    [catalogQuery.data],
  );

  return (
    <>
      <PageHeader
        eyebrow="共享资源"
        title="设备目录"
        description="按名称、资产编号或分类查找设备，检查时段后提交预约申请。"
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
        <label className="field field--compact">
          <span className="sr-only">设备分类</span>
          <select value={category} onChange={(event) => setCategory(event.target.value)}>
            <option value="">全部分类</option>
            {categories.map((item) => (
              <option key={item} value={item}>
                {item}
              </option>
            ))}
          </select>
        </label>
      </section>

      {equipmentQuery.isPending ? (
        <LoadingState label="正在加载设备目录…" />
      ) : equipmentQuery.isError ? (
        <ErrorNotice
          message={errorMessage(equipmentQuery.error)}
          onRetry={() => equipmentQuery.refetch()}
        />
      ) : equipmentQuery.data.length === 0 ? (
        <EmptyState title="没有匹配的设备">
          可以清空搜索条件，或换一个分类再试。
        </EmptyState>
      ) : (
        <section className="equipment-grid" aria-label="设备列表">
          {equipmentQuery.data.map((equipment) => (
            <article className="equipment-card" key={equipment.id}>
              <div className="equipment-card__topline">
                <span className="tag">{equipment.category}</span>
                <span className="asset-tag">{equipment.asset_tag}</span>
              </div>
              <div>
                <h2>{equipment.name}</h2>
                <p className="equipment-card__location">{equipment.location}</p>
              </div>
              <p className="equipment-card__description">
                {equipment.description || "暂无设备说明。"}
              </p>
              <dl className="meta-list">
                <div>
                  <dt>单次上限</dt>
                  <dd>{equipment.max_loan_hours} 小时</dd>
                </div>
                <div>
                  <dt>可预约范围</dt>
                  <dd>{equipment.booking_horizon_days} 天</dd>
                </div>
                <div>
                  <dt>设备管理员</dt>
                  <dd>
                    {equipment.managers.length > 0
                      ? equipment.managers.map((manager) => manager.full_name).join("、")
                      : "暂未分配"}
                  </dd>
                </div>
              </dl>
              <button
                className="button button--primary button--full"
                type="button"
                onClick={() => {
                  setSuccessMessage(null);
                  setSelectedEquipment(equipment);
                }}
              >
                预约 {equipment.name}
              </button>
            </article>
          ))}
        </section>
      )}

      {selectedEquipment ? (
        <BookingDialog
          equipment={selectedEquipment}
          onClose={() => setSelectedEquipment(null)}
          onBooked={() => {
            const bookedName = selectedEquipment.name;
            setSelectedEquipment(null);
            setSuccessMessage(
              `已提交“${bookedName}”的预约申请，可在“我的预约”中查看审批进度。`,
            );
          }}
        />
      ) : null}
      {successMessage ? (
        <p className="field-hint" aria-hidden="true">
          最近一次提交时间：{formatDateTime(new Date().toISOString())}
        </p>
      ) : null}
    </>
  );
}
