import type { InstitutionTone, RequiredDocumentTemplate, Stage } from "../types/crm";

export const STAGES: Stage[] = ["Kesfet", "Hazirlan", "Uret ve Gelistir", "Basvur ve Yerles"];

export const PROGRAMS = [
  "Bambu Kariyer Sistemi",
  "IC Uluslararasi Akademik Hazirlik",
  "Yurt Disi Egitim Danismanligi",
  "Pearson BTEC HND",
  "Summer Accelerator",
  "Career Accelerator",
];

export const SOURCES = [
  "Web Form",
  "Instagram",
  "Referans",
  "Telefon",
  "Yuz yuze gorusme",
  "Envanter Formu",
  "Toplu Aktarim",
];

export const SCHOLARSHIP_STATUSES = ["Degerlendirme", "Onaylandi", "Reddedildi"] as const;
export const SCHOLARSHIP_TYPES = ["Basari Bursu", "Ihtiyac Bursu", "Kampanya", "Diger"];
export const COMMUNICATION_CHANNELS = [
  "Telefon",
  "Gelen Arama",
  "Giden Arama",
  "WhatsApp",
  "SMS",
  "E-posta",
  "Yuz Yuze Gorusme",
  "Online Gorusme",
  "Toplanti",
  "Diger",
];
export const COMMUNICATION_DIRECTIONS = ["Giden", "Gelen"] as const;
export const COMMUNICATION_OUTCOMES = [
  "Ulasildi",
  "Ulasilamadi",
  "Mesgul",
  "Geri donus yapacak",
  "Olumlu",
  "Olumsuz",
  "Randevu olusturuldu",
];
export const COMMUNICATION_NEXT_ACTIONS = [
  "Tekrar ara",
  "Randevu",
  "Evrak iste",
  "Teklif gonder",
  "Odeme takibi",
  "Basvuru takibi",
  "Geri donus bekleniyor",
  "Diger",
];
export const APPOINTMENT_KINDS = [
  "Ilk Gorusme",
  "Danismanlik Gorusmesi",
  "Universite Gorusmesi",
  "Vize Gorusmesi",
  "Evrak Gorusmesi",
  "Odeme Gorusmesi",
  "Online Gorusme",
  "Telefon Gorusmesi",
  "Diger",
];
export const APPOINTMENT_MODES = ["Ofiste", "Online", "Telefon"] as const;
export const APPOINTMENT_STATUSES = [
  "planlandi",
  "onay_bekliyor",
  "onaylandi",
  "gorusme_basladi",
  "tamamlandi",
  "iptal",
  "gelmedi",
  "ertelendi",
] as const;
export const APPOINTMENT_OUTCOMES = [
  "Olumlu",
  "Takip Gerekli",
  "Teklif Gonderilecek",
  "Evrak Bekleniyor",
  "Odeme Bekleniyor",
  "Basvuruya Gecildi",
  "Olumsuz",
  "Diger",
];
export const APPOINTMENT_REMINDER_MINUTES = [15, 30, 60, 1440] as const;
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
