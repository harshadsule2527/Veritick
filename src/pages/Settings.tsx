import React, { useState } from "react";
import { Moon, Plus, Sun, Trash2, X } from "lucide-react";
import { Button, Input, KeyValues, Notice, PageHeader, Panel, Segmented, Skeleton, StatusDot, useConfirm, useToast } from "../components/ui";
import { BRAND } from "../components/layout/Brand";
import { errorMessage } from "../lib/api";
import { idLabel, useApi, type RegistryPage, type Watchlist } from "../lib/intel";
import { saveWatchlists, useWatchlists } from "../lib/watchlists";
import { useTheme } from "../lib/theme";
import { useTradingState } from "../lib/tradingState";
import { navigate, openAnalysis } from "../lib/nav";
import { shortTime } from "../lib/format";

const MODE_LABEL = { SIMULATION: "Paper trading", TESTNET: "Binance testnet", LIVE: "Live, real money" } as const;

export const Settings: React.FC<{ onOpenSearch: (onPick: (id: string) => void) => void }> = ({ onOpenSearch }) => {
  const { theme, toggle } = useTheme();
  const { trading } = useTradingState();
  const lists = useWatchlists();
  const sources = useApi<RegistryPage>("/api/registry?limit=1");
  const toast = useToast();
  const confirm = useConfirm();
  const [newName, setNewName] = useState("");

  const save = async (next: Watchlist[], msg?: string) => {
    try {
      await saveWatchlists(next);
      if (msg) toast(msg);
    } catch (err) {
      toast(errorMessage(err), "error");
    }
  };

  const addList = () => {
    const name = newName.trim();
    if (!name || !lists) return;
    const id = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 32) || "list";
    const unique = lists.some((l) => l.id === id) ? `${id}-${Date.now().toString(36).slice(-4)}` : id;
    save([...lists, { id: unique, name, items: [] }], `Created ${name}`);
    setNewName("");
  };

  return (
    <div className="space-y-6">
      <PageHeader eyebrow="Preferences" title="Settings" description="Watchlists, appearance, data sources and system status." />

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
        <Panel title="Watchlists" description="Saved on the server, so every device you sign in from sees the same lists. The first list drives the strip at the top of every page.">
          {!lists && <Skeleton className="h-24" />}
          {lists && (
            <div className="space-y-5">
              {lists.map((l, idx) => (
                <div key={l.id}>
                  <div className="flex items-center gap-2">
                    <Input
                      aria-label="List name"
                      defaultValue={l.name}
                      maxLength={40}
                      className="h-8 max-w-56 font-medium"
                      onBlur={(e) => {
                        const name = e.target.value.trim();
                        if (name && name !== l.name) save(lists.map((x) => (x.id === l.id ? { ...x, name } : x)), "Renamed");
                      }}
                    />
                    {idx === 0 && <span className="text-xs text-ink-3">Shown in the header</span>}
                    <span className="ml-auto flex gap-1">
                      <Button
                        size="sm"
                        variant="secondary"
                        icon={<Plus className="size-3.5" />}
                        onClick={() =>
                          onOpenSearch((id) => {
                            const cur = lists.find((x) => x.id === l.id);
                            if (cur && !cur.items.includes(id)) save(lists.map((x) => (x.id === l.id ? { ...x, items: [...x.items, id] } : x)), `Added ${idLabel(id)}`);
                          })
                        }
                      >
                        Add
                      </Button>
                      {idx > 0 && (
                        <Button
                          size="sm"
                          variant="ghost"
                          icon={<Trash2 className="size-3.5" />}
                          aria-label={`Delete ${l.name}`}
                          onClick={async () => {
                            if (await confirm({ title: `Delete “${l.name}”?`, body: `${l.items.length} instruments in this list will be removed from it. Instruments themselves are not affected.`, confirmLabel: "Delete list", tone: "danger" }))
                              save(lists.filter((x) => x.id !== l.id), `Deleted ${l.name}`);
                          }}
                        />
                      )}
                      {idx > 0 && (
                        <Button size="sm" variant="ghost" onClick={() => save([l, ...lists.filter((x) => x.id !== l.id)], `${l.name} is now shown in the header`)}>
                          Show in header
                        </Button>
                      )}
                    </span>
                  </div>
                  <ul className="mt-2 flex flex-wrap gap-1.5">
                    {l.items.map((id) => (
                      <li key={id} className="inline-flex h-7 items-center gap-1 rounded-md border border-line bg-surface pl-2.5 pr-1 text-xs">
                        <button type="button" className="font-medium text-ink hover:underline" onClick={() => openAnalysis(id)}>
                          {idLabel(id)}
                        </button>
                        <span className="text-2xs text-ink-3">{id.split(":")[0] === "BINANCE" ? "crypto" : id.split(":")[0].toLowerCase()}</span>
                        <button
                          type="button"
                          aria-label={`Remove ${idLabel(id)}`}
                          className="rounded p-0.5 text-ink-3 hover:bg-hover hover:text-ink"
                          onClick={() => save(lists.map((x) => (x.id === l.id ? { ...x, items: x.items.filter((i) => i !== id) } : x)))}
                        >
                          <X className="size-3" />
                        </button>
                      </li>
                    ))}
                    {l.items.length === 0 && <li className="text-xs text-ink-3">Empty. Add instruments from search, Markets or any analysis page.</li>}
                  </ul>
                </div>
              ))}
              <form
                className="flex gap-2 border-t border-line pt-4"
                onSubmit={(e) => {
                  e.preventDefault();
                  addList();
                }}
              >
                <Input value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="New list name" maxLength={40} aria-label="New list name" className="max-w-64" />
                <Button type="submit" variant="secondary" disabled={!newName.trim() || lists.length >= 20}>
                  Create list
                </Button>
              </form>
            </div>
          )}
        </Panel>

        <div className="space-y-6">
          <Panel title="Appearance">
            <Segmented
              label="Theme"
              value={theme}
              onChange={(t) => t !== theme && toggle()}
              options={[
                { value: "light", label: (<span className="inline-flex items-center gap-1.5"><Sun className="size-3.5" /> Light</span>) },
                { value: "dark", label: (<span className="inline-flex items-center gap-1.5"><Moon className="size-3.5" /> Dark</span>) },
              ]}
            />
          </Panel>

          <Panel title="Trading" actions={<Button size="sm" variant="secondary" onClick={() => navigate("trade")}>Open Trade</Button>}>
            {trading ? (
              <KeyValues
                items={[
                  ["Mode", MODE_LABEL[trading.mode], trading.mode === "LIVE" ? "text-live" : undefined],
                  ["Kill switch", trading.killSwitch.active ? "On, new orders blocked" : "Off", trading.killSwitch.active ? "text-down" : undefined],
                ]}
              />
            ) : (
              <Skeleton className="h-12" />
            )}
            <p className="mt-3 text-xs text-ink-3">Mode, limits, broker sessions and the kill switch are changed on the Trade page, where every order is confirmed.</p>
          </Panel>

          <Panel title="Data sources">
            {sources.error && <Notice tone="error">{sources.error}</Notice>}
            {!sources.data && !sources.error && <Skeleton className="h-20" />}
            <ul className="space-y-2">
              {sources.data?.sources.map((s) => (
                <li key={s.name} className="flex items-start gap-2 text-xs">
                  <StatusDot on={s.status !== "unavailable"} tone={s.status === "ok" ? "up" : "warn"} className="mt-1" />
                  <span className="min-w-0">
                    <span className="font-medium text-ink">{s.name}</span>
                    <span className="block text-ink-3">
                      {s.detail}
                      {s.asOf ? ` · ${shortTime(s.asOf)}` : ""}
                    </span>
                  </span>
                </li>
              ))}
            </ul>
          </Panel>

          <Panel title={`About ${BRAND.name}`}>
            <p className="text-sm text-ink-2">{BRAND.description}</p>
            <p className="mt-2 text-xs text-ink-3">
              Predictions are statistical estimates validated out of sample, and the engine abstains when the evidence is weak. They are research, not investment advice. Indian data without an Angel One session is delayed.
            </p>
          </Panel>
        </div>
      </div>
    </div>
  );
};
