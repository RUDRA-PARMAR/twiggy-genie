"use client";

import { useEffect, useState } from "react";
import { Check, Copy, PlugZap, X } from "lucide-react";
import { api } from "@/lib/api";
import { ALL_ALLERGENS, ALL_CITIES, ALL_DIETS, type Diet, type UserProfile } from "@/lib/types";

interface Props {
  open: boolean;
  user: UserProfile;
  onClose: () => void;
  onSaved: (user: UserProfile) => void;
}

export default function ProfileModal({ open, user, onClose, onSaved }: Props) {
  const [fullName, setFullName] = useState(user.full_name);
  const [city, setCity] = useState(user.city);
  const [address, setAddress] = useState(user.address);
  const [diet, setDiet] = useState<Diet>(user.diet);
  const [allergens, setAllergens] = useState<string[]>(user.allergens);
  const [budget, setBudget] = useState(user.default_budget);
  const [saving, setSaving] = useState(false);
  const [mcpToken, setMcpToken] = useState<string>("");
  const [copied, setCopied] = useState<"token" | "url" | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setFullName(user.full_name);
    setCity(user.city);
    setAddress(user.address);
    setDiet(user.diet);
    setAllergens(user.allergens);
    setBudget(user.default_budget);
    api
      .getMcpToken()
      .then((res) => setMcpToken(res.token))
      .catch(() => {});
  }, [open, user]);

  if (!open) return null;

  const mcpUrl = typeof window !== "undefined" ? `${window.location.origin}/mcp` : "https://your-app.vercel.app/mcp";

  const toggleAllergen = (a: string) => {
    setAllergens((prev) => (prev.includes(a) ? prev.filter((x) => x !== a) : [...prev, a]));
  };

  const copyText = (val: string, kind: "token" | "url") => {
    navigator.clipboard.writeText(val);
    setCopied(kind);
    setTimeout(() => setCopied(null), 1800);
  };

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const updated = await api.updateProfile({
        full_name: fullName,
        city,
        address,
        diet,
        allergens,
        default_budget: budget,
      });
      onSaved(updated);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save profile");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 backdrop-blur-[1px] p-4">
      <div className="w-full max-w-xl bg-white rounded-3xl shadow-2xl border border-slate-200 overflow-hidden max-h-[90vh] flex flex-col">
        <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between">
          <h2 className="text-base font-bold text-slate-900">Profile & MCP Connection</h2>
          <button type="button" onClick={onClose} className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-500">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 overflow-y-auto scrollbar-thin space-y-6">
          {error && (
            <div className="rounded-xl bg-red-50 border border-red-200 px-3 py-2 text-xs text-red-700">{error}</div>
          )}

          <form onSubmit={save} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Full name</label>
                <input
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">City</label>
                <select
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm bg-white"
                >
                  {ALL_CITIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-slate-700 mb-1">Delivery address (locked against prompt injections)</label>
                <input
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Budget (₹)</label>
                <input
                  type="number"
                  min={50}
                  max={50000}
                  value={budget}
                  onChange={(e) => setBudget(Number(e.target.value) || 500)}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">Diet</label>
              <div className="grid grid-cols-4 gap-2">
                {ALL_DIETS.map((d) => (
                  <button
                    key={d.value}
                    type="button"
                    onClick={() => setDiet(d.value)}
                    className={`py-1.5 rounded-xl border text-xs font-semibold ${
                      diet === d.value
                        ? "border-twiggy-500 bg-twiggy-50 text-twiggy-700"
                        : "border-slate-200 text-slate-600"
                    }`}
                  >
                    {d.label}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">Excluded allergens</label>
              <div className="flex flex-wrap gap-1.5">
                {ALL_ALLERGENS.map((a) => (
                  <button
                    key={a}
                    type="button"
                    onClick={() => toggleAllergen(a)}
                    className={`px-2.5 py-1 rounded-full border text-xs font-medium ${
                      allergens.includes(a)
                        ? "border-red-400 bg-red-50 text-red-700"
                        : "border-slate-200 text-slate-600"
                    }`}
                  >
                    {a.replace("_", " ")}
                  </button>
                ))}
              </div>
            </div>

            <button
              type="submit"
              disabled={saving}
              className="w-full bg-twiggy-500 hover:bg-twiggy-600 text-white text-sm font-semibold py-2.5 rounded-xl"
            >
              {saving ? "Saving..." : "Save profile"}
            </button>
          </form>

          {/* Connect external MCP clients */}
          <div className="border-t border-slate-100 pt-5 space-y-3">
            <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
              <PlugZap className="w-4 h-4 text-twiggy-600" />
              Connect Claude Desktop, Cursor, or MCP Inspector
            </div>
            <div className="space-y-2 text-xs">
              <div>
                <p className="text-slate-500 mb-1">Streamable HTTP Endpoint</p>
                <div className="flex items-center gap-2 bg-slate-50 border border-slate-200 rounded-xl px-3 py-2">
                  <code className="flex-1 font-mono text-slate-800 truncate">{mcpUrl}</code>
                  <button
                    type="button"
                    onClick={() => copyText(mcpUrl, "url")}
                    className="text-slate-500 hover:text-slate-900"
                  >
                    {copied === "url" ? <Check className="w-4 h-4 text-emerald-600" /> : <Copy className="w-4 h-4" />}
                  </button>
                </div>
              </div>
              <div>
                <p className="text-slate-500 mb-1">Your Bearer Token</p>
                <div className="flex items-center gap-2 bg-slate-50 border border-slate-200 rounded-xl px-3 py-2">
                  <code className="flex-1 font-mono text-slate-800 truncate">{mcpToken || "Loading..."}</code>
                  <button
                    type="button"
                    disabled={!mcpToken}
                    onClick={() => copyText(mcpToken, "token")}
                    className="text-slate-500 hover:text-slate-900"
                  >
                    {copied === "token" ? <Check className="w-4 h-4 text-emerald-600" /> : <Copy className="w-4 h-4" />}
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
