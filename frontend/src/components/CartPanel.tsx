"use client";

import { useState } from "react";
import {
  AlertTriangle,
  Clock,
  FastForward,
  MapPin,
  Minus,
  Plus,
  ShoppingBag,
  Trash2,
  XCircle,
} from "lucide-react";
import { api } from "@/lib/api";
import type { Cart, Order, PreviewOrderResponse } from "@/lib/types";

interface Props {
  cart: Cart | null;
  activeOrder: Order | null;
  onCartChange: (cart: Cart) => void;
  onOrderPlaced: (order: Order) => void;
  onOpenOrders: () => void;
  onBrowse: () => void;
}

function DietDot({ vegType }: { vegType: string }) {
  const color =
    vegType === "veg"
      ? "border-emerald-600 text-emerald-600"
      : vegType === "egg"
      ? "border-amber-500 text-amber-500"
      : "border-red-600 text-red-600";
  const fill =
    vegType === "veg" ? "bg-emerald-600" : vegType === "egg" ? "bg-amber-500" : "bg-red-600";
  return (
    <span className={`inline-flex items-center justify-center w-3.5 h-3.5 border rounded-sm shrink-0 ${color}`}>
      <span className={`w-1.5 h-1.5 rounded-full ${fill}`} />
    </span>
  );
}

export default function CartPanel({
  cart,
  activeOrder,
  onCartChange,
  onOrderPlaced,
  onOpenOrders,
  onBrowse,
}: Props) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [preview, setPreview] = useState<PreviewOrderResponse | null>(null);
  const [highValueChecked, setHighValueChecked] = useState(false);

  const handleQty = async (dishId: string, nextQty: number) => {
    setBusy(true);
    setError(null);
    setPreview(null);
    try {
      const res = await api.updateCartItem(dishId, nextQty);
      onCartChange(res.cart);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update cart");
    } finally {
      setBusy(false);
    }
  };

  const handleClear = async () => {
    setBusy(true);
    setError(null);
    setPreview(null);
    try {
      const updated = await api.clearCart();
      onCartChange(updated);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to clear cart");
    } finally {
      setBusy(false);
    }
  };

  const handlePreview = async () => {
    setBusy(true);
    setError(null);
    setHighValueChecked(false);
    try {
      const res = await api.previewOrder();
      setPreview(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to preview order");
    } finally {
      setBusy(false);
    }
  };

  const handlePlaceOrder = async () => {
    if (!preview?.confirmation_id) return;
    setBusy(true);
    setError(null);
    try {
      const res = await api.placeOrder(preview.confirmation_id, highValueChecked);
      setPreview(null);
      setHighValueChecked(false);
      onOrderPlaced(res.order);
      const freshCart = await api.getCart();
      onCartChange(freshCart);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Order failed");
    } finally {
      setBusy(false);
    }
  };

  const handleAdvanceActive = async () => {
    if (!activeOrder) return;
    setBusy(true);
    try {
      const updated = await api.advanceOrder(activeOrder.id);
      onOrderPlaced(updated);
    } finally {
      setBusy(false);
    }
  };

  const handleCancelActive = async () => {
    if (!activeOrder) return;
    setBusy(true);
    try {
      const res = await api.cancelOrder(activeOrder.id);
      onOrderPlaced(res.order);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Cannot cancel order");
    } finally {
      setBusy(false);
    }
  };

  const items = cart?.items ?? [];

  return (
    <div className="flex flex-col h-full gap-3">
      {/* Live active order card */}
      {activeOrder && activeOrder.status !== "CANCELLED" && (
        <div className="bg-white rounded-2xl border border-twiggy-200 shadow-sm p-3.5">
          <div className="flex items-center justify-between gap-2">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wide text-twiggy-600">
                Live Order · {activeOrder.id}
              </p>
              <p className="text-sm font-bold text-slate-900">{activeOrder.restaurant_name}</p>
            </div>
            <span
              className={`text-[11px] font-bold px-2.5 py-1 rounded-full ${
                activeOrder.status === "DELIVERED"
                  ? "bg-emerald-100 text-emerald-700"
                  : "bg-twiggy-50 text-twiggy-700"
              }`}
            >
              {activeOrder.status.replace(/_/g, " ")}
            </span>
          </div>

          <div className="mt-3 flex gap-1">
            {activeOrder.lifecycle.map((stage, idx) => (
              <div
                key={stage}
                className={`h-1.5 flex-1 rounded-full transition-all ${
                  idx <= activeOrder.current_step_index ? "bg-twiggy-500" : "bg-slate-200"
                }`}
                title={stage}
              />
            ))}
          </div>

          <div className="mt-2.5 flex items-center justify-between text-xs text-slate-500">
            <span>₹{activeOrder.total} · ETA ~{activeOrder.estimated_eta_minutes}m</span>
            <div className="flex items-center gap-1.5">
              {activeOrder.status !== "DELIVERED" && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleAdvanceActive}
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-twiggy-700 bg-twiggy-50 hover:bg-twiggy-100 px-2 py-1 rounded-lg transition"
                  title="Fast-forward simulator stage"
                >
                  <FastForward className="w-3 h-3" />
                  Step
                </button>
              )}
              {activeOrder.can_cancel && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleCancelActive}
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-red-600 bg-red-50 hover:bg-red-100 px-2 py-1 rounded-lg transition"
                >
                  <XCircle className="w-3 h-3" />
                  Cancel
                </button>
              )}
              <button
                type="button"
                onClick={onOpenOrders}
                className="text-[11px] font-semibold text-slate-700 hover:underline px-1"
              >
                All
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Cart card */}
      <div className="flex-1 min-h-0 flex flex-col bg-white rounded-2xl border border-slate-200/90 shadow-sm overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between bg-slate-50/50">
          <div className="flex items-center gap-2">
            <ShoppingBag className="w-4 h-4 text-twiggy-600" />
            <h2 className="text-sm font-bold text-slate-900">Live Cart</h2>
            {cart && cart.item_count > 0 && (
              <span className="text-[11px] font-bold bg-twiggy-500 text-white px-2 py-0.5 rounded-full">
                {cart.item_count}
              </span>
            )}
          </div>
          {items.length > 0 && (
            <button
              type="button"
              onClick={handleClear}
              disabled={busy}
              className="text-xs text-slate-500 hover:text-red-600 inline-flex items-center gap-1 transition"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Clear
            </button>
          )}
        </div>

        {error && (
          <div className="mx-3 mt-3 rounded-xl bg-red-50 border border-red-200 px-3 py-2 text-xs text-red-700">
            {error}
          </div>
        )}

        <div className="flex-1 overflow-y-auto scrollbar-thin px-4 py-3">
          {items.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center text-center py-8">
              <div className="w-12 h-12 rounded-2xl bg-slate-100 text-slate-400 flex items-center justify-center mb-2.5">
                <ShoppingBag className="w-5 h-5" />
              </div>
              <p className="text-sm font-semibold text-slate-700">Your cart is empty</p>
              <p className="text-xs text-slate-500 mt-1 max-w-[210px]">
                Ask Genie to pick dishes or browse restaurants manually.
              </p>
              <button
                type="button"
                onClick={onBrowse}
                className="mt-4 text-xs font-semibold text-twiggy-700 bg-twiggy-50 hover:bg-twiggy-100 border border-twiggy-200 px-3.5 py-2 rounded-xl transition"
              >
                Browse restaurants
              </button>
            </div>
          ) : (
            <div className="space-y-3">
              <div className="rounded-xl bg-slate-50 border border-slate-200/70 px-3 py-2">
                <p className="text-xs font-bold text-slate-900">{cart?.restaurant_name}</p>
                <div className="flex items-center gap-3 mt-1 text-[11px] text-slate-500">
                  <span className="inline-flex items-center gap-1">
                    <Clock className="w-3 h-3" /> ~{cart?.estimated_eta_minutes} mins
                  </span>
                  <span className="inline-flex items-center gap-1 truncate">
                    <MapPin className="w-3 h-3 shrink-0" /> {cart?.delivery_address}
                  </span>
                </div>
              </div>

              {items.map((item) => (
                <div
                  key={item.dish_id}
                  className="flex items-start justify-between gap-2 pb-3 border-b border-slate-100 last:border-0"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <DietDot vegType={item.veg_type} />
                      <p className="text-sm font-semibold text-slate-900 truncate">{item.dish_name}</p>
                    </div>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      ₹{item.unit_price} each · Spice {item.spice_level}/5
                      {item.jain_friendly ? " · Jain" : ""}
                    </p>
                  </div>
                  <div className="flex flex-col items-end gap-1 shrink-0">
                    <div className="inline-flex items-center border border-slate-200 rounded-lg overflow-hidden bg-white">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handleQty(item.dish_id, item.quantity - 1)}
                        className="w-6 h-6 flex items-center justify-center text-slate-600 hover:bg-slate-100"
                        aria-label="Decrease quantity"
                      >
                        <Minus className="w-3 h-3" />
                      </button>
                      <span className="w-6 text-center text-xs font-bold text-slate-900">{item.quantity}</span>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handleQty(item.dish_id, item.quantity + 1)}
                        className="w-6 h-6 flex items-center justify-center text-slate-600 hover:bg-slate-100"
                        aria-label="Increase quantity"
                      >
                        <Plus className="w-3 h-3" />
                      </button>
                    </div>
                    <span className="text-xs font-bold text-slate-900">₹{item.line_total}</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Totals & two-step confirmation */}
        {items.length > 0 && cart && (
          <div className="p-4 border-t border-slate-100 bg-slate-50/50 space-y-2.5">
            {cart.requires_high_value_confirm && (
              <div className="flex items-start gap-2 rounded-xl bg-amber-50 border border-amber-300 px-3 py-2 text-xs text-amber-800">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600" />
                <span>
                  High-value order: total exceeds ₹{cart.high_value_threshold.toLocaleString("en-IN")}. Extra
                  confirmation is required before placing.
                </span>
              </div>
            )}

            <div className="space-y-1 text-xs text-slate-600">
              <div className="flex justify-between">
                <span>Subtotal</span>
                <span>₹{cart.subtotal}</span>
              </div>
              <div className="flex justify-between">
                <span>Delivery fee</span>
                <span className="text-emerald-700 font-medium">FREE</span>
              </div>
              <div className="flex justify-between text-sm font-bold text-slate-900 pt-1 border-t border-slate-200/80">
                <span>Total</span>
                <span>₹{cart.total}</span>
              </div>
            </div>

            {!preview ? (
              <button
                type="button"
                disabled={busy}
                onClick={handlePreview}
                className="w-full bg-twiggy-500 hover:bg-twiggy-600 text-white text-sm font-semibold py-2.5 rounded-xl transition shadow-sm disabled:opacity-60"
              >
                {busy ? "Checking guardrails..." : "Preview Order"}
              </button>
            ) : (
              <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-3 space-y-2">
                <div className="text-[11px] font-mono text-emerald-800">
                  Confirmation ID: <span className="font-bold">{preview.confirmation_id}</span>
                </div>
                {preview.requires_high_value_confirm && (
                  <label className="flex items-start gap-2 text-xs text-slate-800 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={highValueChecked}
                      onChange={(e) => setHighValueChecked(e.target.checked)}
                      className="mt-0.5 accent-twiggy-500"
                    />
                    <span>I explicitly confirm placing this ₹{preview.total} order (above ₹{preview.high_value_threshold}).</span>
                  </label>
                )}
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setPreview(null)}
                    className="flex-1 text-xs font-semibold border border-slate-200 bg-white text-slate-700 py-2 rounded-lg hover:bg-slate-50"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={busy || (preview.requires_high_value_confirm && !highValueChecked)}
                    onClick={handlePlaceOrder}
                    className="flex-1 text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 text-white py-2 rounded-lg disabled:opacity-50"
                  >
                    Confirm & Place
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
