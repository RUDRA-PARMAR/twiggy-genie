import type {
  AuthResponse,
  Cart,
  ChatMessage,
  ContextSuggestions,
  GetMenuResponse,
  GroupCatalogResponse,
  GroupOrder,
  GroupOrderPreview,
  Order,
  PreviewOrderResponse,
  SearchRestaurantsResponse,
  ToolTraceEntry,
  UserPreferences,
  UserProfile,
} from "./types";

const TOKEN_KEY = "twiggy_genie_token";

export function getStoredToken(): string | null {
  if (typeof window === "undefined") return null;
  return window.localStorage.getItem(TOKEN_KEY);
}

export function setStoredToken(token: string | null): void {
  if (typeof window === "undefined") return;
  if (token) {
    window.localStorage.setItem(TOKEN_KEY, token);
  } else {
    window.localStorage.removeItem(TOKEN_KEY);
  }
}

export class ApiError extends Error {
  status: number;
  payload: unknown;
  constructor(status: number, message: string, payload?: unknown) {
    super(message);
    this.status = status;
    this.payload = payload;
  }
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = getStoredToken();
  const headers = new Headers(init.headers);
  if (!headers.has("Content-Type") && init.body) {
    headers.set("Content-Type", "application/json");
  }
  if (token) {
    headers.set("Authorization", `Bearer ${token}`);
  }

  const res = await fetch(path, { ...init, headers, cache: "no-store" });
  const text = await res.text();
  let json: unknown = null;
  if (text) {
    try {
      json = JSON.parse(text);
    } catch {
      json = text;
    }
  }
  if (!res.ok) {
    let msg = `Request failed (${res.status})`;
    if (json && typeof json === "object") {
      const obj = json as Record<string, unknown>;
      if (typeof obj.detail === "string") {
        msg = obj.detail;
      } else if (obj.detail && typeof obj.detail === "object") {
        const d = obj.detail as Record<string, unknown>;
        msg = typeof d.message === "string" ? d.message : msg;
      } else if (typeof obj.message === "string") {
        msg = obj.message;
      }
    }
    throw new ApiError(res.status, msg, json);
  }
  return json as T;
}

export const api = {
  signup: (payload: {
    email: string;
    password: string;
    full_name: string;
    city: string;
    address?: string;
    diet: string;
    allergens: string[];
    default_budget: number;
  }) =>
    request<AuthResponse>("/api/auth/signup", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  login: (email: string, password: string) =>
    request<AuthResponse>("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ email, password }),
    }),

  getProfile: () => request<UserProfile>("/api/auth/profile"),

  updateProfile: (payload: Partial<UserProfile>) =>
    request<UserProfile>("/api/auth/profile", {
      method: "PUT",
      body: JSON.stringify(payload),
    }),

  getMcpToken: () => request<{ token: string; endpoint: string }>("/api/auth/mcp-token"),

  searchRestaurants: (params: Record<string, string | number | boolean | undefined>) => {
    const qs = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => {
      if (v !== undefined && v !== "" && v !== null) {
        qs.set(k, String(v));
      }
    });
    return request<SearchRestaurantsResponse>(`/api/restaurants?${qs.toString()}`);
  },

  getMenu: (restaurantId: string, safeOnly = false) =>
    request<GetMenuResponse>(`/api/restaurants/${encodeURIComponent(restaurantId)}/menu?safe_only=${safeOnly}`),

  getCart: () => request<Cart>("/api/cart"),

  addToCart: (dishId: string, quantity = 1, replaceCartIfDifferentRestaurant = false) =>
    request<{ ok: boolean; message: string; cart: Cart }>("/api/cart/items", {
      method: "POST",
      body: JSON.stringify({
        dish_id: dishId,
        quantity,
        replace_cart_if_different_restaurant: replaceCartIfDifferentRestaurant,
      }),
    }),

  updateCartItem: (dishId: string, quantity: number) =>
    request<{ ok: boolean; message: string; cart: Cart }>(`/api/cart/items/${encodeURIComponent(dishId)}`, {
      method: "PATCH",
      body: JSON.stringify({ quantity }),
    }),

  clearCart: () => request<Cart>("/api/cart", { method: "DELETE" }),

  previewOrder: () => request<PreviewOrderResponse>("/api/orders/preview", { method: "POST" }),

  placeOrder: (confirmationId: string, highValueConfirmed = false) =>
    request<{ ok: boolean; order: Order; message: string }>("/api/orders", {
      method: "POST",
      body: JSON.stringify({
        confirmation_id: confirmationId,
        high_value_confirmed: highValueConfirmed,
      }),
    }),

  listOrders: () => request<Order[]>("/api/orders"),

  cancelOrder: (orderId: string) =>
    request<{ ok: boolean; order: Order; message: string }>(`/api/orders/${encodeURIComponent(orderId)}/cancel`, {
      method: "POST",
    }),

  advanceOrder: (orderId: string) =>
    request<Order>(`/api/orders/${encodeURIComponent(orderId)}/advance`, {
      method: "POST",
    }),

  getChatHistory: () => request<ChatMessage[]>("/api/chat/history"),

  clearChatHistory: () => request<{ ok: boolean }>("/api/chat/history", { method: "DELETE" }),

  getPreferences: () => request<UserPreferences>("/api/preferences"),

  getSuggestions: (limit = 4) => request<ContextSuggestions>(`/api/suggestions?limit=${limit}`),

  createGroupOrder: (title: string, restaurantId?: string | null) =>
    request<GroupOrder>("/api/groups", {
      method: "POST",
      body: JSON.stringify({ title, restaurant_id: restaurantId || null }),
    }),

  listGroupOrders: () => request<GroupOrder[]>("/api/groups"),

  getGroupPublic: (shareCode: string) =>
    request<GroupOrder>(`/api/groups/${encodeURIComponent(shareCode)}`),

  getGroupCatalog: (shareCode: string, params: { restaurantId?: string; diet?: string; allergens?: string[] } = {}) => {
    const qs = new URLSearchParams();
    if (params.restaurantId) qs.set("restaurant_id", params.restaurantId);
    if (params.diet) qs.set("diet", params.diet);
    if (params.allergens?.length) qs.set("allergens", params.allergens.join(","));
    return request<GroupCatalogResponse>(`/api/groups/${encodeURIComponent(shareCode)}/catalog?${qs.toString()}`);
  },

  addGroupItem: (
    shareCode: string,
    payload: {
      participant_name: string;
      participant_diet: string;
      participant_allergens: string[];
      dish_id: string;
      quantity: number;
    }
  ) =>
    request<GroupOrder>(`/api/groups/${encodeURIComponent(shareCode)}/items`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  removeGroupItem: (shareCode: string, itemId: number) =>
    request<GroupOrder>(`/api/groups/${encodeURIComponent(shareCode)}/items/${itemId}`, {
      method: "DELETE",
    }),

  previewGroupOrder: (shareCode: string) =>
    request<GroupOrderPreview>(`/api/groups/${encodeURIComponent(shareCode)}/preview`, {
      method: "POST",
    }),

  placeGroupOrder: (shareCode: string, confirmationId: string, highValueConfirmed = false) =>
    request<{ ok: boolean; order: Order; message: string }>(
      `/api/groups/${encodeURIComponent(shareCode)}/place`,
      {
        method: "POST",
        body: JSON.stringify({ confirmation_id: confirmationId, high_value_confirmed: highValueConfirmed }),
      }
    ),
};

export interface StreamCallbacks {
  onToolCall?: (entry: ToolTraceEntry) => void;
  onToolResult?: (entry: ToolTraceEntry) => void;
  onCartUpdate?: (cart: Cart) => void;
  onOrderPlaced?: (order: Order) => void;
  onTextDelta?: (delta: string) => void;
  onError?: (message: string) => void;
  onDone?: (payload: {
    text: string;
    tool_trace: ToolTraceEntry[];
    cart: Cart | null;
    latency_ms: number;
    estimated_cost_usd: number;
  }) => void;
}

async function consumeSSE(
  res: Response,
  onEvent: (event: string, data: Record<string, unknown>) => void
) {
  if (!res.body) return;
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    let sepIdx = buffer.indexOf("\n\n");
    while (sepIdx !== -1) {
      const rawBlock = buffer.slice(0, sepIdx);
      buffer = buffer.slice(sepIdx + 2);
      sepIdx = buffer.indexOf("\n\n");

      let eventName = "message";
      const dataLines: string[] = [];
      for (const line of rawBlock.split("\n")) {
        if (line.startsWith("event:")) {
          eventName = line.slice(6).trim();
        } else if (line.startsWith("data:")) {
          dataLines.push(line.slice(5).trim());
        }
      }
      if (!dataLines.length) continue;
      try {
        const parsed = JSON.parse(dataLines.join("\n"));
        onEvent(eventName, parsed);
      } catch {
        // Ignore malformed partial chunk
      }
    }
  }
}

export async function streamChat(message: string, cb: StreamCallbacks, signal?: AbortSignal): Promise<void> {
  const token = getStoredToken();
  const res = await fetch("/api/chat", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify({ message }),
    signal,
    cache: "no-store",
  });

  if (!res.ok) {
    const text = await res.text();
    cb.onError?.(`Chat request failed (${res.status}): ${text}`);
    return;
  }

  await consumeSSE(res, (event, data) => {
    switch (event) {
      case "tool_call":
        cb.onToolCall?.({
          tool: String(data.tool ?? ""),
          args: (data.args as Record<string, unknown>) || {},
          pending: true,
        });
        break;
      case "tool_result":
        cb.onToolResult?.(data as unknown as ToolTraceEntry);
        break;
      case "cart_update":
        cb.onCartUpdate?.(data as unknown as Cart);
        break;
      case "order_placed":
        cb.onOrderPlaced?.(data as unknown as Order);
        break;
      case "text_delta":
        cb.onTextDelta?.(String(data.delta ?? ""));
        break;
      case "error":
        cb.onError?.(String(data.message ?? "Unknown agent error"));
        break;
      case "done":
        cb.onDone?.(data as unknown as Parameters<NonNullable<StreamCallbacks["onDone"]>>[0]);
        break;
    }
  });
}

export async function subscribeOrderStream(
  orderId: string,
  onOrder: (order: Order) => void,
  signal: AbortSignal
): Promise<void> {
  const token = getStoredToken();
  const res = await fetch(`/api/orders/${encodeURIComponent(orderId)}/stream`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
    signal,
    cache: "no-store",
  });
  if (!res.ok) return;
  await consumeSSE(res, (event, data) => {
    if (event === "status") {
      onOrder(data as unknown as Order);
    }
  });
}
