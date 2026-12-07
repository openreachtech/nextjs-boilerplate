import type { ItemStatus } from "@/lib/api";

const STATUS_LABELS: Record<ItemStatus, string> = {
  active: "Active",
  archived: "Archived",
};

export function itemStatusLabel(status: ItemStatus): string {
  return STATUS_LABELS[status];
}

function pad2(value: number): string {
  return String(value).padStart(2, "0");
}

export function formatCreatedAt(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "-";

  const year = date.getUTCFullYear();
  const month = pad2(date.getUTCMonth() + 1);
  const day = pad2(date.getUTCDate());
  const hours = pad2(date.getUTCHours());
  const minutes = pad2(date.getUTCMinutes());
  return `${year}-${month}-${day} ${hours}:${minutes} UTC`;
}
