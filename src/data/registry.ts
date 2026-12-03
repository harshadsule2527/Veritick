/**
 * The unified instrument registry, shared by the server and the browser. Every market screen,
 * search box, watchlist, scanner and prediction works from these rows instead of hard-coded lists.
 */

export type AssetClass = "crypto" | "equity" | "index";
export type Venue = "BINANCE" | "NSE" | "BSE";

export interface RegistryInstrument {
  /** Stable id: "BINANCE:BTCUSDT", "NSE:RELIANCE", "BSE:500325", "NSE-INDEX:NIFTY 50". */
  id: string;
  symbol: string; // display symbol: BTCUSDT, RELIANCE, NIFTY 50
  name: string;
  assetClass: AssetClass;
  venue: Venue;
  currency: "USDT" | "INR";
  /** Crypto: base asset (BTC; 1000PEPE has base PEPE and multiplier 1000). */
  base?: string;
  multiplier?: number;
  /** Equities: one company id (ISIN when known) shared by its NSE and BSE listings. */
  companyId?: string;
  isin?: string;
  sector?: string;
  /** Category tags: crypto sub-types from Binance (Layer-1, DeFi, Meme...) or index memberships. */
  tags: string[];
  /** Other listings of the same company, e.g. BSE:500325 for NSE:RELIANCE. */
  otherListings?: string[];
  /** Symbol the broker trades (BTCUSDT, RELIANCE-EQ); absent when it cannot be traded. */
  brokerSymbol?: string;
  tradable: boolean;
  dataProvider: string;
  timeframes: string[];
  metrics: InstrumentMetrics;
}

export interface InstrumentMetrics {
  last?: number;
  changePercent?: number;
  /** 24h quote volume (USDT) for crypto, traded value (INR) for equities. */
  turnover?: number;
  volume?: number;
  marketCap?: number;
  marketCapRank?: number;
  fundingRate?: number;
  high24h?: number;
  low24h?: number;
  /** Daily-close based, when the provider gives a close series. */
  change5d?: number;
  change20d?: number;
  volatility20d?: number; // annualised %, from daily closes
  aboveSma50?: boolean;
  high52?: number | null;
  low52?: number | null;
  asOf?: number;
}

export interface RegistryQuery {
  assetClass?: AssetClass;
  venue?: Venue;
  q?: string;
  tag?: string;
  sector?: string;
  minTurnover?: number;
  sort?: "turnover" | "change" | "marketCap" | "volatility" | "name" | "change20d";
  dir?: "asc" | "desc";
  offset?: number;
  limit?: number;
}

export interface RegistryPage {
  total: number;
  items: RegistryInstrument[];
  facets: { tags: { tag: string; count: number }[]; sectors: { sector: string; count: number }[] };
  sources: { name: string; status: "ok" | "stale" | "unavailable"; detail: string; asOf: string | null }[];
}

/** Index ids the India registry knows (NSE constituent lists and their Yahoo index tickers). */
export const INDIA_INDEX_LISTS = [
  { tag: "NIFTY 50", file: "ind_nifty50list.csv" },
  { tag: "NIFTY NEXT 50", file: "ind_niftynext50list.csv" },
  { tag: "NIFTY 100", file: "ind_nifty100list.csv" },
  { tag: "NIFTY 200", file: "ind_nifty200list.csv" },
  { tag: "NIFTY 500", file: "ind_nifty500list.csv" },
  { tag: "NIFTY MIDCAP 150", file: "ind_niftymidcap150list.csv" },
  { tag: "NIFTY SMALLCAP 250", file: "ind_niftysmallcap250list.csv" },
  { tag: "NIFTY BANK", file: "ind_niftybanklist.csv" },
  { tag: "NIFTY IT", file: "ind_niftyitlist.csv" },
  { tag: "NIFTY PHARMA", file: "ind_niftypharmalist.csv" },
  { tag: "NIFTY AUTO", file: "ind_niftyautolist.csv" },
  { tag: "NIFTY FMCG", file: "ind_niftyfmcglist.csv" },
  { tag: "NIFTY METAL", file: "ind_niftymetallist.csv" },
  { tag: "NIFTY REALTY", file: "ind_niftyrealtylist.csv" },
  { tag: "NIFTY ENERGY", file: "ind_niftyenergylist.csv" },
  { tag: "NIFTY PSU BANK", file: "ind_niftypsubanklist.csv" },
  { tag: "NIFTY FIN SERVICE", file: "ind_niftyfinancelist.csv" },
] as const;
