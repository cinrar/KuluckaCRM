import {
  AUTH_EMAIL_DOMAIN,
  HQ_BRANCH_ID,
  isCloudConfigured,
  supabase,
  toAuthEmail,
} from "./supabaseClient";
import {
  COMMUNICATION_CHANNELS,
  COMMUNICATION_DIRECTIONS,
  DEFAULT_CHECKLIST_TITLES,
  DOCUMENT_ALLOWED_EXTENSIONS,
  IMPORT_ALLOWED_EXTENSIONS,
  MAX_DOCUMENT_SIZE_BYTES,
  MAX_REPORT_LOGO_SIZE_BYTES,
  PROGRAMS,
  REPORT_LANGUAGE_TONES,
  REQUIRED_DOCUMENT_TEMPLATES,
  SCHOLARSHIP_STATUSES,
  SCHOLARSHIP_TYPES,
  SOURCES,
  STAGES,
} from "./cloudConstants";
import {
  buildFinanceReportHtml,
  buildManagerSummaryReportHtml,
  buildParentReportHtml,
  DEFAULT_REPORT_SETTINGS,
  resolveReportLogoDataUrl,
} from "./reportTemplates";
import { addDaysToDateKey, istanbulDateKey, istanbulMonthKey, toDateKey } from "./calendarEvents";
import { normalizeCurrency, toTry } from "./money";
import { EMPTY_EXCHANGE_RATES, fetchExchangeRates } from "./exchangeRates";
import { asMoneyNumber, financeApi } from "../features/finance/financeApi";
import type {
  AddStudentNoteAttachmentsInput,
  AddStudentNoteAttachmentsResult,
  ApplyRequiredDocumentTemplatesInput,
  ApplyRequiredDocumentTemplatesResult,
  AuthSession,
  BootstrapPayload,
  Branch,
  ChecklistItemIdInput,
  CommunicationLogIdInput,
  CreateBranchInput,
  CreateCalendarEntryInput,
  CalendarEntry,
  CalendarEntryIdInput,
  Appointment,
  CreateChecklistItemInput,
  CreateCommunicationLogInput,
  CreateDocumentAttachmentInput,
  CreateDocumentAttachmentResult,
  CreateLeadInput,
  CreatePaymentInstallmentInput,
  CreatePaymentPlanInput,
  CreateStudentNoteInput,
  CreateTaskInput,
  CreateUserInput,
  CrmUser,
  DeleteStudentNoteAttachmentInput,
  DocumentAttachmentIdInput,
  ExportFinanceReportInput,
  GetDocumentPreviewInput,
  GetDocumentPreviewResult,
  ImportLeadsResult,
  Lead,
  LeadIdInput,
  LoginInput,
  LoginResult,
  PaymentInstallment,
  MergeDuplicateLeadsInput,
  PaymentInstallmentIdInput,
  PostponeReminderItemInput,
  ReportSettings,
  RestoreManagedBackupInput,
  SaveScholarshipInput,
  SessionResult,
  Stage,
  StudentNoteAttachmentIdInput,
  TaskIdInput,
  UpdateBackupSettingsInput,
  UpdateLeadInput,
  UpdateLeadStageInput,
  UpdateReportSettingsInput,
  UpdateStudentNoteInput,
  UpdateUiSettingsInput,
  UpdateUserInput,
  UserRole,
} from "../types/crm";

const isHqAdmin = (role: UserRole) => role === "admin";
const canManageBranchOps = (role: UserRole) => role === "admin" || role === "branch_manager";
const canOverrideNoteOwnership = (role: UserRole) => role === "admin" || role === "branch_manager";

const throwIfOffline = () => {
  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    throw new Error("İnternet bağlantısı gerekli. Cloud CRM çevrimdışı çalışmaz.");
  }
  if (!isCloudConfigured) {
    throw new Error("Supabase yapılandırması eksik. .env dosyasını kontrol edin.");
  }
};

let cachedSession: AuthSession | null = null;

const isAuthFailureMessage = (message: string) => {
  const normalized = message.toLocaleLowerCase("tr-TR");
  return (
    normalized.includes("jwt") ||
    normalized.includes("session") ||
    normalized.includes("oturum") ||
    normalized.includes("not authenticated") ||
    normalized.includes("unauthorized") ||
    normalized.includes("refresh_token") ||
    normalized.includes("invalid claim")
  );
};

function assertOk<T>(data: T | null | undefined, error: { message: string } | null, fallback: string): T {
  if (error) {
    const message = error.message || fallback;
    if (isAuthFailureMessage(message)) {
      cachedSession = null;
      throw new Error("Oturumunuz sona ermiş. Lütfen tekrar giriş yapın.");
    }
    throw new Error(message || fallback);
  }
  if (data === null || data === undefined) {
    throw new Error(fallback);
  }
  return data;
}

const formatSize = (bytes: number) => {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
};

const getExtension = (name: string) => {
  const idx = name.lastIndexOf(".");
  return idx >= 0 ? name.slice(idx).toLowerCase() : "";
};

const isPreviewable = (ext: string) =>
  [".pdf", ".png", ".jpg", ".jpeg", ".webp", ".txt"].includes(ext);

const mapProfileToSession = (
  profile: {
    id: string;
    username: string;
    display_name: string;
    role: "admin" | "branch_manager" | "teacher";
    branch_id: string | null;
    is_active: boolean;
  },
  branchName?: string,
): AuthSession => ({
  userId: profile.id,
  username: profile.username,
  displayName: profile.display_name,
  role: profile.role,
  branchId: profile.branch_id,
  branchName,
});

const requireSession = async (): Promise<AuthSession> => {
  throwIfOffline();

  let { data: authData, error: authError } = await supabase.auth.getSession();
  if (authError || !authData.session) {
    cachedSession = null;
    throw new Error("Bu işlem için oturum açmanız gerekir.");
  }

  const expiresAtMs = (authData.session.expires_at || 0) * 1000;
  const shouldRefresh = !expiresAtMs || expiresAtMs <= Date.now() + 60_000;
  if (shouldRefresh) {
    const { data: refreshed, error: refreshError } = await supabase.auth.refreshSession();
    if (refreshError || !refreshed.session) {
      cachedSession = null;
      await supabase.auth.signOut().catch(() => undefined);
      throw new Error("Oturumunuz sona ermiş. Lütfen tekrar giriş yapın.");
    }
    authData = { session: refreshed.session };
  }

  if (cachedSession && cachedSession.userId === authData.session.user.id) {
    return cachedSession;
  }

  const { data: profile, error } = await supabase
    .from("profiles")
    .select("id, username, display_name, role, branch_id, is_active, branches(name)")
    .eq("id", authData.session.user.id)
    .maybeSingle();

  if (error || !profile) {
    cachedSession = null;
    throw new Error("Kullanıcı profili bulunamadı. Tekrar giriş yapmayı deneyin.");
  }
  if (!profile.is_active) {
    cachedSession = null;
    throw new Error("Hesabınız pasif. Yönetici ile iletişime geçin.");
  }

  const branchRelation = profile.branches as { name?: string } | { name?: string }[] | null;
  const branchName = Array.isArray(branchRelation)
    ? branchRelation[0]?.name
    : branchRelation?.name;

  cachedSession = mapProfileToSession(profile, branchName);
  return cachedSession;
};

const resolveBranchId = async (explicit?: string | null) => {
  const session = await requireSession();
  if (isHqAdmin(session.role)) {
    return explicit || session.branchId || HQ_BRANCH_ID;
  }
  if (!session.branchId) {
    throw new Error(
      session.role === "branch_manager"
        ? "Şube yöneticisine şube atanmamış."
        : "Öğretmen hesabına şube atanmamış.",
    );
  }
  return session.branchId;
};

const resolveAssignedTeacherId = async (
  branchId: string,
  assignedTeacherId?: string | null,
): Promise<string | null> => {
  const teacherId = String(assignedTeacherId || "").trim();
  if (!teacherId) {
    return null;
  }

  const { data, error } = await supabase
    .from("profiles")
    .select("id, role, branch_id, is_active")
    .eq("id", teacherId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data || !data.is_active) {
    throw new Error("Seçilen öğretmen hesabı bulunamadı veya pasif.");
  }
  if (data.role !== "teacher") {
    throw new Error("Sorumlu olarak yalnızca öğretmen hesabı seçilebilir.");
  }
  if (String(data.branch_id || "") !== branchId) {
    throw new Error("Öğretmen, seçilen şubeye ait olmalıdır.");
  }
  return String(data.id);
};

const resolveAssignedTeacherIds = async (
  branchId: string,
  assignedTeacherIds?: string[] | null,
  fallbackId?: string | null,
): Promise<string[]> => {
  const raw = [
    ...(assignedTeacherIds || []).map((id) => String(id || "").trim()),
    String(fallbackId || "").trim(),
  ].filter(Boolean);
  const unique = [...new Set(raw)];
  const resolved: string[] = [];
  for (const teacherId of unique) {
    const id = await resolveAssignedTeacherId(branchId, teacherId);
    if (id) {
      resolved.push(id);
    }
  }
  return resolved;
};

const replaceLeadTeachers = async (leadId: number, teacherIds: string[]) => {
  const { error: deleteError } = await supabase.from("lead_teachers").delete().eq("lead_id", leadId);
  if (deleteError) throw new Error(deleteError.message);
  if (teacherIds.length === 0) {
    return;
  }
  const { error } = await supabase.from("lead_teachers").insert(
    teacherIds.map((teacherId) => ({ lead_id: leadId, teacher_id: teacherId })),
  );
  if (error) throw new Error(error.message);
};

const LEGACY_PAYMENT_WRITE_CLOSED =
  "Eski ödeme tablosuna yazma kapatıldı. Satış, taksit ve tahsilat için Finans ekranlarını kullanın.";

const syncLeadBranchRecords = async (leadId: number, branchId: string) => {
  const { error } = await supabase.rpc("move_lead_to_branch", {
    p_lead_id: leadId,
    p_branch_id: branchId,
  });
  if (error) {
    throw new Error(error.message);
  }
};

export const logActivity = async (input: {
  branchId?: string | null;
  entityType: string;
  entityId?: number | null;
  leadId?: number | null;
  leadName?: string;
  action: string;
  detail?: string;
}) => {
  const session = await requireSession();
  const { error } = await supabase.from("activity_logs").insert({
    branch_id: input.branchId ?? session.branchId,
    actor: session.displayName,
    entity_type: input.entityType,
    entity_id: input.entityId ?? null,
    lead_id: input.leadId ?? null,
    lead_name: input.leadName || "",
    action: input.action,
    detail: input.detail || "",
  });
  if (error) {
    throw new Error(error.message);
  }
};

const mapLead = (row: Record<string, unknown>): Lead => {
  const teacherRelation = (row.assigned_teacher ?? row.profiles) as
    | { display_name?: string }
    | { display_name?: string }[]
    | null
    | undefined;
  const teacherName = Array.isArray(teacherRelation)
    ? teacherRelation[0]?.display_name
    : teacherRelation?.display_name;

  return {
    id: Number(row.id),
    fullName: String(row.full_name || ""),
    phone: String(row.phone || ""),
    email: String(row.email || ""),
    parentName: String(row.parent_name || ""),
    studentLevel: String(row.student_level || ""),
    targetCountry: String(row.target_country || ""),
    programType: String(row.program_type || ""),
    stage: row.stage as Stage,
    source: String(row.source || ""),
    notes: String(row.notes || ""),
    branchId: row.branch_id ? String(row.branch_id) : null,
    assignedTeacherId: row.assigned_teacher_id ? String(row.assigned_teacher_id) : null,
    assignedTeacherName: teacherName ? String(teacherName) : undefined,
    isDeleted: Boolean(row.is_deleted),
    deletedAt: row.deleted_at ? String(row.deleted_at) : "",
    mergedIntoLeadId: row.merged_into_lead_id ? Number(row.merged_into_lead_id) : null,
    createdAt: String(row.created_at || ""),
    updatedAt: String(row.updated_at || ""),
  };
};

const getSettingsMap = async () => {
  const { data, error } = await supabase.from("app_settings").select("key, value");
  if (error) {
    throw new Error(error.message);
  }
  const map = new Map<string, string>();
  for (const row of data || []) {
    map.set(row.key, row.value);
  }
  return map;
};

const LEGACY_DEFAULT_REPORT_INTROS = new Set([
  "Bu rapor, öğrenci sürecinin mevcut durumunu veli ile şeffaf ve düzenli biçimde paylaşmak amacıyla hazırlanmıştır. Kuluçka yaklaşımıyla her adım planlı ve ölçülebilir şekilde takip edilir.",
  "Bu rapor, burs ve ödeme planı sürecini net ve anlaşılır şekilde bilgilendirmek amacıyla hazırlanmıştır. Finansal süreç, kurum standartlarına uygun şekilde izlenir.",
  "Bu yönetici özeti, mevcut dönem performansını izlemek ve operasyonel kararları desteklemek için hazırlanmıştır. Kurumsal kimlik ve raporlama standartlarıyla uyumludur.",
]);

const getReportSettings = async (): Promise<ReportSettings> => {
  const map = await getSettingsMap();
  const hasSharedTemplate = map.has("report_intro_template");
  const resolveOverride = (value: string | undefined) => {
    const text = String(value ?? "").trim();
    if (!text) {
      return "";
    }
    // Eski sürümdeki varsayılan ayrı metinler → ortak şablona geçiş
    if (!hasSharedTemplate && LEGACY_DEFAULT_REPORT_INTROS.has(text)) {
      return "";
    }
    return text;
  };

  return {
    advisorName: map.get("report_advisor_name") || DEFAULT_REPORT_SETTINGS.advisorName,
    organizationName: map.get("report_organization_name") || DEFAULT_REPORT_SETTINGS.organizationName,
    signatureNote: map.get("report_signature_note") || DEFAULT_REPORT_SETTINGS.signatureNote,
    logoDataUrl: map.get("report_logo_data_url") || "",
    institutionTone:
      (map.get("report_institution_tone") as ReportSettings["institutionTone"]) ||
      DEFAULT_REPORT_SETTINGS.institutionTone,
    studentTerm: map.get("report_student_term") || DEFAULT_REPORT_SETTINGS.studentTerm,
    candidateTerm: map.get("report_candidate_term") || DEFAULT_REPORT_SETTINGS.candidateTerm,
    parentTerm: map.get("report_parent_term") || DEFAULT_REPORT_SETTINGS.parentTerm,
    advisorTerm: map.get("report_advisor_term") || DEFAULT_REPORT_SETTINGS.advisorTerm,
    reportIntroTemplate:
      map.get("report_intro_template") || DEFAULT_REPORT_SETTINGS.reportIntroTemplate,
    parentReportIntro: resolveOverride(map.get("report_parent_intro")),
    financeReportIntro: resolveOverride(map.get("report_finance_intro")),
    managerReportIntro: resolveOverride(map.get("report_manager_intro")),
    reportFooterNote: map.get("report_footer_note") || DEFAULT_REPORT_SETTINGS.reportFooterNote,
  };
};

const computeStats = (
  leads: Lead[],
  tasks: Array<{ isDone: boolean }>,
  checklist: Array<{ isDone: boolean }>,
  payments: Array<{ isPaid: boolean; dueDate: string; amount: number; paidAt?: string }>,
  scholarships: Array<{ status: string }>,
) => {
  const activeLeads = leads.filter((lead) => !lead.isDeleted);
  const placements = activeLeads.filter((lead) => lead.stage === "Basvur ve Yerles").length;
  const stageCounts = Object.fromEntries(STAGES.map((stage) => [stage, 0])) as Record<Stage, number>;
  for (const lead of activeLeads) {
    stageCounts[lead.stage] = (stageCounts[lead.stage] || 0) + 1;
  }

  const pipelineConversions = STAGES.slice(0, -1).map((fromStage, index) => {
    const toStage = STAGES[index + 1];
    const fromCount = stageCounts[fromStage] || 0;
    const toCount = stageCounts[toStage] || 0;
    return {
      fromStage,
      toStage,
      fromCount,
      toCount,
      conversionRate: fromCount === 0 ? 0 : (toCount / fromCount) * 100,
    };
  });

  const todayKey = istanbulDateKey();
  const sevenDaysAgo = Date.now() - 7 * 24 * 60 * 60 * 1000;
  const overduePayments = payments.filter((payment) => {
    if (payment.isPaid || !payment.dueDate) return false;
    const due = toDateKey(payment.dueDate);
    return Boolean(due && due < todayKey);
  }).length;

  const [todayYear, todayMonth] = todayKey.split("-").map(Number);
  const monthKeys: string[] = [];
  for (let index = 11; index >= 0; index -= 1) {
    const point = new Date(Date.UTC(todayYear, todayMonth - 1 - index, 1));
    monthKeys.push(point.toISOString().slice(0, 7));
  }

  const monthlyTrends = monthKeys.map((monthKey) => {
    const placementCount = activeLeads.filter((lead) => {
      if (lead.stage !== "Basvur ve Yerles") {
        return false;
      }
      return istanbulMonthKey(lead.updatedAt || lead.createdAt) === monthKey;
    }).length;

    const collectionAmount = payments
      .filter((payment) => payment.isPaid && istanbulMonthKey(payment.paidAt || payment.dueDate || "") === monthKey)
      .reduce((sum, payment) => sum + payment.amount, 0);

    return {
      monthKey,
      placementCount,
      collectionAmount,
    };
  });

  return {
    totalLeads: activeLeads.length,
    activeLeads: activeLeads.length,
    placements,
    placementRate: activeLeads.length === 0 ? 0 : (placements / activeLeads.length) * 100,
    pendingTasks: tasks.filter((task) => !task.isDone).length,
    completedTasks: tasks.filter((task) => task.isDone).length,
    pendingChecklistItems: checklist.filter((item) => !item.isDone).length,
    completedChecklistItems: checklist.filter((item) => item.isDone).length,
    pendingPayments: payments.filter((payment) => !payment.isPaid).length,
    overduePayments,
    approvedScholarships: scholarships.filter((item) => item.status === "Onaylandi").length,
    newLeadsLast7Days: activeLeads.filter((lead) => new Date(lead.createdAt).getTime() >= sevenDaysAgo).length,
    stageCounts,
    pipelineConversions,
    monthlyTrends,
  };
};

const buildDuplicateGroups = (leads: Lead[]) => {
  const groups: BootstrapPayload["duplicateLeadGroups"] = [];
  const byPhone = new Map<string, Lead[]>();
  const byEmail = new Map<string, Lead[]>();

  for (const lead of leads) {
    const phone = lead.phone.replace(/\D/g, "");
    if (phone) {
      const bucket = byPhone.get(phone) || [];
      bucket.push(lead);
      byPhone.set(phone, bucket);
    }
    const email = lead.email.trim().toLowerCase();
    if (email) {
      const bucket = byEmail.get(email) || [];
      bucket.push(lead);
      byEmail.set(email, bucket);
    }
  }

  for (const [value, groupLeads] of byPhone) {
    if (groupLeads.length > 1) {
      groups.push({
        id: `phone-${value}`,
        reasonType: "phone",
        reasonLabel: "Telefon",
        value,
        leads: groupLeads,
      });
    }
  }
  for (const [value, groupLeads] of byEmail) {
    if (groupLeads.length > 1) {
      groups.push({
        id: `email-${value}`,
        reasonType: "email",
        reasonLabel: "E-posta",
        value,
        leads: groupLeads,
      });
    }
  }

  return groups;
};

const downloadTextFile = (fileName: string, content: string, mime = "text/html;charset=utf-8") => {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  link.click();
  URL.revokeObjectURL(url);
};

const saveReportPdf = async (input: {
  html: string;
  defaultFileName: string;
  title: string;
}) => {
  if (!window.crmDesktop?.saveHtmlPdf) {
    downloadTextFile(input.defaultFileName.replace(/\.pdf$/i, ".html"), input.html);
    return {
      saved: true,
      path: input.defaultFileName.replace(/\.pdf$/i, ".html"),
    };
  }

  return window.crmDesktop.saveHtmlPdf(input);
};

const withReportBranding = async (bootstrap: BootstrapPayload) => {
  const logoDataUrl = await resolveReportLogoDataUrl(bootstrap.metadata.reportSettings.logoDataUrl || "");
  return {
    ...bootstrap.metadata.reportSettings,
    logoDataUrl,
  };
};

const safeFilePart = (value: string, fallback: string) =>
  value.replace(/[\\/:*?"<>|]/g, "").replace(/\s+/g, "-").trim() || fallback;

const pickDesktopFiles = async (
  multi = true,
  filters?: Array<{ name: string; extensions: string[] }>,
): Promise<string[]> => {
  if (!window.crmDesktop?.pickFiles) {
    return [];
  }
  const result = await window.crmDesktop.pickFiles({ multi, filters });
  return result.canceled ? [] : result.filePaths;
};

const readDesktopFile = async (filePath: string) => {
  if (!window.crmDesktop?.readFile) {
    throw new Error("Dosya okuma yalnızca masaüstü uygulamada desteklenir.");
  }
  return window.crmDesktop.readFile(filePath);
};

const fetchAllRows = async <T,>(
  makeQuery: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>,
): Promise<T[]> => {
  const pageSize = 1000;
  const rows: T[] = [];
  for (let page = 0; page < 200; page += 1) {
    const from = page * pageSize;
    const result = await makeQuery(from, from + pageSize - 1);
    if (result.error) {
      throw new Error(result.error.message);
    }
    const batch = result.data ?? [];
    rows.push(...batch);
    if (batch.length < pageSize) {
      return rows;
    }
  }
  throw new Error("Kayıt sayısı tek seferde alınamayacak kadar büyük.");
};

const mapOpenInstallmentToPayment = (row: Record<string, unknown>): PaymentInstallment => {
  const leadRel = row.leads as { full_name?: string } | Array<{ full_name?: string }> | null;
  const leadName = Array.isArray(leadRel)
    ? String(leadRel[0]?.full_name || "")
    : String(row.lead_name || leadRel?.full_name || "");
  return {
    id: Number(row.id),
    leadId: Number(row.lead_id),
    leadName,
    branchId: row.branch_id ? String(row.branch_id) : null,
    title: String(row.title || ""),
    amount: Number(row.remaining_amount ?? row.amount ?? 0),
    currency: normalizeCurrency(row.currency),
    dueDate: String(row.due_date || ""),
    isPaid: false,
    paidAt: "",
    createdAt: String(row.created_at || row.due_date || ""),
  };
};

const loadOpenFinancePayments = async (
  session: AuthSession,
): Promise<{
  payments: PaymentInstallment[];
  collectionRows: PaymentInstallment[];
}> => {
  if (session.role === "teacher") {
    const { data, error } = await supabase.rpc("get_teacher_finance_deadlines");
    if (error) throw new Error(error.message);
    return {
      payments: (data || []).map((row: Record<string, unknown>) => mapOpenInstallmentToPayment(row)),
      collectionRows: [],
    };
  }

  const yearAgo = new Date();
  yearAgo.setFullYear(yearAgo.getFullYear() - 1);
  const [deadlineRows, postedRows] = await Promise.all([
    fetchAllRows<any>((from, to) =>
      supabase
        .from("finance_installment_balances")
        .select("id, lead_id, branch_id, title, remaining_amount, currency, due_date, leads(full_name)")
        .gt("remaining_amount", 0)
        .order("due_date", { ascending: true, nullsFirst: false })
        .range(from, to),
    ),
    fetchAllRows<any>((from, to) =>
      supabase
        .from("finance_payments")
        .select("id, lead_id, branch_id, amount, currency, paid_at, finance_sales!inner(is_deleted)")
        .eq("status", "posted")
        .eq("finance_sales.is_deleted", false)
        .gte("paid_at", yearAgo.toISOString())
        .order("paid_at", { ascending: false })
        .range(from, to),
    ),
  ]);

  return {
    payments: deadlineRows.map((row) => mapOpenInstallmentToPayment(row)),
    collectionRows: postedRows.map((row) => {
      const paidAt = String(row.paid_at || "");
      return {
        id: Number(row.id),
        leadId: Number(row.lead_id || 0),
        branchId: row.branch_id ? String(row.branch_id) : null,
        title: "Tahsilat",
        amount: Number(row.amount || 0),
        currency: normalizeCurrency(row.currency),
        dueDate: paidAt,
        isPaid: true,
        paidAt,
        createdAt: paidAt,
      };
    }),
  };
};

export const getBootstrap = async (): Promise<BootstrapPayload> => {
  const session = await requireSession();
  const settings = await getSettingsMap();
  const reportSettings = await getReportSettings();

  const [
    leadRows,
    taskRows,
    checklistRows,
    scholarshipRows,
    documentRows,
    noteRows,
    noteAttachmentRows,
    communicationRows,
    calendarRows,
    appointmentRows,
    leadTeacherRows,
    activityResult,
    profileRows,
    branchRows,
  ] = await Promise.all([
    fetchAllRows<any>((from, to) =>
      supabase
        .from("leads")
        .select("*, assigned_teacher:profiles!assigned_teacher_id(display_name)")
        .order("id", { ascending: false })
        .range(from, to),
    ),
    fetchAllRows<any>((from, to) =>
      supabase.from("tasks").select("*, leads(full_name)").order("id", { ascending: false }).range(from, to),
    ),
    fetchAllRows<any>((from, to) =>
      supabase
        .from("application_checklist_items")
        .select("*, leads(full_name)")
        .order("id", { ascending: false })
        .range(from, to),
    ),
    fetchAllRows<any>((from, to) =>
      supabase.from("scholarships").select("*, leads(full_name)").order("id", { ascending: false }).range(from, to),
    ),
    fetchAllRows<any>((from, to) =>
      supabase
        .from("document_attachments")
        .select("*, leads(full_name), application_checklist_items(title)")
        .order("id", { ascending: false })
        .range(from, to),
    ),
    fetchAllRows<any>((from, to) =>
      supabase.from("student_notes").select("*, leads(full_name)").order("updated_at", { ascending: false }).range(from, to),
    ),
    fetchAllRows<any>((from, to) =>
      supabase
        .from("student_note_attachments")
        .select("*, student_notes(title, author_name, lead_id, leads(full_name))")
        .order("id", { ascending: false })
        .range(from, to),
    ),
    fetchAllRows<any>((from, to) =>
      supabase.from("communication_logs").select("*, leads(full_name)").order("happened_at", { ascending: false }).range(from, to),
    ),
    fetchAllRows<any>((from, to) =>
      supabase.from("calendar_entries").select("*, leads(full_name)").order("event_date", { ascending: false }).range(from, to),
    ),
    fetchAllRows<any>((from, to) =>
      supabase
        .from("appointments")
        .select("*, leads(full_name, phone), owner:profiles!owner_id(display_name)")
        .order("starts_at", { ascending: true })
        .range(from, to),
    ),
    fetchAllRows<any>((from, to) =>
      supabase.from("lead_teachers").select("lead_id, teacher_id, profiles!teacher_id(display_name)").range(from, to),
    ),
    supabase
      .from("activity_logs")
      .select("*, branches(name)")
      .order("created_at", { ascending: false })
      .limit(500),
    fetchAllRows<any>((from, to) => {
      const query = supabase.from("profiles").select("*, branches(name)").order("created_at", { ascending: true });
      return session.role === "admin"
        ? query.range(from, to)
        : session.branchId
          ? query.eq("branch_id", session.branchId).range(from, to)
          : Promise.resolve({ data: [], error: null });
    }),
    fetchAllRows<any>((from, to) =>
      supabase.from("branches").select("*").order("name", { ascending: true }).range(from, to),
    ),
  ]);

  if (activityResult.error) {
    throw new Error(activityResult.error.message);
  }

  const allLeads = leadRows.map((row) => mapLead(row));
  const teachersByLead = new Map<number, { ids: string[]; names: string[] }>();
  for (const row of leadTeacherRows) {
    const leadId = Number(row.lead_id);
    const teacherId = String(row.teacher_id || "");
    const teacherName =
      (row.profiles as { display_name?: string } | { display_name?: string }[] | null)?.constructor === Array
        ? (row.profiles as { display_name?: string }[])[0]?.display_name
        : (row.profiles as { display_name?: string } | null)?.display_name;
    const current = teachersByLead.get(leadId) || { ids: [], names: [] };
    if (teacherId) {
      current.ids.push(teacherId);
    }
    if (teacherName) {
      current.names.push(String(teacherName));
    }
    teachersByLead.set(leadId, current);
  }
  for (const lead of allLeads) {
    const assigned = teachersByLead.get(lead.id);
    lead.assignedTeacherIds = assigned?.ids || (lead.assignedTeacherId ? [lead.assignedTeacherId] : []);
    if (assigned?.names.length) {
      lead.assignedTeacherNames = assigned.names.join(", ");
      lead.assignedTeacherName = assigned.names.join(", ");
    }
  }
  const leads = allLeads.filter((lead) => !lead.isDeleted);
  const deletedLeads = allLeads.filter((lead) => lead.isDeleted);

  const tasks = taskRows.map((row) => ({
    id: Number(row.id),
    title: row.title,
    body: row.body || "",
    owner: row.owner,
    ownerId: row.owner_id ? String(row.owner_id) : null,
    dueDate: row.due_date || "",
    isDone: Boolean(row.is_done),
    leadId: row.lead_id ? Number(row.lead_id) : null,
    leadName: (row.leads as { full_name?: string } | null)?.full_name || "",
    createdAt: row.created_at,
  }));

  const checklistItems = checklistRows.map((row) => ({
    id: Number(row.id),
    leadId: Number(row.lead_id),
    leadName: (row.leads as { full_name?: string } | null)?.full_name || "",
    title: row.title,
    dueDate: row.due_date || "",
    isDone: Boolean(row.is_done),
    createdAt: row.created_at,
  }));

  const scholarships = scholarshipRows.map((row) => ({
    id: Number(row.id),
    leadId: Number(row.lead_id),
    leadName: (row.leads as { full_name?: string } | null)?.full_name || "",
    scholarshipType: row.scholarship_type,
    scholarshipPercent: Number(row.scholarship_percent || 0),
    scholarshipAmount: Number(row.scholarship_amount || 0),
    currency: normalizeCurrency(row.currency),
    status: row.status,
    notes: row.notes || "",
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }));

  const { payments, collectionRows: collectionPayments } = await loadOpenFinancePayments(session);

  const documents = documentRows.map((row) => {
    const ext = getExtension(row.original_name);
    return {
      id: Number(row.id),
      leadId: Number(row.lead_id),
      leadName: (row.leads as { full_name?: string } | null)?.full_name || "",
      checklistItemId: row.checklist_item_id ? Number(row.checklist_item_id) : null,
      checklistTitle:
        (row.application_checklist_items as { title?: string } | null)?.title || "",
      title: row.title,
      originalName: row.original_name,
      extension: ext,
      isPreviewable: isPreviewable(ext),
      mimeType: row.mime_type || "",
      sizeBytes: Number(row.size_bytes || 0),
      sizeLabel: formatSize(Number(row.size_bytes || 0)),
      createdAt: row.created_at,
    };
  });

  const noteAttachmentCount = new Map<number, number>();
  for (const row of noteAttachmentRows) {
    const noteId = Number(row.note_id);
    noteAttachmentCount.set(noteId, (noteAttachmentCount.get(noteId) || 0) + 1);
  }

  const studentNotes = noteRows.map((row) => ({
    id: Number(row.id),
    leadId: Number(row.lead_id),
    leadName: (row.leads as { full_name?: string } | null)?.full_name || "",
    authorId: row.author_id ? String(row.author_id) : null,
    authorName: row.author_name,
    title: row.title,
    content: row.content || "",
    attachmentCount: noteAttachmentCount.get(Number(row.id)) || 0,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }));

  const studentNoteAttachments = noteAttachmentRows.map((row) => {
    const note = row.student_notes as {
      title?: string;
      author_name?: string;
      lead_id?: number;
      leads?: { full_name?: string } | null;
    } | null;
    const ext = getExtension(row.original_name);
    return {
      id: Number(row.id),
      noteId: Number(row.note_id),
      leadId: Number(note?.lead_id || 0),
      leadName: note?.leads?.full_name || "",
      noteTitle: note?.title || "",
      authorName: note?.author_name || "",
      originalName: row.original_name,
      extension: ext,
      isPreviewable: isPreviewable(ext),
      mimeType: row.mime_type || "",
      sizeBytes: Number(row.size_bytes || 0),
      sizeLabel: formatSize(Number(row.size_bytes || 0)),
      createdAt: row.created_at,
    };
  });

  const communications = communicationRows.map((row) => ({
    id: Number(row.id),
    leadId: Number(row.lead_id),
    leadName: (row.leads as { full_name?: string } | null)?.full_name || "",
    channel: row.channel,
    direction: row.direction,
    summary: row.summary,
    notes: row.notes || "",
    happenedAt: row.happened_at,
    nextFollowUpDate: row.next_follow_up_date || "",
    outcome: String(row.outcome || ""),
    nextAction: String(row.next_action || ""),
    nextFollowUpAt: row.next_follow_up_at ? String(row.next_follow_up_at) : null,
    createdBy: row.created_by ? String(row.created_by) : null,
    appointmentId: row.appointment_id ? Number(row.appointment_id) : null,
    createdAt: row.created_at,
  }));

  const calendarEntries: CalendarEntry[] = calendarRows.map((row) => ({
    id: Number(row.id),
    eventDate: String(row.event_date || "").slice(0, 10),
    title: String(row.title || ""),
    body: String(row.body || ""),
    leadId: row.lead_id ? Number(row.lead_id) : null,
    leadName: (row.leads as { full_name?: string } | null)?.full_name || "",
    createdAt: String(row.created_at || ""),
  }));

  const relationDisplay = (value: unknown) => {
    if (!value) {
      return "";
    }
    if (Array.isArray(value)) {
      return String((value[0] as { display_name?: string } | undefined)?.display_name || "");
    }
    return String((value as { display_name?: string }).display_name || "");
  };

  const appointments: Appointment[] = appointmentRows.map((row) => {
    const lead = row.leads as { full_name?: string; phone?: string } | null;
    return {
      id: Number(row.id),
      branchId: String(row.branch_id || ""),
      leadId: Number(row.lead_id),
      leadName: lead?.full_name || "",
      leadPhone: lead?.phone || "",
      ownerId: String(row.owner_id || ""),
      ownerName: relationDisplay(row.owner),
      createdBy: row.created_by ? String(row.created_by) : null,
      kind: String(row.kind || ""),
      mode: String(row.mode || ""),
      startsAt: String(row.starts_at || ""),
      endsAt: String(row.ends_at || ""),
      status: String(row.status || ""),
      outcome: String(row.outcome || ""),
      notes: String(row.notes || ""),
      reminderMinutes: Number(row.reminder_minutes || 30),
      communicationId: row.communication_id ? Number(row.communication_id) : null,
      createdAt: String(row.created_at || ""),
      updatedAt: String(row.updated_at || ""),
    };
  });

  const activityLogs = (activityResult.data || []).map((row) => ({
    id: Number(row.id),
    branchId: row.branch_id ? String(row.branch_id) : null,
    branchName: (row.branches as { name?: string } | null)?.name || "",
    actor: row.actor,
    entityType: row.entity_type,
    entityId: row.entity_id ? Number(row.entity_id) : null,
    leadId: row.lead_id ? Number(row.lead_id) : null,
    leadName: row.lead_name || "",
    action: row.action,
    detail: row.detail || "",
    createdAt: row.created_at,
  }));

  const users: CrmUser[] = profileRows.map((row) => ({
    id: row.id,
    username: row.username,
    displayName: row.display_name,
    role: row.role as UserRole,
    branchId: row.branch_id,
    branchName: (row.branches as { name?: string } | null)?.name || "",
    isActive: Boolean(row.is_active),
    createdAt: row.created_at,
  }));

  const allBranches: Branch[] = branchRows.map((row) => ({
    id: row.id,
    name: row.name,
    city: row.city || "",
    code: row.code,
    isActive: Boolean(row.is_active),
    createdAt: row.created_at,
  }));

  const branches =
    session.role === "admin"
      ? allBranches
      : allBranches.filter((branch) => branch.id === session.branchId);

  const watermarkIntensity = Number(settings.get("ui_watermark_intensity") || 45);

  return {
    session,
    users,
    branches,
    metadata: {
      stages: STAGES,
      programs: PROGRAMS,
      sources: SOURCES,
      scholarshipStatuses: [...SCHOLARSHIP_STATUSES],
      scholarshipTypes: SCHOLARSHIP_TYPES,
      communicationChannels: COMMUNICATION_CHANNELS,
      communicationDirections: [...COMMUNICATION_DIRECTIONS],
      requiredDocumentTemplates: REQUIRED_DOCUMENT_TEMPLATES,
      documentAllowedExtensions: DOCUMENT_ALLOWED_EXTENSIONS,
      importAllowedExtensions: IMPORT_ALLOWED_EXTENSIONS,
      reportLanguageTones: REPORT_LANGUAGE_TONES,
      maxReportLogoSizeBytes: MAX_REPORT_LOGO_SIZE_BYTES,
      reportSettings,
      uiSettings: {
        watermarkIntensity,
        minWatermarkIntensity: 10,
        maxWatermarkIntensity: 90,
      },
      maxDocumentSizeBytes: MAX_DOCUMENT_SIZE_BYTES,
      dbPath: "Supabase Cloud",
      backupDirectory: "Supabase otomatik yedekleme",
      documentsDirectory: "Supabase Storage (crm-files)",
      managedBackups: [],
      backupSettings: {
        autoBackupRetention: 30,
        minAutoBackupRetention: 7,
        maxAutoBackupRetention: 90,
      },
      backupStatus: {
        lastAutoBackupAt: null,
        nextAutoBackupRunAt: null,
        autoBackupCheckIntervalMinutes: 60,
      },
    },
    stats: computeStats(leads, tasks, checklistItems, [...payments, ...collectionPayments], scholarships),
    leads,
    deletedLeads,
    duplicateLeadGroups: buildDuplicateGroups(leads),
    tasks,
    checklistItems,
    scholarships,
    payments,
    collectionPayments,
    documents,
    studentNotes,
    studentNoteAttachments,
    communications,
    calendarEntries,
    appointments,
    activityLogs,
  };
};

export const getSession = async (): Promise<SessionResult> => {
  throwIfOffline();
  const { data, error } = await supabase.auth.getSession();
  if (error || !data.session) {
    cachedSession = null;
    return { session: null };
  }
  try {
    const session = await requireSession();
    return { session };
  } catch {
    cachedSession = null;
    return { session: null };
  }
};

export const login = async (payload: LoginInput): Promise<LoginResult> => {
  throwIfOffline();
  cachedSession = null;
  const email = toAuthEmail(payload.username);
  const { error } = await supabase.auth.signInWithPassword({
    email,
    password: payload.password,
  });
  if (error) {
    throw new Error("Kullanıcı adı veya şifre hatalı.");
  }
  const session = await requireSession();
  const bootstrap = await getBootstrap();
  return { session, bootstrap };
};

export const logout = async (): Promise<SessionResult> => {
  cachedSession = null;
  await supabase.auth.signOut();
  return { session: null };
};

export const createUser = async (payload: CreateUserInput): Promise<BootstrapPayload> => {
  const session = await requireSession();
  if (!canManageBranchOps(session.role)) {
    throw new Error("Bu işlem yalnızca yöneticiler içindir.");
  }

  let role = payload.role;
  let branchId = payload.branchId ?? null;

  if (session.role === "branch_manager") {
    if (role !== "teacher") {
      throw new Error("Şube yöneticisi yalnızca öğretmen hesabı oluşturabilir.");
    }
    if (!session.branchId) {
      throw new Error("Şube yöneticisine şube atanmamış.");
    }
    role = "teacher";
    branchId = session.branchId;
  }

  if (role === "branch_manager" && !branchId) {
    throw new Error("Şube yöneticisi için şube seçimi zorunludur.");
  }

  const { data: authData, error } = await supabase.functions.invoke("admin-create-user", {
    body: {
      username: payload.username,
      password: payload.password,
      displayName: payload.displayName,
      role,
      branchId,
    },
  });

  if (error) {
    throw new Error(error.message || "Kullanıcı oluşturulamadı.");
  }
  if (authData?.error) {
    throw new Error(String(authData.error));
  }

  await logActivity({
    entityType: "system",
    action: "Kullanıcı oluşturuldu",
    detail: `${payload.displayName} (${role})`,
  });

  return getBootstrap();
};

export const updateUser = async (payload: UpdateUserInput): Promise<BootstrapPayload> => {
  const session = await requireSession();
  if (!canManageBranchOps(session.role)) {
    throw new Error("Bu işlem yalnızca yöneticiler içindir.");
  }

  const { data: targetData, error: targetError } = await supabase
    .from("profiles")
    .select("id, role, branch_id")
    .eq("id", payload.userId)
    .maybeSingle();
  const target = assertOk(targetData, targetError, "Kullanıcı bulunamadı.");

  if (session.role === "branch_manager") {
    if (!session.branchId || target.branch_id !== session.branchId) {
      throw new Error("Yalnızca kendi şubenizdeki kullanıcıları yönetebilirsiniz.");
    }
    if (target.role !== "teacher") {
      throw new Error("Şube yöneticisi yalnızca öğretmen hesaplarını yönetebilir.");
    }
    if (payload.role !== undefined && payload.role !== "teacher") {
      throw new Error("Şube yöneticisi kullanıcı rolünü değiştiremez.");
    }
    if (payload.branchId !== undefined && payload.branchId !== session.branchId) {
      throw new Error("Şube yöneticisi kullanıcıyı başka şubeye taşıyamaz.");
    }
  }

  const updates: Record<string, unknown> = {};
  if (payload.displayName !== undefined) updates.display_name = payload.displayName;
  if (payload.username !== undefined) updates.username = payload.username.trim().toLowerCase();
  // Privileged columns are written only for HQ admin; RLS + DB trigger also block self-escalation.
  // Branch managers may still submit role/branch in the form payload; those values are ignored unless admin.
  if (payload.role !== undefined) {
    if (isHqAdmin(session.role)) {
      updates.role = payload.role;
    } else if (!(session.role === "branch_manager" && payload.role === "teacher")) {
      throw new Error("Rol yalnızca merkez yönetici tarafından değiştirilebilir.");
    }
  }
  if (payload.branchId !== undefined) {
    if (isHqAdmin(session.role)) {
      updates.branch_id = payload.branchId;
    } else if (!(session.role === "branch_manager" && payload.branchId === session.branchId)) {
      throw new Error("Şube ataması yalnızca merkez yönetici tarafından değiştirilebilir.");
    }
  }
  if (payload.isActive !== undefined) updates.is_active = payload.isActive;

  if (Object.keys(updates).length > 0) {
    const { error } = await supabase.from("profiles").update(updates).eq("id", payload.userId);
    if (error) throw new Error(error.message);
  }

  if (payload.password || payload.username !== undefined || payload.displayName !== undefined) {
    const { error } = await supabase.functions.invoke("admin-create-user", {
      body: {
        mode: "update-user",
        userId: payload.userId,
        password: payload.password || undefined,
        username: payload.username,
        displayName: payload.displayName,
      },
    });
    if (error) throw new Error(error.message);
  }

  return getBootstrap();
};

export const deleteUser = async (payload: { userId: string }): Promise<BootstrapPayload> => {
  const session = await requireSession();
  if (!canManageBranchOps(session.role)) {
    throw new Error("Bu işlem yalnızca yöneticiler içindir.");
  }
  if (payload.userId === session.userId) {
    throw new Error("Kendi hesabınızı silemezsiniz.");
  }

  const { data: targetData, error: targetError } = await supabase
    .from("profiles")
    .select("id, role, branch_id, display_name")
    .eq("id", payload.userId)
    .maybeSingle();
  const target = assertOk(targetData, targetError, "Kullanıcı bulunamadı.");

  if (session.role === "branch_manager") {
    if (!session.branchId || target.branch_id !== session.branchId) {
      throw new Error("Yalnızca kendi şubenizdeki kullanıcıları silebilirsiniz.");
    }
    if (target.role !== "teacher") {
      throw new Error("Şube yöneticisi yalnızca öğretmen hesaplarını silebilir.");
    }
  }

  const { data: authData, error } = await supabase.functions.invoke("admin-create-user", {
    body: { mode: "delete-user", userId: payload.userId },
  });
  if (error) {
    throw new Error(error.message || "Kullanıcı silinemedi.");
  }
  if (authData?.error) {
    throw new Error(String(authData.error));
  }

  await logActivity({
    entityType: "system",
    action: "Kullanıcı silindi",
    detail: String(target.display_name || payload.userId),
  });
  return getBootstrap();
};

export const createBranch = async (payload: CreateBranchInput): Promise<BootstrapPayload> => {
  const session = await requireSession();
  if (session.role !== "admin") {
    throw new Error("Bu işlem yalnızca yöneticiler içindir.");
  }

  const { error } = await supabase.from("branches").insert({
    name: payload.name.trim(),
    city: (payload.city || "").trim(),
    code: payload.code.trim().toUpperCase(),
  });
  if (error) throw new Error(error.message);

  await logActivity({
    entityType: "system",
    action: "Şube oluşturuldu",
    detail: `${payload.name} (${payload.code})`,
  });

  return getBootstrap();
};

export const createLead = async (payload: CreateLeadInput): Promise<BootstrapPayload> => {
  const session = await requireSession();
  const branchId = await resolveBranchId(payload.branchId);
  const assignedTeacherIds =
    session.role === "teacher"
      ? [await resolveAssignedTeacherId(branchId, session.userId)].filter((id): id is string => Boolean(id))
      : await resolveAssignedTeacherIds(branchId, payload.assignedTeacherIds, payload.assignedTeacherId);
  const assignedTeacherId = assignedTeacherIds[0] ?? null;

  const { data, error } = await supabase
    .from("leads")
    .insert({
      branch_id: branchId,
      assigned_teacher_id: assignedTeacherId,
      full_name: payload.fullName,
      phone: payload.phone,
      email: payload.email || "",
      parent_name: payload.parentName || "",
      student_level: payload.studentLevel || "",
      target_country: payload.targetCountry || "",
      program_type: payload.programType,
      stage: payload.stage,
      source: payload.source,
      notes: payload.notes || "",
    })
    .select("id")
    .single();

  const createdLead = assertOk(data, error, "Aday kaydedilemedi.");
  await replaceLeadTeachers(Number(createdLead.id), assignedTeacherIds);
  await logActivity({
    branchId,
    entityType: "lead",
    entityId: Number(createdLead.id),
    leadId: Number(createdLead.id),
    leadName: payload.fullName,
    action: "Aday oluşturuldu",
    detail: assignedTeacherId ? `Sorumlu öğretmen atandı` : undefined,
  });
  return getBootstrap();
};

export const updateLeadStage = async (payload: UpdateLeadStageInput): Promise<BootstrapPayload> => {
  await requireSession();
  const { error } = await supabase
    .from("leads")
    .update({ stage: payload.stage, updated_at: new Date().toISOString() })
    .eq("id", payload.leadId);
  if (error) throw new Error(error.message);
  await logActivity({
    entityType: "lead",
    entityId: payload.leadId,
    leadId: payload.leadId,
    action: "Aday aşaması güncellendi",
    detail: payload.stage,
  });
  return getBootstrap();
};

export const updateLead = async (payload: UpdateLeadInput): Promise<BootstrapPayload> => {
  const session = await requireSession();
  if (!payload.fullName.trim() || !payload.phone.trim()) {
    throw new Error("Ad soyad ve telefon zorunludur.");
  }

  const { data: existing, error: existingError } = await supabase
    .from("leads")
    .select("id, branch_id")
    .eq("id", payload.leadId)
    .maybeSingle();
  if (existingError) throw new Error(existingError.message);
  if (!existing) throw new Error("Aday bulunamadı.");

  const previousBranchId = String(existing.branch_id || "");
  const branchId = await resolveBranchId(
    isHqAdmin(session.role) ? payload.branchId || previousBranchId : previousBranchId,
  );
  const teacherCanReassign = session.role !== "teacher";
  const assignedTeacherIds = teacherCanReassign
    ? await resolveAssignedTeacherIds(branchId, payload.assignedTeacherIds, payload.assignedTeacherId)
    : [];
  const assignedTeacherId = assignedTeacherIds[0] ?? null;

  const { error } = await supabase
    .from("leads")
    .update({
      branch_id: branchId,
      ...(teacherCanReassign ? { assigned_teacher_id: assignedTeacherId } : {}),
      full_name: payload.fullName.trim(),
      phone: payload.phone.trim(),
      email: payload.email || "",
      parent_name: payload.parentName || "",
      student_level: payload.studentLevel || "",
      target_country: payload.targetCountry || "",
      program_type: payload.programType,
      stage: payload.stage,
      source: payload.source,
      notes: payload.notes || "",
      updated_at: new Date().toISOString(),
    })
    .eq("id", payload.leadId);
  if (error) throw new Error(error.message);
  if (teacherCanReassign) {
    await replaceLeadTeachers(payload.leadId, assignedTeacherIds);
  }

  if (previousBranchId && previousBranchId !== branchId) {
    await syncLeadBranchRecords(payload.leadId, branchId);
  }

  await logActivity({
    branchId,
    entityType: "lead",
    entityId: payload.leadId,
    leadId: payload.leadId,
    leadName: payload.fullName.trim(),
    action: "Aday bilgileri güncellendi",
    detail:
      previousBranchId !== branchId
        ? `Şube güncellendi${assignedTeacherId ? " | Sorumlu öğretmen atandı" : ""}`
        : assignedTeacherId
          ? "Sorumlu öğretmen atandı"
          : undefined,
  });
  return getBootstrap();
};

export const softDeleteLead = async (payload: LeadIdInput): Promise<BootstrapPayload> => {
  await requireSession();
  const { error } = await supabase
    .from("leads")
    .update({ is_deleted: true, deleted_at: new Date().toISOString() })
    .eq("id", payload.leadId);
  if (error) throw new Error(error.message);
  return getBootstrap();
};

export const restoreLead = async (payload: LeadIdInput): Promise<BootstrapPayload> => {
  await requireSession();
  const { error } = await supabase
    .from("leads")
    .update({ is_deleted: false, deleted_at: null })
    .eq("id", payload.leadId);
  if (error) throw new Error(error.message);
  return getBootstrap();
};

export const mergeDuplicateLeads = async (
  payload: MergeDuplicateLeadsInput,
): Promise<BootstrapPayload> => {
  const session = await requireSession();
  if (!canManageBranchOps(session.role)) throw new Error("Bu işlem yalnızca yöneticiler içindir.");

  for (const sourceId of payload.sourceLeadIds) {
    const { error } = await supabase
      .from("leads")
      .update({
        is_deleted: true,
        deleted_at: new Date().toISOString(),
        merged_into_lead_id: payload.targetLeadId,
      })
      .eq("id", sourceId);
    if (error) {
      throw new Error(error.message);
    }
  }

  return getBootstrap();
};

export const importLeads = async (): Promise<ImportLeadsResult> => {
  const session = await requireSession();
  if (!canManageBranchOps(session.role)) throw new Error("Bu işlem yalnızca yöneticiler içindir.");

  const filePaths = await pickDesktopFiles(false, [
    { name: "Excel / CSV", extensions: ["xlsx", "xls", "csv"] },
  ]);
  if (filePaths.length === 0) {
    return { canceled: true, summary: null, bootstrap: await getBootstrap() };
  }

  const { parseInventoryWorkbook, base64ToArrayBuffer, normalizePhone, nextPlaceholderPhone } = await import("./inventoryImport");
  const file = await readDesktopFile(filePaths[0]);
  const parsed = parseInventoryWorkbook(base64ToArrayBuffer(file.base64));

  if (parsed.missingRequiredHeaders.length > 0) {
    throw new Error(
      `İsim sütunu bulunamadı. Sütun adı İsim, Ad Soyad veya Öğrenci Adı-Soyadı olabilir. Eksik: ${parsed.missingRequiredHeaders.join(" | ")}`,
    );
  }

  const branchId = await resolveBranchId();
  const { data: existingLeads, error: existingError } = await supabase
    .from("leads")
    .select("phone, email")
    .eq("is_deleted", false);
  if (existingError) throw new Error(existingError.message);

  const existingPhones = new Set(
    (existingLeads || []).map((row) => normalizePhone(row.phone)).filter((value) => value.length >= 7),
  );
  const existingEmails = new Set(
    (existingLeads || [])
      .map((row) => String(row.email || "").trim().toLocaleLowerCase("tr-TR"))
      .filter(Boolean),
  );

  let importedCount = 0;
  let duplicateCount = 0;
  let invalidCount = parsed.invalidCount;
  const seenPhones = new Set<string>();
  const seenEmails = new Set<string>();

  for (const item of parsed.leads) {
    if (item.placeholderPhone || !item.phoneKey) {
      const phone = nextPlaceholderPhone(existingPhones);
      item.lead.phone = phone;
      item.phoneKey = phone;
      existingPhones.add(phone);
    } else if (existingPhones.has(item.phoneKey) || seenPhones.has(item.phoneKey)) {
      duplicateCount += 1;
      continue;
    }
    if (item.emailKey && (existingEmails.has(item.emailKey) || seenEmails.has(item.emailKey))) {
      duplicateCount += 1;
      continue;
    }

    const { error } = await supabase.from("leads").insert({
      branch_id: branchId,
      full_name: item.lead.fullName,
      phone: item.lead.phone,
      email: item.lead.email || "",
      parent_name: item.lead.parentName || "",
      student_level: item.lead.studentLevel || "",
      target_country: item.lead.targetCountry || "",
      program_type: item.lead.programType,
      stage: item.lead.stage,
      source: item.lead.source || "Envanter Formu",
      notes: item.lead.notes || "",
    });

    if (error) {
      invalidCount += 1;
      continue;
    }

    importedCount += 1;
    seenPhones.add(item.phoneKey);
    existingPhones.add(item.phoneKey);
    if (item.emailKey) {
      seenEmails.add(item.emailKey);
      existingEmails.add(item.emailKey);
    }
  }

  await logActivity({
    branchId,
    entityType: "lead",
    action: "Toplu envanter içe aktarma tamamlandı",
    detail: `${file.name} | Yeni: ${importedCount} | Çift: ${duplicateCount} | Geçersiz: ${invalidCount}`,
  });

  return {
    canceled: false,
    summary: {
      fileName: file.name,
      sheetName: parsed.sheetName,
      totalRows: parsed.totalRows,
      importedCount,
      duplicateCount,
      invalidCount,
    },
    bootstrap: await getBootstrap(),
  };
};

export const createTask = async (payload: CreateTaskInput): Promise<BootstrapPayload> => {
  const session = await requireSession();
  const branchId = await resolveBranchId();
  const ownerName = (payload.owner || session.displayName).trim() || session.displayName;
  let ownerId = payload.ownerId ?? null;

  if (!ownerId) {
    if (ownerName.localeCompare(session.displayName, "tr", { sensitivity: "base" }) === 0) {
      ownerId = session.userId;
    } else {
      const { data: ownerProfile } = await supabase
        .from("profiles")
        .select("id")
        .ilike("display_name", ownerName)
        .maybeSingle();
      ownerId = ownerProfile?.id ? String(ownerProfile.id) : null;
    }
  }

  const { error } = await supabase.from("tasks").insert({
    branch_id: branchId,
    title: payload.title,
    body: payload.body || "",
    owner: ownerName,
    owner_id: ownerId,
    due_date: payload.dueDate || "",
    lead_id: payload.leadId ?? null,
  });
  if (error) throw new Error(error.message);
  if (
    canManageBranchOps(session.role) &&
    payload.leadId &&
    payload.assignedTeacherIds &&
    payload.assignedTeacherIds.length > 0
  ) {
    const { data: lead } = await supabase.from("leads").select("branch_id").eq("id", payload.leadId).single();
    const teacherIds = await resolveAssignedTeacherIds(
      String(lead?.branch_id || branchId),
      payload.assignedTeacherIds,
    );
    await supabase.from("leads").update({ assigned_teacher_id: teacherIds[0] ?? null }).eq("id", payload.leadId);
    await replaceLeadTeachers(payload.leadId, teacherIds);
  }
  return getBootstrap();
};

export const toggleTask = async (payload: TaskIdInput): Promise<BootstrapPayload> => {
  await requireSession();
  const { data, error } = await supabase.from("tasks").select("is_done").eq("id", payload.taskId).single();
  const taskRow = assertOk(data, error, "Görev bulunamadı.");
  const { error: updateError } = await supabase
    .from("tasks")
    .update({ is_done: !taskRow.is_done })
    .eq("id", payload.taskId);
  if (updateError) throw new Error(updateError.message);
  return getBootstrap();
};

export const deleteTask = async (payload: TaskIdInput): Promise<BootstrapPayload> => {
  await requireSession();
  const { error } = await supabase.from("tasks").delete().eq("id", payload.taskId);
  if (error) throw new Error(error.message);
  return getBootstrap();
};

export const createCalendarEntry = async (
  payload: CreateCalendarEntryInput,
): Promise<BootstrapPayload> => {
  const session = await requireSession();
  const title = payload.title.trim();
  if (!title) {
    throw new Error("Başlık zorunludur.");
  }
  const eventDate = String(payload.eventDate || "").slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(eventDate)) {
    throw new Error("Geçerli bir tarih seçin.");
  }
  const branchId = await resolveBranchId();
  const { error } = await supabase.from("calendar_entries").insert({
    branch_id: branchId,
    event_date: eventDate,
    title,
    body: payload.body || "",
    lead_id: payload.leadId ?? null,
    created_by: session.userId,
  });
  if (error) throw new Error(error.message);
  return getBootstrap();
};

export const deleteCalendarEntry = async (
  payload: CalendarEntryIdInput,
): Promise<BootstrapPayload> => {
  await requireSession();
  const { error } = await supabase.from("calendar_entries").delete().eq("id", payload.entryId);
  if (error) throw new Error(error.message);
  return getBootstrap();
};

export const createChecklistItem = async (
  payload: CreateChecklistItemInput,
): Promise<BootstrapPayload> => {
  const branchId = await resolveBranchId();
  const { data: lead } = await supabase.from("leads").select("branch_id").eq("id", payload.leadId).single();
  const { error } = await supabase.from("application_checklist_items").insert({
    branch_id: lead?.branch_id || branchId,
    lead_id: payload.leadId,
    title: payload.title,
    due_date: payload.dueDate || "",
  });
  if (error) throw new Error(error.message);
  return getBootstrap();
};

export const toggleChecklistItem = async (
  payload: ChecklistItemIdInput,
): Promise<BootstrapPayload> => {
  const { data, error } = await supabase
    .from("application_checklist_items")
    .select("is_done")
    .eq("id", payload.itemId)
    .single();
  const checklistRow = assertOk(data, error, "Checklist maddesi bulunamadı.");
  const { error: updateError } = await supabase
    .from("application_checklist_items")
    .update({ is_done: !checklistRow.is_done })
    .eq("id", payload.itemId);
  if (updateError) throw new Error(updateError.message);
  return getBootstrap();
};

export const deleteChecklistItem = async (
  payload: ChecklistItemIdInput,
): Promise<BootstrapPayload> => {
  const { error } = await supabase.from("application_checklist_items").delete().eq("id", payload.itemId);
  if (error) throw new Error(error.message);
  return getBootstrap();
};

export const seedChecklistForLead = async (payload: LeadIdInput): Promise<BootstrapPayload> => {
  const { data: lead } = await supabase.from("leads").select("branch_id").eq("id", payload.leadId).single();
  if (!lead) throw new Error("Aday bulunamadı.");
  const rows = DEFAULT_CHECKLIST_TITLES.map((title) => ({
    branch_id: lead.branch_id,
    lead_id: payload.leadId,
    title,
    due_date: "",
  }));
  const { error } = await supabase.from("application_checklist_items").insert(rows);
  if (error) throw new Error(error.message);
  return getBootstrap();
};

export const applyRequiredDocumentTemplates = async (
  payload: ApplyRequiredDocumentTemplatesInput,
): Promise<ApplyRequiredDocumentTemplatesResult> => {
  const { data: existing } = await supabase
    .from("application_checklist_items")
    .select("title")
    .eq("lead_id", payload.leadId);
  const existingTitles = new Set((existing || []).map((item) => item.title));
  const { data: lead } = await supabase.from("leads").select("branch_id").eq("id", payload.leadId).single();
  if (!lead) throw new Error("Aday bulunamadı.");

  const toAdd = REQUIRED_DOCUMENT_TEMPLATES.filter((item) => !existingTitles.has(item.title)).map(
    (item) => ({
      branch_id: lead.branch_id,
      lead_id: payload.leadId,
      title: item.title,
      due_date: "",
    }),
  );

  if (toAdd.length > 0) {
    const { error } = await supabase.from("application_checklist_items").insert(toAdd);
    if (error) throw new Error(error.message);
  }

  return { addedCount: toAdd.length, bootstrap: await getBootstrap() };
};

export const saveScholarship = async (payload: SaveScholarshipInput): Promise<BootstrapPayload> => {
  const session = await requireSession();
  if (!canManageBranchOps(session.role)) throw new Error("Bu işlem yalnızca yöneticiler içindir.");
  const { data: lead } = await supabase.from("leads").select("branch_id").eq("id", payload.leadId).single();
  if (!lead) throw new Error("Aday bulunamadı.");

  const { data: existing } = await supabase
    .from("scholarships")
    .select("id")
    .eq("lead_id", payload.leadId)
    .maybeSingle();

  const body = {
    branch_id: lead.branch_id,
    lead_id: payload.leadId,
    scholarship_type: payload.scholarshipType || "Basari Bursu",
    scholarship_percent: payload.scholarshipPercent || 0,
    scholarship_amount: payload.scholarshipAmount || 0,
    currency: normalizeCurrency(payload.currency),
    status: payload.status || "Degerlendirme",
    notes: payload.notes || "",
    updated_at: new Date().toISOString(),
  };

  const { error } = existing
    ? await supabase.from("scholarships").update(body).eq("id", existing.id)
    : await supabase.from("scholarships").insert(body);
  if (error) throw new Error(error.message);
  return getBootstrap();
};

export const createPaymentInstallment = async (
  _payload: CreatePaymentInstallmentInput,
): Promise<BootstrapPayload> => {
  throw new Error(LEGACY_PAYMENT_WRITE_CLOSED);
};

export const createPaymentPlan = async (_payload: CreatePaymentPlanInput): Promise<BootstrapPayload> => {
  throw new Error(LEGACY_PAYMENT_WRITE_CLOSED);
};

export const togglePaymentInstallment = async (
  _payload: PaymentInstallmentIdInput,
): Promise<BootstrapPayload> => {
  throw new Error(LEGACY_PAYMENT_WRITE_CLOSED);
};

export const deletePaymentInstallment = async (
  _payload: PaymentInstallmentIdInput,
): Promise<BootstrapPayload> => {
  throw new Error(LEGACY_PAYMENT_WRITE_CLOSED);
};

export const createCommunicationLog = async (
  payload: CreateCommunicationLogInput,
): Promise<BootstrapPayload> => {
  const session = await requireSession();
  const { data: lead } = await supabase.from("leads").select("branch_id, full_name").eq("id", payload.leadId).single();
  if (!lead) throw new Error("Aday bulunamadı.");
  const followDate = payload.nextFollowUpDate || (payload.nextFollowUpAt ? String(payload.nextFollowUpAt).slice(0, 10) : "");
  const { data, error } = await supabase.from("communication_logs").insert({
    branch_id: lead.branch_id,
    lead_id: payload.leadId,
    channel: payload.channel || "Telefon",
    direction: payload.direction || "Giden",
    summary: payload.summary,
    notes: payload.notes || "",
    happened_at: payload.happenedAt || new Date().toISOString(),
    next_follow_up_date: followDate,
    outcome: payload.outcome || "",
    next_action: payload.nextAction || "",
    next_follow_up_at: payload.nextFollowUpAt || (followDate ? `${followDate}T09:00:00` : null),
    created_by: session.userId,
    appointment_id: payload.appointmentId || null,
  }).select("id").single();
  if (error) throw new Error(error.message);
  await logActivity({
    branchId: lead.branch_id,
    entityType: "communication",
    entityId: data?.id ? Number(data.id) : null,
    leadId: payload.leadId,
    leadName: lead.full_name,
    action: "create",
    detail: payload.summary,
  });
  return getBootstrap();
};

export const clearCommunicationFollowUp = async (
  payload: CommunicationLogIdInput,
): Promise<BootstrapPayload> => {
  const { error } = await supabase
    .from("communication_logs")
    .update({ next_follow_up_date: "", next_follow_up_at: null, next_action: "" })
    .eq("id", payload.communicationId);
  if (error) throw new Error(error.message);
  return getBootstrap();
};

export const postponeReminderItem = async (
  payload: PostponeReminderItemInput,
): Promise<BootstrapPayload> => {
  const days = payload.days || 1;
  const shiftDate = (current: string) => {
    const base = current ? new Date(current) : new Date();
    if (Number.isNaN(base.getTime())) {
      base.setTime(Date.now());
    }
    const key = toDateKey(current) || istanbulDateKey(base);
    return addDaysToDateKey(key, days);
  };

  if (payload.reminderType === "payment") {
    const session = await requireSession();
    if (!canManageBranchOps(session.role)) {
      throw new Error("Ödeme vadesini yalnızca yöneticiler erteleyebilir.");
    }
    const { data, error } = await supabase
      .from("finance_installments")
      .select("due_date")
      .eq("id", payload.entityId)
      .single();
    const reminderRow = assertOk(data, error, "Taksit bulunamadı.");
    const nextValue = shiftDate(String(reminderRow.due_date || ""));
    const { error: rpcError } = await supabase.rpc("reschedule_finance_installment", {
      p_installment_id: payload.entityId,
      p_due_date: nextValue,
    });
    if (rpcError) throw new Error(rpcError.message);
    return getBootstrap();
  }

  const table =
    payload.reminderType === "checklist"
      ? "application_checklist_items"
      : payload.reminderType === "task"
        ? "tasks"
        : "communication_logs";
  const dateColumn = payload.reminderType === "communication" ? "next_follow_up_date" : "due_date";

  const { data, error } = await supabase.from(table).select(dateColumn).eq("id", payload.entityId).single();
  const reminderRow = assertOk(data, error, "Hatırlatma kaydı bulunamadı.");
  const nextValue = shiftDate(String((reminderRow as Record<string, string>)[dateColumn] || ""));
  const { error: updateError } = await supabase
    .from(table)
    .update({ [dateColumn]: nextValue })
    .eq("id", payload.entityId);
  if (updateError) throw new Error(updateError.message);
  return getBootstrap();
};

export const deleteCommunicationLog = async (
  payload: CommunicationLogIdInput,
): Promise<BootstrapPayload> => {
  const { data: row } = await supabase
    .from("communication_logs")
    .select("id, lead_id, branch_id, summary, leads(full_name)")
    .eq("id", payload.communicationId)
    .maybeSingle();
  const { error } = await supabase.from("communication_logs").delete().eq("id", payload.communicationId);
  if (error) throw new Error(error.message);
  if (row) {
    await logActivity({
      branchId: row.branch_id,
      entityType: "communication",
      entityId: Number(row.id),
      leadId: Number(row.lead_id),
      leadName: (row.leads as { full_name?: string } | null)?.full_name || "",
      action: "delete",
      detail: String(row.summary || ""),
    });
  }
  return getBootstrap();
};

export const createStudentNote = async (
  payload: CreateStudentNoteInput,
): Promise<BootstrapPayload> => {
  const session = await requireSession();
  const { data: lead } = await supabase.from("leads").select("branch_id, full_name").eq("id", payload.leadId).single();
  if (!lead) throw new Error("Seçilen öğrenci kaydı bulunamadı.");

  const { data, error } = await supabase
    .from("student_notes")
    .insert({
      branch_id: lead.branch_id,
      lead_id: payload.leadId,
      author_id: session.userId,
      author_name: session.displayName,
      title: payload.title,
      content: payload.content,
    })
    .select("id")
    .single();
  const createdNote = assertOk(data, error, "Not kaydedilemedi.");
  await logActivity({
    branchId: lead.branch_id,
    entityType: "student_note",
    entityId: Number(createdNote.id),
    leadId: payload.leadId,
    leadName: lead.full_name,
    action: "Öğrenci notu eklendi",
  });
  return getBootstrap();
};

export const updateStudentNote = async (
  payload: UpdateStudentNoteInput,
): Promise<BootstrapPayload> => {
  const session = await requireSession();
  const { data: noteData, error } = await supabase
    .from("student_notes")
    .select("author_name, author_id, branch_id, lead_id")
    .eq("id", payload.noteId)
    .single();
  const note = assertOk(noteData, error, "Öğrenci notu bulunamadı.");

  if (
    !canOverrideNoteOwnership(session.role) &&
    note.author_id !== session.userId &&
    note.author_name.localeCompare(session.displayName, "tr", { sensitivity: "base" }) !== 0
  ) {
    throw new Error(`Bu notu yalnızca "${note.author_name}" güncelleyebilir.`);
  }

  const { error: updateError } = await supabase
    .from("student_notes")
    .update({
      title: payload.title,
      content: payload.content,
      updated_at: new Date().toISOString(),
    })
    .eq("id", payload.noteId);
  if (updateError) throw new Error(updateError.message);
  return getBootstrap();
};

export const addStudentNoteAttachments = async (
  payload: AddStudentNoteAttachmentsInput,
): Promise<AddStudentNoteAttachmentsResult> => {
  const session = await requireSession();
  const { data: noteData, error } = await supabase
    .from("student_notes")
    .select("id, branch_id, author_id, author_name")
    .eq("id", payload.noteId)
    .single();
  const note = assertOk(noteData, error, "Öğrenci notu bulunamadı.");

  if (
    !canOverrideNoteOwnership(session.role) &&
    note.author_id !== session.userId &&
    note.author_name.localeCompare(session.displayName, "tr", { sensitivity: "base" }) !== 0
  ) {
    throw new Error(`Bu notu yalnızca "${note.author_name}" güncelleyebilir.`);
  }

  const filePaths = await pickDesktopFiles(true);
  if (filePaths.length === 0) {
    return { canceled: true, savedCount: 0, skippedFiles: [], bootstrap: await getBootstrap() };
  }

  const skippedFiles: string[] = [];
  let savedCount = 0;

  for (const filePath of filePaths) {
    const file = await readDesktopFile(filePath);
    const ext = getExtension(file.name);
    if (!DOCUMENT_ALLOWED_EXTENSIONS.includes(ext)) {
      skippedFiles.push(`${file.name} (desteklenmiyor)`);
      continue;
    }
    if (file.size > MAX_DOCUMENT_SIZE_BYTES) {
      skippedFiles.push(`${file.name} (çok büyük)`);
      continue;
    }

    const storagePath = `${note.branch_id}/notes/${payload.noteId}/${Date.now()}-${file.name}`;
    const binary = Uint8Array.from(atob(file.base64), (c) => c.charCodeAt(0));
    const { error: uploadError } = await supabase.storage
      .from("crm-files")
      .upload(storagePath, binary, { contentType: file.mimeType || "application/octet-stream", upsert: false });
    if (uploadError) {
      skippedFiles.push(`${file.name} (${uploadError.message})`);
      continue;
    }

    const { error: insertError } = await supabase.from("student_note_attachments").insert({
      branch_id: note.branch_id,
      note_id: payload.noteId,
      original_name: file.name,
      storage_path: storagePath,
      mime_type: file.mimeType || "",
      size_bytes: file.size,
    });
    if (insertError) {
      skippedFiles.push(`${file.name} (${insertError.message})`);
      continue;
    }
    savedCount += 1;
  }

  return { canceled: false, savedCount, skippedFiles, bootstrap: await getBootstrap() };
};

export const openStudentNoteAttachment = async (payload: StudentNoteAttachmentIdInput) => {
  const { data, error } = await supabase
    .from("student_note_attachments")
    .select("storage_path, original_name")
    .eq("id", payload.attachmentId)
    .single();
  const attachment = assertOk(data, error, "Not eki bulunamadı.");
  const { data: signed, error: signedError } = await supabase.storage
    .from("crm-files")
    .createSignedUrl(attachment.storage_path, 60 * 10);
  if (signedError || !signed?.signedUrl) {
    return { opened: false, error: signedError?.message || "Dosya açılamadı." };
  }
  if (window.crmDesktop?.openExternal) {
    await window.crmDesktop.openExternal(signed.signedUrl);
  } else {
    window.open(signed.signedUrl, "_blank");
  }
  return { opened: true };
};

export const deleteStudentNoteAttachment = async (
  payload: DeleteStudentNoteAttachmentInput,
): Promise<BootstrapPayload> => {
  const session = await requireSession();
  const { data, error } = await supabase
    .from("student_note_attachments")
    .select("storage_path, note_id, student_notes(author_id, author_name)")
    .eq("id", payload.attachmentId)
    .single();
  const attachment = assertOk(data, error, "Not eki bulunamadı.");
  const note = attachment.student_notes as { author_id?: string; author_name?: string } | null;
  if (
    !canOverrideNoteOwnership(session.role) &&
    note?.author_id !== session.userId &&
    note?.author_name?.localeCompare(session.displayName, "tr", { sensitivity: "base" }) !== 0
  ) {
    throw new Error(`Bu notu yalnızca "${note?.author_name}" güncelleyebilir.`);
  }

  await supabase.storage.from("crm-files").remove([attachment.storage_path]);
  const { error: deleteError } = await supabase
    .from("student_note_attachments")
    .delete()
    .eq("id", payload.attachmentId);
  if (deleteError) throw new Error(deleteError.message);
  return getBootstrap();
};

export const createDocumentAttachment = async (
  payload: CreateDocumentAttachmentInput,
): Promise<CreateDocumentAttachmentResult> => {
  const { data: lead } = await supabase.from("leads").select("branch_id").eq("id", payload.leadId).single();
  if (!lead) throw new Error("Aday bulunamadı.");

  const filePaths = await pickDesktopFiles(false);
  if (filePaths.length === 0) {
    return { saved: false, bootstrap: await getBootstrap() };
  }

  const file = await readDesktopFile(filePaths[0]);
  const ext = getExtension(file.name);
  if (!DOCUMENT_ALLOWED_EXTENSIONS.includes(ext)) {
    throw new Error("Desteklenmeyen dosya türü.");
  }
  if (file.size > MAX_DOCUMENT_SIZE_BYTES) {
    throw new Error("Dosya boyutu limiti aşıldı.");
  }

  const storagePath = `${lead.branch_id}/documents/${payload.leadId}/${Date.now()}-${file.name}`;
  const binary = Uint8Array.from(atob(file.base64), (c) => c.charCodeAt(0));
  const { error: uploadError } = await supabase.storage
    .from("crm-files")
    .upload(storagePath, binary, { contentType: file.mimeType || "application/octet-stream" });
  if (uploadError) throw new Error(uploadError.message);

  const { error } = await supabase.from("document_attachments").insert({
    branch_id: lead.branch_id,
    lead_id: payload.leadId,
    checklist_item_id: payload.checklistItemId ?? null,
    title: payload.title,
    original_name: file.name,
    storage_path: storagePath,
    mime_type: file.mimeType || "",
    size_bytes: file.size,
  });
  if (error) throw new Error(error.message);

  return {
    saved: true,
    fileName: file.name,
    bootstrap: await getBootstrap(),
  };
};

export const getDocumentPreview = async (
  payload: GetDocumentPreviewInput,
): Promise<GetDocumentPreviewResult> => {
  const { data, error } = await supabase
    .from("document_attachments")
    .select("storage_path, original_name, title, mime_type")
    .eq("id", payload.attachmentId)
    .single();
  if (error || !data) {
    return { ok: false, error: error?.message || "Evrak bulunamadı." };
  }

  const ext = getExtension(data.original_name);
  if (!isPreviewable(ext)) {
    return {
      ok: true,
      kind: "unsupported",
      fileName: data.original_name,
      title: data.title,
      message: "Bu dosya türü önizlenemiyor. Aç ile görüntüleyin.",
    };
  }

  const { data: blob, error: downloadError } = await supabase.storage
    .from("crm-files")
    .download(data.storage_path);
  if (downloadError || !blob) {
    return { ok: false, error: downloadError?.message || "Dosya indirilemedi." };
  }

  if (ext === ".txt") {
    const textContent = await blob.text();
    return {
      ok: true,
      kind: "text",
      fileName: data.original_name,
      title: data.title,
      textContent,
    };
  }

  const buffer = await blob.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  const base64 = btoa(binary);
  const mime =
    data.mime_type ||
    (ext === ".pdf" ? "application/pdf" : ext === ".png" ? "image/png" : "image/jpeg");
  const dataUrl = `data:${mime};base64,${base64}`;

  return {
    ok: true,
    kind: ext === ".pdf" ? "pdf" : "image",
    fileName: data.original_name,
    title: data.title,
    dataUrl,
  };
};

export const openDocumentAttachment = async (payload: DocumentAttachmentIdInput) => {
  const { data, error } = await supabase
    .from("document_attachments")
    .select("storage_path")
    .eq("id", payload.attachmentId)
    .single();
  if (error || !data) return { opened: false, error: error?.message || "Evrak bulunamadı." };
  const { data: signed, error: signedError } = await supabase.storage
    .from("crm-files")
    .createSignedUrl(data.storage_path, 60 * 10);
  if (signedError || !signed?.signedUrl) {
    return { opened: false, error: signedError?.message || "Dosya açılamadı." };
  }
  if (window.crmDesktop?.openExternal) {
    await window.crmDesktop.openExternal(signed.signedUrl);
  } else {
    window.open(signed.signedUrl, "_blank");
  }
  return { opened: true };
};

export const deleteDocumentAttachment = async (
  payload: DocumentAttachmentIdInput,
): Promise<BootstrapPayload> => {
  const { data, error } = await supabase
    .from("document_attachments")
    .select("storage_path")
    .eq("id", payload.attachmentId)
    .single();
  const documentRow = assertOk(data, error, "Evrak bulunamadı.");
  await supabase.storage.from("crm-files").remove([documentRow.storage_path]);
  const { error: deleteError } = await supabase
    .from("document_attachments")
    .delete()
    .eq("id", payload.attachmentId);
  if (deleteError) throw new Error(deleteError.message);
  return getBootstrap();
};

export const updateReportSettings = async (
  payload: UpdateReportSettingsInput,
): Promise<BootstrapPayload> => {
  const session = await requireSession();
  if (!isHqAdmin(session.role)) throw new Error("Bu işlem yalnızca merkez yöneticiler içindir.");

  const entries: Array<[string, string]> = [
    ["report_advisor_name", payload.advisorName],
    ["report_organization_name", payload.organizationName],
    ["report_signature_note", payload.signatureNote],
    ["report_logo_data_url", payload.logoDataUrl || ""],
    ["report_institution_tone", payload.institutionTone],
    ["report_student_term", payload.studentTerm],
    ["report_candidate_term", payload.candidateTerm],
    ["report_parent_term", payload.parentTerm],
    ["report_advisor_term", payload.advisorTerm],
    ["report_intro_template", payload.reportIntroTemplate],
    ["report_parent_intro", payload.parentReportIntro],
    ["report_finance_intro", payload.financeReportIntro],
    ["report_manager_intro", payload.managerReportIntro],
    ["report_footer_note", payload.reportFooterNote],
  ];

  for (const [key, value] of entries) {
    const { error } = await supabase.from("app_settings").upsert({ key, value, branch_id: null });
    if (error) throw new Error(error.message);
  }

  return getBootstrap();
};

export const updateUiSettings = async (
  payload: UpdateUiSettingsInput,
): Promise<BootstrapPayload> => {
  const session = await requireSession();
  if (!isHqAdmin(session.role)) throw new Error("Bu işlem yalnızca merkez yöneticiler içindir.");
  const { error } = await supabase
    .from("app_settings")
    .upsert({ key: "ui_watermark_intensity", value: String(payload.watermarkIntensity), branch_id: null });
  if (error) throw new Error(error.message);
  return getBootstrap();
};

export const exportParentReport = async (payload: LeadIdInput) => {
  const bootstrap = await getBootstrap();
  const lead = bootstrap.leads.find((item) => item.id === payload.leadId);
  if (!lead) throw new Error("Aday bulunamadı.");

  const branding = await withReportBranding(bootstrap);
  const tasks = bootstrap.tasks.filter((task) => task.leadId === lead.id);
  const checklistItems = bootstrap.checklistItems.filter((item) => item.leadId === lead.id);
  const latestCommunication =
    bootstrap.communications
      .filter((item) => item.leadId === lead.id)
      .sort((a, b) => String(b.happenedAt).localeCompare(String(a.happenedAt)))[0] || null;

  const html = buildParentReportHtml({
    lead,
    tasks,
    checklistItems,
    latestCommunication,
    branding,
  });

  const safeLeadName = safeFilePart(lead.fullName, `aday-${lead.id}`);
  const defaultFileName = `veli-raporu-${safeLeadName}-${istanbulDateKey()}.pdf`;
  const result = await saveReportPdf({
    html,
    defaultFileName,
    title: "Veli raporunu kaydet",
  });

  if (result.saved) {
    await logActivity({
      entityType: "report",
      entityId: lead.id,
      leadId: lead.id,
      leadName: lead.fullName,
      action: "Veli PDF raporu dışa aktarıldı",
      detail: result.path || defaultFileName,
    });
  }

  return result;
};

export const exportFinanceReport = async (payload: ExportFinanceReportInput) => {
  const bootstrap = await getBootstrap();
  const lead = bootstrap.leads.find((item) => item.id === payload.leadId);
  if (!lead) throw new Error("Aday bulunamadı.");

  const branding = await withReportBranding(bootstrap);
  const installments = await financeApi.listLeadInstallments(payload.leadId);
  const payments = installments
    .map((item) => {
      const expected = asMoneyNumber(item.expected_amount);
      const remaining = asMoneyNumber(item.remaining_amount);
      const collected = Math.max(0, asMoneyNumber(expected - remaining));
      return {
        id: item.id,
        leadId: payload.leadId,
        leadName: lead.fullName,
        branchId: item.branch_id,
        title: item.title || "Taksit",
        amount: expected,
        collectedAmount: collected,
        currency: item.currency,
        dueDate: String(item.due_date || ""),
        isPaid: remaining <= 0.009,
        paidAt: "",
        createdAt: String(item.due_date || ""),
      };
    })
    .sort((a, b) => String(a.dueDate).localeCompare(String(b.dueDate)));
  const scholarship =
    bootstrap.scholarships
      .filter((item) => item.leadId === payload.leadId)
      .sort((a, b) => b.id - a.id)[0] || null;

  let rates = EMPTY_EXCHANGE_RATES;
  try {
    rates = await fetchExchangeRates();
  } catch {
    rates = EMPTY_EXCHANGE_RATES;
  }

  const html = buildFinanceReportHtml({
    lead,
    scholarship,
    payments,
    branding,
    mode: payload.mode || "parent",
    rates,
  });

  const safeLeadName = safeFilePart(lead.fullName, `aday-${lead.id}`);
  const modeTag = payload.mode === "internal" ? "ic-kullanim" : "veli";
  const defaultFileName = `finans-raporu-${modeTag}-${safeLeadName}-${istanbulDateKey()}.pdf`;
  const result = await saveReportPdf({
    html,
    defaultFileName,
    title: "Finans raporunu kaydet",
  });

  if (result.saved) {
    await logActivity({
      entityType: "report",
      entityId: lead.id,
      leadId: lead.id,
      leadName: lead.fullName,
      action: "Finans PDF raporu dışa aktarıldı",
      detail: result.path || defaultFileName,
    });
  }

  return result;
};

export const exportManagerSummaryReport = async () => {
  const bootstrap = await getBootstrap();
  const branding = await withReportBranding(bootstrap);
  let rates = EMPTY_EXCHANGE_RATES;
  try {
    rates = await fetchExchangeRates();
  } catch {
    rates = EMPTY_EXCHANGE_RATES;
  }
  const monthlyTrends = bootstrap.stats.monthlyTrends.map((point) => ({
    ...point,
    collectionAmount: (bootstrap.collectionPayments || [])
      .filter((payment) => istanbulMonthKey(payment.paidAt || payment.dueDate) === point.monthKey)
      .reduce((sum, payment) => sum + toTry(payment.amount, payment.currency, rates), 0),
  }));
  const html = buildManagerSummaryReportHtml({
    stats: { ...bootstrap.stats, monthlyTrends },
    branding,
    comms: {
      communications: bootstrap.communications.length,
      appointments: (bootstrap.appointments || []).length,
      overdueFollowUps: bootstrap.communications.filter((row) => {
        const follow = row.nextFollowUpAt || row.nextFollowUpDate;
        if (!follow) {
          return false;
        }
        return follow.slice(0, 10) < istanbulDateKey();
      }).length,
    },
  });

  const defaultFileName = `yonetici-ozet-raporu-${istanbulDateKey()}.pdf`;
  const result = await saveReportPdf({
    html,
    defaultFileName,
    title: "Yönetici özet raporunu kaydet",
  });

  if (result.saved) {
    await logActivity({
      entityType: "report",
      action: "Yönetici özet PDF raporu dışa aktarıldı",
      detail: result.path || defaultFileName,
    });
  }

  return result;
};

export const createManagedBackup = async (): Promise<BootstrapPayload> => {
  throw new Error("Cloud sürümünde yedekleme Supabase tarafından yönetilir.");
};

export const restoreManagedBackup = async (
  _payload: RestoreManagedBackupInput,
): Promise<BootstrapPayload> => {
  throw new Error("Cloud sürümünde yerel yedek geri yükleme kullanılmaz.");
};

export const updateBackupSettings = async (
  _payload: UpdateBackupSettingsInput,
): Promise<BootstrapPayload> => {
  throw new Error("Cloud sürümünde yerel yedek ayarları kullanılmaz.");
};

export const openBackupDirectory = async () => ({
  opened: false,
  error: "Cloud sürümünde yerel yedek klasörü yoktur.",
});

export const backupDatabase = async () => ({
  saved: false as const,
  path: undefined,
});

export const cloudInfo = {
  authEmailDomain: AUTH_EMAIL_DOMAIN,
  hqBranchId: HQ_BRANCH_ID,
};
