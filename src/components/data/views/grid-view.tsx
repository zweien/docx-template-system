"use client";

import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Checkbox } from "@/components/ui/checkbox";
import { ChevronDown, ChevronRight, Download, Expand, GripVertical, Loader2, MessageSquare, Plus, Redo2, Search, Trash2, Undo2 } from "lucide-react";
import { BatchActionBar } from "@/components/data/batch-action-bar";
import { BatchEditDialog } from "@/components/data/batch-edit-dialog";
import { FindReplaceBar } from "@/components/data/views/find-replace-bar";
import { DragDropProvider } from "@dnd-kit/react";
import { useSortable } from "@dnd-kit/react/sortable";
import { FieldType } from "@/generated/prisma/enums";
import type {
  AggregateType,
  ConditionalFormatRule,
  DataFieldItem,
  DataRecordItem,
  FilterCondition,
  FilterGroup,
  SortConfig,
} from "@/types/data-table";
import { parseFieldOptions, parseSelectOptions } from "@/types/data-table";
import { ColumnHeader } from "@/components/data/column-header";
import { formatCellValue } from "@/lib/format-cell";
import { useInlineEdit } from "@/hooks/use-inline-edit";
import { RichTextPreview, RichTextCellEditor } from "@/components/data/rich-text-cell-editor";
import { useKeyboardNav, type ActiveCell, type CellRange } from "@/hooks/use-keyboard-nav";
import { useUndoManager } from "@/hooks/use-undo-manager";
import { cn } from "@/lib/utils";
import { useSummaryRow } from "@/hooks/use-summary-row";
import { useVirtualRows } from "@/hooks/use-virtual-rows";
import { getRowHeightClasses } from "@/components/data/views/grid-row-height";
import { buildInsertedRecordOrder, getDragSortState } from "@/components/data/views/grid-drag-sort";
import {
  TextCellEditor,
  NumberCellEditor,
  DateCellEditor,
  SelectCellEditor,
  MultiselectCellEditor,
  EmailCellEditor,
  PhoneCellEditor,
  FileCellEditor,
  RelationCellEditor,
  RatingCellEditor,
  CurrencyCellEditor,
  PercentageCellEditor,
  DurationCellEditor,
} from "@/components/data/cell-editors";
import { UrlCellEditor } from "@/components/data/cell-editors/url-cell-editor";
import { BooleanCellEditor } from "@/components/data/cell-editors/boolean-cell-editor";
import { TableSkeleton } from "@/components/ui/skeleton";
import { ColumnResizer } from "@/components/data/column-resizer";
import { useCellContext } from "@/hooks/use-cell-context";
import { CellContextMenu } from "@/components/data/cell-context-menu";
import { CellCommentPanel } from "@/components/data/cell-comment-panel";
import { toast } from "sonner";

const DEFAULT_COL_WIDTH = 160;
const CONTROL_COL_WIDTH = 96;
const ACTION_COL_WIDTH = 72;
const READONLY_FIELD_TYPES: readonly string[] = [
  FieldType.AUTO_NUMBER,
  FieldType.SYSTEM_TIMESTAMP,
  FieldType.SYSTEM_USER,
  FieldType.FORMULA,
  FieldType.RELATION_SUBTABLE,
  FieldType.COUNT,
  FieldType.LOOKUP,
  FieldType.ROLLUP,
  FieldType.RICH_TEXT,
];

// ─── Props ──────────────────────────────────────────────────────────────────

interface GridViewProps {
  tableId: string;
  fields: DataFieldItem[];
  records: DataRecordItem[];
  isLoading: boolean;
  recordsError?: boolean;
  isAdmin: boolean;
  filters: FilterGroup[];
  sorts: SortConfig[];
  visibleFields: string[];
  fieldOrder: string[];
  groupBy: string | null;
  onFilterChange: (filter: FilterCondition | null, fieldKey: string) => void;
  onSortChange: (sort: SortConfig | null) => void;
  onSortClear: (fieldKey: string) => void;
  onVisibleFieldsChange: (fields: string[]) => void;
  onFieldOrderChange: (order: string[]) => void;
  onGroupByChange: (fieldKey: string | null) => void;
  onDeleteRecord: (recordId: string) => Promise<void>;
  deletingIds: Set<string>;
  onRefresh: () => void;
  onUpdateRecordField: (recordId: string, fieldKey: string, value: unknown) => void;
  onAddRecord: (record: DataRecordItem) => void;
  onRemoveRecord: (recordId: string) => void;
  onOpenDetail?: (recordId: string) => void;
  onOpenFieldsConfig?: () => void;
  onDeleteField?: (fieldKey: string) => void;
  columnWidths: Record<string, number>;
  onColumnWidthsChange: (widths: Record<string, number>) => void;
  frozenFieldCount?: number;
  onFrozenFieldCountChange?: (count: number) => void;
  onReorderRecords?: (orderedIds: string[]) => void;
  conditionalFormatRules?: ConditionalFormatRule[];
  onQuickFormat?: (fieldKey: string, value: string) => void;
  columnAggregations?: Record<string, AggregateType>;
  onColumnAggregationsChange?: (aggregations: Record<string, AggregateType>) => void;
  rowHeight?: number;
  onFetchRelatedFields?: (tableId: string) => Promise<DataFieldItem[]>;
  // ── Realtime collaboration ──
  cellLocks?: Map<string, { recordId: string; fieldKey: string; lockedById: string; lockedByName: string; color: string }>;
  isCellLockedByOther?: (recordId: string, fieldKey: string) => boolean;
  getLockOwner?: (recordId: string, fieldKey: string) => { userId: string; userName: string } | null;
  acquireCellLock?: (recordId: string, fieldKey: string) => Promise<{ acquired: boolean; lockedBy?: { userId: string; userName: string } }>;
  releaseCellLock?: (recordId: string, fieldKey: string) => Promise<void>;
  broadcastCursor?: (recordId: string, fieldKey: string) => void;
  myColor?: string;
  onLockLost?: (callback: (recordId: string, fieldKey: string) => void) => () => void;
  cursorPositions?: Map<string, { userId: string; userName: string; recordId: string; fieldKey: string; color: string }>;
}

// ─── Grouping helpers ───────────────────────────────────────────────────────

interface GroupedRecords {
  value: string;
  label: string;
  records: DataRecordItem[];
}

function groupRecords(
  records: DataRecordItem[],
  groupField: DataFieldItem
): GroupedRecords[] {
  const map = new Map<string, DataRecordItem[]>();

  for (const record of records) {
    const rawValue = record.data[groupField.key];
    const groupKey = rawValue == null || rawValue === "" ? "(空)" : String(rawValue);

    let list = map.get(groupKey);
    if (!list) {
      list = [];
      map.set(groupKey, list);
    }
    list.push(record);
  }

  const groups: GroupedRecords[] = [];
  for (const [value, groupRecords] of map) {
    groups.push({ value, label: value, records: groupRecords });
  }

  return groups;
}

// ─── Paste validation helper ────────────────────────────────────────────────

function parsePastedCellValue(
  field: DataFieldItem,
  text: string
): { value: unknown } | { error: string } {
  if (field.type === FieldType.NUMBER) {
    const num = Number(text);
    if (text.trim() === "" || isNaN(num)) {
      return { error: `「${text.trim()}」不是有效的数字，无法粘贴到「${field.label}」列` };
    }
    return { value: num };
  }
  if (field.type === FieldType.SELECT) {
    const labels = parseSelectOptions(field.options).map((option) => option.label);
    if (!labels.includes(text)) {
      return { error: `「${text}」不是「${field.label}」列的可选项，无法粘贴` };
    }
    return { value: text };
  }
  return { value: text };
}

// ─── Frozen style helper ──────────────────────────────────────────────────

function getFrozenStyle(
  index: number,
  frozenFieldCount: number,
  orderedFields: DataFieldItem[],
  widths: Record<string, number>
): React.CSSProperties | undefined {
  if (frozenFieldCount <= 0 || index >= frozenFieldCount) return undefined;
  let left = CONTROL_COL_WIDTH;
  for (let i = 0; i < index; i++) {
    left += widths[orderedFields[i].key] ?? DEFAULT_COL_WIDTH;
  }
  return {
    position: "sticky",
    left,
    zIndex: index === frozenFieldCount - 1 ? 4 : 3,
  };
}

// ─── Draggable column header ────────────────────────────────────────────────

function DraggableColumnHeader({
  id,
  index,
  children,
  columnWidth,
  fieldKey,
  onWidthChange,
  onAutoFit,
  frozenStyle,
  frozenFieldCount,
  onContextMenu,
}: {
  id: string;
  index: number;
  children: React.ReactNode;
  columnWidth: number;
  fieldKey: string;
  onWidthChange: (fieldKey: string, width: number) => void;
  onAutoFit: (fieldKey: string) => void;
  frozenStyle?: React.CSSProperties;
  frozenFieldCount?: number;
  onContextMenu?: (e: React.MouseEvent) => void;
}) {
  const { ref, isDragging } = useSortable({ id, index });
  return (
    <th
      ref={ref}
      className={cn(
        "h-10 px-2 text-left align-middle font-medium whitespace-nowrap text-foreground [&:has([role=checkbox])]:pr-0 relative border-r border-neutral-400",
        isDragging ? "opacity-50 bg-muted" : "bg-muted cursor-grab active:cursor-grabbing",
        frozenStyle && "bg-muted isolate",
        frozenFieldCount && frozenFieldCount > 0 && index === frozenFieldCount - 1 && "frozen-last-col"
      )}
      style={{ width: columnWidth, ...(frozenStyle ?? {}) }}
      onContextMenu={onContextMenu}
    >
      {children}
      <ColumnResizer fieldKey={fieldKey} currentWidth={columnWidth} onWidthChange={onWidthChange} onDoubleClick={onAutoFit} />
    </th>
  );
}

// ─── Draggable row wrapper (drag handle) ─────────────────────────────────────

function DragHandleRow({
  record,
  index,
  children,
  style,
  height,
}: {
  record: DataRecordItem;
  index: number;
  children: (dragHandleRef: (element: Element | null) => void) => React.ReactNode;
  style?: React.CSSProperties;
  height: number;
}) {
  const { ref, handleRef, isDragging } = useSortable({ id: record.id, index });
  return (
    <tr
      ref={ref}
      className={cn(
        "group/row border-b transition-colors hover:bg-muted/50",
        isDragging && "opacity-50 bg-muted"
      )}
      style={{ ...(style ?? {}), height }}
    >
      {children(handleRef)}
    </tr>
  );
}

// ─── Component ──────────────────────────────────────────────────────────────

export function GridView({
  tableId,
  fields,
  records,
  isLoading,
  recordsError,
  isAdmin,
  filters,
  sorts,
  visibleFields,
  fieldOrder,
  groupBy,
  onFilterChange,
  onSortChange,
  onSortClear,
  onVisibleFieldsChange,
  onFieldOrderChange,
  onGroupByChange,
  onDeleteRecord: _onDeleteRecord,
  deletingIds,
  onRefresh,
  onUpdateRecordField,
  onAddRecord,
  onRemoveRecord,
  onOpenDetail,
  columnWidths,
  onColumnWidthsChange,
  frozenFieldCount,
  onFrozenFieldCountChange,
  onReorderRecords,
  conditionalFormatRules,
  onQuickFormat,
  onOpenFieldsConfig,
  onDeleteField: _onDeleteField,
  columnAggregations,
  onColumnAggregationsChange,
  rowHeight,
  onFetchRelatedFields,
  cellLocks,
  isCellLockedByOther,
  getLockOwner,
  acquireCellLock,
  releaseCellLock,
  broadcastCursor,
  myColor: _myColor,
  onLockLost,
  cursorPositions,
}: GridViewProps) {
  const frozenFieldCountValue = frozenFieldCount ?? 0;

  // ── Undo manager ─────────────────────────────────────────────────────────
  const undoManager = useUndoManager();

  // ── Summary row ──────────────────────────────────────────────────────────
  const { summaryData } = useSummaryRow({
    tableId,
    filters: filters.length > 0 ? JSON.stringify(filters) : null,
    search: "",
    aggregations: columnAggregations ?? {},
  });

  // Find the filter condition for a given field across all groups
  const findFilterForField = useCallback((fieldKey: string): FilterCondition | null => {
    for (const group of filters) {
      const found = group.conditions.find(c => c.fieldKey === fieldKey)
      if (found) return found
    }
    return null
  }, [filters])

  // ── Cell context menu ────────────────────────────────────────────────────
  const { context, captureCell, captureRowHeader, captureColHeader } = useCellContext();

  const dragSortState = useMemo(
    () => getDragSortState({
      isAdmin,
      hasActiveSorts: sorts.length > 0,
      hasGroupBy: Boolean(groupBy),
    }),
    [groupBy, isAdmin, sorts.length]
  );
  const canDragSort = dragSortState.enabled;

  const handleInsertRow = useCallback(async (referenceRecordId: string, position: "above" | "below") => {
    try {
      const res = await fetch(`/api/data-tables/${tableId}/records`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ data: {} }),
      });
      if (!res.ok) return;
      const record = (await res.json()) as DataRecordItem;
      if (record.id) {
        const orderedIds = buildInsertedRecordOrder(
          records.map((item) => item.id),
          referenceRecordId,
          position,
          record.id
        );
        if (canDragSort && orderedIds && onReorderRecords) {
          await onReorderRecords(orderedIds);
        }
        await undoManager.execute({
          type: "ADD_RECORD",
          description: "插入记录",
          execute: async () => { onAddRecord(record); onRefresh(); },
          undo: async () => {
            await fetch(`/api/data-tables/${tableId}/records/${record.id}`, { method: "DELETE" });
            onRemoveRecord(record.id);
          },
        });
      }
    } catch {
      toast.error("插入行失败");
    }
  }, [tableId, records, canDragSort, onReorderRecords, onRefresh, undoManager, onAddRecord, onRemoveRecord]);

  const handleDuplicateRecord = useCallback(async (recordId: string) => {
    const record = records.find((r) => r.id === recordId);
    if (!record) return;
    try {
      const res = await fetch(`/api/data-tables/${tableId}/records`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ data: { ...record.data } }),
      });
      if (res.ok) {
        const newRecord = (await res.json()) as DataRecordItem;
        await undoManager.execute({
          type: "ADD_RECORD",
          description: "复制记录",
          execute: async () => { onAddRecord(newRecord); onRefresh(); },
          undo: async () => {
            await fetch(`/api/data-tables/${tableId}/records/${newRecord.id}`, { method: "DELETE" });
            onRemoveRecord(newRecord.id);
          },
        });
      }
    } catch {
      toast.error("复制行失败");
    }
  }, [tableId, records, undoManager, onAddRecord, onRemoveRecord, onRefresh]);

  // ── Can drag-sort rows? (only when no sorts, no grouping, has viewId, and admin) ──
  // ── Conditional formatting styles ──────────────────────────────────────
  const recordStyles = useMemo(() => {
    if (!conditionalFormatRules || conditionalFormatRules.length === 0) return {};
    const map: Record<string, React.CSSProperties> = {};
    for (const record of records) {
      for (const rule of conditionalFormatRules) {
        const val = record.data[rule.condition.fieldKey];
        let match = false;
        switch (rule.condition.op) {
          case "eq": match = String(val ?? "") === String(rule.condition.value); break;
          case "ne": match = String(val ?? "") !== String(rule.condition.value); break;
          case "contains": match = String(val ?? "").includes(String(rule.condition.value)); break;
          case "notcontains": match = !String(val ?? "").includes(String(rule.condition.value)); break;
          case "startswith": match = String(val ?? "").startsWith(String(rule.condition.value)); break;
          case "endswith": match = String(val ?? "").endsWith(String(rule.condition.value)); break;
          case "isempty": match = val === undefined || val === null || val === ""; break;
          case "isnotempty": match = val !== undefined && val !== null && val !== ""; break;
          case "gt": match = Number(val) > Number(rule.condition.value); break;
          case "lt": match = Number(val) < Number(rule.condition.value); break;
          case "gte": match = Number(val) >= Number(rule.condition.value); break;
          case "lte": match = Number(val) <= Number(rule.condition.value); break;
        }
        if (match) {
          const style: React.CSSProperties = {
            backgroundColor: rule.backgroundColor,
          };
          if (rule.textColor) style.color = rule.textColor;
          map[record.id] = style;
          break; // first matching rule wins
        }
      }
    }
    return map;
  }, [records, conditionalFormatRules]);

  // ── Batch selection state ────────────────────────────────────────────────
  const [batchEditOpen, setBatchEditOpen] = useState(false);
  const [batchDeleteOpen, setBatchDeleteOpen] = useState(false);
  const [findBarOpen, setFindBarOpen] = useState(false);

  // ── Collapsed groups state ──────────────────────────────────────────────
  const [collapsedGroups, setCollapsedGroups] = useState<Set<string>>(
    new Set()
  );
  const tableRef = useRef<HTMLTableElement>(null);

  // ── Frozen column hint dismiss state ─────────────────────────────────────
  const [frozenHintDismissed, setFrozenHintDismissed] = useState(false);

  useEffect(() => {
    if (localStorage.getItem("table-frozen-hint-dismissed") === "true") {
      setFrozenHintDismissed(true);
    }
  }, []);

  // ── Floating scrollbar state ──────────────────────────────────────────────
  const [scrollRatio, setScrollRatio] = useState(0);
  const [thumbRatio, setThumbRatio] = useState(1);
  const [hasHScroll, setHasHScroll] = useState(false);
  const [scrollbarTrackStyle, setScrollbarTrackStyle] = useState<React.CSSProperties>({ position: "absolute", bottom: 0, left: 0, right: 0 });
  const isDraggingThumb = useRef(false);
  const dragStartX = useRef(0);
  const dragStartScrollLeft = useRef(0);

  // ── Shift+wheel & header-area horizontal scrolling ───────────────────────
  const handleWheel = useCallback((e: React.WheelEvent<HTMLDivElement>) => {
    const container = e.currentTarget;
    const hasHorizontalOverflow = container.scrollWidth > container.clientWidth;
    if (!hasHorizontalOverflow) return;

    const isShiftScroll = e.shiftKey;
    const isInThead = (e.target as HTMLElement).closest("thead") !== null;

    if (isShiftScroll || isInThead) {
      e.preventDefault();
      container.scrollBy({ left: e.deltaY || e.deltaX });
    }
  }, []);

  // ── Keyboard nav: active cell state (for rendering) ──────────────────────
  const [activeCell, setActiveCellState] = useState<ActiveCell | null>(null);
  const stableActiveCell = activeCell;

  const toggleGroup = useCallback((groupValue: string) => {
    setCollapsedGroups((prev) => {
      const next = new Set(prev);
      if (next.has(groupValue)) {
        next.delete(groupValue);
      } else {
        next.add(groupValue);
      }
      return next;
    });
  }, []);

  // ── Batch toggle handlers ─────────────────────────────────────────────
  const [selectedIdsSet, setSelectedIdsSet] = useState<Set<string>>(new Set());

  const toggleAll = useCallback(() => {
    if (selectedIdsSet.size === records.length) {
      setSelectedIdsSet(new Set());
    } else {
      setSelectedIdsSet(new Set(records.map((r) => r.id)));
    }
  }, [records, selectedIdsSet]);

  const toggleRow = useCallback(
    (recordId: string) => {
      setSelectedIdsSet((prev) => {
        const next = new Set(prev);
        if (next.has(recordId)) {
          next.delete(recordId);
        } else {
          next.add(recordId);
        }
        return next;
      });
    },
    []
  );

  // ── Ordered visible fields ──────────────────────────────────────────────
  const fieldMap = useMemo(
    () => new Map(fields.map((f) => [f.key, f])),
    [fields]
  );

  const orderedVisibleFields = useMemo(
    () =>
      fieldOrder
        .filter((key) => visibleFields.includes(key))
        .map((key) => fieldMap.get(key))
        .filter((f): f is DataFieldItem => f !== undefined),
    [fieldOrder, visibleFields, fieldMap]
  );

  const rowNumberById = useMemo(
    () => new Map(records.map((record, recordIndex) => [record.id, recordIndex + 1])),
    [records]
  );

  // ── Column width handlers ──────────────────────────────────────────────
  const handleWidthChange = useCallback(
    (fieldKey: string, newWidth: number) => {
      onColumnWidthsChange({ ...columnWidths, [fieldKey]: newWidth });
    },
    [columnWidths, onColumnWidthsChange]
  );

  const handleAutoFit = useCallback(
    (fieldKey: string) => {
      const table = tableRef.current;
      if (!table) return;
      const colIndex = orderedVisibleFields.findIndex((f) => f.key === fieldKey);
      if (colIndex === -1) return;
      // +1 for checkbox column offset
      const domColIndex = colIndex + 1;
      let maxContentWidth = 80;
      const rows = table.querySelectorAll("tbody tr");
      rows.forEach((row) => {
        const cell = row.children[domColIndex] as HTMLElement | undefined;
        if (cell) maxContentWidth = Math.max(maxContentWidth, cell.scrollWidth);
      });
      const headerCell = table.querySelector(`thead th:nth-child(${domColIndex + 1})`) as HTMLElement | undefined;
      if (headerCell) maxContentWidth = Math.max(maxContentWidth, headerCell.scrollWidth);
      handleWidthChange(fieldKey, Math.min(600, maxContentWidth));
    },
    [orderedVisibleFields, handleWidthChange]
  );

  // ── Batch delete handler ──────────────────────────────────────────────
  const handleBatchDelete = useCallback(async () => {
    const ids = [...selectedIdsSet];
    setBatchDeleteOpen(false);
    const results = await Promise.allSettled(
      ids.map(async (id) => {
        const res = await fetch(`/api/data-tables/${tableId}/records/${id}`, {
          method: "DELETE",
        });
        if (!res.ok) {
          throw new Error(`删除记录 ${id} 失败`);
        }
      })
    );
    // 失败的记录保持选中，便于重试
    const failedIds = ids.filter((_, i) => results[i].status === "rejected");
    setSelectedIdsSet(new Set(failedIds));
    if (failedIds.length > 0) {
      toast.error(`${failedIds.length} 条记录删除失败，请重试`);
    }
    onRefresh();
  }, [selectedIdsSet, tableId, onRefresh]);

  // ── Batch edit handler ────────────────────────────────────────────────
  const handleBatchEdit = useCallback(
    async (fieldKey: string, value: unknown) => {
      const ids = [...selectedIdsSet];
      setSelectedIdsSet(new Set());
      const BATCH_SIZE = 10;
      for (let i = 0; i < ids.length; i += BATCH_SIZE) {
        const batch = ids.slice(i, i + BATCH_SIZE);
        await Promise.all(
          batch.map((id) =>
            fetch(`/api/data-tables/${tableId}/records/${id}`, {
              method: "PATCH",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ fieldKey, value }),
            })
          )
        );
      }
      onRefresh();
    },
    [selectedIdsSet, tableId, onRefresh]
  );

  // ── Column drag end handler ──────────────────────────────────────
  const handleColumnDragEnd = useCallback(
    (event: { operation: { source: { id: string | number } | null; target: { id: string | number } | null }; canceled: boolean }) => {
      if (event.canceled) return;
      const sourceId = event.operation.source?.id;
      const targetId = event.operation.target?.id;
      if (!sourceId || !targetId || sourceId === targetId) return;

      const orderedKeys = orderedVisibleFields.map((f) => f.key);
      const oldIndex = orderedKeys.indexOf(String(sourceId));
      const newIndex = orderedKeys.indexOf(String(targetId));
      if (oldIndex === -1 || newIndex === -1) return;

      // Freeze zone protection: prevent dragging between frozen and non-frozen zones
      const frozenCount = frozenFieldCountValue;
      const sourceInFrozen = oldIndex < frozenCount;
      const targetInFrozen = newIndex < frozenCount;
      if (sourceInFrozen !== targetInFrozen) return;

      const newOrder = [...orderedKeys];
      const [moved] = newOrder.splice(oldIndex, 1);
      newOrder.splice(newIndex, 0, moved);
      onFieldOrderChange(newOrder);
    },
    [orderedVisibleFields, onFieldOrderChange, frozenFieldCountValue]
  );

  // ── Row drag end handler ──────────────────────────────────────────────
  const handleRowDragEnd = useCallback(
    (event: { operation: { source: { id: string | number } | null; target: { id: string | number } | null }; canceled: boolean }) => {
      if (event.canceled) return;
      const sourceId = event.operation.source?.id;
      const targetId = event.operation.target?.id;
      if (!sourceId || !targetId || sourceId === targetId) return;

      const orderedIds = records.map((r) => r.id);
      const oldIndex = orderedIds.indexOf(String(sourceId));
      const newIndex = orderedIds.indexOf(String(targetId));
      if (oldIndex === -1 || newIndex === -1) return;

      const newOrder = [...orderedIds];
      const [moved] = newOrder.splice(oldIndex, 1);
      newOrder.splice(newIndex, 0, moved);

      onReorderRecords?.(newOrder);
    },
    [records, onReorderRecords]
  );

  // ── Grouping ─────────────────────────────────────────────────────────────
  const groupField = useMemo(
    () => (groupBy ? fieldMap.get(groupBy) ?? null : null),
    [groupBy, fieldMap]
  );

  const groupedRecords = useMemo(() => {
    if (!groupField || records.length === 0) return null;
    return groupRecords(records, groupField);
  }, [groupField, records]);

  // ── Virtual scrolling ────────────────────────────────────────────────────
  const flatRecords = useMemo(() => {
    if (groupedRecords) {
      const flat: Array<{
        type: "group" | "record";
        record?: DataRecordItem;
        group?: { value: string; label: string; records: DataRecordItem[] };
      }> = [];
      for (const group of groupedRecords) {
        flat.push({ type: "group", group });
        if (!collapsedGroups.has(group.value)) {
          for (const r of group.records)
            flat.push({ type: "record", record: r });
        }
      }
      return flat;
    }
    return records.map((r) => ({ type: "record" as const, record: r }));
  }, [groupedRecords, collapsedGroups, records]);

  // 虚拟滚动在中小数据量场景收益有限，且在 table 结构下会出现占位高度失效导致只显示首屏的问题。
  // 这里采用阈值策略：仅在大数据量时启用虚拟滚动，优先保证数据完整可见。
  const shouldUseVirtualRows = flatRecords.length > 400;
  const rowHeightConfig = useMemo(() => getRowHeightClasses(rowHeight ?? 40), [rowHeight]);
  const { startIndex, endIndex, topPadding, bottomPadding, scrollRef } =
    useVirtualRows(flatRecords.length, undefined, rowHeightConfig.height);
  const visibleFlatRecords = shouldUseVirtualRows
    ? flatRecords.slice(startIndex, endIndex)
    : flatRecords;
  const effectiveTopPadding = shouldUseVirtualRows ? topPadding : 0;
  const effectiveBottomPadding = shouldUseVirtualRows ? bottomPadding : 0;

  // ── Floating scrollbar sync ──────────────────────────────────────────────
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;

    const update = () => {
      const { scrollLeft, scrollWidth, clientWidth } = el;
      const maxScroll = scrollWidth - clientWidth;
      setHasHScroll(maxScroll > 0);
      if (maxScroll > 0) {
        setScrollRatio(scrollLeft / maxScroll);
        setThumbRatio(clientWidth / scrollWidth);
      }

      const rect = el.getBoundingClientRect();
      const vh = window.innerHeight;
      const visibleBottom = Math.min(rect.bottom, vh);
      if (rect.top < vh && visibleBottom > rect.top) {
        setScrollbarTrackStyle({
          position: "fixed",
          left: rect.left + 8,
          width: clientWidth - 16,
          top: visibleBottom - 12,
        });
      }
    };

    update();
    el.addEventListener("scroll", update, { passive: true });
    window.addEventListener("resize", update, { passive: true });

    const ro = new ResizeObserver(update);
    ro.observe(el);

    return () => {
      el.removeEventListener("scroll", update);
      window.removeEventListener("resize", update);
      ro.disconnect();
    };
  }, [scrollRef]);

  const handleThumbMouseDown = useCallback((e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    isDraggingThumb.current = true;
    dragStartX.current = e.clientX;
    const container = scrollRef.current;
    if (container) {
      dragStartScrollLeft.current = container.scrollLeft;
    }

    const handleMouseMove = (ev: MouseEvent) => {
      if (!isDraggingThumb.current) return;
      const container = scrollRef.current;
      if (!container) return;
      const maxScroll = container.scrollWidth - container.clientWidth;
      const trackWidth = container.clientWidth - 16;
      const dx = ev.clientX - dragStartX.current;
      const scrollDelta = (dx / (trackWidth * thumbRatio)) * maxScroll;
      container.scrollLeft = dragStartScrollLeft.current + scrollDelta;
    };

    const handleMouseUp = () => {
      isDraggingThumb.current = false;
      window.removeEventListener("mousemove", handleMouseMove);
      window.removeEventListener("mouseup", handleMouseUp);
    };

    window.addEventListener("mousemove", handleMouseMove);
    window.addEventListener("mouseup", handleMouseUp);
  }, [scrollRef, thumbRatio]);

  const handleTrackClick = useCallback((e: React.MouseEvent) => {
    if (isDraggingThumb.current) return;
    const container = scrollRef.current;
    if (!container) return;
    const trackEl = e.currentTarget as HTMLDivElement;
    const rect = trackEl.getBoundingClientRect();
    const clickRatio = (e.clientX - rect.left) / rect.width;
    const maxScroll = container.scrollWidth - container.clientWidth;
    container.scrollLeft = clickRatio * maxScroll;
  }, [scrollRef]);

  const findReplaceRows = useMemo(
    () =>
      flatRecords.map((entry) =>
        entry.type === "record" && entry.record
          ? { id: entry.record.id, data: entry.record.data }
          : null
      ),
    [flatRecords]
  );
  const findReplaceFieldKeys = useMemo(
    () => orderedVisibleFields.map((field) => field.key),
    [orderedVisibleFields]
  );

  // ── Group row indices (for skipping in keyboard nav) ─────────────────────
  const groupRowIndices = useMemo(() => {
    if (!groupedRecords) return new Set<number>();
    const indices = new Set<number>();
    let flatIndex = 0;
    for (const group of groupedRecords) {
      indices.add(flatIndex); // group header row
      flatIndex +=
        1 + (collapsedGroups.has(group.value) ? 0 : group.records.length);
    }
    return indices;
  }, [groupedRecords, collapsedGroups]);

  // ── Inline editing ─────────────────────────────────────────────────────
  const handleCommit = useCallback(
    async (recordId: string, fieldKey: string, value: unknown) => {
      const response = await fetch(
        `/api/data-tables/${tableId}/records/${recordId}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ fieldKey, value }),
        }
      );
      if (!response.ok) {
        throw new Error("保存失败");
      }
      // Use server-returned data to update all fields (including computed COUNT/LOOKUP)
      const updatedRecord = (await response.json()) as DataRecordItem | null;
      if (updatedRecord?.data) {
        for (const [key, val] of Object.entries(updatedRecord.data)) {
          onUpdateRecordField(recordId, key, val);
        }
      } else {
        onUpdateRecordField(recordId, fieldKey, value);
      }
    },
    [tableId, onUpdateRecordField]
  );

  const handleCommitWithUndo = useCallback(
    async (recordId: string, fieldKey: string, value: unknown) => {
      const record = records.find((r) => r.id === recordId);
      const oldValue = record?.data[fieldKey] ?? null;
      const field = orderedVisibleFields.find((f) => f.key === fieldKey);
      const label = field?.label ?? fieldKey;

      await undoManager.execute({
        type: "UPDATE_CELL",
        description: `编辑了${label}`,
        execute: () => handleCommit(recordId, fieldKey, value),
        undo: () => handleCommit(recordId, fieldKey, oldValue),
      });
    },
    [handleCommit, records, orderedVisibleFields, undoManager]
  );

  const { editingCell, startEditing, commitEdit, cancelEdit } =
    useInlineEdit({
      tableId,
      onCommit: handleCommitWithUndo,
      isCellLockedByOther,
      getLockOwner,
      acquireCellLock,
      releaseCellLock,
    });

  // Rich text popup editor state
  const [richEditCell, setRichEditCell] = useState<{
    recordId: string;
    fieldKey: string;
    value: unknown;
  } | null>(null);

  const handleRichEditChange = useCallback(
    (value: unknown) => {
      if (!richEditCell) return;
      void handleCommitWithUndo(richEditCell.recordId, richEditCell.fieldKey, value);
    },
    [richEditCell, handleCommitWithUndo]
  );

  const handleRichEditClose = useCallback(() => {
    if (richEditCell) {
      releaseCellLock?.(richEditCell.recordId, richEditCell.fieldKey);
    }
    setRichEditCell(null);
  }, [richEditCell, releaseCellLock]);

  // ── Undoable record operations ──────────────────────────────────────────
  const handleDeleteWithUndo = useCallback(
    async (recordId: string) => {
      const row = flatRecords.find((r) => r.record?.id === recordId);
      const record = row?.record;
      if (!record) return;
      if (!confirm("确定要删除这条记录吗？")) return;
      const recordData = { ...record.data };
      await undoManager.execute({
        type: "DELETE_RECORD",
        description: "删除记录",
        execute: async () => {
          const res = await fetch(`/api/data-tables/${tableId}/records/${recordId}`, {
            method: "DELETE",
          });
          if (!res.ok) throw new Error("删除失败");
          onRemoveRecord(recordId);
        },
        undo: async () => {
          const res = await fetch(`/api/data-tables/${tableId}/records`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ data: recordData }),
          });
          if (res.ok) {
            const restored = (await res.json()) as DataRecordItem;
            onAddRecord(restored);
          }
        },
      });
    },
    [flatRecords, undoManager, tableId, onRemoveRecord, onAddRecord]
  );

  // ── Undoable view config helpers ─────────────────────────────────────────
  const undoableSortChange = useCallback(
    (sort: SortConfig | null) => {
      const prev = [...sorts];
      undoManager.execute({
        type: "BATCH_UPDATE",
        description: "修改排序",
        execute: async () => { onSortChange(sort); },
        undo: async () => {
          for (const s of prev) onSortChange(s);
          sorts.filter((s) => !prev.some((p) => p.fieldKey === s.fieldKey))
            .forEach((s) => onSortClear(s.fieldKey));
        },
      });
    },
    [sorts, undoManager, onSortChange, onSortClear]
  );

  useEffect(() => {
    if (!onLockLost) return;
    return onLockLost((recordId, fieldKey) => {
      if (editingCell?.recordId === recordId && editingCell?.fieldKey === fieldKey) {
        cancelEdit();
        toast.warning("编辑锁已过期，请重新编辑");
      }
      if (richEditCell?.recordId === recordId && richEditCell?.fieldKey === fieldKey) {
        setRichEditCell(null);
        toast.warning("编辑锁已过期，请重新编辑");
      }
    });
  }, [onLockLost, editingCell, richEditCell, cancelEdit]);

  // ── Comment counts ──
  const [commentCounts, setCommentCounts] = useState<Record<string, number>>({});
  const [cellCommentCounts, setCellCommentCounts] = useState<Record<string, Record<string, number>>>({});
  const recordIdsKey = records.map((r) => r.id).join(",");
  useEffect(() => {
    if (!tableId || recordIdsKey.length === 0) return;
    const ids = recordIdsKey.split(",");
    fetch(`/api/data-tables/${tableId}/records/${ids[0]}/comments?ids=${ids.join(",")}`)
      .then((res) => (res.ok ? res.json() : {}))
      .then((data: Record<string, number>) => setCommentCounts(data))
      .catch(() => {});
    fetch(`/api/data-tables/${tableId}/records/${ids[0]}/comments?cellCounts=${ids.join(",")}`)
      .then((res) => (res.ok ? res.json() : {}))
      .then((data: Record<string, Record<string, number>>) => setCellCommentCounts(data))
      .catch(() => {});
  }, [tableId, recordIdsKey]);

  // ── Cell comment popover ──
  const [cellCommentTarget, setCellCommentTarget] = useState<{ recordId: string; fieldKey: string } | null>(null);
  const refreshCellCommentCounts = useCallback(() => {
    if (!tableId || records.length === 0) return;
    const ids = records.map((r) => r.id);
    fetch(`/api/data-tables/${tableId}/records/${ids[0]}/comments?cellCounts=${ids.join(",")}`)
      .then((res) => (res.ok ? res.json() : {}))
      .then((data: Record<string, Record<string, number>>) => setCellCommentCounts(data))
      .catch(() => {});
    fetch(`/api/data-tables/${tableId}/records/${ids[0]}/comments?ids=${ids.join(",")}`)
      .then((res) => (res.ok ? res.json() : {}))
      .then((data: Record<string, number>) => setCommentCounts(data))
      .catch(() => {});
  }, [tableId, records]);

  // ── Fill handle (drag-fill) ──────────────────────────────────────────────
  const [fillRange, setFillRange] = useState<{ startRow: number; startCol: number; endRow: number; endCol: number } | null>(null);
  const [fillMode, setFillMode] = useState<"increment" | "copy">("increment");
  const [fillComplete, setFillComplete] = useState<{
    range: { startRow: number; startCol: number; endRow: number; endCol: number };
    originalValue: unknown;
    fieldKey: string;
    fieldType: string;
    updates: Array<{ recordId: string; fieldKey: string; oldValue: unknown }>;
    anchorRect: { x: number; y: number };
  } | null>(null);

  const computeFillValue = useCallback((fieldType: string, originalValue: unknown, step: number, mode: "increment" | "copy"): unknown => {
    if (mode === "copy") return originalValue;
    if (fieldType === FieldType.NUMBER) {
      const num = Number(originalValue);
      return isNaN(num) ? originalValue : num + step;
    }
    if (fieldType === FieldType.DATE) {
      try {
        const d = new Date(originalValue as string);
        if (isNaN(d.getTime())) return originalValue;
        d.setDate(d.getDate() + step);
        return d.toISOString().slice(0, 10);
      } catch {
        return originalValue;
      }
    }
    return originalValue;
  }, []);

  const applyFill = useCallback(
    async (
      range: { startRow: number; startCol: number; endRow: number; endCol: number },
      originalValue: unknown,
      fieldType: string,
      mode: "increment" | "copy",
    ) => {
      const { startRow: sr, startCol: sc, endRow: er, endCol: ec } = range;
      const updates: Array<{ recordId: string; fieldKey: string; value: unknown; oldValue: unknown }> = [];
      const fields = orderedVisibleFields;

      for (let r = sr; r <= er; r++) {
        for (let c = sc; c <= ec; c++) {
          if (r === sr && c === sc) continue;
          const entry = flatRecords[r];
          if (entry?.type !== "record" || !entry.record) continue;
          const f = fields[c];
          if (!f || READONLY_FIELD_TYPES.includes(f.type)) continue;
          const step = r - sr + (c - sc);
          updates.push({
            recordId: entry.record.id,
            fieldKey: f.key,
            value: computeFillValue(f.type, originalValue, step, mode),
            oldValue: entry.record.data[f.key],
          });
        }
      }

      if (updates.length > 0) {
        await undoManager.execute({
          type: "FILL_CELLS",
          description: `填充了${updates.length}个单元格（${mode === "copy" ? "复制" : "递增"}）`,
          execute: async () => { await Promise.all(updates.map((u) => handleCommit(u.recordId, u.fieldKey, u.value))); },
          undo: async () => { await Promise.all(updates.map((u) => handleCommit(u.recordId, u.fieldKey, u.oldValue))); },
        });
      }
      return updates;
    },
    [flatRecords, orderedVisibleFields, computeFillValue, handleCommit, undoManager]
  );

  const handleFillStart = useCallback(
    (e: React.MouseEvent, record: DataRecordItem, field: DataFieldItem) => {
      e.preventDefault();
      e.stopPropagation();

      const startRow = stableActiveCell?.rowIndex ?? 0;
      const startCol = stableActiveCell?.colIndex ?? 0;
      const originalValue = record.data[field.key];
      const isCopyMode = e.ctrlKey || e.metaKey;
      const currentMode = isCopyMode ? "copy" : "increment";

      document.body.style.cursor = "crosshair";
      document.body.style.userSelect = "none";
      setFillComplete(null);

      const handleMouseMove = (moveEvent: MouseEvent) => {
        const el = document.elementFromPoint(moveEvent.clientX, moveEvent.clientY);
        const td = el?.closest("td[data-row][data-col]") as HTMLElement | null;
        if (!td) return;
        const targetRow = parseInt(td.getAttribute("data-row")!, 10);
        const targetCol = parseInt(td.getAttribute("data-col")!, 10);
        if (targetRow >= startRow && targetCol >= startCol) {
          setFillRange({ startRow, startCol, endRow: targetRow, endCol: targetCol });
        }
      };

      const handleMouseUp = async (_upEvent: MouseEvent) => {
        document.body.style.cursor = "";
        document.body.style.userSelect = "";
        document.removeEventListener("mousemove", handleMouseMove);
        document.removeEventListener("mouseup", handleMouseUp);

        setFillRange((currentRange) => {
          if (!currentRange) return null;

          const { startRow: sr, startCol: sc, endRow: er, endCol: ec } = currentRange;
          if (sr === er && sc === ec) return null;

          const updatesSnapshot: Array<{ recordId: string; fieldKey: string; oldValue: unknown }> = [];
          const fields = orderedVisibleFields;

          for (let r = sr; r <= er; r++) {
            for (let c = sc; c <= ec; c++) {
              if (r === sr && c === sc) continue;
              const entry = flatRecords[r];
              if (entry?.type !== "record" || !entry.record) continue;
              const f = fields[c];
              if (!f || READONLY_FIELD_TYPES.includes(f.type)) continue;
              updatesSnapshot.push({
                recordId: entry.record.id,
                fieldKey: f.key,
                oldValue: entry.record.data[f.key],
              });
            }
          }

          if (updatesSnapshot.length > 0) {
            setFillMode(currentMode);
            void applyFill(currentRange, originalValue, field.type, currentMode).then(() => {
              const anchorCell = document.querySelector(`td[data-row="${er}"][data-col="${ec}"]`);
              const rect = anchorCell?.getBoundingClientRect();
              if (rect) {
                setFillComplete({
                  range: currentRange,
                  originalValue,
                  fieldKey: field.key,
                  fieldType: field.type,
                  updates: updatesSnapshot,
                  anchorRect: { x: rect.right, y: rect.bottom },
                });
              }
            });
          }

          return null;
        });
      };

      document.addEventListener("mousemove", handleMouseMove);
      document.addEventListener("mouseup", handleMouseUp);
    },
    [stableActiveCell, flatRecords, orderedVisibleFields, applyFill]
  );

  // Toggle fill mode after completion
  const handleFillModeToggle = useCallback(async () => {
    if (!fillComplete) return;
    const newMode = fillMode === "copy" ? "increment" : "copy";
    setFillMode(newMode);
    // Undo previous fill, then apply with new mode
    await undoManager.undo();
    void applyFill(fillComplete.range, fillComplete.originalValue, fillComplete.fieldType, newMode);
  }, [fillComplete, fillMode, undoManager, applyFill]);

  // Dismiss fill complete popup on click outside
  useEffect(() => {
    if (!fillComplete) return;
    const handleClick = () => setFillComplete(null);
    const handleKeyDown = () => setFillComplete(null);
    document.addEventListener("click", handleClick);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("click", handleClick);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [fillComplete]);

  // ── Keyboard navigation ──────────────────────────────────────────────────
  const [selectionRange, setSelectionRangeState] = useState<CellRange | null>(null);
  const { handleKeyDown, setActiveCell: setActiveCellRef, setSelectionRange: setSelectionRangeRef } = useKeyboardNav({
    rowCount: flatRecords.length,
    colCount: orderedVisibleFields.length,
    editingCell,
    onMoveTo: (cell) => setActiveCellState(cell),
    onStartEdit: () => {
      if (!activeCell) return;
      const entry = flatRecords[activeCell.rowIndex];
      if (entry?.type !== "record" || !entry.record) return;
      const field = orderedVisibleFields[activeCell.colIndex];
      if (!field || field.type === FieldType.RELATION_SUBTABLE || field.type === FieldType.RICH_TEXT) return;
      if (field.type === FieldType.BOOLEAN) {
        const currentValue = entry.record.data[field.key];
        const newValue = !(!!currentValue && currentValue !== "false" && currentValue !== 0);
        void handleCommitWithUndo(entry.record.id, field.key, newValue);
      } else {
        startEditing(entry.record.id, field.key);
      }
    },
    onCancelEdit: () => cancelEdit(),
    onClearCell: () => {
      if (!activeCell) return;
      const entry = flatRecords[activeCell.rowIndex];
      if (entry?.type !== "record" || !entry.record) return;
      const field = orderedVisibleFields[activeCell.colIndex];
      if (field && field.type !== FieldType.RELATION_SUBTABLE && field.type !== FieldType.RICH_TEXT) {
        handleCommit(entry.record.id, field.key, null);
      }
    },
    onCopyCell: () => {
      if (!activeCell) return null;
      const entry = flatRecords[activeCell.rowIndex];
      if (entry?.type !== "record" || !entry.record) return null;
      const field = orderedVisibleFields[activeCell.colIndex];
      return field ? String(entry.record.data[field.key] ?? "") : null;
    },
    onPasteCell: (text: string) => {
      if (!activeCell) return;
      const entry = flatRecords[activeCell.rowIndex];
      if (entry?.type !== "record" || !entry.record) return;
      const field = orderedVisibleFields[activeCell.colIndex];
      if (!field) return;
      // Validate paste
      const parsed = parsePastedCellValue(field, text);
      if ("error" in parsed) {
        toast.error(parsed.error);
        return;
      }
      handleCommit(entry.record.id, field.key, parsed.value);
    },
    onCopyRange: (range: CellRange) => {
      const minRow = Math.min(range.startRow, range.endRow);
      const maxRow = Math.max(range.startRow, range.endRow);
      const minCol = Math.min(range.startCol, range.endCol);
      const maxCol = Math.max(range.startCol, range.endCol);
      const lines: string[] = [];
      for (let r = minRow; r <= maxRow; r++) {
        const entry = flatRecords[r];
        if (entry?.type !== "record" || !entry.record) { lines.push(""); continue; }
        const cells: string[] = [];
        for (let c = minCol; c <= maxCol; c++) {
          const field = orderedVisibleFields[c];
          cells.push(field ? String(entry.record.data[field.key] ?? "") : "");
        }
        lines.push(cells.join("\t"));
      }
      navigator.clipboard.writeText(lines.join("\n"));
    },
    onPasteRange: (text: string, startRow: number, startCol: number) => {
      const rows = text.split(/\r?\n/).filter(line => line.length > 0);
      const parsed = rows.map(row => row.split("\t"));
      for (let dr = 0; dr < parsed.length; dr++) {
        const targetRow = startRow + dr;
        const entry = flatRecords[targetRow];
        if (!entry || entry.type !== "record" || !entry.record) continue;
        for (let dc = 0; dc < parsed[dr].length; dc++) {
          const targetCol = startCol + dc;
          const field = orderedVisibleFields[targetCol];
          if (!field) continue;
          if (field.type === FieldType.RELATION_SUBTABLE || field.type === FieldType.AUTO_NUMBER || field.type === FieldType.SYSTEM_TIMESTAMP || field.type === FieldType.SYSTEM_USER || field.type === FieldType.FORMULA || field.type === FieldType.RICH_TEXT) continue;
          const rawValue = parsed[dr][dc];
          const value = field.type === FieldType.NUMBER ? Number(rawValue) : rawValue;
          if (field.type === FieldType.NUMBER && isNaN(value as number)) continue;
          handleCommit(entry.record.id, field.key, value);
        }
      }
    },
    onSelectionChange: (range: CellRange | null) => {
      setSelectionRangeState(range);
    },
    isGroupRow: (rowIndex: number) =>
      groupRowIndices.has(rowIndex),
    onUndo: () => void undoManager.undo(),
    onRedo: () => void undoManager.redo(),
    onEditNavigate: (direction) => {
      // Navigate synchronously — the cell editor's onCommit is already in flight
      if (!stableActiveCell) return;
      const { rowIndex, colIndex } = stableActiveCell;
      const maxRow = flatRecords.length - 1;
      const maxCol = orderedVisibleFields.length - 1;
      let nextRow = rowIndex;
      let nextCol = colIndex;

      if (direction === "right") {
        if (colIndex < maxCol) {
          nextCol = colIndex + 1;
        } else {
          let r = rowIndex + 1;
          while (r <= maxRow && groupRowIndices.has(r)) r++;
          if (r <= maxRow) { nextRow = r; nextCol = 0; }
        }
      } else if (direction === "left") {
        if (colIndex > 0) {
          nextCol = colIndex - 1;
        } else {
          let r = rowIndex - 1;
          while (r >= 0 && groupRowIndices.has(r)) r--;
          if (r >= 0) { nextRow = r; nextCol = maxCol; }
        }
      } else if (direction === "down") {
        let r = rowIndex + 1;
        while (r <= maxRow && groupRowIndices.has(r)) r++;
        if (r <= maxRow) nextRow = r;
      }

      if (nextRow !== rowIndex || nextCol !== colIndex) {
        setActiveCell({ rowIndex: nextRow, colIndex: nextCol });
        const entry = flatRecords[nextRow];
        if (entry?.type === "record" && entry.record) {
          const field = orderedVisibleFields[nextCol];
          if (field && field.type !== FieldType.RELATION_SUBTABLE
            && field.type !== FieldType.AUTO_NUMBER
            && field.type !== FieldType.SYSTEM_TIMESTAMP
            && field.type !== FieldType.SYSTEM_USER
            && field.type !== FieldType.FORMULA
            && field.type !== FieldType.BOOLEAN) {
            startEditing(entry.record.id, field.key);
          }
        }
      }
    },
    onExpandRecord: () => {
      if (!stableActiveCell) return;
      const entry = flatRecords[stableActiveCell.rowIndex];
      if (entry?.type === "record" && entry.record && onOpenDetail) {
        onOpenDetail(entry.record.id);
      }
    },
    onInsertNowDate: () => {
      if (!stableActiveCell) return;
      const entry = flatRecords[stableActiveCell.rowIndex];
      if (entry?.type !== "record" || !entry.record) return;
      const field = orderedVisibleFields[stableActiveCell.colIndex];
      if (!field) return;
      if (field.type === FieldType.DATE || field.type === FieldType.TEXT) {
        // 使用本地日期（UTC+8 下 toISOString 会得到昨天）
        const now = new Date();
        const pad = (n: number) => String(n).padStart(2, "0");
        const localDate = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
        void handleCommitWithUndo(entry.record.id, field.key, localDate);
      }
    },
    onInsertRowBelow: () => {
      if (!isAdmin || !stableActiveCell) return;
      void handleInsertRowBelow(stableActiveCell.rowIndex);
    },
    onCutCell: () => {
      if (!stableActiveCell) return null;
      const entry = flatRecords[stableActiveCell.rowIndex];
      if (entry?.type !== "record" || !entry.record) return null;
      const field = orderedVisibleFields[stableActiveCell.colIndex];
      if (!field) return null;
      const value = entry.record.data[field.key];
      // Clear the cell after copying
      handleCommit(entry.record.id, field.key, null);
      return String(value ?? "");
    },
    onDuplicateRow: () => {
      if (!isAdmin || !stableActiveCell) return;
      const entry = flatRecords[stableActiveCell.rowIndex];
      if (entry?.type !== "record" || !entry.record) return;
      void handleDuplicateRow(entry.record);
    },
    onFindBar: () => setFindBarOpen(true),
  });

  // Wrapper that syncs both ref and state
  const cursorTimerRef = useRef<ReturnType<typeof setTimeout>>(undefined);
  const setActiveCell = useCallback(
    (cell: ActiveCell | null) => {
      setActiveCellRef(cell);
      setActiveCellState(cell);
      if (broadcastCursor && cell) {
        clearTimeout(cursorTimerRef.current);
        cursorTimerRef.current = setTimeout(() => {
          const field = orderedVisibleFields[cell.colIndex];
          const rec = flatRecords[cell.rowIndex]?.record;
          if (field && rec) broadcastCursor(rec.id, field.key);
        }, 500);
      }
    },
    [setActiveCellRef, broadcastCursor, orderedVisibleFields, flatRecords]
  );

  // ── Quick add row ────────────────────────────────────────────────────────
  const handleQuickAddRow = async () => {
    try {
      const res = await fetch(`/api/data-tables/${tableId}/records`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ data: {}, skipRequiredValidation: true }),
      });
      if (!res.ok) {
        toast.error("新建行失败");
        return;
      }
      const record = (await res.json()) as DataRecordItem;
      await undoManager.execute({
        type: "ADD_RECORD",
        description: "新建记录",
        execute: async () => { onAddRecord(record); },
        undo: async () => {
          await fetch(`/api/data-tables/${tableId}/records/${record.id}`, { method: "DELETE" });
          onRemoveRecord(record.id);
        },
      });
      // Move activeCell to new row, start editing first editable field
      const newRowIndex = flatRecords.length;
      const firstEditableField = orderedVisibleFields.find(
        (f) => f.type !== FieldType.RELATION_SUBTABLE
          && f.type !== FieldType.AUTO_NUMBER
          && f.type !== FieldType.SYSTEM_TIMESTAMP
          && f.type !== FieldType.SYSTEM_USER
          && f.type !== FieldType.FORMULA
          && f.type !== FieldType.BOOLEAN
      );
      if (firstEditableField) {
        const colIndex = orderedVisibleFields.indexOf(firstEditableField);
        setTimeout(() => {
          setActiveCell({ rowIndex: newRowIndex, colIndex });
          startEditing(record.id, firstEditableField.key);
        }, 0);
      }
    } catch {
      toast.error("新建行失败");
    }
  };

  // Insert a new row below the given row index and start editing
  const handleInsertRowBelow = async (_currentRowIndex: number) => {
    try {
      const res = await fetch(`/api/data-tables/${tableId}/records`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ data: {}, skipRequiredValidation: true }),
      });
      if (!res.ok) {
        toast.error("插入行失败");
        return;
      }
      const record = (await res.json()) as DataRecordItem;
      await undoManager.execute({
        type: "ADD_RECORD",
        description: "插入记录",
        execute: async () => { onAddRecord(record); },
        undo: async () => {
          await fetch(`/api/data-tables/${tableId}/records/${record.id}`, { method: "DELETE" });
          onRemoveRecord(record.id);
        },
      });
      // New record is appended to the end; move active cell to it
      const newRowIndex = flatRecords.length;
      const firstEditableField = orderedVisibleFields.find(
        (f) => f.type !== FieldType.RELATION_SUBTABLE
          && f.type !== FieldType.AUTO_NUMBER
          && f.type !== FieldType.SYSTEM_TIMESTAMP
          && f.type !== FieldType.SYSTEM_USER
          && f.type !== FieldType.FORMULA
          && f.type !== FieldType.BOOLEAN
      );
      if (firstEditableField) {
        const colIndex = orderedVisibleFields.indexOf(firstEditableField);
        setTimeout(() => {
          setActiveCell({ rowIndex: newRowIndex, colIndex });
          startEditing(record.id, firstEditableField.key);
        }, 0);
      }
    } catch {
      toast.error("插入行失败");
    }
  };

  // Duplicate a row: copy all editable fields into a new row below
  const handleDuplicateRow = async (sourceRecord: DataRecordItem) => {
    const readOnlyTypes: Set<FieldType> = new Set([
      FieldType.RELATION_SUBTABLE, FieldType.AUTO_NUMBER,
      FieldType.SYSTEM_TIMESTAMP, FieldType.SYSTEM_USER, FieldType.FORMULA,
      FieldType.ROLLUP,
    ]);
    const data: Record<string, unknown> = {};
    for (const field of orderedVisibleFields) {
      if (readOnlyTypes.has(field.type)) continue;
      data[field.key] = sourceRecord.data[field.key];
    }
    try {
      const res = await fetch(`/api/data-tables/${tableId}/records`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ data }),
      });
      if (!res.ok) {
        toast.error("复制行失败");
        return;
      }
      const record = (await res.json()) as DataRecordItem;
      await undoManager.execute({
        type: "ADD_RECORD",
        description: "复制记录",
        execute: async () => { onAddRecord(record); },
        undo: async () => {
          await fetch(`/api/data-tables/${tableId}/records/${record.id}`, { method: "DELETE" });
          onRemoveRecord(record.id);
        },
      });
      const newRowIndex = flatRecords.length;
      const firstEditableField = orderedVisibleFields.find(
        (f) => f.type !== FieldType.RELATION_SUBTABLE
          && f.type !== FieldType.AUTO_NUMBER
          && f.type !== FieldType.SYSTEM_TIMESTAMP
          && f.type !== FieldType.SYSTEM_USER
          && f.type !== FieldType.FORMULA
          && f.type !== FieldType.BOOLEAN
      );
      if (firstEditableField) {
        const colIndex = orderedVisibleFields.indexOf(firstEditableField);
        setTimeout(() => {
          setActiveCell({ rowIndex: newRowIndex, colIndex });
          startEditing(record.id, firstEditableField.key);
        }, 0);
      }
      toast.success("已复制行");
    } catch {
      toast.error("复制行失败");
    }
  };

  // Auto-scroll on stableActiveCell change
  useEffect(() => {
    if (!stableActiveCell || !tableRef.current) return;
    const el = tableRef.current.querySelector(
      `[data-row="${stableActiveCell.rowIndex}"][data-col="${stableActiveCell.colIndex}"]`
    ) as HTMLElement | null;
    el?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [stableActiveCell]);

  // Click handler to set activeCell + boolean toggle
  const handleCellClick = useCallback(
    (rowIndex: number, colIndex: number, e: React.MouseEvent) => {
      const target = e.target as HTMLElement;
      if (target.closest('button, [role="checkbox"], input, select')) return;

      if (e.shiftKey && stableActiveCell) {
        // Shift+click: extend selection
        e.preventDefault();
        const range: CellRange = {
          startRow: stableActiveCell.rowIndex,
          startCol: stableActiveCell.colIndex,
          endRow: rowIndex,
          endCol: colIndex,
        };
        setSelectionRangeRef(range);
        setSelectionRangeState(range);
      } else {
        setActiveCell({ rowIndex, colIndex });
        setSelectionRangeRef(null);
        setSelectionRangeState(null);
      }
      tableRef.current?.focus();

      // Boolean toggle on single click (only without Shift)
      if (!e.shiftKey) {
        const entry = flatRecords[rowIndex];
        if (entry?.type === "record" && entry.record) {
          const field = orderedVisibleFields[colIndex];
          if (field?.type === FieldType.BOOLEAN) {
            const currentValue = entry.record.data[field.key];
            const newValue = !(!!currentValue && currentValue !== "false" && currentValue !== 0);
            void handleCommitWithUndo(entry.record.id, field.key, newValue);
          }
        }
      }
    },
    [setActiveCell, setSelectionRangeRef, stableActiveCell, flatRecords, orderedVisibleFields, handleCommitWithUndo]
  );

  // ── Editor rendering ────────────────────────────────────────────────────
  const renderEditor = (field: DataFieldItem, record: DataRecordItem) => {
      const originalValue = record.data[field.key];

      switch (field.type) {
        case FieldType.TEXT:
          return (
            <TextCellEditor
              initialValue={String(originalValue ?? "")}
              onCommit={(draft) => void commitEdit(draft)}
              onCancel={cancelEdit}
            />
          );
        case FieldType.NUMBER:
          return (
            <NumberCellEditor
              initialValue={String(originalValue ?? "")}
              onCommit={(draft) => void commitEdit(draft)}
              onCancel={cancelEdit}
            />
          );
        case FieldType.DATE:
          return (
            <DateCellEditor
              initialValue={String(originalValue ?? "")}
              onCommit={(draft) => void commitEdit(draft)}
              onCancel={cancelEdit}
            />
          );
        case FieldType.EMAIL:
          return (
            <EmailCellEditor
              initialValue={String(originalValue ?? "")}
              onCommit={(draft) => void commitEdit(draft)}
              onCancel={cancelEdit}
            />
          );
        case FieldType.PHONE:
          return (
            <PhoneCellEditor
              initialValue={String(originalValue ?? "")}
              onCommit={(draft) => void commitEdit(draft)}
              onCancel={cancelEdit}
            />
          );
        case FieldType.FILE:
          return (
            <FileCellEditor
              initialValue={String(originalValue ?? "")}
              onCommit={(draft) => void commitEdit(draft)}
              onCancel={cancelEdit}
            />
          );
        case FieldType.SELECT:
          return (
            <SelectCellEditor
              value={String(originalValue ?? "")}
              options={parseSelectOptions(field.options)}
              onCommit={(v) => void commitEdit(v)}
              onCancel={cancelEdit}
            />
          );
        case FieldType.MULTISELECT: {
          const arrValue = Array.isArray(originalValue)
            ? (originalValue as string[])
            : [];
          return (
            <MultiselectCellEditor
              value={arrValue}
              options={parseSelectOptions(field.options)}
              onCommit={(v) => void commitEdit(v)}
              onCancel={cancelEdit}
            />
          );
        }
        case FieldType.RELATION: {
          const isMulti = field.relationCardinality === "MULTIPLE";
          if (isMulti) {
            const multiValue = Array.isArray(originalValue)
              ? originalValue as Array<{ id: string; display?: string }>
              : originalValue && typeof originalValue === "object"
                ? [originalValue as { id: string; display?: string }]
                : [];
            return (
              <RelationCellEditor
                value={multiValue}
                onCommit={async (v) => {
                  if (!v) {
                    await commitEdit(null);
                    onUpdateRecordField(record.id, field.key, null);
                  } else if (Array.isArray(v)) {
                    const apiValue = v.map((item) => item.id);
                    await commitEdit(apiValue);
                    onUpdateRecordField(record.id, field.key, v);
                  } else {
                    const apiValue = (v as { id: string }).id;
                    await commitEdit(apiValue);
                    onUpdateRecordField(record.id, field.key, v as { id: string; display: string });
                  }
                }}
                onCancel={cancelEdit}
                relationTableId={field.relationTo}
                displayField={field.displayField}
                multiSelect
              />
            );
          }
          const relValue = originalValue as { id?: string; display?: string } | string | null;
          const relId = relValue && typeof relValue === "object" ? relValue.id ?? null : typeof relValue === "string" ? relValue : null;
          return (
            <RelationCellEditor
              value={relId}
              onCommit={async (v) => {
                const apiValue = v && typeof v === "object" && !Array.isArray(v) ? v.id : v;
                await commitEdit(apiValue);
                if (v && typeof v === "object" && !Array.isArray(v)) {
                  onUpdateRecordField(record.id, field.key, v);
                }
              }}
              onCancel={cancelEdit}
              relationTableId={field.relationTo}
              displayField={field.displayField}
              onOpenRecord={onOpenDetail}
            />
          );
        }
        case FieldType.RELATION_SUBTABLE:
          // Not editable inline
          return null;
        case FieldType.URL:
          return (
            <UrlCellEditor
              initialValue={String(originalValue ?? "")}
              onCommit={(v) => void commitEdit(v)}
              onCancel={cancelEdit}
            />
          );
        case FieldType.BOOLEAN:
          return (
            <BooleanCellEditor
              initialValue={!!originalValue && originalValue !== "false" && originalValue !== 0}
              onCommit={(v) => void commitEdit(v)}
            />
          );
        case FieldType.AUTO_NUMBER:
        case FieldType.SYSTEM_TIMESTAMP:
        case FieldType.SYSTEM_USER:
        case FieldType.FORMULA:
          return null;
        case FieldType.RATING:
          return (
            <RatingCellEditor
              initialValue={originalValue != null ? Number(originalValue) : null}
              maxStars={(parseFieldOptions(field.options) as Record<string, unknown>)?.ratingMax as number ?? 5}
              allowHalf={(parseFieldOptions(field.options) as Record<string, unknown>)?.ratingAllowHalf as boolean ?? false}
              onCommit={(v) => void commitEdit(v)}
              onCancel={cancelEdit}
            />
          );
        case FieldType.CURRENCY: {
          const code = (parseFieldOptions(field.options) as Record<string, unknown>)?.currencyCode as string ?? "CNY";
          return (
            <CurrencyCellEditor
              initialValue={String(originalValue ?? "")}
              currencySymbol={code}
              decimals={(parseFieldOptions(field.options) as Record<string, unknown>)?.currencyDecimals as number ?? 2}
              onCommit={(v) => void commitEdit(v)}
              onCancel={cancelEdit}
            />
          );
        }
        case FieldType.PERCENTAGE:
          return (
            <PercentageCellEditor
              initialValue={String(originalValue ?? "")}
              decimals={(parseFieldOptions(field.options) as Record<string, unknown>)?.percentageDecimals as number ?? 0}
              onCommit={(v) => void commitEdit(v)}
              onCancel={cancelEdit}
            />
          );
        case FieldType.DURATION:
          return (
            <DurationCellEditor
              initialValue={String(originalValue ?? "")}
              format={(parseFieldOptions(field.options) as Record<string, unknown>)?.durationFormat as string ?? "hh:mm"}
              onCommit={(v) => void commitEdit(v)}
              onCancel={cancelEdit}
            />
          );
        default:
          return null;
      }
  };

  // ── Cell rendering ──────────────────────────────────────────────────────
  const renderCell = (field: DataFieldItem, record: DataRecordItem) => {
      const isEditing =
        editingCell?.recordId === record.id &&
        editingCell?.fieldKey === field.key;

      // RELATION_SUBTABLE does not support inline editing
      if (isEditing) {
        return renderEditor(field, record);
      }

      if (field.type === FieldType.RICH_TEXT) {
        return (
          <div
            className="cursor-pointer w-full h-full"
            onClick={(e) => {
              e.stopPropagation();
              if (isCellLockedByOther?.(record.id, field.key)) {
                const owner = getLockOwner?.(record.id, field.key);
                toast.error(`该单元格正在被 ${owner?.userName ?? "其他用户"} 编辑`);
                return;
              }
              if (acquireCellLock) {
                acquireCellLock(record.id, field.key).then((result) => {
                  if (!result.acquired) {
                    toast.error(`该单元格正在被 ${result.lockedBy?.userName ?? "其他用户"} 编辑`);
                    return;
                  }
                  setRichEditCell({ recordId: record.id, fieldKey: field.key, value: record.data[field.key] });
                });
              } else {
                setRichEditCell({ recordId: record.id, fieldKey: field.key, value: record.data[field.key] });
              }
            }}
          >
            <RichTextPreview value={record.data[field.key]} />
          </div>
        );
      }

      return (
        <span className="block px-1 truncate">
          {formatCellValue(field, record.data[field.key])}
        </span>
      );
  };

  // ── Per-record cell-level conditional format map ────────────────────────
  const cellRuleMapByRecord = useMemo(() => {
    if (!conditionalFormatRules || conditionalFormatRules.length === 0) return {};
    const outerMap: Record<string, Record<string, React.CSSProperties>> = {};
    for (const record of records) {
      const innerMap: Record<string, React.CSSProperties> = {};
      for (const rule of conditionalFormatRules) {
        if (rule.scope !== "cell") continue;
        const val = record.data[rule.condition.fieldKey];
        let match = false;
        switch (rule.condition.op) {
          case "eq": match = String(val ?? "") === String(rule.condition.value); break;
          case "ne": match = String(val ?? "") !== String(rule.condition.value); break;
          case "contains": match = String(val ?? "").includes(String(rule.condition.value)); break;
          case "notcontains": match = !String(val ?? "").includes(String(rule.condition.value)); break;
          case "startswith": match = String(val ?? "").startsWith(String(rule.condition.value)); break;
          case "endswith": match = String(val ?? "").endsWith(String(rule.condition.value)); break;
          case "isempty": match = val === undefined || val === null || val === ""; break;
          case "isnotempty": match = val !== undefined && val !== null && val !== ""; break;
          case "gt": match = Number(val) > Number(rule.condition.value); break;
          case "lt": match = Number(val) < Number(rule.condition.value); break;
          case "gte": match = Number(val) >= Number(rule.condition.value); break;
          case "lte": match = Number(val) <= Number(rule.condition.value); break;
        }
        if (match) {
          const style: React.CSSProperties = { backgroundColor: rule.backgroundColor };
          if (rule.textColor) style.color = rule.textColor;
          innerMap[rule.condition.fieldKey] = style;
          break;
        }
      }
      if (Object.keys(innerMap).length > 0) {
        outerMap[record.id] = innerMap;
      }
    }
    return outerMap;
  }, [records, conditionalFormatRules]);

  // ── Record row rendering ────────────────────────────────────────────────
  const renderRecordRow = (record: DataRecordItem, index: number, flatRowIndex: number) => {
      const rowStyle = recordStyles[record.id];
      const rhClasses = rowHeightConfig;
      const controlCellStyle: React.CSSProperties = { height: rhClasses.height };
      const actionButtonSize = rhClasses.height <= 32 ? "icon-xs" : "sm";
      const cellRuleMap = cellRuleMapByRecord[record.id] ?? {};
      const isSelected = selectedIdsSet.has(record.id);
      const rowNumber = rowNumberById.get(record.id) ?? index + 1;
      const handleButtonClassName =
        rhClasses.height <= 24
          ? "flex h-5 w-4 items-center justify-center rounded-sm text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
          : "flex h-6 w-5 items-center justify-center rounded-sm text-muted-foreground transition-colors hover:bg-muted hover:text-foreground";
      const detailButtonClassName = rhClasses.height <= 24 ? "h-5 w-5" : "h-6 w-6";

      const renderRowContent = (dragHandleRef?: (element: Element | null) => void) => (
        <>
          <td
            style={controlCellStyle}
            className="sticky left-0 z-[5] isolate border-r bg-background px-2"
            onContextMenu={(e) => captureRowHeader(e, record.id, flatRowIndex)}
          >
            <div className="relative flex h-full items-center justify-center">
              <span
                className={cn(
                  "pointer-events-none text-xs font-medium text-muted-foreground transition-opacity duration-150",
                  isSelected ? "opacity-0" : "opacity-100 group-hover/row:opacity-0"
                )}
              >
                {rowNumber}
              </span>
              <div
                className={cn(
                  "absolute inset-0 flex items-center justify-center gap-1 px-2 transition-opacity duration-150",
                  isSelected
                    ? "opacity-100"
                    : "opacity-0 group-hover/row:opacity-100 focus-within:opacity-100"
                )}
              >
                <button
                  type="button"
                  ref={canDragSort ? dragHandleRef : undefined}
                  className={cn(
                    handleButtonClassName,
                    canDragSort ? "cursor-grab active:cursor-grabbing" : "cursor-not-allowed opacity-50 hover:bg-transparent hover:text-muted-foreground"
                  )}
                  title={dragSortState.title}
                  aria-label={dragSortState.title}
                  aria-disabled={!canDragSort}
                  tabIndex={canDragSort ? 0 : -1}
                  onClick={(event) => event.stopPropagation()}
                >
                  <GripVertical className="h-3.5 w-3.5" />
                </button>
                <div
                  className="flex items-center justify-center"
                  onClick={(event) => event.stopPropagation()}
                >
                  <Checkbox
                    checked={isSelected}
                    onCheckedChange={() => toggleRow(record.id)}
                  />
                </div>
                {onOpenDetail && (
                  <Button
                    variant="ghost"
                    size="icon-xs"
                    className={detailButtonClassName}
                    onClick={(event) => {
                      event.stopPropagation();
                      onOpenDetail(record.id);
                    }}
                    title="查看详情"
                  >
                    <Expand className="h-3 w-3" />
                  </Button>
                )}
              </div>
            </div>
          </td>
          {orderedVisibleFields.map((field, fieldIndex) => {
            const frozenTdStyle = getFrozenStyle(fieldIndex, frozenFieldCountValue, orderedVisibleFields, columnWidths);
            const isActive =
              stableActiveCell?.rowIndex === flatRowIndex &&
              stableActiveCell?.colIndex === fieldIndex;
            const isInRange = selectionRange &&
              flatRowIndex >= Math.min(selectionRange.startRow, selectionRange.endRow) &&
              flatRowIndex <= Math.max(selectionRange.startRow, selectionRange.endRow) &&
              fieldIndex >= Math.min(selectionRange.startCol, selectionRange.endCol) &&
              fieldIndex <= Math.max(selectionRange.startCol, selectionRange.endCol);
            const isFillTarget = fillRange &&
              !isActive &&
              flatRowIndex >= fillRange.startRow &&
              flatRowIndex <= fillRange.endRow &&
              fieldIndex >= fillRange.startCol &&
              fieldIndex <= fillRange.endCol;
            const cellStyle = cellRuleMap[field.key];
            const isEditing =
              editingCell?.recordId === record.id &&
              editingCell?.fieldKey === field.key;
            const lockKey = `${record.id}:${field.key}`;
            const lockInfo = cellLocks?.get(lockKey);
            const isLockedByOther = !!lockInfo;
            const mergedStyle: React.CSSProperties = {
              ...(frozenTdStyle ?? {}),
              ...(cellStyle ?? {}),
              height: rhClasses.height,
            };
            return (
              <td
                key={field.id}
                data-row={flatRowIndex}
                data-col={fieldIndex}
                style={Object.keys(mergedStyle).length > 0 ? mergedStyle : undefined}
                className={cn(
                  "align-middle border-r border-neutral-400", rhClasses.td,
                  !(isEditing && field.type === FieldType.RELATION) && "overflow-hidden",
                  rowHeightConfig.height < 56 && "whitespace-nowrap",
                  rhClasses.text,
                  frozenTdStyle && "bg-background isolate",
                  frozenFieldCountValue > 0 &&
                    fieldIndex === frozenFieldCountValue - 1 &&
                    "frozen-last-col relative",
                  isActive && "outline outline-2 outline-primary outline-offset-[-2px] relative",
                  isInRange && !isActive && "bg-primary/20 outline outline-1 outline-offset-[-1px] outline-primary/40",
                  isFillTarget && "bg-primary/15",
                  isLockedByOther && "bg-amber-500/10"
                )}
                onClick={(e) => handleCellClick(flatRowIndex, fieldIndex, e)}
                onDoubleClick={() => {
                  const canEdit = field.type !== FieldType.RELATION_SUBTABLE
                    && field.type !== FieldType.AUTO_NUMBER
                    && field.type !== FieldType.SYSTEM_TIMESTAMP
                    && field.type !== FieldType.SYSTEM_USER
                    && field.type !== FieldType.FORMULA
                    && field.type !== FieldType.BOOLEAN
                    && field.type !== FieldType.COUNT
                    && field.type !== FieldType.RICH_TEXT;
                  if (canEdit) {
                    startEditing(record.id, field.key);
                  }
                }}
                onContextMenu={(e) => captureCell(e, record.id, field.key, flatRowIndex, fieldIndex)}
              >
                {isLockedByOther && lockInfo ? (
                  <div className="flex items-center gap-1 text-xs text-amber-600 dark:text-amber-400">
                    <div
                      className="size-4 rounded-full flex items-center justify-center text-white text-[10px] font-medium shrink-0"
                      style={{ backgroundColor: lockInfo.color }}
                      title={lockInfo.lockedByName}
                    >
                      {lockInfo.lockedByName.charAt(0).toUpperCase()}
                    </div>
                    <span className="truncate">{lockInfo.lockedByName} 编辑中</span>
                  </div>
                ) : (
                  renderCell(field, record)
                )}
                {isActive && !READONLY_FIELD_TYPES.includes(field.type) && !editingCell && (
                  <div
                    className="absolute bottom-0 right-0 w-2 h-2 bg-primary cursor-crosshair z-10"
                    onMouseDown={(e) => handleFillStart(e, record, field)}
                  />
                )}
                {cellCommentCounts[record.id]?.[field.key] > 0 && (
                  <div
                    className="absolute top-0 right-0 z-20 cursor-pointer"
                    title={`${cellCommentCounts[record.id][field.key]} 条评论`}
                    onClick={(e) => {
                      e.stopPropagation();
                      setCellCommentTarget({ recordId: record.id, fieldKey: field.key });
                    }}
                  >
                    <div className="bg-amber-400 text-white text-[8px] leading-none rounded-bl-md rounded-tr-md px-1 py-0.5 font-medium">
                      {cellCommentCounts[record.id][field.key]}
                    </div>
                  </div>
                )}
                {(() => {
                  const cursorsOnCell: { userName: string; color: string }[] = [];
                  if (cursorPositions) {
                    for (const [, pos] of cursorPositions) {
                      if (pos.recordId === record.id && pos.fieldKey === field.key) {
                        cursorsOnCell.push({ userName: pos.userName, color: pos.color });
                      }
                    }
                  }
                  return cursorsOnCell.map((c, i) => (
                    <div
                      key={i}
                      className="absolute top-0 left-0 w-3 h-3 rounded-full z-20 border border-white"
                      style={{ backgroundColor: c.color, marginLeft: i * 6 }}
                      title={c.userName}
                    />
                  ));
                })()}
              </td>
            );
          })}
          <td
            style={controlCellStyle}
            className={cn("align-middle whitespace-nowrap [&:has([role=checkbox])]:pr-0", rhClasses.actionTd)}
          >
            <div className="flex items-center gap-1 overflow-hidden">
              {commentCounts[record.id] > 0 && (
                <span
                  className="inline-flex items-center gap-0.5 text-xs leading-none text-muted-foreground cursor-pointer hover:text-primary"
                  title={`${commentCounts[record.id]} 条未解决评论`}
                  onClick={() => onOpenDetail?.(record.id)}
                >
                  <MessageSquare className="h-3 w-3" />
                  {commentCounts[record.id]}
                </span>
              )}
              {isAdmin && (
                <Button
                  variant="ghost"
                  size={actionButtonSize}
                  className="text-red-600"
                  onClick={() => void handleDeleteWithUndo(record.id)}
                  disabled={deletingIds.has(record.id)}
                  aria-label="删除此行"
                  title="删除此行"
                >
                  {deletingIds.has(record.id) ? (
                    <Loader2 className="h-3 w-3 animate-spin" />
                  ) : (
                    <Trash2 className="h-3 w-3" />
                  )}
                </Button>
              )}
            </div>
          </td>
        </>
      );

      if (canDragSort) {
        return (
          <DragHandleRow key={record.id} record={record} index={index} style={rowStyle} height={rhClasses.height}>
            {(dragHandleRef) => renderRowContent(dragHandleRef)}
          </DragHandleRow>
        );
      }

      return (
        <tr
          key={record.id}
          className="group/row border-b transition-colors hover:bg-primary/8 data-[state=selected]:bg-muted"
          style={{ ...(rowStyle ?? {}), height: rhClasses.height }}
        >
          {renderRowContent()}
        </tr>
      );
  };

  // ── Column count ────────────────────────────────────────────────────────
  const colCount = orderedVisibleFields.length + 2;

  // ── Render ──────────────────────────────────────────────────────────────
  return (
    <div className="rounded-md border flex-1 min-h-0 flex flex-col overflow-hidden gap-0">
      {selectedIdsSet.size > 0 && (
        <div className="flex items-center gap-2">
          <BatchActionBar
            selectedCount={selectedIdsSet.size}
            onBatchDelete={() => setBatchDeleteOpen(true)}
            onBatchEdit={() => setBatchEditOpen(true)}
            onClearSelection={() => setSelectedIdsSet(new Set())}
          />
          <Button
            variant="ghost"
            size="sm"
            className="h-7 text-xs gap-1"
            onClick={() => {
              const params = new URLSearchParams();
              for (const id of selectedIdsSet) {
                params.append("selectedId", id);
              }
              window.location.href = `/api/data-tables/${tableId}/export?${params.toString()}`;
            }}
          >
            <Download className="h-3 w-3" />
            导出选中
          </Button>
        </div>
      )}
      <BatchEditDialog
        open={batchEditOpen}
        onOpenChange={setBatchEditOpen}
        fields={orderedVisibleFields}
        onApply={handleBatchEdit}
      />
      <AlertDialog open={batchDeleteOpen} onOpenChange={setBatchDeleteOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>确认删除</AlertDialogTitle>
            <AlertDialogDescription>
              确定要删除选中的 {selectedIdsSet.size} 条记录吗？删除后无法恢复。
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>取消</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => void handleBatchDelete()}
            >
              删除
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <CellContextMenu
        context={context}
        fields={orderedVisibleFields}
        records={records}
        isAdmin={isAdmin}
        groupBy={groupBy}
        frozenCount={frozenFieldCountValue}
        onEditCell={(recordId, fieldKey) => startEditing(recordId, fieldKey)}
        onCopyCellValue={(recordId, fieldKey) => {
          const record = records.find((r) => r.id === recordId);
          if (record) {
            navigator.clipboard.writeText(String(record.data[fieldKey] ?? ""));
            toast.success("已复制");
          }
        }}
        onPasteCellValue={(recordId, fieldKey) => {
          const field = orderedVisibleFields.find((f) => f.key === fieldKey);
          if (!field || READONLY_FIELD_TYPES.includes(field.type)) return;
          navigator.clipboard.readText().then((text) => {
            if (!text) return;
            const parsed = parsePastedCellValue(field, text);
            if ("error" in parsed) {
              toast.error(parsed.error);
              return;
            }
            void handleCommitWithUndo(recordId, fieldKey, parsed.value).catch(() => {
              toast.error("粘贴失败，请重试");
            });
          }).catch(() => toast.error("无法读取剪贴板"));
        }}
        onClearCell={(recordId, fieldKey) => {
          const field = orderedVisibleFields.find((f) => f.key === fieldKey);
          if (!field || READONLY_FIELD_TYPES.includes(field.type)) return;
          void handleCommitWithUndo(recordId, fieldKey, null).catch(() => {
            toast.error("清空失败，请重试");
          });
        }}
        onFillDown={(recordId, fieldKey) => {
          const field = orderedVisibleFields.find((f) => f.key === fieldKey);
          if (!field || READONLY_FIELD_TYPES.includes(field.type)) return;
          const record = records.find((r) => r.id === recordId);
          if (!record) return;
          const value = record.data[fieldKey];
          const startIdx = records.findIndex((r) => r.id === recordId);
          const updates = records
            .slice(startIdx + 1)
            .map((r) => ({
              recordId: r.id,
              fieldKey,
              value,
              oldValue: r.data[fieldKey],
            }));
          if (updates.length === 0) return;
          void undoManager
            .execute({
              type: "FILL_CELLS",
              description: `向下填充${updates.length}个单元格`,
              execute: async () => {
                const results = await Promise.allSettled(
                  updates.map((u) => handleCommit(u.recordId, u.fieldKey, u.value))
                );
                const failedCount = results.filter((r) => r.status === "rejected").length;
                if (failedCount > 0) {
                  throw new Error(`${failedCount} 条更新失败`);
                }
              },
              undo: async () => {
                await Promise.all(
                  updates.map((u) => handleCommit(u.recordId, u.fieldKey, u.oldValue))
                );
              },
            })
            .catch((error) => {
              toast.error(error instanceof Error ? error.message : "向下填充失败");
            });
        }}
        onInsertRow={handleInsertRow}
        onDeleteRecord={(recordId) => void handleDeleteWithUndo(recordId)}
        onDuplicateRecord={handleDuplicateRecord}
        onFilterByCell={(fieldKey, value) => {
          const newFilter: FilterCondition = { fieldKey, op: "eq", value };
          onFilterChange(newFilter, fieldKey);
        }}
        onSortColumn={(fieldKey, order) => onSortChange({ fieldKey, order })}
        onGroupByField={(fieldKey) => onGroupByChange(fieldKey)}
        onToggleFreeze={(colIndex, frozenCount) => {
          const newCount = colIndex < frozenCount ? colIndex : colIndex + 1;
          onFrozenFieldCountChange?.(newCount);
        }}
        onHideColumn={(fieldKey) => {
          onVisibleFieldsChange(visibleFields.filter((f) => f !== fieldKey));
        }}
        onAutoFitColumn={(fieldKey) => handleAutoFit(fieldKey)}
        onOpenDetail={onOpenDetail}
        onEditField={(fieldKey) => {
          const field = fields.find((f) => f.key === fieldKey);
          if (field) {
            onOpenFieldsConfig?.();
          }
        }}
        onDeleteField={(_fieldKey) => {
          onOpenFieldsConfig?.();
        }}
        onAddConditionalFormat={(fieldKey, value) => {
          onQuickFormat?.(fieldKey, value);
        }}
        onSelectRow={(recordId) => {
          setSelectedIdsSet((prev) => new Set(prev).add(recordId));
        }}
        onSelectColumn={() => {}}
        onSelectAll={() => {
          setSelectedIdsSet(new Set(records.map((r) => r.id)));
        }}
        onAddCellComment={(recordId, fieldKey) => {
          setCellCommentTarget({ recordId, fieldKey });
        }}
      >
      <div className="flex items-center gap-1 px-2 py-1 border-b">
        <Button
          variant={findBarOpen ? "secondary" : "ghost"}
          size="icon"
          className="h-7 w-7"
          onClick={() => setFindBarOpen(true)}
          title="查找"
        >
          <Search className="h-3.5 w-3.5" />
        </Button>
        <Button
          variant="ghost"
          size="icon"
          className="h-7 w-7"
          disabled={!undoManager.canUndo || undoManager.isExecuting}
          onClick={() => void undoManager.undo()}
          title={undoManager.lastDescription ? `撤销: ${undoManager.lastDescription}` : "撤销"}
        >
          <Undo2 className="h-3.5 w-3.5" />
        </Button>
        <Button
          variant="ghost"
          size="icon"
          className="h-7 w-7"
          disabled={!undoManager.canRedo || undoManager.isExecuting}
          onClick={() => void undoManager.redo()}
          title="重做"
        >
          <Redo2 className="h-3.5 w-3.5" />
        </Button>
      </div>
      <div className="flex-1 min-h-0 overflow-auto relative hide-horizontal-scrollbar" ref={scrollRef} style={{ WebkitOverflowScrolling: "touch" }} onWheel={handleWheel}>
        <FindReplaceBar
          open={findBarOpen}
          onClose={() => setFindBarOpen(false)}
          rows={findReplaceRows}
          fields={orderedVisibleFields}
          fieldKeys={findReplaceFieldKeys}
          onNavigateTo={(flatRowIndex, colIndex) => setActiveCell({ rowIndex: flatRowIndex, colIndex })}
          onReplace={(recordId, fieldKey, newValue) => handleCommit(recordId, fieldKey, newValue)}
        />
        {orderedVisibleFields.length >= 6 && frozenFieldCountValue === 0 && !frozenHintDismissed && (
          <div
            className="absolute top-10 right-4 z-20 px-3 py-1.5 rounded-md bg-muted/80 text-xs text-muted-foreground"
            style={{ pointerEvents: "none" }}
          >
            右键列头可冻结列，固定关键列方便查看
            <span
              className="ml-2 cursor-pointer hover:text-foreground"
              style={{ pointerEvents: "auto" }}
              onClick={() => {
                setFrozenHintDismissed(true);
                localStorage.setItem("table-frozen-hint-dismissed", "true");
              }}
            >
              ✕
            </span>
          </div>
        )}
        <table
          className="w-full caption-bottom text-sm outline-none select-none"
          style={{ tableLayout: "fixed" }}
          ref={tableRef}
          tabIndex={0}
          onKeyDown={handleKeyDown}
        >
          <colgroup>
            <col style={{ width: CONTROL_COL_WIDTH }} />
            {orderedVisibleFields.map((field) => (
              <col key={field.key} style={{ width: columnWidths[field.key] ?? DEFAULT_COL_WIDTH }} />
            ))}
            <col style={{ width: ACTION_COL_WIDTH }} />
          </colgroup>
          <DragDropProvider onDragEnd={handleColumnDragEnd}>
            <thead className="[&_tr]:border-b">
              <tr className="border-b sticky top-0 z-10 bg-muted">
              <th className="h-10 sticky left-0 z-[13] bg-muted border-r px-2">
                <Checkbox
                  checked={records.length > 0 && selectedIdsSet.size === records.length}
                  ref={(el) => {
                    if (el) {
                      (el as HTMLButtonElement & { indeterminate: boolean }).indeterminate = !!(selectedIdsSet.size > 0 && selectedIdsSet.size < records.length);
                    }
                  }}
                  onCheckedChange={toggleAll}
                />
              </th>
              {orderedVisibleFields.map((field, index) => {
                const frozenStyle = getFrozenStyle(index, frozenFieldCountValue, orderedVisibleFields, columnWidths);
                return (
                <DraggableColumnHeader
                  key={field.id}
                  id={field.key}
                  index={index}
                  columnWidth={columnWidths[field.key] ?? DEFAULT_COL_WIDTH}
                  fieldKey={field.key}
                  onWidthChange={handleWidthChange}
                  onAutoFit={handleAutoFit}
                  frozenStyle={frozenStyle}
                  frozenFieldCount={frozenFieldCountValue}
                  onContextMenu={(e) => captureColHeader(e, field.key, index)}
                >
                  <ColumnHeader
                    field={field}
                    filter={
                      findFilterForField(field.key)
                    }
                    sort={sorts.find((s) => s.fieldKey === field.key || s.fieldKey.startsWith(field.key + ".")) ?? null}
                    onFilterChange={(filter) =>
                      onFilterChange(filter, field.key)
                    }
                    onSortChange={(sort) => {
                      if (sort) {
                        undoableSortChange(sort);
                      } else {
                        onSortClear(field.key);
                      }
                    }}
                    frozenFieldCount={frozenFieldCountValue}
                    index={index}
                    onFrozenFieldCountChange={onFrozenFieldCountChange}
                    onFetchRelatedFields={onFetchRelatedFields}
                  />
                </DraggableColumnHeader>
              );
              })}
              <th className="h-10 px-2 text-left align-middle font-medium whitespace-nowrap text-foreground [&:has([role=checkbox])]:pr-0 w-[80px] bg-muted">操作</th>
            </tr>
          </thead>
        </DragDropProvider>
        <tbody className="[&_tr:last-child]:border-0">
          <DragDropProvider onDragEnd={canDragSort ? handleRowDragEnd : undefined}>
          {isLoading ? (
            <tr className="border-b transition-colors hover:bg-muted/50 data-[state=selected]:bg-muted">
              <td colSpan={colCount} className="align-middle whitespace-nowrap p-0 border-0">
                <TableSkeleton
                  rows={5}
                  columns={orderedVisibleFields.length}
                />
              </td>
            </tr>
          ) : recordsError ? (
            <tr className="border-b transition-colors hover:bg-muted/50 data-[state=selected]:bg-muted">
              <td colSpan={colCount} className="p-2 align-middle whitespace-nowrap [&:has([role=checkbox])]:pr-0 text-center py-8">
                <div className="flex flex-col items-center gap-2">
                  <span className="text-sm text-muted-foreground">记录加载失败，请重试</span>
                  <Button variant="outline" size="sm" onClick={onRefresh}>
                    重试
                  </Button>
                </div>
              </td>
            </tr>
          ) : records.length === 0 ? (
            <tr className="border-b transition-colors hover:bg-muted/50 data-[state=selected]:bg-muted">
              <td colSpan={colCount} className="p-2 align-middle whitespace-nowrap [&:has([role=checkbox])]:pr-0 text-center py-8">
                暂无记录
              </td>
            </tr>
          ) : (
            <>
              {/* Top padding for virtual scroll */}
              {effectiveTopPadding > 0 && (
                <tr aria-hidden="true">
                  <td colSpan={colCount} style={{ height: effectiveTopPadding, padding: 0 }} />
                </tr>
              )}
              {/* Visible rows only */}
              {visibleFlatRecords.map((entry, visibleIdx) => {
                const globalIdx = startIndex + visibleIdx;
                if (entry.type === "group" && entry.group) {
                  const group = entry.group;
                  const isCollapsed = collapsedGroups.has(group.value);
                  return (
                    <tr
                      key={`group-${group.value}`}
                      className="border-b transition-colors bg-muted/50 hover:bg-muted/70 cursor-pointer select-none sticky top-[41px] z-[5]"
                      onClick={() => toggleGroup(group.value)}
                    >
                      <td colSpan={colCount} className="p-2 align-middle whitespace-nowrap [&:has([role=checkbox])]:pr-0 py-2">
                        <div className="flex items-center gap-1.5 text-sm font-medium text-muted-foreground">
                          {isCollapsed ? (
                            <ChevronRight className="h-4 w-4" />
                          ) : (
                            <ChevronDown className="h-4 w-4" />
                          )}
                          <span>{group.label}</span>
                          <span className="text-xs">({group.records.length})</span>
                        </div>
                      </td>
                    </tr>
                  );
                }
                if (entry.record) {
                  return renderRecordRow(
                    entry.record,
                    visibleIdx,
                    globalIdx
                  );
                }
                return null;
              })}
              {/* Bottom padding for virtual scroll */}
              {effectiveBottomPadding > 0 && (
                <tr aria-hidden="true">
                  <td colSpan={colCount} style={{ height: effectiveBottomPadding, padding: 0 }} />
                </tr>
              )}
              {/* Quick add row */}
              {isAdmin && (
                <tr
                  className="border-b hover:bg-primary/5 cursor-pointer group"
                  onClick={handleQuickAddRow}
                >
                  <td className="sticky left-0 z-[5] isolate border-r bg-background" />
                  <td
                    colSpan={orderedVisibleFields.length + 1}
                    className="p-1 align-middle text-muted-foreground text-sm"
                  >
                    <span className="flex items-center gap-1.5 px-2 py-1 rounded hover:bg-muted/50 transition-colors">
                      <Plus className="h-3.5 w-3.5" />
                      <span className="opacity-60 group-hover:opacity-100 transition-opacity">新建行</span>
                    </span>
                  </td>
                </tr>
              )}
            </>
          )}
          </DragDropProvider>
        </tbody>
        {Object.keys(columnAggregations ?? {}).length > 0 && (
          <tfoot>
            <tr className="border-t bg-muted/30 sticky bottom-0 z-[5]">
              <td className="p-2 text-xs text-muted-foreground" />
              {orderedVisibleFields.map((field) => {
                const agg = columnAggregations?.[field.key];
                if (!agg) return <td key={field.key} className="p-2 border-r border-neutral-400" />;
                const summary = summaryData[field.key];
                return (
                  <td
                    key={field.key}
                    className="p-2 text-xs text-muted-foreground cursor-pointer hover:bg-muted/50 border-r border-neutral-400"
                    style={{ width: columnWidths[field.key] ?? DEFAULT_COL_WIDTH }}
                    onClick={() => {
                      const cycle = getAvailableAggTypes(field.type);
                      const currentIndex = cycle.indexOf(agg);
                      const next = cycle[(currentIndex + 1) % cycle.length];
                      onColumnAggregationsChange?.({ ...columnAggregations, [field.key]: next });
                    }}
                  >
                    <span className="font-medium">{getAggLabel(agg)}</span>
                    {summary && (
                      <span className="ml-1 font-mono">{formatSummaryValue(summary.value, agg)}</span>
                    )}
                  </td>
                );
              })}
              <td className="p-2" />
            </tr>
          </tfoot>
        )}
        </table>
        {hasHScroll && (
          <div
            className="floating-scrollbar-track"
            style={scrollbarTrackStyle}
            onClick={handleTrackClick}
          >
            <div
              className="floating-scrollbar-thumb"
              style={{
                width: `${thumbRatio * 100}%`,
                marginLeft: `calc(${scrollRatio} * (100% - ${thumbRatio * 100}%))`,
              }}
              onMouseDown={handleThumbMouseDown}
            />
          </div>
        )}
      </div>
      </CellContextMenu>

      {/* Cell comment popover */}
      {cellCommentTarget && (
        <div
          className="fixed inset-0 z-50"
          onClick={() => setCellCommentTarget(null)}
        >
          <div
            className="absolute right-4 top-16 w-96 max-h-[70vh] bg-background border rounded-lg shadow-xl flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-3 py-2 border-b">
              <span className="text-sm font-medium">
                单元格评论
                {(() => {
                  const f = fields.find((f) => f.key === cellCommentTarget.fieldKey);
                  return f ? ` — ${f.label}` : "";
                })()}
              </span>
              <Button variant="ghost" size="sm" className="h-6 w-6 p-0" onClick={() => setCellCommentTarget(null)}>
                <span className="text-lg leading-none">&times;</span>
              </Button>
            </div>
            <CellCommentPanel
              tableId={tableId}
              recordId={cellCommentTarget.recordId}
              fieldKey={cellCommentTarget.fieldKey}
              fieldName={fields.find((f) => f.key === cellCommentTarget.fieldKey)?.label}
              onCommentChange={refreshCellCommentCounts}
            />
          </div>
        </div>
      )}

      {/* Fill mode toggle popup */}
      {fillComplete && (
        <div
          className="fixed z-50 bg-popover text-popover-foreground border rounded-md shadow-md flex items-center gap-1 p-1"
          style={{ left: fillComplete.anchorRect.x + 4, top: fillComplete.anchorRect.y + 4 }}
          onClick={(e) => e.stopPropagation()}
        >
          <Button
            variant={fillMode === "copy" ? "default" : "ghost"}
            size="sm"
            className="h-6 px-2 text-xs"
            onClick={handleFillModeToggle}
          >
            复制
          </Button>
          <Button
            variant={fillMode === "increment" ? "default" : "ghost"}
            size="sm"
            className="h-6 px-2 text-xs"
            onClick={handleFillModeToggle}
          >
            递增
          </Button>
        </div>
      )}

      {richEditCell && (
        <RichTextCellEditor
          value={richEditCell.value}
          onChange={handleRichEditChange}
          onClose={handleRichEditClose}
          autoOpen
        />
      )}
    </div>
  );
}

// ─── Summary row helpers ────────────────────────────────────────────────────

function getAvailableAggTypes(fieldType: string): AggregateType[] {
  switch (fieldType) {
    case "NUMBER": case "FORMULA": case "CURRENCY": case "PERCENTAGE": case "DURATION":
      return ["sum", "avg", "min", "max", "count"];
    case "RATING":
      return ["avg", "min", "max", "count"];
    case "BOOLEAN": return ["checked", "unchecked", "count"];
    case "DATE": case "SYSTEM_TIMESTAMP": return ["earliest", "latest", "count"];
    default: return ["count"];
  }
}

function getAggLabel(type: AggregateType): string {
  const labels: Record<AggregateType, string> = {
    count: "计数", sum: "求和", avg: "平均",
    min: "最小", max: "最大", earliest: "最早", latest: "最新",
    checked: "已选", unchecked: "未选",
  };
  return labels[type];
}

function formatSummaryValue(value: number | string, type: AggregateType): string {
  if (type === "earliest" || type === "latest") {
    try { return new Date(value).toLocaleDateString("zh-CN"); } catch { return String(value); }
  }
  if (typeof value === "number") {
    return type === "count" || type === "checked" || type === "unchecked"
      ? String(value)
      : value.toLocaleString(undefined, { maximumFractionDigits: 2 });
  }
  return String(value);
}
