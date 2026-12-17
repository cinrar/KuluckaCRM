export const FinanceEmptyState = ({ message }: { message: string }) => (
  <div className="empty-state">
    <p>{message}</p>
  </div>
);

export const FinanceTableStatus = ({
  loading,
  empty,
  colSpan,
  emptyMessage,
}: {
  loading: boolean;
  empty: boolean;
  colSpan: number;
  emptyMessage: string;
}) => {
  if (loading) {
    return (
      <tr>
        <td className="finance-table-message" colSpan={colSpan}>
          Yükleniyor…
        </td>
      </tr>
    );
  }
  if (empty) {
    return (
      <tr>
        <td className="finance-table-message" colSpan={colSpan}>
          <FinanceEmptyState message={emptyMessage} />
        </td>
      </tr>
    );
  }
  return null;
};
