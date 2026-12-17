import * as XLSX from "xlsx";
import { PROGRAMS } from "./cloudConstants";
import type { CreateLeadInput, Stage } from "../types/crm";

/** Google Form export: "Kuluçka Öğrenci Kayıt Bilgi Envanteri ve Tanılama Formu (Yanıtlar)" */
export const INVENTORY_HEADERS = {
  timestamp: "Zaman damgası",
  topic: "Hangi konuda öğrenci formu dolduruyorsunuz?",
  studentName: "Öğrenci Adı-Soyadı",
  schoolClass: "Öğrenci Okulu/Sınıfı",
  department: "Öğrencinin Bölümü? (Say-EA-Sözel-Dil-IB vb)",
  birthDate: "Öğrenci Doğum Tarihi",
  gender: "Öğrenci Cinsiyeti",
  parentName: "Veli Adı-Soyadı",
  parentPhone: "Veli Telefon Numarası",
  parentEmail: "Veli E-Posta Adresi",
  parentJobs: "Velilerin Meslekleri",
  parentAbroadView: "Velinin Yurtdışı Eğitimine bakış açısı nedir?",
  gpa: "Öğrencinin Akademik Not Ortalaması?",
  academicRank: "Öğrencinin Okulunda/Sınıfında Akademik derecesi var mı? (okul birinciliği)",
  examScores:
    "Öğrencinin daha önce aldığı AP-IB-IELTS-TEOFL-SAT sınav sonucu var mı? Var ise sınav, sonuç ve tarihini yazınız.",
  strongestArea: "Öğrencinin akademik olarak en güçlü olduğu alan nedir?",
  weakestArea: "Öğrencinin akademik olarak en çok zorlandığı alan nedir?",
  yksTarget: "Öğrencinin YKS hedefi var mı? Nedir?",
  abroadReason: "Yurtdışında eğitim alma isteğinizin gerekçesi nedir?",
  abroadMajor: "Öğrencinin yurtdışı bölüm hedefi var mı? Nedir",
  majorClarity:
    "Öğrencinin yurt dışı bölüm hedefi ne kadar net? Değişikliğe ya da öneriye açık mı? Bölüm seçiminde yardıma ihtiyacı var mı?",
  countryPrefs: "Öğrencinin yurt dışı ülke tercihleri nelerdir?",
  countryWhy: "Öğrenci neden bu ülkeleri tercih ediyor?",
  plannedProcess: "Öğrenci ve velilerinin planladıkları akademik süreçler var mı? Nelerdir?",
  careerSupport: "Öğrencinin mesleki hedefi belli mi? Kariyer belirleme konusunda desteğe ihtiyacı var mı?",
  longTermCareer: "Uzun vadeli kariyer hedefi nedir?",
  yearlyBudget: "Yurt dışı eğitimi için yıllık ayırabileceğiniz bütçe nedir?",
  scholarshipNeed: "Burs ihtiyacını en iyi tanımlayan ifade nedir?",
  fundingPlan: "Eğitim masraflarını nasıl karşılamayı planlıyorsunuz?",
  systemKnowledge: "Yurt dışı eğitim sistemleri hakkında bilginizi nasıl değerlendirirsiniz?",
  knownSystems: "Aşağıdaki sistemlerden hangileri hakkında bilginiz var?",
  previousAdvisor: "Daha önce bir eğitim danışmanıyla görüştünüz mü?",
  previousApplication: "Daha önce herhangi bir üniversiteye başvuru yaptınız mı?",
  projects: "Akademik olarak yaptığınız proje veya araştırmalar nelerdir?",
  contests: "Katıldığınız yarışmalar nelerdir?",
  certificates: "Aldığınız sertifikalar nelerdir?",
  socialActivities: "Sosyal faaliyetleriniz nelerdir? (kulüpler, gönüllülük çalışmaları vb.)",
  sports: "Sportif faaliyetleriniz nelerdir? (lisanslı spor, takım veya bireysel)",
  arts: "Sanatsal faaliyetleriniz nelerdir? (müzik, resim, tiyatro vb.)",
  discipline: "Disiplin seviyeniz nedir?",
  responsibility: "Sorumluluk alma düzeyiniz nedir?",
  readyAbroad: "Tek başınıza yurt dışında yaşamaya hazır olduğunuzu düşünüyor musunuz?",
  abroadExperience: "Daha önce yurt dışı deneyiminiz oldu mu?",
  cultureAdapt: "Yeni bir ülkeye ve kültüre uyum sağlama konusunda kendinizi nasıl değerlendirirsiniz?",
  interviewNotes: "Öğrenci ve veli görüşmesi sırasında aldığınız notlarınızı bu bölüme giriniz?",
} as const;

const NOTE_FIELDS: Array<[string, string]> = [
  [INVENTORY_HEADERS.timestamp, "Zaman damgası"],
  [INVENTORY_HEADERS.topic, "Form konusu"],
  [INVENTORY_HEADERS.department, "Bölüm"],
  [INVENTORY_HEADERS.birthDate, "Doğum tarihi"],
  [INVENTORY_HEADERS.gender, "Cinsiyet"],
  [INVENTORY_HEADERS.parentJobs, "Veli meslekleri"],
  [INVENTORY_HEADERS.parentAbroadView, "Velinin yurtdışı bakış açısı"],
  [INVENTORY_HEADERS.gpa, "Akademik ortalama"],
  [INVENTORY_HEADERS.academicRank, "Akademik derece"],
  [INVENTORY_HEADERS.examScores, "Sınav sonuçları"],
  [INVENTORY_HEADERS.strongestArea, "Güçlü alan"],
  [INVENTORY_HEADERS.weakestArea, "Zorlanılan alan"],
  [INVENTORY_HEADERS.yksTarget, "YKS hedefi"],
  [INVENTORY_HEADERS.abroadReason, "Yurtdışı gerekçe"],
  [INVENTORY_HEADERS.abroadMajor, "Yurtdışı bölüm hedefi"],
  [INVENTORY_HEADERS.majorClarity, "Bölüm hedefi netliği"],
  [INVENTORY_HEADERS.countryPrefs, "Ülke tercihleri"],
  [INVENTORY_HEADERS.countryWhy, "Ülke tercih gerekçesi"],
  [INVENTORY_HEADERS.plannedProcess, "Planlanan akademik süreç"],
  [INVENTORY_HEADERS.careerSupport, "Mesleki hedef / destek ihtiyacı"],
  [INVENTORY_HEADERS.longTermCareer, "Uzun vadeli kariyer"],
  [INVENTORY_HEADERS.yearlyBudget, "Yıllık bütçe"],
  [INVENTORY_HEADERS.scholarshipNeed, "Burs ihtiyacı"],
  [INVENTORY_HEADERS.fundingPlan, "Masraf planı"],
  [INVENTORY_HEADERS.systemKnowledge, "Sistem bilgisi"],
  [INVENTORY_HEADERS.knownSystems, "Bilinen sistemler"],
  [INVENTORY_HEADERS.previousAdvisor, "Önceki danışman görüşmesi"],
  [INVENTORY_HEADERS.previousApplication, "Önceki üniversite başvurusu"],
  [INVENTORY_HEADERS.projects, "Projeler / araştırmalar"],
  [INVENTORY_HEADERS.contests, "Yarışmalar"],
  [INVENTORY_HEADERS.certificates, "Sertifikalar"],
  [INVENTORY_HEADERS.socialActivities, "Sosyal faaliyetler"],
  [INVENTORY_HEADERS.sports, "Sportif faaliyetler"],
  [INVENTORY_HEADERS.arts, "Sanatsal faaliyetler"],
  [INVENTORY_HEADERS.discipline, "Disiplin seviyesi"],
  [INVENTORY_HEADERS.responsibility, "Sorumluluk düzeyi"],
  [INVENTORY_HEADERS.readyAbroad, "Tek başına yaşamaya hazır mı"],
  [INVENTORY_HEADERS.abroadExperience, "Yurt dışı deneyimi"],
  [INVENTORY_HEADERS.cultureAdapt, "Kültürel uyum"],
  [INVENTORY_HEADERS.interviewNotes, "Görüşme notları"],
];

const NAME_COLUMN_ALIASES = [
  INVENTORY_HEADERS.studentName,
  "Öğrenci Adı Soyadı",
  "Öğrenci Adı",
  "Adı Soyadı",
  "Ad Soyad",
  "Ad-Soyad",
  "İsim Soyisim",
  "Isim Soyisim",
  "Öğrenci",
  "İsim",
  "Isim",
  "Ad",
  "Name",
  "Full Name",
  "Student Name",
];

const PHONE_COLUMN_ALIASES = [
  INVENTORY_HEADERS.parentPhone,
  "Veli Telefon",
  "Telefon Numarası",
  "Telefon No",
  "Telefon",
  "Tel",
  "Gsm",
  "Phone",
  "Mobile",
];

const PROGRAM_COLUMN_ALIASES = [
  INVENTORY_HEADERS.topic,
  "Program Türü",
  "Program Turu",
  "Program Tipi",
  "Program Adı",
  "Program",
  "Program Type",
  "Hizmet",
  "Paket",
];

export const normalizeHeader = (value: unknown) =>
  String(value ?? "")
    .replace(/\u00a0/g, " ")
    .replace(/\r?\n+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toLocaleLowerCase("tr-TR");

export const normalizePhone = (value: unknown) => String(value ?? "").replace(/\D/g, "");

const cleanText = (value: unknown) =>
  String(value ?? "")
    .replace(/\u00a0/g, " ")
    .replace(/\r?\n+/g, " ")
    .replace(/\s+/g, " ")
    .trim();

const excelSerialToDateLabel = (value: unknown): string => {
  if (value === null || value === undefined || value === "") {
    return "";
  }
  if (value instanceof Date && !Number.isNaN(value.valueOf())) {
    return value.toLocaleDateString("tr-TR");
  }
  if (typeof value === "number" && Number.isFinite(value)) {
    const parsed = XLSX.SSF.parse_date_code(value);
    if (!parsed) {
      return String(value);
    }
    const date = new Date(Date.UTC(parsed.y, parsed.m - 1, parsed.d, parsed.H || 0, parsed.M || 0, parsed.S || 0));
    return date.toLocaleString("tr-TR");
  }
  return cleanText(value);
};

export const mapProgramType = (topic: string): string => {
  const normalized = topic.toLocaleLowerCase("tr-TR");
  if (normalized.includes("lisans")) {
    return "Yurt Disi Egitim Danismanligi";
  }
  if (normalized.includes("hazırlık") || normalized.includes("hazirlik") || normalized.includes("akademik")) {
    return "IC Uluslararasi Akademik Hazirlik";
  }
  if (normalized.includes("hnd") || normalized.includes("btec")) {
    return "Pearson BTEC HND";
  }
  if (normalized.includes("summer")) {
    return "Summer Accelerator";
  }
  if (
    normalized.includes("career accelerator") ||
    normalized === "ca" ||
    normalized.startsWith("ca ") ||
    normalized.startsWith("ca(")
  ) {
    return "Career Accelerator";
  }
  if (normalized.includes("accelerator")) {
    return "Summer Accelerator";
  }
  if (normalized.includes("bambu") || normalized.includes("kariyer")) {
    return "Bambu Kariyer Sistemi";
  }
  return "Yurt Disi Egitim Danismanligi";
};

export const resolveProgramType = (value: string): string => {
  const cleaned = cleanText(value);
  if (!cleaned) {
    return "Yurt Disi Egitim Danismanligi";
  }
  const normalized = cleaned.toLocaleLowerCase("tr-TR");
  const exact = PROGRAMS.find((program) => program.toLocaleLowerCase("tr-TR") === normalized);
  if (exact) {
    return exact;
  }
  const partial = PROGRAMS.find((program) => {
    const label = program.toLocaleLowerCase("tr-TR");
    return normalized.includes(label) || label.includes(normalized);
  });
  if (partial) {
    return partial;
  }
  return mapProgramType(cleaned);
};

export const nextPlaceholderPhone = (used: Set<string>): string => {
  for (let offset = 0; offset < 100000; offset += 1) {
    const suffix = String(1000000 + used.size + offset).slice(-7);
    const phone = `555${suffix}`;
    if (!used.has(phone)) {
      return phone;
    }
  }
  throw new Error("Geçici telefon üretilemedi.");
};

const findHeaderColumn = (headerIndex: Map<string, number>, aliases: string[]) => {
  for (const alias of aliases) {
    const columnIndex = headerIndex.get(normalizeHeader(alias));
    if (columnIndex !== undefined) {
      return columnIndex;
    }
  }
  return undefined;
};

const findNameColumn = (headerIndex: Map<string, number>) => {
  const exact = findHeaderColumn(headerIndex, NAME_COLUMN_ALIASES);
  if (exact !== undefined) {
    return exact;
  }
  for (const [key, columnIndex] of headerIndex) {
    if (key.includes("veli")) {
      continue;
    }
    if (
      key.includes("ad soyad")
      || key.includes("adı-soyad")
      || key.includes("adi-soyad")
      || (key.includes("öğrenci") && (key.includes("ad") || key.includes("isim")))
    ) {
      return columnIndex;
    }
  }
  return undefined;
};

const findProgramColumn = (headerIndex: Map<string, number>) => {
  const exact = findHeaderColumn(headerIndex, PROGRAM_COLUMN_ALIASES);
  if (exact !== undefined) {
    return exact;
  }
  for (const [key, columnIndex] of headerIndex) {
    if (key.includes("program")) {
      return columnIndex;
    }
  }
  return undefined;
};

const cellAt = (row: unknown[], columnIndex: number | undefined) => {
  if (columnIndex === undefined) {
    return "";
  }
  return row[columnIndex];
};

export interface InventoryFieldValues {
  topic?: string;
  studentName: string;
  schoolClass?: string;
  department?: string;
  birthDate?: string;
  gender?: string;
  parentName?: string;
  parentPhone: string;
  parentEmail?: string;
  parentJobs?: string;
  parentAbroadView?: string;
  gpa?: string;
  academicRank?: string;
  examScores?: string;
  strongestArea?: string;
  weakestArea?: string;
  yksTarget?: string;
  abroadReason?: string;
  abroadMajor?: string;
  majorClarity?: string;
  countryPrefs?: string;
  countryWhy?: string;
  plannedProcess?: string;
  careerSupport?: string;
  longTermCareer?: string;
  yearlyBudget?: string;
  scholarshipNeed?: string;
  fundingPlan?: string;
  systemKnowledge?: string;
  knownSystems?: string;
  previousAdvisor?: string;
  previousApplication?: string;
  projects?: string;
  contests?: string;
  certificates?: string;
  socialActivities?: string;
  sports?: string;
  arts?: string;
  discipline?: string;
  responsibility?: string;
  readyAbroad?: string;
  abroadExperience?: string;
  cultureAdapt?: string;
  interviewNotes?: string;
  stage?: Stage;
  source?: string;
  programType?: string;
}

const FIELD_LABELS: Array<[keyof InventoryFieldValues, string]> = [
  ["topic", "Form konusu"],
  ["department", "Bölüm"],
  ["birthDate", "Doğum tarihi"],
  ["gender", "Cinsiyet"],
  ["parentJobs", "Veli meslekleri"],
  ["parentAbroadView", "Velinin yurtdışı bakış açısı"],
  ["gpa", "Akademik ortalama"],
  ["academicRank", "Akademik derece"],
  ["examScores", "Sınav sonuçları"],
  ["strongestArea", "Güçlü alan"],
  ["weakestArea", "Zorlanılan alan"],
  ["yksTarget", "YKS hedefi"],
  ["abroadReason", "Yurtdışı gerekçe"],
  ["abroadMajor", "Yurtdışı bölüm hedefi"],
  ["majorClarity", "Bölüm hedefi netliği"],
  ["countryPrefs", "Ülke tercihleri"],
  ["countryWhy", "Ülke tercih gerekçesi"],
  ["plannedProcess", "Planlanan akademik süreç"],
  ["careerSupport", "Mesleki hedef / destek ihtiyacı"],
  ["longTermCareer", "Uzun vadeli kariyer"],
  ["yearlyBudget", "Yıllık bütçe"],
  ["scholarshipNeed", "Burs ihtiyacı"],
  ["fundingPlan", "Masraf planı"],
  ["systemKnowledge", "Sistem bilgisi"],
  ["knownSystems", "Bilinen sistemler"],
  ["previousAdvisor", "Önceki danışman görüşmesi"],
  ["previousApplication", "Önceki üniversite başvurusu"],
  ["projects", "Projeler / araştırmalar"],
  ["contests", "Yarışmalar"],
  ["certificates", "Sertifikalar"],
  ["socialActivities", "Sosyal faaliyetler"],
  ["sports", "Sportif faaliyetler"],
  ["arts", "Sanatsal faaliyetler"],
  ["discipline", "Disiplin seviyesi"],
  ["responsibility", "Sorumluluk düzeyi"],
  ["readyAbroad", "Tek başına yaşamaya hazır mı"],
  ["abroadExperience", "Yurt dışı deneyimi"],
  ["cultureAdapt", "Kültürel uyum"],
  ["interviewNotes", "Görüşme notları"],
];

export const buildLeadFromInventoryFields = (fields: InventoryFieldValues): CreateLeadInput => {
  const fullName = cleanText(fields.studentName);
  const phone = cleanText(fields.parentPhone);
  const schoolClass = cleanText(fields.schoolClass);
  const department = cleanText(fields.department);
  const topic = cleanText(fields.topic);
  const noteLines = ["[Kuluçka Öğrenci Kayıt Bilgi Envanteri]"];

  for (const [key, label] of FIELD_LABELS) {
    const value = cleanText(fields[key]);
    if (!value) continue;
    noteLines.push(`${label}: ${value}`);
  }

  return {
    fullName,
    phone,
    email: cleanText(fields.parentEmail),
    parentName: cleanText(fields.parentName),
    studentLevel: [schoolClass, department].filter(Boolean).join(" | "),
    targetCountry: cleanText(fields.countryPrefs),
    programType: fields.programType || mapProgramType(topic),
    stage: fields.stage || "Kesfet",
    source: fields.source || "Envanter Formu",
    notes: noteLines.join("\n"),
  };
};

const buildHeaderIndex = (headerRow: unknown[]) => {
  const index = new Map<string, number>();
  headerRow.forEach((cell, columnIndex) => {
    const key = normalizeHeader(cell);
    if (key && !index.has(key)) {
      index.set(key, columnIndex);
    }
  });
  return index;
};

const getCell = (row: unknown[], headerIndex: Map<string, number>, headerLabel: string) => {
  const columnIndex = headerIndex.get(normalizeHeader(headerLabel));
  if (columnIndex === undefined) {
    return "";
  }
  return row[columnIndex];
};

export interface ParsedInventoryLead {
  lead: CreateLeadInput;
  phoneKey: string;
  emailKey: string;
  placeholderPhone?: boolean;
}

export interface InventoryParseResult {
  sheetName: string;
  totalRows: number;
  leads: ParsedInventoryLead[];
  invalidCount: number;
  missingRequiredHeaders: string[];
}

export const parseInventoryWorkbook = (buffer: ArrayBuffer, preferredSheetName?: string): InventoryParseResult => {
  const workbook = XLSX.read(buffer, { type: "array", cellDates: true });
  const sheetName =
    preferredSheetName && workbook.SheetNames.includes(preferredSheetName)
      ? preferredSheetName
      : workbook.SheetNames.find((name) => normalizeHeader(name).includes("form")) ||
        workbook.SheetNames[0];

  if (!sheetName) {
    throw new Error("Excel dosyasında sayfa bulunamadı.");
  }

  const sheet = workbook.Sheets[sheetName];
  const matrix = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
    header: 1,
    defval: "",
    raw: true,
  });

  if (matrix.length < 1) {
    return {
      sheetName,
      totalRows: 0,
      leads: [],
      invalidCount: 0,
      missingRequiredHeaders: [],
    };
  }

  let headerRowIndex = -1;
  let headerIndex = new Map<string, number>();
  let nameCol: number | undefined;
  let phoneCol: number | undefined;
  let programCol: number | undefined;
  for (let rowIndex = 0; rowIndex < Math.min(8, matrix.length); rowIndex += 1) {
    const candidate = buildHeaderIndex(matrix[rowIndex] || []);
    const foundName = findNameColumn(candidate);
    if (foundName === undefined) {
      continue;
    }
    headerRowIndex = rowIndex;
    headerIndex = candidate;
    nameCol = foundName;
    phoneCol = findHeaderColumn(candidate, PHONE_COLUMN_ALIASES);
    programCol = findProgramColumn(candidate);
    break;
  }

  if (nameCol === undefined) {
    return {
      sheetName,
      totalRows: Math.max(0, matrix.length - 1),
      leads: [],
      invalidCount: Math.max(0, matrix.length - 1),
      missingRequiredHeaders: ["İsim / Ad Soyad"],
    };
  }

  const inventoryShape =
    headerIndex.has(normalizeHeader(INVENTORY_HEADERS.studentName))
    && headerIndex.has(normalizeHeader(INVENTORY_HEADERS.parentPhone));

  const leads: ParsedInventoryLead[] = [];
  let invalidCount = 0;
  const dataStart = headerRowIndex + 1;

  for (let rowIndex = dataStart; rowIndex < matrix.length; rowIndex += 1) {
    const row = matrix[rowIndex] || [];
    const fullName = cleanText(cellAt(row, nameCol));
    const phone = cleanText(cellAt(row, phoneCol));
    const phoneKey = normalizePhone(phone);
    const programRaw = cleanText(cellAt(row, programCol));

    if (!fullName) {
      invalidCount += 1;
      continue;
    }

    const placeholderPhone = phoneKey.length < 7;
    if (inventoryShape && !placeholderPhone) {
      const schoolClass = cleanText(getCell(row, headerIndex, INVENTORY_HEADERS.schoolClass));
      const department = cleanText(getCell(row, headerIndex, INVENTORY_HEADERS.department));
      const topic = cleanText(getCell(row, headerIndex, INVENTORY_HEADERS.topic));
      const parentName = cleanText(getCell(row, headerIndex, INVENTORY_HEADERS.parentName));
      const email = cleanText(getCell(row, headerIndex, INVENTORY_HEADERS.parentEmail));
      const targetCountry = cleanText(getCell(row, headerIndex, INVENTORY_HEADERS.countryPrefs));
      const noteLines: string[] = ["[Kuluçka Öğrenci Kayıt Bilgi Envanteri]"];
      for (const [headerLabel, label] of NOTE_FIELDS) {
        let value = getCell(row, headerIndex, headerLabel);
        if (
          headerLabel === INVENTORY_HEADERS.timestamp
          || headerLabel === INVENTORY_HEADERS.birthDate
        ) {
          value = excelSerialToDateLabel(value);
        } else {
          value = cleanText(value);
        }
        if (!value) {
          continue;
        }
        noteLines.push(`${label}: ${value}`);
      }
      leads.push({
        phoneKey,
        emailKey: email.toLocaleLowerCase("tr-TR"),
        lead: {
          fullName,
          phone,
          email,
          parentName,
          studentLevel: [schoolClass, department].filter(Boolean).join(" | "),
          targetCountry,
          programType: resolveProgramType(topic || programRaw),
          stage: "Kesfet" as Stage,
          source: "Envanter Formu",
          notes: noteLines.join("\n"),
        },
      });
      continue;
    }

    const noteLines = ["[Toplu aktarım]"];
    if (programRaw) {
      noteLines.push(`Program (dosya): ${programRaw}`);
    }
    if (placeholderPhone) {
      noteLines.push("Telefon geçici atandı; öğretmen gerçek numarayı girecek.");
    }
    leads.push({
      phoneKey,
      emailKey: "",
      placeholderPhone,
      lead: {
        fullName,
        phone: placeholderPhone ? "" : phone,
        email: "",
        parentName: "",
        studentLevel: "",
        targetCountry: "",
        programType: resolveProgramType(programRaw),
        stage: "Kesfet" as Stage,
        source: "Toplu Aktarim",
        notes: noteLines.join("\n"),
      },
    });
  }

  return {
    sheetName,
    totalRows: Math.max(0, matrix.length - dataStart),
    leads,
    invalidCount,
    missingRequiredHeaders: [],
  };
};

export const base64ToArrayBuffer = (base64: string) => {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return bytes.buffer;
};
