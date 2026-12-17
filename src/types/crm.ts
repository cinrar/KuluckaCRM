export type Stage = "Kesfet" | "Hazirlan" | "Uret ve Gelistir" | "Basvur ve Yerles";
export type FinanceCurrency = "TRY" | "USD" | "EUR" | "GBP";

export interface Lead {
  id: number;
  fullName: string;
  phone: string;
  email: string;
  parentName: string;
  studentLevel: string;
  targetCountry: string;
  programType: string;
  stage: Stage;
  source: string;
  notes: string;
  branchId?: string | null;
  assignedTeacherId?: string | null;
  assignedTeacherName?: string;
  assignedTeacherIds?: string[];
  assignedTeacherNames?: string;
  isDeleted?: boolean;
  deletedAt?: string;
  mergedIntoLeadId?: number | null;
  mergedIntoLeadName?: string;
  createdAt: string;
  updatedAt: string;
}

export interface DuplicateLeadGroup {
  id: string;
  reasonType: "phone" | "email";
  reasonLabel: string;
  value: string;
  leads: Lead[];
}

export type InstitutionTone = "Kurumsal" | "Samimi" | "Resmi";

export interface ReportSettings {
  advisorName: string;
  organizationName: string;
  signatureNote: string;
  logoDataUrl: string;
  institutionTone: InstitutionTone;
  studentTerm: string;
  candidateTerm: string;
  parentTerm: string;
  advisorTerm: string;
  /** Tüm PDF raporlarda ortak giriş metni; özel alanlar boşsa bu kullanılır. */
  reportIntroTemplate: string;
  /** Boş bırakılırsa reportIntroTemplate kullanılır. */
  parentReportIntro: string;
  /** Boş bırakılırsa reportIntroTemplate kullanılır. */
  financeReportIntro: string;
  /** Boş bırakılırsa reportIntroTemplate kullanılır. */
  managerReportIntro: string;
  reportFooterNote: string;
}

export interface Task {
  id: number;
  title: string;
  body?: string;
  owner: string;
  ownerId?: string | null;
  dueDate: string;
  isDone: boolean;
  leadId: number | null;
  leadName?: string;
  createdAt: string;
}

export interface ChecklistItem {
  id: number;
  leadId: number;
  leadName?: string;
  title: string;
  dueDate: string;
  isDone: boolean;
  createdAt: string;
}

export interface ScholarshipRecord {
  id: number;
  leadId: number;
  leadName?: string;
  scholarshipType: string;
  scholarshipPercent: number;
  scholarshipAmount: number;
  currency: FinanceCurrency;
  status: "Degerlendirme" | "Onaylandi" | "Reddedildi";
  notes: string;
  createdAt: string;
  updatedAt: string;
}

export interface PaymentInstallment {
  id: number;
  leadId: number;
  leadName?: string;
  branchId?: string | null;
  title: string;
  amount: number;
  currency: FinanceCurrency;
  dueDate: string;
  isPaid: boolean;
  paidAt: string;
  createdAt: string;
}

export interface DocumentAttachment {
  id: number;
  leadId: number;
  leadName?: string;
  checklistItemId: number | null;
  checklistTitle?: string;
  title: string;
  originalName: string;
  extension: string;
  isPreviewable: boolean;
  mimeType: string;
  sizeBytes: number;
  sizeLabel: string;
  createdAt: string;
}

export interface StudentNote {
  id: number;
  leadId: number;
  leadName?: string;
  authorId?: string | null;
  authorName: string;
  title: string;
  content: string;
  attachmentCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface StudentNoteAttachment {
  id: number;
  noteId: number;
  leadId: number;
  leadName?: string;
  noteTitle: string;
  authorName: string;
  originalName: string;
  extension: string;
  isPreviewable: boolean;
  mimeType: string;
  sizeBytes: number;
  sizeLabel: string;
  createdAt: string;
}

export interface RequiredDocumentTemplate {
  key: string;
  title: string;
  description: string;
}

export interface CommunicationLog {
  id: number;
  leadId: number;
  leadName?: string;
  leadPhone?: string;
  leadEmail?: string;
  channel: string;
  direction: "Giden" | "Gelen";
  summary: string;
  notes: string;
  happenedAt: string;
  nextFollowUpDate: string;
  outcome?: string;
  nextAction?: string;
  nextFollowUpAt?: string | null;
  createdBy?: string | null;
  appointmentId?: number | null;
  createdAt: string;
}

export interface ActivityLog {
  id: number;
  branchId: string | null;
  branchName?: string;
  actor: string;
  entityType: string;
  entityId: number | null;
  leadId: number | null;
  leadName: string;
  action: string;
  detail: string;
  createdAt: string;
}

export interface ManagedBackupFile {
  fileName: string;
  absolutePath: string;
  createdAt: string;
  sizeBytes: number;
  sizeLabel: string;
  kind: "auto" | "manual";
}

export interface BackupSettings {
  autoBackupRetention: number;
  minAutoBackupRetention: number;
  maxAutoBackupRetention: number;
}

export interface BackupRuntimeStatus {
  lastAutoBackupAt: string | null;
  nextAutoBackupRunAt: string | null;
  autoBackupCheckIntervalMinutes: number;
}

export interface UiSettings {
  watermarkIntensity: number;
  minWatermarkIntensity: number;
  maxWatermarkIntensity: number;
}

export interface PipelineConversion {
  fromStage: Stage;
  toStage: Stage;
  fromCount: number;
  toCount: number;
  conversionRate: number;
}

export interface MonthlyTrendPoint {
  monthKey: string;
  placementCount: number;
  collectionAmount: number;
}

export interface DashboardStats {
  totalLeads: number;
  activeLeads: number;
  placements: number;
  placementRate: number;
  pendingTasks: number;
  completedTasks: number;
  pendingChecklistItems: number;
  completedChecklistItems: number;
  pendingPayments: number;
  overduePayments: number;
  approvedScholarships: number;
  newLeadsLast7Days: number;
  stageCounts: Record<Stage, number>;
  pipelineConversions: PipelineConversion[];
  monthlyTrends: MonthlyTrendPoint[];
}

export interface BootstrapPayload {
  session: AuthSession;
  users: CrmUser[];
  branches: Branch[];
  metadata: {
    stages: Stage[];
    programs: string[];
    sources: string[];
    scholarshipStatuses: Array<ScholarshipRecord["status"]>;
    scholarshipTypes: string[];
    communicationChannels: string[];
    communicationDirections: Array<CommunicationLog["direction"]>;
    requiredDocumentTemplates: RequiredDocumentTemplate[];
    documentAllowedExtensions: string[];
    importAllowedExtensions: string[];
    reportLanguageTones: InstitutionTone[];
    maxReportLogoSizeBytes: number;
    reportSettings: ReportSettings;
    uiSettings: UiSettings;
    maxDocumentSizeBytes: number;
    dbPath: string;
    backupDirectory: string;
    documentsDirectory: string;
    managedBackups: ManagedBackupFile[];
    backupSettings: BackupSettings;
    backupStatus: BackupRuntimeStatus;
  };
  stats: DashboardStats;
  leads: Lead[];
  deletedLeads: Lead[];
  duplicateLeadGroups: DuplicateLeadGroup[];
  tasks: Task[];
  checklistItems: ChecklistItem[];
  scholarships: ScholarshipRecord[];
  payments: PaymentInstallment[];
  collectionPayments: PaymentInstallment[];
  documents: DocumentAttachment[];
  studentNotes: StudentNote[];
  studentNoteAttachments: StudentNoteAttachment[];
  communications: CommunicationLog[];
  calendarEntries: CalendarEntry[];
  appointments: Appointment[];
  activityLogs: ActivityLog[];
}

export interface CreateLeadInput {
  fullName: string;
  phone: string;
  email?: string;
  parentName?: string;
  studentLevel?: string;
  targetCountry?: string;
  programType: string;
  stage: Stage;
  source: string;
  notes?: string;
  branchId?: string | null;
  assignedTeacherId?: string | null;
  assignedTeacherIds?: string[];
}

export interface UpdateLeadStageInput {
  leadId: number;
  stage: Stage;
}

export interface UpdateLeadInput {
  leadId: number;
  fullName: string;
  phone: string;
  email?: string;
  parentName?: string;
  studentLevel?: string;
  targetCountry?: string;
  programType: string;
  stage: Stage;
  source: string;
  notes?: string;
  branchId?: string | null;
  assignedTeacherId?: string | null;
  assignedTeacherIds?: string[];
}

export interface CreateTaskInput {
  title: string;
  body?: string;
  owner?: string;
  ownerId?: string | null;
  dueDate?: string;
  leadId?: number | null;
  assignedTeacherIds?: string[];
}

export interface TaskIdInput {
  taskId: number;
}

export interface CreateChecklistItemInput {
  leadId: number;
  title: string;
  dueDate?: string;
}

export interface ChecklistItemIdInput {
  itemId: number;
}

export interface LeadIdInput {
  leadId: number;
}

export interface MergeDuplicateLeadsInput {
  targetLeadId: number;
  sourceLeadIds: number[];
}

export interface UpdateReportSettingsInput extends ReportSettings {}

export interface UpdateUiSettingsInput {
  watermarkIntensity: number;
}

export type FinanceReportMode = "parent" | "internal";

export interface ExportFinanceReportInput {
  leadId: number;
  mode?: FinanceReportMode;
}

export interface CreateDocumentAttachmentInput {
  leadId: number;
  checklistItemId?: number | null;
  title: string;
}

export interface DocumentAttachmentIdInput {
  attachmentId: number;
}

export interface CreateStudentNoteInput {
  leadId: number;
  authorName?: string;
  title: string;
  content: string;
}

export interface UpdateStudentNoteInput {
  noteId: number;
  actorName?: string;
  title: string;
  content: string;
}

export interface AddStudentNoteAttachmentsInput {
  noteId: number;
  actorName?: string;
}

export interface StudentNoteAttachmentIdInput {
  attachmentId: number;
}

export interface DeleteStudentNoteAttachmentInput {
  attachmentId: number;
  actorName?: string;
}

export type UserRole = "admin" | "branch_manager" | "teacher";

export interface Branch {
  id: string;
  name: string;
  city: string;
  code: string;
  isActive: boolean;
  createdAt: string;
}

export interface AuthSession {
  userId: string;
  username: string;
  displayName: string;
  role: UserRole;
  branchId: string | null;
  branchName?: string;
}

export interface CrmUser {
  id: string;
  username: string;
  displayName: string;
  role: UserRole;
  branchId: string | null;
  branchName?: string;
  isActive: boolean;
  createdAt: string;
}

export interface CalendarEntry {
  id: number;
  eventDate: string;
  title: string;
  body: string;
  leadId: number | null;
  leadName?: string;
  createdAt: string;
}

export interface Appointment {
  id: number;
  branchId: string;
  leadId: number;
  leadName?: string;
  leadPhone?: string;
  ownerId: string;
  ownerName?: string;
  createdBy?: string | null;
  kind: string;
  mode: string;
  startsAt: string;
  endsAt: string;
  status: string;
  outcome: string;
  notes: string;
  reminderMinutes: number;
  communicationId?: number | null;
  createdAt: string;
  updatedAt: string;
}

export interface CreateCalendarEntryInput {
  eventDate: string;
  title: string;
  body?: string;
  leadId?: number | null;
}

export interface CalendarEntryIdInput {
  entryId: number;
}

export interface LoginInput {
  username: string;
  password: string;
}

export interface LoginResult {
  session: AuthSession;
  bootstrap: BootstrapPayload;
}

export interface SessionResult {
  session: AuthSession | null;
}

export interface CreateUserInput {
  username: string;
  password: string;
  displayName: string;
  role: UserRole;
  branchId?: string | null;
}

export interface UpdateUserInput {
  userId: string;
  username?: string;
  displayName?: string;
  role?: UserRole;
  branchId?: string | null;
  isActive?: boolean;
  password?: string;
}

export interface CreateBranchInput {
  name: string;
  city?: string;
  code: string;
}

export interface AddStudentNoteAttachmentsResult {
  canceled: boolean;
  savedCount: number;
  skippedFiles: string[];
  bootstrap: BootstrapPayload;
}

export interface CreateDocumentAttachmentResult {
  saved: boolean;
  fileName?: string;
  linkedChecklistTitle?: string;
  autoLinkedByTitle?: boolean;
  checklistAutoCompleted?: boolean;
  autoCompletedChecklistTitle?: string;
  bootstrap: BootstrapPayload;
}

export interface ImportLeadsResult {
  canceled: boolean;
  summary: {
    fileName: string;
    sheetName: string;
    totalRows: number;
    importedCount: number;
    duplicateCount: number;
    invalidCount: number;
  } | null;
  bootstrap: BootstrapPayload;
}

export interface ApplyRequiredDocumentTemplatesInput {
  leadId: number;
}

export interface ApplyRequiredDocumentTemplatesResult {
  addedCount: number;
  bootstrap: BootstrapPayload;
}

export interface GetDocumentPreviewInput {
  attachmentId: number;
}

export interface GetDocumentPreviewResult {
  ok: boolean;
  kind?: "image" | "pdf" | "text" | "unsupported";
  fileName?: string;
  title?: string;
  dataUrl?: string;
  textContent?: string;
  message?: string;
  error?: string;
}

export interface SaveScholarshipInput {
  leadId: number;
  scholarshipType?: string;
  scholarshipPercent?: number;
  scholarshipAmount?: number;
  currency?: FinanceCurrency;
  status?: "Degerlendirme" | "Onaylandi" | "Reddedildi";
  notes?: string;
}

export interface CreatePaymentInstallmentInput {
  leadId: number;
  title: string;
  amount: number;
  currency?: FinanceCurrency;
  dueDate?: string;
}

export interface CreatePaymentPlanInput {
  leadId: number;
  currency?: FinanceCurrency;
  items: Array<{
    title: string;
    amount: number;
    dueDate?: string;
  }>;
}

export interface PaymentInstallmentIdInput {
  installmentId: number;
}

export interface CreateCommunicationLogInput {
  leadId: number;
  channel?: string;
  direction?: CommunicationLog["direction"];
  summary: string;
  notes?: string;
  happenedAt?: string;
  nextFollowUpDate?: string;
  outcome?: string;
  nextAction?: string;
  nextFollowUpAt?: string | null;
  appointmentId?: number | null;
}

export interface CommunicationLogIdInput {
  communicationId: number;
}

export type ReminderType = "checklist" | "payment" | "communication" | "task";

export interface PostponeReminderItemInput {
  reminderType: ReminderType;
  entityId: number;
  days?: number;
}

export interface RestoreManagedBackupInput {
  fileName: string;
}

export interface UpdateBackupSettingsInput {
  autoBackupRetention: number;
}
