import json
from fastapi import APIRouter, Depends
from fastapi.responses import StreamingResponse
from sqlalchemy import delete, select
from sqlalchemy.orm import Session
from app.agent.genie import run_genie_stream
from app.db import get_db
from app.models import ChatMessage, User
from app.schemas import ChatMessageOut, ChatRequest
from app.security import get_current_user

router = APIRouter(prefix="/api/chat", tags=["agent"])


@router.get("/history", response_model=list[ChatMessageOut])
def get_history(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    rows = list(
        db.scalars(
            select(ChatMessage)
            .where(ChatMessage.user_id == user.id)
            .order_by(ChatMessage.id.asc())
            .limit(100)
        ).all()
    )
    return [
        ChatMessageOut(
            id=r.id,
            role=r.role,
            content=r.content,
            tool_trace=r.tool_trace,
            created_at=r.created_at,
        )
        for r in rows
    ]


@router.delete("/history")
def clear_history(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    db.execute(delete(ChatMessage).where(ChatMessage.user_id == user.id))
    db.commit()
    return {"ok": True}


@router.post("")
async def chat_stream(payload: ChatRequest, user: User = Depends(get_current_user)):
    user_id = user.id
    message = payload.message.strip()

    async def sse_gen():
        async for evt in run_genie_stream(user_id=user_id, user_message=message, persist_history=True):
            event_name = evt["event"]
            data_str = json.dumps(evt["data"], ensure_ascii=False)
            yield f"event: {event_name}\ndata: {data_str}\n\n"

    return StreamingResponse(
        sse_gen(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )
