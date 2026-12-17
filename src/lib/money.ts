import type { FinanceCurrency } from "../types/crm";

export type { FinanceCurrency };

export const FINANCE_CURRENCIES: FinanceCurrency[] = ["TRY", "USD", "EUR", "GBP"];

export const CURRENCY_LABELS: Record<FinanceCurrency, string> = {
  TRY: "Türk Lirası",
  USD: "Dolar",
  EUR: "Euro",
  GBP: "Sterlin",
};

export const CURRENCY_SYMBOLS: Record<FinanceCurrency, string> = {
  TRY: "₺",
  USD: "$",
  EUR: "€",
  GBP: "£",
};

export const isFinanceCurrency = (value: unknown): value is FinanceCurrency =>
  FINANCE_CURRENCIES.includes(String(value || "") as FinanceCurrency);

export const normalizeCurrency = (value: unknown): FinanceCurrency =>
  isFinanceCurrency(value) ? value : "TRY";

export const formatMoney = (amount: number, currency: FinanceCurrency = "TRY") => {
  const normalized = Number(amount) || 0;
  const formatted = normalized.toLocaleString("tr-TR", {
    minimumFractionDigits: currency === "TRY" ? 0 : 2,
    maximumFractionDigits: 2,
  });
  return `${CURRENCY_SYMBOLS[currency]}${formatted}`;
};

export type ExchangeRates = {
  source: string;
  updatedAt: string;
  tryPerUnit: Record<FinanceCurrency, number>;
};

export const EMPTY_EXCHANGE_RATES: ExchangeRates = {
  source: "",
  updatedAt: "",
  tryPerUnit: {
    TRY: 1,
    USD: 0,
    EUR: 0,
    GBP: 0,
  },
};

export const asFxRate = (value: unknown) => {
  const rate = Number(value);
  if (!Number.isFinite(rate) || rate <= 0) {
    return 0;
  }
  return Math.round(rate * 1e8) / 1e8;
};

export const toTry = (amount: number, currency: FinanceCurrency, rates: ExchangeRates) => {
  const rate = rates.tryPerUnit[currency] || (currency === "TRY" ? 1 : 0);
  return (Number(amount) || 0) * rate;
};

export const formatMoneyWithTry = (
  amount: number,
  currency: FinanceCurrency,
  rates: ExchangeRates,
) => {
  const original = formatMoney(amount, currency);
  if (currency === "TRY" || !rates.tryPerUnit[currency]) {
    return original;
  }
  return `${original} · ${formatMoney(toTry(amount, currency, rates), "TRY")}`;
};
