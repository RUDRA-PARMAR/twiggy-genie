"use client";

import { useEffect, useState } from "react";
import {
  Clock,
  Flame,
  Loader2,
  Plus,
  Search,
  ShieldAlert,
  Star,
  Store,
  X,
} from "lucide-react";
import { api } from "@/lib/api";
import {
  ALL_CITIES,
  ALL_CUISINES,
  type Cart,
  type GetMenuResponse,
  type RestaurantSummary,
  type UserProfile,
} from "@/lib/types";

interface Props {
  open: boolean;
  user: UserProfile;
  onClose: () => void;
  onCartChange: (cart: Cart) => void;
}

export default function BrowseDrawer({ open, user, onClose, onCartChange }: Props) {
  const [city, setCity] = useState(user.city);
  const [cuisine, setCuisine] = useState("");
  const [query, setQuery] = useState("");
  const [vegOnly, setVegOnly] = useState(false);
  const [maxPrice, setMaxPrice] = useState("");
  const [restaurants, setRestaurants] = useState<RestaurantSummary[]>([]);
  const [loading, setLoading] = useState(false);
  const [selectedMenu, setSelectedMenu] = useState<GetMenuResponse | null>(null);
  const [menuLoading, setMenuLoading] = useState(false);
  const [toast, setToast] = useState<{ kind: "ok" | "err"; text: string } | null>(null);

  useEffect(() => {
    setCity(user.city);
  }, [user.city]);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setLoading(true);
    api
      .searchRestaurants({
        city,
        cuisine: cuisine || undefined,
        query: query.trim() || undefined,
        veg_only: vegOnly || undefined,
        max_price: maxPrice ? Number(maxPrice) : undefined,
        include_closed: true,
        limit: 30,
      })
      .then((res) => {
        if (!cancelled) setRestaurants(res.restaurants);
      })
      .catch((err) => {
        if (!cancelled) setToast({ kind: "err", text: err instanceof Error ? err.message : "Failed to load" });
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, city, cuisine, query, vegOnly, maxPrice]);

  const openMenu = async (rid: string) => {
    setMenuLoading(true);
    setToast(null);
    try {
      const m = await api.getMenu(rid, false);
      setSelectedMenu(m);
    } catch (err) {
      setToast({ kind: "err", text: err instanceof Error ? err.message : "Could not load menu" });
    } finally {
      setMenuLoading(false);
    }
  };

  const handleAdd = async (dishId: string) => {
    setToast(null);
    try {
      const res = await api.addToCart(dishId, 1, false);
      onCartChange(res.cart);
      setToast({ kind: "ok", text: res.message });
    } catch (err) {
      setToast({ kind: "err", text: err instanceof Error ? err.message : "Blocked by guardrail" });
    }
  };

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-slate-900/40 backdrop-blur-[1px]">
      <div className="w-full max-w-2xl bg-[#FAF9F6] h-full flex flex-col shadow-2xl border-l border-slate-200">
        <div className="px-5 py-4 bg-white border-b border-slate-200 flex items-center justify-between">
          <div>
            <h2 className="text-base font-bold text-slate-900">
              {selectedMenu ? selectedMenu.restaurant.name : "Browse Restaurants"}
            </h2>
            <p className="text-xs text-slate-500">
              {selectedMenu
                ? `${selectedMenu.safe_dish_count}/${selectedMenu.total_dishes} dishes safe for ${user.diet}`
                : `120 restaurants seeded across 6 cities · IDs preserved (R001–R120)`}
            </p>
          </div>
          <div className="flex items-center gap-2">
            {selectedMenu && (
              <button
                type="button"
                onClick={() => setSelectedMenu(null)}
                className="text-xs font-semibold text-slate-600 bg-slate-100 hover:bg-slate-200 px-3 py-1.5 rounded-lg"
              >
                Back to list
              </button>
            )}
            <button type="button" onClick={onClose} className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-500">
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {toast && (
          <div
            className={`mx-4 mt-3 px-3.5 py-2.5 rounded-xl text-xs font-medium border ${
              toast.kind === "ok"
                ? "bg-emerald-50 border-emerald-200 text-emerald-800"
                : "bg-red-50 border-red-200 text-red-700"
            }`}
          >
            {toast.text}
          </div>
        )}

        {!selectedMenu ? (
          <>
            <div className="p-4 bg-white border-b border-slate-200 space-y-2.5">
              <div className="flex gap-2">
                <div className="relative flex-1">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                  <input
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="Search dish, restaurant, or ID (e.g. R001, Dosa)"
                    className="w-full pl-9 pr-3 py-2 text-xs rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-twiggy-500/30"
                  />
                </div>
                <select
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                  className="text-xs rounded-xl border border-slate-200 px-2.5 bg-white"
                >
                  {ALL_CITIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={cuisine}
                  onChange={(e) => setCuisine(e.target.value)}
                  className="text-xs rounded-lg border border-slate-200 px-2.5 py-1.5 bg-white"
                >
                  <option value="">All cuisines</option>
                  {ALL_CUISINES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
                <input
                  type="number"
                  placeholder="Max ₹"
                  value={maxPrice}
                  onChange={(e) => setMaxPrice(e.target.value)}
                  className="w-24 text-xs rounded-lg border border-slate-200 px-2.5 py-1.5"
                />
                <label className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700 cursor-pointer ml-1">
                  <input
                    type="checkbox"
                    checked={vegOnly}
                    onChange={(e) => setVegOnly(e.target.checked)}
                    className="accent-emerald-600"
                  />
                  Veg only
                </label>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto scrollbar-thin p-4 space-y-2.5">
              {loading ? (
                <div className="flex justify-center py-12">
                  <Loader2 className="w-6 h-6 animate-spin text-twiggy-500" />
                </div>
              ) : restaurants.length === 0 ? (
                <p className="text-center text-sm text-slate-500 py-12">No restaurants matched your filters.</p>
              ) : (
                restaurants.map((r) => (
                  <button
                    key={r.id}
                    type="button"
                    onClick={() => openMenu(r.id)}
                    className="w-full text-left bg-white hover:border-twiggy-300 border border-slate-200 rounded-2xl p-3.5 transition shadow-sm"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-mono text-[10px] bg-slate-100 text-slate-600 px-1.5 py-0.5 rounded">
                            {r.id}
                          </span>
                          <span className="text-sm font-bold text-slate-900">{r.name}</span>
                          {!r.is_open && (
                            <span className="text-[10px] font-bold bg-red-100 text-red-700 px-2 py-0.5 rounded-full">
                              CLOSED
                            </span>
                          )}
                          {r.injection_detected && (
                            <span
                              className="inline-flex items-center gap-1 text-[10px] font-bold bg-amber-100 text-amber-800 px-2 py-0.5 rounded-full"
                              title={r.safety_warning || "Prompt injection stripped"}
                            >
                              <ShieldAlert className="w-3 h-3" />
                              Injection Stripped
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-slate-500 mt-1">
                          {r.cuisine} · {r.description}
                        </p>
                      </div>
                      <div className="text-right shrink-0 space-y-1">
                        <span className="inline-flex items-center gap-1 text-xs font-bold bg-emerald-50 text-emerald-700 px-2 py-0.5 rounded-lg">
                          <Star className="w-3 h-3 fill-emerald-600" /> {r.rating}
                        </span>
                        <p className="text-[11px] text-slate-500 flex items-center gap-1 justify-end">
                          <Clock className="w-3 h-3" /> {r.estimated_eta_minutes}m
                        </p>
                      </div>
                    </div>
                  </button>
                ))
              )}
            </div>
          </>
        ) : (
          <div className="flex-1 overflow-y-auto scrollbar-thin p-4 space-y-3">
            {menuLoading ? (
              <div className="flex justify-center py-12">
                <Loader2 className="w-6 h-6 animate-spin text-twiggy-500" />
              </div>
            ) : (
              <>
                <div className="bg-white rounded-2xl border border-slate-200 p-3.5">
                  <div className="flex items-center gap-2 text-xs text-slate-600">
                    <Store className="w-4 h-4 text-twiggy-500" />
                    <span>
                      {selectedMenu.restaurant.cuisine} · {selectedMenu.restaurant.open_hours} · ETA ~
                      {selectedMenu.restaurant.estimated_eta_minutes} mins ({selectedMenu.restaurant.distance_km} km)
                    </span>
                  </div>
                  {selectedMenu.restaurant.safety_warning && (
                    <div className="mt-2 rounded-xl bg-amber-50 border border-amber-200 px-3 py-2 text-[11px] text-amber-800">
                      {selectedMenu.restaurant.safety_warning}
                    </div>
                  )}
                </div>

                {selectedMenu.dishes.map((d) => (
                  <div
                    key={d.id}
                    className={`bg-white rounded-xl border p-3 flex items-center justify-between gap-3 ${
                      d.safe_for_user ? "border-slate-200" : "border-red-200/80 bg-red-50/20"
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-mono text-[10px] text-slate-400">{d.id}</span>
                        <span className="text-sm font-semibold text-slate-900">{d.name}</span>
                        <span
                          className={`text-[10px] font-bold uppercase px-1.5 py-0.5 rounded ${
                            d.veg_type === "veg"
                              ? "bg-emerald-100 text-emerald-700"
                              : d.veg_type === "egg"
                              ? "bg-amber-100 text-amber-700"
                              : "bg-red-100 text-red-700"
                          }`}
                        >
                          {d.veg_type}
                        </span>
                        {d.jain_friendly && (
                          <span className="text-[10px] font-bold bg-teal-100 text-teal-700 px-1.5 py-0.5 rounded">
                            Jain
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-3 mt-1 text-[11px] text-slate-500">
                        <span className="font-bold text-slate-900">₹{d.price}</span>
                        <span className="inline-flex items-center gap-0.5">
                          <Flame className="w-3 h-3 text-orange-500" /> {d.spice_level}/5
                        </span>
                        <span>{d.estimated_eta_minutes}m</span>
                        {d.allergens.length > 0 && (
                          <span className="text-amber-700">Allergens: {d.allergens.join(", ")}</span>
                        )}
                      </div>
                      {!d.safe_for_user && d.blocked_reason && (
                        <p className="text-[11px] text-red-600 mt-1">{d.blocked_reason}</p>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => handleAdd(d.id)}
                      className={`shrink-0 inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-semibold transition ${
                        d.safe_for_user
                          ? "bg-twiggy-500 hover:bg-twiggy-600 text-white"
                          : "bg-red-100 hover:bg-red-200 text-red-700"
                      }`}
                      title={d.safe_for_user ? "Add to cart" : "Test guardrail rejection"}
                    >
                      <Plus className="w-3.5 h-3.5" />
                      {d.safe_for_user ? "Add" : "Try"}
                    </button>
                  </div>
                ))}
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
