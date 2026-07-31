import type { InstitutionTone, RequiredDocumentTemplate, Stage } from "../types/crm";

export const STAGES: Stage[] = ["Kesfet", "Hazirlan", "Uret ve Gelistir", "Basvur ve Yerles"];

export const PROGRAMS = [
  "Bambu Kariyer Sistemi",
  "IC Uluslararasi Akademik Hazirlik",
  "Yurt Disi Egitim Danismanligi",
  "Pearson BTEC HND",
  "Summer Accelerator",
];

export const SOURCES = [
  "Web Form",
  "Instagram",
  "Referans",
  "Telefon",
  "Yuz yuze gorusme",
  "Envanter Formu",
];

export const SCHOLARSHIP_STATUSES = ["Degerlendirme", "Onaylandi", "Reddedildi"] as const;
export const SCHOLARSHIP_TYPES = ["Basari Bursu", "Ihtiyac Bursu", "Kampanya", "Diger"];
export const COMMUNICATION_CHANNELS = ["Telefon", "WhatsApp", "E-posta", "Toplanti", "SMS", "Diger"];
export const COMMUNICATION_DIRECTIONS = ["Giden", "Gelen"] as const;
export const REPORT_LANGUAGE_TONES: InstitutionTone[] = ["Kurumsal", "Samimi", "Resmi"];

export const REQUIRED_DOCUMENT_TEMPLATES: RequiredDocumentTemplate[] = [
  { key: "passport", title: "Pasaport", description: "Pasaport kimlik sayfası veya geçerli tarama kopyası" },
  { key: "transcript", title: "Transkript", description: "Güncel not dökümü" },
  { key: "intention-letter", title: "Niyet Mektubu", description: "Program motivasyonunu anlatan niyet mektubu" },
  { key: "reference-letter", title: "Referans Mektubu", description: "Akademik veya profesyonel referans mektubu" },
  {
    key: "language-score",
    title: "Dil Skoru (IELTS / TOEFL / DET)",
    description: "Geçerli dil yeterlilik sınav sonucu",
  },
  { key: "application-form", title: "Başvuru Formu", description: "Doldurulmuş güncel başvuru formu" },
];

export const DOCUMENT_ALLOWED_EXTENSIONS = [
  ".pdf",
  ".doc",
  ".docx",
  ".jpg",
  ".jpeg",
  ".png",
  ".webp",
  ".txt",
];

export const IMPORT_ALLOWED_EXTENSIONS = [".xlsx", ".xls", ".csv"];
export const MAX_DOCUMENT_SIZE_BYTES = 25 * 1024 * 1024;
export const MAX_REPORT_LOGO_SIZE_BYTES = 800 * 1024;

export const DEFAULT_CHECKLIST_TITLES = [
  "Pasaport",
  "Transkript",
  "Niyet Mektubu",
  "Referans Mektubu",
  "Dil Skoru (IELTS / TOEFL / DET)",
  "Başvuru Formu",
];
