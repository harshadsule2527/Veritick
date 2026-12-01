export function isIndianAsset(ticker: string, assetClass?: string): boolean {
  if (!ticker) return false;
  const upper = ticker.toUpperCase();
  return (
    upper.includes("INR") ||
    upper.includes(".NS") ||
    upper.includes(".BO") ||
    upper.includes("NIFTY") ||
    upper.includes("BANKNIFTY") ||
    upper.includes("SENSEX") ||
    assetClass === "NSE Equity" ||
    assetClass === "BSE Equity" ||
    assetClass === "Indian Crypto" ||
    assetClass === "NSE F&O"
  );
}

export function formatPrice(value: number, ticker: string = "", assetClass?: string): string {
  const isINR = isIndianAsset(ticker, assetClass);
  const symbol = isINR ? "₹" : "$";

  if (value === undefined || value === null || isNaN(value)) return `${symbol}0.00`;

  if (isINR) {
    return `${symbol}${value.toLocaleString("en-IN", {
      minimumFractionDigits: value % 1 === 0 ? 0 : 2,
      maximumFractionDigits: 2,
    })}`;
  }

  return `${symbol}${value.toLocaleString("en-US", {
    minimumFractionDigits: value < 10 ? 2 : value % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  })}`;
}
