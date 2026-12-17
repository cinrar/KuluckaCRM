import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import type { AuthSession, CrmUser, Lead } from "../../types/crm";
import { LeadLookupBar } from "../../components/LeadLookupBar";
import { PaymentPlanForm } from "../../components/PaymentPlanForm";
import { CurrencyRateBar } from "../../components/CurrencyRateBar";
import { EMPTY_LEAD_LOOKUP, type LeadLookupState } from "../../lib/leadLookup";
import { downloadCsv, downloadWorkbook, type SpreadsheetCell } from "../../lib/exportSpreadsheet";
import { addMonthsToDateKey, buildPaymentAllocations, distributeAmountsWithFloors } from "../../lib/paymentPlan";
import { DATE_INPUT_MIN, todayDateKey, toDateKey } from "../../lib/calendarEvents";
import {
  FINANCE_CURRENCIES,
  formatMoney,
  normalizeCurrency,
  type ExchangeRates,
  type FinanceCurrency,
} from "../../lib/money";
import { asMoneyNumber, financeApi } from "./financeApi";
import { FinancePager } from "./components/FinancePager";
import { FinanceAuditSection } from "./components/FinanceAuditSection";
import { FinanceEmptyState, FinanceTableStatus } from "./components/FinanceEmptyState";
import { LeadFinanceHub } from "./components/LeadFinanceHub";
import {
  formatFinanceDate,
  formatReportCell,
  INSTALLMENT_STATUS_LABELS,
  POSTED_STATUS_LABELS,
  SALE_STATUS_LABELS,
} from "./formatDisplay";
import type {
  FinanceAccountRow,
  FinanceExpenseRow,
  FinanceInstallmentRow,
  FinanceLegacyRow,
  FinanceLookupRow,
  FinanceOpsSummary,
  FinancePageId,
  FinancePaymentRow,
  FinanceReportKey,
  FinanceReportsPayload,
  FinanceSaleRow,
  FinanceTransactionRow,
} from "./types";

export type FinanceWorkspaceProps = {
  page: FinancePageId;
  session: AuthSession;
  leads: Lead[];
  teachers: CrmUser[];
  rates: ExchangeRates;
  rateError: string;
  ratesLoading: boolean;
  onRefreshRates: () => void;
  working: boolean;
  setWorking: (value: boolean) => void;
  setError: (value: string) => void;
  setMessage: (value: string) => void;
  liveSyncKey?: number;
};

type FinancePageProps = FinanceWorkspaceProps & {
  dataEpoch: number;
  onMutated: () => void;
};

const ACCOUNT_TYPE_LABEL: Record<string, string> = {
  cash: "Kasa",
  bank: "Banka",
  pos: "POS",
  other: "Diğer",
};

const ENTRY_LABEL: Record<string, string> = {
  payment_in: "Tahsilat",
  expense_out: "Gider",
  refund_out: "İade",
  reversal: "İptal",
};

const SALE_EMPTY: Record<string, string> = {
  all: "Henüz satış kaydı bulunmuyor.",
  draft: "Taslak satış bulunamadı.",
  confirmed: "Onaylı satış bulunamadı.",
  cancelled: "İptal edilmiş satış bulunamadı.",
  trash: "Çöp kutusunda satış yok.",
};

const INSTALLMENT_EMPTY: Record<string, string> = {
  all: "Henüz taksit kaydı bulunmuyor.",
  pending: "Bekleyen taksit bulunamadı.",
  partial: "Kısmi ödenmiş taksit bulunamadı.",
  overdue: "Bu şubede gecikmiş taksit bulunamadı.",
  paid: "Ödenmiş taksit bulunamadı.",
};

async function runAction(
  working: boolean,
  setWorking: (value: boolean) => void,
  setError: (value: string) => void,
  setMessage: (value: string) => void,
  action: () => Promise<void>,
  ok: string,
) {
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
}

type SalePlanRow = {
  key: string;
  id?: number;
  title: string;
  dueDate: string;
  expectedAmount: number;
  collectedAmount: number;
};

type SalePaymentEdit = {
  id: number;
  paidAt: string;
  amount: number;
  notes: string;
};

function toDateTimeLocal(iso: string) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return "";
  }
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function toDateInput(iso: string) {
  return toDateTimeLocal(iso).slice(0, 10);
}

function dateInputToIso(value: string) {
  if (!value) {
    return "";
  }
  const parsed = new Date(value.length === 10 ? `${value}T12:00:00` : value);
  return Number.isNaN(parsed.getTime()) ? "" : parsed.toISOString();
}

export const FinanceWorkspace = (props: FinanceWorkspaceProps) => {
  const [dataEpoch, setDataEpoch] = useState(0);
  const onMutated = () => setDataEpoch((value) => value + 1);
  const combinedEpoch = dataEpoch + (props.liveSyncKey ?? 0);
  const pageProps: FinancePageProps = { ...props, dataEpoch: combinedEpoch, onMutated };
  return (
    <section className="finance-workspace">
      <CurrencyRateBar
        rates={props.rates}
        error={props.rateError}
        loading={props.ratesLoading}
        onRefresh={props.onRefreshRates}
      />
      {props.page === "financeDashboard" ? <DashboardPage {...pageProps} /> : null}
      {props.page === "financeSales" ? <SalesPage {...pageProps} /> : null}
      {props.page === "financeCollections" ? <CollectionsPage {...pageProps} /> : null}
      {props.page === "financeInstallments" ? <InstallmentsPage {...pageProps} /> : null}
      {props.page === "financeExpenses" ? <ExpensesPage {...pageProps} /> : null}
      {props.page === "financeLedger" ? <LedgerPage {...pageProps} /> : null}
      {props.page === "financeAccounts" ? <AccountsPage {...pageProps} /> : null}
      {props.page === "financeCustomers" ? <CustomersPage {...pageProps} /> : null}
      {props.page === "financeReports" ? <ReportsPage {...pageProps} /> : null}
      {props.page === "financeSettings" ? <SettingsPage {...pageProps} /> : null}
      {props.page === "financeLegacy" ? <LegacyPage {...pageProps} /> : null}
    </section>
  );
};

const FinancePeriodFilters = (props: {
  isAdmin: boolean;
  branches: Array<{ id: string; name: string }>;
  branchId: string;
  from: string;
  to: string;
  disabled?: boolean;
  onBranch: (value: string) => void;
  onFrom: (value: string) => void;
  onTo: (value: string) => void;
}) => (
  <div className="filter-row finance-report-row">
    {props.isAdmin ? (
      <label>
        Şube
        <select value={props.branchId} disabled={props.disabled} onChange={(event) => props.onBranch(event.target.value)}>
          <option value="">Tüm şubeler</option>
          {props.branches.map((branch) => (
            <option key={branch.id} value={branch.id}>{branch.name}</option>
          ))}
        </select>
      </label>
    ) : null}
    <label>
      Başlangıç
      <input type="date" value={props.from} disabled={props.disabled} onChange={(event) => props.onFrom(event.target.value)} />
    </label>
    <label>
      Bitiş
      <input type="date" value={props.to} disabled={props.disabled} onChange={(event) => props.onTo(event.target.value)} />
    </label>
  </div>
);

const DashboardPage = (props: FinancePageProps) => {
  const [summary, setSummary] = useState<FinanceOpsSummary | null>(null);
  const [branches, setBranches] = useState<Array<{ id: string; name: string }>>([]);
  const [branchId, setBranchId] = useState(props.session.role === "admin" ? "" : props.session.branchId || "");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [loading, setLoading] = useState(true);
  const isAdmin = props.session.role === "admin";
  useEffect(() => {
    if (isAdmin) {
      void financeApi.listBranches().then(setBranches).catch((err: Error) => props.setError(err.message));
    }
  }, [isAdmin]);
  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    const selected = isAdmin ? (branchId || null) : props.session.branchId;
    void financeApi.getOpsSummary(selected, from || null, to || null)
      .then((data) => {
        if (!cancelled) {
          setSummary(data);
        }
      })
      .catch((err: Error) => {
        if (!cancelled) {
          props.setError(err.message);
        }
      })
      .finally(() => {
        if (!cancelled) {
          setLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [branchId, from, isAdmin, props.dataEpoch, props.session.branchId, to]);
  const currencies = summary?.currencies || [];
  const accounts = summary?.accounts || [];
  return (
    <div className="content-grid">
      <article className="card">
        <h2>Finans özeti</h2>
        <FinancePeriodFilters
          isAdmin={isAdmin}
          branches={branches}
          branchId={branchId}
          from={from}
          to={to}
          disabled={loading}
          onBranch={setBranchId}
          onFrom={setFrom}
          onTo={setTo}
        />
        <p className="subtext">Net nakit = tahsilat − iade − gider. Değerler finans özetinden gelir.</p>
        {loading ? <p className="subtext">Yükleniyor…</p> : null}
      </article>
      {!loading && currencies.length === 0 ? (
        <article className="card">
          <FinanceEmptyState message="Bu tarih aralığında finans özeti bulunamadı." />
        </article>
      ) : null}
      {!loading ? currencies.map((row) => {
        const currency = normalizeCurrency(row.currency);
        return (
          <article key={currency} className="card">
            <h2>{currency} özet</h2>
            <div className="stats-grid">
              <div className="stat-card"><span>Net Satış</span><strong>{formatMoney(asMoneyNumber(row.net_amount), currency)}</strong></div>
              <div className="stat-card"><span>Tahsilat</span><strong>{formatMoney(asMoneyNumber(row.collected_amount), currency)}</strong></div>
              <div className="stat-card"><span>İade</span><strong>{formatMoney(asMoneyNumber(row.refunded_amount), currency)}</strong></div>
              <div className="stat-card"><span>Gider</span><strong>{formatMoney(asMoneyNumber(row.expense_amount), currency)}</strong></div>
              <div className="stat-card"><span>Net Nakit</span><strong>{formatMoney(asMoneyNumber(row.net_cash_amount), currency)}</strong></div>
              <div className="stat-card"><span>Açık Alacak</span><strong>{formatMoney(asMoneyNumber(row.outstanding_amount), currency)}</strong></div>
              <div className="stat-card"><span>Gecikmiş Alacak</span><strong>{formatMoney(asMoneyNumber(row.overdue_remaining), currency)}</strong><small>{row.overdue_count} taksit</small></div>
            </div>
          </article>
        );
      }) : null}
      <article className="card">
        <h2>Kasa & banka bakiyeleri</h2>
        <p className="subtext">{loading ? "Yükleniyor…" : `Taslak satış: ${summary?.draft_sales ?? 0}`}</p>
        <div className="table-wrap">
          <table>
            <thead><tr><th>Hesap</th><th>Tip</th><th>Bakiye</th></tr></thead>
            <tbody>
              <FinanceTableStatus
                loading={loading}
                empty={accounts.length === 0}
                colSpan={3}
                emptyMessage="Bu şubede kasa/banka hesabı bulunamadı."
              />
              {!loading ? accounts.map((account) => (
                <tr key={account.id}>
                  <td>{account.name}</td>
                  <td>{ACCOUNT_TYPE_LABEL[account.account_type] || account.account_type}</td>
                  <td>{formatMoney(asMoneyNumber(account.balance), normalizeCurrency(account.currency))}</td>
                </tr>
              )) : null}
            </tbody>
          </table>
        </div>
      </article>
    </div>
  );
};

const SalesPage = (props: FinancePageProps) => {
  const [page, setPage] = useState(0);
  const [status, setStatus] = useState("all");
  const [rows, setRows] = useState<FinanceSaleRow[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [lookup, setLookup] = useState<LeadLookupState>(EMPTY_LEAD_LOOKUP);
  const [leadId, setLeadId] = useState<number | null>(null);
  const [listAmount, setListAmount] = useState(0);
  const [discount, setDiscount] = useState(0);
  const [currency, setCurrency] = useState<FinanceCurrency>("TRY");
  const [notes, setNotes] = useState("");
  const [services, setServices] = useState<FinanceLookupRow[]>([]);
  const [serviceId, setServiceId] = useState("");
  const [draftId, setDraftId] = useState<number | null>(null);
  const [planNet, setPlanNet] = useState(0);
  const [editingSale, setEditingSale] = useState<FinanceSaleRow | null>(null);
  const [saleDate, setSaleDate] = useState(todayDateKey());
  const [planAnchorDate, setPlanAnchorDate] = useState(todayDateKey());
  const [planRows, setPlanRows] = useState<SalePlanRow[]>([]);
  const [paymentEdits, setPaymentEdits] = useState<SalePaymentEdit[]>([]);
  const [planReady, setPlanReady] = useState(true);
  const [saveError, setSaveError] = useState("");
  const editorRef = useRef<HTMLFormElement | null>(null);
  const editingSaleIdRef = useRef<number | null>(null);
  const lastDistributedNetRef = useRef<number | null>(null);
  const reportSaleError = (value: string) => {
    setSaveError(value);
    props.setError(value);
  };
  const resetSaleAmounts = () => {
    setListAmount(0);
    setDiscount(0);
    setServiceId("");
    setNotes("");
    setEditingSale(null);
    setSaleDate(todayDateKey());
    setPlanRows([]);
    setPaymentEdits([]);
    setLeadId(null);
    setLookup(EMPTY_LEAD_LOOKUP);
    setPlanReady(true);
    setSaveError("");
    editingSaleIdRef.current = null;
    lastDistributedNetRef.current = null;
  };
  const openDraftPlan = (row: FinanceSaleRow) => {
    setDraftId(row.id);
    setLeadId(row.lead_id);
    setCurrency(row.currency);
    setPlanNet(asMoneyNumber(row.net_amount));
    setPlanAnchorDate(toDateKey(row.sale_date || "") || todayDateKey());
  };
  const openEditSale = (row: FinanceSaleRow) => {
    const saleId = row.id;
    editingSaleIdRef.current = saleId;
    setSaveError("");
    setEditingSale(row);
    setLeadId(row.lead_id != null ? Number(row.lead_id) : null);
    setListAmount(asMoneyNumber(row.list_amount));
    setDiscount(asMoneyNumber(row.discount_amount));
    setCurrency(row.currency);
    setNotes(row.notes || "");
    setSaleDate(toDateKey(row.sale_date || "") || todayDateKey());
    setServiceId("");
    setLookup(EMPTY_LEAD_LOOKUP);
    setDraftId(null);
    setPlanRows([]);
    setPaymentEdits([]);
    setPlanReady(row.status !== "confirmed");
    lastDistributedNetRef.current = null;
    if (row.status !== "confirmed") {
      return;
    }
    void Promise.all([
      financeApi.listSaleInstallments(saleId),
      financeApi.listSalePayments(saleId),
    ]).then(([installments, payments]) => {
      if (editingSaleIdRef.current !== saleId) {
        return;
      }
      setPlanRows(installments.map((item) => ({
        key: `inst-${item.id}`,
        id: Number(item.id),
        title: item.title,
        dueDate: toDateKey(item.due_date || "") || "",
        expectedAmount: asMoneyNumber(item.expected_amount),
        collectedAmount: asMoneyNumber(item.collected_amount),
      })));
      setPaymentEdits(payments.map((item) => ({
        id: Number(item.id),
        paidAt: toDateInput(item.paid_at),
        amount: asMoneyNumber(item.amount),
        notes: item.notes || "",
      })));
      setPlanReady(true);
    }).catch((err: Error) => {
      if (editingSaleIdRef.current !== saleId) {
        return;
      }
      setPlanReady(true);
      reportSaleError(err.message);
    });
  };
  const reload = () => {
    setLoading(true);
    const request = status === "trash"
      ? financeApi.listDeletedSales(page)
      : financeApi.listSales(page, status);
    void request.then((result) => {
      setRows(result.rows);
      setTotal(result.total);
    }).catch((err: Error) => props.setError(err.message)).finally(() => setLoading(false));
  };
  useEffect(reload, [page, status, props.dataEpoch]);
  useEffect(() => {
    void financeApi.listServices().then(setServices).catch(() => undefined);
  }, []);
  useEffect(() => {
    if (!editingSale) {
      return;
    }
    editorRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [editingSale?.id]);
  const fx = currency === "TRY" ? 1 : props.rates.tryPerUnit[currency];
  const selectedService = services.find((item) => item.id === serviceId);
  const netAmount = asMoneyNumber(listAmount - discount);
  const planSum = asMoneyNumber(planRows.reduce((sum, row) => sum + Number(row.expectedAmount || 0), 0));
  const collectedTotal = asMoneyNumber(editingSale?.collected_amount);
  const planGap = asMoneyNumber(netAmount - planSum);
  const planMatches = Math.abs(planGap) < 0.009;
  const planUnderCollected = planRows.some((row) => asMoneyNumber(row.expectedAmount) < asMoneyNumber(row.collectedAmount));
  const planMissingDue = planRows.some((row) => asMoneyNumber(row.expectedAmount) > 0 && !row.dueDate);
  const confirmedEditBlocked = editingSale != null && editingSale.status === "confirmed" && (
    !planReady || !planMatches || netAmount < collectedTotal || planUnderCollected || planMissingDue
  );
  const confirmedEditHint = !planReady
    ? "Plan yükleniyor…"
    : netAmount < collectedTotal
      ? "Net tutar tahsilattan küçük olamaz."
      : planUnderCollected
        ? "Taksit tutarı o satırın tahsilatından küçük olamaz."
        : planMissingDue
          ? "Her taksit için vade tarihi girin."
          : !planMatches
            ? "Taksit toplamı nete eşit değil. Planı nete eşitleyin veya tutarı elle düzeltin."
            : "Değişiklikler kayda hazır.";
  const applyNetDistribution = (rows: SalePlanRow[]) => {
    if (rows.length === 0) {
      if (!(netAmount > 0)) {
        return rows;
      }
      return distributeAmountsWithFloors([{
        key: `new-${Date.now()}`,
        title: "1. Taksit",
        dueDate: saleDate || todayDateKey(),
        expectedAmount: netAmount,
        collectedAmount: 0,
      }], netAmount);
    }
    return distributeAmountsWithFloors(rows, netAmount);
  };
  const addInstallment = () => {
    setPlanRows((previous) => {
      const lastDue = previous[previous.length - 1]?.dueDate || saleDate || todayDateKey();
      const next = [
        ...previous,
        {
          key: `new-${Date.now()}`,
          title: `${previous.length + 1}. Taksit`,
          dueDate: previous.length > 0 ? addMonthsToDateKey(lastDue, 1) : (saleDate || todayDateKey()),
          expectedAmount: 0,
          collectedAmount: 0,
        },
      ];
      lastDistributedNetRef.current = netAmount;
      return applyNetDistribution(next);
    });
  };
  const syncPlanToNet = () => {
    setPlanRows((previous) => {
      lastDistributedNetRef.current = netAmount;
      return applyNetDistribution(previous);
    });
  };
  useEffect(() => {
    if (!editingSale || editingSale.status !== "confirmed" || !planReady) {
      lastDistributedNetRef.current = null;
      return;
    }
    if (lastDistributedNetRef.current == null) {
      lastDistributedNetRef.current = netAmount;
      return;
    }
    if (lastDistributedNetRef.current === netAmount) {
      return;
    }
    lastDistributedNetRef.current = netAmount;
    setPlanRows((previous) => applyNetDistribution(previous));
  }, [editingSale?.id, editingSale?.status, netAmount, planReady]);
  const submitSale = (event: FormEvent) => {
    event.preventDefault();
    if (props.working) {
      return;
    }
    setSaveError("");
    if (!leadId) {
      reportSaleError("Aday seçin.");
      return;
    }
    if (currency !== "TRY" && !(fx > 0) && !editingSale) {
      reportSaleError("Seçilen para birimi için kur yüklenemedi.");
      return;
    }
    const installmentPayload = planRows
      .map((row) => ({
        id: row.id && row.id > 0 ? row.id : undefined,
        title: row.title.trim() || "Taksit",
        expected_amount: asMoneyNumber(row.expectedAmount),
        due_date: row.dueDate || "",
      }))
      .filter((row) => row.expected_amount > 0 || row.id != null);
    if (editingSale?.status === "confirmed") {
      if (!planReady) {
        reportSaleError("Taksit planı hâlâ yükleniyor. Bir saniye sonra tekrar deneyin.");
        return;
      }
      const validPlan = installmentPayload.filter((row) => row.expected_amount > 0);
      if (validPlan.length < 1) {
        reportSaleError("Onaylı satışta en az bir taksit gerekir. Taksit ekle veya Planı nete eşitle.");
        return;
      }
      const planTotal = asMoneyNumber(validPlan.reduce((sum, row) => sum + row.expected_amount, 0));
      if (Math.abs(planTotal - netAmount) > 0.009) {
        reportSaleError(`Taksit toplamı (${planTotal}) net tutara (${netAmount}) eşit olmalıdır. "Planı nete eşitle"ye basın.`);
        return;
      }
      if (netAmount < collectedTotal) {
        reportSaleError("Net tutar tahsilattan küçük olamaz.");
        return;
      }
      if (planRows.some((row) => asMoneyNumber(row.expectedAmount) < asMoneyNumber(row.collectedAmount))) {
        reportSaleError("Taksit tutarı o satırın tahsilatından küçük olamaz.");
        return;
      }
      if (validPlan.some((row) => !row.due_date)) {
        reportSaleError("Her taksit için vade tarihi girin.");
        return;
      }
    }
    const saleDateKey = toDateKey(saleDate) || saleDate || todayDateKey();
    void runAction(props.working, props.setWorking, reportSaleError, props.setMessage, async () => {
      const items = selectedService
        ? [{ service_id: selectedService.id, description: selectedService.name, quantity: 1, unit_price: listAmount }]
        : [{ description: "Satış", quantity: 1, unit_price: listAmount }];
      if (editingSale) {
        await financeApi.updateSale({
          saleId: editingSale.id,
          leadId,
          saleDate: saleDateKey,
          listAmount: asMoneyNumber(listAmount),
          discountAmount: asMoneyNumber(discount),
          notes,
          items: editingSale.status === "draft" || selectedService ? items : undefined,
          installments: editingSale.status === "confirmed"
            ? installmentPayload.filter((row) => row.expected_amount > 0)
            : undefined,
          payments: editingSale.status === "confirmed"
            ? paymentEdits.map((row) => ({
                id: row.id,
                paid_at: dateInputToIso(row.paidAt),
                notes: row.notes,
              }))
            : undefined,
        });
        resetSaleAmounts();
        props.onMutated();
        return;
      }
      const id = await financeApi.createSale({
        leadId,
        saleDate: saleDateKey,
        listAmount,
        discountAmount: discount,
        currency,
        fxRateToTry: fx,
        notes,
        items,
      });
      const net = Math.max(0, asMoneyNumber(listAmount - discount));
      setDraftId(id);
      setPlanNet(net);
      setPlanAnchorDate(saleDateKey);
      resetSaleAmounts();
      props.onMutated();
    }, editingSale ? "Satış güncellendi." : "Taslak satış oluşturuldu. Ödeme planını onaylayın.");
  };
      const salesTable = (
        <article className="card">
          <div className="card-head">
            <h2>Satışlar</h2>
            <select value={status} onChange={(event) => { setStatus(event.target.value); setPage(0); }}>
              <option value="all">Tümü</option>
              <option value="draft">Taslak</option>
              <option value="confirmed">Onaylı</option>
              <option value="cancelled">İptal</option>
              <option value="trash">Çöp kutusu</option>
            </select>
          </div>
          <div className="table-wrap">
            <table>
              <thead><tr><th>Aday</th><th>Tarih</th><th>Durum</th><th>Net</th><th>Tahsilat</th><th>Kalan</th><th></th></tr></thead>
              <tbody>
                <FinanceTableStatus
                  loading={loading}
                  empty={rows.length === 0}
                  colSpan={7}
                  emptyMessage={SALE_EMPTY[status] || SALE_EMPTY.all}
                />
                {!loading ? rows.map((row) => (
                  <tr key={row.id} className={editingSale?.id === row.id ? "is-editing" : ""}>
                    <td>{row.lead_name || row.lead_id}</td>
                    <td>{formatFinanceDate(row.sale_date)}</td>
                    <td>{SALE_STATUS_LABELS[row.status] || row.status}</td>
                    <td>{formatMoney(asMoneyNumber(row.net_amount), row.currency)}</td>
                    <td>{formatMoney(asMoneyNumber(row.collected_amount), row.currency)}</td>
                    <td>{formatMoney(asMoneyNumber(row.outstanding_amount), row.currency)}</td>
                    <td>
                      <div className="action-row compact">
                      {status === "trash" ? (
                        <button type="button" className="secondary" disabled={props.working} onClick={() => {
                          void runAction(props.working, props.setWorking, props.setError, props.setMessage, async () => {
                            await financeApi.restoreSale(row.id);
                            props.onMutated();
                          }, "Satış çöp kutusundan geri alındı.");
                        }}>Geri Al</button>
                      ) : (
                        <>
                      {row.status === "draft" ? (
                        <button type="button" className="secondary" disabled={props.working} onClick={() => openDraftPlan(row)}>Planı onayla</button>
                      ) : null}
                      {row.status === "draft" || row.status === "confirmed" ? (
                        <button type="button" className="secondary" disabled={props.working} onClick={() => openEditSale(row)}>Düzenle</button>
                      ) : null}
                      {row.status === "confirmed" && asMoneyNumber(row.collected_amount) <= 0 ? (
                        <button type="button" className="danger" disabled={props.working} onClick={() => void runAction(props.working, props.setWorking, props.setError, props.setMessage, async () => { await financeApi.cancelSale(row.id, "UI iptal"); props.onMutated(); }, "Satış iptal edildi.")}>İptal</button>
                      ) : null}
                        <button type="button" className="danger" disabled={props.working} onClick={() => {
                          if (!window.confirm("Bu satışı çöp kutusuna taşımak istiyor musunuz?")) {
                            return;
                          }
                          void runAction(props.working, props.setWorking, props.setError, props.setMessage, async () => {
                            await financeApi.softDeleteSale(row.id);
                            if (editingSale?.id === row.id) {
                              resetSaleAmounts();
                            }
                            props.onMutated();
                          }, "Satış çöp kutusuna taşındı.");
                        }}>Sil</button>
                        </>
                      )}
                      </div>
                    </td>
                  </tr>
                )) : null}
              </tbody>
            </table>
          </div>
          <FinancePager page={page} total={total} pageSize={financeApi.pageSize} onPage={setPage} loading={loading} />
        </article>
      );

  return (
    <>
      {editingSale ? (
        <form ref={editorRef} className="card sale-editor" noValidate onSubmit={submitSale}>
          <div className="sale-editor-head">
            <div>
              <h2>{editingSale.status === "confirmed" ? "Satışı düzenle" : "Taslak satışı düzenle"}</h2>
              <p className="subtext">
                {editingSale.lead_name || `Satış #${editingSale.id}`}
                {" · "}
                {SALE_STATUS_LABELS[editingSale.status] || editingSale.status}
                {editingSale.status === "draft" ? " · Ödeme planı için kaydettikten sonra listeden Planı onayla." : ""}
              </p>
            </div>
            <div className="action-row compact">
              <button
                type="button"
                className="danger"
                disabled={props.working}
                onClick={() => {
                  if (!window.confirm("Bu satışı çöp kutusuna taşımak istiyor musunuz?")) {
                    return;
                  }
                  void runAction(props.working, props.setWorking, props.setError, props.setMessage, async () => {
                    await financeApi.softDeleteSale(editingSale.id);
                    resetSaleAmounts();
                    props.onMutated();
                  }, "Satış çöp kutusuna taşındı.");
                }}
              >
                Sil
              </button>
              <button type="button" className="secondary" onClick={resetSaleAmounts} disabled={props.working}>
                Kapat
              </button>
            </div>
          </div>
          {saveError ? <p className="banner error">{saveError}</p> : null}
          <div className="sale-editor-stats">
            <div className="mini-stat"><span>Liste</span><strong>{formatMoney(asMoneyNumber(listAmount), currency)}</strong></div>
            <div className="mini-stat"><span>İndirim</span><strong>{formatMoney(asMoneyNumber(discount), currency)}</strong></div>
            <div className="mini-stat"><span>Net</span><strong>{formatMoney(netAmount, currency)}</strong></div>
            <div className="mini-stat"><span>Tahsilat</span><strong>{formatMoney(collectedTotal, currency)}</strong></div>
            <div className="mini-stat"><span>Kalan alacak</span><strong>{formatMoney(asMoneyNumber(netAmount - collectedTotal), currency)}</strong></div>
            {editingSale.status === "confirmed" ? (
              <div className="mini-stat">
                <span>Plan farkı</span>
                <strong className={planMatches ? "plan-sum ok" : "plan-sum warn"}>{formatMoney(planGap, currency)}</strong>
              </div>
            ) : null}
          </div>
          {editingSale.status === "confirmed" && !planReady ? <p className="subtext">Taksit planı yükleniyor…</p> : null}
          {netAmount < collectedTotal ? <p className="subtext plan-sum warn">Net tutar tahsilattan küçük olamaz.</p> : null}
          <div className="sale-editor-fields">
            <LeadLookupBar
              lookup={lookup}
              leads={props.leads}
              teachers={props.teachers}
              variant="form"
              hideClear
              hideTeacher
              leadValue={leadId != null ? String(leadId) : ""}
              emptyLeadOption={{ value: "", label: "Seçili değil" }}
              onLeadChange={(value) => setLeadId(value ? Number(value) : null)}
              onLookupChange={setLookup}
            />
            <label>
              Satış tarihi
              <input type="date" min={DATE_INPUT_MIN} value={saleDate} onChange={(event) => setSaleDate(event.target.value)} />
            </label>
            <label>
              Hizmet
              <select value={serviceId} onChange={(event) => setServiceId(event.target.value)}>
                <option value="">Serbest tutar</option>
                {services.map((service) => (
                  <option key={service.id} value={service.id}>{service.name}</option>
                ))}
              </select>
            </label>
            <label>
              Liste tutarı
              <input type="number" min={0} step="0.01" value={listAmount || ""} onChange={(event) => setListAmount(Number(event.target.value))} />
            </label>
            <label>
              İndirim
              <input type="number" min={0} step="0.01" value={discount || ""} onChange={(event) => setDiscount(Number(event.target.value))} />
            </label>
            <label>
              Net tutar
              <input type="text" readOnly tabIndex={-1} value={formatMoney(netAmount, currency)} />
            </label>
            <label>
              Para birimi
              <div className="currency-picker">
                {FINANCE_CURRENCIES.map((code) => (
                  <button key={code} type="button" className={currency === code ? "active-filter" : "secondary"} disabled>{code}</button>
                ))}
              </div>
            </label>
            <label className="sale-editor-notes">
              Not
              <textarea value={notes} onChange={(event) => setNotes(event.target.value)} />
            </label>
          </div>
          {editingSale.status === "confirmed" ? (
            <div className="sale-editor-section">
              <div className="card-head">
                <h3>Taksit planı</h3>
                <div className="action-row compact">
                  <button type="button" className="secondary" disabled={props.working || !planReady} onClick={addInstallment}>Taksit ekle</button>
                  <button type="button" className={planMatches ? "secondary" : undefined} disabled={props.working || !planReady || planMatches} onClick={syncPlanToNet}>Planı nete eşitle</button>
                </div>
              </div>
              <p className="subtext">Taksit ekleyince veya net tutar değişince tutar eşit bölünür. Kuruş farkı son taksitte kalır. Tahsilatı olan satır silinemez.</p>
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Başlık</th>
                      <th>Vade</th>
                      <th>Tutar</th>
                      <th>Tahsil</th>
                      <th>Kalan</th>
                      <th></th>
                    </tr>
                  </thead>
                  <tbody>
                    {!planReady ? (
                      <tr><td colSpan={6} className="subtext">Yükleniyor…</td></tr>
                    ) : planRows.length === 0 ? (
                      <tr><td colSpan={6} className="subtext">Taksit yok. Taksit ekle veya Planı nete eşitle.</td></tr>
                    ) : planRows.map((row) => {
                      const remaining = asMoneyNumber(row.expectedAmount - row.collectedAmount);
                      const invalid = row.expectedAmount < row.collectedAmount;
                      return (
                        <tr key={row.key} className={invalid ? "row-overdue" : ""}>
                          <td>
                            <input
                              value={row.title}
                              disabled={props.working}
                              onChange={(event) => {
                                const title = event.target.value;
                                setPlanRows((previous) => previous.map((item) => item.key === row.key ? { ...item, title } : item));
                              }}
                            />
                          </td>
                          <td>
                            <input
                              type="date"
                              min={DATE_INPUT_MIN}
                              value={row.dueDate}
                              disabled={props.working}
                              onChange={(event) => {
                                const dueDate = event.target.value;
                                setPlanRows((previous) => previous.map((item) => item.key === row.key ? { ...item, dueDate } : item));
                              }}
                            />
                          </td>
                          <td>
                            <input
                              type="number"
                              min={0}
                              step="0.01"
                              value={row.expectedAmount || ""}
                              disabled={props.working}
                              onChange={(event) => {
                                const expectedAmount = Number(event.target.value);
                                setPlanRows((previous) => previous.map((item) => item.key === row.key ? { ...item, expectedAmount } : item));
                              }}
                            />
                          </td>
                          <td>{formatMoney(row.collectedAmount, currency)}</td>
                          <td>{formatMoney(remaining, currency)}</td>
                          <td>
                            <button
                              type="button"
                              className="danger"
                              disabled={props.working || row.collectedAmount > 0}
                              title={row.collectedAmount > 0 ? "Tahsilatı olan taksit silinemez" : "Taksiti kaldır"}
                              onClick={() => {
                                setPlanRows((previous) => {
                                  lastDistributedNetRef.current = netAmount;
                                  return applyNetDistribution(previous.filter((item) => item.key !== row.key));
                                });
                              }}
                            >
                              Sil
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <p className={`plan-sum${planMatches ? " ok" : " warn"}`}>
                Plan {formatMoney(planSum, currency)} · Net {formatMoney(netAmount, currency)}
                {planMatches ? " · Eşit" : ` · Fark ${formatMoney(planGap, currency)}`}
              </p>
            </div>
          ) : null}
          {editingSale.status === "confirmed" && paymentEdits.length > 0 ? (
            <div className="sale-editor-section">
              <h3>Tahsilatlar</h3>
              <p className="subtext">Tarih ve not değiştirilebilir. Tutarı değiştirmek için Tahsilatlar sayfasından iptal edip yeniden kaydedin.</p>
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Tarih</th>
                      <th>Tutar</th>
                      <th>Not</th>
                    </tr>
                  </thead>
                  <tbody>
                    {paymentEdits.map((row) => (
                      <tr key={row.id}>
                        <td>
                          <input
                            type="date"
                            min={DATE_INPUT_MIN}
                            value={row.paidAt}
                            disabled={props.working}
                            onChange={(event) => {
                              const paidAt = event.target.value;
                              setPaymentEdits((previous) => previous.map((item) => item.id === row.id ? { ...item, paidAt } : item));
                            }}
                          />
                        </td>
                        <td>{formatMoney(row.amount, currency)}</td>
                        <td>
                          <input
                            value={row.notes}
                            disabled={props.working}
                            onChange={(event) => {
                              const notesValue = event.target.value;
                              setPaymentEdits((previous) => previous.map((item) => item.id === row.id ? { ...item, notes: notesValue } : item));
                            }}
                          />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ) : null}
          <div className="sale-editor-actions">
            <p className={`plan-sum${editingSale.status === "confirmed" && confirmedEditBlocked ? " warn" : " ok"}`}>
              {editingSale.status === "confirmed" ? confirmedEditHint : "Değişiklikler kayda hazır."}
            </p>
            <button type="button" disabled={props.working} onClick={() => submitSale({ preventDefault() {} } as FormEvent)}>
              {props.working ? "Kaydediliyor..." : "Değişiklikleri kaydet"}
            </button>
            <button type="button" className="secondary" onClick={resetSaleAmounts} disabled={props.working}>
              Vazgeç
            </button>
          </div>
        </form>
      ) : (
        <div className="content-grid">
          <form className="card form-card" noValidate onSubmit={submitSale}>
            <h2>Yeni satış</h2>
            <LeadLookupBar
              lookup={lookup}
              leads={props.leads}
              teachers={props.teachers}
              variant="form"
              hideClear
              hideTeacher
              leadValue={leadId != null ? String(leadId) : ""}
              emptyLeadOption={{ value: "", label: "Seçili değil" }}
              onLeadChange={(value) => setLeadId(value ? Number(value) : null)}
              onLookupChange={setLookup}
            />
            <label>
              Hizmet
              <select value={serviceId} onChange={(event) => setServiceId(event.target.value)}>
                <option value="">Serbest tutar</option>
                {services.map((service) => (
                  <option key={service.id} value={service.id}>{service.name}</option>
                ))}
              </select>
            </label>
            <label>
              Satış tarihi
              <input type="date" min={DATE_INPUT_MIN} value={saleDate} onChange={(event) => setSaleDate(event.target.value)} />
            </label>
            <label>
              Liste tutarı
              <input type="number" min={0} step="0.01" value={listAmount || ""} onChange={(event) => setListAmount(Number(event.target.value))} />
            </label>
            <label>
              İndirim
              <input type="number" min={0} step="0.01" value={discount || ""} onChange={(event) => setDiscount(Number(event.target.value))} />
            </label>
            <p className="subtext">Net: {formatMoney(netAmount, currency)}</p>
            <div className="currency-picker">
              {FINANCE_CURRENCIES.map((code) => (
                <button key={code} type="button" className={currency === code ? "active-filter" : "secondary"} disabled={Boolean(draftId)} onClick={() => setCurrency(code)}>
                  {code}
                </button>
              ))}
            </div>
            <label>
              Not
              <textarea value={notes} onChange={(event) => setNotes(event.target.value)} />
            </label>
            <button type="submit" disabled={props.working}>
              {props.working ? "Kaydediliyor..." : "Taslak oluştur"}
            </button>
          </form>
          {salesTable}
        </div>
      )}
      {editingSale ? salesTable : null}
        {draftId ? (
      <PaymentPlanForm
        key={draftId}
        lookup={lookup}
        leads={props.leads}
        teachers={props.teachers}
        leadId={leadId}
        working={props.working}
        rates={props.rates}
        hideSingle
        hideLeadLookup={leadId != null}
        lockedCurrency={currency}
        initialTotal={planNet}
        initialSaleDate={planAnchorDate}
        onLeadChange={setLeadId}
        onLookupChange={setLookup}
        onCreatePlan={async (items, planCurrency) => {
          if (props.working) {
            return false;
          }
          if (planCurrency !== currency) {
            props.setError("Plan para birimi satış ile aynı olmalıdır.");
            return false;
          }
          await runAction(props.working, props.setWorking, props.setError, props.setMessage, async () => {
            await financeApi.confirmSale(
              draftId,
              items.map((item) => ({
                title: item.title,
                expected_amount: item.amount,
                due_date: item.dueDate,
              })),
            );
            setDraftId(null);
            setPlanNet(0);
            setCurrency("TRY");
            props.onMutated();
          }, "Satış onaylandı.");
          return true;
        }}
        onCreateSingle={async () => false}
      />
    ) : null}
    </>
  );
};

const CollectionsPage = (props: FinancePageProps) => {
  const [page, setPage] = useState(0);
  const [rows, setRows] = useState<FinancePaymentRow[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [sales, setSales] = useState<FinanceSaleRow[]>([]);
  const [accounts, setAccounts] = useState<FinanceAccountRow[]>([]);
  const [methods, setMethods] = useState<FinanceLookupRow[]>([]);
  const [installments, setInstallments] = useState<FinanceInstallmentRow[]>([]);
  const [salePayments, setSalePayments] = useState<FinancePaymentRow[]>([]);
  const [saleId, setSaleId] = useState("");
  const [accountId, setAccountId] = useState("");
  const [methodId, setMethodId] = useState("");
  const [installmentId, setInstallmentId] = useState("");
  const [paymentId, setPaymentId] = useState("");
  const [amount, setAmount] = useState(0);
  const [refundAmount, setRefundAmount] = useState(0);
  const reload = () => {
    setLoading(true);
    void financeApi.listPayments(page).then((result) => { setRows(result.rows); setTotal(result.total); }).catch((err: Error) => props.setError(err.message)).finally(() => setLoading(false));
  };
  const reloadConfirmedSales = () => {
    void financeApi.listConfirmedSales().then(setSales).catch(() => undefined);
  };
  const reloadSaleFinance = (id: number) => {
    void financeApi.listSaleInstallments(id).then(setInstallments).catch((err: Error) => props.setError(err.message));
    void financeApi.listSalePayments(id).then(setSalePayments).catch((err: Error) => props.setError(err.message));
  };
  const afterMoneyMutation = (id?: number) => {
    if (id) {
      reloadSaleFinance(id);
    }
    props.onMutated();
  };
  useEffect(reload, [page, props.dataEpoch]);
  useEffect(() => {
    reloadConfirmedSales();
    void financeApi.listAccounts().then(setAccounts).catch(() => undefined);
    void financeApi.listMethods().then(setMethods).catch(() => undefined);
  }, [props.dataEpoch]);
  useEffect(() => {
    setInstallmentId("");
    setPaymentId("");
    if (!saleId) {
      setInstallments([]);
      setSalePayments([]);
      return;
    }
    reloadSaleFinance(Number(saleId));
  }, [saleId]);
  const sale = sales.find((item) => String(item.id) === saleId);
  const openInstallments = installments.filter((item) => asMoneyNumber(item.remaining_amount) > 0);
  return (
    <div className="content-grid">
      <form className="card form-card" onSubmit={(event) => {
        event.preventDefault();
        if (props.working) {
          return;
        }
        if (!sale || !accountId) {
          props.setError("Satış ve hesap seçin.");
          return;
        }
        const built = buildPaymentAllocations(
          openInstallments.map((item) => ({
            id: item.id,
            remaining: asMoneyNumber(item.remaining_amount),
            dueDate: item.due_date,
            sequence: item.sequence,
          })),
          amount,
          installmentId ? Number(installmentId) : null,
        );
        if (built.error) {
          props.setError(built.error);
          return;
        }
        void runAction(props.working, props.setWorking, props.setError, props.setMessage, async () => {
          await financeApi.applyPayment({
            saleId: sale.id,
            accountId,
            amount,
            currency: sale.currency,
            fxRateToTry: asMoneyNumber(sale.fx_rate_to_try),
            paymentMethodId: methodId || null,
            paidAt: new Date().toISOString(),
            notes: "",
            allocations: built.allocations,
          });
          setAmount(0);
          setInstallmentId("");
          afterMoneyMutation(sale.id);
        }, "Tahsilat kaydedildi.");
      }}>
        <h2>Tahsilat / kısmi ödeme</h2>
        <p className="subtext">Taksit seçilmezse tutar açık taksitlere vade sırasıyla dağıtılır.</p>
        <label>
          Satış
          <select value={saleId} onChange={(event) => setSaleId(event.target.value)}>
            <option value="">Seçin</option>
            {sales.map((item) => (
              <option key={item.id} value={item.id}>
                #{item.id} {item.lead_name} · kalan {formatMoney(asMoneyNumber(item.outstanding_amount), item.currency)}
              </option>
            ))}
          </select>
        </label>
        {sale ? (
          <p className="subtext">
            Tahsilat {formatMoney(asMoneyNumber(sale.collected_amount), sale.currency)} · İade {formatMoney(asMoneyNumber(sale.refunded_amount), sale.currency)} · Kalan {formatMoney(asMoneyNumber(sale.outstanding_amount), sale.currency)}
          </p>
        ) : null}
        <label>
          Taksit
          <select value={installmentId} onChange={(event) => setInstallmentId(event.target.value)}>
            <option value="">Otomatik (açık taksitler)</option>
            {openInstallments.map((item) => (
              <option key={item.id} value={item.id}>
                {item.title} · kalan {formatMoney(asMoneyNumber(item.remaining_amount), item.currency)}
              </option>
            ))}
          </select>
        </label>
        <label>
          Hesap
          <select value={accountId} onChange={(event) => setAccountId(event.target.value)}>
            <option value="">Seçin</option>
            {accounts.filter((item) => item.is_active && (!sale || item.currency === sale.currency)).map((item) => (
              <option key={item.id} value={item.id}>{item.name} ({item.currency})</option>
            ))}
          </select>
        </label>
        {sale && accounts.filter((item) => item.is_active && item.currency === sale.currency).length === 0 ? (
          <p className="subtext">Bu para biriminde aktif kasa/banka hesabı yok.</p>
        ) : null}
        <label>
          Yöntem
          <select value={methodId} onChange={(event) => setMethodId(event.target.value)}>
            <option value="">Seçin</option>
            {methods.map((item) => (
              <option key={item.id} value={item.id}>{item.name}</option>
            ))}
          </select>
        </label>
        <label>
          Tutar
          <input type="number" min={0} step="0.01" value={amount || ""} onChange={(event) => setAmount(Number(event.target.value))} />
        </label>
        <button type="submit" disabled={props.working}>{props.working ? "Kaydediliyor..." : "Tahsilat kaydet"}</button>
      </form>
      <form className="card form-card" onSubmit={(event) => {
        event.preventDefault();
        if (props.working) {
          return;
        }
        if (!sale || !accountId || !paymentId) {
          props.setError("İade için satış, hesap ve tahsilat seçin.");
          return;
        }
        void runAction(props.working, props.setWorking, props.setError, props.setMessage, async () => {
          await financeApi.applyRefund({
            saleId: sale.id,
            accountId,
            amount: refundAmount,
            currency: sale.currency,
            fxRateToTry: asMoneyNumber(sale.fx_rate_to_try),
            paymentId: Number(paymentId),
            notes: "",
          });
          setRefundAmount(0);
          setPaymentId("");
          afterMoneyMutation(sale.id);
        }, "İade kaydedildi.");
      }}>
        <h2>İade</h2>
        <p className="subtext">
          {sale
            ? `Seçili satış: #${sale.id} ${sale.lead_name || ""}`
            : "Önce tahsilat formundan bir satış seçin."}
        </p>
        <label>
          Hesap
          <select value={accountId} onChange={(event) => setAccountId(event.target.value)}>
            <option value="">Seçin</option>
            {accounts.filter((item) => item.is_active && (!sale || item.currency === sale.currency)).map((item) => (
              <option key={item.id} value={item.id}>{item.name} ({item.currency})</option>
            ))}
          </select>
        </label>
        <label>
          Tahsilat
          <select value={paymentId} onChange={(event) => setPaymentId(event.target.value)}>
            <option value="">{sale && salePayments.length === 0 ? "Bu satışta tahsilat yok" : "Seçin"}</option>
            {salePayments.map((item) => (
              <option key={item.id} value={item.id}>
                #{item.id} · {formatMoney(asMoneyNumber(item.amount), item.currency)} · {formatFinanceDate(item.paid_at)}
              </option>
            ))}
          </select>
        </label>
        <label>
          İade tutarı
          <input type="number" min={0} step="0.01" value={refundAmount || ""} onChange={(event) => setRefundAmount(Number(event.target.value))} />
        </label>
        <button type="submit" disabled={props.working}>{props.working ? "Kaydediliyor..." : "İade kaydet"}</button>
      </form>
      <article className="card">
        <h2>Tahsilatlar</h2>
        <div className="table-wrap">
          <table>
            <thead><tr><th>Tarih</th><th>Aday</th><th>Tutar</th><th>Hesap</th><th>Durum</th><th></th></tr></thead>
            <tbody>
              <FinanceTableStatus
                loading={loading}
                empty={rows.length === 0}
                colSpan={6}
                emptyMessage="Henüz tahsilat bulunmuyor."
              />
              {!loading ? rows.map((row) => (
                <tr key={row.id}>
                  <td>{formatFinanceDate(row.paid_at)}</td>
                  <td>{row.lead_name || row.lead_id}</td>
                  <td>{formatMoney(asMoneyNumber(row.amount), row.currency)}</td>
                  <td>{row.account_name}</td>
                  <td>{POSTED_STATUS_LABELS[row.status] || row.status}</td>
                  <td>
                    {row.status === "posted" ? (
                      <button type="button" className="danger" disabled={props.working} onClick={() => void runAction(props.working, props.setWorking, props.setError, props.setMessage, async () => { await financeApi.reversePayment(row.id, "UI iptal"); afterMoneyMutation(saleId ? Number(saleId) : undefined); }, "Tahsilat iptal edildi.")}>İptal et</button>
                    ) : null}
                  </td>
                </tr>
              )) : null}
            </tbody>
          </table>
        </div>
        <FinancePager page={page} total={total} pageSize={financeApi.pageSize} onPage={setPage} loading={loading} />
      </article>
    </div>
  );
};

const InstallmentsPage = (props: FinancePageProps) => {
  const [page, setPage] = useState(0);
  const [status, setStatus] = useState("all");
  const [rows, setRows] = useState<FinanceInstallmentRow[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    void financeApi.listInstallments(page, status).then((result) => {
      if (!cancelled) {
        setRows(result.rows);
        setTotal(result.total);
      }
    }).catch((err: Error) => {
      if (!cancelled) {
        props.setError(err.message);
      }
    }).finally(() => {
      if (!cancelled) {
        setLoading(false);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [page, status, props.dataEpoch]);
  return (
    <article className="card">
      <div className="card-head">
        <h2>Taksitler</h2>
        <select value={status} onChange={(event) => { setStatus(event.target.value); setPage(0); }}>
          <option value="all">Tümü</option>
          <option value="pending">Bekleyen</option>
          <option value="partial">Kısmi</option>
          <option value="overdue">Gecikmiş</option>
          <option value="paid">Ödendi</option>
        </select>
      </div>
      <div className="table-wrap">
        <table>
          <thead><tr><th>Aday</th><th>Taksit</th><th>Vade</th><th>Beklenen</th><th>Kalan</th><th>Durum</th></tr></thead>
          <tbody>
            <FinanceTableStatus
              loading={loading}
              empty={rows.length === 0}
              colSpan={6}
              emptyMessage={status === "pending" || status === "partial" || status === "overdue" ? "Bu şubede açık taksit bulunamadı." : (INSTALLMENT_EMPTY[status] || INSTALLMENT_EMPTY.all)}
            />
            {!loading ? rows.map((row) => (
              <tr key={row.id} className={row.status === "overdue" ? "row-overdue" : ""}>
                <td>{row.lead_name || row.lead_id}</td>
                <td>{row.title}</td>
                <td>{formatFinanceDate(row.due_date)}</td>
                <td>{formatMoney(asMoneyNumber(row.expected_amount), row.currency)}</td>
                <td>{formatMoney(asMoneyNumber(row.remaining_amount), row.currency)}</td>
                <td>{INSTALLMENT_STATUS_LABELS[row.status || ""] || row.status}</td>
              </tr>
            )) : null}
          </tbody>
        </table>
      </div>
      <FinancePager page={page} total={total} pageSize={financeApi.pageSize} onPage={setPage} loading={loading} />
    </article>
  );
};

const ExpensesPage = (props: FinancePageProps) => {
  const [page, setPage] = useState(0);
  const [rows, setRows] = useState<FinanceExpenseRow[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [accounts, setAccounts] = useState<FinanceAccountRow[]>([]);
  const [categories, setCategories] = useState<FinanceLookupRow[]>([]);
  const [accountId, setAccountId] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [amount, setAmount] = useState(0);
  const [description, setDescription] = useState("");
  const reload = () => {
    setLoading(true);
    void financeApi.listExpenses(page).then((result) => { setRows(result.rows); setTotal(result.total); }).catch((err: Error) => props.setError(err.message)).finally(() => setLoading(false));
  };
  useEffect(reload, [page, props.dataEpoch]);
  useEffect(() => {
    void financeApi.listAccounts().then(setAccounts).catch(() => undefined);
    void financeApi.listCategories().then(setCategories).catch(() => undefined);
  }, [props.dataEpoch]);
  const account = accounts.find((item) => item.id === accountId);
  return (
    <div className="content-grid">
      <form className="card form-card" onSubmit={(event) => {
        event.preventDefault();
        if (props.working) {
          return;
        }
        if (!account) {
          props.setError("Hesap seçin.");
          return;
        }
        const expenseFx = account.currency === "TRY" ? 1 : props.rates.tryPerUnit[account.currency];
        if (account.currency !== "TRY" && !(expenseFx > 0)) {
          props.setError("Seçilen para birimi için kur yüklenemedi.");
          return;
        }
        void runAction(props.working, props.setWorking, props.setError, props.setMessage, async () => {
          await financeApi.applyExpense({
            accountId: account.id,
            categoryId: categoryId || null,
            paymentMethodId: null,
            expenseDate: new Date().toISOString().slice(0, 10),
            amount,
            currency: account.currency,
            fxRateToTry: expenseFx,
            description,
          });
          setAmount(0);
          setDescription("");
          props.onMutated();
        }, "Gider kaydedildi.");
      }}>
        <h2>Gider</h2>
        <label>
          Hesap
          <select value={accountId} onChange={(event) => setAccountId(event.target.value)}>
            <option value="">Seçin</option>
            {accounts.filter((item) => item.is_active).map((item) => (
              <option key={item.id} value={item.id}>{item.name}</option>
            ))}
          </select>
        </label>
        <label>
          Kalem
          <select value={categoryId} onChange={(event) => setCategoryId(event.target.value)}>
            <option value="">Seçin</option>
            {categories.map((item) => (
              <option key={item.id} value={item.id}>{item.name}</option>
            ))}
          </select>
        </label>
        <label>
          Tutar
          <input type="number" min={0} step="0.01" value={amount || ""} onChange={(event) => setAmount(Number(event.target.value))} />
        </label>
        <label>
          Açıklama
          <input value={description} onChange={(event) => setDescription(event.target.value)} />
        </label>
        <button type="submit" disabled={props.working}>{props.working ? "Kaydediliyor..." : "Gider kaydet"}</button>
      </form>
      <article className="card">
        <h2>Gider listesi</h2>
        <div className="table-wrap">
          <table>
            <thead><tr><th>Tarih</th><th>Hesap</th><th>Tutar</th><th>Açıklama</th><th></th></tr></thead>
            <tbody>
              <FinanceTableStatus
                loading={loading}
                empty={rows.length === 0}
                colSpan={5}
                emptyMessage="Henüz gider kaydı bulunmuyor."
              />
              {!loading ? rows.map((row) => (
                <tr key={row.id}>
                  <td>{formatFinanceDate(row.expense_date)}</td>
                  <td>{row.account_name}</td>
                  <td>{formatMoney(asMoneyNumber(row.amount), row.currency)}</td>
                  <td>{row.description}</td>
                  <td>
                    {row.status === "posted" ? (
                      <button type="button" className="danger" disabled={props.working} onClick={() => void runAction(props.working, props.setWorking, props.setError, props.setMessage, async () => { await financeApi.reverseExpense(row.id, "UI iptal"); props.onMutated(); }, "Gider iptal edildi.")}>İptal et</button>
                    ) : null}
                  </td>
                </tr>
              )) : null}
            </tbody>
          </table>
        </div>
        <FinancePager page={page} total={total} pageSize={financeApi.pageSize} onPage={setPage} loading={loading} />
      </article>
    </div>
  );
};

const LedgerPage = (props: FinancePageProps) => {
  const [page, setPage] = useState(0);
  const [rows, setRows] = useState<FinanceTransactionRow[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    void financeApi.listTransactions(page).then((result) => {
      if (!cancelled) {
        setRows(result.rows);
        setTotal(result.total);
      }
    }).catch((err: Error) => {
      if (!cancelled) {
        props.setError(err.message);
      }
    }).finally(() => {
      if (!cancelled) {
        setLoading(false);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [page, props.dataEpoch]);
  return (
    <article className="card">
      <div className="card-head">
        <h2>Finans hareketleri</h2>
        <button
          type="button"
          className="secondary"
          disabled={loading || rows.length === 0}
          onClick={() => downloadWorkbook("finans-hareketleri.xlsx", [{ name: "Hareketler", rows: [["Tarih", "Hesap", "Tip", "Tutar", "Açıklama"], ...rows.map((row) => [formatFinanceDate(row.occurred_at), row.account_name || "", ENTRY_LABEL[row.entry_type] || row.entry_type, asMoneyNumber(row.amount), row.description])] }])}
        >
          Excel
        </button>
      </div>
      <div className="table-wrap">
        <table>
          <thead><tr><th>Tarih</th><th>Hesap</th><th>Tip</th><th>Tutar</th><th>Açıklama</th></tr></thead>
          <tbody>
            <FinanceTableStatus
              loading={loading}
              empty={rows.length === 0}
              colSpan={5}
              emptyMessage="Henüz finans hareketi bulunmuyor."
            />
            {!loading ? rows.map((row) => (
              <tr key={row.id}>
                <td>{formatFinanceDate(row.occurred_at)}</td>
                <td>{row.account_name}</td>
                <td>{ENTRY_LABEL[row.entry_type] || row.entry_type}</td>
                <td>{formatMoney(asMoneyNumber(row.amount), row.currency)}</td>
                <td>{row.description}</td>
              </tr>
            )) : null}
          </tbody>
        </table>
      </div>
      <FinancePager page={page} total={total} pageSize={financeApi.pageSize} onPage={setPage} loading={loading} />
    </article>
  );
};

const AccountsPage = (props: FinancePageProps) => {
  const [rows, setRows] = useState<FinanceAccountRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [name, setName] = useState("");
  const [accountType, setAccountType] = useState("cash");
  const [currency, setCurrency] = useState<FinanceCurrency>("TRY");
  const [opening, setOpening] = useState(0);
  const [openingAt, setOpeningAt] = useState(new Date().toISOString().slice(0, 10));
  const reload = () => {
    setLoading(true);
    void financeApi.listAccounts().then(setRows).catch((err: Error) => props.setError(err.message)).finally(() => setLoading(false));
  };
  useEffect(reload, [props.dataEpoch]);
  const branchId = props.session.branchId;
  return (
    <div className="content-grid">
      <form className="card form-card" onSubmit={(event) => {
        event.preventDefault();
        if (props.working) {
          return;
        }
        if (!branchId && props.session.role !== "admin") {
          props.setError("Şube gerekli.");
          return;
        }
        const targetBranch = branchId || props.session.branchId;
        if (!targetBranch) {
          props.setError("Admin için şube bağlamı yok; şube yöneticisi ile hesap açın veya mevcut hesabı kullanın.");
          return;
        }
        void runAction(props.working, props.setWorking, props.setError, props.setMessage, async () => {
          await financeApi.createAccount({
            branchId: targetBranch,
            name,
            accountType,
            currency,
            openingBalance: opening,
            openingBalanceAt: openingAt,
          });
          setName("");
          setOpening(0);
          props.onMutated();
        }, "Hesap eklendi.");
      }}>
        <h2>Yeni hesap</h2>
        <p className="subtext">Bakiye, açılış tutarı ile açılış tarihinden sonraki hareketlerin toplamıdır. Para birimi sonradan değiştirilemez.</p>
        <label>Ad<input value={name} onChange={(event) => setName(event.target.value)} required /></label>
        <label>
          Tip
          <select value={accountType} onChange={(event) => setAccountType(event.target.value)}>
            <option value="cash">Kasa</option>
            <option value="bank">Banka</option>
            <option value="pos">POS</option>
          </select>
        </label>
        <label>
          Para birimi
          <select value={currency} onChange={(event) => setCurrency(event.target.value as FinanceCurrency)}>
            {FINANCE_CURRENCIES.map((code) => <option key={code} value={code}>{code}</option>)}
          </select>
        </label>
        <label>Açılış bakiyesi<input type="number" step="0.01" value={opening || ""} onChange={(event) => setOpening(Number(event.target.value))} /></label>
        <label>Açılış tarihi<input type="date" value={openingAt} onChange={(event) => setOpeningAt(event.target.value)} /></label>
        <button type="submit" disabled={props.working}>{props.working ? "Kaydediliyor..." : "Hesap oluştur"}</button>
      </form>
      <article className="card">
        <h2>Hesaplar</h2>
        <div className="table-wrap">
          <table>
            <thead><tr><th>Ad</th><th>Tip</th><th>Açılış</th><th>Bakiye</th><th></th></tr></thead>
            <tbody>
              <FinanceTableStatus
                loading={loading}
                empty={rows.length === 0}
                colSpan={5}
                emptyMessage="Henüz kasa veya banka hesabı bulunmuyor."
              />
              {!loading ? rows.map((row) => (
                <tr key={row.id}>
                  <td>{row.name}</td>
                  <td>{ACCOUNT_TYPE_LABEL[row.account_type]}</td>
                  <td>{formatMoney(asMoneyNumber(row.opening_balance), row.currency)} ({formatFinanceDate(row.opening_balance_at)})</td>
                  <td>{formatMoney(asMoneyNumber(row.balance), row.currency)}</td>
                  <td>
                    <button type="button" className="secondary" disabled={props.working} onClick={() => void runAction(props.working, props.setWorking, props.setError, props.setMessage, async () => { await financeApi.setAccountActive(row.id, !row.is_active); props.onMutated(); }, row.is_active ? "Hesap pasifleştirildi." : "Hesap aktifleştirildi.")}>
                      {row.is_active ? "Pasifleştir" : "Aktifleştir"}
                    </button>
                  </td>
                </tr>
              )) : null}
            </tbody>
          </table>
        </div>
      </article>
    </div>
  );
};

const CustomersPage = (props: FinancePageProps) => (
  <LeadFinanceHub
    session={props.session}
    leads={props.leads}
    teachers={props.teachers}
    rates={props.rates}
    working={props.working}
    setWorking={props.setWorking}
    setError={props.setError}
    setMessage={props.setMessage}
    dataEpoch={props.dataEpoch}
    onMutated={props.onMutated}
  />
);

const REPORT_COLUMNS: Record<FinanceReportKey, Array<{ key: string; label: string }>> = {
  sales: [
    { key: "sale_date", label: "Tarih" },
    { key: "branch_name", label: "Şube" },
    { key: "staff_name", label: "Personel" },
    { key: "service_name", label: "Hizmet" },
    { key: "customer_name", label: "Müşteri" },
    { key: "list_amount", label: "Brüt satış" },
    { key: "discount_amount", label: "İndirim" },
    { key: "net_amount", label: "Net satış" },
    { key: "currency", label: "Para birimi" },
  ],
  collections: [
    { key: "paid_date", label: "Tarih" },
    { key: "branch_name", label: "Şube" },
    { key: "customer_name", label: "Müşteri" },
    { key: "sale_id", label: "Satış" },
    { key: "method_name", label: "Ödeme yöntemi" },
    { key: "account_name", label: "Hesap" },
    { key: "amount", label: "Tutar" },
    { key: "currency", label: "Para birimi" },
  ],
  expenses: [
    { key: "expense_date", label: "Tarih" },
    { key: "branch_name", label: "Şube" },
    { key: "category_name", label: "Kategori" },
    { key: "account_name", label: "Hesap" },
    { key: "amount", label: "Tutar" },
    { key: "currency", label: "Para birimi" },
  ],
  receivables: [
    { key: "customer_name", label: "Müşteri" },
    { key: "net_amount", label: "Toplam satış" },
    { key: "collected_amount", label: "Tahsilat" },
    { key: "refunded_amount", label: "İade" },
    { key: "outstanding_amount", label: "Kalan" },
    { key: "overdue_amount", label: "Gecikmiş" },
    { key: "currency", label: "Para birimi" },
  ],
  cash_flow: [
    { key: "currency", label: "Para birimi" },
    { key: "collected_amount", label: "Tahsilat" },
    { key: "refunded_amount", label: "İade" },
    { key: "expense_amount", label: "Gider" },
    { key: "net_cash_amount", label: "Net nakit" },
  ],
  branches: [
    { key: "branch_name", label: "Şube" },
    { key: "currency", label: "Para birimi" },
    { key: "net_amount", label: "Satış" },
    { key: "collected_amount", label: "Tahsilat" },
    { key: "expense_amount", label: "Gider" },
    { key: "net_cash_amount", label: "Net nakit" },
    { key: "outstanding_amount", label: "Açık alacak" },
  ],
  services: [
    { key: "service_name", label: "Hizmet" },
    { key: "currency", label: "Para birimi" },
    { key: "sale_count", label: "Satış adedi" },
    { key: "net_amount", label: "Satış tutarı" },
    { key: "collected_amount", label: "Tahsilat" },
  ],
  staff: [
    { key: "staff_name", label: "Personel" },
    { key: "currency", label: "Para birimi" },
    { key: "sale_count", label: "Satış adedi" },
    { key: "net_amount", label: "Satış tutarı" },
    { key: "collected_amount", label: "Tahsilat" },
  ],
  overdue: [
    { key: "customer_name", label: "Müşteri" },
    { key: "installment_title", label: "Taksit" },
    { key: "due_date", label: "Vade" },
    { key: "remaining_amount", label: "Tutar" },
    { key: "days_overdue", label: "Gecikme günü" },
    { key: "currency", label: "Para birimi" },
  ],
};

const REPORT_TITLES: Record<FinanceReportKey, string> = {
  sales: "Satış Raporu",
  collections: "Tahsilat Raporu",
  expenses: "Gider Raporu",
  receivables: "Cari / Alacak Raporu",
  cash_flow: "Nakit Akışı",
  branches: "Şube Performansı",
  services: "Hizmet Performansı",
  staff: "Personel Satış Performansı",
  overdue: "Gecikmiş Alacaklar",
};

const REPORT_CSV_NAMES: Record<FinanceReportKey, string> = {
  sales: "finans-satis-raporu",
  collections: "finans-tahsilat-raporu",
  expenses: "finans-gider-raporu",
  receivables: "finans-cari-alacak-raporu",
  cash_flow: "finans-nakit-akisi",
  branches: "finans-sube-performansi",
  services: "finans-hizmet-performansi",
  staff: "finans-personel-satis",
  overdue: "finans-gecikmis-alacaklar",
};

const reportSheetRows = (
  columns: Array<{ key: string; label: string }>,
  rows: Array<Record<string, string | number | null>>,
): SpreadsheetCell[][] => [
  columns.map((col) => col.label),
  ...rows.map((row) => columns.map((col) => formatReportCell(col.key, row[col.key]))),
];

const ReportsPage = (props: FinancePageProps) => {
  const [payload, setPayload] = useState<FinanceReportsPayload | null>(null);
  const [reportKey, setReportKey] = useState<FinanceReportKey>("sales");
  const [section, setSection] = useState<"reports" | "audit">("reports");
  const [branches, setBranches] = useState<Array<{ id: string; name: string }>>([]);
  const [branchId, setBranchId] = useState(props.session.role === "admin" ? "" : props.session.branchId || "");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [loading, setLoading] = useState(true);
  const isAdmin = props.session.role === "admin";
  const canSeeAudit = props.session.role !== "teacher";
  useEffect(() => {
    if (isAdmin) {
      void financeApi.listBranches().then(setBranches).catch((err: Error) => props.setError(err.message));
    }
  }, [isAdmin]);
  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    const selected = isAdmin ? (branchId || null) : props.session.branchId;
    void financeApi.getReports(selected, from || null, to || null)
      .then((data) => {
        if (!cancelled) {
          setPayload(data);
        }
      })
      .catch((err: Error) => {
        if (!cancelled) {
          props.setError(err.message || "Finans raporları yüklenemedi.");
        }
      })
      .finally(() => {
        if (!cancelled) {
          setLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [branchId, from, isAdmin, props.dataEpoch, props.session.branchId, to]);
  const columns = REPORT_COLUMNS[reportKey];
  const rows = (payload?.[reportKey] || []) as Array<Record<string, string | number | null>>;
  return (
    <div className="content-grid">
      <div className="filter-row">
        <button type="button" className={section === "reports" ? "active-filter" : "secondary"} onClick={() => setSection("reports")}>
          Raporlar
        </button>
        {canSeeAudit ? (
          <button type="button" className={section === "audit" ? "active-filter" : "secondary"} onClick={() => setSection("audit")}>
            Audit
          </button>
        ) : null}
      </div>
      {section === "audit" && canSeeAudit ? <FinanceAuditSection setError={props.setError} refreshKey={props.dataEpoch} /> : null}
      {section === "reports" ? (
      <article className="card">
        <div className="card-head">
          <h2>Finans raporları</h2>
          <div className="action-row compact">
            <button
              type="button"
              className="secondary"
              disabled={loading || !payload}
              onClick={() => {
                if (!payload) {
                  return;
                }
                const sheets = (Object.keys(REPORT_TITLES) as FinanceReportKey[]).map((key) => ({
                  name: REPORT_TITLES[key],
                  rows: reportSheetRows(REPORT_COLUMNS[key], payload[key] || []),
                }));
                downloadWorkbook("finans-raporlari.xlsx", sheets);
              }}
            >
              Excel
            </button>
            <button
              type="button"
              className="secondary"
              disabled={loading || !payload}
              onClick={() => {
                if (!payload) {
                  return;
                }
                downloadCsv(`${REPORT_CSV_NAMES[reportKey]}.csv`, reportSheetRows(columns, rows));
              }}
            >
              CSV
            </button>
          </div>
        </div>
        <FinancePeriodFilters
          isAdmin={isAdmin}
          branches={branches}
          branchId={branchId}
          from={from}
          to={to}
          disabled={loading}
          onBranch={setBranchId}
          onFrom={setFrom}
          onTo={setTo}
        />
        <label>
          Rapor
          <select value={reportKey} disabled={loading} onChange={(event) => setReportKey(event.target.value as FinanceReportKey)}>
            {(Object.keys(REPORT_TITLES) as FinanceReportKey[]).map((key) => (
              <option key={key} value={key}>{REPORT_TITLES[key]}</option>
            ))}
          </select>
        </label>
        <p className="subtext">Excel tüm raporları, CSV ise ekrandaki seçili raporu ve aktif filtreleri dışa aktarır.</p>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                {columns.map((col) => <th key={col.key}>{col.label}</th>)}
              </tr>
            </thead>
            <tbody>
              <FinanceTableStatus
                loading={loading}
                empty={rows.length === 0}
                colSpan={columns.length}
                emptyMessage={reportKey === "sales" ? "Bu tarih aralığında satış bulunamadı." : "Bu rapor için veri bulunamadı."}
              />
              {!loading ? rows.map((row, index) => (
                <tr key={`${reportKey}-${index}`}>
                  {columns.map((col) => <td key={col.key}>{String(formatReportCell(col.key, row[col.key]) ?? "")}</td>)}
                </tr>
              )) : null}
            </tbody>
          </table>
        </div>
      </article>
      ) : null}
    </div>
  );
};

const SettingsPage = (props: FinancePageProps) => {
  const [services, setServices] = useState<FinanceLookupRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [price, setPrice] = useState(0);
  const reload = () => {
    setLoading(true);
    void financeApi.listServices().then(setServices).catch((err: Error) => props.setError(err.message)).finally(() => setLoading(false));
  };
  useEffect(reload, []);
  return (
    <div className="content-grid">
      <form className="card form-card" onSubmit={(event) => {
        event.preventDefault();
        if (props.working) {
          return;
        }
        void runAction(props.working, props.setWorking, props.setError, props.setMessage, async () => {
          await financeApi.upsertService({ name, code: code || name.toLowerCase().replace(/\s+/g, "_"), defaultPrice: price, defaultCurrency: "TRY" });
          setName("");
          setCode("");
          setPrice(0);
          reload();
        }, "Hizmet kaydedildi.");
      }}>
        <h2>Hizmet kataloğu</h2>
        <label>Kod<input value={code} onChange={(event) => setCode(event.target.value)} /></label>
        <label>Ad<input value={name} onChange={(event) => setName(event.target.value)} required /></label>
        <label>Varsayılan fiyat<input type="number" step="0.01" value={price || ""} onChange={(event) => setPrice(Number(event.target.value))} /></label>
        <button type="submit" disabled={props.working}>{props.working ? "Kaydediliyor..." : "Hizmet ekle"}</button>
      </form>
      <article className="card">
        <h2>Üniversite bursları</h2>
        <p className="subtext">Burs, satış indirimi değildir. Aday bazında kaydedilir.</p>
      </article>
      <article className="card">
        <h2>Hizmetler</h2>
        <div className="table-wrap">
          <table>
            <thead><tr><th>Kod</th><th>Ad</th><th>Fiyat</th></tr></thead>
            <tbody>
              <FinanceTableStatus
                loading={loading}
                empty={services.length === 0}
                colSpan={3}
                emptyMessage="Henüz hizmet kaydı bulunmuyor."
              />
              {!loading ? services.map((row) => (
                <tr key={row.id}><td>{row.code}</td><td>{row.name}</td><td>{formatMoney(asMoneyNumber(row.default_price), row.default_currency || "TRY")}</td></tr>
              )) : null}
            </tbody>
          </table>
        </div>
      </article>
    </div>
  );
};

const LegacyPage = (props: FinancePageProps) => {
  const [page, setPage] = useState(0);
  const [rows, setRows] = useState<FinanceLegacyRow[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    void financeApi.listLegacy(page).then((result) => {
      if (!cancelled) {
        setRows(result.rows);
        setTotal(result.total);
      }
    }).catch((err: Error) => {
      if (!cancelled) {
        props.setError(err.message);
      }
    }).finally(() => {
      if (!cancelled) {
        setLoading(false);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [page]);
  return (
    <article className="card">
      <h2>Eski taksitler (salt okunur)</h2>
      <p className="subtext">Eski taksit kayıtları yalnızca görüntülenir. Yeni işlemler finans modülünden yapılır. Üniversite bursları satış indirimi değildir ve aday kartından yönetilir.</p>
      <div className="table-wrap">
        <table>
          <thead><tr><th>Aday</th><th>Başlık</th><th>Tutar</th><th>Vade</th><th>Ödendi</th></tr></thead>
          <tbody>
            <FinanceTableStatus
              loading={loading}
              empty={rows.length === 0}
              colSpan={5}
              emptyMessage="Eski taksit kaydı bulunmuyor."
            />
            {!loading ? rows.map((row) => (
              <tr key={row.id}>
                <td>{row.lead_name || row.lead_id}</td>
                <td>{row.title}</td>
                <td>{formatMoney(row.amount, row.currency)}</td>
                <td>{formatFinanceDate(row.due_date)}</td>
                <td>{row.is_paid ? "Evet" : "Hayır"}</td>
              </tr>
            )) : null}
          </tbody>
        </table>
      </div>
      <FinancePager page={page} total={total} pageSize={financeApi.pageSize} onPage={setPage} loading={loading} />
    </article>
  );
};
