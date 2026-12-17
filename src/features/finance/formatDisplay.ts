const ISTANBUL = "Europe/Istanbul";

const pad = (value: number) => String(value).padStart(2, "0");

export const formatFinanceDate = (value: string | null | undefined): string => {
  if (!value) {
    return "-";
  }
  const trimmed = String(value).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    const [year, month, day] = trimmed.split("-");
    return `${day}.${month}.${year}`;
  }

  const hasOffset = /[zZ]|[+-]\d{2}:?\d{2}$/.test(trimmed);
  const iso = !hasOffset && /^\d{4}-\d{2}-\d{2}T/.test(trimmed) ? `${trimmed}Z` : trimmed;
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.valueOf())) {
    return trimmed;
  }

  const showTime = trimmed.includes("T") || / \d{2}:\d{2}/.test(trimmed);
  const parts = new Intl.DateTimeFormat("tr-TR", {
    timeZone: ISTANBUL,
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    ...(showTime ? { hour: "2-digit" as const, minute: "2-digit" as const, hour12: false } : {}),
  }).formatToParts(parsed);
  const pick = (type: Intl.DateTimeFormatPartTypes) => parts.find((part) => part.type === type)?.value || "";
  const date = `${pick("day")}.${pick("month")}.${pick("year")}`;
  if (!showTime) {
    return date;
  }
  return `${date} ${pad(Number(pick("hour")))}:${pad(Number(pick("minute")))}`;
};

export const AUDIT_ACTION_LABELS: Record<string, string> = {
  "sale.create_draft": "Satış oluşturma",
  "sale.confirm": "Satış onaylama",
  "sale.cancel": "Satış iptali",
  "sale.soft_delete": "Satış çöp kutusuna",
  "sale.restore": "Satış geri alma",
  "sale.delete_draft": "Taslak satış silme",
  "payment.create": "Tahsilat",
  "payment.reverse": "Tahsilat iptali",
  "refund.create": "İade",
  "refund.reverse": "İade iptali",
  "expense.create": "Gider",
  "expense.reverse": "Gider iptali",
};

export const SALE_STATUS_LABELS: Record<string, string> = {
  draft: "Taslak",
  confirmed: "Onaylı",
  cancelled: "İptal",
};

export const INSTALLMENT_STATUS_LABELS: Record<string, string> = {
  pending: "Bekleyen",
  partial: "Kısmi",
  overdue: "Gecikmiş",
  paid: "Ödendi",
};

export const POSTED_STATUS_LABELS: Record<string, string> = {
  posted: "İşlendi",
  cancelled: "İptal",
};

export const formatAuditAction = (action: string) => AUDIT_ACTION_LABELS[action] || action;

const AUDIT_FIELD_LABELS: Record<string, string> = {
  amount: "Tutar",
  currency: "Para birimi",
  notes: "Not",
  discount_amount: "İndirim",
  old_discount_amount: "Eski indirim",
  new_discount_amount: "Yeni indirim",
  list_amount: "Liste tutarı",
  net_amount: "Net tutar",
  sale_id: "Satış",
  payment_id: "Tahsilat",
  lead_id: "Aday",
  account_id: "Hesap",
  category_id: "Kalem",
  description: "Açıklama",
  status: "Durum",
  sale_date: "Satış tarihi",
  expense_date: "Gider tarihi",
  paid_at: "Tahsilat tarihi",
  actor_id: "Kullanıcı",
};

const formatAuditValue = (key: string, value: unknown): string => {
  if (value == null || value === "") {
    return "-";
  }
  if (typeof value === "string" && (key.endsWith("_at") || key.endsWith("_date") || key === "created_at")) {
    return formatFinanceDate(value);
  }
  if (typeof value === "object") {
    try {
      return JSON.stringify(value);
    } catch {
      return String(value);
    }
  }
  return String(value);
};

export const formatAuditJson = (value: unknown): string => {
  if (value == null || value === "") {
    return "-";
  }
  if (typeof value === "string") {
    return value;
  }
  if (typeof value !== "object") {
    return String(value);
  }
  const rec = value as Record<string, unknown>;
  const lines = Object.entries(rec)
    .filter(([, item]) => item != null && item !== "")
    .map(([key, item]) => `${AUDIT_FIELD_LABELS[key] || key}: ${formatAuditValue(key, item)}`);
  return lines.length > 0 ? lines.join("\n") : "-";
};

export const formatAuditDescription = (action: string, newValues: unknown, oldValues: unknown): string => {
  const payload = (newValues && typeof newValues === "object"
    ? newValues
    : oldValues && typeof oldValues === "object"
      ? oldValues
      : null) as Record<string, unknown> | null;
  if (!payload) {
    return formatAuditAction(action);
  }
  const bits: string[] = [];
  if (payload.notes) {
    bits.push(String(payload.notes));
  }
  if (payload.discount_amount != null || payload.new_discount_amount != null || payload.old_discount_amount != null) {
    bits.push(
      `İndirim: ${payload.old_discount_amount ?? "-"} → ${payload.new_discount_amount ?? payload.discount_amount ?? "-"}`,
    );
  }
  if (payload.amount != null) {
    bits.push(`Tutar: ${payload.amount}${payload.currency ? ` ${payload.currency}` : ""}`);
  }
  if (payload.net_amount != null) {
    bits.push(`Net: ${payload.net_amount}`);
  }
  return bits.length > 0 ? bits.join(" · ") : formatAuditAction(action);
};

const REPORT_DATE_KEYS = new Set([
  "sale_date",
  "paid_date",
  "expense_date",
  "due_date",
  "paid_at",
  "occurred_at",
  "created_at",
]);

export const formatReportCell = (key: string, value: string | number | null | undefined): string | number => {
  if (value == null || value === "") {
    return "";
  }
  if (REPORT_DATE_KEYS.has(key)) {
    return formatFinanceDate(String(value));
  }
  return value;
};
