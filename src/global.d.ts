import type {
  AddStudentNoteAttachmentsInput,
  AddStudentNoteAttachmentsResult,
  ApplyRequiredDocumentTemplatesInput,
  ApplyRequiredDocumentTemplatesResult,
  BootstrapPayload,
  ChecklistItemIdInput,
  CommunicationLogIdInput,
  CreateBranchInput,
  CreateDocumentAttachmentInput,
  CreateDocumentAttachmentResult,
  CreateCommunicationLogInput,
  DocumentAttachmentIdInput,
  CreateStudentNoteInput,
  DeleteStudentNoteAttachmentInput,
  GetDocumentPreviewInput,
  GetDocumentPreviewResult,
  ExportFinanceReportInput,
  CreatePaymentInstallmentInput,
  CreateChecklistItemInput,
  CreateLeadInput,
  CreateTaskInput,
  CreateUserInput,
  ImportLeadsResult,
  LeadIdInput,
  LoginInput,
  LoginResult,
  MergeDuplicateLeadsInput,
  PaymentInstallmentIdInput,
  PostponeReminderItemInput,
  RestoreManagedBackupInput,
  SaveScholarshipInput,
  SessionResult,
  StudentNoteAttachmentIdInput,
  TaskIdInput,
  UpdateBackupSettingsInput,
  UpdateStudentNoteInput,
  UpdateReportSettingsInput,
  UpdateUiSettingsInput,
  UpdateLeadStageInput,
  UpdateUserInput,
} from "./types/crm";

interface CrmDesktopBridge {
  pickFiles: (payload?: {
    multi?: boolean;
    filters?: Array<{ name: string; extensions: string[] }>;
  }) => Promise<{ canceled: boolean; filePaths: string[] }>;
  readFile: (filePath: string) => Promise<{
    name: string;
    size: number;
    mimeType: string;
    base64: string;
  }>;
  openExternal: (url: string) => Promise<{ opened: boolean }>;
  saveHtmlPdf: (payload: {
    html: string;
    defaultFileName?: string;
    title?: string;
  }) => Promise<{ saved: boolean; path?: string }>;
  notify: (payload: {
    title: string;
    body?: string;
  }) => Promise<{ shown: boolean; error?: string }>;
  fetchText: (url: string) => Promise<{ text: string; url: string }>;
  onShortcut: (
    callback: (payload: { action?: string }) => void,
  ) => () => void;
}

declare global {
  interface Window {
    crmDesktop?: CrmDesktopBridge;
  }
}

export {};
