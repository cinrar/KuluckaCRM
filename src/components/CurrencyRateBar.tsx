import {
  CURRENCY_SYMBOLS,
  formatMoney,
  type ExchangeRates,
  type FinanceCurrency,
} from "../lib/money";
import { hasLiveRates } from "../lib/exchangeRates";

type CurrencyRateBarProps = {
  rates: ExchangeRates;
  error?: string;
  loading?: boolean;
  onRefresh?: () => void;
};

const RATE_CODES: FinanceCurrency[] = ["USD", "EUR", "GBP"];

export const CurrencyRateBar = ({ rates, error, loading, onRefresh }: CurrencyRateBarProps) => {
  const updatedLabel = rates.updatedAt
    ? new Date(rates.updatedAt).toLocaleTimeString("tr-TR", { hour: "2-digit", minute: "2-digit" })
    : "-";

  return (
    <article className="card currency-rate-bar">
      <div className="currency-rate-head">
        <div>
          <h2>Canlı Kur</h2>
          <p className="subtext">
            {hasLiveRates(rates)
              ? `${rates.source || "Kur"} · son güncelleme ${updatedLabel}`
              : "Dolar, euro ve sterlin kuru her dakika yenilenir."}
          </p>
        </div>
        {onRefresh ? (
          <button type="button" className="secondary" onClick={() => void onRefresh()} disabled={loading}>
            {loading ? "Güncelleniyor..." : "Kurları Yenile"}
          </button>
        ) : null}
      </div>
      <div className="currency-rate-grid">
        {RATE_CODES.map((code) => (
          <div key={code} className="mini-stat">
            <span>
              {CURRENCY_SYMBOLS[code]} 1 {code}
            </span>
            <strong>
              {rates.tryPerUnit[code] > 0
                ? formatMoney(rates.tryPerUnit[code], "TRY")
                : loading
                  ? "..."
                  : "-"}
            </strong>
          </div>
        ))}
      </div>
      {error ? <p className="payment-plan-error">{error}</p> : null}
    </article>
  );
};
