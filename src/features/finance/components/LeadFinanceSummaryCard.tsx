import { useEffect, useState } from "react";
import { formatMoney, normalizeCurrency } from "../../../lib/money";
import { financeApi, asMoneyNumber } from "../financeApi";
import { formatFinanceDate } from "../formatDisplay";
import type { LeadFinanceSummary } from "../types";

export const LeadFinanceSummaryCard = ({
  leadId,
  leadName,
  refreshKey = 0,
}: {
  leadId: number;
  leadName: string;
  refreshKey?: number;
}) => {
  const [summary, setSummary] = useState<LeadFinanceSummary | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    setSummary(null);
    setError("");
    setLoading(true);
    void financeApi
      .getLeadSummary(leadId)
      .then((data) => {
        if (!cancelled) {
          setSummary(data);
        }
      })
      .catch((err: Error) => {
        if (!cancelled) {
          setError(err.message);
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
  }, [leadId, refreshKey]);

  return (
    <article className="card">
      <div className="card-head">
        <h2>Finans özeti</h2>
        <span className="subtext">{leadName}</span>
      </div>
      {error ? <p className="payment-plan-error">{error}</p> : null}
      {loading ? <p className="subtext">Yükleniyor…</p> : null}
      {summary ? (
        <>
          {(summary.currencies || []).length === 0 ? (
            <p className="subtext">Bu aday için onaylı satış yok.</p>
          ) : (
            <div className="lead-finance-kpis">
              {summary.currencies.map((row) => {
                const currency = normalizeCurrency(row.currency);
                return (
                  <div key={currency} className="mini-stat">
                    <span>Net satış ({currency})</span>
                    <strong>{formatMoney(asMoneyNumber(row.net_amount), currency)}</strong>
                    <small>
                      Tahsilat {formatMoney(asMoneyNumber(row.collected_amount), currency)}
                      {" · "}Kalan {formatMoney(asMoneyNumber(row.outstanding_amount), currency)}
                    </small>
                  </div>
                );
              })}
            </div>
          )}
          <div className="lead-finance-notes">
            {summary.upcoming_installment ? (
              <p className="subtext">
                Yaklaşan taksit: {summary.upcoming_installment.title} ·{" "}
                {formatFinanceDate(summary.upcoming_installment.due_date)} ·{" "}
                {formatMoney(
                  asMoneyNumber(summary.upcoming_installment.remaining_amount),
                  normalizeCurrency(summary.upcoming_installment.currency),
                )}
              </p>
            ) : (summary.currencies || []).length > 0 ? (
              <p className="subtext">Yaklaşan taksit yok.</p>
            ) : null}
            {(summary.overdue_installments || []).length > 0 ? (
              <ul>
                {(summary.overdue_installments || []).map((item, index) => (
                  <li key={`${item.title}-${index}`}>
                    Gecikmiş: {item.title} · {formatFinanceDate(item.due_date)} ·{" "}
                    {formatMoney(asMoneyNumber(item.remaining_amount), normalizeCurrency(item.currency))}
                  </li>
                ))}
              </ul>
            ) : (summary.currencies || []).length > 0 ? (
              <p className="subtext">Gecikmiş taksit yok.</p>
            ) : null}
          </div>
        </>
      ) : null}
    </article>
  );
};
