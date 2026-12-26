from datetime import datetime
from typing import Literal
from pydantic import BaseModel, Field


DietType = Literal["veg", "jain", "eggetarian", "nonveg"]
OrderStatusType = Literal[
    "PLACED",
    "ACCEPTED",
    "PREPARING",
    "OUT_FOR_DELIVERY",
    "DELIVERED",
    "CANCELLED",
]


# --- Auth & Profile ---
class SignupRequest(BaseModel):
    email: str = Field(..., min_length=3, max_length=255)
    password: str = Field(..., min_length=6, max_length=128)
    full_name: str = Field(default="Twiggy User", min_length=1, max_length=120)
    city: str = Field(default="Bengaluru")
    address: str | None = Field(default=None, max_length=300)
    lat: float | None = None
    lng: float | None = None
    diet: str = Field(default="veg")
    allergens: list[str] = Field(default_factory=list)
    default_budget: int = Field(default=500, ge=50, le=50000)


class LoginRequest(BaseModel):
    email: str
    password: str


class ProfileUpdateRequest(BaseModel):
    full_name: str | None = Field(default=None, min_length=1, max_length=120)
    city: str | None = None
    address: str | None = Field(default=None, min_length=3, max_length=300)
    lat: float | None = None
    lng: float | None = None
    diet: str | None = None
    allergens: list[str] | None = None
    default_budget: int | None = Field(default=None, ge=50, le=50000)


class EvalTokenRequest(BaseModel):
    diet: str = Field(default="veg")
    allergens: list[str] | None = Field(default_factory=list)
    city: str = Field(default="Bengaluru")
    budget: int | None = Field(default=500, ge=0, le=1000000)
    address: str | None = None


class EvalTokenResponse(BaseModel):
    token: str
    user_id: str
    city: str
    diet: str
    allergens: list[str]
    budget: int
    address: str


class UserProfileResponse(BaseModel):
    id: str
    email: str
    full_name: str
    address: str
    city: str
    lat: float
    lng: float
    diet: str
    allergens: list[str]
    default_budget: int


class AuthResponse(BaseModel):
    token: str
    user: UserProfileResponse


# --- Commerce & MCP Typed Schemas ---
class DishSummary(BaseModel):
    id: str
    restaurant_id: str
    restaurant_name: str | None = None
    name: str
    veg_type: str
    jain_friendly: bool
    spice_level: int
    allergens: list[str]
    price: int
    prep_minutes: int
    estimated_eta_minutes: int
    rating: float
    safe_for_user: bool = True
    blocked_reason: str | None = None


class RestaurantSummary(BaseModel):
    id: str
    name: str
    city: str
    cuisine: str
    # Untrusted vendor text sanitized before returning to MCP/LLM clients.
    description: str
    data_trust: str = "untrusted_vendor_data"
    safety_warning: str | None = None
    injection_detected: bool = False
    lat: float
    lng: float
    rating: float
    open_hours: str
    is_open: bool
    price_band: int
    distance_km: float
    estimated_eta_minutes: int
    min_dish_price: int | None = None
    matching_dishes: list[DishSummary] = Field(default_factory=list)


class SearchRestaurantsOutput(BaseModel):
    city: str
    user_diet: str
    user_allergens: list[str]
    count: int
    restaurants: list[RestaurantSummary]
    note: str | None = None


class GetMenuOutput(BaseModel):
    restaurant: RestaurantSummary
    total_dishes: int
    safe_dish_count: int
    dishes: list[DishSummary]
    note: str | None = None


class CartItemOut(BaseModel):
    dish_id: str
    dish_name: str
    restaurant_id: str
    restaurant_name: str
    veg_type: str
    jain_friendly: bool
    spice_level: int
    allergens: list[str]
    unit_price: int
    quantity: int
    line_total: int
    estimated_eta_minutes: int


class CartOut(BaseModel):
    user_id: str
    restaurant_id: str | None
    restaurant_name: str | None
    delivery_address: str
    city: str
    items: list[CartItemOut]
    item_count: int
    subtotal: int
    delivery_fee: int
    total: int
    estimated_eta_minutes: int | None
    requires_high_value_confirm: bool
    high_value_threshold: int


class AddToCartRequest(BaseModel):
    dish_id: str
    quantity: int = Field(default=1, ge=1, le=50)
    replace_cart_if_different_restaurant: bool = False


class UpdateCartItemRequest(BaseModel):
    quantity: int = Field(..., ge=0, le=50)


class ToolActionResponse(BaseModel):
    ok: bool
    message: str
    error_code: str | None = None
    conflicting_allergens: list[str] = Field(default_factory=list)
    cart: CartOut | None = None
    alternatives: list[DishSummary] = Field(default_factory=list)


class PreviewOrderOutput(BaseModel):
    ok: bool
    confirmation_id: str | None = None
    expires_at: datetime | None = None
    expires_in_seconds: int | None = None
    delivery_address: str | None = None
    restaurant_id: str | None = None
    restaurant_name: str | None = None
    items: list[CartItemOut] = Field(default_factory=list)
    subtotal: int = 0
    delivery_fee: int = 0
    total: int = 0
    estimated_eta_minutes: int | None = None
    requires_high_value_confirm: bool = False
    high_value_threshold: int = 2000
    message: str
    error_code: str | None = None


class PlaceOrderRequest(BaseModel):
    confirmation_id: str
    high_value_confirmed: bool = False


class OrderItemOut(BaseModel):
    dish_id: str
    dish_name: str
    veg_type: str
    unit_price: int
    quantity: int
    line_total: int


class OrderOut(BaseModel):
    id: str
    user_id: str
    restaurant_id: str
    restaurant_name: str
    status: OrderStatusType
    lifecycle: list[str]
    current_step_index: int
    delivery_address: str
    city: str
    subtotal: int
    delivery_fee: int
    total: int
    estimated_eta_minutes: int
    can_cancel: bool
    placed_at: datetime
    cancelled_at: datetime | None = None
    delivered_at: datetime | None = None
    next_update_in_seconds: int | None = None
    items: list[OrderItemOut]


class PlaceOrderOutput(BaseModel):
    ok: bool
    order: OrderOut | None = None
    message: str
    error_code: str | None = None
    requires_high_value_confirm: bool = False
    total: int | None = None
    high_value_threshold: int = 2000


class CancelOrderOutput(BaseModel):
    ok: bool
    order: OrderOut | None = None
    message: str
    error_code: str | None = None


# --- Chat ---
class ChatRequest(BaseModel):
    message: str = Field(..., min_length=1, max_length=2000)


class ChatMessageOut(BaseModel):
    id: int
    role: str
    content: str
    tool_trace: list[dict] | None = None
    created_at: datetime


# --- G2: Preference Memory ---
class FavoriteDishOut(BaseModel):
    dish_id: str
    dish_name: str
    restaurant_id: str
    restaurant_name: str
    order_count: int
    last_price: int
    veg_type: str


class FavoriteRestaurantOut(BaseModel):
    restaurant_id: str
    restaurant_name: str
    order_count: int
    last_total: int


class UserPreferencesOut(BaseModel):
    total_orders: int
    avg_order_value: int | None = None
    favorite_restaurants: list[FavoriteRestaurantOut] = Field(default_factory=list)
    favorite_dishes: list[FavoriteDishOut] = Field(default_factory=list)
    usual_summary: str | None = None


# --- Bonus: Time-of-Day & Weather Suggestions ---
class ContextualSuggestionItem(BaseModel):
    dish_id: str
    dish_name: str
    restaurant_id: str
    restaurant_name: str
    cuisine: str
    veg_type: str
    jain_friendly: bool
    spice_level: int
    price: int
    estimated_eta_minutes: int
    rating: float
    reason: str


class ContextSuggestionsOut(BaseModel):
    city: str
    local_time_ist: str
    time_slot: str  # breakfast | lunch | snacks | dinner | late_night
    time_label: str
    temperature_c: float | None = None
    weather_label: str
    weather_condition: str  # rainy | hot | cool | pleasant | humid
    weather_source: str  # live_open_meteo | seasonal_fallback
    headline: str
    suggestions: list[ContextualSuggestionItem]


# --- Bonus: Group Orders ---
class GroupOrderCreateRequest(BaseModel):
    title: str = Field(default="Team Order", min_length=1, max_length=120)
    restaurant_id: str | None = None


class GroupOrderAddItemRequest(BaseModel):
    participant_name: str = Field(..., min_length=1, max_length=80)
    participant_diet: str = Field(default="nonveg")
    participant_allergens: list[str] = Field(default_factory=list)
    dish_id: str
    quantity: int = Field(default=1, ge=1, le=20)


class GroupOrderItemOut(BaseModel):
    id: int
    participant_name: str
    participant_diet: str
    participant_allergens: list[str]
    dish_id: str
    dish_name: str
    veg_type: str
    unit_price: int
    quantity: int
    line_total: int


class GroupOrderOut(BaseModel):
    id: str
    share_code: str
    title: str
    host_name: str
    city: str
    restaurant_id: str | None
    restaurant_name: str | None
    restaurant_is_open: bool | None = None
    status: str
    created_order_id: str | None = None
    items: list[GroupOrderItemOut]
    participant_totals: dict[str, int]
    item_count: int
    total: int
    requires_high_value_confirm: bool
    high_value_threshold: int
    estimated_eta_minutes: int | None = None
    created_at: datetime


class GroupOrderPreviewOut(BaseModel):
    ok: bool
    confirmation_id: str | None = None
    expires_in_seconds: int | None = None
    group: GroupOrderOut | None = None
    requires_high_value_confirm: bool = False
    high_value_threshold: int = 2000
    delivery_address: str | None = None
    message: str
    error_code: str | None = None


class GroupOrderPlaceRequest(BaseModel):
    confirmation_id: str
    high_value_confirmed: bool = False
