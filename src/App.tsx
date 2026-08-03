import { useEffect, useMemo, useState } from "react";
import type { CSSProperties, ChangeEvent, FormEvent } from "react";
import { createPortal } from "react-dom";
import "./App.css";
import { crmApi } from "./lib/crmApi";
import {
  buildCalendarEvents,
  buildReminderNotificationKey,
  CALENDAR_KIND_LABELS,
  getMonthGrid,
  groupEventsByDate,
  loadNotifiedReminderKeys,
  saveNotifiedReminderKeys,
  todayDateKey,
  type CalendarEvent,
} from "./lib/calendarEvents";
import type {
  AddStudentNoteAttachmentsResult,
  ApplyRequiredDocumentTemplatesResult,
  BootstrapPayload,
  CreateCommunicationLogInput,
  CreateDocumentAttachmentInput,
  CreateChecklistItemInput,
  CreateLeadInput,
  CreatePaymentInstallmentInput,
  CreateStudentNoteInput,
  FinanceReportMode,
  InstitutionTone,
  ImportLeadsResult,
  CreateTaskInput,
  ManagedBackupFile,
  PaymentInstallment,
  SaveScholarshipInput,
  Stage,
  UpdateStudentNoteInput,
  UpdateReportSettingsInput,
  AuthSession,
  CrmUser,
  UserRole,
  CreateUserInput,
  CreateBranchInput,
  Branch,
} from "./types/crm";

type ActiveTab =
  | "dashboard"
  | "calendar"
  | "leads"
  | "dataOps"
  | "tasks"
  | "communication"
  | "documents"
  | "studentNotes"
  | "checklist"
  | "finance"
  | "activity"
  | "backup"
  | "settings";

const ADMIN_TABS: ActiveTab[] = [
  "dashboard",
  "calendar",
  "leads",
  "dataOps",
  "tasks",
  "communication",
  "documents",
  "studentNotes",
  "checklist",
  "finance",
  "activity",
  "backup",
  "settings",
];

const TEACHER_TABS: ActiveTab[] = [
  "dashboard",
  "calendar",
  "leads",
  "tasks",
  "communication",
  "documents",
  "studentNotes",
  "checklist",
];

const TAB_LABELS: Record<ActiveTab, string> = {
  dashboard: "Dashboard",
  calendar: "Takvim",
  leads: "Öğrenci Adayları",
  dataOps: "Veri Operasyonları",
  tasks: "Görevler",
  communication: "İletişim",
  documents: "Evrak Merkezi",
  studentNotes: "Öğrenci Notları",
  checklist: "Başvuru Checklist",
  finance: "Burs ve Ödeme",
  activity: "Aktivite",
  backup: "Yedekleme",
  settings: "Ayarlar",
};

const ROLE_LABELS: Record<UserRole, string> = {
  admin: "Yönetici",
  teacher: "Öğretmen",
};
type PaymentFilter = "all" | "pending" | "overdue" | "upcoming" | "paid";
type CommunicationFilter = "all" | "today" | "upcoming" | "withFollowUp" | "noFollowUp";
type ActivityEntityFilter =
  | "all"
  | "lead"
  | "task"
  | "communication"
  | "document"
  | "student_note"
  | "checklist"
  | "scholarship"
  | "payment"
  | "report"
  | "backup"
  | "system";
const UPCOMING_DUE_DAYS = 3;

interface DashboardDeadlineItem {
  key: string;
  kind: "checklist" | "payment";
  entityId: number;
  leadId: number;
  leadName: string;
  title: string;
  dueDate: string;
  amount?: number;
}

const EMPTY_LEAD: CreateLeadInput = {
  fullName: "",
  phone: "",
  email: "",
  parentName: "",
  studentLevel: "",
  targetCountry: "",
  programType: "Yurt Disi Egitim Danismanligi",
  stage: "Kesfet",
  source: "Web Form",
  notes: "",
};

const EMPTY_TASK: CreateTaskInput = {
  title: "",
  owner: "Yönetici",
  dueDate: "",
  leadId: null,
};

interface ChecklistFormState extends Omit<CreateChecklistItemInput, "leadId"> {
  leadId: number | null;
}

const EMPTY_CHECKLIST: ChecklistFormState = {
  leadId: null,
  title: "",
  dueDate: "",
};

interface ScholarshipFormState extends Omit<SaveScholarshipInput, "leadId"> {
  leadId: number | null;
}

const EMPTY_SCHOLARSHIP: ScholarshipFormState = {
  leadId: null,
  scholarshipType: "Basari Bursu",
  scholarshipPercent: 0,
  scholarshipAmount: 0,
  status: "Degerlendirme",
  notes: "",
};

interface PaymentFormState extends Omit<CreatePaymentInstallmentInput, "leadId"> {
  leadId: number | null;
}

const EMPTY_PAYMENT: PaymentFormState = {
  leadId: null,
  title: "",
  amount: 0,
  dueDate: "",
};

interface DocumentFormState extends Omit<CreateDocumentAttachmentInput, "leadId" | "checklistItemId"> {
  leadId: number | null;
  checklistItemId: number | null;
}

const EMPTY_DOCUMENT: DocumentFormState = {
  leadId: null,
  checklistItemId: null,
  title: "",
};

interface DocumentPreviewState {
  attachmentId: number;
  kind: "image" | "pdf" | "text" | "unsupported";
  fileName: string;
  title: string;
  dataUrl?: string;
  textContent?: string;
  message?: string;
}

interface StudentNoteFormState extends Omit<CreateStudentNoteInput, "leadId" | "authorName"> {
  leadId: number | null;
}

const EMPTY_STUDENT_NOTE: StudentNoteFormState = {
  leadId: null,
  title: "",
  content: "",
};

type RequiredTemplateStatus = "uploaded" | "waitingUpload" | "doneWithoutDocument" | "notAdded";

interface CommunicationFormState extends Omit<CreateCommunicationLogInput, "leadId"> {
  leadId: number | null;
}

const EMPTY_COMMUNICATION: CommunicationFormState = {
  leadId: null,
  channel: "Telefon",
  direction: "Giden",
  summary: "",
  notes: "",
  happenedAt: "",
  nextFollowUpDate: "",
};

const STAGE_LABELS: Record<Stage, string> = {
  Kesfet: "Keşfet",
  Hazirlan: "Hazırlan",
  "Uret ve Gelistir": "Üret ve Geliştir",
  "Basvur ve Yerles": "Başvur ve Yerleş",
};

const SCHOLARSHIP_STATUS_LABELS: Record<NonNullable<SaveScholarshipInput["status"]>, string> = {
  Degerlendirme: "Değerlendirme",
  Onaylandi: "Onaylandı",
  Reddedildi: "Reddedildi",
};

const SCHOLARSHIP_TYPE_LABELS: Record<string, string> = {
  "Basari Bursu": "Başarı Bursu",
  "Ihtiyac Bursu": "İhtiyaç Bursu",
  Kampanya: "Kampanya",
  Diger: "Diğer",
};

const PROGRAM_LABELS: Record<string, string> = {
  "Bambu Kariyer Sistemi": "Bambu Kariyer Sistemi",
  "IC Uluslararasi Akademik Hazirlik": "IC Uluslararası Akademik Hazırlık",
  "Yurt Disi Egitim Danismanligi": "Yurt Dışı Eğitim Danışmanlığı",
  "Pearson BTEC HND": "Pearson BTEC HND",
  "Summer Accelerator": "Summer Accelerator",
};

const SOURCE_LABELS: Record<string, string> = {
  "Web Form": "Web Form",
  Instagram: "Instagram",
  Referans: "Referans",
  Telefon: "Telefon",
  "Yuz yuze gorusme": "Yüz yüze görüşme",
  "Envanter Formu": "Envanter Formu",
};

const BACKUP_KIND_LABELS: Record<ManagedBackupFile["kind"], string> = {
  auto: "Otomatik",
  manual: "Manuel",
};

const ACTIVITY_ENTITY_LABELS: Record<string, string> = {
  lead: "Aday",
  task: "Görev",
  communication: "İletişim",
  document: "Evrak",
  student_note: "Öğrenci Notu",
  checklist: "Checklist",
  scholarship: "Burs",
  payment: "Ödeme",
  report: "Rapor",
  backup: "Yedekleme",
  system: "Sistem",
};

const ACTIVITY_ENTITY_FILTER_OPTIONS: Array<{
  value: Exclude<ActivityEntityFilter, "all">;
  label: string;
}> = [
  { value: "lead", label: ACTIVITY_ENTITY_LABELS.lead },
  { value: "task", label: ACTIVITY_ENTITY_LABELS.task },
  { value: "communication", label: ACTIVITY_ENTITY_LABELS.communication },
  { value: "document", label: ACTIVITY_ENTITY_LABELS.document },
  { value: "student_note", label: ACTIVITY_ENTITY_LABELS.student_note },
  { value: "checklist", label: ACTIVITY_ENTITY_LABELS.checklist },
  { value: "scholarship", label: ACTIVITY_ENTITY_LABELS.scholarship },
  { value: "payment", label: ACTIVITY_ENTITY_LABELS.payment },
  { value: "report", label: ACTIVITY_ENTITY_LABELS.report },
  { value: "backup", label: ACTIVITY_ENTITY_LABELS.backup },
  { value: "system", label: ACTIVITY_ENTITY_LABELS.system },
];

const COMMUNICATION_CHANNEL_LABELS: Record<string, string> = {
  Telefon: "Telefon",
  WhatsApp: "WhatsApp",
  "E-posta": "E-posta",
  Toplanti: "Toplantı",
  SMS: "SMS",
  Diger: "Diğer",
};

const REQUIRED_TEMPLATE_STATUS_LABELS: Record<RequiredTemplateStatus, string> = {
  uploaded: "Dosya yüklendi",
  waitingUpload: "Checklist var / dosya bekleniyor",
  doneWithoutDocument: "Checklist tamamlı / dosya eksik",
  notAdded: "Checklist eklenmemiş",
};

const INSTITUTION_TONE_LABELS: Record<InstitutionTone, string> = {
  Kurumsal: "Kurumsal",
  Samimi: "Samimi",
  Resmi: "Resmi",
};

type ReportSettingsFormState = UpdateReportSettingsInput;

const DEFAULT_REPORT_SETTINGS_FORM: ReportSettingsFormState = {
  advisorName: "Kuluçka Danışman Ekibi",
  organizationName: "Kuluçka Kariyer Hızlandırma Merkezi",
  signatureNote: "Her Adımda Yanında! - Onay ve İmza Alanı",
  logoDataUrl: "",
  institutionTone: "Kurumsal",
  studentTerm: "Öğrenci",
  candidateTerm: "Aday",
  parentTerm: "Veli",
  advisorTerm: "Danışman",
  parentReportIntro:
    "Bu rapor, öğrenci sürecinin mevcut durumunu veli ile şeffaf ve düzenli biçimde paylaşmak amacıyla hazırlanmıştır. Kuluçka yaklaşımıyla her adım planlı ve ölçülebilir şekilde takip edilir.",
  financeReportIntro:
    "Bu rapor, burs ve ödeme planı sürecini net ve anlaşılır şekilde bilgilendirmek amacıyla hazırlanmıştır. Finansal süreç, kurum standartlarına uygun şekilde izlenir.",
  managerReportIntro:
    "Bu yönetici özeti, mevcut dönem performansını izlemek ve operasyonel kararları desteklemek için hazırlanmıştır. Kurumsal kimlik ve raporlama standartlarıyla uyumludur.",
  reportFooterNote: "Bu rapor Kuluçka Kariyer Hızlandırma Merkezi için otomatik oluşturulmuştur.",
};

const getLabel = (value: string, map: Record<string, string>) => map[value] ?? value;
const getOwnerLabel = (owner: string) => {
  if (owner === "Yonetici" || owner === "Yönetici") {
    return "Yönetici";
  }
  return owner;
};

const formatDate = (value: string) => {
  if (!value) {
    return "-";
  }

  const date = new Date(value);
  if (Number.isNaN(date.valueOf())) {
    return value;
  }

  return date.toLocaleString("tr-TR", {
    dateStyle: "short",
    timeStyle: "short",
  });
};

const formatCurrency = (value: number) => `${value.toLocaleString("tr-TR")} TL`;
const formatPercent = (value: number) =>
  `%${value.toLocaleString("tr-TR", {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  })}`;
const normalizeForMatch = (value: string) =>
  value.trim().toLocaleLowerCase("tr-TR").replace(/\s+/g, " ");

const formatMinutesAsInterval = (minutes: number) => {
  if (minutes % 60 === 0) {
    return `${minutes / 60} saatte bir`;
  }
  return `${minutes} dakikada bir`;
};

const formatRelativeTime = (value: string | null) => {
  if (!value) {
    return "Henüz oluşturulmadı";
  }

  const targetTime = new Date(value).getTime();
  if (Number.isNaN(targetTime)) {
    return "-";
  }

  const diffMinutes = Math.round((targetTime - Date.now()) / 60000);
  const absMinutes = Math.abs(diffMinutes);

  let label = `${absMinutes} dakika`;
  if (absMinutes >= 60) {
    const hours = Math.floor(absMinutes / 60);
    const minutes = absMinutes % 60;
    label = minutes > 0 ? `${hours} saat ${minutes} dakika` : `${hours} saat`;
  }
  if (absMinutes >= 60 * 24) {
    const days = Math.floor(absMinutes / (60 * 24));
    const hours = Math.floor((absMinutes % (60 * 24)) / 60);
    label = hours > 0 ? `${days} gün ${hours} saat` : `${days} gün`;
  }

  return diffMinutes >= 0 ? `${label} sonra` : `${label} önce`;
};

const parseDateInput = (value: string) => {
  if (!value) {
    return null;
  }

  const [year, month, day] = value.split("-").map(Number);
  if (!year || !month || !day) {
    return null;
  }

  return new Date(year, month - 1, day);
};

const getDayDifferenceFromReference = (value: string, referenceDate: Date) => {
  const dueDate = parseDateInput(value);
  if (!dueDate) {
    return null;
  }

  const normalizedDueDate = new Date(dueDate.getFullYear(), dueDate.getMonth(), dueDate.getDate());
  const normalizedReferenceDate = new Date(
    referenceDate.getFullYear(),
    referenceDate.getMonth(),
    referenceDate.getDate(),
  );

  return Math.round(
    (normalizedDueDate.getTime() - normalizedReferenceDate.getTime()) / (24 * 60 * 60 * 1000),
  );
};

const getMonthKey = (value: string) => {
  const parsed = parseDateInput(value);
  if (!parsed) {
    return "Tarihsiz";
  }

  return `${parsed.getFullYear()}-${String(parsed.getMonth() + 1).padStart(2, "0")}`;
};

const formatMonthKey = (key: string) => {
  if (key === "Tarihsiz") {
    return key;
  }

  const [year, month] = key.split("-").map(Number);
  if (!year || !month) {
    return key;
  }

  return new Date(year, month - 1, 1).toLocaleDateString("tr-TR", {
    year: "numeric",
    month: "long",
  });
};

const formatMonthKeyShort = (key: string) => {
  if (key === "Tarihsiz") {
    return key;
  }

  const [year, month] = key.split("-").map(Number);
  if (!year || !month) {
    return key;
  }

  return new Date(year, month - 1, 1).toLocaleDateString("tr-TR", {
    year: "2-digit",
    month: "short",
  });
};

const isPaymentOverdue = (payment: PaymentInstallment, referenceDate: Date) => {
  if (payment.isPaid) {
    return false;
  }

  const dayDifference = getDayDifferenceFromReference(payment.dueDate, referenceDate);
  if (dayDifference === null) {
    return false;
  }

  return dayDifference < 0;
};

const isPaymentUpcoming = (
  payment: PaymentInstallment,
  referenceDate: Date,
  dueInDays: number,
) => {
  if (payment.isPaid) {
    return false;
  }

  const dayDifference = getDayDifferenceFromReference(payment.dueDate, referenceDate);
  if (dayDifference === null) {
    return false;
  }

  return dayDifference >= 0 && dayDifference <= dueInDays;
};

const escapeCsvValue = (value: string | number) => {
  const normalized = String(value ?? "");
  if (/[",\n]/.test(normalized)) {
    return `"${normalized.replace(/"/g, '""')}"`;
  }
  return normalized;
};

const downloadCsv = (fileName: string, rows: Array<Array<string | number>>) => {
  const csvBody = rows.map((row) => row.map(escapeCsvValue).join(",")).join("\n");
  const blob = new Blob([`\uFEFF${csvBody}`], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  link.click();
  URL.revokeObjectURL(url);
};

function App() {
  const [session, setSession] = useState<AuthSession | null>(null);
  const [bootstrap, setBootstrap] = useState<BootstrapPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [working, setWorking] = useState(false);
  const [loginUsername, setLoginUsername] = useState("admin");
  const [loginPassword, setLoginPassword] = useState("");
  const [activeTab, setActiveTab] = useState<ActiveTab>("dashboard");
  const [calendarMonth, setCalendarMonth] = useState(() => {
    const now = new Date();
    return { year: now.getFullYear(), monthIndex: now.getMonth() };
  });
  const [selectedCalendarDay, setSelectedCalendarDay] = useState(() => todayDateKey());
  const [leadForm, setLeadForm] = useState<CreateLeadInput>(EMPTY_LEAD);
  const [taskForm, setTaskForm] = useState<CreateTaskInput>(EMPTY_TASK);
  const [taskLeadFilter, setTaskLeadFilter] = useState<string>("all");
  const [documentForm, setDocumentForm] = useState<DocumentFormState>(EMPTY_DOCUMENT);
  const [documentLeadFilter, setDocumentLeadFilter] = useState<string>("all");
  const [documentPreview, setDocumentPreview] = useState<DocumentPreviewState | null>(null);
  const [previewAttachmentId, setPreviewAttachmentId] = useState<number | null>(null);
  const [studentNoteForm, setStudentNoteForm] = useState<StudentNoteFormState>(EMPTY_STUDENT_NOTE);
  const [studentNoteLeadFilter, setStudentNoteLeadFilter] = useState<string>("all");
  const [editingStudentNoteId, setEditingStudentNoteId] = useState<number | null>(null);
  const [studentNoteEditorFullscreen, setStudentNoteEditorFullscreen] = useState(false);
  const [studentNoteUploadTargetId, setStudentNoteUploadTargetId] = useState<number | null>(null);
  const [studentNoteOpenAttachmentId, setStudentNoteOpenAttachmentId] = useState<number | null>(null);
  const [studentNoteDeleteAttachmentId, setStudentNoteDeleteAttachmentId] = useState<number | null>(null);
  const [communicationForm, setCommunicationForm] = useState<CommunicationFormState>(
    EMPTY_COMMUNICATION,
  );
  const [communicationFilter, setCommunicationFilter] = useState<CommunicationFilter>("all");
  const [communicationLeadFilter, setCommunicationLeadFilter] = useState<string>("all");
  const [financeReportLeadId, setFinanceReportLeadId] = useState<number | null>(null);
  const [financeReportMode, setFinanceReportMode] = useState<FinanceReportMode>("parent");
  const [checklistForm, setChecklistForm] = useState<ChecklistFormState>(EMPTY_CHECKLIST);
  const [checklistLeadFilter, setChecklistLeadFilter] = useState<string>("all");
  const [scholarshipForm, setScholarshipForm] = useState<ScholarshipFormState>(EMPTY_SCHOLARSHIP);
  const [paymentForm, setPaymentForm] = useState<PaymentFormState>(EMPTY_PAYMENT);
  const [paymentFilter, setPaymentFilter] = useState<PaymentFilter>("all");
  const [activityEntityFilter, setActivityEntityFilter] = useState<ActivityEntityFilter>("all");
  const [activityLeadFilter, setActivityLeadFilter] = useState<string>("all");
  const [activityBranchFilter, setActivityBranchFilter] = useState<string>("all");
  const [duplicateMergeTargetMap, setDuplicateMergeTargetMap] = useState<Record<string, number>>({});
  const [lastImportSummary, setLastImportSummary] = useState<ImportLeadsResult["summary"]>(null);
  const [reportSettingsDraft, setReportSettingsDraft] = useState<ReportSettingsFormState>(
    DEFAULT_REPORT_SETTINGS_FORM,
  );
  const [highlightLeadId, setHighlightLeadId] = useState<number | null>(null);
  const [backupRetentionDraft, setBackupRetentionDraft] = useState<number>(30);
  const [watermarkIntensityDraft, setWatermarkIntensityDraft] = useState<number>(45);
  const [newUserForm, setNewUserForm] = useState<CreateUserInput>({
    username: "",
    password: "",
    displayName: "",
    role: "teacher",
    branchId: null,
  });
  const [newBranchForm, setNewBranchForm] = useState<CreateBranchInput>({
    name: "",
    city: "",
    code: "",
  });
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  useEffect(() => {
    void initializeApp();
  }, []);

  useEffect(() => {
    if (!session) {
      return;
    }

    const allowedTabs = session.role === "admin" ? ADMIN_TABS : TEACHER_TABS;
    if (!allowedTabs.includes(activeTab)) {
      setActiveTab("dashboard");
    }
  }, [session, activeTab]);

  useEffect(() => {
    if (!message) {
      return;
    }

    const timer = window.setTimeout(() => setMessage(""), 3500);
    return () => window.clearTimeout(timer);
  }, [message]);

  useEffect(() => {
    if (!highlightLeadId) {
      return;
    }

    const timer = window.setTimeout(() => setHighlightLeadId(null), 5000);
    return () => window.clearTimeout(timer);
  }, [highlightLeadId]);

  useEffect(() => {
    if (!bootstrap) {
      return;
    }

    setLeadForm((previous) => ({
      ...previous,
      programType: bootstrap.metadata.programs.includes(previous.programType)
        ? previous.programType
        : (bootstrap.metadata.programs[0] ?? previous.programType),
      stage: bootstrap.metadata.stages.includes(previous.stage)
        ? previous.stage
        : (bootstrap.metadata.stages[0] ?? previous.stage),
      source: bootstrap.metadata.sources.includes(previous.source)
        ? previous.source
        : (bootstrap.metadata.sources[0] || "Web Form"),
    }));

    setDocumentForm((previous) => {
      const leadExists = bootstrap.leads.some((lead) => lead.id === previous.leadId);
      const resolvedLeadId = leadExists ? previous.leadId : (bootstrap.leads[0]?.id ?? null);
      const checklistExists = bootstrap.checklistItems.some(
        (item) => item.id === previous.checklistItemId && item.leadId === resolvedLeadId,
      );

      return {
        ...previous,
        leadId: resolvedLeadId,
        checklistItemId: checklistExists ? previous.checklistItemId : null,
      };
    });

    setStudentNoteForm((previous) => {
      const leadExists = bootstrap.leads.some((lead) => lead.id === previous.leadId);
      return {
        ...previous,
        leadId: leadExists ? previous.leadId : (bootstrap.leads[0]?.id ?? null),
      };
    });

    setCommunicationForm((previous) => {
      const leadExists = bootstrap.leads.some((lead) => lead.id === previous.leadId);
      const fallbackChannel = bootstrap.metadata.communicationChannels[0] ?? "Telefon";
      const fallbackDirection = bootstrap.metadata.communicationDirections[0] ?? "Giden";

      return {
        ...previous,
        leadId: leadExists ? previous.leadId : (bootstrap.leads[0]?.id ?? null),
        channel: bootstrap.metadata.communicationChannels.includes(previous.channel ?? "")
          ? previous.channel
          : fallbackChannel,
        direction: bootstrap.metadata.communicationDirections.includes(previous.direction ?? "Giden")
          ? previous.direction
          : fallbackDirection,
      };
    });

    setChecklistForm((previous) => {
      const leadExists = bootstrap.leads.some((lead) => lead.id === previous.leadId);
      return {
        ...previous,
        leadId: leadExists ? previous.leadId : (bootstrap.leads[0]?.id ?? null),
      };
    });

    setScholarshipForm((previous) => {
      const leadExists = bootstrap.leads.some((lead) => lead.id === previous.leadId);
      return {
        ...previous,
        leadId: leadExists ? previous.leadId : (bootstrap.leads[0]?.id ?? null),
        scholarshipType:
          previous.scholarshipType &&
          bootstrap.metadata.scholarshipTypes.includes(previous.scholarshipType)
            ? previous.scholarshipType
            : (bootstrap.metadata.scholarshipTypes[0] ?? "Basari Bursu"),
        status:
          previous.status &&
          bootstrap.metadata.scholarshipStatuses.includes(previous.status)
            ? previous.status
            : (bootstrap.metadata.scholarshipStatuses[0] ?? "Degerlendirme"),
      };
    });

    setPaymentForm((previous) => {
      const leadExists = bootstrap.leads.some((lead) => lead.id === previous.leadId);
      return {
        ...previous,
        leadId: leadExists ? previous.leadId : (bootstrap.leads[0]?.id ?? null),
      };
    });

    setFinanceReportLeadId((previous) => {
      const leadExists = bootstrap.leads.some((lead) => lead.id === previous);
      return leadExists ? previous : (bootstrap.leads[0]?.id ?? null);
    });

    setBackupRetentionDraft(bootstrap.metadata.backupSettings.autoBackupRetention);
    setReportSettingsDraft(bootstrap.metadata.reportSettings);
    setWatermarkIntensityDraft(bootstrap.metadata.uiSettings.watermarkIntensity);
  }, [bootstrap]);

  useEffect(() => {
    if (!bootstrap) {
      setDuplicateMergeTargetMap({});
      return;
    }

    setDuplicateMergeTargetMap((previous) => {
      const next: Record<string, number> = {};
      let changed = false;

      for (const group of bootstrap.duplicateLeadGroups) {
        const fallbackTargetId = group.leads[0]?.id;
        if (!fallbackTargetId) {
          continue;
        }

        const currentTargetId = previous[group.id];
        const hasCurrentTarget = group.leads.some((lead) => lead.id === currentTargetId);
        const resolvedTargetId = hasCurrentTarget ? currentTargetId : fallbackTargetId;
        next[group.id] = resolvedTargetId;

        if (resolvedTargetId !== currentTargetId) {
          changed = true;
        }
      }

      if (Object.keys(previous).some((groupId) => !Object.hasOwn(next, groupId))) {
        changed = true;
      }

      return changed ? next : previous;
    });
  }, [bootstrap]);

  useEffect(() => {
    if (!bootstrap || activityLeadFilter === "all") {
      return;
    }

    const leadId = Number(activityLeadFilter);
    if (!Number.isInteger(leadId)) {
      setActivityLeadFilter("all");
      return;
    }

    const exists = bootstrap.leads.some((lead) => lead.id === leadId);
    if (!exists) {
      setActivityLeadFilter("all");
    }
  }, [bootstrap, activityLeadFilter]);

  useEffect(() => {
    if (!bootstrap || activityBranchFilter === "all") {
      return;
    }

    const exists = bootstrap.branches.some((branch) => branch.id === activityBranchFilter);
    if (!exists) {
      setActivityBranchFilter("all");
    }
  }, [bootstrap, activityBranchFilter]);

  useEffect(() => {
    if (!bootstrap || taskLeadFilter === "all") {
      return;
    }

    const leadId = Number(taskLeadFilter);
    if (!Number.isInteger(leadId)) {
      setTaskLeadFilter("all");
      return;
    }

    const exists = bootstrap.leads.some((lead) => lead.id === leadId);
    if (!exists) {
      setTaskLeadFilter("all");
    }
  }, [bootstrap, taskLeadFilter]);

  useEffect(() => {
    if (!bootstrap || communicationLeadFilter === "all") {
      return;
    }

    const leadId = Number(communicationLeadFilter);
    if (!Number.isInteger(leadId)) {
      setCommunicationLeadFilter("all");
      return;
    }

    const exists = bootstrap.leads.some((lead) => lead.id === leadId);
    if (!exists) {
      setCommunicationLeadFilter("all");
    }
  }, [bootstrap, communicationLeadFilter]);

  useEffect(() => {
    if (!bootstrap || documentLeadFilter === "all") {
      return;
    }

    const leadId = Number(documentLeadFilter);
    if (!Number.isInteger(leadId)) {
      setDocumentLeadFilter("all");
      return;
    }

    const exists = bootstrap.leads.some((lead) => lead.id === leadId);
    if (!exists) {
      setDocumentLeadFilter("all");
    }
  }, [bootstrap, documentLeadFilter]);

  useEffect(() => {
    if (!bootstrap || studentNoteLeadFilter === "all") {
      return;
    }

    const leadId = Number(studentNoteLeadFilter);
    if (!Number.isInteger(leadId)) {
      setStudentNoteLeadFilter("all");
      return;
    }

    const exists = bootstrap.leads.some((lead) => lead.id === leadId);
    if (!exists) {
      setStudentNoteLeadFilter("all");
    }
  }, [bootstrap, studentNoteLeadFilter]);

  useEffect(() => {
    if (!bootstrap || checklistLeadFilter === "all") {
      return;
    }

    const leadId = Number(checklistLeadFilter);
    if (!Number.isInteger(leadId)) {
      setChecklistLeadFilter("all");
      return;
    }

    const exists = bootstrap.leads.some((lead) => lead.id === leadId);
    if (!exists) {
      setChecklistLeadFilter("all");
    }
  }, [bootstrap, checklistLeadFilter]);

  useEffect(() => {
    if (!bootstrap || !documentPreview) {
      return;
    }

    const exists = bootstrap.documents.some((document) => document.id === documentPreview.attachmentId);
    if (!exists) {
      setDocumentPreview(null);
    }
  }, [bootstrap, documentPreview]);

  useEffect(() => {
    if (!bootstrap || !editingStudentNoteId) {
      return;
    }

    const noteExists = bootstrap.studentNotes.some((note) => note.id === editingStudentNoteId);
    if (!noteExists) {
      setEditingStudentNoteId(null);
      setStudentNoteForm((previous) => ({
        ...previous,
        title: "",
        content: "",
      }));
    }
  }, [bootstrap, editingStudentNoteId]);

  useEffect(() => {
    if (activeTab !== "studentNotes" && studentNoteEditorFullscreen) {
      setStudentNoteEditorFullscreen(false);
    }
  }, [activeTab, studentNoteEditorFullscreen]);

  useEffect(() => {
    if (activeTab !== "documents" && documentPreview) {
      setDocumentPreview(null);
    }
  }, [activeTab, documentPreview]);

  useEffect(() => {
    if (!studentNoteEditorFullscreen && !documentPreview) {
      return;
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") {
        return;
      }

      if (studentNoteEditorFullscreen) {
        setStudentNoteEditorFullscreen(false);
      }

      if (documentPreview) {
        setDocumentPreview(null);
      }
    };

    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", handleKeyDown);

    return () => {
      document.body.style.overflow = "";
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [studentNoteEditorFullscreen, documentPreview]);

  useEffect(() => {
    if (!session) {
      return;
    }

    setTaskForm((previous) => ({
      ...previous,
      owner: session.displayName,
    }));
  }, [session?.userId, session?.displayName]);

  useEffect(() => {
    if (!bootstrap || !scholarshipForm.leadId) {
      return;
    }

    const existingScholarship = bootstrap.scholarships.find(
      (record) => record.leadId === scholarshipForm.leadId,
    );

    if (existingScholarship) {
      setScholarshipForm((previous) => ({
        ...previous,
        scholarshipType: existingScholarship.scholarshipType,
        scholarshipPercent: existingScholarship.scholarshipPercent,
        scholarshipAmount: existingScholarship.scholarshipAmount,
        status: existingScholarship.status,
        notes: existingScholarship.notes,
      }));
      return;
    }

    setScholarshipForm((previous) => ({
      ...previous,
      scholarshipType: bootstrap.metadata.scholarshipTypes[0] ?? "Basari Bursu",
      scholarshipPercent: 0,
      scholarshipAmount: 0,
      status: bootstrap.metadata.scholarshipStatuses[0] ?? "Degerlendirme",
      notes: "",
    }));
  }, [bootstrap, scholarshipForm.leadId]);

  const sortedLeads = useMemo(() => {
    if (!bootstrap) {
      return [];
    }
    return [...bootstrap.leads].sort((a, b) => b.id - a.id);
  }, [bootstrap]);

  const deletedLeads = useMemo(() => {
    if (!bootstrap) {
      return [];
    }
    return [...bootstrap.deletedLeads].sort(
      (a, b) => new Date(b.deletedAt || 0).getTime() - new Date(a.deletedAt || 0).getTime(),
    );
  }, [bootstrap]);

  const duplicateLeadGroups = useMemo(() => {
    if (!bootstrap) {
      return [];
    }
    return bootstrap.duplicateLeadGroups;
  }, [bootstrap]);

  const checklistItems = useMemo(() => {
    if (!bootstrap) {
      return [];
    }
    return bootstrap.checklistItems;
  }, [bootstrap]);

  const tasks = useMemo(() => {
    if (!bootstrap) {
      return [];
    }
    return bootstrap.tasks;
  }, [bootstrap]);

  const filteredTasks = useMemo(() => {
    if (taskLeadFilter === "all") {
      return tasks;
    }

    return tasks.filter((task) => String(task.leadId ?? "") === taskLeadFilter);
  }, [taskLeadFilter, tasks]);

  const filteredChecklistItems = useMemo(() => {
    if (checklistLeadFilter === "all") {
      return checklistItems;
    }

    return checklistItems.filter((item) => String(item.leadId) === checklistLeadFilter);
  }, [checklistItems, checklistLeadFilter]);

  const scholarships = useMemo(() => {
    if (!bootstrap) {
      return [];
    }
    return bootstrap.scholarships;
  }, [bootstrap]);

  const payments = useMemo(() => {
    if (!bootstrap) {
      return [];
    }
    return bootstrap.payments;
  }, [bootstrap]);

  const documents = useMemo(() => {
    if (!bootstrap) {
      return [];
    }
    return bootstrap.documents;
  }, [bootstrap]);

  const studentNotes = useMemo(() => {
    if (!bootstrap) {
      return [];
    }
    return bootstrap.studentNotes;
  }, [bootstrap]);

  const studentNoteAttachments = useMemo(() => {
    if (!bootstrap) {
      return [];
    }
    return bootstrap.studentNoteAttachments;
  }, [bootstrap]);

  const studentNoteAttachmentsByNoteId = useMemo(() => {
    const grouped = new Map<number, typeof studentNoteAttachments>();
    for (const attachment of studentNoteAttachments) {
      const bucket = grouped.get(attachment.noteId) ?? [];
      bucket.push(attachment);
      grouped.set(attachment.noteId, bucket);
    }
    return grouped;
  }, [studentNoteAttachments]);

  const filteredStudentNotes = useMemo(() => {
    if (studentNoteLeadFilter === "all") {
      return studentNotes;
    }

    return studentNotes.filter((note) => String(note.leadId) === studentNoteLeadFilter);
  }, [studentNotes, studentNoteLeadFilter]);

  const studentNoteDraftMetrics = useMemo(() => {
    const content = studentNoteForm.content ?? "";
    const lineCount = content === "" ? 1 : content.split(/\r?\n/).length;
    return {
      lineCount,
      characterCount: content.length,
    };
  }, [studentNoteForm.content]);

  const checklistForSelectedDocumentLead = useMemo(() => {
    if (!documentForm.leadId) {
      return [];
    }
    return checklistItems.filter((item) => item.leadId === documentForm.leadId);
  }, [checklistItems, documentForm.leadId]);

  const filteredDocuments = useMemo(() => {
    if (documentLeadFilter === "all") {
      return documents;
    }

    return documents.filter((document) => String(document.leadId) === documentLeadFilter);
  }, [documents, documentLeadFilter]);

  const documentCountByChecklistItemId = useMemo(() => {
    const countMap = new Map<number, number>();
    for (const document of documents) {
      if (!document.checklistItemId) {
        continue;
      }
      countMap.set(document.checklistItemId, (countMap.get(document.checklistItemId) ?? 0) + 1);
    }
    return countMap;
  }, [documents]);

  const missingChecklistItems = useMemo(() => {
    return checklistItems
      .filter((item) => !item.isDone && (documentCountByChecklistItemId.get(item.id) ?? 0) === 0)
      .sort((a, b) => a.id - b.id);
  }, [checklistItems, documentCountByChecklistItemId]);

  const requiredDocumentTemplates = useMemo(() => {
    if (!bootstrap) {
      return [];
    }
    return bootstrap.metadata.requiredDocumentTemplates;
  }, [bootstrap]);

  const requiredDocumentTemplateRows = useMemo(() => {
    if (!documentForm.leadId) {
      return [];
    }

    return requiredDocumentTemplates.map((template) => {
      const normalizedTemplateTitle = normalizeForMatch(template.title);
      const checklistItem = checklistItems.find(
        (item) =>
          item.leadId === documentForm.leadId &&
          normalizeForMatch(item.title) === normalizedTemplateTitle,
      );

      const linkedDocumentCount = documents.filter((document) => {
        if (document.leadId !== documentForm.leadId) {
          return false;
        }

        if (checklistItem && document.checklistItemId === checklistItem.id) {
          return true;
        }

        const normalizedDocumentTitle = normalizeForMatch(document.title);
        const normalizedOriginalName = normalizeForMatch(
          document.originalName.replace(/\.[^.]+$/, ""),
        );
        return (
          normalizedDocumentTitle.includes(normalizedTemplateTitle) ||
          normalizedOriginalName.includes(normalizedTemplateTitle)
        );
      }).length;

      let status: RequiredTemplateStatus = "notAdded";
      if (linkedDocumentCount > 0) {
        status = "uploaded";
      } else if (checklistItem?.isDone) {
        status = "doneWithoutDocument";
      } else if (checklistItem) {
        status = "waitingUpload";
      }

      return {
        ...template,
        status,
        checklistTitle: checklistItem?.title ?? "",
        linkedDocumentCount,
      };
    });
  }, [checklistItems, documentForm.leadId, documents, requiredDocumentTemplates]);

  const requiredDocumentTemplateSummary = useMemo(() => {
    return requiredDocumentTemplateRows.reduce(
      (summary, row) => {
        if (row.status === "uploaded") {
          summary.uploaded += 1;
        } else if (row.status === "waitingUpload") {
          summary.waitingUpload += 1;
        } else if (row.status === "doneWithoutDocument") {
          summary.doneWithoutDocument += 1;
        } else {
          summary.notAdded += 1;
        }
        return summary;
      },
      {
        uploaded: 0,
        waitingUpload: 0,
        doneWithoutDocument: 0,
        notAdded: 0,
      },
    );
  }, [requiredDocumentTemplateRows]);

  const communications = useMemo(() => {
    if (!bootstrap) {
      return [];
    }
    return bootstrap.communications;
  }, [bootstrap]);

  const managedBackups = useMemo(() => {
    if (!bootstrap) {
      return [];
    }
    return bootstrap.metadata.managedBackups;
  }, [bootstrap]);

  const activityLogs = useMemo(() => {
    if (!bootstrap) {
      return [];
    }
    return bootstrap.activityLogs;
  }, [bootstrap]);

  const filteredActivityLogs = useMemo(() => {
    return activityLogs.filter((log) => {
      if (activityBranchFilter !== "all" && String(log.branchId ?? "") !== activityBranchFilter) {
        return false;
      }

      if (activityEntityFilter !== "all" && log.entityType !== activityEntityFilter) {
        return false;
      }

      if (activityLeadFilter === "all") {
        return true;
      }

      return String(log.leadId ?? "") === activityLeadFilter;
    });
  }, [activityLogs, activityBranchFilter, activityEntityFilter, activityLeadFilter]);

  const todayStart = useMemo(() => {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), now.getDate());
  }, []);

  const overduePaymentAlerts = useMemo(() => {
    return payments
      .filter((payment) => isPaymentOverdue(payment, todayStart))
      .sort((a, b) => a.dueDate.localeCompare(b.dueDate));
  }, [payments, todayStart]);

  const overduePaymentAlertsTotal = useMemo(() => {
    return overduePaymentAlerts.reduce((total, payment) => total + payment.amount, 0);
  }, [overduePaymentAlerts]);

  const todayDeadlineAlerts = useMemo(() => {
    const items: DashboardDeadlineItem[] = [];

    for (const checklistItem of checklistItems) {
      if (checklistItem.isDone) {
        continue;
      }

      const dayDifference = getDayDifferenceFromReference(checklistItem.dueDate, todayStart);
      if (dayDifference !== 0) {
        continue;
      }

      items.push({
        key: `checklist-${checklistItem.id}`,
        kind: "checklist",
        entityId: checklistItem.id,
        leadId: checklistItem.leadId,
        leadName: checklistItem.leadName || "Bilinmiyor",
        title: checklistItem.title,
        dueDate: checklistItem.dueDate,
      });
    }

    for (const payment of payments) {
      if (payment.isPaid) {
        continue;
      }

      const dayDifference = getDayDifferenceFromReference(payment.dueDate, todayStart);
      if (dayDifference !== 0) {
        continue;
      }

      items.push({
        key: `payment-${payment.id}`,
        kind: "payment",
        entityId: payment.id,
        leadId: payment.leadId,
        leadName: payment.leadName || "Bilinmiyor",
        title: payment.title,
        dueDate: payment.dueDate,
        amount: payment.amount,
      });
    }

    return items.sort((a, b) => a.title.localeCompare(b.title, "tr"));
  }, [checklistItems, payments, todayStart]);

  const upcomingDeadlineAlerts = useMemo(() => {
    const items: DashboardDeadlineItem[] = [];

    for (const checklistItem of checklistItems) {
      if (checklistItem.isDone) {
        continue;
      }

      const dayDifference = getDayDifferenceFromReference(checklistItem.dueDate, todayStart);
      if (dayDifference === null || dayDifference < 1 || dayDifference > UPCOMING_DUE_DAYS) {
        continue;
      }

      items.push({
        key: `checklist-${checklistItem.id}`,
        kind: "checklist",
        entityId: checklistItem.id,
        leadId: checklistItem.leadId,
        leadName: checklistItem.leadName || "Bilinmiyor",
        title: checklistItem.title,
        dueDate: checklistItem.dueDate,
      });
    }

    for (const payment of payments) {
      if (payment.isPaid) {
        continue;
      }

      const dayDifference = getDayDifferenceFromReference(payment.dueDate, todayStart);
      if (dayDifference === null || dayDifference < 1 || dayDifference > UPCOMING_DUE_DAYS) {
        continue;
      }

      items.push({
        key: `payment-${payment.id}`,
        kind: "payment",
        entityId: payment.id,
        leadId: payment.leadId,
        leadName: payment.leadName || "Bilinmiyor",
        title: payment.title,
        dueDate: payment.dueDate,
        amount: payment.amount,
      });
    }

    return items.sort((a, b) => a.dueDate.localeCompare(b.dueDate));
  }, [checklistItems, payments, todayStart]);

  const todayCommunicationFollowUps = useMemo(() => {
    return communications
      .filter((record) => getDayDifferenceFromReference(record.nextFollowUpDate, todayStart) === 0)
      .sort((a, b) => a.nextFollowUpDate.localeCompare(b.nextFollowUpDate));
  }, [communications, todayStart]);

  const calendarEvents = useMemo(() => {
    return buildCalendarEvents({
      tasks,
      checklistItems,
      payments,
      communications,
      includePayments: true,
    });
  }, [tasks, checklistItems, payments, communications]);

  const calendarEventsByDate = useMemo(() => groupEventsByDate(calendarEvents), [calendarEvents]);

  const calendarMonthCells = useMemo(
    () => getMonthGrid(calendarMonth.year, calendarMonth.monthIndex),
    [calendarMonth.year, calendarMonth.monthIndex],
  );

  const selectedDayEvents = useMemo(() => {
    return calendarEventsByDate.get(selectedCalendarDay) || [];
  }, [calendarEventsByDate, selectedCalendarDay]);

  const calendarMonthLabel = useMemo(() => {
    return new Date(calendarMonth.year, calendarMonth.monthIndex, 1).toLocaleDateString("tr-TR", {
      year: "numeric",
      month: "long",
    });
  }, [calendarMonth.year, calendarMonth.monthIndex]);

  const selectedCalendarDayLabel = useMemo(() => {
    const [year, month, day] = selectedCalendarDay.split("-").map(Number);
    if (!year || !month || !day) {
      return selectedCalendarDay;
    }
    return new Date(year, month - 1, day).toLocaleDateString("tr-TR", {
      weekday: "long",
      year: "numeric",
      month: "long",
      day: "numeric",
    });
  }, [selectedCalendarDay]);

  useEffect(() => {
    if (!session || !bootstrap) {
      return;
    }

    const notifyDesktop = window.crmDesktop?.notify;
    if (!notifyDesktop) {
      return;
    }

    let cancelled = false;

    const runReminderCheck = async () => {
      if (cancelled) {
        return;
      }

      const dayKey = todayDateKey();
      const todayEvents = calendarEvents.filter((event) => event.dateKey === dayKey);
      if (todayEvents.length === 0) {
        return;
      }

      const notifiedKeys = loadNotifiedReminderKeys();
      const freshEvents = todayEvents.filter(
        (event) => !notifiedKeys.has(buildReminderNotificationKey(event, dayKey)),
      );
      if (freshEvents.length === 0) {
        return;
      }

      for (const event of freshEvents) {
        if (cancelled) {
          return;
        }

        const kindLabel = CALENDAR_KIND_LABELS[event.kind];
        const leadPart = event.leadName ? `${event.leadName} • ` : "";
        try {
          await notifyDesktop({
            title: `${kindLabel} hatırlatması`,
            body: `${leadPart}${event.title}`,
          });
          notifiedKeys.add(buildReminderNotificationKey(event, dayKey));
        } catch {
          // Bildirim başarısız olsa döngüyü bozma
        }
      }

      const todayOnly = new Set([...notifiedKeys].filter((key) => key.startsWith(`${dayKey}:`)));
      saveNotifiedReminderKeys(todayOnly);
    };

    void runReminderCheck();
    const intervalId = window.setInterval(() => {
      void runReminderCheck();
    }, 15 * 60 * 1000);

    return () => {
      cancelled = true;
      window.clearInterval(intervalId);
    };
  }, [session?.userId, bootstrap, calendarEvents]);

  const teacherDashboardStats = useMemo(() => {
    if (!session || session.role !== "teacher") {
      return null;
    }

    const ownerMatch = normalizeForMatch(session.displayName);
    const myPendingTasks = tasks.filter(
      (task) => !task.isDone && normalizeForMatch(task.owner) === ownerMatch,
    ).length;
    const myNotes = studentNotes.filter(
      (note) => normalizeForMatch(note.authorName) === ownerMatch,
    ).length;

    return {
      myPendingTasks,
      myNotes,
      activeLeads: bootstrap?.stats.activeLeads ?? 0,
      pendingChecklistItems: bootstrap?.stats.pendingChecklistItems ?? 0,
      todayFollowUps: todayCommunicationFollowUps.length,
    };
  }, [session, tasks, studentNotes, bootstrap, todayCommunicationFollowUps.length]);

  const upcomingCommunicationFollowUps = useMemo(() => {
    return communications
      .filter((record) => {
        const dayDifference = getDayDifferenceFromReference(record.nextFollowUpDate, todayStart);
        return dayDifference !== null && dayDifference >= 1 && dayDifference <= UPCOMING_DUE_DAYS;
      })
      .sort((a, b) => a.nextFollowUpDate.localeCompare(b.nextFollowUpDate));
  }, [communications, todayStart]);

  const filteredCommunications = useMemo(() => {
    const base = communications.filter((record) => {
      if (communicationFilter === "today") {
        return getDayDifferenceFromReference(record.nextFollowUpDate, todayStart) === 0;
      }
      if (communicationFilter === "upcoming") {
        const dayDifference = getDayDifferenceFromReference(record.nextFollowUpDate, todayStart);
        return dayDifference !== null && dayDifference >= 1 && dayDifference <= UPCOMING_DUE_DAYS;
      }
      if (communicationFilter === "withFollowUp") {
        return record.nextFollowUpDate !== "";
      }
      if (communicationFilter === "noFollowUp") {
        return record.nextFollowUpDate === "";
      }
      return true;
    });

    const leadFiltered =
      communicationLeadFilter === "all"
        ? base
        : base.filter((record) => String(record.leadId) === communicationLeadFilter);

    return [...leadFiltered].sort((a, b) => {
      const dateA = new Date(a.happenedAt).valueOf();
      const dateB = new Date(b.happenedAt).valueOf();
      if (!Number.isNaN(dateA) && !Number.isNaN(dateB)) {
        return dateB - dateA;
      }
      return b.id - a.id;
    });
  }, [communications, communicationFilter, communicationLeadFilter, todayStart]);

  const financeReport = useMemo(() => {
    const summary = {
      totalPlanned: 0,
      totalCollected: 0,
      totalPending: 0,
      overdueAmount: 0,
      upcomingAmount: 0,
      upcomingCount: 0,
    };

    const monthlyMap = new Map<
      string,
      { key: string; planned: number; collected: number; pending: number; overdue: number }
    >();

    for (const payment of payments) {
      summary.totalPlanned += payment.amount;
      if (payment.isPaid) {
        summary.totalCollected += payment.amount;
      } else {
        summary.totalPending += payment.amount;
      }

      const isOverdue = isPaymentOverdue(payment, todayStart);
      if (isOverdue) {
        summary.overdueAmount += payment.amount;
      }
      if (isPaymentUpcoming(payment, todayStart, UPCOMING_DUE_DAYS)) {
        summary.upcomingAmount += payment.amount;
        summary.upcomingCount += 1;
      }

      const monthKey = getMonthKey(payment.dueDate);
      const row = monthlyMap.get(monthKey) ?? {
        key: monthKey,
        planned: 0,
        collected: 0,
        pending: 0,
        overdue: 0,
      };

      row.planned += payment.amount;
      if (payment.isPaid) {
        row.collected += payment.amount;
      } else {
        row.pending += payment.amount;
        if (isOverdue) {
          row.overdue += payment.amount;
        }
      }

      monthlyMap.set(monthKey, row);
    }

    const monthlyRows = [...monthlyMap.values()].sort((a, b) => {
      if (a.key === "Tarihsiz") {
        return 1;
      }
      if (b.key === "Tarihsiz") {
        return -1;
      }
      return b.key.localeCompare(a.key);
    });

    return {
      summary,
      monthlyRows,
    };
  }, [payments, todayStart]);

  const monthlyTrendSummary = useMemo(() => {
    const points = bootstrap?.stats.monthlyTrends ?? [];
    return {
      points,
      maxPlacements: Math.max(
        1,
        ...points.map((point) => Number(point.placementCount ?? 0)),
      ),
      maxCollections: Math.max(
        1,
        ...points.map((point) => Number(point.collectionAmount ?? 0)),
      ),
    };
  }, [bootstrap]);

  const filteredPayments = useMemo(() => {
    return payments.filter((payment) => {
      if (paymentFilter === "all") {
        return true;
      }
      if (paymentFilter === "paid") {
        return payment.isPaid;
      }
      if (paymentFilter === "pending") {
        return !payment.isPaid;
      }
      if (paymentFilter === "overdue") {
        return isPaymentOverdue(payment, todayStart);
      }
      if (paymentFilter === "upcoming") {
        return isPaymentUpcoming(payment, todayStart, UPCOMING_DUE_DAYS);
      }
      return true;
    });
  }, [paymentFilter, payments, todayStart]);

  const watermarkStyle = useMemo(
    () =>
      ({
        "--wm-intensity": `${Math.max(0.015, Math.min(0.12, watermarkIntensityDraft / 1000))}`,
      }) as CSSProperties,
    [watermarkIntensityDraft],
  );

  const loadData = async () => {
    try {
      setError("");
      const data = await crmApi.getBootstrap();
      setBootstrap(data);
      setSession(data.session);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Veriler yüklenemedi.");
    }
  };

  const initializeApp = async () => {
    try {
      setError("");
      const sessionResult = await crmApi.getSession();
      if (sessionResult.session) {
        setSession(sessionResult.session);
        await loadData();
      }
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Uygulama başlatılamadı.");
    } finally {
      setLoading(false);
    }
  };

  const handleLogin = async (event: FormEvent) => {
    event.preventDefault();
    try {
      setWorking(true);
      setError("");
      const result = await crmApi.login({
        username: loginUsername.trim(),
        password: loginPassword,
      });
      setSession(result.session);
      setBootstrap(result.bootstrap);
      setLoginPassword("");
      setActiveTab("dashboard");
      setMessage(`Hoş geldiniz, ${result.session.displayName}.`);
    } catch (loginError) {
      setError(loginError instanceof Error ? loginError.message : "Giriş başarısız.");
    } finally {
      setWorking(false);
    }
  };

  const handleLogout = async () => {
    try {
      setWorking(true);
      setError("");
      await crmApi.logout();
      setSession(null);
      setBootstrap(null);
      setEditingStudentNoteId(null);
      setStudentNoteEditorFullscreen(false);
      setActiveTab("dashboard");
      setMessage("Oturum kapatıldı.");
    } catch (logoutError) {
      setError(logoutError instanceof Error ? logoutError.message : "Oturum kapatılamadı.");
    } finally {
      setWorking(false);
    }
  };

  const isAdmin = session?.role === "admin";
  const isTeacher = session?.role === "teacher";
  const visibleTabs = isAdmin ? ADMIN_TABS : TEACHER_TABS;
  const crmUsers = bootstrap?.users ?? [];
  const crmBranches: Branch[] = bootstrap?.branches ?? [];

  const handleCreateUser = async (event: FormEvent) => {
    event.preventDefault();
    if (!isAdmin) {
      return;
    }

    await runWithRefresh(
      () => crmApi.createUser(newUserForm),
      "Yeni kullanıcı oluşturuldu.",
    );
    setNewUserForm({
      username: "",
      password: "",
      displayName: "",
      role: "teacher",
      branchId: null,
    });
  };

  const handleCreateBranch = async (event: FormEvent) => {
    event.preventDefault();
    if (!isAdmin) {
      return;
    }

    await runWithRefresh(
      () => crmApi.createBranch(newBranchForm),
      "Yeni şube oluşturuldu.",
    );
    setNewBranchForm({ name: "", city: "", code: "" });
  };

  const handleBootstrapAdmin = async () => {
    try {
      setWorking(true);
      setError("");
      const response = await fetch(
        `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/bootstrap-admin`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            username: "admin",
            password: "kulucka2026",
            displayName: "Yönetici",
          }),
        },
      );
      const payload = (await response.json()) as { ok?: boolean; error?: string };
      if (!response.ok || payload.error) {
        throw new Error(payload.error || "İlk yönetici oluşturulamadı.");
      }
      setLoginUsername("admin");
      setLoginPassword("kulucka2026");
      setMessage("İlk yönetici oluşturuldu. admin / kulucka2026 ile giriş yapın.");
    } catch (bootstrapError) {
      setError(bootstrapError instanceof Error ? bootstrapError.message : "Kurulum başarısız.");
    } finally {
      setWorking(false);
    }
  };

  const handleToggleUserActive = async (user: CrmUser) => {
    if (!isAdmin || user.id === session?.userId) {
      return;
    }

    await runWithRefresh(
      () =>
        crmApi.updateUser({
          userId: user.id,
          isActive: !user.isActive,
        }),
      user.isActive ? "Kullanıcı pasifleştirildi." : "Kullanıcı tekrar aktifleştirildi.",
    );
  };

  const runWithRefresh = async (
    task: () => Promise<BootstrapPayload>,
    successMessage?: string,
  ) => {
    try {
      setWorking(true);
      setError("");
      const data = await task();
      setBootstrap(data);
      if (data.session) {
        setSession(data.session);
      }
      if (successMessage) {
        setMessage(successMessage);
      }
    } catch (taskError) {
      const message = taskError instanceof Error ? taskError.message : "İşlem başarısız.";
      setError(message);
      if (
        message.toLocaleLowerCase("tr-TR").includes("oturumunuz sona ermiş") ||
        message.toLocaleLowerCase("tr-TR").includes("oturum açmanız gerekir")
      ) {
        setSession(null);
        setBootstrap(null);
      }
    } finally {
      setWorking(false);
    }
  };

  const canEditStudentNote = (authorName: string) => {
    if (!session) {
      return false;
    }

    if (session.role === "admin") {
      return true;
    }

    return normalizeForMatch(authorName) === normalizeForMatch(session.displayName);
  };

  const handleStudentNoteContentChange = (content: string) => {
    setStudentNoteForm((previous) => ({
      ...previous,
      content,
    }));
  };

  const handleStudentNoteSubmit = async (event: FormEvent) => {
    event.preventDefault();

    if (!studentNoteForm.leadId) {
      setError("Not eklemek için önce bir öğrenci seçin.");
      return;
    }

    if (!session) {
      setError("Not kaydetmek için oturum açmanız gerekir.");
      return;
    }

    try {
      setWorking(true);
      setError("");

      let payload: BootstrapPayload;
      if (editingStudentNoteId) {
        const updatePayload: UpdateStudentNoteInput = {
          noteId: editingStudentNoteId,
          title: studentNoteForm.title,
          content: studentNoteForm.content,
        };
        payload = await crmApi.updateStudentNote(updatePayload);
        setMessage("Öğrenci notu güncellendi.");
      } else {
        payload = await crmApi.createStudentNote({
          leadId: studentNoteForm.leadId,
          title: studentNoteForm.title,
          content: studentNoteForm.content,
        });
        setMessage("Öğrenci notu eklendi.");
      }

      setBootstrap(payload);
      setEditingStudentNoteId(null);
      setStudentNoteForm((previous) => ({
        ...previous,
        title: "",
        content: "",
      }));
      setStudentNoteEditorFullscreen(false);
    } catch (noteError) {
      setError(noteError instanceof Error ? noteError.message : "Öğrenci notu kaydedilemedi.");
    } finally {
      setWorking(false);
    }
  };

  const handleStartStudentNoteEdit = (noteId: number) => {
    const currentNote = studentNotes.find((note) => note.id === noteId);
    if (!currentNote) {
      setError("Düzenlenecek not bulunamadı.");
      return;
    }

    if (!canEditStudentNote(currentNote.authorName)) {
      setError(`Bu notu yalnızca "${currentNote.authorName}" güncelleyebilir.`);
      return;
    }

    setStudentNoteForm({
      leadId: currentNote.leadId,
      title: currentNote.title,
      content: currentNote.content,
    });
    setEditingStudentNoteId(noteId);
    setStudentNoteEditorFullscreen(true);
    setMessage(`"${currentNote.title}" düzenleme modunda.`);
  };

  const handleCancelStudentNoteEdit = () => {
    setEditingStudentNoteId(null);
    setStudentNoteForm((previous) => ({
      ...previous,
      title: "",
      content: "",
    }));
    setStudentNoteEditorFullscreen(false);
  };

  const handleAddStudentNoteAttachments = async (noteId: number) => {
    if (!session) {
      setError("Dosya eklemek için oturum açmanız gerekir.");
      return;
    }

    try {
      setStudentNoteUploadTargetId(noteId);
      setError("");
      const result: AddStudentNoteAttachmentsResult = await crmApi.addStudentNoteAttachments({
        noteId,
      });
      setBootstrap(result.bootstrap);

      if (result.canceled) {
        setMessage("Dosya seçimi iptal edildi.");
        return;
      }

      const skippedCount = result.skippedFiles.length;
      if (result.savedCount > 0 && skippedCount > 0) {
        setMessage(`${result.savedCount} dosya eklendi, ${skippedCount} dosya atlandı.`);
      } else if (result.savedCount > 0) {
        setMessage(`${result.savedCount} dosya nota eklendi.`);
      } else if (skippedCount > 0) {
        setError(`Hiç dosya eklenemedi. Atlananlar: ${result.skippedFiles.join(", ")}`);
      } else {
        setMessage("Dosya eklenmedi.");
      }
    } catch (attachmentError) {
      setError(attachmentError instanceof Error ? attachmentError.message : "Not dosyaları eklenemedi.");
    } finally {
      setStudentNoteUploadTargetId(null);
    }
  };

  const handleOpenStudentNoteAttachment = async (attachmentId: number) => {
    try {
      setStudentNoteOpenAttachmentId(attachmentId);
      setError("");
      const openResult = await crmApi.openStudentNoteAttachment({ attachmentId });
      if (!openResult.opened) {
        throw new Error(openResult.error || "Not eki açılamadı.");
      }
      setMessage("Not eki açıldı.");
    } catch (openError) {
      setError(openError instanceof Error ? openError.message : "Not eki açılamadı.");
    } finally {
      setStudentNoteOpenAttachmentId(null);
    }
  };

  const handleDeleteStudentNoteAttachment = async (attachmentId: number, fileName: string) => {
    if (!session) {
      setError("Dosya silmek için oturum açmanız gerekir.");
      return;
    }

    const shouldDelete = window.confirm(`"${fileName}" dosyasını nottan kaldırmak istiyor musunuz?`);
    if (!shouldDelete) {
      return;
    }

    try {
      setStudentNoteDeleteAttachmentId(attachmentId);
      setError("");
      const nextBootstrap = await crmApi.deleteStudentNoteAttachment({ attachmentId });
      setBootstrap(nextBootstrap);
      setMessage("Not eki silindi.");
    } catch (deleteError) {
      setError(deleteError instanceof Error ? deleteError.message : "Not eki silinemedi.");
    } finally {
      setStudentNoteDeleteAttachmentId(null);
    }
  };

  const handleLeadSubmit = async (event: FormEvent) => {
    event.preventDefault();

    if (!leadForm.fullName.trim() || !leadForm.phone.trim()) {
      setError("Ad soyad ve telefon zorunludur.");
      return;
    }

    await runWithRefresh(() => crmApi.createLead(leadForm), "Yeni öğrenci adayı kaydedildi.");
    setLeadForm((previous) => ({
      ...EMPTY_LEAD,
      programType: previous.programType,
      stage: previous.stage,
      source: previous.source,
    }));
  };

  const handleTaskSubmit = async (event: FormEvent) => {
    event.preventDefault();
    await runWithRefresh(() => crmApi.createTask(taskForm), "Görev eklendi.");
    setTaskForm((previous) => ({
      ...previous,
      title: "",
      dueDate: "",
      leadId: null,
    }));
  };

  const handleDocumentSubmit = async (event: FormEvent) => {
    event.preventDefault();

    if (!documentForm.leadId) {
      setError("Evrak yüklemek için önce bir öğrenci seçin.");
      return;
    }

    try {
      setWorking(true);
      setError("");
      const result = await crmApi.createDocumentAttachment({
        leadId: documentForm.leadId,
        checklistItemId: documentForm.checklistItemId,
        title: documentForm.title,
      });
      setBootstrap(result.bootstrap);

      if (result.saved) {
        const detailParts: string[] = [];
        if (result.autoLinkedByTitle && result.linkedChecklistTitle) {
          detailParts.push(`Checklist otomatik eşleşti: ${result.linkedChecklistTitle}`);
        } else if (result.linkedChecklistTitle) {
          detailParts.push(`Checklist: ${result.linkedChecklistTitle}`);
        }
        if (result.checklistAutoCompleted && result.autoCompletedChecklistTitle) {
          detailParts.push(`Checklist otomatik tamamlandı: ${result.autoCompletedChecklistTitle}`);
        }

        const detailSuffix = detailParts.length > 0 ? ` (${detailParts.join(" | ")})` : "";
        setMessage(`Evrak yüklendi: ${result.fileName || documentForm.title}${detailSuffix}`);
        setDocumentForm((previous) => ({
          ...previous,
          title: "",
          checklistItemId: null,
        }));
      } else {
        setMessage("Dosya seçimi iptal edildi.");
      }
    } catch (uploadError) {
      setError(uploadError instanceof Error ? uploadError.message : "Evrak yüklenemedi.");
    } finally {
      setWorking(false);
    }
  };

  const handleApplyRequiredDocumentTemplates = async () => {
    if (!documentForm.leadId) {
      setError("Şablonları uygulamak için önce bir öğrenci seçin.");
      return;
    }

    try {
      setWorking(true);
      setError("");
      const result: ApplyRequiredDocumentTemplatesResult = await crmApi.applyRequiredDocumentTemplates({
        leadId: documentForm.leadId,
      });
      setBootstrap(result.bootstrap);
      if (result.addedCount > 0) {
        setMessage(`${result.addedCount} zorunlu evrak şablonu checklist'e eklendi.`);
      } else {
        setMessage("Seçili aday için tüm zorunlu evrak şablonları zaten mevcut.");
      }
    } catch (templateError) {
      setError(templateError instanceof Error ? templateError.message : "Şablonlar uygulanamadı.");
    } finally {
      setWorking(false);
    }
  };

  const handlePreviewDocumentAttachment = async (attachmentId: number) => {
    try {
      setPreviewAttachmentId(attachmentId);
      setError("");
      const previewResult = await crmApi.getDocumentPreview({ attachmentId });
      if (!previewResult.ok || !previewResult.kind) {
        throw new Error(previewResult.error || "Evrak önizlemesi alınamadı.");
      }

      setDocumentPreview({
        attachmentId,
        kind: previewResult.kind,
        fileName: previewResult.fileName || "Belge",
        title: previewResult.title || "Evrak",
        dataUrl: previewResult.dataUrl,
        textContent: previewResult.textContent,
        message: previewResult.message,
      });
    } catch (previewError) {
      setError(previewError instanceof Error ? previewError.message : "Evrak önizlemesi alınamadı.");
    } finally {
      setPreviewAttachmentId(null);
    }
  };

  const handleCloseDocumentPreview = () => {
    setDocumentPreview(null);
  };

  const handleOpenDocumentAttachment = async (attachmentId: number) => {
    try {
      setWorking(true);
      setError("");
      const openResult = await crmApi.openDocumentAttachment({ attachmentId });
      if (!openResult.opened) {
        throw new Error(openResult.error || "Evrak dosyası açılamadı.");
      }
      setMessage("Evrak dosyası açıldı.");
    } catch (openError) {
      setError(openError instanceof Error ? openError.message : "Evrak dosyası açılamadı.");
    } finally {
      setWorking(false);
    }
  };

  const handleDeleteDocumentAttachment = async (attachmentId: number) => {
    const shouldDelete = window.confirm("Bu evrak kaydını silmek istediğinizden emin misiniz?");
    if (!shouldDelete) {
      return;
    }

    await runWithRefresh(
      () => crmApi.deleteDocumentAttachment({ attachmentId }),
      "Evrak kaydı silindi.",
    );
  };

  const handleCommunicationSubmit = async (event: FormEvent) => {
    event.preventDefault();

    if (!communicationForm.leadId) {
      setError("İletişim kaydı için önce bir öğrenci seçin.");
      return;
    }

    await runWithRefresh(
      () =>
        crmApi.createCommunicationLog({
          leadId: communicationForm.leadId as number,
          channel: communicationForm.channel,
          direction: communicationForm.direction,
          summary: communicationForm.summary,
          notes: communicationForm.notes,
          happenedAt: communicationForm.happenedAt,
          nextFollowUpDate: communicationForm.nextFollowUpDate,
        }),
      "İletişim kaydı eklendi.",
    );

    setCommunicationForm((previous) => ({
      ...previous,
      summary: "",
      notes: "",
      happenedAt: "",
      nextFollowUpDate: "",
    }));
  };

  const handleLeadStageChange = async (leadId: number, stage: Stage) => {
    await runWithRefresh(() => crmApi.updateLeadStage({ leadId, stage }));
  };

  const handleSoftDeleteLead = async (leadId: number) => {
    const selectedLead = sortedLeads.find((lead) => lead.id === leadId);
    const shouldDelete = window.confirm(
      `${selectedLead?.fullName || "Bu aday"} kaydını çöp kutusuna taşımak istiyor musunuz?`,
    );
    if (!shouldDelete) {
      return;
    }

    await runWithRefresh(() => crmApi.softDeleteLead({ leadId }), "Aday çöp kutusuna taşındı.");
  };

  const handleRestoreLead = async (leadId: number) => {
    await runWithRefresh(() => crmApi.restoreLead({ leadId }), "Aday çöp kutusundan geri alındı.");
  };

  const handleImportLeads = async () => {
    try {
      setWorking(true);
      setError("");
      const result = await crmApi.importLeads();
      setBootstrap(result.bootstrap);

      if (result.canceled || !result.summary) {
        setMessage("İçe aktarma iptal edildi.");
        return;
      }

      setLastImportSummary(result.summary);
      setMessage(
        `İçe aktarma tamamlandı. Yeni: ${result.summary.importedCount} | Çift: ${result.summary.duplicateCount} | Geçersiz: ${result.summary.invalidCount}`,
      );
    } catch (importError) {
      setError(importError instanceof Error ? importError.message : "İçe aktarma başarısız.");
    } finally {
      setWorking(false);
    }
  };

  const handleDuplicateTargetChange = (groupId: string, targetLeadId: number) => {
    setDuplicateMergeTargetMap((previous) => ({
      ...previous,
      [groupId]: targetLeadId,
    }));
  };

  const handleMergeDuplicateGroup = async (groupId: string) => {
    const group = duplicateLeadGroups.find((item) => item.id === groupId);
    if (!group) {
      setError("Çift kayıt grubu bulunamadı.");
      return;
    }

    const targetLeadId = duplicateMergeTargetMap[groupId] ?? group.leads[0]?.id;
    if (!targetLeadId) {
      setError("Birleştirme için hedef kayıt seçilemedi.");
      return;
    }

    const sourceLeadIds = group.leads.filter((lead) => lead.id !== targetLeadId).map((lead) => lead.id);
    if (sourceLeadIds.length === 0) {
      setError("Birleştirilecek kaynak kayıt bulunmuyor.");
      return;
    }

    const targetLeadName = group.leads.find((lead) => lead.id === targetLeadId)?.fullName || "Seçili aday";
    const shouldMerge = window.confirm(
      `${sourceLeadIds.length} kayıt, "${targetLeadName}" altında birleştirilecek. Devam etmek istiyor musunuz?`,
    );
    if (!shouldMerge) {
      return;
    }

    await runWithRefresh(
      () =>
        crmApi.mergeDuplicateLeads({
          targetLeadId,
          sourceLeadIds,
        }),
      `${sourceLeadIds.length} çift kayıt birleştirildi.`,
    );
  };

  const handleReportSettingsChange = <K extends keyof ReportSettingsFormState>(
    key: K,
    value: ReportSettingsFormState[K],
  ) => {
    setReportSettingsDraft((previous) => ({
      ...previous,
      [key]: value,
    }));
  };

  const handleReportLogoFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    const selectedFile = event.target.files?.[0];
    if (!selectedFile) {
      return;
    }

    const maxLogoSizeBytes = bootstrap?.metadata.maxReportLogoSizeBytes ?? 1024 * 1024;
    if (selectedFile.size > maxLogoSizeBytes) {
      setError(`Logo dosyası en fazla ${Math.round(maxLogoSizeBytes / 1024)} KB olabilir.`);
      event.target.value = "";
      return;
    }

    if (!selectedFile.type.startsWith("image/")) {
      setError("Lütfen yalnızca görsel dosyası seçin.");
      event.target.value = "";
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = typeof reader.result === "string" ? reader.result : "";
      if (!dataUrl.startsWith("data:image/")) {
        setError("Logo dosyası okunamadı.");
        return;
      }

      setError("");
      setReportSettingsDraft((previous) => ({
        ...previous,
        logoDataUrl: dataUrl,
      }));
      setMessage("Logo yüklendi. Değişiklikleri kaydetmeyi unutma.");
    };
    reader.onerror = () => {
      setError("Logo dosyası okunamadı.");
    };
    reader.readAsDataURL(selectedFile);
    event.target.value = "";
  };

  const handleClearReportLogo = () => {
    setReportSettingsDraft((previous) => ({
      ...previous,
      logoDataUrl: "",
    }));
    setMessage("Logo varsayılan görsele dönecek şekilde temizlendi.");
  };

  const handleSaveReportSettings = async (event: FormEvent) => {
    event.preventDefault();

    await runWithRefresh(
      () => crmApi.updateReportSettings(reportSettingsDraft),
      "Ayarlar kaydedildi. Rapor şablonları güncellendi.",
    );
  };

  const handleSaveWatermarkIntensity = async () => {
    if (!bootstrap) {
      return;
    }

    const minValue = bootstrap.metadata.uiSettings.minWatermarkIntensity;
    const maxValue = bootstrap.metadata.uiSettings.maxWatermarkIntensity;
    const clampedValue = Math.max(minValue, Math.min(maxValue, watermarkIntensityDraft));
    setWatermarkIntensityDraft(clampedValue);

    await runWithRefresh(
      () =>
        crmApi.updateUiSettings({
          watermarkIntensity: clampedValue,
        }),
      "Arka plan logo yoğunluğu kaydedildi.",
    );
  };

  const handleChecklistSubmit = async (event: FormEvent) => {
    event.preventDefault();

    if (!checklistForm.leadId) {
      setError("Checklist maddesi eklemek için önce bir öğrenci seçin.");
      return;
    }

    await runWithRefresh(
      () =>
        crmApi.createChecklistItem({
          leadId: checklistForm.leadId as number,
          title: checklistForm.title,
          dueDate: checklistForm.dueDate,
        }),
      "Checklist maddesi eklendi.",
    );

    setChecklistForm((previous) => ({
      ...previous,
      title: "",
      dueDate: "",
    }));
  };

  const handleSeedChecklist = async () => {
    if (!checklistForm.leadId) {
      setError("Hazır checklist seti eklemek için önce bir öğrenci seçin.");
      return;
    }

    await runWithRefresh(
      () => crmApi.seedChecklistForLead({ leadId: checklistForm.leadId as number }),
      "Hazır başvuru checklist seti eklendi.",
    );
  };

  const handleScholarshipSubmit = async (event: FormEvent) => {
    event.preventDefault();

    if (!scholarshipForm.leadId) {
      setError("Burs kaydı için önce bir öğrenci seçin.");
      return;
    }

    await runWithRefresh(
      () =>
        crmApi.saveScholarship({
          leadId: scholarshipForm.leadId as number,
          scholarshipType: scholarshipForm.scholarshipType,
          scholarshipPercent: Number(scholarshipForm.scholarshipPercent ?? 0),
          scholarshipAmount: Number(scholarshipForm.scholarshipAmount ?? 0),
          status: scholarshipForm.status,
          notes: scholarshipForm.notes,
        }),
      "Burs kaydı güncellendi.",
    );
  };

  const handlePaymentSubmit = async (event: FormEvent) => {
    event.preventDefault();

    if (!paymentForm.leadId) {
      setError("Ödeme planı için önce bir öğrenci seçin.");
      return;
    }

    await runWithRefresh(
      () =>
        crmApi.createPaymentInstallment({
          leadId: paymentForm.leadId as number,
          title: paymentForm.title,
          amount: Number(paymentForm.amount),
          dueDate: paymentForm.dueDate,
        }),
      "Taksit kaydı eklendi.",
    );

    setPaymentForm((previous) => ({
      ...previous,
      title: "",
      amount: 0,
      dueDate: "",
    }));
  };

  const handleClearCommunicationFollowUp = async (communicationId: number) => {
    await runWithRefresh(
      () => crmApi.clearCommunicationFollowUp({ communicationId }),
      "Takip tarihi temizlendi.",
    );
  };

  const handleDeleteCommunication = async (communicationId: number) => {
    const shouldDelete = window.confirm("Bu iletişim kaydını silmek istediğinizden emin misiniz?");
    if (!shouldDelete) {
      return;
    }

    await runWithRefresh(
      () => crmApi.deleteCommunicationLog({ communicationId }),
      "İletişim kaydı silindi.",
    );
  };

  const handleExportFilteredPayments = () => {
    const rows: Array<Array<string | number>> = [
      ["Aday", "Taksit", "Tutar", "Son Ödeme Tarihi", "Durum", "Ödeme Tarihi"],
      ...filteredPayments.map((payment) => {
        const overdue = isPaymentOverdue(payment, todayStart);
        const upcoming = isPaymentUpcoming(payment, todayStart, UPCOMING_DUE_DAYS);

        let status = "Bekliyor";
        if (payment.isPaid) {
          status = "Ödendi";
        } else if (overdue) {
          status = "Gecikmede";
        } else if (upcoming) {
          status = `${UPCOMING_DUE_DAYS} gün içinde vade`;
        }

        return [
          payment.leadName || "-",
          payment.title,
          payment.amount,
          payment.dueDate || "-",
          status,
          payment.paidAt || "-",
        ];
      }),
    ];

    downloadCsv(`odeme-listesi-${paymentFilter}-${new Date().toISOString().slice(0, 10)}.csv`, rows);
    setMessage("Ödeme listesi CSV olarak dışa aktarıldı.");
  };

  const handleExportMonthlyReport = () => {
    const rows: Array<Array<string | number>> = [
      ["Ay", "Planlanan", "Tahsil Edilen", "Bekleyen", "Gecikmiş"],
      ...financeReport.monthlyRows.map((row) => [
        formatMonthKey(row.key),
        row.planned,
        row.collected,
        row.pending,
        row.overdue,
      ]),
    ];

    downloadCsv(`aylik-tahsilat-raporu-${new Date().toISOString().slice(0, 10)}.csv`, rows);
    setMessage("Aylık tahsilat raporu CSV olarak dışa aktarıldı.");
  };

  const handleExportParentReport = async (leadId: number) => {
    try {
      setWorking(true);
      setError("");
      const result = await crmApi.exportParentReport({ leadId });
      if (result.saved) {
        setMessage(`Veli raporu oluşturuldu: ${result.path}`);
      }
    } catch (exportError) {
      setError(exportError instanceof Error ? exportError.message : "Veli raporu oluşturulamadı.");
    } finally {
      setWorking(false);
    }
  };

  const handleExportManagerSummaryReport = async () => {
    try {
      setWorking(true);
      setError("");
      const result = await crmApi.exportManagerSummaryReport();
      if (result.saved) {
        setMessage(`Yönetici özeti raporu oluşturuldu: ${result.path}`);
      }
    } catch (exportError) {
      setError(exportError instanceof Error ? exportError.message : "Yönetici özeti raporu oluşturulamadı.");
    } finally {
      setWorking(false);
    }
  };

  const handleExportFinanceReport = async () => {
    if (!financeReportLeadId) {
      setError("Finans raporu için önce bir aday seçin.");
      return;
    }

    try {
      setWorking(true);
      setError("");
      const result = await crmApi.exportFinanceReport({
        leadId: financeReportLeadId,
        mode: financeReportMode,
      });
      if (result.saved) {
        const modeLabel = financeReportMode === "internal" ? "İç kullanım detay" : "Veliye uygun";
        setMessage(`${modeLabel} finans raporu oluşturuldu: ${result.path}`);
      }
    } catch (exportError) {
      setError(exportError instanceof Error ? exportError.message : "Finans raporu oluşturulamadı.");
    } finally {
      setWorking(false);
    }
  };

  const handleBackup = async () => {
    try {
      setWorking(true);
      setError("");
      const backupResult = await crmApi.backupDatabase();
      if (backupResult.saved) {
        setMessage(`Yedek dosyası oluşturuldu: ${backupResult.path}`);
      }
    } catch (backupError) {
      setError(backupError instanceof Error ? backupError.message : "Yedek alınamadı.");
    } finally {
      setWorking(false);
    }
  };

  const handleCreateManagedBackup = async () => {
    await runWithRefresh(() => crmApi.createManagedBackup(), "Yeni dahili yedek oluşturuldu.");
  };

  const handleRestoreManagedBackup = async (fileName: string) => {
    const shouldRestore = window.confirm(
      "Bu işlem mevcut veritabanını seçilen yedekle değiştirir. Devam etmek istiyor musunuz?",
    );
    if (!shouldRestore) {
      return;
    }

    await runWithRefresh(
      () => crmApi.restoreManagedBackup({ fileName }),
      "Yedek geri yüklendi. Önce otomatik emniyet yedeği alındı ve veriler güncellendi.",
    );
  };

  const handleUpdateBackupSettings = async () => {
    if (!bootstrap) {
      return;
    }

    const minValue = bootstrap.metadata.backupSettings.minAutoBackupRetention;
    const maxValue = bootstrap.metadata.backupSettings.maxAutoBackupRetention;
    const clampedValue = Math.max(minValue, Math.min(maxValue, backupRetentionDraft));

    setBackupRetentionDraft(clampedValue);
    await runWithRefresh(
      () => crmApi.updateBackupSettings({ autoBackupRetention: clampedValue }),
      "Otomatik yedek saklama limiti güncellendi.",
    );
  };

  const handleOpenBackupDirectory = async () => {
    try {
      setWorking(true);
      setError("");
      const openResult = await crmApi.openBackupDirectory();
      if (!openResult.opened) {
        throw new Error(openResult.error || "Yedek klasörü açılamadı.");
      }
      setMessage("Yedek klasörü açıldı.");
    } catch (openError) {
      setError(openError instanceof Error ? openError.message : "Yedek klasörü açılamadı.");
    } finally {
      setWorking(false);
    }
  };

  const handleOpenLeadFromAlert = (leadId: number) => {
    setActiveTab("leads");
    setHighlightLeadId(leadId);
  };

  const handleOpenCalendarEvent = (event: CalendarEvent) => {
    if (event.kind === "payment") {
      if (event.leadId) {
        handleOpenPaymentFromAlert(event.leadId, "upcoming");
      } else {
        setActiveTab(session?.role === "admin" ? "finance" : "leads");
      }
      return;
    }

    if (event.kind === "communication") {
      if (event.leadId) {
        handleOpenCommunicationFromAlert(event.leadId, "withFollowUp");
      } else {
        setActiveTab("communication");
      }
      return;
    }

    if (event.kind === "task") {
      setActiveTab("tasks");
      if (event.leadId) {
        setTaskLeadFilter(String(event.leadId));
      }
      return;
    }

    setActiveTab("checklist");
    if (event.leadId) {
      setChecklistLeadFilter(String(event.leadId));
      setHighlightLeadId(event.leadId);
    }
  };

  const handleOpenPaymentFromAlert = (leadId: number, filter: PaymentFilter) => {
    if (session?.role !== "admin") {
      handleOpenLeadFromAlert(leadId);
      return;
    }

    setActiveTab("finance");
    setPaymentFilter(filter);
    setPaymentForm((previous) => ({
      ...previous,
      leadId,
    }));
  };

  const handleOpenCommunicationFromAlert = (leadId: number, filter: CommunicationFilter) => {
    setActiveTab("communication");
    setCommunicationFilter(filter);
    setCommunicationLeadFilter(String(leadId));
    setCommunicationForm((previous) => ({
      ...previous,
      leadId,
    }));
  };

  const handleOpenDeadlineAlert = (item: DashboardDeadlineItem) => {
    if (item.kind === "payment") {
      if (session?.role !== "admin") {
        handleOpenLeadFromAlert(item.leadId);
        return;
      }

      handleOpenPaymentFromAlert(item.leadId, "upcoming");
      return;
    }

    handleOpenLeadFromAlert(item.leadId);
  };

  const handleSnoozeDeadlineAlert = async (item: DashboardDeadlineItem) => {
    await runWithRefresh(
      () =>
        crmApi.postponeReminderItem({
          reminderType: item.kind,
          entityId: item.entityId,
          days: 1,
        }),
      "Hatırlatma 1 gün ertelendi.",
    );
  };

  const handleCompleteDeadlineAlert = async (item: DashboardDeadlineItem) => {
    if (item.kind === "payment") {
      await runWithRefresh(
        () => crmApi.togglePaymentInstallment({ installmentId: item.entityId }),
        "Ödeme tamamlandı olarak işaretlendi.",
      );
      return;
    }

    await runWithRefresh(
      () => crmApi.toggleChecklistItem({ itemId: item.entityId }),
      "Checklist maddesi tamamlandı olarak işaretlendi.",
    );
  };

  const handleSnoozeCommunicationReminder = async (communicationId: number) => {
    await runWithRefresh(
      () =>
        crmApi.postponeReminderItem({
          reminderType: "communication",
          entityId: communicationId,
          days: 1,
        }),
      "İletişim takibi 1 gün ertelendi.",
    );
  };

  const handleCompleteCommunicationReminder = async (communicationId: number) => {
    await runWithRefresh(
      () => crmApi.clearCommunicationFollowUp({ communicationId }),
      "İletişim takibi tamamlandı.",
    );
  };

  if (loading) {
    return (
      <main className="app loading-screen">
        <p>CRM yükleniyor...</p>
      </main>
    );
  }

  if (!session || !bootstrap) {
    return (
      <main className="app login-screen">
        <div className="login-backdrop" aria-hidden="true">
          <div className="login-watermark-grid">
            {Array.from({ length: 16 }).map((_, index) => (
              <img key={`login-wm-${index}`} src="./brand-logo.png" alt="" />
            ))}
          </div>
          <div className="login-backdrop-gradient" />
        </div>

        <div className="login-layout">
          <section className="login-showcase">
            <img src="./brand-logo.png" alt="Kuluçka Logo" className="login-showcase-logo" />
            <p className="login-showcase-tagline">Kariyer Hızlandırma Merkezi</p>
            <h2>Her Adımda Yanında!</h2>
            <p className="login-showcase-copy">
              Öğrenci süreçlerini, iletişimi, evrakları ve notları tek merkezden yönetin.
            </p>
            <div className="login-feature-list">
              <span>Aday takibi</span>
              <span>Öğretmen notları</span>
              <span>Evrak merkezi</span>
              <span>Görev ve iletişim</span>
            </div>
          </section>

          <section className="login-card card">
            <div className="login-brand">
              <img src="./brand-logo.png" alt="Kuluçka Logo" className="brand-logo" />
              <div>
                <h1>Kuluçka CRM Desktop</h1>
                <p>Oturum açarak devam edin</p>
              </div>
            </div>

            <form className="login-form" onSubmit={(event) => void handleLogin(event)}>
              <label>
                Kullanıcı Adı
                <input
                  required
                  autoFocus
                  value={loginUsername}
                  onChange={(event) => setLoginUsername(event.target.value)}
                  placeholder="admin"
                />
              </label>
              <label>
                Şifre
                <input
                  required
                  type="password"
                  value={loginPassword}
                  onChange={(event) => setLoginPassword(event.target.value)}
                  placeholder="••••••••"
                />
              </label>

              {error ? <p className="banner error">{error}</p> : null}

            <button type="submit" disabled={working}>
              {working ? "Giriş yapılıyor..." : "Giriş Yap"}
            </button>
            <button
              type="button"
              className="secondary"
              disabled={working}
              onClick={() => void handleBootstrapAdmin()}
            >
              İlk yöneticiyi oluştur (cloud kurulum)
            </button>
          </form>

          <p className="subtext login-hint">
            Cloud CRM • İlk kurulum: <strong>admin</strong> / <strong>kulucka2026</strong>
            <br />
            Veriler Supabase üzerinde tutulur; tüm şubeler online bağlanır.
          </p>
        </section>
      </div>
      </main>
    );
  }

  return (
    <main className={`app ${isTeacher ? "teacher-mode" : "admin-mode"}`}>
      <div
        className={`app-watermark ${activeTab === "dashboard" ? "dashboard" : "secondary-tabs"}`}
        aria-hidden="true"
        style={watermarkStyle}
      >
        <div className="watermark-grid">
          {Array.from({ length: 12 }).map((_, index) => (
            <img key={`wm-${index}`} src="./brand-logo.png" alt="" />
          ))}
        </div>
      </div>
      <header className="topbar">
        <div className="brand-block">
          <img src="./brand-logo.png" alt="Kuluçka Logo" className="brand-logo" />
          <div>
            <h1>{isTeacher ? "Öğretmen Paneli" : "Yönetici Paneli"}</h1>
            <p>
              {session.displayName} • {ROLE_LABELS[session.role]}
              {session.branchName ? ` • ${session.branchName}` : " • Merkez"} • Online Cloud CRM
            </p>
          </div>
        </div>
        <div className="topbar-actions">
          <span className={`role-badge ${session.role}`}>{ROLE_LABELS[session.role]}</span>
          {isAdmin ? (
            <>
              <button type="button" className="secondary" onClick={handleBackup} disabled={working}>
                Veritabanı yedeği al
              </button>
              <button
                type="button"
                onClick={() => void handleExportManagerSummaryReport()}
                disabled={working}
              >
                Yönetici Özeti PDF
              </button>
            </>
          ) : null}
          <button type="button" className="secondary" onClick={() => void handleLogout()} disabled={working}>
            Çıkış Yap
          </button>
        </div>
      </header>

      <nav className="tabs">
        {visibleTabs.map((tab) => (
          <button
            key={tab}
            type="button"
            className={activeTab === tab ? "active" : ""}
            onClick={() => setActiveTab(tab)}
          >
            {TAB_LABELS[tab]}
          </button>
        ))}
      </nav>

      {error ? <p className="banner error">{error}</p> : null}
      {message ? <p className="banner success">{message}</p> : null}

      {activeTab === "dashboard" ? (
        <section className="dashboard">
          {isTeacher && teacherDashboardStats ? (
            <>
              <article className="card teacher-welcome-card">
                <h2>Hoş geldiniz, {session.displayName}</h2>
                <p className="subtext">
                  Öğretmen panelinde günlük görevlerinizi, iletişim takiplerinizi ve öğrenci notlarınızı
                  yönetebilirsiniz.
                </p>
              </article>

              <div className="stats-grid teacher-stats-grid">
                <article>
                  <h2>Benim Bekleyen Görevim</h2>
                  <strong>{teacherDashboardStats.myPendingTasks}</strong>
                </article>
                <article>
                  <h2>Benim Notlarım</h2>
                  <strong>{teacherDashboardStats.myNotes}</strong>
                </article>
                <article>
                  <h2>Aktif Öğrenci Süreci</h2>
                  <strong>{teacherDashboardStats.activeLeads}</strong>
                </article>
                <article>
                  <h2>Bekleyen Checklist</h2>
                  <strong>{teacherDashboardStats.pendingChecklistItems}</strong>
                </article>
                <article>
                  <h2>Bugün İletişim Takibi</h2>
                  <strong>{teacherDashboardStats.todayFollowUps}</strong>
                </article>
              </div>
            </>
          ) : (
            <div className="stats-grid">
              <article>
                <h2>Toplam Aday</h2>
                <strong>{bootstrap.stats.totalLeads}</strong>
              </article>
              <article>
                <h2>Aktif Süreç</h2>
                <strong>{bootstrap.stats.activeLeads}</strong>
              </article>
              <article>
                <h2>Yerleşen Öğrenci</h2>
                <strong>{bootstrap.stats.placements}</strong>
              </article>
              <article>
                <h2>Yerleşim Oranı</h2>
                <strong>{formatPercent(bootstrap.stats.placementRate)}</strong>
              </article>
              <article>
                <h2>Bekleyen Görev</h2>
                <strong>{bootstrap.stats.pendingTasks}</strong>
              </article>
              <article>
                <h2>Bugün İletişim Takibi</h2>
                <strong>{todayCommunicationFollowUps.length}</strong>
              </article>
              <article>
                <h2>Bekleyen Evrak</h2>
                <strong>{bootstrap.stats.pendingChecklistItems}</strong>
              </article>
              <article>
                <h2>Onaylı Burs</h2>
                <strong>{bootstrap.stats.approvedScholarships}</strong>
              </article>
              <article>
                <h2>Bekleyen Taksit</h2>
                <strong>{bootstrap.stats.pendingPayments}</strong>
              </article>
              <article>
                <h2>Gecikmiş Taksit</h2>
                <strong>{bootstrap.stats.overduePayments}</strong>
              </article>
              <article>
                <h2>Son 7 Gün Yeni Kayıt</h2>
                <strong>{bootstrap.stats.newLeadsLast7Days}</strong>
              </article>
            </div>
          )}

          <article className="pipeline">
            <h2>Kuluçka Yolculuk Aşamaları</h2>
            <div className="pipeline-grid">
              {bootstrap.metadata.stages.map((stage) => (
                <div key={stage}>
                  <span>{getLabel(stage, STAGE_LABELS)}</span>
                  <strong>{bootstrap.stats.stageCounts[stage] ?? 0}</strong>
                </div>
              ))}
            </div>

            <div className="pipeline-conversion-grid">
              {bootstrap.stats.pipelineConversions.map((item) => (
                <div key={`${item.fromStage}-${item.toStage}`} className="pipeline-conversion-item">
                  <div className="pipeline-conversion-head">
                    <strong>
                      {getLabel(item.fromStage, STAGE_LABELS)} → {getLabel(item.toStage, STAGE_LABELS)}
                    </strong>
                    <span>{formatPercent(item.conversionRate)}</span>
                  </div>
                  <small>
                    {item.fromCount} adaydan {item.toCount} aday bir sonraki aşamaya geçti
                  </small>
                  <div className="pipeline-conversion-bar">
                    <div
                      className="pipeline-conversion-fill"
                      style={{ width: `${Math.max(0, Math.min(100, item.conversionRate))}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </article>

          {isAdmin ? (
          <article className="card trend-board">
            <div className="card-head">
              <h2>Aylık Yerleşim ve Tahsilat Trendleri</h2>
              <span className="subtext">Son 12 ay</span>
            </div>

            <div className="trend-grid">
              <section className="trend-card">
                <h3>Yerleşim Trendi</h3>
                <div className="trend-chart">
                  {monthlyTrendSummary.points.map((point) => (
                    <div key={`placement-${point.monthKey}`} className="trend-column">
                      <div className="trend-column-track">
                        <div
                          className="trend-column-fill placement"
                          style={{
                            height: `${Math.round(
                              (Number(point.placementCount ?? 0) / monthlyTrendSummary.maxPlacements) * 100,
                            )}%`,
                          }}
                        />
                      </div>
                      <strong>{point.placementCount}</strong>
                      <span>{formatMonthKeyShort(point.monthKey)}</span>
                    </div>
                  ))}
                </div>
              </section>

              <section className="trend-card">
                <h3>Tahsilat Trendi</h3>
                <div className="trend-chart">
                  {monthlyTrendSummary.points.map((point) => (
                    <div key={`collection-${point.monthKey}`} className="trend-column">
                      <div className="trend-column-track">
                        <div
                          className="trend-column-fill collection"
                          style={{
                            height: `${Math.round(
                              (Number(point.collectionAmount ?? 0) / monthlyTrendSummary.maxCollections) * 100,
                            )}%`,
                          }}
                        />
                      </div>
                      <strong>{formatCurrency(point.collectionAmount)}</strong>
                      <span>{formatMonthKeyShort(point.monthKey)}</span>
                    </div>
                  ))}
                </div>
              </section>
            </div>
          </article>
          ) : null}

          <section className="warning-board">
            {isAdmin ? (
            <article className="card alert-card danger">
              <div className="card-head">
                <h2>Gecikmiş Ödeme Uyarıları</h2>
                <span className="subtext">
                  {overduePaymentAlerts.length} kayıt • {formatCurrency(overduePaymentAlertsTotal)}
                </span>
              </div>
              {overduePaymentAlerts.length === 0 ? (
                <p className="subtext">Gecikmiş ödeme bulunmuyor.</p>
              ) : (
                <ul className="alert-list">
                  {overduePaymentAlerts.map((payment) => (
                    <li key={payment.id} className="alert-row">
                      <div className="alert-meta">
                        <strong>{payment.leadName || "Bilinmiyor"}</strong>
                        <small>
                          {payment.title} • Vade: {formatDate(payment.dueDate)} •{" "}
                          {formatCurrency(payment.amount)}
                        </small>
                      </div>
                      <button
                        type="button"
                        className="secondary"
                        onClick={() => handleOpenPaymentFromAlert(payment.leadId, "overdue")}
                        disabled={working}
                      >
                        Ödeme Kaydına Git
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </article>
            ) : null}

            <div className="warning-grid">
              <article className="card alert-card warning">
                <div className="card-head">
                  <h2>Bugün Vadeli İşlemler</h2>
                  <span className="subtext">{todayDeadlineAlerts.length} kayıt</span>
                </div>
                {todayDeadlineAlerts.length === 0 ? (
                  <p className="subtext">Bugün için yaklaşan ödeme veya checklist maddesi yok.</p>
                ) : (
                  <ul className="alert-list">
                    {todayDeadlineAlerts.map((item) => (
                      <li key={item.key} className="alert-row">
                        <div className="alert-meta">
                          <strong>{item.leadName}</strong>
                          <small>
                            {item.kind === "payment" ? "Ödeme" : "Checklist"} • {item.title} •{" "}
                            Vade: {formatDate(item.dueDate)}
                            {item.kind === "payment" && item.amount !== undefined
                              ? ` • ${formatCurrency(item.amount)}`
                              : ""}
                          </small>
                        </div>
                        <div className="action-row compact">
                          <button
                            type="button"
                            className="secondary"
                            onClick={() => void handleSnoozeDeadlineAlert(item)}
                            disabled={working}
                          >
                            Ertele
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleCompleteDeadlineAlert(item)}
                            disabled={working}
                          >
                            Tamamlandı
                          </button>
                          <button
                            type="button"
                            className="secondary"
                            onClick={() => handleOpenDeadlineAlert(item)}
                            disabled={working}
                          >
                            {item.kind === "payment" && isAdmin ? "Ödeme Kaydına Git" : "Adaya Git"}
                          </button>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </article>

              <article className="card alert-card info">
                <div className="card-head">
                  <h2>{UPCOMING_DUE_DAYS} Gün İçinde Yaklaşanlar</h2>
                  <span className="subtext">{upcomingDeadlineAlerts.length} kayıt</span>
                </div>
                {upcomingDeadlineAlerts.length === 0 ? (
                  <p className="subtext">Önümüzdeki {UPCOMING_DUE_DAYS} gün için yaklaşan kayıt yok.</p>
                ) : (
                  <ul className="alert-list">
                    {upcomingDeadlineAlerts.map((item) => (
                      <li key={item.key} className="alert-row">
                        <div className="alert-meta">
                          <strong>{item.leadName}</strong>
                          <small>
                            {item.kind === "payment" ? "Ödeme" : "Checklist"} • {item.title} •{" "}
                            Vade: {formatDate(item.dueDate)}
                            {item.kind === "payment" && item.amount !== undefined
                              ? ` • ${formatCurrency(item.amount)}`
                              : ""}
                          </small>
                        </div>
                        <button
                          type="button"
                          className="secondary"
                          onClick={() => handleOpenDeadlineAlert(item)}
                          disabled={working}
                        >
                          {item.kind === "payment" && isAdmin ? "Ödeme Kaydına Git" : "Adaya Git"}
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </article>
            </div>

            <article className="card alert-card communication">
              <div className="card-head">
                <h2>Bugün İletişim Kurulacak Adaylar</h2>
                <span className="subtext">{todayCommunicationFollowUps.length} kayıt</span>
              </div>
              {todayCommunicationFollowUps.length === 0 ? (
                <p className="subtext">Bugün takip iletişimi planlanan aday yok.</p>
              ) : (
                <ul className="alert-list">
                  {todayCommunicationFollowUps.map((record) => (
                    <li key={record.id} className="alert-row">
                      <div className="alert-meta">
                        <strong>{record.leadName || "Bilinmiyor"}</strong>
                        <small>
                          {getLabel(record.channel, COMMUNICATION_CHANNEL_LABELS)} ({record.direction}) •{" "}
                          {record.summary}
                        </small>
                      </div>
                      <div className="action-row compact">
                        <button
                          type="button"
                          className="secondary"
                          onClick={() => void handleSnoozeCommunicationReminder(record.id)}
                          disabled={working}
                        >
                          Ertele
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleCompleteCommunicationReminder(record.id)}
                          disabled={working}
                        >
                          Tamamlandı
                        </button>
                        <button
                          type="button"
                          className="secondary"
                          onClick={() => handleOpenCommunicationFromAlert(record.leadId, "today")}
                          disabled={working}
                        >
                          İletişime Git
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </article>
          </section>
        </section>
      ) : null}

      {activeTab === "calendar" ? (
        <section className="calendar-layout">
          <article className="card calendar-month-card">
            <div className="card-head calendar-month-head">
              <button
                type="button"
                className="secondary"
                onClick={() => {
                  setCalendarMonth((previous) => {
                    const next = new Date(previous.year, previous.monthIndex - 1, 1);
                    return { year: next.getFullYear(), monthIndex: next.getMonth() };
                  });
                }}
              >
                Önceki
              </button>
              <h2>{calendarMonthLabel}</h2>
              <button
                type="button"
                className="secondary"
                onClick={() => {
                  setCalendarMonth((previous) => {
                    const next = new Date(previous.year, previous.monthIndex + 1, 1);
                    return { year: next.getFullYear(), monthIndex: next.getMonth() };
                  });
                }}
              >
                Sonraki
              </button>
            </div>

            <div className="calendar-weekdays">
              {["Pzt", "Sal", "Çar", "Per", "Cum", "Cmt", "Paz"].map((label) => (
                <span key={label}>{label}</span>
              ))}
            </div>

            <div className="calendar-grid">
              {calendarMonthCells.map((cell) => {
                const dayEvents = calendarEventsByDate.get(cell.dateKey) || [];
                const isSelected = cell.dateKey === selectedCalendarDay;
                const isToday = cell.dateKey === todayDateKey();
                return (
                  <button
                    key={cell.dateKey}
                    type="button"
                    className={[
                      "calendar-day",
                      cell.inMonth ? "" : "outside",
                      isSelected ? "selected" : "",
                      isToday ? "today" : "",
                      dayEvents.length > 0 ? "has-events" : "",
                    ]
                      .filter(Boolean)
                      .join(" ")}
                    onClick={() => setSelectedCalendarDay(cell.dateKey)}
                  >
                    <span className="calendar-day-number">{cell.day}</span>
                    {dayEvents.length > 0 ? (
                      <span className="calendar-day-count">{dayEvents.length}</span>
                    ) : null}
                  </button>
                );
              })}
            </div>
          </article>

          <article className="card calendar-day-panel">
            <div className="card-head">
              <h2>{selectedCalendarDayLabel}</h2>
              <span className="subtext">{selectedDayEvents.length} kayıt</span>
            </div>
            {selectedDayEvents.length === 0 ? (
              <p className="subtext">Bu günde vade veya takip kaydı yok.</p>
            ) : (
              <ul className="calendar-event-list">
                {selectedDayEvents.map((event) => (
                  <li key={event.id} className={`calendar-event-row kind-${event.kind}`}>
                    <div className="calendar-event-meta">
                      <span className="calendar-event-kind">{CALENDAR_KIND_LABELS[event.kind]}</span>
                      <strong>{event.title}</strong>
                      <small>
                        {event.leadName || "Aday yok"}
                        {event.subtitle ? ` • ${event.subtitle}` : ""}
                      </small>
                    </div>
                    <button type="button" className="secondary" onClick={() => handleOpenCalendarEvent(event)}>
                      Git
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </article>
        </section>
      ) : null}

      {activeTab === "leads" ? (
        <section className="leads-layout">
          <form className="card form-card lead-create-form" onSubmit={handleLeadSubmit}>
            <h2>Yeni Öğrenci Adayı</h2>
            <p className="subtext">Zorunlu alanlar: ad soyad ve telefon.</p>

            <div className="lead-form-grid">
              <label>
                Ad Soyad
                <input
                  required
                  value={leadForm.fullName}
                  onChange={(event) =>
                    setLeadForm((previous) => ({ ...previous, fullName: event.target.value }))
                  }
                />
              </label>

              <label>
                Telefon
                <input
                  required
                  value={leadForm.phone}
                  onChange={(event) =>
                    setLeadForm((previous) => ({ ...previous, phone: event.target.value }))
                  }
                />
              </label>

              <label>
                E-posta
                <input
                  type="email"
                  value={leadForm.email}
                  onChange={(event) =>
                    setLeadForm((previous) => ({ ...previous, email: event.target.value }))
                  }
                />
              </label>

              <label>
                Veli Adı
                <input
                  value={leadForm.parentName}
                  onChange={(event) =>
                    setLeadForm((previous) => ({ ...previous, parentName: event.target.value }))
                  }
                />
              </label>

              <label>
                Öğrenci Seviyesi
                <input
                  placeholder="10. sınıf / Mezun / Üniversite"
                  value={leadForm.studentLevel}
                  onChange={(event) =>
                    setLeadForm((previous) => ({ ...previous, studentLevel: event.target.value }))
                  }
                />
              </label>

              <label>
                Hedef Ülke
                <input
                  value={leadForm.targetCountry}
                  onChange={(event) =>
                    setLeadForm((previous) => ({ ...previous, targetCountry: event.target.value }))
                  }
                />
              </label>

              <label>
                Program
                <select
                  value={leadForm.programType}
                  onChange={(event) =>
                    setLeadForm((previous) => ({ ...previous, programType: event.target.value }))
                  }
                >
                  {bootstrap.metadata.programs.map((program) => (
                    <option key={program} value={program}>
                      {getLabel(program, PROGRAM_LABELS)}
                    </option>
                  ))}
                </select>
              </label>

              <label>
                Aşama
                <select
                  value={leadForm.stage}
                  onChange={(event) =>
                    setLeadForm((previous) => ({ ...previous, stage: event.target.value as Stage }))
                  }
                >
                  {bootstrap.metadata.stages.map((stage) => (
                    <option key={stage} value={stage}>
                      {getLabel(stage, STAGE_LABELS)}
                    </option>
                  ))}
                </select>
              </label>

              <label>
                Kaynak
                <select
                  value={leadForm.source}
                  onChange={(event) =>
                    setLeadForm((previous) => ({ ...previous, source: event.target.value }))
                  }
                >
                  {bootstrap.metadata.sources.map((source) => (
                    <option key={source} value={source}>
                      {getLabel(source, SOURCE_LABELS)}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <label>
              Notlar
              <textarea
                rows={4}
                value={leadForm.notes}
                onChange={(event) =>
                  setLeadForm((previous) => ({ ...previous, notes: event.target.value }))
                }
              />
            </label>

            <div className="button-row">
              <button type="submit" disabled={working}>
                Kaydet
              </button>
            </div>
          </form>

          <article className="card">
            <h2>Aday Listesi</h2>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Ad Soyad</th>
                    <th>Program</th>
                    <th>Aşama</th>
                    <th>Kaynak</th>
                    <th>Son İşlem</th>
                    <th>İşlemler</th>
                  </tr>
                </thead>
                <tbody>
                  {sortedLeads.length === 0 ? (
                    <tr>
                      <td colSpan={6}>Henüz aday kaydı bulunmuyor.</td>
                    </tr>
                  ) : (
                    sortedLeads.map((lead) => (
                      <tr key={lead.id} className={highlightLeadId === lead.id ? "row-highlight" : ""}>
                        <td>
                          <strong>{lead.fullName}</strong>
                          <small>{lead.phone}</small>
                        </td>
                        <td>{getLabel(lead.programType, PROGRAM_LABELS)}</td>
                        <td>
                          <select
                            value={lead.stage}
                            onChange={(event) =>
                              void handleLeadStageChange(lead.id, event.target.value as Stage)
                            }
                            disabled={working}
                          >
                            {bootstrap.metadata.stages.map((stage) => (
                              <option key={stage} value={stage}>
                                {getLabel(stage, STAGE_LABELS)}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td>{getLabel(lead.source, SOURCE_LABELS)}</td>
                        <td>{formatDate(lead.updatedAt)}</td>
                        <td>
                          <div className="action-row compact inline-action-buttons">
                            <button
                              type="button"
                              className="secondary"
                              onClick={() => void handleExportParentReport(lead.id)}
                              disabled={working}
                            >
                              Veli PDF
                            </button>
                            {isAdmin ? (
                              <button
                                type="button"
                                className="danger"
                                onClick={() => void handleSoftDeleteLead(lead.id)}
                                disabled={working}
                              >
                                Çöpe Taşı
                              </button>
                            ) : null}
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </article>
        </section>
      ) : null}

      {activeTab === "dataOps" ? (
        <section className="dataops-layout">
          <article className="card">
            <div className="card-head">
              <h2>Envanter Formu Toplu Öğrenci Yükleme</h2>
              <span className="subtext">
                Desteklenen:{" "}
                {bootstrap.metadata.importAllowedExtensions
                  .map((extension) => extension.replace(".", "").toUpperCase())
                  .join(", ")}{" "}
                • Windows / Mac
              </span>
            </div>
            <p className="subtext">
              Dosya, <strong>Kuluçka Öğrenci Kayıt Bilgi Envanteri ve Tanılama Formu (Yanıtlar)</strong>{" "}
              Excel export’u ile aynı sütunlara uymalıdır. İlk sayfadaki her yanıt satırı bir aday
              olarak eklenir; telefon veya e-posta eşleşenler çift kayıt sayılır.
            </p>
            <div className="action-row">
              <button type="button" onClick={() => void handleImportLeads()} disabled={working}>
                Envanter Dosyasını Seç ve Yükle
              </button>
            </div>

            {lastImportSummary ? (
              <>
                <div className="dataops-summary-grid">
                  <div className="mini-stat">
                    <span>Toplam satır</span>
                    <strong>{lastImportSummary.totalRows}</strong>
                  </div>
                  <div className="mini-stat">
                    <span>Eklenen</span>
                    <strong>{lastImportSummary.importedCount}</strong>
                  </div>
                  <div className="mini-stat">
                    <span>Çift kayıt</span>
                    <strong>{lastImportSummary.duplicateCount}</strong>
                  </div>
                  <div className="mini-stat">
                    <span>Geçersiz satır</span>
                    <strong>{lastImportSummary.invalidCount}</strong>
                  </div>
                </div>
                <p className="subtext">
                  Son dosya: <span className="mono-inline">{lastImportSummary.fileName}</span> • Sayfa:{" "}
                  {lastImportSummary.sheetName}
                </p>
              </>
            ) : null}
          </article>

          <article className="card">
            <div className="card-head">
              <h2>Çift Kayıt Tespiti ve Birleştirme</h2>
              <span className="subtext">{duplicateLeadGroups.length} grup</span>
            </div>
            {duplicateLeadGroups.length === 0 ? (
              <p className="subtext">Aktif adaylar arasında çift kayıt bulunmuyor.</p>
            ) : (
              <div className="duplicate-group-list">
                {duplicateLeadGroups.map((group) => {
                  const targetLeadId = duplicateMergeTargetMap[group.id] ?? group.leads[0]?.id ?? 0;
                  const mergeableCount = group.leads.filter((lead) => lead.id !== targetLeadId).length;

                  return (
                    <article key={group.id} className="duplicate-group-card">
                      <div className="duplicate-group-head">
                        <div>
                          <strong>{group.reasonLabel} eşleşmesi</strong>
                          <small>{group.value}</small>
                        </div>
                        <span className="status-chip template-notAdded">{group.leads.length} kayıt</span>
                      </div>

                      <div className="duplicate-group-actions">
                        <label>
                          Ana kayıt
                          <select
                            value={targetLeadId}
                            onChange={(event) =>
                              handleDuplicateTargetChange(group.id, Number(event.target.value))
                            }
                            disabled={working}
                          >
                            {group.leads.map((lead) => (
                              <option key={lead.id} value={lead.id}>
                                #{lead.id} - {lead.fullName}
                              </option>
                            ))}
                          </select>
                        </label>
                        <button
                          type="button"
                          onClick={() => void handleMergeDuplicateGroup(group.id)}
                          disabled={working || mergeableCount <= 0}
                        >
                          {mergeableCount > 0 ? `${mergeableCount} kaydı birleştir` : "Birleştirilecek kayıt yok"}
                        </button>
                      </div>

                      <ul className="duplicate-lead-list">
                        {group.leads.map((lead) => (
                          <li
                            key={lead.id}
                            className={lead.id === targetLeadId ? "selected-target" : ""}
                          >
                            <div>
                              <strong>
                                #{lead.id} {lead.fullName}
                              </strong>
                              <small>
                                {lead.phone}
                                {lead.email ? ` • ${lead.email}` : ""}
                              </small>
                            </div>
                            <span>{getLabel(lead.stage, STAGE_LABELS)}</span>
                          </li>
                        ))}
                      </ul>
                    </article>
                  );
                })}
              </div>
            )}
          </article>

          <article className="card">
            <div className="card-head">
              <h2>Çöp Kutusu</h2>
              <span className="subtext">{deletedLeads.length} kayıt</span>
            </div>
            {deletedLeads.length === 0 ? (
              <p className="subtext">Çöp kutusu boş.</p>
            ) : (
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Ad Soyad</th>
                      <th>Telefon</th>
                      <th>Aşama</th>
                      <th>Silinme Tarihi</th>
                      <th>Birleştiği Kayıt</th>
                      <th>İşlem</th>
                    </tr>
                  </thead>
                  <tbody>
                    {deletedLeads.map((lead) => (
                      <tr key={lead.id}>
                        <td>{lead.fullName}</td>
                        <td>{lead.phone}</td>
                        <td>{getLabel(lead.stage, STAGE_LABELS)}</td>
                        <td>{formatDate(lead.deletedAt || "")}</td>
                        <td>
                          {lead.mergedIntoLeadName
                            ? `${lead.mergedIntoLeadName} (#${lead.mergedIntoLeadId})`
                            : "-"}
                        </td>
                        <td>
                          <button
                            type="button"
                            className="secondary"
                            onClick={() => void handleRestoreLead(lead.id)}
                            disabled={working}
                          >
                            Geri Al
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </article>
        </section>
      ) : null}

      {activeTab === "tasks" ? (
        <section className="content-grid">
          <form className="card form-card" onSubmit={handleTaskSubmit}>
            <h2>Yeni Görev</h2>

            <label>
              Görev Başlığı
              <input
                required
                value={taskForm.title}
                onChange={(event) =>
                  setTaskForm((previous) => ({ ...previous, title: event.target.value }))
                }
              />
            </label>

            <label>
              Sorumlu
              <input
                value={taskForm.owner ?? ""}
                onChange={(event) =>
                  setTaskForm((previous) => ({ ...previous, owner: event.target.value }))
                }
              />
            </label>

            <label>
              Son Tarih
              <input
                type="date"
                value={taskForm.dueDate ?? ""}
                onChange={(event) =>
                  setTaskForm((previous) => ({ ...previous, dueDate: event.target.value }))
                }
              />
            </label>

            <label>
              İlgili Aday
              <select
                value={taskForm.leadId ?? ""}
                onChange={(event) =>
                  setTaskForm((previous) => ({
                    ...previous,
                    leadId: event.target.value ? Number(event.target.value) : null,
                  }))
                }
              >
                <option value="">Seçili değil</option>
                {sortedLeads.map((lead) => (
                  <option key={lead.id} value={lead.id}>
                    {lead.fullName}
                  </option>
                ))}
              </select>
            </label>

            <button type="submit" disabled={working}>
              Görevi Ekle
            </button>
          </form>

          <article className="card">
            <h2>Görev Takibi</h2>
            <div className="filter-row quick-lead-filter-row">
              <label>
                Hızlı aday filtresi
                <select
                  value={taskLeadFilter}
                  onChange={(event) => setTaskLeadFilter(event.target.value)}
                  disabled={working}
                >
                  <option value="all">Tüm adaylar</option>
                  <option value="">Adaysız görevler</option>
                  {sortedLeads.map((lead) => (
                    <option key={lead.id} value={String(lead.id)}>
                      {lead.fullName}
                    </option>
                  ))}
                </select>
              </label>
              <button
                type="button"
                className="secondary"
                onClick={() => setTaskLeadFilter("all")}
              >
                Filtreyi Temizle
              </button>
            </div>
            <ul className="task-list">
              {filteredTasks.length === 0 ? (
                <li>{tasks.length === 0 ? "Henüz görev bulunmuyor." : "Seçili filtreye uygun görev yok."}</li>
              ) : null}
              {filteredTasks.map((task) => (
                <li key={task.id} className={task.isDone ? "done" : ""}>
                  <label>
                    <input
                      type="checkbox"
                      checked={task.isDone}
                      onChange={() => void runWithRefresh(() => crmApi.toggleTask({ taskId: task.id }))}
                      disabled={working}
                    />
                    <span>
                      <strong>{task.title}</strong>
                      <small>
                        {getOwnerLabel(task.owner)} | Son tarih: {task.dueDate || "-"} | Aday:{" "}
                        {task.leadName || "-"}
                      </small>
                    </span>
                  </label>
                  <button
                    type="button"
                    onClick={() => void runWithRefresh(() => crmApi.deleteTask({ taskId: task.id }))}
                    disabled={working}
                  >
                    Sil
                  </button>
                </li>
              ))}
            </ul>
          </article>
        </section>
      ) : null}

      {activeTab === "communication" ? (
        <section className="communication-layout">
          <div className="content-grid">
            <form className="card form-card" onSubmit={handleCommunicationSubmit}>
              <h2>Yeni İletişim Kaydı</h2>

              <label>
                Öğrenci Adayı
                <select
                  value={communicationForm.leadId ?? ""}
                  onChange={(event) =>
                    setCommunicationForm((previous) => ({
                      ...previous,
                      leadId: event.target.value ? Number(event.target.value) : null,
                    }))
                  }
                >
                  <option value="">Seçili değil</option>
                  {sortedLeads.map((lead) => (
                    <option key={lead.id} value={lead.id}>
                      {lead.fullName}
                    </option>
                  ))}
                </select>
              </label>

              <label>
                Kanal
                <select
                  value={communicationForm.channel}
                  onChange={(event) =>
                    setCommunicationForm((previous) => ({
                      ...previous,
                      channel: event.target.value,
                    }))
                  }
                >
                  {bootstrap.metadata.communicationChannels.map((channel) => (
                    <option key={channel} value={channel}>
                      {getLabel(channel, COMMUNICATION_CHANNEL_LABELS)}
                    </option>
                  ))}
                </select>
              </label>

              <label>
                Yön
                <select
                  value={communicationForm.direction}
                  onChange={(event) =>
                    setCommunicationForm((previous) => ({
                      ...previous,
                      direction: event.target.value as NonNullable<CreateCommunicationLogInput["direction"]>,
                    }))
                  }
                >
                  {bootstrap.metadata.communicationDirections.map((direction) => (
                    <option key={direction} value={direction}>
                      {direction}
                    </option>
                  ))}
                </select>
              </label>

              <label>
                Görüşme Tarihi
                <input
                  type="datetime-local"
                  value={communicationForm.happenedAt ?? ""}
                  onChange={(event) =>
                    setCommunicationForm((previous) => ({
                      ...previous,
                      happenedAt: event.target.value,
                    }))
                  }
                />
              </label>

              <label>
                Özet
                <input
                  required
                  placeholder="Veli ile burs detayları konuşuldu..."
                  value={communicationForm.summary}
                  onChange={(event) =>
                    setCommunicationForm((previous) => ({
                      ...previous,
                      summary: event.target.value,
                    }))
                  }
                />
              </label>

              <label>
                Sonraki Takip Tarihi
                <input
                  type="date"
                  value={communicationForm.nextFollowUpDate ?? ""}
                  onChange={(event) =>
                    setCommunicationForm((previous) => ({
                      ...previous,
                      nextFollowUpDate: event.target.value,
                    }))
                  }
                />
              </label>

              <label>
                Notlar
                <textarea
                  value={communicationForm.notes ?? ""}
                  onChange={(event) =>
                    setCommunicationForm((previous) => ({
                      ...previous,
                      notes: event.target.value,
                    }))
                  }
                />
              </label>

              <button type="submit" disabled={working}>
                İletişim Kaydı Ekle
              </button>
            </form>

            <article className="card">
              <h2>İletişim Geçmişi ve Takip Merkezi</h2>
              <div className="finance-summary-grid">
                <div className="mini-stat">
                  <span>Toplam Kayıt</span>
                  <strong>{communications.length}</strong>
                </div>
                <div className="mini-stat">
                  <span>Bugün Takip</span>
                  <strong>{todayCommunicationFollowUps.length}</strong>
                </div>
                <div className="mini-stat">
                  <span>{UPCOMING_DUE_DAYS} Gün İçinde Takip</span>
                  <strong>{upcomingCommunicationFollowUps.length}</strong>
                </div>
              </div>

              <div className="filter-row">
                <button
                  type="button"
                  className={communicationFilter === "all" ? "active-filter" : "secondary"}
                  onClick={() => setCommunicationFilter("all")}
                >
                  Tümü ({communications.length})
                </button>
                <button
                  type="button"
                  className={communicationFilter === "today" ? "active-filter" : "secondary"}
                  onClick={() => setCommunicationFilter("today")}
                >
                  Bugün Takip ({todayCommunicationFollowUps.length})
                </button>
                <button
                  type="button"
                  className={communicationFilter === "upcoming" ? "active-filter" : "secondary"}
                  onClick={() => setCommunicationFilter("upcoming")}
                >
                  Yaklaşan ({upcomingCommunicationFollowUps.length})
                </button>
                <button
                  type="button"
                  className={communicationFilter === "withFollowUp" ? "active-filter" : "secondary"}
                  onClick={() => setCommunicationFilter("withFollowUp")}
                >
                  Takip Planlı ({communications.filter((record) => record.nextFollowUpDate !== "").length})
                </button>
                <button
                  type="button"
                  className={communicationFilter === "noFollowUp" ? "active-filter" : "secondary"}
                  onClick={() => setCommunicationFilter("noFollowUp")}
                >
                  Takipsiz ({communications.filter((record) => record.nextFollowUpDate === "").length})
                </button>
              </div>

              <div className="filter-row quick-lead-filter-row">
                <label>
                  Hızlı aday filtresi
                  <select
                    value={communicationLeadFilter}
                    onChange={(event) => setCommunicationLeadFilter(event.target.value)}
                  >
                    <option value="all">Tüm adaylar</option>
                    {sortedLeads.map((lead) => (
                      <option key={lead.id} value={String(lead.id)}>
                        {lead.fullName}
                      </option>
                    ))}
                  </select>
                </label>
                <button
                  type="button"
                  className="secondary"
                  onClick={() => setCommunicationLeadFilter("all")}
                >
                  Filtreyi Temizle
                </button>
              </div>

              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Aday</th>
                      <th>Kanal / Yön</th>
                      <th>Özet</th>
                      <th>Görüşme Tarihi</th>
                      <th>Takip Tarihi</th>
                      <th>İşlem</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredCommunications.length === 0 ? (
                      <tr>
                        <td colSpan={6}>
                          {communications.length === 0
                            ? "Henüz iletişim kaydı bulunmuyor."
                            : "Seçili filtreye uygun iletişim kaydı yok."}
                        </td>
                      </tr>
                    ) : (
                      filteredCommunications.map((record) => {
                        const followUpDiff = getDayDifferenceFromReference(
                          record.nextFollowUpDate,
                          todayStart,
                        );
                        const isTodayFollowUp = followUpDiff === 0;
                        const isUpcomingFollowUp =
                          followUpDiff !== null && followUpDiff >= 1 && followUpDiff <= UPCOMING_DUE_DAYS;
                        const isOverdueFollowUp = followUpDiff !== null && followUpDiff < 0;

                        return (
                          <tr
                            key={record.id}
                            className={`${isOverdueFollowUp ? "row-overdue" : ""} ${
                              isUpcomingFollowUp ? "row-upcoming" : ""
                            } ${isTodayFollowUp ? "row-highlight" : ""}`}
                          >
                            <td>{record.leadName || "-"}</td>
                            <td>
                              {getLabel(record.channel, COMMUNICATION_CHANNEL_LABELS)} ({record.direction})
                            </td>
                            <td>
                              <strong>{record.summary}</strong>
                              {record.notes ? <small>{record.notes}</small> : <small>Not yok</small>}
                            </td>
                            <td>{formatDate(record.happenedAt)}</td>
                            <td>
                              <div className="due-cell">
                                <span>{record.nextFollowUpDate ? formatDate(record.nextFollowUpDate) : "-"}</span>
                                {isTodayFollowUp ? (
                                  <small className="status-chip upcoming">Bugün takip</small>
                                ) : null}
                                {isUpcomingFollowUp ? (
                                  <small className="status-chip upcoming">{UPCOMING_DUE_DAYS} gün içinde</small>
                                ) : null}
                                {isOverdueFollowUp ? (
                                  <small className="status-chip overdue">Takip gecikmiş</small>
                                ) : null}
                              </div>
                            </td>
                            <td>
                              <div className="action-row compact">
                                {record.nextFollowUpDate ? (
                                  <button
                                    type="button"
                                    className="secondary"
                                    onClick={() => void handleClearCommunicationFollowUp(record.id)}
                                    disabled={working}
                                  >
                                    Takibi Tamamla
                                  </button>
                                ) : null}
                                <button
                                  type="button"
                                  className="danger"
                                  onClick={() => void handleDeleteCommunication(record.id)}
                                  disabled={working}
                                >
                                  Sil
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </article>
          </div>
        </section>
      ) : null}

      {activeTab === "documents" ? (
        <section className="documents-layout">
          <div className="content-grid">
            <form className="card form-card" onSubmit={handleDocumentSubmit}>
              <h2>Evrak Yükle</h2>

              <label>
                Öğrenci Adayı
                <select
                  value={documentForm.leadId ?? ""}
                  onChange={(event) =>
                    setDocumentForm((previous) => ({
                      ...previous,
                      leadId: event.target.value ? Number(event.target.value) : null,
                      checklistItemId: null,
                    }))
                  }
                >
                  <option value="">Seçili değil</option>
                  {sortedLeads.map((lead) => (
                    <option key={lead.id} value={lead.id}>
                      {lead.fullName}
                    </option>
                  ))}
                </select>
              </label>

              <label>
                Bağlı Checklist Maddesi (opsiyonel)
                <select
                  value={documentForm.checklistItemId ?? ""}
                  onChange={(event) =>
                    setDocumentForm((previous) => ({
                      ...previous,
                      checklistItemId: event.target.value ? Number(event.target.value) : null,
                    }))
                  }
                  disabled={!documentForm.leadId}
                >
                  <option value="">Bağlama</option>
                  {checklistForSelectedDocumentLead.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.title}
                    </option>
                  ))}
                </select>
              </label>

              <label>
                Evrak Başlığı
                <input
                  required
                  placeholder="Pasaport fotokopisi / Niyet mektubu"
                  value={documentForm.title}
                  onChange={(event) =>
                    setDocumentForm((previous) => ({
                      ...previous,
                      title: event.target.value,
                    }))
                  }
                />
              </label>

              <p className="subtext">
                Dosya seçimi butona bastığınızda açılır. Desteklenen uzantılar:{" "}
                {bootstrap.metadata.documentAllowedExtensions.join(", ")}. Maksimum dosya boyutu:{" "}
                {Math.round(bootstrap.metadata.maxDocumentSizeBytes / (1024 * 1024))} MB.
              </p>

              <div className="button-row">
                <button type="submit" disabled={working}>
                  Dosya Seç ve Kaydet
                </button>
                <button
                  type="button"
                  className="secondary"
                  onClick={() => void handleApplyRequiredDocumentTemplates()}
                  disabled={working || !documentForm.leadId}
                >
                  Seçili adaya zorunlu şablonları ekle
                </button>
              </div>
            </form>

            <article className="card">
              <h2>Evrak Arşivi</h2>
              <p className="subtext">
                Evrak klasörü:
                <span className="mono-inline">{bootstrap.metadata.documentsDirectory}</span>
              </p>

              <div className="finance-summary-grid">
                <div className="mini-stat">
                  <span>Toplam Evrak</span>
                  <strong>{documents.length}</strong>
                </div>
                <div className="mini-stat">
                  <span>Checklist'e Bağlı Evrak</span>
                  <strong>{documents.filter((document) => document.checklistItemId !== null).length}</strong>
                </div>
                <div className="mini-stat">
                  <span>Eksik Checklist Maddesi</span>
                  <strong>{missingChecklistItems.length}</strong>
                </div>
              </div>

              <div className="filter-row document-filter-row">
                <label>
                  Aday filtresi
                  <select
                    value={documentLeadFilter}
                    onChange={(event) => setDocumentLeadFilter(event.target.value)}
                    disabled={working}
                  >
                    <option value="all">Tüm adaylar</option>
                    {sortedLeads.map((lead) => (
                      <option key={lead.id} value={String(lead.id)}>
                        {lead.fullName}
                      </option>
                    ))}
                  </select>
                </label>
                <button
                  type="button"
                  className="secondary"
                  onClick={() => setDocumentLeadFilter("all")}
                >
                  Filtreyi Temizle
                </button>
              </div>

              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Aday</th>
                      <th>Evrak Başlığı</th>
                      <th>Checklist</th>
                      <th>Dosya</th>
                      <th>Boyut</th>
                      <th>Eklenme Tarihi</th>
                      <th>İşlem</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredDocuments.length === 0 ? (
                      <tr>
                        <td colSpan={7}>
                          {documents.length === 0
                            ? "Henüz evrak kaydı bulunmuyor."
                            : "Seçili filtreye uygun evrak bulunmuyor."}
                        </td>
                      </tr>
                    ) : (
                      filteredDocuments.map((document) => (
                        <tr key={document.id}>
                          <td>{document.leadName || "-"}</td>
                          <td>{document.title}</td>
                          <td>{document.checklistTitle || "-"}</td>
                          <td>{document.originalName}</td>
                          <td>{document.sizeLabel}</td>
                          <td>{formatDate(document.createdAt)}</td>
                          <td>
                            <div className="action-row compact">
                              <button
                                type="button"
                                className="secondary"
                                onClick={() => void handlePreviewDocumentAttachment(document.id)}
                                disabled={working || previewAttachmentId !== null}
                              >
                                {previewAttachmentId === document.id ? "Yükleniyor..." : "Önizle"}
                              </button>
                              <button
                                type="button"
                                className="secondary"
                                onClick={() => void handleOpenDocumentAttachment(document.id)}
                                disabled={working}
                              >
                                Aç
                              </button>
                              <button
                                type="button"
                                className="danger"
                                onClick={() => void handleDeleteDocumentAttachment(document.id)}
                                disabled={working}
                              >
                                Sil
                              </button>
                            </div>
                            {document.isPreviewable ? null : (
                              <small className="subtext">Bu dosya türü uygulama içinde önizlenmeyebilir.</small>
                            )}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </article>
          </div>

          <article className="card">
            <h2>Zorunlu Evrak Şablonları</h2>
            <p className="subtext">
              Seçili aday:{" "}
              <strong>
                {documentForm.leadId
                  ? sortedLeads.find((lead) => lead.id === documentForm.leadId)?.fullName || "Bilinmiyor"
                  : "Aday seçilmedi"}
              </strong>
            </p>

            <div className="finance-summary-grid">
              <div className="mini-stat">
                <span>Dosyası Yüklenen</span>
                <strong>{requiredDocumentTemplateSummary.uploaded}</strong>
              </div>
              <div className="mini-stat">
                <span>Checklist Var / Yükleme Bekliyor</span>
                <strong>{requiredDocumentTemplateSummary.waitingUpload}</strong>
              </div>
              <div className="mini-stat">
                <span>Checklist Tamamlı / Dosya Eksik</span>
                <strong>{requiredDocumentTemplateSummary.doneWithoutDocument}</strong>
              </div>
              <div className="mini-stat">
                <span>Checklist Eklenmemiş</span>
                <strong>{requiredDocumentTemplateSummary.notAdded}</strong>
              </div>
            </div>

            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Şablon</th>
                    <th>Açıklama</th>
                    <th>Checklist</th>
                    <th>Ekli Dosya</th>
                    <th>Durum</th>
                  </tr>
                </thead>
                <tbody>
                  {!documentForm.leadId ? (
                    <tr>
                      <td colSpan={5}>Durum tablosunu görmek için önce bir öğrenci adayı seçin.</td>
                    </tr>
                  ) : requiredDocumentTemplateRows.length === 0 ? (
                    <tr>
                      <td colSpan={5}>Zorunlu evrak şablonu tanımı bulunmuyor.</td>
                    </tr>
                  ) : (
                    requiredDocumentTemplateRows.map((template) => (
                      <tr key={template.key}>
                        <td>{template.title}</td>
                        <td>{template.description}</td>
                        <td>{template.checklistTitle || "-"}</td>
                        <td>{template.linkedDocumentCount}</td>
                        <td>
                          <span className={`status-chip template-${template.status}`}>
                            {REQUIRED_TEMPLATE_STATUS_LABELS[template.status]}
                          </span>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </article>

          <article className="card">
            <h2>Eksik Evrak Takibi</h2>
            <p className="subtext">
              Tamamlanmamış checklist maddeleri arasında henüz dosya eklenmemiş kayıtlar aşağıda
              listelenir.
            </p>

            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Aday</th>
                    <th>Checklist Maddesi</th>
                    <th>Son Tarih</th>
                    <th>Ekli Dosya</th>
                    <th>Durum</th>
                  </tr>
                </thead>
                <tbody>
                  {missingChecklistItems.length === 0 ? (
                    <tr>
                      <td colSpan={5}>Eksik evrak gerektiren checklist maddesi bulunmuyor.</td>
                    </tr>
                  ) : (
                    missingChecklistItems.map((item) => (
                      <tr key={item.id}>
                        <td>{item.leadName || "-"}</td>
                        <td>{item.title}</td>
                        <td>{formatDate(item.dueDate)}</td>
                        <td>{documentCountByChecklistItemId.get(item.id) ?? 0}</td>
                        <td>
                          <span className="status-chip overdue">Eksik</span>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </article>
        </section>
      ) : null}

      {activeTab === "studentNotes" ? (
        <section className="student-notes-layout">
          <form className="student-notes-workspace" onSubmit={handleStudentNoteSubmit}>
            <aside className="card form-card student-notes-sidebar">
              <h2>{editingStudentNoteId ? "Notu Düzenle" : "Yeni Öğrenci Notu"}</h2>

              <div className="session-identity-box">
                <span>Oturumdaki öğretmen</span>
                <strong>{session.displayName}</strong>
                <small>{ROLE_LABELS[session.role]}</small>
              </div>

              <label>
                Öğrenci Adayı
                <select
                  value={studentNoteForm.leadId ?? ""}
                  onChange={(event) =>
                    setStudentNoteForm((previous) => ({
                      ...previous,
                      leadId: event.target.value ? Number(event.target.value) : null,
                    }))
                  }
                >
                  <option value="">Seçili değil</option>
                  {sortedLeads.map((lead) => (
                    <option key={lead.id} value={lead.id}>
                      {lead.fullName}
                    </option>
                  ))}
                </select>
              </label>

              <label>
                Not Başlığı
                <input
                  required
                  placeholder="Örn: 2. görüşme değerlendirmesi"
                  value={studentNoteForm.title}
                  onChange={(event) =>
                    setStudentNoteForm((previous) => ({
                      ...previous,
                      title: event.target.value,
                    }))
                  }
                />
              </label>

              <p className="subtext">
                Uzun notları Windows Not Defteri gibi sağdaki alanda yazın. Notlar oturum adınızla kaydedilir;
                yalnızca kendi notlarınızı düzenleyebilirsiniz.
              </p>

              <div className="button-row student-note-button-row">
                <button type="submit" disabled={working}>
                  {editingStudentNoteId ? "Notu Güncelle" : "Notu Kaydet"}
                </button>
                {editingStudentNoteId ? (
                  <button type="button" className="secondary" onClick={handleCancelStudentNoteEdit}>
                    Düzenlemeyi İptal Et
                  </button>
                ) : null}
              </div>
            </aside>

            <article className="card student-notes-editor-panel">
              <div className="notepad-panel-head">
                <div>
                  <h2>Not Defteri</h2>
                  <p className="subtext">
                    {studentNoteForm.title.trim() || "Başlıksız not"} • Metin Belgesi görünümü
                  </p>
                </div>
                <button
                  type="button"
                  className="secondary"
                  onClick={() => setStudentNoteEditorFullscreen(true)}
                >
                  Tam Ekran
                </button>
              </div>

              <div className="student-note-editor-shell">
                <textarea
                  className="student-note-editor"
                  required
                  spellCheck={false}
                  placeholder="Buraya uzun notunuzu yazın..."
                  value={studentNoteForm.content}
                  onChange={(event) => handleStudentNoteContentChange(event.target.value)}
                />
                <div className="student-note-editor-meta">
                  <small>
                    Satır {studentNoteDraftMetrics.lineCount} •{" "}
                    {studentNoteDraftMetrics.characterCount.toLocaleString("tr-TR")} karakter
                  </small>
                  <small>Windows Not Defteri benzeri düzenleme</small>
                </div>
              </div>
            </article>
          </form>

          <article className="card">
            <h2>Öğrenci Not Arşivi</h2>
            <div className="finance-summary-grid">
              <div className="mini-stat">
                <span>Toplam Not</span>
                <strong>{studentNotes.length}</strong>
              </div>
              <div className="mini-stat">
                <span>Toplam Not Dosyası</span>
                <strong>{studentNoteAttachments.length}</strong>
              </div>
              <div className="mini-stat">
                <span>Filtrelenen Not</span>
                <strong>{filteredStudentNotes.length}</strong>
              </div>
            </div>

            <div className="filter-row student-note-filter-row">
              <label>
                Öğrenci filtresi
                <select
                  value={studentNoteLeadFilter}
                  onChange={(event) => setStudentNoteLeadFilter(event.target.value)}
                  disabled={working}
                >
                  <option value="all">Tüm adaylar</option>
                  {sortedLeads.map((lead) => (
                    <option key={lead.id} value={String(lead.id)}>
                      {lead.fullName}
                    </option>
                  ))}
                </select>
              </label>
              <button
                type="button"
                className="secondary"
                onClick={() => setStudentNoteLeadFilter("all")}
              >
                Filtreyi Temizle
              </button>
            </div>

            {filteredStudentNotes.length === 0 ? (
              <p className="subtext">Henüz öğrenci notu bulunmuyor.</p>
            ) : (
              <div className="student-note-list">
                {filteredStudentNotes.map((note) => {
                  const noteAttachments = studentNoteAttachmentsByNoteId.get(note.id) ?? [];
                  const noteEditable = canEditStudentNote(note.authorName);

                  return (
                    <article
                      key={note.id}
                      className={`student-note-card ${editingStudentNoteId === note.id ? "editing" : ""}`}
                    >
                      <div className="student-note-head">
                        <div>
                          <h3>{note.title}</h3>
                          <p className="subtext">
                            Öğrenci: <strong>{note.leadName || "-"}</strong> | Öğretmen:{" "}
                            <strong>{note.authorName}</strong>
                          </p>
                          <small>
                            Oluşturma: {formatDate(note.createdAt)} | Son güncelleme:{" "}
                            {formatDate(note.updatedAt)} | {note.content.length.toLocaleString("tr-TR")} karakter
                          </small>
                        </div>
                        <div className="action-row compact">
                          {noteEditable ? (
                            <>
                              <button
                                type="button"
                                className="secondary"
                                onClick={() => handleStartStudentNoteEdit(note.id)}
                                disabled={working || studentNoteUploadTargetId !== null}
                              >
                                {editingStudentNoteId === note.id ? "Düzenleniyor" : "Not Defterinde Aç"}
                              </button>
                              <button
                                type="button"
                                className="secondary"
                                onClick={() => void handleAddStudentNoteAttachments(note.id)}
                                disabled={studentNoteUploadTargetId !== null || working}
                              >
                                {studentNoteUploadTargetId === note.id ? "Yükleniyor..." : "Dosya Ekle"}
                              </button>
                            </>
                          ) : (
                            <small className="student-note-readonly-badge">Salt okunur</small>
                          )}
                        </div>
                      </div>

                      {!noteEditable ? (
                        <p className="subtext">
                          Bu notu yalnızca <strong>{note.authorName}</strong> güncelleyebilir.
                        </p>
                      ) : null}

                      <pre className="student-note-content">{note.content || " "}</pre>

                      <div className="student-note-attachments">
                        <h4>Dosyalar ({noteAttachments.length})</h4>
                        {noteAttachments.length === 0 ? (
                          <p className="subtext">Bu not için henüz dosya eklenmemiş.</p>
                        ) : (
                          <ul className="student-note-attachment-list">
                            {noteAttachments.map((attachment) => (
                              <li key={attachment.id}>
                                <div>
                                  <strong>{attachment.originalName}</strong>
                                  <small>
                                    {attachment.sizeLabel} | {formatDate(attachment.createdAt)}
                                  </small>
                                </div>
                                <div className="action-row compact">
                                  <button
                                    type="button"
                                    className="secondary"
                                    onClick={() => void handleOpenStudentNoteAttachment(attachment.id)}
                                    disabled={studentNoteOpenAttachmentId !== null}
                                  >
                                    {studentNoteOpenAttachmentId === attachment.id ? "Açılıyor..." : "Aç"}
                                  </button>
                                  {noteEditable ? (
                                    <button
                                      type="button"
                                      className="danger"
                                      onClick={() =>
                                        void handleDeleteStudentNoteAttachment(
                                          attachment.id,
                                          attachment.originalName,
                                        )
                                      }
                                      disabled={studentNoteDeleteAttachmentId !== null}
                                    >
                                      {studentNoteDeleteAttachmentId === attachment.id
                                        ? "Siliniyor..."
                                        : "Sil"}
                                    </button>
                                  ) : null}
                                </div>
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </article>
        </section>
      ) : null}

      {activeTab === "checklist" ? (
        <section className="content-grid checklist-layout">
          <form className="card form-card checklist-form" onSubmit={handleChecklistSubmit}>
            <h2>Checklist Maddesi Ekle</h2>

            <label>
              Öğrenci Adayı
              <select
                value={checklistForm.leadId ?? ""}
                onChange={(event) =>
                  setChecklistForm((previous) => ({
                    ...previous,
                    leadId: event.target.value ? Number(event.target.value) : null,
                  }))
                }
              >
                <option value="">Seçili değil</option>
                {sortedLeads.map((lead) => (
                  <option key={lead.id} value={lead.id}>
                    {lead.fullName}
                  </option>
                ))}
              </select>
            </label>

            <label>
              Evrak / İşlem Başlığı
              <input
                required
                placeholder="Pasaport fotokopisi, niyet mektubu..."
                value={checklistForm.title}
                onChange={(event) =>
                  setChecklistForm((previous) => ({ ...previous, title: event.target.value }))
                }
              />
            </label>

            <label>
              Son Tarih
              <input
                type="date"
                value={checklistForm.dueDate}
                onChange={(event) =>
                  setChecklistForm((previous) => ({ ...previous, dueDate: event.target.value }))
                }
              />
            </label>

            <div className="button-row">
              <button type="submit" disabled={working}>
                Madde Ekle
              </button>
              <button
                type="button"
                className="secondary"
                onClick={handleSeedChecklist}
                disabled={working}
              >
                Seçili adaya hazır set ekle
              </button>
            </div>
          </form>

          <article className="card">
            <h2>Başvuru Checklist Takibi</h2>
            <div className="filter-row checklist-filter-row">
              <label>
                Aday filtresi
                <select
                  value={checklistLeadFilter}
                  onChange={(event) => setChecklistLeadFilter(event.target.value)}
                  disabled={working}
                >
                  <option value="all">Tüm adaylar</option>
                  {sortedLeads.map((lead) => (
                    <option key={lead.id} value={String(lead.id)}>
                      {lead.fullName}
                    </option>
                  ))}
                </select>
              </label>
              <button
                type="button"
                className="secondary"
                onClick={() => setChecklistLeadFilter("all")}
              >
                Filtreyi Temizle
              </button>
            </div>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Aday</th>
                    <th>Madde</th>
                    <th>Son Tarih</th>
                    <th>Durum</th>
                    <th>İşlem</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredChecklistItems.length === 0 ? (
                    <tr>
                      <td colSpan={5}>
                        {checklistItems.length === 0
                          ? "Henüz checklist kaydı bulunmuyor."
                          : "Seçili filtreye uygun checklist kaydı bulunmuyor."}
                      </td>
                    </tr>
                  ) : (
                    filteredChecklistItems.map((item) => (
                      <tr key={item.id} className={item.isDone ? "row-done" : ""}>
                        <td>{item.leadName || "-"}</td>
                        <td>{item.title}</td>
                        <td>{formatDate(item.dueDate)}</td>
                        <td>
                          <label className="inline-toggle">
                            <input
                              type="checkbox"
                              checked={item.isDone}
                              onChange={() =>
                                void runWithRefresh(() =>
                                  crmApi.toggleChecklistItem({ itemId: item.id }),
                                )
                              }
                              disabled={working}
                            />
                            <span>{item.isDone ? "Tamamlandı" : "Bekliyor"}</span>
                          </label>
                        </td>
                        <td>
                          <button
                            type="button"
                            className="danger"
                            onClick={() =>
                              void runWithRefresh(() =>
                                crmApi.deleteChecklistItem({ itemId: item.id }),
                              )
                            }
                            disabled={working}
                          >
                            Sil
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </article>
        </section>
      ) : null}

      {activeTab === "finance" ? (
        <section className="finance-layout">
          <div className="content-grid">
            <form className="card form-card" onSubmit={handleScholarshipSubmit}>
              <h2>Burs Kaydı</h2>

              <label>
                Öğrenci Adayı
                <select
                  value={scholarshipForm.leadId ?? ""}
                  onChange={(event) =>
                    setScholarshipForm((previous) => ({
                      ...previous,
                      leadId: event.target.value ? Number(event.target.value) : null,
                    }))
                  }
                >
                  <option value="">Seçili değil</option>
                  {sortedLeads.map((lead) => (
                    <option key={lead.id} value={lead.id}>
                      {lead.fullName}
                    </option>
                  ))}
                </select>
              </label>

              <label>
                Burs Tipi
                <select
                  value={scholarshipForm.scholarshipType}
                  onChange={(event) =>
                    setScholarshipForm((previous) => ({
                      ...previous,
                      scholarshipType: event.target.value,
                    }))
                  }
                >
                  {bootstrap.metadata.scholarshipTypes.map((scholarshipType) => (
                    <option key={scholarshipType} value={scholarshipType}>
                      {getLabel(scholarshipType, SCHOLARSHIP_TYPE_LABELS)}
                    </option>
                  ))}
                </select>
              </label>

              <label>
                Burs Oranı (%)
                <input
                  type="number"
                  min={0}
                  max={100}
                  value={scholarshipForm.scholarshipPercent ?? 0}
                  onChange={(event) =>
                    setScholarshipForm((previous) => ({
                      ...previous,
                      scholarshipPercent: Number(event.target.value),
                    }))
                  }
                />
              </label>

              <label>
                Burs Tutarı (TL)
                <input
                  type="number"
                  min={0}
                  step={100}
                  value={scholarshipForm.scholarshipAmount ?? 0}
                  onChange={(event) =>
                    setScholarshipForm((previous) => ({
                      ...previous,
                      scholarshipAmount: Number(event.target.value),
                    }))
                  }
                />
              </label>

              <label>
                Durum
                <select
                  value={scholarshipForm.status}
                  onChange={(event) =>
                    setScholarshipForm((previous) => ({
                      ...previous,
                      status: event.target.value as SaveScholarshipInput["status"],
                    }))
                  }
                >
                  {bootstrap.metadata.scholarshipStatuses.map((status) => (
                    <option key={status} value={status}>
                      {getLabel(status, SCHOLARSHIP_STATUS_LABELS)}
                    </option>
                  ))}
                </select>
              </label>

              <label>
                Notlar
                <textarea
                  value={scholarshipForm.notes ?? ""}
                  onChange={(event) =>
                    setScholarshipForm((previous) => ({
                      ...previous,
                      notes: event.target.value,
                    }))
                  }
                />
              </label>

              <button type="submit" disabled={working}>
                Burs Kaydını Kaydet
              </button>
            </form>

            <article className="card">
              <h2>Burs Kayıtları</h2>
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Aday</th>
                      <th>Tip</th>
                      <th>Oran</th>
                      <th>Tutar</th>
                      <th>Durum</th>
                    </tr>
                  </thead>
                  <tbody>
                    {scholarships.length === 0 ? (
                      <tr>
                        <td colSpan={5}>Henüz burs kaydı bulunmuyor.</td>
                      </tr>
                    ) : (
                      scholarships.map((record) => (
                        <tr key={record.id}>
                          <td>{record.leadName || "-"}</td>
                          <td>{getLabel(record.scholarshipType, SCHOLARSHIP_TYPE_LABELS)}</td>
                          <td>%{record.scholarshipPercent}</td>
                          <td>{record.scholarshipAmount.toLocaleString("tr-TR")} TL</td>
                          <td>{getLabel(record.status, SCHOLARSHIP_STATUS_LABELS)}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </article>
          </div>

          <section className="content-grid">
            <form className="card form-card" onSubmit={handlePaymentSubmit}>
              <h2>Ödeme Planı / Taksit</h2>

              <label>
                Öğrenci Adayı
                <select
                  value={paymentForm.leadId ?? ""}
                  onChange={(event) =>
                    setPaymentForm((previous) => ({
                      ...previous,
                      leadId: event.target.value ? Number(event.target.value) : null,
                    }))
                  }
                >
                  <option value="">Seçili değil</option>
                  {sortedLeads.map((lead) => (
                    <option key={lead.id} value={lead.id}>
                      {lead.fullName}
                    </option>
                  ))}
                </select>
              </label>

              <label>
                Taksit Başlığı
                <input
                  required
                  placeholder="1. Taksit / Kayıt Ücreti"
                  value={paymentForm.title}
                  onChange={(event) =>
                    setPaymentForm((previous) => ({ ...previous, title: event.target.value }))
                  }
                />
              </label>

              <label>
                Tutar (TL)
                <input
                  type="number"
                  required
                  min={0}
                  step={100}
                  value={paymentForm.amount}
                  onChange={(event) =>
                    setPaymentForm((previous) => ({
                      ...previous,
                      amount: Number(event.target.value),
                    }))
                  }
                />
              </label>

              <label>
                Son Ödeme Tarihi
                <input
                  type="date"
                  value={paymentForm.dueDate ?? ""}
                  onChange={(event) =>
                    setPaymentForm((previous) => ({ ...previous, dueDate: event.target.value }))
                  }
                />
              </label>

              <button type="submit" disabled={working}>
                Taksit Ekle
              </button>
            </form>

            <article className="card">
              <h2>Ödeme Takibi</h2>
              <div className="finance-summary-grid">
                <div className="mini-stat">
                  <span>Planlanan</span>
                  <strong>{formatCurrency(financeReport.summary.totalPlanned)}</strong>
                </div>
                <div className="mini-stat">
                  <span>Tahsil Edilen</span>
                  <strong>{formatCurrency(financeReport.summary.totalCollected)}</strong>
                </div>
                <div className="mini-stat">
                  <span>Bekleyen</span>
                  <strong>{formatCurrency(financeReport.summary.totalPending)}</strong>
                </div>
                <div className="mini-stat">
                  <span>Gecikmiş</span>
                  <strong>{formatCurrency(financeReport.summary.overdueAmount)}</strong>
                </div>
                <div className="mini-stat">
                  <span>{UPCOMING_DUE_DAYS} Gün İçinde Vade ({financeReport.summary.upcomingCount})</span>
                  <strong>{formatCurrency(financeReport.summary.upcomingAmount)}</strong>
                </div>
              </div>

              <div className="filter-row">
                <button
                  type="button"
                  className={paymentFilter === "all" ? "active-filter" : "secondary"}
                  onClick={() => setPaymentFilter("all")}
                >
                  Tümü ({payments.length})
                </button>
                <button
                  type="button"
                  className={paymentFilter === "pending" ? "active-filter" : "secondary"}
                  onClick={() => setPaymentFilter("pending")}
                >
                  Bekleyen ({payments.filter((payment) => !payment.isPaid).length})
                </button>
                <button
                  type="button"
                  className={paymentFilter === "overdue" ? "active-filter" : "secondary"}
                  onClick={() => setPaymentFilter("overdue")}
                >
                  Gecikmiş ({payments.filter((payment) => isPaymentOverdue(payment, todayStart)).length})
                </button>
                <button
                  type="button"
                  className={paymentFilter === "upcoming" ? "active-filter" : "secondary"}
                  onClick={() => setPaymentFilter("upcoming")}
                >
                  Yaklaşan (
                  {payments.filter((payment) =>
                    isPaymentUpcoming(payment, todayStart, UPCOMING_DUE_DAYS),
                  ).length}
                  )
                </button>
                <button
                  type="button"
                  className={paymentFilter === "paid" ? "active-filter" : "secondary"}
                  onClick={() => setPaymentFilter("paid")}
                >
                  Ödendi ({payments.filter((payment) => payment.isPaid).length})
                </button>
              </div>

              <div className="action-row finance-report-row">
                <label>
                  Finans raporu adayı
                  <select
                    value={financeReportLeadId ?? ""}
                    onChange={(event) =>
                      setFinanceReportLeadId(event.target.value ? Number(event.target.value) : null)
                    }
                    disabled={working}
                  >
                    <option value="">Seçili değil</option>
                    {sortedLeads.map((lead) => (
                      <option key={lead.id} value={lead.id}>
                        {lead.fullName}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Rapor modu
                  <select
                    value={financeReportMode}
                    onChange={(event) => setFinanceReportMode(event.target.value as FinanceReportMode)}
                    disabled={working}
                  >
                    <option value="parent">Veliye Uygun</option>
                    <option value="internal">İç Kullanım Detay</option>
                  </select>
                </label>
                <button
                  type="button"
                  className="secondary"
                  onClick={() => void handleExportFinanceReport()}
                  disabled={working}
                >
                  Finans PDF
                </button>
              </div>

              <div className="action-row">
                <button type="button" className="secondary" onClick={handleExportFilteredPayments}>
                  Filtreyi CSV Dışa Aktar
                </button>
                <button type="button" className="secondary" onClick={handleExportMonthlyReport}>
                  Aylık Rapor CSV
                </button>
              </div>

              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Aday</th>
                      <th>Taksit</th>
                      <th>Tutar</th>
                      <th>Son Tarih</th>
                      <th>Durum</th>
                      <th>İşlem</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredPayments.length === 0 ? (
                      <tr>
                        <td colSpan={6}>
                          {payments.length === 0
                            ? "Henüz taksit kaydı bulunmuyor."
                            : "Seçili filtrede uygun taksit yok."}
                        </td>
                      </tr>
                    ) : (
                      filteredPayments.map((payment) => {
                        const overdue = isPaymentOverdue(payment, todayStart);
                        const upcoming = isPaymentUpcoming(payment, todayStart, UPCOMING_DUE_DAYS);

                        return (
                          <tr
                            key={payment.id}
                            className={`${payment.isPaid ? "row-done" : ""} ${
                              overdue ? "row-overdue" : ""
                            } ${upcoming ? "row-upcoming" : ""}`}
                          >
                          <td>{payment.leadName || "-"}</td>
                          <td>{payment.title}</td>
                          <td>{payment.amount.toLocaleString("tr-TR")} TL</td>
                            <td>
                              <div className="due-cell">
                                <span>{formatDate(payment.dueDate)}</span>
                                {overdue ? <small className="status-chip overdue">Gecikmiş</small> : null}
                                {upcoming ? (
                                  <small className="status-chip upcoming">
                                    {UPCOMING_DUE_DAYS} gün içinde
                                  </small>
                                ) : null}
                              </div>
                            </td>
                          <td>
                            <label className="inline-toggle">
                              <input
                                type="checkbox"
                                checked={payment.isPaid}
                                onChange={() =>
                                  void runWithRefresh(() =>
                                    crmApi.togglePaymentInstallment({
                                      installmentId: payment.id,
                                    }),
                                  )
                                }
                                disabled={working}
                              />
                                <span>
                                  {payment.isPaid
                                    ? `Ödendi (${formatDate(payment.paidAt)})`
                                    : overdue
                                      ? "Gecikmiş"
                                      : upcoming
                                        ? "Yaklaşan vade"
                                      : "Bekliyor"}
                                </span>
                            </label>
                          </td>
                          <td>
                            <button
                              type="button"
                              className="danger"
                              onClick={() =>
                                void runWithRefresh(() =>
                                  crmApi.deletePaymentInstallment({
                                    installmentId: payment.id,
                                  }),
                                )
                              }
                              disabled={working}
                            >
                              Sil
                            </button>
                          </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </article>
          </section>

          <article className="card">
            <div className="card-head">
              <h2>Aylık Tahsilat Raporu</h2>
              <button type="button" className="secondary" onClick={handleExportMonthlyReport}>
                CSV İndir
              </button>
            </div>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Ay</th>
                    <th>Planlanan</th>
                    <th>Tahsil Edilen</th>
                    <th>Bekleyen</th>
                    <th>Gecikmiş</th>
                  </tr>
                </thead>
                <tbody>
                  {financeReport.monthlyRows.length === 0 ? (
                    <tr>
                      <td colSpan={5}>Rapor için ödeme kaydı bulunmuyor.</td>
                    </tr>
                  ) : (
                    financeReport.monthlyRows.map((row) => (
                      <tr key={row.key}>
                        <td>{formatMonthKey(row.key)}</td>
                        <td>{formatCurrency(row.planned)}</td>
                        <td>{formatCurrency(row.collected)}</td>
                        <td>{formatCurrency(row.pending)}</td>
                        <td>{formatCurrency(row.overdue)}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </article>
        </section>
      ) : null}

      {activeTab === "activity" ? (
        <section className="activity-layout">
          <article className="card">
            <div className="card-head">
              <h2>Aktivite Zaman Çizelgesi</h2>
              <span className="subtext">
                Gösterilen {filteredActivityLogs.length} / {activityLogs.length} işlem
              </span>
            </div>
            <p className="subtext">
              Aday, görev, iletişim, evrak, checklist, ödeme, burs, rapor ve yedekleme işlemleri
              otomatik olarak burada kayıt altına alınır.
            </p>
            <div className="filter-row activity-filter-row">
              <label>
                Şube
                <select
                  value={activityBranchFilter}
                  onChange={(event) => setActivityBranchFilter(event.target.value)}
                  disabled={working}
                >
                  <option value="all">Tüm şubeler</option>
                  {crmBranches.map((branch) => (
                    <option key={branch.id} value={branch.id}>
                      {branch.name}
                      {branch.city ? ` (${branch.city})` : ""}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                İşlem türü
                <select
                  value={activityEntityFilter}
                  onChange={(event) =>
                    setActivityEntityFilter(event.target.value as ActivityEntityFilter)
                  }
                  disabled={working}
                >
                  <option value="all">Tüm türler</option>
                  {ACTIVITY_ENTITY_FILTER_OPTIONS.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Aday
                <select
                  value={activityLeadFilter}
                  onChange={(event) => setActivityLeadFilter(event.target.value)}
                  disabled={working}
                >
                  <option value="all">Tüm adaylar</option>
                  {sortedLeads.map((lead) => (
                    <option key={lead.id} value={String(lead.id)}>
                      {lead.fullName}
                    </option>
                  ))}
                </select>
              </label>
              <button
                type="button"
                className="secondary"
                onClick={() => {
                  setActivityBranchFilter("all");
                  setActivityEntityFilter("all");
                  setActivityLeadFilter("all");
                }}
              >
                Filtreyi Temizle
              </button>
            </div>

            {filteredActivityLogs.length === 0 ? (
              <p className="subtext">
                {activityLogs.length === 0
                  ? "Henüz aktivite kaydı bulunmuyor."
                  : "Seçili filtrelere uygun aktivite bulunmuyor."}
              </p>
            ) : (
              <ol className="activity-list">
                {filteredActivityLogs.map((log) => (
                  <li key={log.id} className="activity-item">
                    <span className="activity-dot" aria-hidden="true" />
                    <div className="activity-content">
                      <div className="activity-head">
                        <strong>{log.action}</strong>
                        <span>{formatDate(log.createdAt)}</span>
                      </div>
                      {log.detail ? <p>{log.detail}</p> : null}
                      <small>
                        {getLabel(log.entityType, ACTIVITY_ENTITY_LABELS)}
                        {log.branchName ? ` • Şube: ${log.branchName}` : ""}
                        {log.leadName ? ` • Aday: ${log.leadName}` : ""}
                        {log.actor ? ` • Aktör: ${log.actor}` : ""}
                      </small>
                    </div>
                  </li>
                ))}
              </ol>
            )}
          </article>
        </section>
      ) : null}

      {activeTab === "backup" ? (
        <section className="content-grid">
          <article className="card">
            <h2>Otomatik Yedekleme</h2>
            <p className="subtext">
              Uygulama her gün otomatik olarak dahili yedek oluşturur. Ayrıca istediğiniz zaman
              manuel yedek alıp listedeki herhangi bir yedeği geri yükleyebilirsiniz.
            </p>
            <div className="backup-status-grid">
              <div className="mini-stat">
                <span>Son otomatik yedek</span>
                <strong>
                  {bootstrap.metadata.backupStatus.lastAutoBackupAt
                    ? formatDate(bootstrap.metadata.backupStatus.lastAutoBackupAt)
                    : "Henüz yok"}
                </strong>
                <small className="backup-status-hint">
                  {formatRelativeTime(bootstrap.metadata.backupStatus.lastAutoBackupAt)}
                </small>
              </div>
              <div className="mini-stat">
                <span>Sonraki otomatik kontrol</span>
                <strong>
                  {bootstrap.metadata.backupStatus.nextAutoBackupRunAt
                    ? formatDate(bootstrap.metadata.backupStatus.nextAutoBackupRunAt)
                    : "-"}
                </strong>
                <small className="backup-status-hint">
                  {bootstrap.metadata.backupStatus.nextAutoBackupRunAt
                    ? formatRelativeTime(bootstrap.metadata.backupStatus.nextAutoBackupRunAt)
                    : "Zamanlayıcı aktif değil"}
                </small>
              </div>
              <div className="mini-stat">
                <span>Kontrol sıklığı</span>
                <strong>
                  {formatMinutesAsInterval(
                    bootstrap.metadata.backupStatus.autoBackupCheckIntervalMinutes,
                  )}
                </strong>
                <small className="backup-status-hint">
                  Mevcut saklama limiti: {bootstrap.metadata.backupSettings.autoBackupRetention}
                </small>
              </div>
            </div>
            <div className="backup-settings-row">
              <label>
                Otomatik yedek saklama limiti
                <input
                  type="number"
                  min={bootstrap.metadata.backupSettings.minAutoBackupRetention}
                  max={bootstrap.metadata.backupSettings.maxAutoBackupRetention}
                  value={backupRetentionDraft}
                  onChange={(event) => setBackupRetentionDraft(Number(event.target.value) || 0)}
                />
              </label>
              <button type="button" onClick={handleUpdateBackupSettings} disabled={working}>
                Limiti Kaydet
              </button>
            </div>
            <p className="subtext">
              Yedek klasörü:
              <span className="mono-inline">{bootstrap.metadata.backupDirectory}</span>
            </p>
            <div className="action-row">
              <button type="button" onClick={handleCreateManagedBackup} disabled={working}>
                Şimdi Dahili Yedek Oluştur
              </button>
              <button
                type="button"
                className="secondary"
                onClick={handleOpenBackupDirectory}
                disabled={working}
              >
                Yedek Klasörünü Aç
              </button>
              <button type="button" className="secondary" onClick={handleBackup} disabled={working}>
                Harici .db Yedeği Al
              </button>
            </div>
          </article>

          <article className="card">
            <h2>Yedek Geçmişi</h2>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Tür</th>
                    <th>Dosya</th>
                    <th>Tarih</th>
                    <th>Boyut</th>
                    <th>İşlem</th>
                  </tr>
                </thead>
                <tbody>
                  {managedBackups.length === 0 ? (
                    <tr>
                      <td colSpan={5}>Henüz dahili yedek bulunmuyor.</td>
                    </tr>
                  ) : (
                    managedBackups.map((backup) => (
                      <tr key={backup.fileName}>
                        <td>
                          <span className={`status-chip ${backup.kind === "auto" ? "auto" : "manual"}`}>
                            {BACKUP_KIND_LABELS[backup.kind]}
                          </span>
                        </td>
                        <td>
                          <span className="mono-inline">{backup.fileName}</span>
                        </td>
                        <td>{formatDate(backup.createdAt)}</td>
                        <td>{backup.sizeLabel}</td>
                        <td>
                          <button
                            type="button"
                            className="secondary"
                            onClick={() => void handleRestoreManagedBackup(backup.fileName)}
                            disabled={working}
                          >
                            Geri Yükle
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </article>
        </section>
      ) : null}

      {activeTab === "settings" ? (
        <section className="settings-layout">
          <form className="card settings-form" onSubmit={handleSaveReportSettings}>
            <div className="card-head">
              <h2>Ayarlar Paneli</h2>
              <span className="subtext">Rapor markalama, şablon metinleri ve kurum dili yönetimi</span>
            </div>

            <div className="settings-grid">
              <label>
                Kurum Adı
                <input
                  value={reportSettingsDraft.organizationName}
                  onChange={(event) => handleReportSettingsChange("organizationName", event.target.value)}
                />
              </label>
              <label>
                Danışman Adı
                <input
                  value={reportSettingsDraft.advisorName}
                  onChange={(event) => handleReportSettingsChange("advisorName", event.target.value)}
                />
              </label>
              <label>
                İmza Üst Notu
                <input
                  value={reportSettingsDraft.signatureNote}
                  onChange={(event) => handleReportSettingsChange("signatureNote", event.target.value)}
                />
              </label>
              <label>
                Kurum Dili Tonu
                <select
                  value={reportSettingsDraft.institutionTone}
                  onChange={(event) =>
                    handleReportSettingsChange("institutionTone", event.target.value as InstitutionTone)
                  }
                >
                  {bootstrap.metadata.reportLanguageTones.map((tone) => (
                    <option key={tone} value={tone}>
                      {INSTITUTION_TONE_LABELS[tone]}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Aday Terimi
                <input
                  value={reportSettingsDraft.candidateTerm}
                  onChange={(event) => handleReportSettingsChange("candidateTerm", event.target.value)}
                />
              </label>
              <label>
                Öğrenci Terimi
                <input
                  value={reportSettingsDraft.studentTerm}
                  onChange={(event) => handleReportSettingsChange("studentTerm", event.target.value)}
                />
              </label>
              <label>
                Veli Terimi
                <input
                  value={reportSettingsDraft.parentTerm}
                  onChange={(event) => handleReportSettingsChange("parentTerm", event.target.value)}
                />
              </label>
              <label>
                Danışman Terimi
                <input
                  value={reportSettingsDraft.advisorTerm}
                  onChange={(event) => handleReportSettingsChange("advisorTerm", event.target.value)}
                />
              </label>
            </div>

            <article className="settings-watermark-card">
              <h3>Arka Plan Logo Yoğunluğu</h3>
              <p className="subtext">
                Canlı önizleme açıktır. Kaydırıcıyı hareket ettirdikçe tüm sekmelerdeki watermark anında güncellenir.
              </p>
              <div className="settings-watermark-row">
                <label>
                  Yoğunluk (%)
                  <input
                    type="range"
                    min={bootstrap.metadata.uiSettings.minWatermarkIntensity}
                    max={bootstrap.metadata.uiSettings.maxWatermarkIntensity}
                    value={watermarkIntensityDraft}
                    onChange={(event) => setWatermarkIntensityDraft(Number(event.target.value) || 0)}
                  />
                </label>
                <strong className="watermark-value">%{watermarkIntensityDraft}</strong>
                <button type="button" onClick={() => void handleSaveWatermarkIntensity()} disabled={working}>
                  Arka Planı Kaydet
                </button>
              </div>
            </article>

            <article className="settings-logo-card">
              <h3>Rapor Logo Ayarı</h3>
              <p className="subtext">
                Maksimum logo boyutu: {Math.round(bootstrap.metadata.maxReportLogoSizeBytes / 1024)} KB
              </p>
              <div className="settings-logo-grid">
                <label>
                  Logo dosyası yükle
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/jpg,image/webp,image/svg+xml"
                    onChange={handleReportLogoFileChange}
                  />
                </label>
                <div className="settings-logo-preview">
                  {reportSettingsDraft.logoDataUrl ? (
                    <img src={reportSettingsDraft.logoDataUrl} alt="Rapor logosu" />
                  ) : (
                    <div className="settings-logo-fallback">Varsayılan logo kullanılacak</div>
                  )}
                </div>
              </div>
              <div className="action-row compact">
                <button type="button" className="secondary" onClick={handleClearReportLogo} disabled={working}>
                  Logoyu Temizle
                </button>
              </div>
            </article>

            <div className="settings-grid single-column">
              <label>
                Veli PDF Giriş Metni
                <textarea
                  value={reportSettingsDraft.parentReportIntro}
                  onChange={(event) => handleReportSettingsChange("parentReportIntro", event.target.value)}
                />
              </label>
              <label>
                Finans PDF Giriş Metni
                <textarea
                  value={reportSettingsDraft.financeReportIntro}
                  onChange={(event) => handleReportSettingsChange("financeReportIntro", event.target.value)}
                />
              </label>
              <label>
                Yönetici Özeti Giriş Metni
                <textarea
                  value={reportSettingsDraft.managerReportIntro}
                  onChange={(event) => handleReportSettingsChange("managerReportIntro", event.target.value)}
                />
              </label>
              <label>
                Rapor Alt Notu
                <textarea
                  value={reportSettingsDraft.reportFooterNote}
                  onChange={(event) => handleReportSettingsChange("reportFooterNote", event.target.value)}
                />
              </label>
            </div>

            <div className="action-row">
              <button type="submit" disabled={working}>
                Ayarları Kaydet
              </button>
            </div>
          </form>

          <article className="card user-management-card">
            <div className="card-head">
              <h2>Şube Yönetimi</h2>
              <span className="subtext">Bayi / şehir şubelerini ekleyin</span>
            </div>
            <form className="user-create-form" onSubmit={(event) => void handleCreateBranch(event)}>
              <div className="settings-grid">
                <label>
                  Şube Adı
                  <input
                    required
                    value={newBranchForm.name}
                    onChange={(event) =>
                      setNewBranchForm((previous) => ({ ...previous, name: event.target.value }))
                    }
                  />
                </label>
                <label>
                  Şehir
                  <input
                    value={newBranchForm.city}
                    onChange={(event) =>
                      setNewBranchForm((previous) => ({ ...previous, city: event.target.value }))
                    }
                  />
                </label>
                <label>
                  Kod
                  <input
                    required
                    placeholder="ORN: ANK"
                    value={newBranchForm.code}
                    onChange={(event) =>
                      setNewBranchForm((previous) => ({ ...previous, code: event.target.value }))
                    }
                  />
                </label>
              </div>
              <button type="submit" disabled={working}>
                Şube Oluştur
              </button>
            </form>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Ad</th>
                    <th>Şehir</th>
                    <th>Kod</th>
                    <th>Durum</th>
                  </tr>
                </thead>
                <tbody>
                  {crmBranches.map((branch) => (
                    <tr key={branch.id}>
                      <td>{branch.name}</td>
                      <td>{branch.city || "-"}</td>
                      <td>{branch.code}</td>
                      <td>{branch.isActive ? "Aktif" : "Pasif"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </article>

          <article className="card user-management-card">
            <div className="card-head">
              <h2>Kullanıcı Yönetimi</h2>
              <span className="subtext">Öğretmen / bayi hesaplarını şubeye atayın</span>
            </div>

            <form className="user-create-form" onSubmit={(event) => void handleCreateUser(event)}>
              <div className="settings-grid">
                <label>
                  Kullanıcı Adı
                  <input
                    required
                    value={newUserForm.username}
                    onChange={(event) =>
                      setNewUserForm((previous) => ({ ...previous, username: event.target.value }))
                    }
                  />
                </label>
                <label>
                  Görünen Ad
                  <input
                    required
                    value={newUserForm.displayName}
                    onChange={(event) =>
                      setNewUserForm((previous) => ({ ...previous, displayName: event.target.value }))
                    }
                  />
                </label>
                <label>
                  Şifre
                  <input
                    required
                    type="password"
                    value={newUserForm.password}
                    onChange={(event) =>
                      setNewUserForm((previous) => ({ ...previous, password: event.target.value }))
                    }
                  />
                </label>
                <label>
                  Rol
                  <select
                    value={newUserForm.role}
                    onChange={(event) =>
                      setNewUserForm((previous) => ({
                        ...previous,
                        role: event.target.value as UserRole,
                      }))
                    }
                  >
                    <option value="teacher">Öğretmen</option>
                    <option value="admin">Yönetici</option>
                  </select>
                </label>
                <label>
                  Şube
                  <select
                    value={newUserForm.branchId ?? ""}
                    onChange={(event) =>
                      setNewUserForm((previous) => ({
                        ...previous,
                        branchId: event.target.value || null,
                      }))
                    }
                  >
                    <option value="">Merkez / atanmamış</option>
                    {crmBranches.map((branch) => (
                      <option key={branch.id} value={branch.id}>
                        {branch.name} ({branch.code})
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <button type="submit" disabled={working}>
                Kullanıcı Oluştur
              </button>
            </form>

            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Görünen Ad</th>
                    <th>Kullanıcı Adı</th>
                    <th>Rol</th>
                    <th>Şube</th>
                    <th>Durum</th>
                    <th>İşlem</th>
                  </tr>
                </thead>
                <tbody>
                  {crmUsers.length === 0 ? (
                    <tr>
                      <td colSpan={6}>Kayıtlı kullanıcı bulunmuyor.</td>
                    </tr>
                  ) : (
                    crmUsers.map((user) => (
                      <tr key={user.id}>
                        <td>{user.displayName}</td>
                        <td>{user.username}</td>
                        <td>{ROLE_LABELS[user.role]}</td>
                        <td>{user.branchName || "Merkez"}</td>
                        <td>{user.isActive ? "Aktif" : "Pasif"}</td>
                        <td>
                          {user.id === session.userId ? (
                            <small className="subtext">Mevcut oturum</small>
                          ) : (
                            <button
                              type="button"
                              className="secondary"
                              onClick={() => void handleToggleUserActive(user)}
                              disabled={working}
                            >
                              {user.isActive ? "Pasifleştir" : "Aktifleştir"}
                            </button>
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </article>
        </section>
      ) : null}

      {studentNoteEditorFullscreen && typeof document !== "undefined"
        ? createPortal(
            <div className="notepad-fullscreen-backdrop" onClick={() => setStudentNoteEditorFullscreen(false)}>
              <section className="notepad-fullscreen" onClick={(event) => event.stopPropagation()}>
                <header className="notepad-titlebar">
                  <div>
                    <strong>Not Defteri - {studentNoteForm.title.trim() || "Başlıksız not"}</strong>
                    <span>
                      {sortedLeads.find((lead) => lead.id === studentNoteForm.leadId)?.fullName ||
                        "Öğrenci seçilmedi"}{" "}
                      • {session.displayName}
                    </span>
                  </div>
                  <div className="action-row compact">
                    <button type="button" className="secondary" onClick={() => setStudentNoteEditorFullscreen(false)}>
                      Kapat
                    </button>
                    <button type="button" disabled={working} onClick={(event) => void handleStudentNoteSubmit(event)}>
                      {editingStudentNoteId ? "Notu Güncelle" : "Notu Kaydet"}
                    </button>
                  </div>
                </header>

                <textarea
                  className="notepad-fullscreen-editor"
                  spellCheck={false}
                  autoFocus
                  placeholder="Buraya uzun notunuzu yazın..."
                  value={studentNoteForm.content}
                  onChange={(event) => handleStudentNoteContentChange(event.target.value)}
                />

                <footer className="notepad-statusbar">
                  <small>
                    Satır {studentNoteDraftMetrics.lineCount} •{" "}
                    {studentNoteDraftMetrics.characterCount.toLocaleString("tr-TR")} karakter
                  </small>
                  <small>Tam ekran metin belgesi modu</small>
                </footer>
              </section>
            </div>,
            document.body,
          )
        : null}

      {documentPreview && typeof document !== "undefined"
        ? createPortal(
            <div className="preview-backdrop" onClick={handleCloseDocumentPreview}>
              <article className="preview-modal" onClick={(event) => event.stopPropagation()}>
                <div className="card-head">
                  <div>
                    <h2>{documentPreview.title}</h2>
                    <p className="subtext">{documentPreview.fileName}</p>
                  </div>
                  <button type="button" className="secondary" onClick={handleCloseDocumentPreview}>
                    Kapat
                  </button>
                </div>

                {documentPreview.kind === "image" && documentPreview.dataUrl ? (
                  <div className="preview-body">
                    <img src={documentPreview.dataUrl} alt={documentPreview.title} className="preview-image" />
                  </div>
                ) : null}

                {documentPreview.kind === "pdf" && documentPreview.dataUrl ? (
                  <div className="preview-body">
                    <iframe
                      src={documentPreview.dataUrl}
                      title={documentPreview.title}
                      className="preview-frame"
                    />
                  </div>
                ) : null}

                {documentPreview.kind === "text" ? (
                  <div className="preview-body">
                    <pre className="preview-text">{documentPreview.textContent || "Metin içeriği boş."}</pre>
                  </div>
                ) : null}

                {documentPreview.kind === "unsupported" ? (
                  <div className="preview-body">
                    <p className="subtext">
                      {documentPreview.message ||
                        "Bu dosya türü uygulama içinde önizlenemiyor. Sistemde açmayı deneyebilirsiniz."}
                    </p>
                  </div>
                ) : null}

                {documentPreview.message && documentPreview.kind !== "unsupported" ? (
                  <p className="subtext">{documentPreview.message}</p>
                ) : null}

                <div className="action-row">
                  <button
                    type="button"
                    className="secondary"
                    onClick={() => void handleOpenDocumentAttachment(documentPreview.attachmentId)}
                  >
                    Sistemde Aç
                  </button>
                </div>
              </article>
            </div>,
            document.body,
          )
        : null}

      <footer className="footer">Veritabanı dosyası: {bootstrap.metadata.dbPath}</footer>
    </main>
  );
}

export default App;
