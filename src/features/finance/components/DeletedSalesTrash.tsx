import { useEffect, useState } from "react";
import { formatMoney } from "../../../lib/money";
import { asMoneyNumber, financeApi } from "../financeApi";
import { formatFinanceDate, SALE_STATUS_LABELS } from "../formatDisplay";
import type { FinanceSaleRow } from "../types";
import { FinanceEmptyState, FinanceTableStatus } from "./FinanceEmptyState";
import { FinancePager } from "./FinancePager";

type DeletedSalesTrashProps = {
  working: boolean;
  setWorking: (value: boolean) => void;
  setError: (value: string) => void;
  setMessage: (value: string) => void;
  refreshKey?: number;
};

export const DeletedSalesTrash = (props: DeletedSalesTrashProps) => {
  const [page, setPage] = useState(0);
  const [rows, setRows] = useState<FinanceSaleRow[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);

  const reload = () => {
    setLoading(true);
    void financeApi.listDeletedSales(page).then((result) => {
      setRows(result.rows);
      setTotal(result.total);
    }).catch((err: Error) => props.setError(err.message)).finally(() => setLoading(false));
  };

  useEffect(reload, [page, props.refreshKey]);

  const restore = (row: FinanceSaleRow) => {
    if (props.working) {
      return;
    }
    props.setWorking(true);
    props.setError("");
    void financeApi.restoreSale(row.id).then(() => {
      props.setMessage("Satış çöp kutusundan geri alındı.");
      reload();
    }).catch((err: Error) => {
      props.setError(err.message);
    }).finally(() => props.setWorking(false));
  };

  return (
    <div className="trash-section">
      <div className="card-head">
        <h3>Satışlar</h3>
        <span className="subtext">{total} kayıt</span>
      </div>
      {loading || rows.length > 0 ? (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Aday</th>
                <th>Tarih</th>
                <th>Durum</th>
                <th>Net</th>
                <th>Silinme</th>
                <th>İşlem</th>
              </tr>
            </thead>
            <tbody>
              <FinanceTableStatus
                loading={loading}
                empty={rows.length === 0}
                colSpan={6}
                emptyMessage="Silinmiş satış yok."
              />
              {!loading ? rows.map((row) => (
                <tr key={row.id}>
                  <td>{row.lead_name || row.lead_id}</td>
                  <td>{formatFinanceDate(row.sale_date)}</td>
                  <td>{SALE_STATUS_LABELS[row.status] || row.status}</td>
                  <td>{formatMoney(asMoneyNumber(row.net_amount), row.currency)}</td>
                  <td>{formatFinanceDate(row.deleted_at)}</td>
                  <td>
                    <button
                      type="button"
                      className="secondary"
                      disabled={props.working}
                      onClick={() => restore(row)}
                    >
                      Geri Al
                    </button>
                  </td>
                </tr>
              )) : null}
            </tbody>
          </table>
        </div>
      ) : (
        <FinanceEmptyState message="Silinmiş satış yok." />
      )}
      <FinancePager page={page} total={total} pageSize={financeApi.pageSize} onPage={setPage} loading={loading} />
    </div>
  );
};
