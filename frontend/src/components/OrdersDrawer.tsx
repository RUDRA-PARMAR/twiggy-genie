"use client";

import { useState } from "react";
import { FastForward, MapPin, PackageCheck, X, XCircle } from "lucide-react";
import { api } from "@/lib/api";
import type { Order } from "@/lib/types";

interface Props {
  open: boolean;
  orders: Order[];
  onClose: () => void;
  onOrderUpdated: (order: Order) => void;
}

export default function OrdersDrawer({ open, orders, onClose, onOrderUpdated }: Props) {
  const [busyId, setBusyId] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  if (!open) return null;

  const advance = async (id: string) => {
    setBusyId(id);
    setErr(null);
    try {
      const updated = await api.advanceOrder(id);
      onOrderUpdated(updated);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Failed to advance order");
    } finally {
      setBusyId(null);
    }
  };

  const cancel = async (id: string) => {
    setBusyId(id);
    setErr(null);
    try {
      const res = await api.cancelOrder(id);
      onOrderUpdated(res.order);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Failed to cancel order");
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-slate-900/40 backdrop-blur-[1px]">
      <div className="w-full max-w-xl bg-[#FAF9F6] h-full flex flex-col shadow-2xl border-l border-slate-200">
        <div className="px-5 py-4 bg-white border-b border-slate-200 flex items-center justify-between">
          <div>
            <h2 className="text-base font-bold text-slate-900">Your Orders</h2>
            <p className="text-xs text-slate-500">
              Live SSE tracking · PLACED → ACCEPTED → PREPARING → OUT FOR DELIVERY → DELIVERED
            </p>
          </div>
          <button type="button" onClick={onClose} className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-500">
            <X className="w-5 h-5" />
          </button>
        </div>

        {err && (
          <div className="mx-4 mt-3 px-3 py-2 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700">
            {err}
          </div>
        )}

        <div className="flex-1 overflow-y-auto scrollbar-thin p-4 space-y-3">
          {orders.length === 0 ? (
            <div className="text-center py-16 text-slate-500">
              <PackageCheck className="w-8 h-8 mx-auto mb-2 text-slate-300" />
              <p className="text-sm font-semibold">No orders placed yet</p>
              <p className="text-xs mt-1">Ask Genie to find a meal and confirm your preview to place an order.</p>
            </div>
          ) : (
            orders.map((order) => (
              <div key={order.id} className="bg-white border border-slate-200 rounded-2xl p-4 shadow-sm space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="font-mono text-[11px] text-slate-400">{order.id}</p>
                    <p className="text-sm font-bold text-slate-900">{order.restaurant_name}</p>
                    <p className="text-[11px] text-slate-500 flex items-center gap-1 mt-0.5">
                      <MapPin className="w-3 h-3" /> {order.delivery_address}
                    </p>
                  </div>
                  <span
                    className={`text-[11px] font-bold px-2.5 py-1 rounded-full shrink-0 ${
                      order.status === "DELIVERED"
                        ? "bg-emerald-100 text-emerald-700"
                        : order.status === "CANCELLED"
                        ? "bg-slate-200 text-slate-600"
                        : "bg-twiggy-50 text-twiggy-700"
                    }`}
                  >
                    {order.status.replace(/_/g, " ")}
                  </span>
                </div>

                {order.status !== "CANCELLED" && (
                  <div className="grid grid-cols-5 gap-1">
                    {order.lifecycle.map((stage, idx) => (
                      <div key={stage} className="space-y-1">
                        <div
                          className={`h-1.5 rounded-full ${
                            idx <= order.current_step_index ? "bg-twiggy-500" : "bg-slate-200"
                          }`}
                        />
                        <p className="text-[9px] text-slate-500 truncate">{stage.replace(/_/g, " ")}</p>
                      </div>
                    ))}
                  </div>
                )}

                <div className="text-xs text-slate-600 border-t border-slate-100 pt-2 space-y-0.5">
                  {order.items.map((it) => (
                    <div key={it.dish_id} className="flex justify-between">
                      <span>
                        {it.quantity} × {it.dish_name}
                      </span>
                      <span className="font-medium">₹{it.line_total}</span>
                    </div>
                  ))}
                  <div className="flex justify-between font-bold text-slate-900 pt-1">
                    <span>Total</span>
                    <span>₹{order.total}</span>
                  </div>
                </div>

                <div className="flex items-center justify-end gap-2 pt-1">
                  {order.can_cancel && (
                    <button
                      type="button"
                      disabled={busyId === order.id}
                      onClick={() => cancel(order.id)}
                      className="inline-flex items-center gap-1 text-xs font-semibold text-red-600 bg-red-50 hover:bg-red-100 px-3 py-1.5 rounded-lg"
                    >
                      <XCircle className="w-3.5 h-3.5" />
                      Cancel order
                    </button>
                  )}
                  {order.status !== "DELIVERED" && order.status !== "CANCELLED" && (
                    <button
                      type="button"
                      disabled={busyId === order.id}
                      onClick={() => advance(order.id)}
                      className="inline-flex items-center gap-1 text-xs font-semibold text-twiggy-700 bg-twiggy-50 hover:bg-twiggy-100 px-3 py-1.5 rounded-lg"
                    >
                      <FastForward className="w-3.5 h-3.5" />
                      Simulate next stage
                    </button>
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
