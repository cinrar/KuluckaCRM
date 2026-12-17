export const FinancePager = ({
  page,
  total,
  pageSize,
  onPage,
  loading = false,
}: {
  page: number;
  total: number;
  pageSize: number;
  onPage: (page: number) => void;
  loading?: boolean;
}) => {
  if (loading) {
    return <p className="subtext">Yükleniyor…</p>;
  }
  if (total === 0) {
    return null;
  }
  const last = Math.max(0, Math.ceil(total / pageSize) - 1);
  if (total <= pageSize) {
    return <p className="subtext">{total} kayıt</p>;
  }
  return (
    <div className="action-row">
      <button type="button" className="secondary" disabled={page <= 0} onClick={() => onPage(page - 1)}>
        Önceki
      </button>
      <span className="subtext">
        {page + 1} / {last + 1} · {total} kayıt
      </span>
      <button type="button" className="secondary" disabled={page >= last} onClick={() => onPage(page + 1)}>
        Sonraki
      </button>
    </div>
  );
};
