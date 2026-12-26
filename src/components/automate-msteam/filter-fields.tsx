"use client";

import type { RowFilters, RowRule } from "@/lib/automate-bots/shared";
import RowRules from "./row-rules";
import ValueMaps from "./value-maps";

const isIncomplete = (r: RowRule) => !r.column || r.values.length === 0;

export const emptyFilters = (): RowFilters => ({ onlyRules: [], skipRules: [], valueMaps: [] });

/** Các mục nhập dở, rỗng = đã đủ */
export function missingInFilters({ onlyRules, skipRules, valueMaps }: RowFilters): string[] {
  return [
    onlyRules.some(isIncomplete) && "cột hoặc giá trị của điều kiện gửi",
    skipRules.some(isIncomplete) && "cột hoặc giá trị của điều kiện bỏ qua",
    valueMaps.some((m) => !m.column || !m.from.trim() || !m.to.trim()) && "cột hoặc giá trị của nội dung cần đổi",
  ].filter((x) => x !== false);
}

type Props = {
  value: RowFilters;
  /** Mọi cột của bảng, dùng cho điều kiện */
  columns: string[];
  /** Các cột hiện trên Teams, dùng cho đổi nội dung */
  shownColumns: string[];
  /** Dòng thỏa điều kiện thì được "gửi" (dữ liệu) hay "tính" (báo cáo) */
  verb: "gửi" | "tính";
  onChange: (patch: Partial<RowFilters>) => void;
};

/** Chỉ gửi khi / Bỏ qua / Đổi nội dung, dùng chung cho bảng dữ liệu và báo cáo */
export default function FilterFields({ value, columns, shownColumns, verb, onChange }: Props) {
  return (
    <>
      <RowRules
        label="Chỉ gửi khi (bỏ trống = gửi tất cả)"
        addText="＋ Thêm điều kiện gửi"
        example="VD: UpdateLine10"
        hint={
          value.onlyRules.length > 1
            ? `Dòng phải khớp TẤT CẢ các điều kiện trên mới được ${verb}.`
            : `Chỉ dòng trùng một trong các giá trị mới được ${verb}.`
        }
        columns={columns}
        rules={value.onlyRules}
        onChange={(onlyRules) => onChange({ onlyRules })}
      />
      <RowRules
        label="Bỏ qua, không gửi (không bắt buộc)"
        addText="＋ Thêm điều kiện bỏ qua"
        example="VD: 23006"
        hint={`Dòng trùng một trong các giá trị sẽ không được ${verb}, kể cả khi khớp điều kiện gửi.`}
        columns={columns}
        rules={value.skipRules}
        onChange={(skipRules) => onChange({ skipRules })}
      />
      <ValueMaps columns={shownColumns} maps={value.valueMaps} onChange={(valueMaps) => onChange({ valueMaps })} />
    </>
  );
}
