import { useEffect, useMemo, useState } from "react";
import type { FormEvent } from "react";
import { LeadLookupBar } from "../../components/LeadLookupBar";
import { EMPTY_LEAD_LOOKUP, type LeadLookupState } from "../../lib/leadLookup";
import {
  APPOINTMENT_KINDS,
  APPOINTMENT_MODES,
  APPOINTMENT_OUTCOMES,
  APPOINTMENT_REMINDER_MINUTES,
  APPOINTMENT_STATUSES,
  COMMUNICATION_CHANNELS,
  COMMUNICATION_NEXT_ACTIONS,
} from "../../lib/cloudConstants";
import { CALENDAR_KIND_LABELS, todayDateKey, type CalendarEvent } from "../../lib/calendarEvents";
import { crmApi } from "../../lib/crmApi";
import type { Appointment, AuthSession, CommunicationLog, CrmUser, Lead } from "../../types/crm";
import { commsApi } from "./commsApi";
import {
  APPT_KIND_LABELS,
  APPT_STATUS_LABELS,
  COMM_ACTION_LABELS,
  COMM_CHANNEL_LABELS,
  COMM_OUTCOME_LABELS,
  formatDateTime,
  formatTime,
  labelOf,
  outcomesForChannel,
  phoneDigits,
} from "./formatDisplay";
import type { CommsIntent, CommsKpiKey, CommsPageId } from "./types";

export type CommsWorkspaceProps = {
  session: AuthSession;
  leads: Lead[];
  teachers: CrmUser[];
  communications: CommunicationLog[];
  appointments: Appointment[];
  calendarNotes: Array<{ id: number; eventDate: string; title: string; body: string; leadId: number | null; leadName?: string }>;
  calendarEvents?: CalendarEvent[];
  working: boolean;
  setWorking: (value: boolean) => void;
  setError: (value: string) => void;
  setMessage: (value: string) => void;
  liveSyncKey?: number;
  intent?: CommsIntent | null;
  followFilter?: string;
  onIntentConsumed?: () => void;
  onRefresh: () => Promise<void>;
  onOpenNotes?: (leadId: number) => void;
  onOpenDayEvent?: (event: CalendarEvent) => void;
};

const PAGE_TABS: Array<{ id: CommsPageId; label: string }> = [
  { id: "today", label: "Bugün" },
  { id: "calendar", label: "Takvim" },
  { id: "records", label: "Kayıtlar" },
];

const ACTIVE_APPT = new Set(["planlandi", "onay_bekliyor", "onaylandi", "gorusme_basladi"]);

const runAction = async (
  working: boolean,
  setWorking: (value: boolean) => void,
  setError: (value: string) => void,
  setMessage: (value: string) => void,
  action: () => Promise<void>,
  ok: string,
) => {
  if (working) {
    return;
  }
  setWorking(true);
  setError("");
  try {
    await action();
    setMessage(ok);
  } catch (err) {
    setError(err instanceof Error ? err.message : "İşlem başarısız.");
  } finally {
    setWorking(false);
  }
};

const pad = (value: number) => String(value).padStart(2, "0");

const toLocalInput = (iso: string) => {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return "";
  }
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
};

const fromLocalInput = (value: string) => {
  if (!value) {
    return "";
  }
  const parsed = new Date(value.length === 16 ? `${value}:00` : value);
  return Number.isNaN(parsed.getTime()) ? "" : parsed.toISOString();
};

const addDaysKey = (dateKey: string, days: number) => {
  const [year, month, day] = dateKey.split("-").map(Number);
  const date = new Date(year, month - 1, day + days);
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
};

const dateKeyOf = (iso: string) => (iso || "").slice(0, 10);

const leadAssignedTo = (lead: Lead | undefined, userId: string) => {
  if (!lead) {
    return false;
  }
  if (lead.assignedTeacherId === userId) {
    return true;
  }
  return (lead.assignedTeacherIds || []).includes(userId);
};

const emptyComm = {
  leadId: null as number | null,
  channel: "Telefon",
  summary: "",
  outcome: "Ulasildi",
  nextAction: "Tekrar ara",
  followChip: "" as "" | "1" | "3" | "7" | "custom",
  followAt: "",
};

const emptyAppt = {
  id: null as number | null,
  leadId: null as number | null,
  ownerId: "",
  kind: "Ilk Gorusme",
  mode: "Ofiste",
  startsAt: "",
  endsAt: "",
  status: "planlandi",
  notes: "",
  reminderMinutes: 30,
};

export const CommsWorkspace = (props: CommsWorkspaceProps) => {
  const today = todayDateKey();
  const [page, setPage] = useState<CommsPageId>("today");
  const [kpiFilter, setKpiFilter] = useState<CommsKpiKey | "all">("all");
  const [lookup, setLookup] = useState<LeadLookupState>(EMPTY_LEAD_LOOKUP);
  const [commOpen, setCommOpen] = useState(false);
  const [apptOpen, setApptOpen] = useState(false);
  const [completeOpen, setCompleteOpen] = useState<Appointment | null>(null);
  const [completeOutcome, setCompleteOutcome] = useState("Olumlu");
  const [completeNext, setCompleteNext] = useState("Tekrar ara");
  const [completeFollow, setCompleteFollow] = useState("");
  const [commForm, setCommForm] = useState(emptyComm);
  const [apptForm, setApptForm] = useState(emptyAppt);
  const [calView, setCalView] = useState<"day" | "week" | "month" | "agenda">("week");
  const [calCursor, setCalCursor] = useState(today);
  const [recordQuery, setRecordQuery] = useState("");
  const [recordChannel, setRecordChannel] = useState("all");
  const [detailAppt, setDetailAppt] = useState<Appointment | null>(null);

  const isTeacher = props.session.role === "teacher";
  const leadsById = useMemo(() => new Map(props.leads.map((lead) => [lead.id, lead])), [props.leads]);

  const scopedLeads = useMemo(() => {
    if (!isTeacher) {
      return props.leads.filter((lead) => !lead.isDeleted);
    }
    return props.leads.filter((lead) => !lead.isDeleted && leadAssignedTo(lead, props.session.userId));
  }, [isTeacher, props.leads, props.session.userId]);

  const communications = useMemo(() => {
    if (!isTeacher) {
      return props.communications;
    }
    return props.communications.filter((row) => leadAssignedTo(leadsById.get(row.leadId), props.session.userId));
  }, [isTeacher, leadsById, props.communications, props.session.userId]);

  const appointments = useMemo(() => {
    if (!isTeacher) {
      return props.appointments;
    }
    return props.appointments.filter(
      (row) => row.ownerId === props.session.userId || leadAssignedTo(leadsById.get(row.leadId), props.session.userId),
    );
  }, [isTeacher, leadsById, props.appointments, props.session.userId]);

  const ownerOptions = useMemo(() => {
    const map = new Map(props.teachers.map((teacher) => [teacher.id, teacher]));
    if (!map.has(props.session.userId)) {
      map.set(props.session.userId, {
        id: props.session.userId,
        username: "",
        displayName: props.session.displayName,
        role: props.session.role,
        branchId: props.session.branchId,
        isActive: true,
        createdAt: "",
      });
    }
    return [...map.values()].sort((a, b) => a.displayName.localeCompare(b.displayName, "tr"));
  }, [props.session, props.teachers]);

  useEffect(() => {
    if (props.followFilter === "today") {
      setKpiFilter("todayCalls");
      setPage("today");
    } else if (props.followFilter === "upcoming") {
      setKpiFilter("upcomingAppointments");
      setPage("calendar");
    } else if (props.followFilter === "withFollowUp") {
      setKpiFilter("overdueFollowUps");
      setPage("today");
    }
  }, [props.followFilter]);

  useEffect(() => {
    if (!props.intent?.kind) {
      return;
    }
    if (props.intent.kind === "note" && props.intent.leadId && props.onOpenNotes) {
      props.onOpenNotes(props.intent.leadId);
      props.onIntentConsumed?.();
      return;
    }
    if (props.intent.kind === "appointment") {
      setPage("calendar");
      setApptForm({
        ...emptyAppt,
        leadId: props.intent.leadId ?? null,
        ownerId: props.session.userId,
        startsAt: props.intent.startsAt ? toLocalInput(props.intent.startsAt) : `${today}T10:00`,
        endsAt: props.intent.endsAt ? toLocalInput(props.intent.endsAt) : `${today}T11:00`,
      });
      setApptOpen(true);
    } else {
      setPage("today");
      setCommForm({
        ...emptyComm,
        leadId: props.intent.leadId ?? null,
        nextAction: props.intent.kind === "followup" ? "Tekrar ara" : emptyComm.nextAction,
      });
      setCommOpen(true);
    }
    props.onIntentConsumed?.();
  }, [props.intent, props.onIntentConsumed, props.onOpenNotes, props.session.userId, today]);

  const openLead = (leadId: number | null) => {
    const lead = leadId ? leadsById.get(leadId) : undefined;
    return lead;
  };

  const openCall = (leadId: number) => {
    const lead = openLead(leadId);
    const digits = phoneDigits(lead?.phone || "");
    if (digits) {
      window.open(`tel:+${digits}`, "_blank");
    }
    setCommForm({ ...emptyComm, leadId, channel: "Giden Arama" });
    setCommOpen(true);
  };

  const openWhatsApp = (leadId: number) => {
    const lead = openLead(leadId);
    const digits = phoneDigits(lead?.phone || "");
    if (digits) {
      window.open(`https://wa.me/${digits}`, "_blank");
    }
    setCommForm({ ...emptyComm, leadId, channel: "WhatsApp" });
    setCommOpen(true);
  };

  const openMail = (leadId: number) => {
    const lead = openLead(leadId);
    if (lead?.email) {
      window.open(`mailto:${lead.email}`, "_blank");
    }
    setCommForm({ ...emptyComm, leadId, channel: "E-posta" });
    setCommOpen(true);
  };

  const followIso = () => {
    if (commForm.followChip === "custom") {
      return fromLocalInput(commForm.followAt);
    }
    if (!commForm.followChip) {
      return "";
    }
    const days = Number(commForm.followChip);
    return `${addDaysKey(today, days)}T09:00:00`;
  };

  const submitComm = async (event: FormEvent) => {
    event.preventDefault();
    if (!commForm.leadId) {
      props.setError("Aday seçin.");
      return;
    }
    const happenedAt = new Date().toISOString();
    const duplicate = await commsApi.sameDayDuplicate(commForm.leadId, commForm.channel, happenedAt);
    if (duplicate && !window.confirm("Bu adaya bugün benzer bir iletişim kaydı zaten oluşturulmuş. Yine de devam etmek istiyor musunuz?")) {
      return;
    }
    const nextAt = followIso();
    await runAction(props.working, props.setWorking, props.setError, props.setMessage, async () => {
      await crmApi.createCommunicationLog({
        leadId: commForm.leadId as number,
        channel: commForm.channel,
        direction: commForm.channel === "Gelen Arama" ? "Gelen" : "Giden",
        summary: commForm.summary || `${labelOf(commForm.channel, COMM_CHANNEL_LABELS)} · ${labelOf(commForm.outcome, COMM_OUTCOME_LABELS)}`,
        outcome: commForm.outcome,
        nextAction: commForm.nextAction,
        nextFollowUpAt: nextAt || null,
        nextFollowUpDate: nextAt ? nextAt.slice(0, 10) : "",
      });
      await props.onRefresh();
    }, "İletişim kaydedildi.");
    setCommOpen(false);
    setCommForm(emptyComm);
    if (commForm.nextAction === "Randevu") {
      setApptForm({
        ...emptyAppt,
        leadId: commForm.leadId,
        ownerId: props.session.userId,
        startsAt: `${today}T10:00`,
        endsAt: `${today}T11:00`,
      });
      setApptOpen(true);
    }
  };

  const submitAppt = async (event: FormEvent) => {
    event.preventDefault();
    if (!apptForm.leadId || !apptForm.ownerId) {
      props.setError("Aday ve sorumlu seçin.");
      return;
    }
    const startsAt = fromLocalInput(apptForm.startsAt);
    const endsAt = fromLocalInput(apptForm.endsAt);
    const overlap = await commsApi.checkOwnerOverlap(apptForm.ownerId, startsAt, endsAt, apptForm.id);
    if (overlap) {
      props.setError("Bu çalışan için seçilen saat aralığında başka bir randevu bulunuyor.");
      return;
    }
    await runAction(props.working, props.setWorking, props.setError, props.setMessage, async () => {
      await commsApi.upsertAppointment({
        id: apptForm.id,
        leadId: apptForm.leadId as number,
        ownerId: apptForm.ownerId,
        kind: apptForm.kind,
        mode: apptForm.mode,
        startsAt,
        endsAt,
        status: apptForm.status,
        notes: apptForm.notes,
        reminderMinutes: apptForm.reminderMinutes,
      });
      await props.onRefresh();
    }, apptForm.id ? "Randevu güncellendi." : "Randevu oluşturuldu.");
    setApptOpen(false);
    setApptForm({ ...emptyAppt, ownerId: props.session.userId });
    setDetailAppt(null);
  };

  const changeApptStatus = async (row: Appointment, status: string) => {
    if (status === "tamamlandi") {
      setCompleteOpen(row);
      setCompleteOutcome(row.outcome || "Olumlu");
      return;
    }
    await runAction(props.working, props.setWorking, props.setError, props.setMessage, async () => {
      await commsApi.upsertAppointment({
        id: row.id,
        leadId: row.leadId,
        ownerId: row.ownerId,
        kind: row.kind,
        mode: row.mode,
        startsAt: row.startsAt,
        endsAt: row.endsAt,
        status,
        outcome: row.outcome,
        notes: row.notes,
        reminderMinutes: row.reminderMinutes,
        communicationId: row.communicationId,
      });
      await props.onRefresh();
    }, "Randevu durumu güncellendi.");
    setDetailAppt(null);
  };

  const submitComplete = async (event: FormEvent) => {
    event.preventDefault();
    if (!completeOpen) {
      return;
    }
    await runAction(props.working, props.setWorking, props.setError, props.setMessage, async () => {
      await commsApi.upsertAppointment({
        id: completeOpen.id,
        leadId: completeOpen.leadId,
        ownerId: completeOpen.ownerId,
        kind: completeOpen.kind,
        mode: completeOpen.mode,
        startsAt: completeOpen.startsAt,
        endsAt: completeOpen.endsAt,
        status: "tamamlandi",
        outcome: completeOutcome,
        notes: completeOpen.notes,
        reminderMinutes: completeOpen.reminderMinutes,
        communicationId: completeOpen.communicationId,
      });
      await crmApi.createCommunicationLog({
        leadId: completeOpen.leadId,
        channel: completeOpen.mode === "Telefon" ? "Telefon" : completeOpen.mode === "Online" ? "Online Gorusme" : "Yuz Yuze Gorusme",
        summary: `${labelOf(completeOpen.kind, APPT_KIND_LABELS)} tamamlandı · ${completeOutcome}`,
        outcome: completeOutcome === "Olumsuz" ? "Olumsuz" : "Olumlu",
        nextAction: completeNext,
        nextFollowUpDate: completeFollow,
        nextFollowUpAt: completeFollow ? `${completeFollow}T09:00:00` : null,
        appointmentId: completeOpen.id,
      });
      await props.onRefresh();
    }, "Görüşme sonucu kaydedildi.");
    setCompleteOpen(null);
    setDetailAppt(null);
  };

  const overdueFollows = communications.filter((row) => {
    const key = dateKeyOf(row.nextFollowUpAt || row.nextFollowUpDate);
    return Boolean(key) && key < today;
  });
  const todayCalls = communications.filter((row) => {
    const key = dateKeyOf(row.nextFollowUpAt || row.nextFollowUpDate);
    return key === today;
  });
  const todayAppointments = appointments.filter((row) => dateKeyOf(row.startsAt) === today && ACTIVE_APPT.has(row.status));
  const upcomingAppointments = appointments.filter((row) => {
    const key = dateKeyOf(row.startsAt);
    return ACTIVE_APPT.has(row.status) && key > today && key <= addDaysKey(today, 7);
  });
  const waitingReply = communications.filter((row) => row.nextAction === "Geri donus bekleniyor" && dateKeyOf(row.nextFollowUpAt || row.nextFollowUpDate));
  const todayDone = [
    ...communications.filter((row) => dateKeyOf(row.happenedAt) === today),
    ...appointments.filter((row) => dateKeyOf(row.startsAt) === today && (row.status === "tamamlandi" || row.status === "iptal" || row.status === "gelmedi")),
  ];
  const staleCutoff = addDaysKey(today, -14);
  const lastTouch = new Map<number, string>();
  for (const row of communications) {
    const prev = lastTouch.get(row.leadId);
    if (!prev || row.happenedAt > prev) {
      lastTouch.set(row.leadId, row.happenedAt);
    }
  }
  const staleLeads = scopedLeads.filter((lead) => {
    const last = lastTouch.get(lead.id);
    return !last || dateKeyOf(last) <= staleCutoff;
  });

  const kpis: Array<{ key: CommsKpiKey; label: string; value: number }> = [
    { key: "todayAppointments", label: "Bugünkü randevular", value: todayAppointments.length },
    { key: "todayCalls", label: "Bugün aranacaklar", value: todayCalls.length },
    { key: "upcomingAppointments", label: "Yaklaşan randevular", value: upcomingAppointments.length },
    { key: "overdueFollowUps", label: "Geciken takipler", value: overdueFollows.length },
    { key: "waitingReply", label: "Geri dönüş bekleyenler", value: waitingReply.length },
    { key: "todayDone", label: "Bugün yapılan iletişimler", value: communications.filter((row) => dateKeyOf(row.happenedAt) === today).length },
    { key: "staleLeads", label: "14+ gündür iletişim yok", value: staleLeads.length },
  ];

  const clickKpi = (key: CommsKpiKey) => {
    setKpiFilter((previous) => (previous === key ? "all" : key));
    setPage(key === "upcomingAppointments" || key === "todayAppointments" ? "calendar" : "today");
  };

  const startComm = (leadId?: number | null) => {
    setCommForm({ ...emptyComm, leadId: leadId ?? null });
    setCommOpen(true);
  };

  const startAppt = (leadId?: number | null, startsAt?: string, endsAt?: string) => {
    setApptForm({
      ...emptyAppt,
      leadId: leadId ?? null,
      ownerId: props.session.userId,
      startsAt: startsAt ? toLocalInput(startsAt) : `${calCursor}T10:00`,
      endsAt: endsAt ? toLocalInput(endsAt) : `${calCursor}T11:00`,
    });
    setApptOpen(true);
  };

  const weekStart = useMemo(() => {
    const [year, month, day] = calCursor.split("-").map(Number);
    const date = new Date(year, month - 1, day);
    const weekday = (date.getDay() + 6) % 7;
    date.setDate(date.getDate() - weekday);
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
  }, [calCursor]);

  const weekDays = Array.from({ length: 7 }, (_, index) => addDaysKey(weekStart, index));
  const monthCells = useMemo(() => {
    const [year, month] = calCursor.split("-").map(Number);
    const first = new Date(year, month - 1, 1);
    const startPad = (first.getDay() + 6) % 7;
    const daysInMonth = new Date(year, month, 0).getDate();
    const cells: Array<{ key: string; inMonth: boolean }> = [];
    for (let index = 0; index < startPad; index += 1) {
      cells.push({ key: addDaysKey(`${year}-${pad(month)}-01`, index - startPad), inMonth: false });
    }
    for (let day = 1; day <= daysInMonth; day += 1) {
      cells.push({ key: `${year}-${pad(month)}-${pad(day)}`, inMonth: true });
    }
    while (cells.length % 7 !== 0) {
      const last = cells[cells.length - 1].key;
      cells.push({ key: addDaysKey(last, 1), inMonth: false });
    }
    return cells;
  }, [calCursor]);

  const apptsOn = (dateKey: string) => appointments.filter((row) => dateKeyOf(row.startsAt) === dateKey);
  const extrasOn = (dateKey: string) =>
    (props.calendarEvents || []).filter((event) => event.dateKey === dateKey && event.kind !== "appointment");

  const extraSummary = (dateKey: string) => {
    const extras = extrasOn(dateKey);
    if (extras.length === 0) {
      return "";
    }
    const counts = extras.reduce<Record<string, number>>((acc, event) => {
      acc[event.kind] = (acc[event.kind] || 0) + 1;
      return acc;
    }, {});
    return Object.entries(counts)
      .map(([kind, count]) => `${CALENDAR_KIND_LABELS[kind as CalendarEvent["kind"]]} ${count}`)
      .join(" · ");
  };

  const openExtra = (event: CalendarEvent, click?: { stopPropagation(): void }) => {
    click?.stopPropagation();
    if (event.kind === "communication") {
      const leadId = event.leadId ?? undefined;
      startComm(leadId ?? null);
      return;
    }
    props.onOpenDayEvent?.(event);
  };

  const dayChip = (event: CalendarEvent) => (
    <button
      key={event.id}
      type="button"
      className={`comms-day-chip kind-${event.kind}`}
      onClick={(click) => openExtra(event, click)}
    >
      <span>{CALENDAR_KIND_LABELS[event.kind]}</span>
      <strong>{event.title}</strong>
      {event.leadName ? <small>{event.leadName}</small> : null}
    </button>
  );

  const agendaItems: Array<
    | { key: string; sort: string; kind: "appointment"; appointment: Appointment }
    | { key: string; sort: string; kind: Exclude<CalendarEvent["kind"], "appointment">; event: CalendarEvent }
  > = [
    ...appointments.filter((row) => dateKeyOf(row.startsAt) >= today).map((row) => ({
      key: `appt-${row.id}`,
      sort: row.startsAt,
      kind: "appointment" as const,
      appointment: row,
    })),
    ...(props.calendarEvents || [])
      .filter((event) => event.kind !== "appointment" && event.dateKey >= today)
      .map((event) => ({
        key: event.id,
        sort: `${event.dateKey}T23:59:00`,
        kind: event.kind as Exclude<CalendarEvent["kind"], "appointment">,
        event,
      })),
  ]
    .sort((a, b) => a.sort.localeCompare(b.sort))
    .slice(0, 60);

  const filteredRecords = communications.filter((row) => {
    if (recordChannel !== "all" && row.channel !== recordChannel) {
      return false;
    }
    const q = recordQuery.trim().toLocaleLowerCase("tr-TR");
    if (!q) {
      return true;
    }
    return `${row.leadName} ${row.summary} ${row.outcome} ${row.nextAction}`.toLocaleLowerCase("tr-TR").includes(q);
  });

  const rowActions = (leadId: number) => (
    <div className="action-row compact">
      <button type="button" className="secondary" onClick={() => openCall(leadId)}>Ara</button>
      <button type="button" className="secondary" onClick={() => openWhatsApp(leadId)}>WhatsApp</button>
      <button type="button" className="secondary" onClick={() => openMail(leadId)}>E-posta</button>
      <button type="button" className="secondary" onClick={() => startAppt(leadId)}>Randevu</button>
      <button type="button" className="secondary" onClick={() => startComm(leadId)}>Kayıt</button>
    </div>
  );

  return (
    <section className="comms-workspace">
      <div className="card-head">
        <div>
          <h2>İletişim merkezi</h2>
          <p className="subtext">Bugün kimi arayacağınız, kimin randevusu ve hangi takibin geciktiği burada.</p>
        </div>
        <div className="action-row compact">
          <button type="button" onClick={() => startComm()}>İletişim kaydet</button>
          <button type="button" className="secondary" onClick={() => startAppt()}>Randevu</button>
        </div>
      </div>

      <div className="tab-strip" role="tablist">
        {PAGE_TABS.map((tab) => (
          <button
            key={tab.id}
            type="button"
            className={page === tab.id ? "active" : ""}
            onClick={() => setPage(tab.id)}
          >
            {tab.label}
          </button>
        ))}
      </div>

      <div className="comms-kpi-grid">
        {kpis.map((item) => (
          <button
            key={item.key}
            type="button"
            className={`mini-stat${kpiFilter === item.key ? " is-active" : ""}`}
            onClick={() => clickKpi(item.key)}
          >
            <span>{item.label}</span>
            <strong>{item.value}</strong>
          </button>
        ))}
      </div>

      {page === "today" ? (
        <div className="comms-today">
          {(kpiFilter === "all" || kpiFilter === "overdueFollowUps") ? (
            <article className="card">
              <h3>Gecikenler</h3>
              {overdueFollows.length === 0 ? <p className="subtext">Geciken takip yok.</p> : overdueFollows.map((row) => (
                <div key={row.id} className="comms-row">
                  <div>
                    <strong>{row.leadName}</strong>
                    <p className="subtext">{labelOf(row.nextAction || "Takip", COMM_ACTION_LABELS)} · {dateKeyOf(row.nextFollowUpAt || row.nextFollowUpDate)}</p>
                  </div>
                  {rowActions(row.leadId)}
                  <button type="button" className="secondary" disabled={props.working} onClick={() => void runAction(props.working, props.setWorking, props.setError, props.setMessage, async () => { await commsApi.completeFollowUp(row); await props.onRefresh(); }, "Takip kapatıldı.")}>Tamamla</button>
                </div>
              ))}
            </article>
          ) : null}
          {(kpiFilter === "all" || kpiFilter === "todayCalls") ? (
            <article className="card">
              <h3>Bugün aranacaklar</h3>
              {todayCalls.length === 0 ? <p className="subtext">Bugün planlı arama yok.</p> : todayCalls.map((row) => (
                <div key={row.id} className="comms-row">
                  <div>
                    <strong>{row.leadName}</strong>
                    <p className="subtext">{formatTime(row.nextFollowUpAt || `${today}T09:00:00`)} · {row.summary}</p>
                  </div>
                  {rowActions(row.leadId)}
                </div>
              ))}
            </article>
          ) : null}
          {(kpiFilter === "all" || kpiFilter === "todayAppointments") ? (
            <article className="card">
              <h3>Bugünkü randevular</h3>
              {todayAppointments.length === 0 ? <p className="subtext">Bugün randevu yok.</p> : todayAppointments.map((row) => (
                <div key={row.id} className="comms-row">
                  <div>
                    <strong>{formatTime(row.startsAt)}–{formatTime(row.endsAt)} · {row.leadName}</strong>
                    <p className="subtext">{labelOf(row.kind, APPT_KIND_LABELS)} · {row.ownerName} · {labelOf(row.status, APPT_STATUS_LABELS)}</p>
                  </div>
                  {rowActions(row.leadId)}
                  <button type="button" className="secondary" onClick={() => setDetailAppt(row)}>Detay</button>
                </div>
              ))}
            </article>
          ) : null}
          {(kpiFilter === "all" || kpiFilter === "staleLeads") ? (
            <article className="card">
              <h3>Uzun süredir iletişim yok</h3>
              {staleLeads.length === 0 ? <p className="subtext">14 günden uzun sessiz aday yok.</p> : staleLeads.slice(0, 20).map((lead) => (
                <div key={lead.id} className="comms-row">
                  <div>
                    <strong>{lead.fullName}</strong>
                    <p className="subtext">{lastTouch.get(lead.id) ? `Son: ${dateKeyOf(lastTouch.get(lead.id) || "")}` : "Hiç iletişim yok"}</p>
                  </div>
                  {rowActions(lead.id)}
                </div>
              ))}
            </article>
          ) : null}
          {(kpiFilter === "all" || kpiFilter === "todayDone") ? (
            <article className="card">
              <h3>Tamamlananlar</h3>
              {todayDone.length === 0 ? <p className="subtext">Bugün tamamlanan kayıt yok.</p> : todayDone.slice(0, 20).map((row) => (
                <div key={"id" in row && "channel" in row ? `c-${row.id}` : `a-${(row as Appointment).id}`} className="comms-row">
                  <div>
                    <strong>{"channel" in row ? row.leadName : (row as Appointment).leadName}</strong>
                    <p className="subtext">{"channel" in row ? `${labelOf(row.channel, COMM_CHANNEL_LABELS)} · ${row.summary}` : `${labelOf((row as Appointment).kind, APPT_KIND_LABELS)} · ${labelOf((row as Appointment).status, APPT_STATUS_LABELS)}`}</p>
                  </div>
                </div>
              ))}
            </article>
          ) : null}
          {(kpiFilter === "all" || kpiFilter === "waitingReply") ? (
            <article className="card">
              <h3>Geri dönüş bekleyenler</h3>
              {waitingReply.length === 0 ? <p className="subtext">Bekleyen yok.</p> : waitingReply.map((row) => (
                <div key={row.id} className="comms-row">
                  <div>
                    <strong>{row.leadName}</strong>
                    <p className="subtext">{row.summary}</p>
                  </div>
                  {rowActions(row.leadId)}
                </div>
              ))}
            </article>
          ) : null}
        </div>
      ) : null}

      {page === "calendar" ? (
        <article className="card">
          <div className="card-head">
            <div>
              <div className="action-row compact">
                <button type="button" className="secondary" onClick={() => setCalCursor(addDaysKey(calCursor, calView === "month" ? -30 : calView === "week" ? -7 : -1))}>‹</button>
                <strong>{calCursor}</strong>
                <button type="button" className="secondary" onClick={() => setCalCursor(addDaysKey(calCursor, calView === "month" ? 30 : calView === "week" ? 7 : 1))}>›</button>
                <button type="button" className="secondary" onClick={() => setCalCursor(today)}>Bugün</button>
              </div>
              <p className="subtext">Randevular saatlidir. Görev, evrak, ödeme, takip ve gün notu aynı günde görünür.</p>
            </div>
            <div className="action-row compact">
              {(["day", "week", "month", "agenda"] as const).map((view) => (
                <button key={view} type="button" className={calView === view ? "" : "secondary"} onClick={() => setCalView(view)}>
                  {view === "day" ? "Gün" : view === "week" ? "Hafta" : view === "month" ? "Ay" : "Agenda"}
                </button>
              ))}
            </div>
          </div>
          {calView === "month" ? (
            <div className="comms-month-grid">
              {["Pzt", "Sal", "Çar", "Per", "Cum", "Cmt", "Paz"].map((label) => <div key={label} className="subtext">{label}</div>)}
              {monthCells.map((cell) => {
                const dayAppts = apptsOn(cell.key);
                const summary = extraSummary(cell.key);
                return (
                  <div
                    key={cell.key}
                    role="button"
                    tabIndex={0}
                    className={`comms-month-cell${cell.key === today ? " is-today" : ""}${cell.inMonth ? "" : " is-muted"}`}
                    onClick={() => {
                      setCalCursor(cell.key);
                      setCalView("day");
                    }}
                    onKeyDown={(event) => {
                      if (event.key === "Enter" || event.key === " ") {
                        event.preventDefault();
                        setCalCursor(cell.key);
                        setCalView("day");
                      }
                    }}
                  >
                    <strong>{Number(cell.key.slice(8))}</strong>
                    {dayAppts.slice(0, 2).map((row) => (
                      <small key={row.id}>{formatTime(row.startsAt)} {row.leadName}</small>
                    ))}
                    {summary ? <small className="comms-month-extra">{summary}</small> : null}
                  </div>
                );
              })}
            </div>
          ) : null}
          {calView === "week" || calView === "day" ? (
            <div className={`comms-week-grid${calView === "day" ? " is-day" : ""}`}>
              {(calView === "day" ? [calCursor] : weekDays).map((day) => (
                <div key={day} className="comms-week-col">
                  <button type="button" className="secondary" onClick={() => startAppt(null, `${day}T10:00:00`, `${day}T11:00:00`)}>
                    {day} + randevu
                  </button>
                  {apptsOn(day).map((row) => (
                    <button key={row.id} type="button" className="comms-appt-block" onClick={() => setDetailAppt(row)}>
                      <strong>{formatTime(row.startsAt)}–{formatTime(row.endsAt)}</strong>
                      <span>{row.leadName}</span>
                      <small>{labelOf(row.kind, APPT_KIND_LABELS)} · {row.ownerName}</small>
                    </button>
                  ))}
                  {extrasOn(day).map((event) => dayChip(event))}
                </div>
              ))}
            </div>
          ) : null}
          {calView === "agenda" ? (
            <div>
              {agendaItems.length === 0 ? (
                <p className="subtext">Yaklaşan randevu veya gün işi yok. Boş bir güne tıklayarak randevu oluşturun.</p>
              ) : agendaItems.map((item) => (
                item.kind === "appointment" ? (
                  <div key={item.key} className="comms-row">
                    <div>
                      <strong>{formatDateTime(item.appointment.startsAt)} · {item.appointment.leadName}</strong>
                      <p className="subtext">{labelOf(item.appointment.kind, APPT_KIND_LABELS)} · {item.appointment.ownerName} · {labelOf(item.appointment.status, APPT_STATUS_LABELS)}</p>
                    </div>
                    <button type="button" className="secondary" onClick={() => setDetailAppt(item.appointment)}>Aç</button>
                  </div>
                ) : (
                  <div key={item.key} className="comms-row">
                    <div>
                      <strong>{item.event.dateKey} · {item.event.title}</strong>
                      <p className="subtext">{CALENDAR_KIND_LABELS[item.event.kind]}{item.event.leadName ? ` · ${item.event.leadName}` : ""}{item.event.subtitle ? ` · ${item.event.subtitle}` : ""}</p>
                    </div>
                    <button type="button" className="secondary" onClick={() => openExtra(item.event)}>Aç</button>
                  </div>
                )
              ))}
            </div>
          ) : null}
        </article>
      ) : null}

      {page === "records" ? (
        <article className="card">
          <div className="card-head">
            <h3>İletişim kayıtları</h3>
            <div className="action-row compact">
              <input value={recordQuery} onChange={(event) => setRecordQuery(event.target.value)} placeholder="Ara…" />
              <select value={recordChannel} onChange={(event) => setRecordChannel(event.target.value)}>
                <option value="all">Tüm kanallar</option>
                {COMMUNICATION_CHANNELS.map((channel) => (
                  <option key={channel} value={channel}>{labelOf(channel, COMM_CHANNEL_LABELS)}</option>
                ))}
              </select>
            </div>
          </div>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Aday</th>
                  <th>Son iletişim</th>
                  <th>Tür</th>
                  <th>Sonuç</th>
                  <th>Sonraki aksiyon</th>
                  <th>Tarih</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {filteredRecords.length === 0 ? (
                  <tr><td colSpan={7} className="comms-table-empty">{props.working ? "Yükleniyor…" : "Kayıt yok. Yeni iletişim ekleyerek başlayın."}</td></tr>
                ) : filteredRecords.slice(0, 80).map((row) => (
                  <tr key={row.id}>
                    <td>{row.leadName}</td>
                    <td>{formatDateTime(row.happenedAt)}</td>
                    <td>{labelOf(row.channel, COMM_CHANNEL_LABELS)}</td>
                    <td>{labelOf(row.outcome || "", COMM_OUTCOME_LABELS)}</td>
                    <td>{labelOf(row.nextAction || "", COMM_ACTION_LABELS)}</td>
                    <td>{dateKeyOf(row.nextFollowUpAt || row.nextFollowUpDate) || "—"}</td>
                    <td>{rowActions(row.leadId)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </article>
      ) : null}

      {commOpen ? (
        <form className="card form-card comms-drawer" onSubmit={(event) => void submitComm(event)}>
          <div className="card-head">
            <h3>İletişim kaydet</h3>
            <button type="button" className="secondary" onClick={() => setCommOpen(false)}>Kapat</button>
          </div>
          <LeadLookupBar
            lookup={lookup}
            leads={scopedLeads}
            teachers={props.teachers}
            variant="form"
            hideClear
            hideTeacher
            leadValue={commForm.leadId != null ? String(commForm.leadId) : ""}
            emptyLeadOption={{ value: "", label: "Seçili değil" }}
            onLeadChange={(value) => setCommForm((previous) => ({ ...previous, leadId: value ? Number(value) : null }))}
            onLookupChange={setLookup}
          />
          <label>
            Tür
            <select value={commForm.channel} onChange={(event) => setCommForm((previous) => ({ ...previous, channel: event.target.value, outcome: outcomesForChannel(event.target.value)[0] }))}>
              {COMMUNICATION_CHANNELS.map((channel) => (
                <option key={channel} value={channel}>{labelOf(channel, COMM_CHANNEL_LABELS)}</option>
              ))}
            </select>
          </label>
          <label>
            Sonuç
            <select value={commForm.outcome} onChange={(event) => setCommForm((previous) => ({ ...previous, outcome: event.target.value }))}>
              {outcomesForChannel(commForm.channel).map((outcome) => (
                <option key={outcome} value={outcome}>{labelOf(outcome, COMM_OUTCOME_LABELS)}</option>
              ))}
            </select>
          </label>
          <label>
            Görüşme özeti
            <textarea value={commForm.summary} onChange={(event) => setCommForm((previous) => ({ ...previous, summary: event.target.value }))} placeholder="Kısa not…" />
          </label>
          <label>
            Sonraki aksiyon
            <select value={commForm.nextAction} onChange={(event) => setCommForm((previous) => ({ ...previous, nextAction: event.target.value }))}>
              {COMMUNICATION_NEXT_ACTIONS.map((action) => (
                <option key={action} value={action}>{labelOf(action, COMM_ACTION_LABELS)}</option>
              ))}
            </select>
          </label>
          <div className="action-row compact">
            {[{ id: "1", label: "Yarın" }, { id: "3", label: "3 gün" }, { id: "7", label: "1 hafta" }, { id: "custom", label: "Özel" }].map((chip) => (
              <button key={chip.id} type="button" className={commForm.followChip === chip.id ? "" : "secondary"} onClick={() => setCommForm((previous) => ({ ...previous, followChip: chip.id as typeof previous.followChip }))}>
                {chip.label}
              </button>
            ))}
          </div>
          {commForm.followChip === "custom" ? (
            <label>
              Takip tarihi
              <input type="datetime-local" value={commForm.followAt} onChange={(event) => setCommForm((previous) => ({ ...previous, followAt: event.target.value }))} />
            </label>
          ) : null}
          <button type="submit" disabled={props.working}>{props.working ? "Kaydediliyor..." : "Kaydet"}</button>
        </form>
      ) : null}

      {apptOpen ? (
        <form className="card form-card comms-drawer" onSubmit={(event) => void submitAppt(event)}>
          <div className="card-head">
            <h3>{apptForm.id ? "Randevuyu düzenle" : "Yeni randevu"}</h3>
            <button type="button" className="secondary" onClick={() => setApptOpen(false)}>Kapat</button>
          </div>
          <LeadLookupBar
            lookup={lookup}
            leads={scopedLeads}
            teachers={props.teachers}
            variant="form"
            hideClear
            hideTeacher
            leadValue={apptForm.leadId != null ? String(apptForm.leadId) : ""}
            emptyLeadOption={{ value: "", label: "Seçili değil" }}
            onLeadChange={(value) => setApptForm((previous) => ({ ...previous, leadId: value ? Number(value) : null }))}
            onLookupChange={setLookup}
          />
          <label>
            Tip
            <select value={apptForm.kind} onChange={(event) => setApptForm((previous) => ({ ...previous, kind: event.target.value }))}>
              {APPOINTMENT_KINDS.map((kind) => (
                <option key={kind} value={kind}>{labelOf(kind, APPT_KIND_LABELS)}</option>
              ))}
            </select>
          </label>
          <label>
            Yöntem
            <select value={apptForm.mode} onChange={(event) => setApptForm((previous) => ({ ...previous, mode: event.target.value }))}>
              {APPOINTMENT_MODES.map((mode) => (
                <option key={mode} value={mode}>{mode}</option>
              ))}
            </select>
          </label>
          <label>
            Sorumlu
            <select value={apptForm.ownerId} onChange={(event) => setApptForm((previous) => ({ ...previous, ownerId: event.target.value }))}>
              <option value="">Seçin</option>
              {ownerOptions.map((teacher) => (
                <option key={teacher.id} value={teacher.id}>{teacher.displayName}</option>
              ))}
            </select>
          </label>
          <label>
            Başlangıç
            <input type="datetime-local" value={apptForm.startsAt} onChange={(event) => setApptForm((previous) => ({ ...previous, startsAt: event.target.value }))} />
          </label>
          <label>
            Bitiş
            <input type="datetime-local" value={apptForm.endsAt} onChange={(event) => setApptForm((previous) => ({ ...previous, endsAt: event.target.value }))} />
          </label>
          <label>
            Durum
            <select value={apptForm.status} onChange={(event) => setApptForm((previous) => ({ ...previous, status: event.target.value }))}>
              {APPOINTMENT_STATUSES.map((status) => (
                <option key={status} value={status}>{labelOf(status, APPT_STATUS_LABELS)}</option>
              ))}
            </select>
          </label>
          <label>
            Hatırlatma
            <select value={apptForm.reminderMinutes} onChange={(event) => setApptForm((previous) => ({ ...previous, reminderMinutes: Number(event.target.value) }))}>
              {APPOINTMENT_REMINDER_MINUTES.map((minutes) => (
                <option key={minutes} value={minutes}>{minutes === 1440 ? "1 gün önce" : `${minutes} dk önce`}</option>
              ))}
            </select>
          </label>
          <label>
            Not
            <textarea value={apptForm.notes} onChange={(event) => setApptForm((previous) => ({ ...previous, notes: event.target.value }))} />
          </label>
          <button type="submit" disabled={props.working}>{props.working ? "Kaydediliyor..." : "Kaydet"}</button>
        </form>
      ) : null}

      {detailAppt ? (
        <article className="card comms-drawer">
          <div className="card-head">
            <h3>{detailAppt.leadName}</h3>
            <button type="button" className="secondary" onClick={() => setDetailAppt(null)}>Kapat</button>
          </div>
          <p>{formatDateTime(detailAppt.startsAt)} – {formatTime(detailAppt.endsAt)}</p>
          <p className="subtext">{labelOf(detailAppt.kind, APPT_KIND_LABELS)} · {detailAppt.mode} · {detailAppt.ownerName}</p>
          <p className="subtext">{labelOf(detailAppt.status, APPT_STATUS_LABELS)}</p>
          {detailAppt.notes ? <p>{detailAppt.notes}</p> : null}
          <div className="action-row compact">
            <button type="button" className="secondary" onClick={() => {
              setApptForm({
                id: detailAppt.id,
                leadId: detailAppt.leadId,
                ownerId: detailAppt.ownerId,
                kind: detailAppt.kind,
                mode: detailAppt.mode,
                startsAt: toLocalInput(detailAppt.startsAt),
                endsAt: toLocalInput(detailAppt.endsAt),
                status: detailAppt.status,
                notes: detailAppt.notes,
                reminderMinutes: detailAppt.reminderMinutes,
              });
              setApptOpen(true);
            }}>Düzenle</button>
            <button type="button" className="secondary" onClick={() => void changeApptStatus(detailAppt, "onaylandi")}>Onayla</button>
            <button type="button" className="secondary" onClick={() => void changeApptStatus(detailAppt, "gorusme_basladi")}>Görüşme başladı</button>
            <button type="button" onClick={() => void changeApptStatus(detailAppt, "tamamlandi")}>Tamamlandı</button>
            <button type="button" className="danger" onClick={() => void changeApptStatus(detailAppt, "iptal")}>İptal</button>
            <button type="button" className="secondary" onClick={() => void changeApptStatus(detailAppt, "gelmedi")}>Gelmedi</button>
            <button type="button" className="secondary" onClick={() => void changeApptStatus(detailAppt, "ertelendi")}>Ertele</button>
          </div>
        </article>
      ) : null}

      {completeOpen ? (
        <form className="card form-card comms-drawer" onSubmit={(event) => void submitComplete(event)}>
          <div className="card-head">
            <h3>Görüşme sonucu</h3>
            <button type="button" className="secondary" onClick={() => setCompleteOpen(null)}>Kapat</button>
          </div>
          <p className="subtext">{completeOpen.leadName} · {labelOf(completeOpen.kind, APPT_KIND_LABELS)}</p>
          <label>
            Sonuç
            <select value={completeOutcome} onChange={(event) => setCompleteOutcome(event.target.value)}>
              {APPOINTMENT_OUTCOMES.map((outcome) => (
                <option key={outcome} value={outcome}>{outcome}</option>
              ))}
            </select>
          </label>
          <label>
            Sonraki aksiyon
            <select value={completeNext} onChange={(event) => setCompleteNext(event.target.value)}>
              {COMMUNICATION_NEXT_ACTIONS.map((action) => (
                <option key={action} value={action}>{labelOf(action, COMM_ACTION_LABELS)}</option>
              ))}
            </select>
          </label>
          <label>
            Takip tarihi
            <input type="date" value={completeFollow} onChange={(event) => setCompleteFollow(event.target.value)} />
          </label>
          <button type="submit" disabled={props.working}>Kaydet</button>
        </form>
      ) : null}
    </section>
  );
};
