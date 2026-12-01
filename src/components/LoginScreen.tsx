import React, { useState } from "react";
import { Lock, RefreshCw, ShieldCheck } from "lucide-react";
import { api, errorMessage } from "../lib/api";

export const LoginScreen: React.FC<{ onSuccess: () => void }> = ({ onSuccess }) => {
  const [password, setPassword] = useState("");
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
    <div className="min-h-screen bg-[#07090e] text-gray-100 flex items-center justify-center p-4 font-sans">
      <form
        onSubmit={handleSubmit}
        className="bg-[#0e121b] border border-gray-800 w-full max-w-sm rounded-2xl p-6 space-y-5 shadow-2xl"
      >
        <div className="flex items-center gap-3">
          <div className="p-2.5 rounded-xl bg-emerald-500/20 text-emerald-400 border border-emerald-500/30">
            <ShieldCheck className="w-6 h-6" />
          </div>
          <div>
            <h1 className="text-lg font-black text-white">TradeVisor AI</h1>
            <p className="text-xs text-gray-400">Owner sign-in</p>
          </div>
        </div>

        <div>
          <label htmlFor="password" className="text-gray-400 text-xs block mb-1">
            Password
          </label>
          <div className="relative">
            <Lock className="w-4 h-4 text-gray-500 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              id="password"
              type="password"
              autoComplete="current-password"
              autoFocus
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full bg-gray-900 border border-gray-700 rounded-xl pl-9 pr-3 py-2.5 text-white text-sm focus:outline-none focus:border-emerald-500"
            />
          </div>
        </div>

        {error && (
          <p role="alert" className="text-xs text-rose-400 bg-rose-500/10 border border-rose-500/30 rounded-lg px-3 py-2">
            {error}
          </p>
        )}

        <button
          type="submit"
          disabled={submitting || !password}
          className="w-full py-2.5 bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-gray-950 font-bold rounded-xl text-sm flex items-center justify-center gap-2 cursor-pointer"
        >
          {submitting && <RefreshCw className="w-4 h-4 animate-spin" />}
          Sign in
        </button>
      </form>
    </div>
  );
};
