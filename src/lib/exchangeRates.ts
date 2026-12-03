import {
  EMPTY_EXCHANGE_RATES,
  type ExchangeRates,
  type FinanceCurrency,
} from "./money";

const REFRESH_MS = 60_000;
const TCMB_URL = "https://www.tcmb.gov.tr/kurlar/today.xml";
const FALLBACK_URL = "https://open.er-api.com/v6/latest/USD";

const readCurrencyBlock = (xml: string, code: string) => {
  const match = xml.match(
    new RegExp(`CurrencyCode="${code}"[\\s\\S]*?</Currency>`, "i"),
  );
  return match?.[0] || "";
};

const readXmlNumber = (block: string, tag: string) => {
  const match = block.match(new RegExp(`<${tag}>([0-9.,]+)</${tag}>`, "i"));
  if (!match) {
    return 0;
  }
  return Number(String(match[1]).replace(",", ".")) || 0;
};

export const parseTcmbRates = (xml: string): ExchangeRates | null => {
  const tryPerUnit: Record<FinanceCurrency, number> = {
    TRY: 1,
    USD: 0,
    EUR: 0,
    GBP: 0,
  };

  for (const code of ["USD", "EUR", "GBP"] as const) {
    const block = readCurrencyBlock(xml, code);
    const unit = readXmlNumber(block, "Unit") || 1;
    const selling = readXmlNumber(block, "ForexSelling") || readXmlNumber(block, "BanknoteSelling");
    if (!(selling > 0) || !(unit > 0)) {
      return null;
    }
    tryPerUnit[code] = selling / unit;
  }

  return {
    source: "TCMB",
    updatedAt: new Date().toISOString(),
    tryPerUnit,
  };
};

export const parseOpenExchangeRates = (payload: {
  rates?: Record<string, number>;
  time_last_update_utc?: string;
}): ExchangeRates | null => {
  const usdToTry = Number(payload.rates?.TRY) || 0;
  const usdToEur = Number(payload.rates?.EUR) || 0;
  const usdToGbp = Number(payload.rates?.GBP) || 0;
  if (!(usdToTry > 0) || !(usdToEur > 0) || !(usdToGbp > 0)) {
    return null;
  }

  return {
    source: "Piyasa",
    updatedAt: payload.time_last_update_utc
      ? new Date(payload.time_last_update_utc).toISOString()
      : new Date().toISOString(),
    tryPerUnit: {
      TRY: 1,
      USD: usdToTry,
      EUR: usdToTry / usdToEur,
      GBP: usdToTry / usdToGbp,
    },
  };
};

const fetchText = async (url: string) => {
  if (window.crmDesktop?.fetchText) {
    const result = await window.crmDesktop.fetchText(url);
    return result.text;
  }
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error("Kur bilgisi alınamadı.");
  }
  return response.text();
};

export const fetchExchangeRates = async (): Promise<ExchangeRates> => {
  try {
    const xml = await fetchText(TCMB_URL);
    const parsed = parseTcmbRates(xml);
    if (parsed) {
      return parsed;
    }
  } catch {
    // Fallback below.
  }

  const raw = await fetchText(FALLBACK_URL);
  const parsed = parseOpenExchangeRates(JSON.parse(raw) as { rates?: Record<string, number> });
  if (!parsed) {
    throw new Error("Güncel kur okunamadı.");
  }
  return parsed;
};

export const EXCHANGE_REFRESH_MS = REFRESH_MS;

export const hasLiveRates = (rates: ExchangeRates) =>
  rates.tryPerUnit.USD > 0 && rates.tryPerUnit.EUR > 0 && rates.tryPerUnit.GBP > 0;

export { EMPTY_EXCHANGE_RATES };
