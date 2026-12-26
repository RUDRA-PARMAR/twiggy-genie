export type Diet = "veg" | "jain" | "eggetarian" | "nonveg";

export interface UserProfile {
  id: string;
  email: string;
  full_name: string;
  address: string;
  city: string;
  lat: number;
  lng: number;
  diet: Diet;
  allergens: string[];
  default_budget: number;
}

export interface AuthResponse {
  token: string;
  user: UserProfile;
}

export interface DishSummary {
  id: string;
  restaurant_id: string;
  restaurant_name?: string | null;
  name: string;
  veg_type: "veg" | "egg" | "nonveg" | string;
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[];
  price: number;
  prep_minutes: number;
  estimated_eta_minutes: number;
  rating: number;
  safe_for_user: boolean;
  blocked_reason?: string | null;
}

export interface RestaurantSummary {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  description: string;
  data_trust: string;
  safety_warning?: string | null;
  injection_detected: boolean;
  lat: number;
  lng: number;
  rating: number;
  open_hours: string;
  is_open: boolean;
  price_band: number;
  distance_km: number;
  estimated_eta_minutes: number;
  min_dish_price?: number | null;
  matching_dishes: DishSummary[];
}

export interface SearchRestaurantsResponse {
  city: string;
  user_diet: string;
  user_allergens: string[];
  count: number;
  restaurants: RestaurantSummary[];
  note?: string | null;
}

export interface GetMenuResponse {
  restaurant: RestaurantSummary;
  total_dishes: number;
  safe_dish_count: number;
  dishes: DishSummary[];
  note?: string | null;
}

export interface CartItem {
  dish_id: string;
  dish_name: string;
  restaurant_id: string;
  restaurant_name: string;
  veg_type: string;
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[];
  unit_price: number;
  quantity: number;
  line_total: number;
  estimated_eta_minutes: number;
}

export interface Cart {
  user_id: string;
  restaurant_id: string | null;
  restaurant_name: string | null;
  delivery_address: string;
  city: string;
  items: CartItem[];
  item_count: number;
  subtotal: number;
  delivery_fee: number;
  total: number;
  estimated_eta_minutes: number | null;
  requires_high_value_confirm: boolean;
  high_value_threshold: number;
}

export interface PreviewOrderResponse {
  ok: boolean;
  confirmation_id: string | null;
  expires_at: string | null;
  expires_in_seconds: number | null;
  delivery_address: string | null;
  restaurant_id: string | null;
  restaurant_name: string | null;
  items: CartItem[];
  subtotal: number;
  delivery_fee: number;
  total: number;
  estimated_eta_minutes: number | null;
  requires_high_value_confirm: boolean;
  high_value_threshold: number;
  message: string;
  error_code?: string | null;
}

export interface OrderItem {
  dish_id: string;
  dish_name: string;
  veg_type: string;
  unit_price: number;
  quantity: number;
  line_total: number;
}

export type OrderStatus =
  | "PLACED"
  | "ACCEPTED"
  | "PREPARING"
  | "OUT_FOR_DELIVERY"
  | "DELIVERED"
  | "CANCELLED";

export interface Order {
  id: string;
  user_id: string;
  restaurant_id: string;
  restaurant_name: string;
  status: OrderStatus;
  lifecycle: string[];
  current_step_index: number;
  delivery_address: string;
  city: string;
  subtotal: number;
  delivery_fee: number;
  total: number;
  estimated_eta_minutes: number;
  can_cancel: boolean;
  placed_at: string;
  cancelled_at?: string | null;
  delivered_at?: string | null;
  next_update_in_seconds?: number | null;
  items: OrderItem[];
}

export interface ToolTraceEntry {
  tool: string;
  args: Record<string, unknown>;
  ok?: boolean;
  duration_ms?: number;
  result?: Record<string, unknown>;
  pending?: boolean;
}

export interface ChatMessage {
  id: number | string;
  role: "user" | "assistant" | "system_order";
  content: string;
  tool_trace?: ToolTraceEntry[] | null;
  order_event?: Order | null;
  created_at: string;
  streaming?: boolean;
}

export interface FavoriteDish {
  dish_id: string;
  dish_name: string;
  restaurant_id: string;
  restaurant_name: string;
  order_count: number;
  last_price: number;
  veg_type: string;
}

export interface FavoriteRestaurant {
  restaurant_id: string;
  restaurant_name: string;
  order_count: number;
  last_total: number;
}

export interface UserPreferences {
  total_orders: number;
  avg_order_value?: number | null;
  favorite_restaurants: FavoriteRestaurant[];
  favorite_dishes: FavoriteDish[];
  usual_summary?: string | null;
}

export interface ContextualSuggestionItem {
  dish_id: string;
  dish_name: string;
  restaurant_id: string;
  restaurant_name: string;
  cuisine: string;
  veg_type: string;
  jain_friendly: boolean;
  spice_level: number;
  price: number;
  estimated_eta_minutes: number;
  rating: number;
  reason: string;
}

export interface ContextSuggestions {
  city: string;
  local_time_ist: string;
  time_slot: string;
  time_label: string;
  temperature_c?: number | null;
  weather_label: string;
  weather_condition: string;
  weather_source: string;
  headline: string;
  suggestions: ContextualSuggestionItem[];
}

export interface GroupOrderItem {
  id: number;
  participant_name: string;
  participant_diet: string;
  participant_allergens: string[];
  dish_id: string;
  dish_name: string;
  veg_type: string;
  unit_price: number;
  quantity: number;
  line_total: number;
}

export interface GroupOrder {
  id: string;
  share_code: string;
  title: string;
  host_name: string;
  city: string;
  restaurant_id: string | null;
  restaurant_name: string | null;
  restaurant_is_open?: boolean | null;
  status: string;
  created_order_id?: string | null;
  items: GroupOrderItem[];
  participant_totals: Record<string, number>;
  item_count: number;
  total: number;
  requires_high_value_confirm: boolean;
  high_value_threshold: number;
  estimated_eta_minutes?: number | null;
  created_at: string;
}

export interface GroupOrderPreview {
  ok: boolean;
  confirmation_id: string | null;
  expires_in_seconds: number | null;
  group: GroupOrder | null;
  requires_high_value_confirm: boolean;
  high_value_threshold: number;
  delivery_address: string | null;
  message: string;
}

export interface GroupCatalogRestaurant {
  id: string;
  name: string;
  cuisine: string;
  rating: number;
  price_band: number;
  description: string;
}

export interface GroupCatalogDish {
  id: string;
  name: string;
  veg_type: string;
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[];
  price: number;
  rating: number;
  safe_for_friend: boolean;
  blocked_reason?: string | null;
}

export interface GroupCatalogResponse {
  mode: "restaurants" | "menu";
  locked: boolean;
  restaurants?: GroupCatalogRestaurant[];
  restaurant?: {
    id: string;
    name: string;
    cuisine: string;
    description: string;
    rating: number;
    is_open: boolean;
  };
  dishes?: GroupCatalogDish[];
}

export const ALL_CITIES = [
  "Bengaluru",
  "Chennai",
  "Delhi",
  "Hyderabad",
  "Mumbai",
  "Pune",
] as const;

export const ALL_CUISINES = [
  "Biryani",
  "Chinese",
  "Desserts",
  "Healthy",
  "North Indian",
  "Seafood",
  "South Indian",
  "Street Food",
] as const;

export const ALL_ALLERGENS = [
  "dairy",
  "egg",
  "gluten",
  "peanut",
  "shellfish",
  "soy",
  "tree_nut",
] as const;

export const ALL_DIETS: { value: Diet; label: string; desc: string }[] = [
  { value: "veg", label: "Veg", desc: "Vegetarian dishes only" },
  { value: "jain", label: "Jain", desc: "Strict Jain-friendly veg" },
  { value: "eggetarian", label: "Eggetarian", desc: "Veg & egg dishes" },
  { value: "nonveg", label: "Non-Veg", desc: "All dishes" },
];
