import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import type { AuthSession, CrmUser, Lead } from "../../../types/crm";
import { LeadLookupBar } from "../../../components/LeadLookupBar";
import { PaymentPlanForm } from "../../../components/PaymentPlanForm";
import { EMPTY_LEAD_LOOKUP, type LeadLookupState } from "../../../lib/leadLookup";
import { DATE_INPUT_MIN, todayDateKey, toDateKey } from "../../../lib/calendarEvents";
import { addMonthsToDateKey, buildPaymentAllocations, distributeAmountsWithFloors } from "../../../lib/paymentPlan";
import {
  asFxRate,
  FINANCE_CURRENCIES,
  formatMoney,
  type ExchangeRates,
  type FinanceCurrency,
} from "../../../lib/money";
import { asMoneyNumber, financeApi } from "../financeApi";
import {
  formatFinanceDate,
  INSTALLMENT_STATUS_LABELS,
  POSTED_STATUS_LABELS,
  SALE_STATUS_LABELS,
} from "../formatDisplay";
import type {
  FinanceAccountRow,
  FinanceInstallmentRow,
  FinanceLookupRow,
  FinancePaymentRow,
  FinanceSaleRow,
} from "../types";
import { FinanceEmptyState, FinanceTableStatus } from "./FinanceEmptyState";
import { FinancePager } from "./FinancePager";
import { LeadFinanceSummaryCard } from "./LeadFinanceSummaryCard";

type HubProps = {
  session: AuthSession;
  leads: Lead[];
  teachers: CrmUser[];
  rates: ExchangeRates;
  working: boolean;
  setWorking: (value: boolean) => void;
  setError: (value: string) => void;
  setMessage: (value: string) => void;
  dataEpoch: number;
  onMutated: () => void;
};

type HubTab = "sales" | "collect" | "installments";
type SalesForm = "none" | "create" | "plan" | "edit";
type CollectForm = "none" | "collect" | "refund";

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

function toDateInput(iso: string) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return "";
  }
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function dateInputToIso(value: string) {
  if (!value) {
    return "";
  }
  const parsed = new Date(value.length === 10 ? `${value}T12:00:00` : value);
  return Number.isNaN(parsed.getTime()) ? "" : parsed.toISOString();
}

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

export const LeadFinanceHub = (props: HubProps) => {
  const [lookup, setLookup] = useState<LeadLookupState>(EMPTY_LEAD_LOOKUP);
  const [leadId, setLeadId] = useState<number | null>(null);
  const [tab, setTab] = useState<HubTab>("sales");
  const lead = props.leads.find((item) => item.id === leadId) || null;

  return (
    <div className="lead-finance-hub">
      <article className="card lead-finance-pick">
        <h2>Cari / aday finans</h2>
        <p className="subtext">Öğrenciyi seçin; satış, tahsilat, iade ve taksitleri bu ekrandan yönetin.</p>
        <LeadLookupBar
          lookup={lookup}
          leads={props.leads}
          teachers={props.teachers}
          variant="form"
          hideTeacher
          leadValue={leadId != null ? String(leadId) : ""}
          emptyLeadOption={{ value: "", label: "Aday seçin" }}
          onLeadChange={(value) => {
            setLeadId(value ? Number(value) : null);
            setTab("sales");
          }}
          onLookupChange={setLookup}
        />
      </article>
      {!lead ? (
        <FinanceEmptyState message="Önce bir aday seçin. Seçince satış açabilir, tahsilat ve iade yapabilirsiniz." />
      ) : (
        <>
          <LeadFinanceSummaryCard leadId={lead.id} leadName={lead.fullName} refreshKey={props.dataEpoch} />
          <div className="lead-finance-toolbar">
            <div className="tab-strip">
              <button type="button" className={tab === "sales" ? "active" : ""} onClick={() => setTab("sales")}>Satışlar</button>
              <button type="button" className={tab === "collect" ? "active" : ""} onClick={() => setTab("collect")}>Tahsilat / İade</button>
              <button type="button" className={tab === "installments" ? "active" : ""} onClick={() => setTab("installments")}>Taksitler</button>
            </div>
          </div>
          {tab === "sales" ? <LeadSalesPanel key={lead.id} lead={lead} lookup={lookup} onLookupChange={setLookup} {...props} /> : null}
          {tab === "collect" ? <LeadCollectPanel key={lead.id} lead={lead} {...props} /> : null}
          {tab === "installments" ? <LeadInstallmentsPanel key={lead.id} lead={lead} {...props} /> : null}
        </>
      )}
    </div>
  );
};

const LeadSalesPanel = (props: HubProps & { lead: Lead; lookup: LeadLookupState; onLookupChange: (next: LeadLookupState) => void }) => {
  const [page, setPage] = useState(0);
  const [rows, setRows] = useState<FinanceSaleRow[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [services, setServices] = useState<FinanceLookupRow[]>([]);
  const [form, setForm] = useState<SalesForm>("none");
  const [serviceId, setServiceId] = useState("");
  const [listAmount, setListAmount] = useState(0);
  const [discount, setDiscount] = useState(0);
  const [currency, setCurrency] = useState<FinanceCurrency>("TRY");
  const [notes, setNotes] = useState("");
  const [saleDate, setSaleDate] = useState(todayDateKey());
  const [draftId, setDraftId] = useState<number | null>(null);
  const [planNet, setPlanNet] = useState(0);
  const [editingSale, setEditingSale] = useState<FinanceSaleRow | null>(null);
  const [planRows, setPlanRows] = useState<SalePlanRow[]>([]);
  const [paymentEdits, setPaymentEdits] = useState<SalePaymentEdit[]>([]);
  const [planReady, setPlanReady] = useState(true);
  const [saveError, setSaveError] = useState("");
  const editingSaleIdRef = useRef<number | null>(null);
  const lastDistributedNetRef = useRef<number | null>(null);
  const editorRef = useRef<HTMLFormElement | null>(null);
  const fx = currency === "TRY" ? 1 : props.rates.tryPerUnit[currency];
  const netAmount = asMoneyNumber(listAmount - discount);
  const selectedService = services.find((item) => item.id === serviceId);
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

  const resetCreateFields = () => {
    setListAmount(0);
    setDiscount(0);
    setServiceId("");
    setNotes("");
    setSaleDate(todayDateKey());
    setCurrency("TRY");
  };

  const closeForms = () => {
    editingSaleIdRef.current = null;
    lastDistributedNetRef.current = null;
    setForm("none");
    setDraftId(null);
    setPlanNet(0);
    setEditingSale(null);
    setPlanRows([]);
    setPaymentEdits([]);
    setPlanReady(true);
    setSaveError("");
    resetCreateFields();
  };

  const openCreate = () => {
    editingSaleIdRef.current = null;
    lastDistributedNetRef.current = null;
    setDraftId(null);
    setPlanNet(0);
    setEditingSale(null);
    setPlanRows([]);
    setPaymentEdits([]);
    setPlanReady(true);
    setSaveError("");
    resetCreateFields();
    setForm("create");
  };

  const openPlan = (row: FinanceSaleRow) => {
    editingSaleIdRef.current = null;
    setEditingSale(null);
    setPlanRows([]);
    setPaymentEdits([]);
    setSaveError("");
    setDraftId(row.id);
    setPlanNet(asMoneyNumber(row.net_amount));
    setCurrency(row.currency);
    setSaleDate(toDateKey(row.sale_date || "") || todayDateKey());
    setForm("plan");
  };

  const openEditSale = (row: FinanceSaleRow) => {
    const saleId = row.id;
    editingSaleIdRef.current = saleId;
    lastDistributedNetRef.current = null;
    setSaveError("");
    setDraftId(null);
    setPlanNet(0);
    setEditingSale(row);
    setListAmount(asMoneyNumber(row.list_amount));
    setDiscount(asMoneyNumber(row.discount_amount));
    setCurrency(row.currency);
    setNotes(row.notes || "");
    setSaleDate(toDateKey(row.sale_date || "") || todayDateKey());
    setServiceId("");
    setPlanRows([]);
    setPaymentEdits([]);
    setPlanReady(row.status !== "confirmed");
    setForm("edit");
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
      setSaveError(err.message);
    });
  };

  const applyNetDistribution = (nextRows: SalePlanRow[]) => {
    if (nextRows.length === 0) {
      if (!(netAmount > 0)) {
        return nextRows;
      }
      return distributeAmountsWithFloors([{
        key: `new-${Date.now()}`,
        title: "1. Taksit",
        dueDate: saleDate || todayDateKey(),
        expectedAmount: netAmount,
        collectedAmount: 0,
      }], netAmount);
    }
    return distributeAmountsWithFloors(nextRows, netAmount);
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

  const reload = () => {
    setLoading(true);
    void financeApi.listSales(page, "all", props.lead.id).then((result) => {
      setRows(result.rows);
      setTotal(result.total);
    }).catch((err: Error) => props.setError(err.message)).finally(() => setLoading(false));
  };
  useEffect(reload, [page, props.lead.id, props.dataEpoch]);
  useEffect(() => {
    void financeApi.listServices().then(setServices).catch(() => undefined);
  }, []);
  useEffect(() => {
    if (form !== "edit" || !editingSale) {
      return;
    }
    editorRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [form, editingSale?.id]);
  useEffect(() => {
    if (form !== "edit" || !editingSale || editingSale.status !== "confirmed" || !planReady) {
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
  }, [form, editingSale?.id, editingSale?.status, netAmount, planReady]);

  const submitCreate = (event: FormEvent) => {
    event.preventDefault();
    if (props.working) {
      return;
    }
    if (currency !== "TRY" && !(fx > 0)) {
      props.setError("Seçilen para birimi için kur yüklenemedi.");
      return;
    }
    void runAction(props.working, props.setWorking, props.setError, props.setMessage, async () => {
      const items = selectedService
        ? [{ service_id: selectedService.id, description: selectedService.name, quantity: 1, unit_price: listAmount }]
        : [{ description: "Satış", quantity: 1, unit_price: listAmount }];
      const id = await financeApi.createSale({
        leadId: props.lead.id,
        saleDate: saleDate || todayDateKey(),
        listAmount,
        discountAmount: discount,
        currency,
        fxRateToTry: fx,
        notes,
        items,
      });
      setDraftId(id);
      setPlanNet(Math.max(0, netAmount));
      resetCreateFields();
      setForm("plan");
      props.onMutated();
    }, "Taslak satış oluşturuldu. Ödeme planını onaylayın.");
  };

  const submitEdit = (event: FormEvent) => {
    event.preventDefault();
    if (props.working || !editingSale) {
      return;
    }
    setSaveError("");
    const installmentPayload = planRows
      .map((row) => ({
        id: row.id && row.id > 0 ? row.id : undefined,
        title: row.title.trim() || "Taksit",
        expected_amount: asMoneyNumber(row.expectedAmount),
        due_date: row.dueDate || "",
      }))
      .filter((row) => row.expected_amount > 0 || row.id != null);
    if (editingSale.status === "confirmed") {
      if (!planReady) {
        setSaveError("Taksit planı hâlâ yükleniyor. Bir saniye sonra tekrar deneyin.");
        return;
      }
      const validPlan = installmentPayload.filter((row) => row.expected_amount > 0);
      if (validPlan.length < 1) {
        setSaveError("Onaylı satışta en az bir taksit gerekir. Taksit ekle veya Planı nete eşitle.");
        return;
      }
      const planTotal = asMoneyNumber(validPlan.reduce((sum, row) => sum + row.expected_amount, 0));
      if (Math.abs(planTotal - netAmount) > 0.009) {
        setSaveError(`Taksit toplamı (${planTotal}) net tutara (${netAmount}) eşit olmalıdır. "Planı nete eşitle"ye basın.`);
        return;
      }
      if (netAmount < collectedTotal) {
        setSaveError("Net tutar tahsilattan küçük olamaz.");
        return;
      }
      if (planRows.some((row) => asMoneyNumber(row.expectedAmount) < asMoneyNumber(row.collectedAmount))) {
        setSaveError("Taksit tutarı o satırın tahsilatından küçük olamaz.");
        return;
      }
      if (validPlan.some((row) => !row.due_date)) {
        setSaveError("Her taksit için vade tarihi girin.");
        return;
      }
    }
    const saleDateKey = toDateKey(saleDate) || saleDate || todayDateKey();
    void runAction(props.working, props.setWorking, setSaveError, props.setMessage, async () => {
      const items = selectedService
        ? [{ service_id: selectedService.id, description: selectedService.name, quantity: 1, unit_price: listAmount }]
        : [{ description: "Satış", quantity: 1, unit_price: listAmount }];
      await financeApi.updateSale({
        saleId: editingSale.id,
        leadId: props.lead.id,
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
      closeForms();
      props.onMutated();
    }, "Satış güncellendi.");
  };

  return (
    <>
      {form === "create" ? (
        <form className="card form-card" noValidate onSubmit={submitCreate}>
          <div className="card-head">
            <h2>Yeni satış</h2>
            <button type="button" className="secondary" onClick={closeForms} disabled={props.working}>Kapat</button>
          </div>
          <p className="subtext">{props.lead.fullName}</p>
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
              <button key={code} type="button" className={currency === code ? "active-filter" : "secondary"} onClick={() => setCurrency(code)}>
                {code}
              </button>
            ))}
          </div>
          <label>
            Not
            <textarea value={notes} onChange={(event) => setNotes(event.target.value)} />
          </label>
          <div className="action-row compact">
            <button type="submit" disabled={props.working}>{props.working ? "Kaydediliyor..." : "Taslak oluştur"}</button>
            <button type="button" className="secondary" onClick={closeForms} disabled={props.working}>Vazgeç</button>
          </div>
        </form>
      ) : null}
      {form === "plan" && draftId ? (
        <>
          <div className="lead-finance-form-bar">
            <p className="subtext">Ödeme planını onaylayın — {props.lead.fullName}</p>
            <button type="button" className="secondary" onClick={closeForms} disabled={props.working}>Kapat</button>
          </div>
          <PaymentPlanForm
            key={draftId}
            lookup={props.lookup}
            leads={props.leads}
            teachers={props.teachers}
            leadId={props.lead.id}
            working={props.working}
            rates={props.rates}
            hideSingle
            hideLeadLookup
            lockedCurrency={currency}
            initialTotal={planNet}
            initialSaleDate={saleDate}
            onLeadChange={() => undefined}
            onLookupChange={props.onLookupChange}
            onCreatePlan={async (items, planCurrency) => {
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
                closeForms();
                props.onMutated();
              }, "Satış onaylandı.");
              return true;
            }}
            onCreateSingle={async () => false}
          />
        </>
      ) : null}
      {form === "edit" && editingSale ? (
        <form ref={editorRef} className="card sale-editor" noValidate onSubmit={submitEdit}>
          <div className="sale-editor-head">
            <div>
              <h2>{editingSale.status === "confirmed" ? "Satışı düzenle" : "Taslak satışı düzenle"}</h2>
              <p className="subtext">
                {props.lead.fullName}
                {" · "}
                {SALE_STATUS_LABELS[editingSale.status] || editingSale.status}
                {editingSale.status === "draft" ? " · Ödeme planı için kaydettikten sonra listeden Planı onayla." : ""}
              </p>
            </div>
            <button type="button" className="secondary" onClick={closeForms} disabled={props.working}>Kapat</button>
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
              <p className="subtext">Tarih ve not değiştirilebilir. Tutarı değiştirmek için Tahsilat / İade sekmesinden iptal edip yeniden kaydedin.</p>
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
            <button type="submit" disabled={props.working || (editingSale.status === "confirmed" && confirmedEditBlocked)}>
              {props.working ? "Kaydediliyor..." : "Değişiklikleri kaydet"}
            </button>
            <button type="button" className="secondary" onClick={closeForms} disabled={props.working}>
              Vazgeç
            </button>
          </div>
        </form>
      ) : null}
      <article className="card">
        <div className="card-head">
          <h2>Bu adayın satışları</h2>
          <button type="button" onClick={openCreate} disabled={props.working || form === "create"}>Yeni satış</button>
        </div>
        <div className="table-wrap">
          <table>
            <thead><tr><th>Tarih</th><th>Durum</th><th>Net</th><th>Tahsilat</th><th>Kalan</th><th></th></tr></thead>
            <tbody>
              <FinanceTableStatus loading={loading} empty={rows.length === 0} colSpan={6} emptyMessage="Bu adayda satış yok." />
              {!loading ? rows.map((row) => (
                <tr key={row.id} className={editingSale?.id === row.id ? "is-editing" : ""}>
                  <td>{formatFinanceDate(row.sale_date)}</td>
                  <td>{SALE_STATUS_LABELS[row.status] || row.status}</td>
                  <td>{formatMoney(asMoneyNumber(row.net_amount), row.currency)}</td>
                  <td>{formatMoney(asMoneyNumber(row.collected_amount), row.currency)}</td>
                  <td>{formatMoney(asMoneyNumber(row.outstanding_amount), row.currency)}</td>
                  <td>
                    <div className="action-row compact">
                      {row.status === "draft" || row.status === "confirmed" ? (
                        <button type="button" className="secondary" disabled={props.working} onClick={() => openEditSale(row)}>Düzenle</button>
                      ) : null}
                      {row.status === "draft" ? (
                        <button type="button" className="secondary" disabled={props.working} onClick={() => openPlan(row)}>Planı onayla</button>
                      ) : null}
                      <button type="button" className="danger" disabled={props.working} onClick={() => {
                        if (!window.confirm("Bu satışı çöp kutusuna taşımak istiyor musunuz?")) {
                          return;
                        }
                        void runAction(props.working, props.setWorking, props.setError, props.setMessage, async () => {
                          await financeApi.softDeleteSale(row.id);
                          if (draftId === row.id || editingSale?.id === row.id) {
                            closeForms();
                          }
                          props.onMutated();
                        }, "Satış çöp kutusuna taşındı.");
                      }}>Sil</button>
                    </div>
                  </td>
                </tr>
              )) : null}
            </tbody>
          </table>
        </div>
        <FinancePager page={page} total={total} pageSize={financeApi.pageSize} onPage={setPage} loading={loading} />
      </article>
    </>
  );
};

const LeadCollectPanel = (props: HubProps & { lead: Lead }) => {
  const [page, setPage] = useState(0);
  const [rows, setRows] = useState<FinancePaymentRow[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [form, setForm] = useState<CollectForm>("none");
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
  const sale = sales.find((item) => String(item.id) === saleId);
  const openInstallments = installments.filter((item) => asMoneyNumber(item.remaining_amount) > 0);

  const reload = () => {
    setLoading(true);
    void financeApi.listPayments(page, props.lead.id).then((result) => {
      setRows(result.rows);
      setTotal(result.total);
    }).catch((err: Error) => props.setError(err.message)).finally(() => setLoading(false));
  };
  const reloadSaleFinance = (id: number) => {
    void financeApi.listSaleInstallments(id).then(setInstallments).catch((err: Error) => props.setError(err.message));
    void financeApi.listSalePayments(id).then(setSalePayments).catch((err: Error) => props.setError(err.message));
  };
  useEffect(reload, [page, props.lead.id, props.dataEpoch]);
  useEffect(() => {
    void financeApi.listConfirmedSales(props.lead.id).then(setSales).catch(() => undefined);
    void financeApi.listAccounts().then(setAccounts).catch(() => undefined);
    void financeApi.listMethods().then(setMethods).catch(() => undefined);
  }, [props.lead.id, props.dataEpoch]);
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

  const saleSelect = (
    <label>
      Satış
      <select value={saleId} onChange={(event) => setSaleId(event.target.value)}>
        <option value="">Seçin</option>
        {sales.map((item) => (
          <option key={item.id} value={item.id}>
            #{item.id} · kalan {formatMoney(asMoneyNumber(item.outstanding_amount), item.currency)}
          </option>
        ))}
      </select>
    </label>
  );

  return (
    <>
      {form === "collect" ? (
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
              fxRateToTry: asFxRate(sale.fx_rate_to_try),
              paymentMethodId: methodId || null,
              paidAt: new Date().toISOString(),
              notes: "",
              allocations: built.allocations,
            });
            setAmount(0);
            setInstallmentId("");
            reloadSaleFinance(sale.id);
            setForm("none");
            props.onMutated();
          }, "Tahsilat kaydedildi.");
        }}>
          <div className="card-head">
            <h2>Tahsilat</h2>
            <button type="button" className="secondary" onClick={() => setForm("none")} disabled={props.working}>Kapat</button>
          </div>
          <p className="subtext">{props.lead.fullName} · Taksit seçilmezse tutar açık taksitlere vade sırasıyla dağıtılır.</p>
          {saleSelect}
          {sale ? (
            <p className="subtext">
              Tahsilat {formatMoney(asMoneyNumber(sale.collected_amount), sale.currency)} · Kalan {formatMoney(asMoneyNumber(sale.outstanding_amount), sale.currency)}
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
          <div className="action-row compact">
            <button type="submit" disabled={props.working}>{props.working ? "Kaydediliyor..." : "Tahsilat kaydet"}</button>
            <button type="button" className="secondary" onClick={() => setForm("none")} disabled={props.working}>Vazgeç</button>
          </div>
        </form>
      ) : null}
      {form === "refund" ? (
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
              fxRateToTry: asFxRate(sale.fx_rate_to_try),
              paymentId: Number(paymentId),
              notes: "",
            });
            setRefundAmount(0);
            setPaymentId("");
            reloadSaleFinance(sale.id);
            setForm("none");
            props.onMutated();
          }, "İade kaydedildi.");
        }}>
          <div className="card-head">
            <h2>İade</h2>
            <button type="button" className="secondary" onClick={() => setForm("none")} disabled={props.working}>Kapat</button>
          </div>
          <p className="subtext">{sale ? `${props.lead.fullName} · satış #${sale.id}` : "Önce bir satış seçin."}</p>
          {saleSelect}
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
          <div className="action-row compact">
            <button type="submit" disabled={props.working}>{props.working ? "Kaydediliyor..." : "İade kaydet"}</button>
            <button type="button" className="secondary" onClick={() => setForm("none")} disabled={props.working}>Vazgeç</button>
          </div>
        </form>
      ) : null}
      <article className="card">
        <div className="card-head">
          <h2>Bu adayın tahsilatları</h2>
          <div className="action-row compact">
            <button type="button" onClick={() => setForm("collect")} disabled={props.working || form === "collect"}>Tahsilat</button>
            <button type="button" className="secondary" onClick={() => setForm("refund")} disabled={props.working || form === "refund"}>İade</button>
          </div>
        </div>
        <div className="table-wrap">
          <table>
            <thead><tr><th>Tarih</th><th>Tutar</th><th>Hesap</th><th>Durum</th><th></th></tr></thead>
            <tbody>
              <FinanceTableStatus loading={loading} empty={rows.length === 0} colSpan={5} emptyMessage="Bu adayda tahsilat yok." />
              {!loading ? rows.map((row) => (
                <tr key={row.id}>
                  <td>{formatFinanceDate(row.paid_at)}</td>
                  <td>{formatMoney(asMoneyNumber(row.amount), row.currency)}</td>
                  <td>{row.account_name}</td>
                  <td>{POSTED_STATUS_LABELS[row.status] || row.status}</td>
                  <td>
                    {row.status === "posted" ? (
                      <button type="button" className="danger" disabled={props.working} onClick={() => void runAction(props.working, props.setWorking, props.setError, props.setMessage, async () => {
                        await financeApi.reversePayment(row.id, "UI iptal");
                        if (saleId) {
                          reloadSaleFinance(Number(saleId));
                        }
                        props.onMutated();
                      }, "Tahsilat iptal edildi.")}>İptal et</button>
                    ) : null}
                  </td>
                </tr>
              )) : null}
            </tbody>
          </table>
        </div>
        <FinancePager page={page} total={total} pageSize={financeApi.pageSize} onPage={setPage} loading={loading} />
      </article>
    </>
  );
};

const LeadInstallmentsPanel = (props: HubProps & { lead: Lead }) => {
  const [page, setPage] = useState(0);
  const [rows, setRows] = useState<FinanceInstallmentRow[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    setLoading(true);
    void financeApi.listInstallments(page, "all", props.lead.id).then((result) => {
      setRows(result.rows);
      setTotal(result.total);
    }).catch((err: Error) => props.setError(err.message)).finally(() => setLoading(false));
  }, [page, props.lead.id, props.dataEpoch]);
  return (
    <article className="card">
      <h2>Bu adayın taksitleri</h2>
      <div className="table-wrap">
        <table>
          <thead><tr><th>Başlık</th><th>Vade</th><th>Tutar</th><th>Kalan</th><th>Durum</th></tr></thead>
          <tbody>
            <FinanceTableStatus loading={loading} empty={rows.length === 0} colSpan={5} emptyMessage="Bu adayda taksit yok." />
            {!loading ? rows.map((row) => (
              <tr key={row.id}>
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
