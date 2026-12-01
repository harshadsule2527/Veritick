import crypto from "crypto";

/**
 * Thin REST clients for Binance USDT-M Futures and Angel One SmartAPI.
 * Every method throws on failure: callers must never treat an error as a fill.
 */

const REQUEST_TIMEOUT_MS = 10_000;

async function fetchJson(url: string, init: RequestInit = {}): Promise<{ ok: boolean; status: number; data: any }> {
  const res = await fetch(url, { ...init, signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
  const text = await res.text();
  let data: any = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    throw new Error(`Unexpected non-JSON response (HTTP ${res.status}) from ${new URL(url).host}`);
  }
  return { ok: res.ok, status: res.status, data };
}

// ==========================================
// BINANCE USDT-M FUTURES
// ==========================================

export type BinanceNetwork = "MAINNET" | "TESTNET";

export interface BinanceCredentials {
  apiKey: string;
  secretKey: string;
  network: BinanceNetwork;
}

export interface BinanceLivePosition {
  id: string;
  symbol: string;
  pair: string;
  side: "LONG" | "SHORT";
  size: number;
  entryPrice: number;
  markPrice: number;
  liqPrice: number;
  leverage: number;
  marginType: string;
  margin: number;
  pnl: number;
  pnlPercent: number;
}

export class BinanceLiveEngine {
  static baseUrl(network: BinanceNetwork): string {
    return network === "TESTNET" ? "https://testnet.binancefuture.com" : "https://fapi.binance.com";
  }

  private static sign(queryString: string, secretKey: string): string {
    return crypto.createHmac("sha256", secretKey).update(queryString).digest("hex");
  }

  private static async signedRequest(
    creds: BinanceCredentials,
    method: "GET" | "POST" | "DELETE",
    path: string,
    params: Record<string, string> = {}
  ) {
    const query = new URLSearchParams({ ...params, timestamp: Date.now().toString(), recvWindow: "5000" }).toString();
    const url = `${this.baseUrl(creds.network)}${path}?${query}&signature=${this.sign(query, creds.secretKey)}`;
    const { ok, status, data } = await fetchJson(url, { method, headers: { "X-MBX-APIKEY": creds.apiKey } });
    if (!ok) throw new Error(`Binance ${path} failed: ${data?.msg || `HTTP ${status}`}`);
    return data;
  }

  /** Public mark price; no key needed. */
  static async getMarkPrice(network: BinanceNetwork, symbol: string): Promise<number> {
    const { ok, status, data } = await fetchJson(
      `${this.baseUrl(network)}/fapi/v1/premiumIndex?symbol=${encodeURIComponent(symbol)}`
    );
    if (!ok) throw new Error(`Binance price lookup for ${symbol} failed: ${data?.msg || `HTTP ${status}`}`);
    const price = parseFloat(data?.markPrice);
    if (!Number.isFinite(price) || price <= 0) throw new Error(`Binance returned no price for ${symbol}`);
    return price;
  }

  static async getAccount(creds: BinanceCredentials) {
    const data = await this.signedRequest(creds, "GET", "/fapi/v2/account");
    const initialMargin = parseFloat(data.totalInitialMargin || "0");
    return {
      totalWalletBalance: parseFloat(data.totalWalletBalance || "0"),
      availableBalance: parseFloat(data.availableBalance || "0"),
      totalUnrealizedPnl: parseFloat(data.totalUnrealizedProfit || "0"),
      marginBalance: parseFloat(data.totalMarginBalance || "0"),
      maintMargin: parseFloat(data.totalMaintMargin || "0"),
      marginRatio: initialMargin > 0 ? (parseFloat(data.totalMaintMargin || "0") / initialMargin) * 100 : 0,
      currency: "USDT",
    };
  }

  static async getPositions(creds: BinanceCredentials): Promise<BinanceLivePosition[]> {
    const data = await this.signedRequest(creds, "GET", "/fapi/v2/positionRisk");
    const active = Array.isArray(data) ? data.filter((p: any) => parseFloat(p.positionAmt) !== 0) : [];
    return active.map((p: any) => {
      const amt = parseFloat(p.positionAmt);
      const leverage = parseInt(p.leverage, 10);
      const notional = Math.abs(parseFloat(p.notional));
      const margin = leverage > 0 ? notional / leverage : notional;
      const pnl = parseFloat(p.unRealizedProfit);
      return {
        id: `bin-live-${p.symbol}-${p.positionSide}`,
        symbol: p.symbol,
        pair: `${String(p.symbol).replace("USDT", "")} / USDT`,
        side: amt > 0 ? "LONG" : "SHORT",
        size: Math.abs(amt),
        entryPrice: parseFloat(p.entryPrice),
        markPrice: parseFloat(p.markPrice),
        liqPrice: parseFloat(p.liquidationPrice || "0"),
        leverage,
        marginType: p.marginType ? String(p.marginType).toUpperCase() : "CROSS",
        margin,
        pnl,
        pnlPercent: margin > 0 ? (pnl / margin) * 100 : 0,
      };
    });
  }

  /** Realized PnL + commissions + funding since `startTime` (ms). */
  static async getIncomeSince(creds: BinanceCredentials, startTime: number): Promise<number> {
    const data = await this.signedRequest(creds, "GET", "/fapi/v1/income", {
      startTime: String(startTime),
      limit: "1000",
    });
    if (!Array.isArray(data)) return 0;
    return data
      .filter((i: any) => ["REALIZED_PNL", "COMMISSION", "FUNDING_FEE"].includes(i.incomeType))
      .reduce((sum: number, i: any) => sum + parseFloat(i.income || "0"), 0);
  }

  static async setLeverage(creds: BinanceCredentials, symbol: string, leverage: number) {
    await this.signedRequest(creds, "POST", "/fapi/v1/leverage", { symbol, leverage: String(leverage) });
  }

  static async placeOrder(
    creds: BinanceCredentials,
    params: {
      symbol: string;
      side: "BUY" | "SELL";
      type: "MARKET" | "LIMIT";
      quantity: number;
      price?: number;
      leverage?: number;
      reduceOnly?: boolean;
    }
  ) {
    const { symbol, side, type, quantity, price, leverage, reduceOnly } = params;
    // Leverage errors are real errors: placing the order at an unexpected leverage is not acceptable.
    if (leverage && !reduceOnly) await this.setLeverage(creds, symbol, leverage);

    const query: Record<string, string> = {
      symbol,
      side,
      type,
      quantity: quantity.toString(),
      newOrderRespType: "RESULT",
    };
    if (type === "LIMIT") {
      if (!price) throw new Error("LIMIT orders need a price.");
      query.price = price.toString();
      query.timeInForce = "GTC";
    }
    if (reduceOnly) query.reduceOnly = "true";

    const data = await this.signedRequest(creds, "POST", "/fapi/v1/order", query);
    return {
      orderId: `BIN-${data.orderId}`,
      symbol: data.symbol as string,
      side: data.side as "BUY" | "SELL",
      type: data.type as string,
      origQty: parseFloat(data.origQty || "0"),
      executedQty: parseFloat(data.executedQty || "0"),
      price: parseFloat(data.price || "0"),
      avgPrice: parseFloat(data.avgPrice || "0"),
      status: data.status as string,
    };
  }

  /** Market reduce-only order that can only shrink an existing position. */
  static async closePosition(creds: BinanceCredentials, symbol: string, side: "LONG" | "SHORT", quantity: number) {
    return this.placeOrder(creds, {
      symbol,
      side: side === "LONG" ? "SELL" : "BUY",
      type: "MARKET",
      quantity,
      reduceOnly: true,
    });
  }
}

// ==========================================
// ANGEL ONE SMARTAPI
// ==========================================

export interface AngelOneCredentials {
  clientCode: string;
  apiKey: string;
  jwtToken: string;
}

export type AngelProductType = "INTRADAY" | "DELIVERY" | "CARRYFORWARD";

export interface AngelLivePosition {
  id: string;
  symbol: string;
  symbolToken: string;
  tradingSymbol: string;
  exchange: string;
  type: "BUY" | "SELL";
  productType: string;
  qty: number;
  buyPrice: number;
  ltp: number;
  pnl: number;
  pnlPercent: number;
}

export class AngelOneLiveEngine {
  private static BASE_URL = "https://apiconnect.angelone.in";

  private static headers(apiKey: string, jwtToken?: string): Record<string, string> {
    return {
      ...(jwtToken ? { Authorization: `Bearer ${jwtToken}` } : {}),
      "Content-Type": "application/json",
      Accept: "application/json",
      "X-UserType": "USER",
      "X-SourceID": "WEB",
      "X-ClientLocalIP": "127.0.0.1",
      "X-ClientPublicIP": "127.0.0.1",
      "X-MACAddress": "00:00:00:00:00:00",
      "X-PrivateKey": apiKey,
    };
  }

  private static async request(path: string, apiKey: string, jwtToken: string | undefined, body?: unknown) {
    const { data, status } = await fetchJson(`${this.BASE_URL}${path}`, {
      method: body === undefined ? "GET" : "POST",
      headers: this.headers(apiKey, jwtToken),
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (!data?.status) {
      throw new Error(`Angel One ${path.split("/").pop()} failed: ${data?.message || `HTTP ${status}`}${data?.errorcode ? ` (${data.errorcode})` : ""}`);
    }
    return data.data;
  }

  static async login(params: { clientCode: string; apiKey: string; pin: string; totp: string }) {
    const d = await this.request("/rest/auth/angelbroking/user/v1/loginByPassword", params.apiKey, undefined, {
      clientcode: params.clientCode.toUpperCase(),
      password: params.pin,
      totp: params.totp,
    });
    if (!d?.jwtToken) throw new Error("Angel One login returned no session token.");
    return {
      jwtToken: d.jwtToken as string,
      refreshToken: d.refreshToken as string,
      feedToken: d.feedToken as string,
    };
  }

  static async getProfile(creds: AngelOneCredentials) {
    const d = await this.request("/rest/secure/angelbroking/user/v1/getProfile", creds.apiKey, creds.jwtToken);
    return { name: (d?.name as string) || creds.clientCode, exchanges: (d?.exchanges as string[]) || [] };
  }

  static async getRMSFunds(creds: AngelOneCredentials) {
    const d = await this.request("/rest/secure/angelbroking/user/v1/getRMS", creds.apiKey, creds.jwtToken);
    const num = (v: unknown) => parseFloat(String(v ?? "0")) || 0;
    return {
      availableCash: num(d?.availablecash),
      collateralMargin: num(d?.collateral),
      usedMargin: num(d?.utiliseddebits),
      totalBalance: num(d?.net),
      todaysPnl: num(d?.m2mrealized) + num(d?.m2munrealized),
    };
  }

  static async getPositions(creds: AngelOneCredentials): Promise<AngelLivePosition[]> {
    const d = await this.request("/rest/secure/angelbroking/order/v1/getPosition", creds.apiKey, creds.jwtToken);
    const rows: any[] = Array.isArray(d) ? d : [];
    return rows
      .filter((p) => parseInt(p.netqty, 10) !== 0)
      .map((p) => {
        const netQty = parseInt(p.netqty, 10);
        const avg = parseFloat(p.avgnetprice || p.netprice || p.buyavgprice || "0");
        const ltp = parseFloat(p.ltp || "0");
        const pnl = parseFloat(p.unrealised ?? p.pnl ?? "0");
        const invested = Math.abs(avg * netQty);
        return {
          id: `angel-live-${p.exchange}-${p.symboltoken}-${p.producttype}`,
          symbol: p.tradingsymbol,
          symbolToken: p.symboltoken,
          tradingSymbol: p.symbolname || p.tradingsymbol,
          exchange: p.exchange,
          type: netQty > 0 ? "BUY" : "SELL",
          productType: p.producttype,
          qty: Math.abs(netQty),
          buyPrice: avg,
          ltp,
          pnl,
          pnlPercent: invested > 0 ? (pnl / invested) * 100 : 0,
        };
      });
  }

  static async getOrderBook(creds: AngelOneCredentials) {
    const d = await this.request("/rest/secure/angelbroking/order/v1/getOrderBook", creds.apiKey, creds.jwtToken);
    const rows: any[] = Array.isArray(d) ? d : [];
    return rows.map((o) => ({
      orderId: o.orderid,
      symbol: o.tradingsymbol,
      exchange: o.exchange,
      type: o.transactiontype,
      productType: o.producttype,
      orderType: o.ordertype,
      qty: parseInt(o.quantity, 10),
      price: parseFloat(o.averageprice || o.price || "0"),
      status: String(o.orderstatus || o.status || "").toUpperCase(),
      timestamp: o.updatetime || "",
    }));
  }

  static async getLtp(creds: AngelOneCredentials, exchange: string, tradingSymbol: string, symbolToken: string) {
    const d = await this.request("/rest/secure/angelbroking/order/v1/getLtpData", creds.apiKey, creds.jwtToken, {
      exchange,
      tradingsymbol: tradingSymbol,
      symboltoken: symbolToken,
    });
    const ltp = parseFloat(d?.ltp);
    if (!Number.isFinite(ltp) || ltp <= 0) throw new Error(`Angel One returned no price for ${tradingSymbol}`);
    return ltp;
  }

  static async placeOrder(
    creds: AngelOneCredentials,
    params: {
      tradingSymbol: string;
      symbolToken: string;
      exchange: string;
      side: "BUY" | "SELL";
      productType: AngelProductType;
      orderType: "MARKET" | "LIMIT";
      qty: number;
      price?: number;
    }
  ) {
    const d = await this.request("/rest/secure/angelbroking/order/v1/placeOrder", creds.apiKey, creds.jwtToken, {
      variety: "NORMAL",
      tradingsymbol: params.tradingSymbol,
      symboltoken: params.symbolToken,
      transactiontype: params.side,
      exchange: params.exchange,
      ordertype: params.orderType,
      producttype: params.productType,
      duration: "DAY",
      price: params.orderType === "LIMIT" && params.price ? params.price.toString() : "0",
      squareoff: "0",
      stoploss: "0",
      quantity: params.qty.toString(),
    });
    if (!d?.orderid) throw new Error("Angel One accepted the request but returned no order ID.");
    // Placed is not filled: the exchange may still reject it. Check the order book for the final status.
    return { orderId: String(d.orderid), status: "PLACED" };
  }
}
