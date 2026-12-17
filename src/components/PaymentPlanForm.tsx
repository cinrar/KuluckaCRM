import { useEffect, useMemo, useState } from "react";
import type { FormEvent } from "react";
import { LeadLookupBar } from "./LeadLookupBar";
import { DATE_INPUT_MIN, todayDateKey, toDateKey } from "../lib/calendarEvents";
import {
  addMonthsToDateKey,
  buildPaymentSchedule,
  formatPlanDate,
  MAX_PAYMENT_INSTALLMENTS,
  type PaymentScheduleItem,
} from "../lib/paymentPlan";
import {
  CURRENCY_LABELS,
  CURRENCY_SYMBOLS,
  FINANCE_CURRENCIES,
  formatMoney,
  formatMoneyWithTry,
  toTry,
  type ExchangeRates,
  type FinanceCurrency,
} from "../lib/money";
import type { CrmUser, Lead } from "../types/crm";
import type { LeadLookupState } from "../lib/leadLookup";

type PaymentPlanFormProps = {
  lookup: LeadLookupState;
  leads: Lead[];
  teachers: CrmUser[];
  leadId: number | null;
  working?: boolean;
  existingPaymentCount?: number;
  rates: ExchangeRates;
  onLeadChange: (leadId: number | null) => void;
  onLookupChange: (next: LeadLookupState) => void;
  onCreatePlan: (
    items: PaymentScheduleItem[],
    currency: FinanceCurrency,
  ) => Promise<boolean | void> | void;
  onCreateSingle: (input: {
    title: string;
    amount: number;
    dueDate: string;
    currency: FinanceCurrency;
  }) => Promise<boolean | void> | void;
  hideSingle?: boolean;
  hideLeadLookup?: boolean;
  lockedCurrency?: FinanceCurrency;
  initialTotal?: number;
  initialSaleDate?: string;
};

const INSTALLMENT_OPTIONS = Array.from({ length: MAX_PAYMENT_INSTALLMENTS }, (_, index) => index + 1);

export const PaymentPlanForm = ({
  lookup,
  leads,
  teachers,
  leadId,
  working,
  existingPaymentCount = 0,
  rates,
  onLeadChange,
  onLookupChange,
  onCreatePlan,
  onCreateSingle,
  hideSingle = false,
  hideLeadLookup = false,
  lockedCurrency,
  initialTotal = 0,
  initialSaleDate,
}: PaymentPlanFormProps) => {
  const startDate = toDateKey(initialSaleDate || "") || todayDateKey();
  const [currency, setCurrency] = useState<FinanceCurrency>(lockedCurrency || "TRY");
  const [totalAmount, setTotalAmount] = useState(initialTotal > 0 ? initialTotal : 0);
  const [downPayment, setDownPayment] = useState(0);
  const [installmentCount, setInstallmentCount] = useState(8);
  const [downPaymentDueDate, setDownPaymentDueDate] = useState(startDate);
  const [firstInstallmentDate, setFirstInstallmentDate] = useState(addMonthsToDateKey(startDate, 1));
  const [rows, setRows] = useState<PaymentScheduleItem[]>([]);
  const [singleTitle, setSingleTitle] = useState("");
  const [singleAmount, setSingleAmount] = useState(0);
  const [singleDueDate, setSingleDueDate] = useState(startDate);

  const plan = useMemo(
    () =>
      buildPaymentSchedule({
        totalAmount,
        downPayment,
        installmentCount,
        downPaymentDueDate,
        firstInstallmentDate,
      }),
    [totalAmount, downPayment, installmentCount, downPaymentDueDate, firstInstallmentDate],
  );

  useEffect(() => {
    setRows(plan.items);
  }, [plan.items]);

  const scheduleTotal = rows.reduce((sum, row) => sum + row.amount, 0);
  const canSavePlan = Boolean(leadId) && rows.length > 0 && !plan.error && !working;
  const moneyLabel = `${CURRENCY_LABELS[currency]} (${CURRENCY_SYMBOLS[currency]})`;

  const handlePlanSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (!canSavePlan) {
      return;
    }
    if (rows.some((row) => !(row.amount > 0) || !row.dueDate)) {
      return;
    }
    const saved = await onCreatePlan(rows, currency);
    if (saved === false) {
      return;
    }
    setTotalAmount(0);
    setDownPayment(0);
  };

  const handleSingleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (!leadId || !singleTitle.trim() || !(singleAmount > 0) || working) {
      return;
    }
    const saved = await onCreateSingle({
      title: singleTitle.trim(),
      amount: singleAmount,
      dueDate: singleDueDate,
      currency,
    });
    if (saved === false) {
      return;
    }
    setSingleTitle("");
    setSingleAmount(0);
    setSingleDueDate(startDate);
  };

  const updateRow = (key: string, patch: Partial<PaymentScheduleItem>) => {
    setRows((previous) => previous.map((row) => (row.key === key ? { ...row, ...patch } : row)));
  };

  return (
    <article className="card form-card payment-plan-card">
      <h2>Ödeme Planı / Taksit</h2>
      <p className="subtext">
        {lockedCurrency
          ? "Toplam tutarı girin, varsa peşinatı yazın. Kalan tutar taksitlere otomatik bölünür."
          : `Para birimini seçin, toplam tutarı girin, varsa peşinatı yazın. Kalan tutar 1–${MAX_PAYMENT_INSTALLMENTS} taksite otomatik bölünür; TL karşılığı güncel kurla hesaplanır.`}
      </p>

      {hideLeadLookup ? null : (
      <LeadLookupBar
        lookup={lookup}
        leads={leads}
        teachers={teachers}
        disabled={working}
        variant="form"
        hideClear
        hideTeacher
        leadLabel="Öğrenci Adayı"
        leadValue={leadId != null ? String(leadId) : ""}
        emptyLeadOption={{ value: "", label: "Seçili değil" }}
        onLeadChange={(value) => onLeadChange(value ? Number(value) : null)}
        onLookupChange={onLookupChange}
      />
      )}

      <div className="currency-picker" role="group" aria-label="Para birimi">
        {FINANCE_CURRENCIES.map((code) => (
          <button
            key={code}
            type="button"
            className={currency === code ? "active-filter" : "secondary"}
            disabled={working || Boolean(lockedCurrency)}
            onClick={() => setCurrency(code)}
          >
            {CURRENCY_SYMBOLS[code]} {CURRENCY_LABELS[code]}
          </button>
        ))}
      </div>

      {leadId && existingPaymentCount > 0 ? (
        <p className="subtext payment-plan-warning">
          Bu adayın {existingPaymentCount} mevcut taksiti var. Yeni plan ek kayıt olarak eklenecek.
        </p>
      ) : null}

      <form className="payment-plan-form" noValidate onSubmit={handlePlanSubmit}>
        <div className="payment-plan-fields">
          <label>
            Toplam tutar ({moneyLabel})
            <input
              type="number"
              min={0}
              step={currency === "TRY" ? 1 : 0.01}
              value={totalAmount || ""}
              placeholder="0"
              disabled={working}
              onChange={(event) => setTotalAmount(Number(event.target.value) || 0)}
            />
          </label>
          <label>
            Peşinat ({moneyLabel})
            <input
              type="number"
              min={0}
              step={currency === "TRY" ? 1 : 0.01}
              value={downPayment || ""}
              placeholder="Yoksa boş bırakın"
              disabled={working}
              onChange={(event) => setDownPayment(Number(event.target.value) || 0)}
            />
          </label>
          <div className="payment-plan-remaining">
            <span>Kalan tutar</span>
            <strong>{formatMoneyWithTry(Math.max(0, plan.remaining), currency, rates)}</strong>
          </div>
          <label>
            Taksit sayısı
            <select
              value={installmentCount}
              disabled={working || plan.remaining <= 0}
              onChange={(event) => setInstallmentCount(Number(event.target.value))}
            >
              {INSTALLMENT_OPTIONS.map((count) => (
                <option key={count} value={count}>
                  {count} taksit
                </option>
              ))}
            </select>
          </label>
          <label>
            Peşinat vadesi
            <input
              type="date"
              min={DATE_INPUT_MIN}
              value={downPaymentDueDate}
              disabled={working || downPayment <= 0}
              onChange={(event) => setDownPaymentDueDate(event.target.value)}
            />
          </label>
          <label>
            İlk taksit tarihi
            <input
              type="date"
              min={DATE_INPUT_MIN}
              value={firstInstallmentDate}
              disabled={working || plan.remaining <= 0}
              onChange={(event) => setFirstInstallmentDate(event.target.value)}
            />
          </label>
        </div>

        {plan.error && totalAmount > 0 ? <p className="payment-plan-error">{plan.error}</p> : null}

        {rows.length > 0 ? (
          <div className="payment-schedule">
            <div className="payment-schedule-head">
              <h3>Ödeme Takvimi</h3>
              <span>
                {rows.length} kayıt · {formatMoneyWithTry(scheduleTotal, currency, rates)}
                {plan.installmentAmount > 0
                  ? ` · Taksit ${formatMoney(plan.installmentAmount, currency)}`
                  : ""}
              </span>
            </div>
            <div className="table-wrap">
              <table className="payment-schedule-table">
                <thead>
                  <tr>
                    <th>Kalem</th>
                    <th>Vade</th>
                    <th>Tutar</th>
                    {currency === "TRY" ? null : <th>Güncel TL</th>}
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => (
                    <tr key={row.key} className={row.kind === "down_payment" ? "is-down-payment" : undefined}>
                      <td>
                        <strong>{row.title}</strong>
                        <small>{formatPlanDate(row.dueDate)}</small>
                      </td>
                      <td>
                        <input
                          type="date"
                          min={DATE_INPUT_MIN}
                          value={row.dueDate}
                          disabled={working}
                          onChange={(event) => updateRow(row.key, { dueDate: event.target.value })}
                        />
                      </td>
                      <td>
                        <input
                          type="number"
                          min={0}
                          step={0.01}
                          value={row.amount}
                          disabled={working}
                          onChange={(event) =>
                            updateRow(row.key, { amount: Number(event.target.value) || 0 })
                          }
                        />
                      </td>
                      {currency === "TRY" ? null : (
                        <td>{formatMoney(toTry(row.amount, currency, rates), "TRY")}</td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        ) : (
          <p className="subtext">Tutar girildiğinde ödeme takvimi burada oluşur.</p>
        )}

        <button type="submit" disabled={!canSavePlan}>
          {working ? "Kaydediliyor..." : `Ödeme Planını Kaydet${rows.length ? ` (${rows.length})` : ""}`}
        </button>
      </form>

      {hideSingle ? null : (
      <details className="manual-installment">
        <summary>Tek taksit ekle</summary>
        <form className="manual-installment-form" noValidate onSubmit={handleSingleSubmit}>
          <label>
            Taksit başlığı
            <input
              required
              placeholder="Kayıt ücreti / ek taksit"
              value={singleTitle}
              disabled={working}
              onChange={(event) => setSingleTitle(event.target.value)}
            />
          </label>
          <label>
            Tutar ({moneyLabel})
            <input
              type="number"
              required
              min={0}
              step={currency === "TRY" ? 1 : 0.01}
              value={singleAmount || ""}
              disabled={working}
              onChange={(event) => setSingleAmount(Number(event.target.value) || 0)}
            />
          </label>
          <label>
            Son ödeme tarihi
            <input
              type="date"
              min={DATE_INPUT_MIN}
              value={singleDueDate}
              disabled={working}
              onChange={(event) => setSingleDueDate(event.target.value)}
            />
          </label>
          <button type="submit" disabled={working || !leadId}>
            Taksit Ekle
          </button>
        </form>
      </details>
      )}
    </article>
  );
};
