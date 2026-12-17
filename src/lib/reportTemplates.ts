import type {
  ChecklistItem,
  CommunicationLog,
  DashboardStats,
  FinanceReportMode,
  Lead,
  PaymentInstallment,
  ReportSettings,
  ScholarshipRecord,
  Task,
} from "../types/crm";
import { formatMoney, formatMoneyWithTry, toTry, type ExchangeRates } from "./money";
import { EMPTY_EXCHANGE_RATES } from "./exchangeRates";

/** Tüm PDF’lerde varsayılan ortak giriş metni (Ayarlar’dan değiştirilmedikçe). */
export const DEFAULT_REPORT_INTRO_TEMPLATE =
  "Bu belge, Kuluçka Kariyer Hızlandırma Merkezi süreç standartlarına uygun olarak hazırlanmıştır. Bilgiler güncel kayıtlar üzerinden derlenmiş olup, ilgili taraflarla şeffaf ve düzenli bilgilendirme amacıyla paylaşılır.";

export const DEFAULT_REPORT_FOOTER_NOTE =
  "Bu rapor Kuluçka Kariyer Hızlandırma Merkezi için otomatik oluşturulmuştur. Güncel kayıtlar CRM sistemi üzerinden takip edilir.";

export const DEFAULT_REPORT_SETTINGS: ReportSettings = {
  advisorName: "Kuluçka Danışman Ekibi",
  organizationName: "Kuluçka Kariyer Hızlandırma Merkezi",
  signatureNote: "Her Adımda Yanında! - Onay ve İmza Alanı",
  logoDataUrl: "",
  institutionTone: "Kurumsal",
  studentTerm: "Öğrenci",
  candidateTerm: "Aday",
  parentTerm: "Veli",
  advisorTerm: "Danışman",
  reportIntroTemplate: DEFAULT_REPORT_INTRO_TEMPLATE,
  parentReportIntro: "",
  financeReportIntro: "",
  managerReportIntro: "",
  reportFooterNote: DEFAULT_REPORT_FOOTER_NOTE,
};

const STAGE_LABELS: Record<string, string> = {
  Kesfet: "Keşfet",
  Hazirlan: "Hazırlan",
  "Uret ve Gelistir": "Üret ve Geliştir",
  "Basvur ve Yerles": "Başvur ve Yerleş",
};

const PROGRAM_LABELS: Record<string, string> = {
  "Bambu Kariyer Sistemi": "Bambu Kariyer Sistemi",
  "IC Uluslararasi Akademik Hazirlik": "IC Uluslararası Akademik Hazırlık",
  "Yurt Disi Egitim Danismanligi": "Yurt Dışı Eğitim Danışmanlığı",
  "Pearson BTEC HND": "Pearson BTEC HND",
  "Summer Accelerator": "Summer Accelerator",
  "Career Accelerator": "CA (Career Accelerator)",
};

const SCHOLARSHIP_STATUS_LABELS: Record<string, string> = {
  Degerlendirme: "Değerlendirme",
  Onaylandi: "Onaylandı",
  Reddedildi: "Reddedildi",
};

export const escapeHtml = (value: unknown) =>
  String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");

export const formatReportDate = (value: unknown) => {
  const normalized = String(value ?? "").trim();
  if (!normalized) {
    return "-";
  }

  const parsed = new Date(normalized);
  if (Number.isNaN(parsed.valueOf())) {
    return normalized;
  }

  return parsed.toLocaleString("tr-TR", {
    dateStyle: "short",
    timeStyle: "short",
  });
};

export const formatReportCurrency = (value: unknown, currency: "TRY" | "USD" | "EUR" | "GBP" = "TRY") => {
  const normalized = Number(value);
  if (!Number.isFinite(normalized)) {
    return formatMoney(0, currency);
  }
  return formatMoney(normalized, currency);
};

export const formatReportPercent = (value: unknown) => {
  const normalized = Number(value);
  if (!Number.isFinite(normalized)) {
    return "%0";
  }

  return `%${normalized.toLocaleString("tr-TR", { maximumFractionDigits: 1 })}`;
};

export const formatReportMonthKey = (monthKey: string) => {
  const [year, month] = String(monthKey || "").split("-");
  if (!year || !month) {
    return monthKey || "-";
  }

  const date = new Date(Number(year), Number(month) - 1, 1);
  if (Number.isNaN(date.valueOf())) {
    return monthKey;
  }

  return date.toLocaleDateString("tr-TR", { month: "long", year: "numeric" });
};

const roundRate = (value: number) => Math.max(0, Math.min(100, Math.round(value)));

const getStageLabel = (stage: string) => STAGE_LABELS[stage] ?? stage;
const getProgramLabel = (program: string) => PROGRAM_LABELS[program] ?? program;

const resolveReportIntro = (override: string | undefined, branding: ReportSettings) => {
  const custom = String(override ?? "").trim();
  if (custom) {
    return custom;
  }
  return (
    String(branding.reportIntroTemplate ?? "").trim() || DEFAULT_REPORT_INTRO_TEMPLATE
  );
};

const renderIntro = (override: string | undefined, branding: ReportSettings) => {
  const intro = resolveReportIntro(override, branding);
  return intro ? `<p class="intro">${escapeHtml(intro)}</p>` : "";
};

const sharedReportCss = `
  @page { margin: 18mm 14mm; }
  body { font-family: Arial, Helvetica, sans-serif; color: #0f172a; }
  h1 { font-size: 24px; margin: 0; color: #1a1a33; }
  h2 { font-size: 16px; margin: 0 0 8px; color: #28287a; }
  p { margin: 4px 0; line-height: 1.45; }
  .muted { color: #475569; font-size: 12px; }
  .intro { margin-top: 10px; color: #334155; font-size: 13px; }
  .report-head { display: flex; justify-content: space-between; align-items: flex-start; gap: 18px; padding-bottom: 12px; border-bottom: 3px solid #f05a22; }
  .brand { display: flex; align-items: center; gap: 12px; }
  .brand img { width: 64px; height: 64px; object-fit: contain; }
  .logo-fallback {
    width: 64px;
    height: 64px;
    border-radius: 14px;
    display: grid;
    place-items: center;
    font-weight: 700;
    background: #28287a;
    color: #ffffff;
    font-size: 22px;
  }
  .brand-meta { text-align: right; }
  .brand-meta p { margin: 2px 0; font-size: 12px; color: #334155; }
  .section { margin-top: 16px; border: 1px solid #d9dbe9; border-radius: 12px; padding: 12px; background: #ffffff; }
  .grid, .summary-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; }
  .summary-grid.four { grid-template-columns: repeat(4, minmax(0, 1fr)); }
  .stat { border: 1px solid #e2e8f0; border-radius: 8px; padding: 8px; background: #f8fafc; }
  .stat span { color: #64748b; font-size: 12px; }
  .stat strong { display: block; margin-top: 6px; font-size: 18px; color: #1a1a33; }
  .chip { display: inline-block; border-radius: 999px; padding: 2px 8px; background: #fff4ee; color: #c2410c; font-size: 11px; margin-left: 6px; }
  table { width: 100%; border-collapse: collapse; margin-top: 8px; font-size: 12px; }
  th, td { border-bottom: 1px solid #e5e7eb; text-align: left; padding: 7px 6px; vertical-align: top; }
  th { background: #f1f5f9; color: #334155; }
  .signature-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 16px; margin-top: 8px; }
  .signature-box { border: 1px dashed #cbd5e1; border-radius: 8px; padding: 12px; min-height: 72px; }
  .signature-label { color: #64748b; font-size: 12px; }
  .signature-line { border-top: 1px solid #475569; margin: 28px 0 6px; }
  .trend-row {
    display: grid;
    grid-template-columns: minmax(130px, 190px) 1fr minmax(80px, 130px);
    gap: 8px;
    align-items: center;
    margin: 6px 0;
  }
  .bar-track {
    width: 100%;
    height: 12px;
    border-radius: 999px;
    background: #e2e8f0;
    overflow: hidden;
  }
  .bar { height: 100%; border-radius: 999px; }
  .bar.placement { background: #28287a; }
  .bar.collection { background: #0f766e; }
  .footer { margin-top: 18px; font-size: 11px; color: #64748b; border-top: 1px solid #e2e8f0; padding-top: 10px; }
`;

const renderBrandHeader = (title: string, branding: ReportSettings) => `
  <header class="report-head">
    <div class="brand">
      ${
        branding.logoDataUrl
          ? `<img src="${branding.logoDataUrl}" alt="Kurum Logosu" />`
          : `<div class="logo-fallback">K</div>`
      }
      <div>
        <h1>${escapeHtml(title)}</h1>
        <p class="muted">Oluşturulma: ${escapeHtml(formatReportDate(new Date().toISOString()))}</p>
      </div>
    </div>
    <div class="brand-meta">
      <p><strong>Kurum:</strong> ${escapeHtml(branding.organizationName)}</p>
      <p><strong>${escapeHtml(branding.advisorTerm || "Danışman")}:</strong> ${escapeHtml(branding.advisorName)}</p>
      <p><strong>Dil:</strong> ${escapeHtml(branding.institutionTone)}</p>
    </div>
  </header>
`;

const renderSignatureSection = (branding: ReportSettings, parentLabel: string) => `
  <section class="section">
    <h2>Onay ve İmza</h2>
    <p class="muted">${escapeHtml(branding.signatureNote || "Onay ve imza alanı")}</p>
    <div class="signature-grid">
      <div class="signature-box">
        <span class="signature-label">${escapeHtml(branding.advisorTerm || "Danışman")} İmzası</span>
        <div class="signature-line"></div>
        <p><strong>${escapeHtml(branding.advisorName)}</strong></p>
      </div>
      <div class="signature-box">
        <span class="signature-label">${escapeHtml(parentLabel)} İmzası</span>
        <div class="signature-line"></div>
        <p><strong>Ad Soyad / İmza</strong></p>
      </div>
    </div>
  </section>
`;

const renderFooter = (branding: ReportSettings) => `
  <p class="footer">
    ${escapeHtml(
      String(branding.reportFooterNote ?? "").trim() || DEFAULT_REPORT_FOOTER_NOTE,
    )}
  </p>
`;

const wrapReportHtml = (input: {
  title: string;
  branding: ReportSettings;
  introOverride?: string;
  body: string;
  includeSignature?: boolean;
  signatureLabel?: string;
  extraCss?: string;
}) => `<!doctype html>
<html lang="tr">
  <head>
    <meta charset="UTF-8" />
    <title>${escapeHtml(input.title)}</title>
    <style>${sharedReportCss}${input.extraCss || ""}</style>
  </head>
  <body>
    ${renderBrandHeader(input.title, input.branding)}
    ${renderIntro(input.introOverride, input.branding)}
    ${input.body}
    ${
      input.includeSignature
        ? renderSignatureSection(
            input.branding,
            input.signatureLabel || input.branding.parentTerm || "Veli",
          )
        : ""
    }
    ${renderFooter(input.branding)}
  </body>
</html>`;

export const buildParentReportHtml = (input: {
  lead: Lead;
  tasks: Task[];
  checklistItems: ChecklistItem[];
  latestCommunication: CommunicationLog | null;
  branding: ReportSettings;
}) => {
  const { lead, tasks, checklistItems, latestCommunication, branding } = input;
  const studentTerm = branding.studentTerm || "Öğrenci";
  const parentTerm = branding.parentTerm || "Veli";
  const pendingTasks = tasks.filter((task) => !task.isDone).length;
  const completedTasks = tasks.filter((task) => task.isDone).length;
  const pendingChecklist = checklistItems.filter((item) => !item.isDone).length;
  const completedChecklist = checklistItems.filter((item) => item.isDone).length;
  return wrapReportHtml({
    title: `${parentTerm} İlerleme Raporu`,
    branding,
    introOverride: branding.parentReportIntro,
    includeSignature: true,
    signatureLabel: parentTerm,
    body: `
    <section class="section">
      <h2>${escapeHtml(studentTerm)} Bilgileri</h2>
      <p><strong>Ad Soyad:</strong> ${escapeHtml(lead.fullName)}</p>
      <p><strong>Telefon:</strong> ${escapeHtml(lead.phone || "-")}</p>
      <p><strong>E-posta:</strong> ${escapeHtml(lead.email || "-")}</p>
      <p><strong>${escapeHtml(parentTerm)}:</strong> ${escapeHtml(lead.parentName || "-")}</p>
      <p><strong>Seviye:</strong> ${escapeHtml(lead.studentLevel || "-")}</p>
      <p><strong>Program:</strong> ${escapeHtml(getProgramLabel(lead.programType || "-"))}</p>
      <p><strong>Güncel Aşama:</strong> ${escapeHtml(getStageLabel(lead.stage))}</p>
      <p><strong>Hedef Ülke:</strong> ${escapeHtml(lead.targetCountry || "-")}</p>
    </section>

    <section class="section">
      <h2>Süreç Özeti</h2>
      <div class="grid">
        <div class="stat"><span>Bekleyen Görev</span><strong>${pendingTasks}</strong></div>
        <div class="stat"><span>Tamamlanan Görev</span><strong>${completedTasks}</strong></div>
        <div class="stat"><span>Bekleyen Checklist</span><strong>${pendingChecklist}</strong></div>
        <div class="stat"><span>Tamamlanan Checklist</span><strong>${completedChecklist}</strong></div>
      </div>
    </section>

    <section class="section">
      <h2>Son İletişim ve Takip</h2>
      <p><strong>Son Görüşme:</strong> ${escapeHtml(
        latestCommunication
          ? `${latestCommunication.channel} (${latestCommunication.direction}) - ${latestCommunication.summary}`
          : "-",
      )}</p>
      <p><strong>Görüşme Tarihi:</strong> ${escapeHtml(
        formatReportDate(latestCommunication?.happenedAt ?? ""),
      )}</p>
      <p><strong>Sonraki Takip:</strong> ${escapeHtml(
        formatReportDate(latestCommunication?.nextFollowUpDate ?? ""),
      )}</p>
    </section>`,
  });
};

type FinanceReportPayment = PaymentInstallment & { collectedAmount?: number };

const collectedOf = (item: FinanceReportPayment) =>
  item.collectedAmount != null ? item.collectedAmount : item.isPaid ? item.amount : 0;

const remainingOf = (item: FinanceReportPayment) => Math.max(0, item.amount - collectedOf(item));

export const buildFinanceReportHtml = (input: {
  lead: Lead;
  scholarship: ScholarshipRecord | null;
  payments: FinanceReportPayment[];
  branding: ReportSettings;
  mode?: FinanceReportMode;
  rates?: ExchangeRates;
}) => {
  const { lead, scholarship, payments, branding, mode = "parent" } = input;
  const rates = input.rates || EMPTY_EXCHANGE_RATES;
  const parentTerm = branding.parentTerm || "Veli";
  const isInternal = mode === "internal";
  const title = isInternal ? "Finans Özeti (İç Kullanım)" : "Finans Özeti";

  const totalPlanned = payments.reduce((sum, item) => sum + toTry(item.amount, item.currency, rates), 0);
  const totalPaid = payments.reduce(
    (sum, item) => sum + toTry(collectedOf(item), item.currency, rates),
    0,
  );
  const totalPending = payments.reduce(
    (sum, item) => sum + toTry(remainingOf(item), item.currency, rates),
    0,
  );
  const overdueAmount = payments
    .filter((item) => {
      if (remainingOf(item) <= 0.009 || !item.dueDate) return false;
      const due = new Date(item.dueDate).getTime();
      return !Number.isNaN(due) && due < Date.now();
    })
    .reduce((sum, item) => sum + toTry(remainingOf(item), item.currency, rates), 0);

  const scholarshipBlock = scholarship
    ? `
      <p><strong>Burs Durumu:</strong> ${escapeHtml(
        SCHOLARSHIP_STATUS_LABELS[scholarship.status] ?? scholarship.status,
      )}</p>
      <p><strong>Burs Tipi:</strong> ${escapeHtml(scholarship.scholarshipType)}</p>
      <p><strong>Burs Oranı:</strong> %${escapeHtml(scholarship.scholarshipPercent)}</p>
      <p><strong>Burs Tutarı:</strong> ${escapeHtml(
        formatMoneyWithTry(scholarship.scholarshipAmount, scholarship.currency || "TRY", rates),
      )}</p>
      ${
        isInternal && scholarship.notes
          ? `<p><strong>Burs Notu:</strong> ${escapeHtml(scholarship.notes)}</p>`
          : ""
      }
    `
    : `<p>Burs kaydı bulunmuyor.</p>`;

  const paymentRows = payments
    .map((payment) => {
      const collected = collectedOf(payment);
      const status =
        collected <= 0.009 ? "Bekliyor" : collected + 0.009 >= payment.amount ? "Ödendi" : "Kısmi";
      return `
        <tr>
          <td>${escapeHtml(payment.title)}</td>
          <td>${escapeHtml(formatMoneyWithTry(payment.amount, payment.currency, rates))}</td>
          <td>${escapeHtml(formatReportDate(payment.dueDate))}</td>
          <td>${escapeHtml(status)}</td>
          <td>${escapeHtml(formatReportDate(payment.paidAt))}</td>
        </tr>
      `;
    })
    .join("");

  return wrapReportHtml({
    title,
    branding,
    introOverride: branding.financeReportIntro,
    includeSignature: true,
    signatureLabel: parentTerm,
    body: `
    <section class="section">
      <h2>${escapeHtml(branding.studentTerm || "Öğrenci")} ve Program Bilgisi</h2>
      <p><strong>Ad Soyad:</strong> ${escapeHtml(lead.fullName)}</p>
      ${isInternal ? `<p><strong>Telefon:</strong> ${escapeHtml(lead.phone || "-")}</p>` : ""}
      <p><strong>Program:</strong> ${escapeHtml(getProgramLabel(lead.programType || "-"))}</p>
      <p><strong>Güncel Aşama:</strong> ${escapeHtml(getStageLabel(lead.stage))}</p>
    </section>

    <section class="section">
      <h2>Burs Özeti</h2>
      ${scholarshipBlock}
    </section>

    <section class="section">
      <h2>Ödeme Özeti</h2>
      <div class="summary-grid">
        <div class="stat"><span>Planlanan Toplam</span><strong>${escapeHtml(
          formatReportCurrency(totalPlanned),
        )}</strong></div>
        <div class="stat"><span>Tahsil Edilen</span><strong>${escapeHtml(
          formatReportCurrency(totalPaid),
        )}</strong></div>
        <div class="stat"><span>Bekleyen</span><strong>${escapeHtml(
          formatReportCurrency(totalPending),
        )}</strong></div>
        <div class="stat"><span>Gecikmiş</span><strong>${escapeHtml(
          formatReportCurrency(overdueAmount),
        )}</strong></div>
      </div>
    </section>

    <section class="section">
      <h2>Taksit Detayı</h2>
      ${
        payments.length === 0
          ? `<p>Bu aday için taksit kaydı bulunmuyor.</p>`
          : `<table>
              <thead>
                <tr>
                  <th>Taksit</th>
                  <th>Tutar</th>
                  <th>Son Ödeme Tarihi</th>
                  <th>Durum</th>
                  <th>Ödeme Tarihi</th>
                </tr>
              </thead>
              <tbody>
                ${paymentRows}
              </tbody>
            </table>`
      }
    </section>`,
  });
};

export const buildManagerSummaryReportHtml = (input: {
  stats: DashboardStats;
  branding: ReportSettings;
  comms?: {
    communications: number;
    appointments: number;
    overdueFollowUps: number;
  };
}) => {
  const { stats, branding, comms } = input;

  const conversionRows = (stats.pipelineConversions ?? [])
    .map(
      (step) => `
      <tr>
        <td>${escapeHtml(getStageLabel(step.fromStage))}</td>
        <td>${escapeHtml(getStageLabel(step.toStage))}</td>
        <td>${escapeHtml(step.fromCount ?? 0)}</td>
        <td>${escapeHtml(step.toCount ?? 0)}</td>
        <td>${escapeHtml(formatReportPercent(step.conversionRate ?? 0))}</td>
      </tr>
    `,
    )
    .join("");

  const trends = stats.monthlyTrends ?? [];
  const maxPlacement = Math.max(1, ...trends.map((point) => Number(point.placementCount ?? 0)));
  const maxCollection = Math.max(1, ...trends.map((point) => Number(point.collectionAmount ?? 0)));

  const placementTrendRows = trends
    .map((point) => {
      const width = roundRate((Number(point.placementCount ?? 0) / maxPlacement) * 100);
      return `
      <div class="trend-row">
        <span>${escapeHtml(formatReportMonthKey(point.monthKey))}</span>
        <div class="bar-track"><div class="bar placement" style="width: ${width}%"></div></div>
        <strong>${escapeHtml(point.placementCount ?? 0)}</strong>
      </div>
    `;
    })
    .join("");

  const collectionTrendRows = trends
    .map((point) => {
      const width = roundRate((Number(point.collectionAmount ?? 0) / maxCollection) * 100);
      return `
      <div class="trend-row">
        <span>${escapeHtml(formatReportMonthKey(point.monthKey))}</span>
        <div class="bar-track"><div class="bar collection" style="width: ${width}%"></div></div>
        <strong>${escapeHtml(formatReportCurrency(point.collectionAmount ?? 0))}</strong>
      </div>
    `;
    })
    .join("");

  const trendTableRows = trends
    .map(
      (point) => `
      <tr>
        <td>${escapeHtml(formatReportMonthKey(point.monthKey))}</td>
        <td>${escapeHtml(point.placementCount ?? 0)}</td>
        <td>${escapeHtml(formatReportCurrency(point.collectionAmount ?? 0))}</td>
      </tr>
    `,
    )
    .join("");

  return wrapReportHtml({
    title: "Yönetici Özet Raporu",
    branding,
    introOverride: branding.managerReportIntro,
    extraCss: `
      .summary-grid { grid-template-columns: repeat(4, minmax(0, 1fr)); }
    `,
    body: `
    <section class="section">
      <h2>Genel KPI Özeti</h2>
      <div class="summary-grid">
        <div class="stat"><span>Toplam Aday</span><strong>${escapeHtml(stats.totalLeads ?? 0)}</strong></div>
        <div class="stat"><span>Yerleşen Öğrenci</span><strong>${escapeHtml(stats.placements ?? 0)}</strong></div>
        <div class="stat"><span>Yerleşim Oranı</span><strong>${escapeHtml(
          formatReportPercent(stats.placementRate ?? 0),
        )}</strong></div>
        <div class="stat"><span>Aktif Süreç</span><strong>${escapeHtml(stats.activeLeads ?? 0)}</strong></div>
        <div class="stat"><span>Bekleyen Görev</span><strong>${escapeHtml(stats.pendingTasks ?? 0)}</strong></div>
        <div class="stat"><span>Bekleyen Checklist</span><strong>${escapeHtml(
          stats.pendingChecklistItems ?? 0,
        )}</strong></div>
        <div class="stat"><span>Bekleyen Taksit</span><strong>${escapeHtml(
          stats.pendingPayments ?? 0,
        )}</strong></div>
        <div class="stat"><span>Gecikmiş Taksit</span><strong>${escapeHtml(
          stats.overduePayments ?? 0,
        )}</strong></div>
        <div class="stat"><span>İletişim kaydı</span><strong>${escapeHtml(comms?.communications ?? 0)}</strong></div>
        <div class="stat"><span>Randevu</span><strong>${escapeHtml(comms?.appointments ?? 0)}</strong></div>
        <div class="stat"><span>Geciken takip</span><strong>${escapeHtml(comms?.overdueFollowUps ?? 0)}</strong></div>
      </div>
    </section>

    <section class="section">
      <h2>Aşama Dönüşüm Oranları</h2>
      ${
        conversionRows
          ? `<table>
              <thead>
                <tr>
                  <th>Başlangıç Aşaması</th>
                  <th>Hedef Aşama</th>
                  <th>Başlangıç Sayısı</th>
                  <th>Hedef Sayısı</th>
                  <th>Dönüşüm</th>
                </tr>
              </thead>
              <tbody>
                ${conversionRows}
              </tbody>
            </table>`
          : "<p>Henüz dönüşüm hesaplanacak veri bulunmuyor.</p>"
      }
    </section>

    <section class="section">
      <h2>Aylık Yerleşim Trendi (Son 12 Ay)</h2>
      ${placementTrendRows || "<p>Trend verisi bulunmuyor.</p>"}
    </section>

    <section class="section">
      <h2>Aylık Tahsilat Trendi (Son 12 Ay)</h2>
      ${collectionTrendRows || "<p>Trend verisi bulunmuyor.</p>"}
    </section>

    <section class="section">
      <h2>Trend Detay Tablosu</h2>
      ${
        trendTableRows
          ? `<table>
              <thead>
                <tr>
                  <th>Ay</th>
                  <th>Yerleşim</th>
                  <th>Tahsilat</th>
                </tr>
              </thead>
              <tbody>
                ${trendTableRows}
              </tbody>
            </table>`
          : "<p>Detay tablo verisi bulunmuyor.</p>"
      }
    </section>`,
  });
};

export const buildBrandedTableReportHtml = (input: {
  title: string;
  subtitle?: string;
  headers: string[];
  rows: string[][];
  branding: ReportSettings;
}) => {
  const headerHtml = input.headers.map((header) => `<th>${escapeHtml(header)}</th>`).join("");
  const bodyHtml = input.rows
    .map((row) => `<tr>${row.map((cell) => `<td>${escapeHtml(cell)}</td>`).join("")}</tr>`)
    .join("");

  return wrapReportHtml({
    title: input.title,
    branding: input.branding,
    body: `
    ${input.subtitle ? `<p class="muted">${escapeHtml(input.subtitle)}</p>` : ""}
    <section class="section">
      <h2>${escapeHtml(input.title)}</h2>
      <table>
        <thead><tr>${headerHtml}</tr></thead>
        <tbody>
          ${
            bodyHtml ||
            `<tr><td colspan="${input.headers.length}">Kayıt yok</td></tr>`
          }
        </tbody>
      </table>
    </section>`,
  });
};

export const resolveReportLogoDataUrl = async (configuredLogo: string): Promise<string> => {
  if (configuredLogo?.startsWith("data:")) {
    return configuredLogo;
  }

  try {
    const response = await fetch("./brand-logo.png");
    if (!response.ok) {
      return configuredLogo || "";
    }
    const blob = await response.blob();
    return await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ""));
      reader.onerror = () => reject(new Error("Logo okunamadı."));
      reader.readAsDataURL(blob);
    });
  } catch {
    return configuredLogo || "";
  }
};
