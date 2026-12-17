/** Finans domain tipleri. Ekranlar bu dosyayı kullanır; App.tsx'e yığılmaz. */

export type FinanceCurrency = "TRY" | "USD" | "EUR" | "GBP";
export type FinanceAccountType = "cash" | "bank" | "pos" | "other";
export type FinanceSaleStatus = "draft" | "confirmed" | "cancelled";
export type FinancePostedStatus = "posted" | "cancelled";
export type FinanceLedgerEntryType = "payment_in" | "expense_out" | "refund_out" | "reversal";
export type FinanceInstallmentStatus = "pending" | "partial" | "paid" | "overdue";

export type FinancePageId =
  | "financeDashboard"
  | "financeSales"
  | "financeCollections"
  | "financeInstallments"
  | "financeExpenses"
  | "financeLedger"
  | "financeAccounts"
  | "financeCustomers"
  | "financeReports"
  | "financeSettings"
  | "financeLegacy";

export const FINANCE_PAGE_IDS: FinancePageId[] = [
  "financeDashboard",
  "financeSales",
  "financeCollections",
  "financeInstallments",
  "financeExpenses",
  "financeLedger",
  "financeAccounts",
  "financeCustomers",
  "financeReports",
  "financeSettings",
  "financeLegacy",
];

export const FINANCE_PAGE_LABELS: Record<FinancePageId, string> = {
  financeDashboard: "Finans Dashboard",
  financeSales: "Satışlar",
  financeCollections: "Tahsilatlar",
  financeInstallments: "Taksitler",
  financeExpenses: "Giderler",
  financeLedger: "Finans Hareketleri",
  financeAccounts: "Kasa & Bankalar",
  financeCustomers: "Cari / Aday Finans",
  financeReports: "Raporlar",
  financeSettings: "Finans Ayarları",
  financeLegacy: "Eski Taksitler",
};

export interface LeadFinanceCurrencyTotal {
  currency: FinanceCurrency;
  net_amount: string | number;
  collected_amount: string | number;
  refunded_amount: string | number;
  outstanding_amount: string | number;
}

export interface LeadFinanceInstallmentHint {
  title: string;
  due_date: string | null;
  remaining_amount: string | number;
  currency: FinanceCurrency;
}

export interface LeadFinanceSummary {
  lead_id: number;
  currencies: LeadFinanceCurrencyTotal[];
  upcoming_installment: LeadFinanceInstallmentHint | null;
  overdue_installments: LeadFinanceInstallmentHint[];
}

export interface FinanceOpsCurrencyRow extends LeadFinanceCurrencyTotal {
  expense_amount: string | number;
  net_cash_amount: string | number;
  overdue_remaining: string | number;
  overdue_count: number;
}

export interface FinanceOpsAccountRow {
  id: string;
  name: string;
  account_type: FinanceAccountType;
  currency: FinanceCurrency;
  balance: string | number;
}

export interface FinanceOpsSummary {
  currencies: FinanceOpsCurrencyRow[];
  draft_sales: number;
  accounts: FinanceOpsAccountRow[];
}

export interface PagedResult<T> {
  rows: T[];
  total: number;
}

export interface FinanceSaleRow {
  id: number;
  branch_id: string;
  lead_id: number | null;
  lead_name?: string;
  sale_date: string;
  status: FinanceSaleStatus;
  currency: FinanceCurrency;
  fx_rate_to_try: string | number;
  list_amount: string | number;
  discount_amount: string | number;
  net_amount: string | number;
  collected_amount?: string | number;
  refunded_amount?: string | number;
  outstanding_amount?: string | number;
  notes?: string;
  legacy_source?: string | null;
  is_deleted?: boolean;
  deleted_at?: string | null;
  created_at: string;
}

export interface FinanceInstallmentRow {
  id: number;
  sale_id: number;
  branch_id: string;
  lead_id: number | null;
  lead_name?: string;
  sequence: number;
  title: string;
  due_date: string | null;
  expected_amount: string | number;
  currency: FinanceCurrency;
  collected_amount?: string | number;
  remaining_amount?: string | number;
  status?: FinanceInstallmentStatus;
  legacy_installment_id?: number | null;
}

export interface FinancePaymentRow {
  id: number;
  branch_id: string;
  sale_id: number;
  lead_id: number | null;
  lead_name?: string;
  account_id: string;
  account_name?: string;
  payment_method_id: string | null;
  method_name?: string;
  paid_at: string;
  amount: string | number;
  currency: FinanceCurrency;
  fx_rate_to_try: string | number;
  status: FinancePostedStatus;
  notes: string;
}

export interface FinanceExpenseRow {
  id: number;
  branch_id: string;
  account_id: string;
  account_name?: string;
  category_id: string | null;
  category_name?: string;
  expense_date: string;
  amount: string | number;
  currency: FinanceCurrency;
  description: string;
  status: FinancePostedStatus;
}

export interface FinanceTransactionRow {
  id: number;
  branch_id: string;
  account_id: string;
  account_name?: string;
  occurred_at: string;
  entry_type: FinanceLedgerEntryType;
  amount: string | number;
  currency: FinanceCurrency;
  description: string;
  lead_id: number | null;
  sale_id: number | null;
  payment_id: number | null;
}

export interface FinanceAccountRow {
  id: string;
  branch_id: string;
  name: string;
  account_type: FinanceAccountType;
  currency: FinanceCurrency;
  opening_balance: string | number;
  opening_balance_at: string;
  is_active: boolean;
  balance?: string | number;
}

export interface FinanceLookupRow {
  id: string;
  code?: string;
  name: string;
  is_active: boolean;
  default_price?: string | number;
  default_currency?: FinanceCurrency;
}

export interface FinanceAuditRow {
  id: number;
  branch_id?: string | null;
  branch_name?: string;
  actor_name: string;
  action: string;
  entity_type: string;
  entity_id: string;
  created_at: string;
  old_values?: unknown;
  new_values?: unknown;
}

export interface FinanceLegacyRow {
  id: number;
  lead_id: number;
  lead_name?: string;
  title: string;
  amount: number;
  currency: FinanceCurrency;
  due_date: string;
  is_paid: boolean;
  paid_at: string;
}

export interface FinanceLegacyValidationRow {
  lead_id: number;
  currency: string;
  sale_id: number | null;
  old_installment_count: number;
  new_installment_count: number;
  old_expected_total: string | number;
  new_net_amount: string | number;
  old_paid_total: string | number;
  new_collected_total: string | number;
  has_mismatch: boolean;
}

export type FinanceReportKey =
  | "sales"
  | "collections"
  | "expenses"
  | "receivables"
  | "cash_flow"
  | "branches"
  | "services"
  | "staff"
  | "overdue";

export interface FinanceReportsPayload {
  kpis: FinanceOpsCurrencyRow[];
  sales: Array<Record<string, string | number | null>>;
  collections: Array<Record<string, string | number | null>>;
  expenses: Array<Record<string, string | number | null>>;
  receivables: Array<Record<string, string | number | null>>;
  cash_flow: Array<Record<string, string | number | null>>;
  branches: Array<Record<string, string | number | null>>;
  services: Array<Record<string, string | number | null>>;
  staff: Array<Record<string, string | number | null>>;
  overdue: Array<Record<string, string | number | null>>;
}
