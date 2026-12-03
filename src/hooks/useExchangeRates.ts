import { useEffect, useState } from "react";
import {
  EMPTY_EXCHANGE_RATES,
  EXCHANGE_REFRESH_MS,
  fetchExchangeRates,
} from "../lib/exchangeRates";
import type { ExchangeRates } from "../lib/money";

export const useExchangeRates = (enabled: boolean) => {
  const [rates, setRates] = useState<ExchangeRates>(EMPTY_EXCHANGE_RATES);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!enabled) {
      return;
    }

    let cancelled = false;

    const load = async () => {
      setLoading(true);
      try {
        const next = await fetchExchangeRates();
        if (!cancelled) {
          setRates(next);
          setError("");
        }
      } catch (loadError) {
        if (!cancelled) {
          setError(loadError instanceof Error ? loadError.message : "Kur güncellenemedi.");
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    };

    void load();
    const timer = window.setInterval(() => {
      void load();
    }, EXCHANGE_REFRESH_MS);

    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [enabled]);

  const refresh = async () => {
    setLoading(true);
    try {
      const next = await fetchExchangeRates();
      setRates(next);
      setError("");
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Kur güncellenemedi.");
    } finally {
      setLoading(false);
    }
  };

  return { rates, error, loading, refresh };
};
