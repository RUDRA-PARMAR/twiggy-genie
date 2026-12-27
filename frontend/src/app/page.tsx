"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  LogOut,
  MapPin,
  Package,
  PlugZap,
  ShieldCheck,
  ShoppingBag,
  Store,
  Users,
  UtensilsCrossed,
} from "lucide-react";
import AuthScreen from "@/components/AuthScreen";
import BrowseDrawer from "@/components/BrowseDrawer";
import CartPanel from "@/components/CartPanel";
import ChatPanel from "@/components/ChatPanel";
import GroupOrderModal from "@/components/GroupOrderModal";
import OrdersDrawer from "@/components/OrdersDrawer";
import ProfileModal from "@/components/ProfileModal";
import { api, getStoredToken, setStoredToken, streamChat, subscribeOrderStream } from "@/lib/api";
import type {
  Cart,
  ChatMessage,
  ContextSuggestions,
  Order,
  ToolTraceEntry,
  UserPreferences,
  UserProfile,
} from "@/lib/types";

export default function HomePage() {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [booting, setBooting] = useState(true);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [cart, setCart] = useState<Cart | null>(null);
  const [orders, setOrders] = useState<Order[]>([]);
  const [preferences, setPreferences] = useState<UserPreferences | null>(null);
  const [suggestions, setSuggestions] = useState<ContextSuggestions | null>(null);
  const [sending, setSending] = useState(false);

  const [browseOpen, setBrowseOpen] = useState(false);
  const [ordersOpen, setOrdersOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [groupOpen, setGroupOpen] = useState(false);
  const [mobileTab, setMobileTab] = useState<"chat" | "cart">("chat");

  // Track last status announced inside chat so SSE pushes never duplicate.
  const announcedOrderStatusRef = useRef<Map<string, string>>(new Map());

  const loadWorkspace = useCallback(async () => {
    const [profile, cartData, history, orderList, prefs, sugg] = await Promise.all([
      api.getProfile(),
      api.getCart(),
      api.getChatHistory(),
      api.listOrders(),
      api.getPreferences().catch(() => null),
      api.getSuggestions(4).catch(() => null),
    ]);
    setUser(profile);
    setCart(cartData);
    setMessages(history);
    setOrders(orderList);
    if (prefs) setPreferences(prefs);
    if (sugg) setSuggestions(sugg);
    // Seed map with existing statuses so we only push transitions into chat.
    orderList.forEach((o) => announcedOrderStatusRef.current.set(o.id, o.status));
  }, []);

  useEffect(() => {
    const tok = getStoredToken();
    if (!tok) {
      setBooting(false);
      return;
    }
    loadWorkspace()
      .catch(() => setStoredToken(null))
      .finally(() => setBooting(false));
  }, [loadWorkspace]);

  // G3: Live SSE tracking pushed into BOTH the Order card AND the Chat thread.
  const activeOrder =
    orders.find((o) => o.status !== "DELIVERED" && o.status !== "CANCELLED") ?? orders[0] ?? null;

  const pushOrderEventIntoChat = useCallback((order: Order) => {
    const prev = announcedOrderStatusRef.current.get(order.id);
    if (prev === order.status) return;
    announcedOrderStatusRef.current.set(order.id, order.status);
    const labelMap: Record<string, string> = {
      PLACED: `Order placed at ${order.restaurant_name} (₹${order.total}). ETA ~${order.estimated_eta_minutes} mins.`,
      ACCEPTED: `${order.restaurant_name} accepted your order and is getting started.`,
      PREPARING: `Your food is being freshly prepared at ${order.restaurant_name}.`,
      OUT_FOR_DELIVERY: `Rider picked up your order — heading to ${order.delivery_address}.`,
      DELIVERED: `Order delivered! Enjoy your meal from ${order.restaurant_name}.`,
      CANCELLED: `Order ${order.id} was cancelled.`,
    };
    setMessages((msgs) => [
      ...msgs,
      {
        id: `ord-evt-${order.id}-${order.status}-${Date.now()}`,
        role: "system_order",
        content: labelMap[order.status] || `Order status updated to ${order.status}.`,
        order_event: order,
        created_at: new Date().toISOString(),
      },
    ]);
  }, []);

  useEffect(() => {
    if (!user || !activeOrder) return;
    if (activeOrder.status === "DELIVERED" || activeOrder.status === "CANCELLED") return;
    const controller = new AbortController();
    subscribeOrderStream(
      activeOrder.id,
      (updated) => {
        setOrders((prev) => prev.map((o) => (o.id === updated.id ? updated : o)));
        pushOrderEventIntoChat(updated);
      },
      controller.signal
    ).catch(() => {});
    return () => controller.abort();
  }, [user, activeOrder?.id, activeOrder?.status, pushOrderEventIntoChat]);

  const handleAuth = async (authedUser: UserProfile) => {
    setUser(authedUser);
    try {
      await loadWorkspace();
    } catch {
      // Keep user logged in even if optional history fetch fails.
    }
  };

  const handleLogout = () => {
    setStoredToken(null);
    setUser(null);
    setMessages([]);
    setCart(null);
    setOrders([]);
    setPreferences(null);
    setSuggestions(null);
    announcedOrderStatusRef.current.clear();
  };

  const handleOrderUpdated = (order: Order) => {
    setOrders((prev) => {
      const exists = prev.some((o) => o.id === order.id);
      if (exists) return prev.map((o) => (o.id === order.id ? order : o));
      return [order, ...prev];
    });
    pushOrderEventIntoChat(order);
    if (order.status === "PLACED" || order.status === "DELIVERED") {
      api.getPreferences().then(setPreferences).catch(() => {});
    }
  };

  const handleQuickAddDish = async (dishId: string) => {
    try {
      const res = await api.addToCart(dishId, 1, false);
      setCart(res.cart);
      const preview = await api.previewOrder();
      const hvNote = preview.requires_high_value_confirm
        ? `\n\n⚠️ This total (**₹${preview.total}**) exceeds **₹${preview.high_value_threshold}**. Reply **yes, confirm ₹${preview.total}** to place it.`
        : `\n\nReply **yes** to confirm and place this order, or ask to edit/add more!`;
      setMessages((prev) => [
        ...prev,
        {
          id: `qa-${Date.now()}`,
          role: "assistant",
          content:
            `${res.message}\n\n` +
            `- **Restaurant:** ${preview.restaurant_name}\n` +
            `- **Total:** ₹${preview.total} · ETA ~${preview.estimated_eta_minutes} mins\n` +
            `- **Delivery Address:** ${preview.delivery_address}\n` +
            `- **Confirmation ID:** \`${preview.confirmation_id}\`` +
            hvNote,
          created_at: new Date().toISOString(),
        },
      ]);
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        {
          id: `qa-err-${Date.now()}`,
          role: "assistant",
          content: err instanceof Error ? err.message : "Could not add dish.",
          created_at: new Date().toISOString(),
        },
      ]);
    }
  };

  const handleSend = async (text: string) => {
    if (sending) return;
    const userMsg: ChatMessage = {
      id: `u-${Date.now()}`,
      role: "user",
      content: text,
      created_at: new Date().toISOString(),
    };
    const asstId = `a-${Date.now()}`;
    const placeholder: ChatMessage = {
      id: asstId,
      role: "assistant",
      content: "",
      tool_trace: [],
      created_at: new Date().toISOString(),
      streaming: true,
    };
    setMessages((prev) => [...prev, userMsg, placeholder]);
    setSending(true);

    const trace: ToolTraceEntry[] = [];
    try {
      await streamChat(text, {
        onToolCall: (entry) => {
          trace.push({ ...entry, pending: true });
          setMessages((prev) =>
            prev.map((m) => (m.id === asstId ? { ...m, tool_trace: [...trace] } : m))
          );
        },
        onToolResult: (entry) => {
          const idx = trace.findLastIndex((t) => t.tool === entry.tool && t.pending);
          if (idx >= 0) {
            trace[idx] = { ...entry, pending: false };
          } else {
            trace.push({ ...entry, pending: false });
          }
          setMessages((prev) =>
            prev.map((m) => (m.id === asstId ? { ...m, tool_trace: [...trace] } : m))
          );
        },
        onCartUpdate: (updatedCart) => {
          setCart(updatedCart);
        },
        onOrderPlaced: (order) => {
          handleOrderUpdated(order);
        },
        onTextDelta: (delta) => {
          setMessages((prev) =>
            prev.map((m) => (m.id === asstId ? { ...m, content: m.content + delta } : m))
          );
        },
        onError: (errMsg) => {
          setMessages((prev) =>
            prev.map((m) =>
              m.id === asstId ? { ...m, content: m.content || errMsg, streaming: false } : m
            )
          );
        },
        onDone: (payload) => {
          if (payload.cart) setCart(payload.cart);
          setMessages((prev) =>
            prev.map((m) =>
              m.id === asstId
                ? {
                    ...m,
                    content: payload.text || m.content,
                    tool_trace: payload.tool_trace,
                    streaming: false,
                  }
                : m
            )
          );
        },
      });
    } finally {
      setSending(false);
    }
  };

  const handleClearChat = async () => {
    await api.clearChatHistory();
    setMessages([]);
  };

  if (booting) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#FAF9F6] text-slate-500 text-sm">
        Loading Twiggy Genie...
      </div>
    );
  }

  if (!user) {
    return <AuthScreen onAuth={handleAuth} />;
  }

  return (
    <div className="h-screen flex flex-col bg-[#FAF9F6]">
      {/* Top Navbar */}
      <header className="bg-white border-b border-slate-200 px-4 lg:px-6 h-14 flex items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-8 h-8 rounded-xl bg-twiggy-500 text-white flex items-center justify-center shrink-0">
            <UtensilsCrossed className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <span className="font-bold text-slate-900 text-sm tracking-tight">Twiggy Genie</span>
            <span className="hidden sm:inline-flex items-center gap-1 ml-3 text-xs text-slate-500">
              <MapPin className="w-3.5 h-3.5 text-twiggy-500" />
              {user.city}
            </span>
          </div>
          <span className="hidden md:inline-flex items-center gap-1 text-[11px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200 px-2.5 py-0.5 rounded-full">
            <ShieldCheck className="w-3 h-3" />
            {user.diet.toUpperCase()}
            {user.allergens.length > 0 ? ` · No ${user.allergens.join(", ")}` : ""}
          </span>
        </div>

        <div className="flex items-center gap-1 sm:gap-1.5">
          <button
            type="button"
            onClick={() => setGroupOpen(true)}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-indigo-700 bg-indigo-50 hover:bg-indigo-100 px-2.5 py-1.5 rounded-lg transition"
          >
            <Users className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Group Order</span>
          </button>
          <button
            type="button"
            onClick={() => setBrowseOpen(true)}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 px-2.5 py-1.5 rounded-lg transition"
          >
            <Store className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Restaurants</span>
          </button>
          <button
            type="button"
            onClick={() => setOrdersOpen(true)}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 px-2.5 py-1.5 rounded-lg transition"
          >
            <Package className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Orders</span>
            {orders.length > 0 && (
              <span className="text-[10px] bg-slate-200 text-slate-700 px-1.5 rounded-full">{orders.length}</span>
            )}
          </button>
          <button
            type="button"
            onClick={() => setProfileOpen(true)}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-twiggy-700 bg-twiggy-50 hover:bg-twiggy-100 px-2.5 py-1.5 rounded-lg transition"
          >
            <PlugZap className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Profile / MCP</span>
          </button>
          <button
            type="button"
            onClick={handleLogout}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition"
            title="Sign out"
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </header>

      {/* Mobile tab toggle */}
      <div className="lg:hidden flex gap-1 p-2 bg-white border-b border-slate-200 shrink-0">
        <button
          type="button"
          onClick={() => setMobileTab("chat")}
          className={`flex-1 py-1.5 rounded-lg text-xs font-semibold ${
            mobileTab === "chat" ? "bg-twiggy-500 text-white" : "text-slate-600 bg-slate-100"
          }`}
        >
          Genie Chat
        </button>
        <button
          type="button"
          onClick={() => setMobileTab("cart")}
          className={`flex-1 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1.5 ${
            mobileTab === "cart" ? "bg-twiggy-500 text-white" : "text-slate-600 bg-slate-100"
          }`}
        >
          <ShoppingBag className="w-3.5 h-3.5" />
          Cart ({cart?.item_count ?? 0})
        </button>
      </div>

      {/* Main workspace */}
      <main className="flex-1 min-h-0 max-w-7xl w-full mx-auto p-3 lg:p-4 grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className={`lg:col-span-8 min-h-0 ${mobileTab === "cart" ? "hidden lg:block" : "block"}`}>
          <ChatPanel
            user={user}
            messages={messages}
            sending={sending}
            preferences={preferences}
            suggestions={suggestions}
            onSend={handleSend}
            onClear={handleClearChat}
            onQuickAddDish={handleQuickAddDish}
          />
        </div>
        <div className={`lg:col-span-4 min-h-0 ${mobileTab === "chat" ? "hidden lg:block" : "block"}`}>
          <CartPanel
            cart={cart}
            activeOrder={activeOrder}
            onCartChange={setCart}
            onOrderPlaced={handleOrderUpdated}
            onOpenOrders={() => setOrdersOpen(true)}
            onBrowse={() => setBrowseOpen(true)}
          />
        </div>
      </main>

      <BrowseDrawer
        open={browseOpen}
        user={user}
        onClose={() => setBrowseOpen(false)}
        onCartChange={setCart}
      />
      <OrdersDrawer
        open={ordersOpen}
        orders={orders}
        onClose={() => setOrdersOpen(false)}
        onOrderUpdated={handleOrderUpdated}
      />
      <GroupOrderModal
        open={groupOpen}
        cart={cart}
        onClose={() => setGroupOpen(false)}
        onOrderPlaced={handleOrderUpdated}
      />
      <ProfileModal
        open={profileOpen}
        user={user}
        onClose={() => setProfileOpen(false)}
        onSaved={(updated) => {
          setUser(updated);
          api.getCart().then(setCart).catch(() => {});
          api.getSuggestions(4).then(setSuggestions).catch(() => {});
        }}
      />
    </div>
  );
}
