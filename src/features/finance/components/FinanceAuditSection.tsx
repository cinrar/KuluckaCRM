import { useEffect, useState } from "react";
import { financeApi } from "../financeApi";
import {
  formatAuditAction,
  formatAuditDescription,
  formatAuditJson,
  formatFinanceDate,
} from "../formatDisplay";
import type { FinanceAuditRow } from "../types";
import { FinancePager } from "./FinancePager";
import { FinanceTableStatus } from "./FinanceEmptyState";

export const FinanceAuditSection = ({
  setError,
  refreshKey = 0,
}: {
  setError: (value: string) => void;
  refreshKey?: number;
}) => {
  const [page, setPage] = useState(0);
  const [rows, setRows] = useState<FinanceAuditRow[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    void financeApi
      .listAudit(page)
      .then((result) => {
        if (cancelled) {
          return;
        }
        setRows(result.rows);
        setTotal(result.total);
      })
      .catch((err: Error) => {
        if (!cancelled) {
          setError(err.message || "Audit kayıtları yüklenemedi.");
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
  }, [page, refreshKey, setError]);

  return (
    <article className="card">
      <div className="card-head">
        <h2>İşlem geçmişi</h2>
        <span className="subtext">Yetkili kullanıcıların finans işlem kayıtları</span>
      </div>
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Tarih / saat</th>
              <th>Kullanıcı</th>
              <th>İşlem tipi</th>
              <th>İşlem ID</th>
              <th>Şube</th>
              <th>Eski değer</th>
              <th>Yeni değer</th>
              <th>Açıklama</th>
            </tr>
          </thead>
          <tbody>
            <FinanceTableStatus
              loading={loading}
              empty={rows.length === 0}
              colSpan={8}
              emptyMessage="Henüz audit kaydı bulunmuyor."
            />
            {!loading
              ? rows.map((row) => (
                  <tr key={row.id}>
                    <td>{formatFinanceDate(row.created_at)}</td>
                    <td>{row.actor_name || "-"}</td>
                    <td>{formatAuditAction(row.action)}</td>
                    <td>{row.entity_id}</td>
                    <td>{row.branch_name || row.branch_id || "-"}</td>
                    <td>
                      <pre className="finance-audit-json">{formatAuditJson(row.old_values)}</pre>
                    </td>
                    <td>
                      <pre className="finance-audit-json">{formatAuditJson(row.new_values)}</pre>
                    </td>
                    <td>{formatAuditDescription(row.action, row.new_values, row.old_values)}</td>
                  </tr>
                ))
              : null}
          </tbody>
        </table>
      </div>
      <FinancePager page={page} total={total} pageSize={financeApi.pageSize} onPage={setPage} loading={loading} />
    </article>
  );
};
