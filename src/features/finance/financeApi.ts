import { supabase } from "../../lib/supabaseClient";
import { toDateKey } from "../../lib/calendarEvents";
import { normalizeCurrency } from "../../lib/money";
import type { FinanceCurrency } from "../../lib/money";
import type {
  FinanceAccountRow,
  FinanceAuditRow,
  FinanceExpenseRow,
  FinanceInstallmentRow,
  FinanceLegacyRow,
  FinanceLegacyValidationRow,
  FinanceLookupRow,
  FinanceOpsSummary,
  FinancePaymentRow,
  FinanceReportsPayload,
  FinanceSaleRow,
  FinanceTransactionRow,
  LeadFinanceSummary,
  PagedResult,
} from "./types";

const PAGE = 40;

const asDateParam = (value: string | null | undefined) => toDateKey(String(value || "")) || null;

const throwRpc = (error: { message: string } | null, fallback: string) => {
  if (error) {
    throw new Error(error.message || fallback);
  }
};

const relationName = (value: unknown): string => {
  if (!value) {
    return "";
  }
  if (Array.isArray(value)) {
    return String((value[0] as { full_name?: string; name?: string } | undefined)?.full_name
      || (value[0] as { name?: string } | undefined)?.name
      || "");
  }
  const rec = value as { full_name?: string; name?: string };
  return String(rec.full_name || rec.name || "");
};

export const newIdempotencyKey = () => {
  if (typeof crypto !== "undefined" && crypto.randomUUID) {
    return crypto.randomUUID();
  }
  return `fin-${Date.now()}-${Math.random().toString(36).slice(2)}`;
};

const heldIdempotencyKeys = new Map<string, string>();

const holdIdempotencyKey = (slot: string) => {
  const existing = heldIdempotencyKeys.get(slot);
  if (existing) {
    return existing;
  }
  const created = newIdempotencyKey();
  heldIdempotencyKeys.set(slot, created);
  return created;
};

const runIdempotent = async (slot: string, run: (key: string) => Promise<void>) => {
  const key = holdIdempotencyKey(slot);
  await run(key);
  heldIdempotencyKeys.delete(slot);
};

export const asMoneyNumber = (value: unknown) => {
  const amount = Number(value || 0);
  if (!Number.isFinite(amount)) {
    return 0;
  }
  return Math.round(amount * 100) / 100;
};

const rangeOf = (page: number) => {
  const from = Math.max(0, page) * PAGE;
  return { from, to: from + PAGE - 1, pageSize: PAGE };
};

export const financeApi = {
  pageSize: PAGE,

  async getOpsSummary(branchId?: string | null, from?: string | null, to?: string | null): Promise<FinanceOpsSummary> {
    const { data, error } = await supabase.rpc("get_finance_ops_summary", {
      p_branch_id: branchId || null,
      p_from: from || null,
      p_to: to || null,
    });
    throwRpc(error, "Finans özeti alınamadı.");
    return (data || { currencies: [], draft_sales: 0, accounts: [] }) as FinanceOpsSummary;
  },

  async getReports(branchId?: string | null, from?: string | null, to?: string | null): Promise<FinanceReportsPayload> {
    const { data, error } = await supabase.rpc("get_finance_reports", {
      p_branch_id: branchId || null,
      p_from: from || null,
      p_to: to || null,
    });
    throwRpc(error, "Finans raporları alınamadı.");
    return (data || {
      kpis: [],
      sales: [],
      collections: [],
      expenses: [],
      receivables: [],
      cash_flow: [],
      branches: [],
      services: [],
      staff: [],
      overdue: [],
    }) as FinanceReportsPayload;
  },

  async getLeadSummary(leadId: number): Promise<LeadFinanceSummary> {
    const { data, error } = await supabase.rpc("get_lead_finance_summary", { p_lead_id: leadId });
    throwRpc(error, "Aday finans özeti alınamadı.");
    const raw = (data || {}) as LeadFinanceSummary;
    return {
      lead_id: leadId,
      currencies: raw.currencies || [],
      upcoming_installment: raw.upcoming_installment || null,
      overdue_installments: raw.overdue_installments || [],
    };
  },

  async getTeacherDeadlines() {
    const { data, error } = await supabase.rpc("get_teacher_finance_deadlines");
    throwRpc(error, "Vade listesi alınamadı.");
    return data || [];
  },

  async getLegacyValidation(): Promise<FinanceLegacyValidationRow[]> {
    const { data, error } = await supabase.rpc("get_finance_legacy_validation");
    throwRpc(error, "Legacy doğrulama alınamadı.");
    return (data || []) as FinanceLegacyValidationRow[];
  },

  async listSales(page: number, status?: string, leadId?: number | null): Promise<PagedResult<FinanceSaleRow>> {
    const { from, to } = rangeOf(page);
    let query = supabase
      .from("finance_sale_balances")
      .select("*, leads(full_name)", { count: "exact" })
      .order("created_at", { ascending: false })
      .range(from, to);
    if (status && status !== "all") {
      query = query.eq("status", status);
    }
    if (leadId) {
      query = query.eq("lead_id", leadId);
    }
    const { data, error, count } = await query;
    throwRpc(error, "Satışlar yüklenemedi.");
    const rows = (data || []).map((row) => {
      const rec = row as Record<string, unknown>;
      return {
        ...(rec as unknown as FinanceSaleRow),
        lead_name: relationName(rec.leads),
        currency: normalizeCurrency(rec.currency),
      };
    });
    return { rows, total: count || 0 };
  },

  async listSaleInstallments(saleId: number): Promise<FinanceInstallmentRow[]> {
    const { data, error } = await supabase
      .from("finance_installment_balances")
      .select("*, leads(full_name)")
      .eq("sale_id", saleId)
      .order("sequence", { ascending: true });
    throwRpc(error, "Taksitler yüklenemedi.");
    return (data || []).map((row) => {
      const rec = row as Record<string, unknown>;
      return {
        ...(rec as unknown as FinanceInstallmentRow),
        lead_name: relationName(rec.leads),
        currency: normalizeCurrency(rec.currency),
      };
    });
  },

  async listSalePayments(saleId: number): Promise<FinancePaymentRow[]> {
    const { data, error } = await supabase
      .from("finance_payments")
      .select("*, leads(full_name), finance_accounts(name), finance_payment_methods(name)")
      .eq("sale_id", saleId)
      .eq("status", "posted")
      .order("paid_at", { ascending: true });
    throwRpc(error, "Tahsilatlar yüklenemedi.");
    return (data || []).map((row) => {
      const rec = row as Record<string, unknown>;
      return {
        ...(rec as unknown as FinancePaymentRow),
        lead_name: relationName(rec.leads),
        account_name: relationName(rec.finance_accounts),
        method_name: relationName(rec.finance_payment_methods),
        currency: normalizeCurrency(rec.currency),
      };
    });
  },

  async listBranches(): Promise<Array<{ id: string; name: string }>> {
    const { data, error } = await supabase.from("branches").select("id, name").order("name", { ascending: true });
    throwRpc(error, "Şubeler yüklenemedi.");
    return (data || []) as Array<{ id: string; name: string }>;
  },

  async listInstallments(page: number, status?: string, leadId?: number | null): Promise<PagedResult<FinanceInstallmentRow>> {
    const { from, to } = rangeOf(page);
    let query = supabase
      .from("finance_installment_balances")
      .select("*, leads(full_name)", { count: "exact" })
      .order("due_date", { ascending: true, nullsFirst: false })
      .range(from, to);
    if (status && status !== "all") {
      query = query.eq("status", status);
    }
    if (leadId) {
      query = query.eq("lead_id", leadId);
    }
    const { data, error, count } = await query;
    throwRpc(error, "Taksitler yüklenemedi.");
    const rows = (data || []).map((row) => {
      const rec = row as Record<string, unknown>;
      return {
        ...(rec as unknown as FinanceInstallmentRow),
        lead_name: relationName(rec.leads),
        currency: normalizeCurrency(rec.currency),
      };
    });
    return { rows, total: count || 0 };
  },

  async listLeadInstallments(leadId: number): Promise<FinanceInstallmentRow[]> {
    const rows: FinanceInstallmentRow[] = [];
    let page = 0;
    for (;;) {
      const batch = await this.listInstallments(page, undefined, leadId);
      rows.push(...batch.rows);
      if (batch.rows.length === 0 || rows.length >= batch.total) {
        break;
      }
      page += 1;
      if (page > 40) {
        break;
      }
    }
    return rows;
  },

  async listOpenDeadlines(): Promise<FinanceInstallmentRow[]> {
    const { data, error } = await supabase
      .from("finance_installment_balances")
      .select("*, leads(full_name)")
      .gt("remaining_amount", 0)
      .order("due_date", { ascending: true, nullsFirst: false })
      .limit(500);
    throwRpc(error, "Açık vadeler yüklenemedi.");
    return (data || []).map((row) => {
      const rec = row as Record<string, unknown>;
      return {
        ...(rec as unknown as FinanceInstallmentRow),
        lead_name: relationName(rec.leads),
        currency: normalizeCurrency(rec.currency),
      };
    });
  },

  async listPayments(page: number, leadId?: number | null): Promise<PagedResult<FinancePaymentRow>> {
    const { from, to } = rangeOf(page);
    let query = supabase
      .from("finance_payments")
      .select("*, leads(full_name), finance_accounts(name), finance_payment_methods(name), finance_sales!inner(is_deleted)", { count: "exact" })
      .eq("finance_sales.is_deleted", false)
      .order("paid_at", { ascending: false })
      .range(from, to);
    if (leadId) {
      query = query.eq("lead_id", leadId);
    }
    const { data, error, count } = await query;
    throwRpc(error, "Tahsilatlar yüklenemedi.");
    const rows = (data || []).map((row) => {
      const rec = row as Record<string, unknown>;
      return {
        ...(rec as unknown as FinancePaymentRow),
        lead_name: relationName(rec.leads),
        account_name: relationName(rec.finance_accounts),
        method_name: relationName(rec.finance_payment_methods),
        currency: normalizeCurrency(rec.currency),
      };
    });
    return { rows, total: count || 0 };
  },

  async listExpenses(page: number): Promise<PagedResult<FinanceExpenseRow>> {
    const { from, to } = rangeOf(page);
    const { data, error, count } = await supabase
      .from("finance_expenses")
      .select("*, finance_accounts(name), finance_expense_categories(name)", { count: "exact" })
      .order("expense_date", { ascending: false })
      .range(from, to);
    throwRpc(error, "Giderler yüklenemedi.");
    const rows = (data || []).map((row) => {
      const rec = row as Record<string, unknown>;
      return {
        ...(rec as unknown as FinanceExpenseRow),
        account_name: relationName(rec.finance_accounts),
        category_name: relationName(rec.finance_expense_categories),
        currency: normalizeCurrency(rec.currency),
      };
    });
    return { rows, total: count || 0 };
  },

  async listTransactions(page: number): Promise<PagedResult<FinanceTransactionRow>> {
    const { from, to } = rangeOf(page);
    const { data, error, count } = await supabase
      .from("finance_transactions")
      .select("*, finance_accounts(name)", { count: "exact" })
      .order("occurred_at", { ascending: false })
      .range(from, to);
    throwRpc(error, "Hareketler yüklenemedi.");
    const rows = (data || []).map((row) => {
      const rec = row as Record<string, unknown>;
      return {
        ...(rec as unknown as FinanceTransactionRow),
        account_name: relationName(rec.finance_accounts),
        currency: normalizeCurrency(rec.currency),
      };
    });
    return { rows, total: count || 0 };
  },

  async listAccounts(): Promise<FinanceAccountRow[]> {
    const { data, error } = await supabase
      .from("finance_account_balances")
      .select("*")
      .order("name", { ascending: true });
    throwRpc(error, "Hesaplar yüklenemedi.");
    return (data || []).map((row) => ({
      ...(row as FinanceAccountRow),
      currency: normalizeCurrency((row as FinanceAccountRow).currency),
    }));
  },

  async listMethods(): Promise<FinanceLookupRow[]> {
    const { data, error } = await supabase.from("finance_payment_methods").select("*").order("sort_order");
    throwRpc(error, "Ödeme yöntemleri yüklenemedi.");
    return (data || []) as FinanceLookupRow[];
  },

  async listCategories(): Promise<FinanceLookupRow[]> {
    const { data, error } = await supabase.from("finance_expense_categories").select("*").order("sort_order");
    throwRpc(error, "Gider kalemleri yüklenemedi.");
    return (data || []) as FinanceLookupRow[];
  },

  async listServices(): Promise<FinanceLookupRow[]> {
    const { data, error } = await supabase.from("finance_services").select("*").order("sort_order");
    throwRpc(error, "Hizmetler yüklenemedi.");
    return (data || []) as FinanceLookupRow[];
  },

  async listConfirmedSales(leadId?: number | null): Promise<FinanceSaleRow[]> {
    let query = supabase
      .from("finance_sale_balances")
      .select("*, leads(full_name)")
      .eq("status", "confirmed")
      .order("created_at", { ascending: false })
      .limit(200);
    if (leadId) {
      query = query.eq("lead_id", leadId);
    }
    const { data, error } = await query;
    throwRpc(error, "Satışlar yüklenemedi.");
    return (data || []).map((row) => {
      const rec = row as Record<string, unknown>;
      return {
        ...(rec as unknown as FinanceSaleRow),
        lead_name: relationName(rec.leads),
        currency: normalizeCurrency(rec.currency),
      };
    });
  },

  async listAudit(page: number): Promise<PagedResult<FinanceAuditRow>> {
    const { from, to } = rangeOf(page);
    const { data, error, count } = await supabase
      .from("finance_audit_logs")
      .select("id, branch_id, actor_name, action, entity_type, entity_id, created_at, old_values, new_values, branches(name)", { count: "exact" })
      .order("created_at", { ascending: false })
      .range(from, to);
    throwRpc(error, "Audit kayıtları yüklenemedi.");
    const rows = (data || []).map((row) => {
      const rec = row as Record<string, unknown>;
      return {
        id: Number(rec.id),
        branch_id: rec.branch_id ? String(rec.branch_id) : null,
        branch_name: relationName(rec.branches) || undefined,
        actor_name: String(rec.actor_name || ""),
        action: String(rec.action || ""),
        entity_type: String(rec.entity_type || ""),
        entity_id: String(rec.entity_id || ""),
        created_at: String(rec.created_at || ""),
        old_values: rec.old_values,
        new_values: rec.new_values,
      } satisfies FinanceAuditRow;
    });
    return { rows, total: count || 0 };
  },

  async listLegacy(page: number): Promise<PagedResult<FinanceLegacyRow>> {
    const { from, to } = rangeOf(page);
    const { data, error, count } = await supabase
      .from("payment_installments")
      .select("id, lead_id, title, amount, currency, due_date, is_paid, paid_at, leads(full_name)", { count: "exact" })
      .order("id", { ascending: false })
      .range(from, to);
    throwRpc(error, "Eski taksitler yüklenemedi.");
    const rows = (data || []).map((row) => {
      const rec = row as Record<string, unknown>;
      return {
        id: Number(rec.id),
        lead_id: Number(rec.lead_id),
        lead_name: relationName(rec.leads),
        title: String(rec.title || ""),
        amount: Number(rec.amount || 0),
        currency: normalizeCurrency(rec.currency),
        due_date: String(rec.due_date || ""),
        is_paid: Boolean(rec.is_paid),
        paid_at: String(rec.paid_at || ""),
      };
    });
    return { rows, total: count || 0 };
  },

  async createSale(input: {
    leadId: number;
    saleDate: string;
    listAmount: number;
    discountAmount: number;
    currency: FinanceCurrency;
    fxRateToTry: number;
    notes: string;
    items?: Array<{ service_id?: string; description: string; quantity: number; unit_price: number }>;
  }) {
    const { data, error } = await supabase.rpc("create_finance_sale", {
      p_lead_id: input.leadId,
      p_sale_date: asDateParam(input.saleDate),
      p_list_amount: input.listAmount,
      p_discount_amount: input.discountAmount,
      p_currency: input.currency,
      p_fx_rate_to_try: input.fxRateToTry,
      p_notes: input.notes || "",
      p_items: input.items || [],
    });
    throwRpc(error, "Satış oluşturulamadı.");
    return Number(data);
  },

  async updateSale(input: {
    saleId: number;
    leadId: number;
    saleDate: string;
    listAmount: number;
    discountAmount: number;
    notes: string;
    items?: Array<Record<string, unknown>>;
    installments?: Array<{ id?: number; title: string; expected_amount: number; due_date: string }>;
    payments?: Array<{ id: number; paid_at: string; notes: string }>;
  }) {
    const { error } = await supabase.rpc("update_finance_sale", {
      p_sale_id: input.saleId,
      p_lead_id: input.leadId,
      p_sale_date: asDateParam(input.saleDate),
      p_list_amount: input.listAmount,
      p_discount_amount: input.discountAmount,
      p_notes: input.notes || "",
      p_items: input.items && input.items.length > 0 ? input.items : null,
      p_installments: input.installments && input.installments.length > 0
        ? input.installments.map((row) => ({ ...row, due_date: asDateParam(row.due_date) || row.due_date || "" }))
        : null,
      p_payments: input.payments && input.payments.length > 0 ? input.payments : null,
    });
    throwRpc(error, "Satış güncellenemedi.");
  },

  async listDeletedSales(page: number): Promise<PagedResult<FinanceSaleRow>> {
    const { from, to } = rangeOf(page);
    const { data, error, count } = await supabase
      .from("finance_sales")
      .select("id, branch_id, lead_id, sale_date, status, currency, fx_rate_to_try, list_amount, discount_amount, net_amount, notes, created_at, deleted_at, is_deleted, leads(full_name)", { count: "exact" })
      .eq("is_deleted", true)
      .order("deleted_at", { ascending: false })
      .range(from, to);
    throwRpc(error, "Çöp kutusundaki satışlar yüklenemedi.");
    const rows = (data || []).map((row) => {
      const rec = row as Record<string, unknown>;
      return {
        ...(rec as unknown as FinanceSaleRow),
        lead_name: relationName(rec.leads),
        currency: normalizeCurrency(rec.currency),
      };
    });
    return { rows, total: count || 0 };
  },

  async deleteSaleDraft(saleId: number) {
    return this.softDeleteSale(saleId);
  },

  async softDeleteSale(saleId: number) {
    const { error } = await supabase.rpc("soft_delete_finance_sale", { p_sale_id: saleId });
    throwRpc(error, "Satış çöp kutusuna taşınamadı.");
  },

  async restoreSale(saleId: number) {
    const { error } = await supabase.rpc("restore_finance_sale", { p_sale_id: saleId });
    throwRpc(error, "Satış geri alınamadı.");
  },

  async confirmSale(
    saleId: number,
    installments: Array<{ title: string; expected_amount: number; due_date: string }>,
  ) {
    const { error } = await supabase.rpc("confirm_finance_sale", {
      p_sale_id: saleId,
      p_installments: installments.map((row) => ({
        ...row,
        due_date: asDateParam(row.due_date) || row.due_date || "",
      })),
    });
    throwRpc(error, "Satış onaylanamadı.");
  },

  async cancelSale(saleId: number, reason: string) {
    const { error } = await supabase.rpc("cancel_finance_sale", { p_sale_id: saleId, p_reason: reason });
    throwRpc(error, "Satış iptal edilemedi.");
  },

  async applyPayment(input: {
    saleId: number;
    accountId: string;
    amount: number;
    currency: FinanceCurrency;
    fxRateToTry: number;
    paymentMethodId: string | null;
    paidAt: string | null;
    notes: string;
    allocations?: Array<{ installment_id: number; amount: number }> | null;
  }) {
    const slot = `payment:${JSON.stringify({
      saleId: input.saleId,
      accountId: input.accountId,
      amount: input.amount,
      currency: input.currency,
      paymentMethodId: input.paymentMethodId,
      notes: input.notes,
      allocations: input.allocations ?? null,
    })}`;
    await runIdempotent(slot, async (key) => {
      const { error } = await supabase.rpc("apply_finance_payment", {
        p_sale_id: input.saleId,
        p_account_id: input.accountId,
        p_amount: input.amount,
        p_currency: input.currency,
        p_fx_rate_to_try: input.fxRateToTry,
        p_payment_method_id: input.paymentMethodId,
        p_paid_at: input.paidAt,
        p_notes: input.notes,
        p_idempotency_key: key,
        p_allocations: input.allocations && input.allocations.length > 0 ? input.allocations : null,
      });
      throwRpc(error, "Tahsilat kaydedilemedi.");
    });
  },

  async reversePayment(paymentId: number, reason: string) {
    await runIdempotent(`reverse-payment:${paymentId}:${reason}`, async (key) => {
      const { error } = await supabase.rpc("reverse_finance_payment", {
        p_payment_id: paymentId,
        p_reason: reason,
        p_idempotency_key: key,
      });
      throwRpc(error, "Tahsilat iptal edilemedi.");
    });
  },

  async applyExpense(input: {
    accountId: string;
    categoryId: string | null;
    paymentMethodId: string | null;
    expenseDate: string;
    amount: number;
    currency: FinanceCurrency;
    fxRateToTry: number;
    description: string;
  }) {
    const slot = `expense:${JSON.stringify({
      accountId: input.accountId,
      categoryId: input.categoryId,
      paymentMethodId: input.paymentMethodId,
      expenseDate: input.expenseDate,
      amount: input.amount,
      currency: input.currency,
      description: input.description,
    })}`;
    await runIdempotent(slot, async (key) => {
      const { error } = await supabase.rpc("apply_finance_expense", {
        p_account_id: input.accountId,
        p_category_id: input.categoryId,
        p_payment_method_id: input.paymentMethodId,
        p_expense_date: input.expenseDate,
        p_amount: input.amount,
        p_currency: input.currency,
        p_fx_rate_to_try: input.fxRateToTry,
        p_description: input.description,
        p_document_path: "",
        p_idempotency_key: key,
      });
      throwRpc(error, "Gider kaydedilemedi.");
    });
  },

  async reverseExpense(expenseId: number, reason: string) {
    await runIdempotent(`reverse-expense:${expenseId}:${reason}`, async (key) => {
      const { error } = await supabase.rpc("reverse_finance_expense", {
        p_expense_id: expenseId,
        p_reason: reason,
        p_idempotency_key: key,
      });
      throwRpc(error, "Gider iptal edilemedi.");
    });
  },

  async applyRefund(input: {
    saleId: number;
    accountId: string;
    amount: number;
    currency: FinanceCurrency;
    fxRateToTry: number;
    paymentId: number | null;
    notes: string;
  }) {
    const slot = `refund:${JSON.stringify({
      saleId: input.saleId,
      accountId: input.accountId,
      amount: input.amount,
      currency: input.currency,
      paymentId: input.paymentId,
      notes: input.notes,
    })}`;
    await runIdempotent(slot, async (key) => {
      const { error } = await supabase.rpc("apply_finance_refund", {
        p_sale_id: input.saleId,
        p_account_id: input.accountId,
        p_amount: input.amount,
        p_currency: input.currency,
        p_fx_rate_to_try: input.fxRateToTry,
        p_payment_id: input.paymentId,
        p_notes: input.notes,
        p_idempotency_key: key,
      });
      throwRpc(error, "İade kaydedilemedi.");
    });
  },

  async reverseRefund(refundId: number, reason: string) {
    await runIdempotent(`reverse-refund:${refundId}:${reason}`, async (key) => {
      const { error } = await supabase.rpc("reverse_finance_refund", {
        p_refund_id: refundId,
        p_reason: reason,
        p_idempotency_key: key,
      });
      throwRpc(error, "İade iptal edilemedi.");
    });
  },

  async rescheduleInstallment(installmentId: number, dueDate: string) {
    const { error } = await supabase.rpc("reschedule_finance_installment", {
      p_installment_id: installmentId,
      p_due_date: dueDate,
    });
    throwRpc(error, "Vade güncellenemedi.");
  },

  async createAccount(input: {
    branchId: string;
    name: string;
    accountType: string;
    currency: FinanceCurrency;
    openingBalance: number;
    openingBalanceAt: string;
  }) {
    const { error } = await supabase.from("finance_accounts").insert({
      branch_id: input.branchId,
      name: input.name,
      account_type: input.accountType,
      currency: input.currency,
      opening_balance: input.openingBalance,
      opening_balance_at: input.openingBalanceAt,
      is_active: true,
    });
    throwRpc(error, "Hesap oluşturulamadı.");
  },

  async setAccountActive(accountId: string, isActive: boolean) {
    const { error } = await supabase.from("finance_accounts").update({ is_active: isActive }).eq("id", accountId);
    throwRpc(error, "Hesap güncellenemedi.");
  },

  async upsertService(input: { id?: string; name: string; code: string; defaultPrice: number; defaultCurrency: FinanceCurrency }) {
    if (input.id) {
      const { error } = await supabase
        .from("finance_services")
        .update({
          name: input.name,
          default_price: input.defaultPrice,
          default_currency: input.defaultCurrency,
        })
        .eq("id", input.id);
      throwRpc(error, "Hizmet güncellenemedi.");
      return;
    }
    const { error } = await supabase.from("finance_services").insert({
      code: input.code,
      name: input.name,
      default_price: input.defaultPrice,
      default_currency: input.defaultCurrency,
    });
    throwRpc(error, "Hizmet eklenemedi.");
  },
};
