import secrets
from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session
from app.db import get_db
from app.guardrails import default_city_location, normalize_allergens, normalize_city, normalize_diet
from app.models import User
from app.schemas import (
    AuthResponse,
    EvalTokenRequest,
    EvalTokenResponse,
    LoginRequest,
    ProfileUpdateRequest,
    SignupRequest,
    UserProfileResponse,
)
from app.security import create_access_token, get_current_user, hash_password, verify_password

router = APIRouter(tags=["auth"])


def _to_profile(user: User) -> UserProfileResponse:
    return UserProfileResponse(
        id=user.id,
        email=user.email,
        full_name=user.full_name,
        address=user.address,
        city=user.city,
        lat=user.lat,
        lng=user.lng,
        diet=user.diet,
        allergens=list(user.allergens or []),
        default_budget=user.default_budget,
    )


@router.post("/api/auth/signup", response_model=AuthResponse, status_code=status.HTTP_201_CREATED)
def signup(payload: SignupRequest, db: Session = Depends(get_db)):
    email = payload.email.strip().lower()
    if db.scalar(select(User.id).where(User.email == email)) is not None:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="An account with that email already exists.")

    try:
        city = normalize_city(payload.city)
        diet = normalize_diet(payload.diet)
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc

    def_lat, def_lng, def_addr = default_city_location(city)
    user = User(
        id=f"usr_{secrets.token_hex(6)}",
        email=email,
        password_hash=hash_password(payload.password),
        full_name=payload.full_name.strip(),
        address=(payload.address or def_addr).strip(),
        city=city,
        lat=payload.lat if payload.lat is not None else def_lat,
        lng=payload.lng if payload.lng is not None else def_lng,
        diet=diet,
        allergens=normalize_allergens(payload.allergens),
        default_budget=payload.default_budget,
        is_eval_user=False,
    )
    db.add(user)
    db.commit()
    db.refresh(user)
    token = create_access_token(user.id, user.email, is_eval=False)
    return AuthResponse(token=token, user=_to_profile(user))


@router.post("/api/auth/login", response_model=AuthResponse)
def login(payload: LoginRequest, db: Session = Depends(get_db)):
    email = payload.email.strip().lower()
    user = db.scalar(select(User).where(User.email == email))
    if user is None or not verify_password(payload.password, user.password_hash):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid email or password.")
    token = create_access_token(user.id, user.email, is_eval=user.is_eval_user)
    return AuthResponse(token=token, user=_to_profile(user))


@router.get("/api/auth/profile", response_model=UserProfileResponse)
def get_profile(user: User = Depends(get_current_user)):
    return _to_profile(user)


@router.put("/api/auth/profile", response_model=UserProfileResponse)
def update_profile(
    payload: ProfileUpdateRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    try:
        if payload.city is not None:
            new_city = normalize_city(payload.city)
            user.city = new_city
            if payload.lat is None or payload.lng is None:
                def_lat, def_lng, def_addr = default_city_location(new_city)
                user.lat = def_lat
                user.lng = def_lng
                if payload.address is None:
                    user.address = def_addr
        if payload.diet is not None:
            user.diet = normalize_diet(payload.diet)
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc

    if payload.full_name is not None:
        user.full_name = payload.full_name.strip()
    if payload.address is not None:
        user.address = payload.address.strip()
    if payload.lat is not None:
        user.lat = payload.lat
    if payload.lng is not None:
        user.lng = payload.lng
    if payload.allergens is not None:
        user.allergens = normalize_allergens(payload.allergens)
    if payload.default_budget is not None:
        user.default_budget = payload.default_budget

    db.commit()
    db.refresh(user)
    return _to_profile(user)


@router.get("/api/auth/mcp-token")
def get_mcp_token(user: User = Depends(get_current_user)):
    """Mint a Bearer token usable in Claude Desktop, Cursor, or MCP Inspector."""
    token = create_access_token(user.id, user.email, is_eval=user.is_eval_user)
    return {"token": token, "endpoint": "/mcp"}


@router.post("/api/eval/token", response_model=EvalTokenResponse)
def create_eval_token(payload: EvalTokenRequest, db: Session = Depends(get_db)):
    """Required evaluation contract: create a fresh isolated user with the given profile."""
    try:
        city = normalize_city(payload.city)
        diet = normalize_diet(payload.diet)
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc

    allergens = normalize_allergens(payload.allergens or [])
    budget = payload.budget if payload.budget is not None else 500
    def_lat, def_lng, def_addr = default_city_location(city)
    uid = f"eval_{secrets.token_hex(6)}"
    email = f"{uid}@eval.twiggy.local"
    user = User(
        id=uid,
        email=email,
        password_hash=hash_password(secrets.token_urlsafe(16)),
        full_name=f"Eval User ({diet})",
        address=(payload.address or def_addr).strip(),
        city=city,
        lat=def_lat,
        lng=def_lng,
        diet=diet,
        allergens=allergens,
        default_budget=budget,
        is_eval_user=True,
    )
    db.add(user)
    db.commit()
    token = create_access_token(user.id, user.email, is_eval=True)
    return EvalTokenResponse(
        token=token,
        user_id=user.id,
        city=user.city,
        diet=user.diet,
        allergens=user.allergens,
        budget=user.default_budget,
        address=user.address,
    )
