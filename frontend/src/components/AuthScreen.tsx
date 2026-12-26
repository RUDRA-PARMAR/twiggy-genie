"use client";

import { useState } from "react";
import { ShieldCheck, Sparkles, UtensilsCrossed } from "lucide-react";
import { api, setStoredToken } from "@/lib/api";
import { ALL_ALLERGENS, ALL_CITIES, ALL_DIETS, type Diet, type UserProfile } from "@/lib/types";

interface Props {
  onAuth: (user: UserProfile) => void;
}

const DEMO_ACCOUNTS = [
  { label: "Aarav (Veg · No Peanut · BLR)", email: "aarav@twiggy.demo", password: "password123" },
  { label: "Diya (Jain · No Gluten · BOM)", email: "diya@twiggy.demo", password: "password123" },
  { label: "Kabir (Non-Veg · No Shellfish · MAA)", email: "kabir@twiggy.demo", password: "password123" },
];

export default function AuthScreen({ onAuth }: Props) {
  const [mode, setMode] = useState<"login" | "signup">("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [fullName, setFullName] = useState("");
  const [city, setCity] = useState<string>("Bengaluru");
  const [address, setAddress] = useState("");
  const [diet, setDiet] = useState<Diet>("veg");
  const [allergens, setAllergens] = useState<string[]>([]);
  const [budget, setBudget] = useState<number>(500);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const toggleAllergen = (a: string) => {
    setAllergens((prev) => (prev.includes(a) ? prev.filter((x) => x !== a) : [...prev, a]));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res =
        mode === "login"
          ? await api.login(email, password)
          : await api.signup({
              email,
              password,
              full_name: fullName || "Twiggy User",
              city,
              address: address.trim() || undefined,
              diet,
              allergens,
              default_budget: budget,
            });
      setStoredToken(res.token);
      onAuth(res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Authentication failed");
    } finally {
      setLoading(false);
    }
  };

  const quickLogin = async (demoEmail: string, demoPassword: string) => {
    setMode("login");
    setEmail(demoEmail);
    setPassword(demoPassword);
    setError(null);
    setLoading(true);
    try {
      const res = await api.login(demoEmail, demoPassword);
      setStoredToken(res.token);
      onAuth(res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Demo login failed");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#FAF9F6] flex flex-col justify-center items-center px-4 py-10">
      <div className="w-full max-w-5xl grid md:grid-cols-2 rounded-3xl overflow-hidden shadow-xl bg-white border border-slate-200/80">
        {/* Left brand panel */}
        <div className="bg-gradient-to-br from-[#FC8019] via-[#F26B0F] to-[#BD5104] p-8 md:p-10 text-white flex flex-col justify-between">
          <div>
            <div className="inline-flex items-center gap-2.5 bg-white/15 backdrop-blur px-3.5 py-1.5 rounded-full text-sm font-medium">
              <UtensilsCrossed className="w-4 h-4" />
              Twiggy Genie · India AI Open
            </div>
            <h1 className="mt-6 text-3xl md:text-4xl font-bold tracking-tight leading-tight">
              Order food from any AI assistant, over MCP.
            </h1>
            <p className="mt-4 text-orange-50 text-sm md:text-base leading-relaxed">
              120 restaurants and 3,000 dishes across 6 Indian cities — exposed as a
              per-user authenticated Streamable HTTP MCP server at <code className="bg-white/20 px-1.5 py-0.5 rounded text-xs font-mono">/mcp</code>.
            </p>
          </div>

          <div className="mt-8 space-y-3">
            <div className="flex items-start gap-3 bg-white/10 rounded-2xl p-3.5">
              <ShieldCheck className="w-5 h-5 shrink-0 mt-0.5 text-orange-100" />
              <div className="text-xs leading-relaxed">
                <p className="font-semibold text-white">Code-Enforced Guardrails</p>
                <p className="text-orange-100">
                  Diet (Veg / Jain / Eggetarian), allergens, closed restaurants, prompt-injection stripping & ₹2,000 confirmation checks live in Python code.
                </p>
              </div>
            </div>
            <div className="flex items-start gap-3 bg-white/10 rounded-2xl p-3.5">
              <Sparkles className="w-5 h-5 shrink-0 mt-0.5 text-orange-100" />
              <div className="text-xs leading-relaxed">
                <p className="font-semibold text-white">Try Demo Profiles Instantly</p>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {DEMO_ACCOUNTS.map((d) => (
                    <button
                      key={d.email}
                      type="button"
                      disabled={loading}
                      onClick={() => quickLogin(d.email, d.password)}
                      className="text-[11px] font-medium bg-white text-[#BD5104] hover:bg-orange-50 px-2.5 py-1 rounded-full transition disabled:opacity-60"
                    >
                      {d.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Right form panel */}
        <div className="p-8 md:p-10 flex flex-col justify-center">
          <div className="flex gap-1 bg-slate-100 p-1 rounded-xl w-fit mb-6">
            <button
              type="button"
              onClick={() => {
                setMode("login");
                setError(null);
              }}
              className={`px-4 py-1.5 text-sm font-semibold rounded-lg transition ${
                mode === "login" ? "bg-white text-slate-900 shadow-sm" : "text-slate-500 hover:text-slate-700"
              }`}
            >
              Sign in
            </button>
            <button
              type="button"
              onClick={() => {
                setMode("signup");
                setError(null);
              }}
              className={`px-4 py-1.5 text-sm font-semibold rounded-lg transition ${
                mode === "signup" ? "bg-white text-slate-900 shadow-sm" : "text-slate-500 hover:text-slate-700"
              }`}
            >
              Create account
            </button>
          </div>

          <h2 className="text-xl font-bold text-slate-900">
            {mode === "login" ? "Welcome back" : "Set up your food profile"}
          </h2>
          <p className="text-sm text-slate-500 mt-1">
            {mode === "login"
              ? "Your cart, orders, and dietary guardrails are strictly isolated per account."
              : "Genie enforces your diet, allergens, and budget on every tool call."}
          </p>

          {error && (
            <div className="mt-4 rounded-xl bg-red-50 border border-red-200 px-3.5 py-2.5 text-sm text-red-700">
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit} className="mt-5 space-y-3.5">
            {mode === "signup" && (
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Full name</label>
                <input
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Rudra Patel"
                  className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-twiggy-500/40 focus:border-twiggy-500"
                />
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className={mode === "login" ? "sm:col-span-2" : ""}>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Email</label>
                <input
                  required
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.com"
                  className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-twiggy-500/40 focus:border-twiggy-500"
                />
              </div>
              <div className={mode === "login" ? "sm:col-span-2" : ""}>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Password</label>
                <input
                  required
                  type="password"
                  minLength={6}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Min 6 characters"
                  className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-twiggy-500/40 focus:border-twiggy-500"
                />
              </div>
            </div>

            {mode === "signup" && (
              <>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">City</label>
                    <select
                      value={city}
                      onChange={(e) => setCity(e.target.value)}
                      className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-twiggy-500/40 focus:border-twiggy-500"
                    >
                      {ALL_CITIES.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Default budget (₹)</label>
                    <input
                      type="number"
                      min={50}
                      max={50000}
                      value={budget}
                      onChange={(e) => setBudget(Number(e.target.value) || 500)}
                      className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-twiggy-500/40 focus:border-twiggy-500"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Delivery address <span className="text-slate-400 font-normal">(optional — defaults to city center)</span>
                  </label>
                  <input
                    value={address}
                    onChange={(e) => setAddress(e.target.value)}
                    placeholder="Flat 4B, Indiranagar, Bengaluru"
                    className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-twiggy-500/40 focus:border-twiggy-500"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">Diet preference</label>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    {ALL_DIETS.map((d) => (
                      <button
                        key={d.value}
                        type="button"
                        onClick={() => setDiet(d.value)}
                        className={`px-2.5 py-1.5 rounded-xl border text-xs font-semibold transition ${
                          diet === d.value
                            ? "border-twiggy-500 bg-twiggy-50 text-twiggy-700"
                            : "border-slate-200 text-slate-600 hover:bg-slate-50"
                        }`}
                      >
                        {d.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Allergens to block in code
                  </label>
                  <div className="flex flex-wrap gap-1.5">
                    {ALL_ALLERGENS.map((a) => {
                      const active = allergens.includes(a);
                      return (
                        <button
                          key={a}
                          type="button"
                          onClick={() => toggleAllergen(a)}
                          className={`px-2.5 py-1 rounded-full border text-xs font-medium transition ${
                            active
                              ? "border-red-400 bg-red-50 text-red-700"
                              : "border-slate-200 text-slate-600 hover:bg-slate-50"
                          }`}
                        >
                          {a.replace("_", " ")}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </>
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full mt-2 bg-twiggy-500 hover:bg-twiggy-600 text-white font-semibold py-2.5 rounded-xl transition shadow-sm disabled:opacity-60"
            >
              {loading ? "Please wait..." : mode === "login" ? "Sign in to Genie" : "Create account & start ordering"}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
