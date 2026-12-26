"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import {
  ArrowLeft,
  Flame,
  Loader2,
  Plus,
  ShieldAlert,
  Star,
  Trash2,
  Users,
  UtensilsCrossed,
} from "lucide-react";
import { api } from "@/lib/api";
import {
  ALL_ALLERGENS,
  ALL_DIETS,
  type Diet,
  type GroupCatalogResponse,
  type GroupOrder,
} from "@/lib/types";

export default function PublicGroupPage() {
  const params = useParams<{ code: string }>();
  const code = params.code;

  const [group, setGroup] = useState<GroupOrder | null>(null);
  const [catalog, setCatalog] = useState<GroupCatalogResponse | null>(null);
  const [selectedRestId, setSelectedRestId] = useState<string>("");
  const [friendName, setFriendName] = useState("");
  const [friendDiet, setFriendDiet] = useState<Diet>("veg");
  const [friendAllergens, setFriendAllergens] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<{ kind: "ok" | "err"; text: string } | null>(null);

  const loadGroup = useCallback(async () => {
    const g = await api.getGroupPublic(code);
    setGroup(g);
    if (g.restaurant_id) {
      setSelectedRestId(g.restaurant_id);
    }
    return g;
  }, [code]);

  const loadCatalog = useCallback(
    async (rid: string, diet: string, allergens: string[]) => {
      const cat = await api.getGroupCatalog(code, {
        restaurantId: rid || undefined,
        diet,
        allergens,
      });
      setCatalog(cat);
    },
    [code]
  );

  useEffect(() => {
    setLoading(true);
    loadGroup()
      .then((g) => loadCatalog(g.restaurant_id || "", friendDiet, friendAllergens))
      .catch((err) => setToast({ kind: "err", text: err instanceof Error ? err.message : "Group not found" }))
      .finally(() => setLoading(false));
  }, [loadGroup, loadCatalog]);

  useEffect(() => {
    const timer = setInterval(() => {
      loadGroup().catch(() => {});
    }, 5000);
    return () => clearInterval(timer);
  }, [loadGroup]);

  const refreshCatalogForPrefs = (rid: string, diet: Diet, allergens: string[]) => {
    loadCatalog(rid, diet, allergens).catch(() => {});
  };

  const toggleAllergen = (a: string) => {
    const next = friendAllergens.includes(a)
      ? friendAllergens.filter((x) => x !== a)
      : [...friendAllergens, a];
    setFriendAllergens(next);
    refreshCatalogForPrefs(selectedRestId, friendDiet, next);
  };

  const handleAdd = async (dishId: string) => {
    const name = friendName.trim();
    if (!name) {
      setToast({ kind: "err", text: "Enter your name first so your friends know what you added!" });
      return;
    }
    setBusy(true);
    setToast(null);
    try {
      const updated = await api.addGroupItem(code, {
        participant_name: name,
        participant_diet: friendDiet,
        participant_allergens: friendAllergens,
        dish_id: dishId,
        quantity: 1,
      });
      setGroup(updated);
      setToast({ kind: "ok", text: `Added to ${updated.title}!` });
      if (updated.restaurant_id) {
        setSelectedRestId(updated.restaurant_id);
        loadCatalog(updated.restaurant_id, friendDiet, friendAllergens).catch(() => {});
      }
    } catch (err) {
      setToast({ kind: "err", text: err instanceof Error ? err.message : "Could not add dish" });
    } finally {
      setBusy(false);
    }
  };

  const handleRemove = async (itemId: number) => {
    setBusy(true);
    try {
      const updated = await api.removeGroupItem(code, itemId);
      setGroup(updated);
      if (!updated.restaurant_id) {
        setSelectedRestId("");
        loadCatalog("", friendDiet, friendAllergens).catch(() => {});
      }
    } catch (err) {
      setToast({ kind: "err", text: err instanceof Error ? err.message : "Could not remove item" });
    } finally {
      setBusy(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#FAF9F6] text-slate-500 text-sm">
        <Loader2 className="w-5 h-5 animate-spin mr-2 text-twiggy-500" />
        Loading group order...
      </div>
    );
  }

  if (!group) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center bg-[#FAF9F6] p-6 text-center">
        <h1 className="text-xl font-bold text-slate-900">Group order link not found</h1>
        <p className="text-sm text-slate-500 mt-1">Double-check the invite link from your friend.</p>
        <Link href="/" className="mt-4 text-sm font-semibold text-twiggy-600 hover:underline">
          Go to Twiggy Genie
        </Link>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#FAF9F6]">
      <header className="bg-white border-b border-slate-200 px-4 py-3 flex items-center justify-between">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-xl bg-twiggy-500 text-white flex items-center justify-center">
            <UtensilsCrossed className="w-4 h-4" />
          </div>
          <div>
            <h1 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
              <Users className="w-4 h-4 text-twiggy-600" />
              {group.title}
            </h1>
            <p className="text-[11px] text-slate-500">
              Hosted by {group.host_name} · {group.city} · Status: <strong>{group.status}</strong>
            </p>
          </div>
        </div>
        <Link
          href="/"
          className="inline-flex items-center gap-1 text-xs font-semibold text-slate-600 hover:text-slate-900"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          Twiggy Genie
        </Link>
      </header>

      <main className="max-w-6xl mx-auto p-4 grid lg:grid-cols-12 gap-4">
        {/* Left: participant prefs + menu */}
        <div className="lg:col-span-8 space-y-4">
          <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3 shadow-sm">
            <p className="text-xs font-bold text-slate-800">
              1. Tell us your name & dietary guardrails (no login needed!)
            </p>
            <div className="grid sm:grid-cols-2 gap-3">
              <input
                value={friendName}
                onChange={(e) => setFriendName(e.target.value)}
                placeholder="Your name (e.g. Rohan)"
                className="rounded-xl border border-slate-200 px-3 py-2 text-sm"
              />
              <div className="grid grid-cols-4 gap-1.5">
                {ALL_DIETS.map((d) => (
                  <button
                    key={d.value}
                    type="button"
                    onClick={() => {
                      setFriendDiet(d.value);
                      refreshCatalogForPrefs(selectedRestId, d.value, friendAllergens);
                    }}
                    className={`rounded-lg border text-[11px] font-semibold py-1.5 ${
                      friendDiet === d.value
                        ? "border-twiggy-500 bg-twiggy-50 text-twiggy-700"
                        : "border-slate-200 text-slate-600"
                    }`}
                  >
                    {d.label}
                  </button>
                ))}
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] text-slate-500 mr-1">Block allergens:</span>
              {ALL_ALLERGENS.map((a) => (
                <button
                  key={a}
                  type="button"
                  onClick={() => toggleAllergen(a)}
                  className={`px-2 py-0.5 rounded-full border text-[11px] font-medium ${
                    friendAllergens.includes(a)
                      ? "border-red-400 bg-red-50 text-red-700"
                      : "border-slate-200 text-slate-600"
                  }`}
                >
                  {a.replace("_", " ")}
                </button>
              ))}
            </div>
          </div>

          {toast && (
            <div
              className={`rounded-xl px-4 py-2.5 text-xs font-medium border ${
                toast.kind === "ok"
                  ? "bg-emerald-50 border-emerald-200 text-emerald-800"
                  : "bg-red-50 border-red-200 text-red-700"
              }`}
            >
              {toast.text}
            </div>
          )}

          {catalog?.mode === "restaurants" && (
            <div className="space-y-2.5">
              <p className="text-xs font-bold text-slate-700">2. Pick an open restaurant in {group.city}</p>
              <div className="grid sm:grid-cols-2 gap-2.5">
                {catalog.restaurants?.map((r) => (
                  <button
                    key={r.id}
                    type="button"
                    onClick={() => {
                      setSelectedRestId(r.id);
                      loadCatalog(r.id, friendDiet, friendAllergens).catch(() => {});
                    }}
                    className="text-left bg-white hover:border-twiggy-300 border border-slate-200 rounded-2xl p-3.5 transition shadow-sm"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-bold text-slate-900">{r.name}</span>
                      <span className="inline-flex items-center gap-1 text-xs font-bold bg-emerald-50 text-emerald-700 px-2 py-0.5 rounded">
                        <Star className="w-3 h-3 fill-emerald-600" /> {r.rating}
                      </span>
                    </div>
                    <p className="text-xs text-slate-500 mt-1">{r.cuisine} · {r.description}</p>
                  </button>
                ))}
              </div>
            </div>
          )}

          {catalog?.mode === "menu" && catalog.restaurant && (
            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-sm font-bold text-slate-900">
                    {catalog.restaurant.name} ({catalog.restaurant.cuisine})
                  </p>
                  <p className="text-xs text-slate-500">{catalog.restaurant.description}</p>
                </div>
                {!catalog.locked && (
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedRestId("");
                      loadCatalog("", friendDiet, friendAllergens).catch(() => {});
                    }}
                    className="text-xs font-semibold text-slate-600 bg-white border border-slate-200 px-3 py-1.5 rounded-lg"
                  >
                    Change restaurant
                  </button>
                )}
              </div>

              <div className="space-y-2">
                {catalog.dishes?.map((d) => (
                  <div
                    key={d.id}
                    className={`bg-white border rounded-xl p-3 flex items-center justify-between gap-3 ${
                      d.safe_for_friend ? "border-slate-200" : "border-red-200 bg-red-50/20"
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-sm font-semibold text-slate-900">{d.name}</span>
                        <span className="text-[10px] font-bold uppercase px-1.5 py-0.5 rounded bg-slate-100 text-slate-700">
                          {d.veg_type}
                        </span>
                        {d.jain_friendly && (
                          <span className="text-[10px] font-bold bg-teal-100 text-teal-700 px-1.5 py-0.5 rounded">
                            Jain
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-slate-500 mt-0.5 flex items-center gap-2 flex-wrap">
                        <span className="font-bold text-slate-900">₹{d.price}</span>
                        <span className="inline-flex items-center gap-0.5">
                          <Flame className="w-3 h-3 text-orange-500" /> {d.spice_level}/5
                        </span>
                        {d.allergens.length > 0 && <span>Allergens: {d.allergens.join(", ")}</span>}
                      </p>
                      {!d.safe_for_friend && d.blocked_reason && (
                        <p className="text-[11px] text-red-600 mt-1 flex items-center gap-1">
                          <ShieldAlert className="w-3 h-3 shrink-0" /> {d.blocked_reason}
                        </p>
                      )}
                    </div>
                    <button
                      type="button"
                      disabled={busy || group.status !== "OPEN"}
                      onClick={() => handleAdd(d.id)}
                      className={`shrink-0 inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-semibold disabled:opacity-50 ${
                        d.safe_for_friend
                          ? "bg-twiggy-500 hover:bg-twiggy-600 text-white"
                          : "bg-red-100 hover:bg-red-200 text-red-700"
                      }`}
                    >
                      <Plus className="w-3.5 h-3.5" />
                      {d.safe_for_friend ? "Add" : "Try"}
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Right: shared live group cart */}
        <div className="lg:col-span-4">
          <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm space-y-3 sticky top-4">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold text-slate-900">Shared Cart</h2>
              <span className="text-xs font-bold bg-twiggy-500 text-white px-2 py-0.5 rounded-full">
                {group.item_count}
              </span>
            </div>

            {group.items.length === 0 ? (
              <p className="text-xs text-slate-500 py-8 text-center">No items added yet. Be the first!</p>
            ) : (
              <div className="space-y-2 max-h-[50vh] overflow-y-auto scrollbar-thin">
                {group.items.map((it) => (
                  <div key={it.id} className="flex items-start justify-between gap-2 pb-2 border-b border-slate-100 text-xs">
                    <div>
                      <p className="font-semibold text-slate-900">
                        {it.quantity} × {it.dish_name}
                      </p>
                      <p className="text-[11px] text-slate-500">{it.participant_name}</p>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <span className="font-bold">₹{it.line_total}</span>
                      {group.status === "OPEN" && (
                        <button
                          type="button"
                          onClick={() => handleRemove(it.id)}
                          className="text-slate-400 hover:text-red-600"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}

            <div className="border-t border-slate-100 pt-2 space-y-1.5 text-xs">
              {Object.entries(group.participant_totals).map(([name, amt]) => (
                <div key={name} className="flex justify-between text-slate-600">
                  <span>{name}</span>
                  <span>₹{amt}</span>
                </div>
              ))}
              <div className="flex justify-between text-sm font-bold text-slate-900 pt-1">
                <span>Total</span>
                <span>₹{group.total}</span>
              </div>
            </div>

            {group.status === "ORDERED" && (
              <div className="rounded-xl bg-emerald-50 border border-emerald-200 px-3 py-2 text-xs text-emerald-800">
                Host has placed this order ({group.created_order_id})!
              </div>
            )}
          </div>
        </div>
      </main>
    </div>
  );
}
