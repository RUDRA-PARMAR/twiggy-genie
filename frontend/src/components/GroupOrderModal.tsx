"use client";

import { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  Check,
  Copy,
  ExternalLink,
  Plus,
  Trash2,
  Users,
  X,
} from "lucide-react";
import { api } from "@/lib/api";
import type { Cart, GroupOrder, GroupOrderPreview, Order } from "@/lib/types";

interface Props {
  open: boolean;
  cart: Cart | null;
  onClose: () => void;
  onOrderPlaced: (order: Order) => void;
}

export default function GroupOrderModal({ open, cart, onClose, onOrderPlaced }: Props) {
  const [groups, setGroups] = useState<GroupOrder[]>([]);
  const [selected, setSelected] = useState<GroupOrder | null>(null);
  const [title, setTitle] = useState("Friday Team Feast");
  const [lockToCartRest, setLockToCartRest] = useState(true);
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [preview, setPreview] = useState<GroupOrderPreview | null>(null);
  const [hvChecked, setHvChecked] = useState(false);

  const loadGroups = useCallback(async () => {
    try {
      const list = await api.listGroupOrders();
      setGroups(list);
      setSelected((prev) => {
        if (!prev) return list[0] ?? null;
        return list.find((g) => g.share_code === prev.share_code) ?? list[0] ?? null;
      });
    } catch {
      // ignore polling error
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    loadGroups();
    const timer = setInterval(loadGroups, 4000);
    return () => clearInterval(timer);
  }, [open, loadGroups]);

  if (!open) return null;

  const shareUrl =
    selected && typeof window !== "undefined"
      ? `${window.location.origin}/group/${selected.share_code}`
      : "";

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setPreview(null);
    try {
      const restId = lockToCartRest && cart?.restaurant_id ? cart.restaurant_id : null;
      const created = await api.createGroupOrder(title.trim() || "Team Order", restId);
      setGroups((prev) => [created, ...prev]);
      setSelected(created);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create group order");
    } finally {
      setBusy(false);
    }
  };

  const handleRemoveItem = async (itemId: number) => {
    if (!selected) return;
    setBusy(true);
    setError(null);
    setPreview(null);
    try {
      const updated = await api.removeGroupItem(selected.share_code, itemId);
      setSelected(updated);
      setGroups((prev) => prev.map((g) => (g.share_code === updated.share_code ? updated : g)));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not remove item");
    } finally {
      setBusy(false);
    }
  };

  const handlePreview = async () => {
    if (!selected) return;
    setBusy(true);
    setError(null);
    setHvChecked(false);
    try {
      const p = await api.previewGroupOrder(selected.share_code);
      setPreview(p);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not preview group order");
    } finally {
      setBusy(false);
    }
  };

  const handlePlace = async () => {
    if (!selected || !preview?.confirmation_id) return;
    setBusy(true);
    setError(null);
    try {
      const res = await api.placeGroupOrder(selected.share_code, preview.confirmation_id, hvChecked);
      setPreview(null);
      setHvChecked(false);
      onOrderPlaced(res.order);
      await loadGroups();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to place group order");
    } finally {
      setBusy(false);
    }
  };

  const copyLink = () => {
    if (!shareUrl) return;
    navigator.clipboard.writeText(shareUrl);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 backdrop-blur-[1px] p-4">
      <div className="w-full max-w-3xl bg-white rounded-3xl shadow-2xl border border-slate-200 overflow-hidden max-h-[90vh] flex flex-col">
        <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Users className="w-5 h-5 text-twiggy-600" />
            <div>
              <h2 className="text-base font-bold text-slate-900">Group Orders</h2>
              <p className="text-xs text-slate-500">
                Share one link — friends add items with their own diet & allergen guardrails.
              </p>
            </div>
          </div>
          <button type="button" onClick={onClose} className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-500">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto scrollbar-thin p-6 grid md:grid-cols-12 gap-5">
          {/* Left: create + list */}
          <div className="md:col-span-5 space-y-4">
            <form onSubmit={handleCreate} className="bg-slate-50 border border-slate-200 rounded-2xl p-3.5 space-y-2.5">
              <p className="text-xs font-bold text-slate-800">Start a new group link</p>
              <input
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Team lunch, hostel order..."
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs"
              />
              {cart?.restaurant_name && (
                <label className="flex items-center gap-2 text-[11px] text-slate-600 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={lockToCartRest}
                    onChange={(e) => setLockToCartRest(e.target.checked)}
                    className="accent-twiggy-500"
                  />
                  Lock to {cart.restaurant_name}
                </label>
              )}
              <button
                type="submit"
                disabled={busy}
                className="w-full inline-flex items-center justify-center gap-1.5 bg-twiggy-500 hover:bg-twiggy-600 text-white text-xs font-semibold py-2 rounded-xl disabled:opacity-60"
              >
                <Plus className="w-3.5 h-3.5" />
                Create share link
              </button>
            </form>

            <div className="space-y-2">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">Your groups</p>
              {groups.length === 0 ? (
                <p className="text-xs text-slate-500">No group orders yet.</p>
              ) : (
                groups.map((g) => (
                  <button
                    key={g.id}
                    type="button"
                    onClick={() => {
                      setSelected(g);
                      setPreview(null);
                      setError(null);
                    }}
                    className={`w-full text-left p-3 rounded-xl border text-xs transition ${
                      selected?.share_code === g.share_code
                        ? "border-twiggy-400 bg-twiggy-50/70"
                        : "border-slate-200 hover:bg-slate-50"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-slate-900 truncate">{g.title}</span>
                      <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-white border border-slate-200">
                        {g.status}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-500 mt-1">
                      {g.item_count} item(s) · ₹{g.total} · {g.restaurant_name || "Any restaurant"}
                    </p>
                  </button>
                ))
              )}
            </div>
          </div>

          {/* Right: active group details */}
          <div className="md:col-span-7 space-y-3">
            {error && (
              <div className="rounded-xl bg-red-50 border border-red-200 px-3 py-2 text-xs text-red-700">{error}</div>
            )}

            {!selected ? (
              <div className="h-full flex items-center justify-center text-center text-xs text-slate-500 py-10">
                Create or select a group order to share its invite link.
              </div>
            ) : (
              <>
                <div className="rounded-2xl border border-slate-200 bg-slate-50 p-3.5 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <p className="text-sm font-bold text-slate-900">{selected.title}</p>
                      <p className="text-[11px] text-slate-500">
                        {selected.city} · {selected.restaurant_name || "First friend picks the restaurant"}
                      </p>
                    </div>
                    <span className="text-[10px] font-bold bg-white border border-slate-200 px-2 py-1 rounded-full">
                      {selected.status}
                    </span>
                  </div>

                  <div className="flex items-center gap-2 bg-white border border-slate-200 rounded-xl px-3 py-1.5">
                    <code className="flex-1 text-[11px] font-mono text-slate-700 truncate">{shareUrl}</code>
                    <button
                      type="button"
                      onClick={copyLink}
                      className="text-slate-500 hover:text-slate-900"
                      title="Copy invite link"
                    >
                      {copied ? <Check className="w-4 h-4 text-emerald-600" /> : <Copy className="w-4 h-4" />}
                    </button>
                    <a
                      href={shareUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="text-twiggy-600 hover:text-twiggy-700"
                      title="Open friend view"
                    >
                      <ExternalLink className="w-4 h-4" />
                    </a>
                  </div>
                </div>

                <div className="space-y-2">
                  {selected.items.length === 0 ? (
                    <p className="text-xs text-slate-500 py-6 text-center border border-dashed border-slate-200 rounded-xl">
                      Waiting for friends to add items from the shared link (auto-refreshes every 4s).
                    </p>
                  ) : (
                    selected.items.map((it) => (
                      <div
                        key={it.id}
                        className="flex items-center justify-between gap-2 bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs"
                      >
                        <div className="min-w-0">
                          <p className="font-semibold text-slate-900 truncate">
                            {it.quantity} × {it.dish_name}
                          </p>
                          <p className="text-[11px] text-slate-500">
                            Added by <span className="font-semibold text-slate-700">{it.participant_name}</span> (
                            {it.participant_diet}
                            {it.participant_allergens.length > 0 ? `, no ${it.participant_allergens.join("/")}` : ""})
                          </p>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <span className="font-bold text-slate-900">₹{it.line_total}</span>
                          {selected.status === "OPEN" && (
                            <button
                              type="button"
                              onClick={() => handleRemoveItem(it.id)}
                              className="text-slate-400 hover:text-red-600"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                    ))
                  )}
                </div>

                {selected.items.length > 0 && (
                  <div className="border-t border-slate-100 pt-3 space-y-2">
                    <div className="flex flex-wrap gap-1.5 text-[11px]">
                      {Object.entries(selected.participant_totals).map(([name, amt]) => (
                        <span key={name} className="bg-slate-100 text-slate-700 px-2 py-0.5 rounded-full">
                          {name}: <strong>₹{amt}</strong>
                        </span>
                      ))}
                    </div>

                    {selected.requires_high_value_confirm && selected.status === "OPEN" && (
                      <div className="flex items-start gap-2 rounded-xl bg-amber-50 border border-amber-300 px-3 py-2 text-xs text-amber-800">
                        <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600" />
                        <span>
                          Total ₹{selected.total} exceeds ₹{selected.high_value_threshold}. Explicit host confirmation
                          required before placing.
                        </span>
                      </div>
                    )}

                    <div className="flex justify-between text-sm font-bold text-slate-900">
                      <span>Group Total ({selected.item_count} items)</span>
                      <span>₹{selected.total}</span>
                    </div>

                    {selected.status === "ORDERED" && selected.created_order_id ? (
                      <div className="rounded-xl bg-emerald-50 border border-emerald-200 px-3 py-2 text-xs text-emerald-800">
                        Placed as tracked order <span className="font-mono font-bold">{selected.created_order_id}</span>.
                      </div>
                    ) : !preview ? (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={handlePreview}
                        className="w-full bg-twiggy-500 hover:bg-twiggy-600 text-white text-xs font-semibold py-2.5 rounded-xl disabled:opacity-60"
                      >
                        Preview Group Order (Host Checkout)
                      </button>
                    ) : (
                      <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-3 space-y-2">
                        <p className="text-[11px] font-mono text-emerald-800">
                          Confirmation ID: <strong>{preview.confirmation_id}</strong>
                        </p>
                        {preview.requires_high_value_confirm && (
                          <label className="flex items-start gap-2 text-xs text-slate-800 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={hvChecked}
                              onChange={(e) => setHvChecked(e.target.checked)}
                              className="mt-0.5 accent-twiggy-500"
                            />
                            <span>I explicitly confirm placing this ₹{selected.total} group order.</span>
                          </label>
                        )}
                        <div className="flex gap-2">
                          <button
                            type="button"
                            onClick={() => setPreview(null)}
                            className="flex-1 text-xs font-semibold bg-white border border-slate-200 py-2 rounded-lg"
                          >
                            Cancel
                          </button>
                          <button
                            type="button"
                            disabled={busy || (preview.requires_high_value_confirm && !hvChecked)}
                            onClick={handlePlace}
                            className="flex-1 text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 text-white py-2 rounded-lg disabled:opacity-50"
                          >
                            Confirm & Place
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
