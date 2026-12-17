import type {
  Appointment,
  CalendarEntry,
  ChecklistItem,
  CommunicationLog,
  PaymentInstallment,
  Task,
} from "../types/crm";

export type CalendarEventKind = "task" | "checklist" | "payment" | "communication" | "note" | "appointment";

export interface CalendarEvent {
  id: string;
  kind: CalendarEventKind;
  entityId: number;
  dateKey: string;
  title: string;
  leadId: number | null;
  leadName: string;
  subtitle?: string;
}

export const toDateKey = (value: string): string | null => {
  const trimmed = String(value || "").trim();
  if (!trimmed) {
    return null;
  }

  const datePart = trimmed.slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(datePart)) {
    return null;
  }

  return datePart;
};

export const istanbulDateKey = (reference = new Date()) =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Istanbul",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(reference);

export const todayDateKey = (reference = new Date()) => istanbulDateKey(reference);

export const istanbulMonthKey = (value: string) => {
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) {
    return "";
  }
  return istanbulDateKey(parsed).slice(0, 7);
};

export const addDaysToDateKey = (dateKey: string, days: number) => {
  const [year, month, day] = dateKey.split("-").map(Number);
  const shifted = new Date(Date.UTC(year, (month || 1) - 1, (day || 1) + days));
  return shifted.toISOString().slice(0, 10);
};

export const DATE_INPUT_MIN = "1990-01-01";

const ACTIVE_APPOINTMENT = new Set(["planlandi", "onay_bekliyor", "onaylandi", "gorusme_basladi"]);

export const buildCalendarEvents = (input: {
  tasks: Task[];
  checklistItems: ChecklistItem[];
  payments: PaymentInstallment[];
  communications: CommunicationLog[];
  calendarEntries?: CalendarEntry[];
  appointments?: Appointment[];
  includePayments?: boolean;
}): CalendarEvent[] => {
  const includePayments = input.includePayments !== false;
  const events: CalendarEvent[] = [];

  for (const task of input.tasks) {
    if (task.isDone) {
      continue;
    }
    const dateKey = toDateKey(task.dueDate);
    if (!dateKey) {
      continue;
    }
    events.push({
      id: `task-${task.id}`,
      kind: "task",
      entityId: task.id,
      dateKey,
      title: task.title,
      leadId: task.leadId,
      leadName: task.leadName || "",
      subtitle: task.owner ? `Sorumlu: ${task.owner}` : undefined,
    });
  }

  for (const item of input.checklistItems) {
    if (item.isDone) {
      continue;
    }
    const dateKey = toDateKey(item.dueDate);
    if (!dateKey) {
      continue;
    }
    events.push({
      id: `checklist-${item.id}`,
      kind: "checklist",
      entityId: item.id,
      dateKey,
      title: item.title,
      leadId: item.leadId,
      leadName: item.leadName || "",
      subtitle: "Checklist",
    });
  }

  if (includePayments) {
    for (const payment of input.payments) {
      if (payment.isPaid) {
        continue;
      }
      const dateKey = toDateKey(payment.dueDate);
      if (!dateKey) {
        continue;
      }
      events.push({
        id: `payment-${payment.id}`,
        kind: "payment",
        entityId: payment.id,
        dateKey,
        title: payment.title,
        leadId: payment.leadId,
        leadName: payment.leadName || "",
        subtitle: "Ödeme vadesi",
      });
    }
  }

  for (const record of input.communications) {
    const dateKey = toDateKey(record.nextFollowUpDate);
    if (!dateKey) {
      continue;
    }
    events.push({
      id: `communication-${record.id}`,
      kind: "communication",
      entityId: record.id,
      dateKey,
      title: record.summary || "İletişim takibi",
      leadId: record.leadId,
      leadName: record.leadName || "",
      subtitle: `${record.channel} • ${record.direction}`,
    });
  }

  for (const appointment of input.appointments || []) {
    if (!ACTIVE_APPOINTMENT.has(appointment.status)) {
      continue;
    }
    const dateKey = toDateKey(appointment.startsAt);
    if (!dateKey) {
      continue;
    }
    events.push({
      id: `appointment-${appointment.id}`,
      kind: "appointment",
      entityId: appointment.id,
      dateKey,
      title: appointment.leadName || appointment.kind || "Randevu",
      leadId: appointment.leadId,
      leadName: appointment.leadName || "",
      subtitle: `${appointment.kind} • ${appointment.ownerName || "Sorumlu yok"}`,
    });
  }

  for (const entry of input.calendarEntries || []) {
    const dateKey = toDateKey(entry.eventDate);
    if (!dateKey) {
      continue;
    }
    events.push({
      id: `note-${entry.id}`,
      kind: "note",
      entityId: entry.id,
      dateKey,
      title: entry.title,
      leadId: entry.leadId,
      leadName: entry.leadName || "",
      subtitle: entry.body ? entry.body.slice(0, 80) : undefined,
    });
  }

  return events.sort((a, b) => {
    const byDate = a.dateKey.localeCompare(b.dateKey);
    if (byDate !== 0) {
      return byDate;
    }
    return a.title.localeCompare(b.title, "tr");
  });
};

export const groupEventsByDate = (events: CalendarEvent[]) => {
  const map = new Map<string, CalendarEvent[]>();
  for (const event of events) {
    const bucket = map.get(event.dateKey) || [];
    bucket.push(event);
    map.set(event.dateKey, bucket);
  }
  return map;
};

export const getMonthGrid = (year: number, monthIndex: number) => {
  const firstOfMonth = new Date(year, monthIndex, 1);
  const startOffset = (firstOfMonth.getDay() + 6) % 7; // Monday-first
  const gridStart = new Date(year, monthIndex, 1 - startOffset);
  const cells: Array<{ dateKey: string; day: number; inMonth: boolean }> = [];

  for (let index = 0; index < 42; index += 1) {
    const cellDate = new Date(gridStart.getFullYear(), gridStart.getMonth(), gridStart.getDate() + index);
    const dateKey = todayDateKey(cellDate);
    cells.push({
      dateKey,
      day: cellDate.getDate(),
      inMonth: cellDate.getMonth() === monthIndex,
    });
  }

  return cells;
};

export const CALENDAR_KIND_LABELS: Record<CalendarEventKind, string> = {
  task: "Görev",
  checklist: "Checklist",
  payment: "Ödeme",
  communication: "İletişim",
  note: "Kayıt",
  appointment: "Randevu",
};

const REMINDER_STORAGE_KEY = "kulucka.calendar.notifiedKeys";

export const loadNotifiedReminderKeys = (): Set<string> => {
  try {
    const raw = localStorage.getItem(REMINDER_STORAGE_KEY);
    if (!raw) {
      return new Set();
    }
    const parsed = JSON.parse(raw) as string[];
    return new Set(Array.isArray(parsed) ? parsed : []);
  } catch {
    return new Set();
  }
};

export const saveNotifiedReminderKeys = (keys: Set<string>) => {
  localStorage.setItem(REMINDER_STORAGE_KEY, JSON.stringify([...keys]));
};

export const buildReminderNotificationKey = (event: CalendarEvent, dayKey: string) =>
  `${dayKey}:${event.id}`;
