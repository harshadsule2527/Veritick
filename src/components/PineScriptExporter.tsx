import React, { useMemo, useState } from "react";
import { Check, Copy, Download } from "lucide-react";
import { PINE_FILENAME, TRADEVISOR_PINESCRIPT_V5 } from "../data/pineScriptCode";
import { Button, PageHeader } from "./ui";

const STEPS = [
  { title: "Open a chart on TradingView", body: "For example BINANCE:BTCUSDT.P or NSE:RELIANCE." },
  { title: "Open the Pine Editor", body: "It’s in the panel at the bottom of the TradingView window." },
  { title: "Paste the script and add it to the chart", body: "Then set the webhook secret and quantity in the script settings before creating an alert." },
];

export const PineScriptExporter: React.FC = () => {
  const [copied, setCopied] = useState(false);
  const lines = useMemo(() => TRADEVISOR_PINESCRIPT_V5.split("\n"), []);

  const handleCopy = () => {
    navigator.clipboard.writeText(TRADEVISOR_PINESCRIPT_V5);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleDownload = () => {
    const blob = new Blob([TRADEVISOR_PINESCRIPT_V5], { type: "text/plain" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = PINE_FILENAME;
    a.click();
    // Revoke after the browser has started the download.
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Pine script"
        description="TradeVisor Trend v1 as a Pine Script v5 strategy, with the same rules as the scanner and backtester, so TradingView’s Strategy Tester can cross-check results. Its alerts send JSON in TradeVisor’s webhook format, including a stop-loss."
        actions={
          <>
            <Button onClick={handleDownload} icon={<Download className="size-4" />}>
              Download .pine
            </Button>
            <Button variant="primary" onClick={handleCopy} icon={copied ? <Check className="size-4" /> : <Copy className="size-4" />}>
              {copied ? "Copied" : "Copy script"}
            </Button>
          </>
        }
      />

      <ol className="grid gap-px overflow-hidden rounded-lg border border-line bg-line md:grid-cols-3">
        {STEPS.map((s, i) => (
          <li key={s.title} className="flex gap-3 bg-surface px-4 py-4">
            <span className="num flex size-6 shrink-0 items-center justify-center rounded-full border border-line-strong text-xs font-medium text-ink-2">{i + 1}</span>
            <div>
              <p className="text-sm font-medium text-ink">{s.title}</p>
              <p className="mt-0.5 text-sm text-ink-3">{s.body}</p>
            </div>
          </li>
        ))}
      </ol>

      <p className="text-sm text-ink-3">
        Results can differ slightly from the backtester: TradingView seeds the EMAs differently and only arms the stop from the bar after entry.
      </p>

      <section className="overflow-hidden rounded-lg border border-line bg-surface" aria-label="Script source">
        <div className="flex items-center justify-between border-b border-line px-4 py-2.5">
          <span className="font-mono text-xs text-ink-2">{PINE_FILENAME}</span>
          <span className="text-xs text-ink-3">{lines.length} lines · Pine Script v5</span>
        </div>
        <div className="tv-scroll max-h-[560px] overflow-auto bg-sunken">
          <pre className="flex min-w-max py-3 font-mono text-xs leading-[1.7]">
            <code aria-hidden className="select-none pl-4 pr-4 text-right text-ink-3/70">
              {lines.map((_, i) => (
                <span key={i} className="block">
                  {i + 1}
                </span>
              ))}
            </code>
            <code className="pr-6 text-ink-2">
              {lines.map((l, i) => (
                <span key={i} className={`block ${l.trimStart().startsWith("//") ? "text-ink-3" : ""}`}>
                  {l || " "}
                </span>
              ))}
            </code>
          </pre>
        </div>
      </section>
    </div>
  );
};
