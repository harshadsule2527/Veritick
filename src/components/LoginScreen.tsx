import React, { useState } from "react";
import { Eye, EyeOff } from "lucide-react";
import { api, errorMessage } from "../lib/api";
import { Button, Field, Input, Notice } from "./ui";
import { BRAND, Wordmark } from "./layout/Brand";

export const LoginScreen: React.FC<{ onSuccess: () => void }> = ({ onSuccess }) => {
  const [password, setPassword] = useState("");
  const [visible, setVisible] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      await api("/api/auth/login", { body: { password } });
      setPassword("");
      onSuccess();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="flex min-h-dvh flex-col bg-canvas">
      <div className="flex flex-1 items-center justify-center px-4 py-12">
        <div className="w-full max-w-[360px]">
          <Wordmark className="mb-3" />
          <p className="tv-eyebrow mb-10">{BRAND.tagline}</p>
          <h1 className="font-serif text-xl font-medium tracking-[-0.01em] text-ink">Sign in</h1>
          <div className="tv-ruler mt-3" aria-hidden />
          <p className="mt-3 text-sm text-ink-3">This console is private to its owner.</p>

          <form onSubmit={handleSubmit} className="mt-8 space-y-5">
            <Field label="Password">
              {(p) => (
                <div className="relative">
                  <Input
                    {...p}
                    type={visible ? "text" : "password"}
                    autoComplete="current-password"
                    autoFocus
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="h-10 pr-10"
                  />
                  <button
                    type="button"
                    onClick={() => setVisible((v) => !v)}
                    aria-label={visible ? "Hide password" : "Show password"}
                    className="absolute inset-y-0 right-0 flex w-10 items-center justify-center text-ink-3 hover:text-ink"
                  >
                    {visible ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                  </button>
                </div>
              )}
            </Field>

            {error && <Notice tone="error">{error}</Notice>}

            <Button type="submit" variant="primary" size="lg" block loading={submitting} disabled={!password}>
              Sign in
            </Button>
          </form>
        </div>
      </div>
      <p className="px-4 pb-6 text-center text-xs text-ink-3">Veritick · NSE and BSE through Angel One, crypto futures through Binance</p>
    </div>
  );
};
