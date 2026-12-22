
# 1. 기존 파일 백업
Copy-Item .\backend\app\routers\chat.py .\backend\app\routers\chat.py.backup

# 2. 새 코드 작성
@'
"""
집벤저스 익명 채팅 라우터
WebSocket 연결, 메시지 저장 및 접속자 관리
"""
import logging
from datetime import datetime
from zoneinfo import ZoneInfo

from fastapi import APIRouter, HTTPException, Query, WebSocket, WebSocketDisconnect
from starlette.concurrency import run_in_threadpool

from app.services.anonymous_chat import (
    AnonymousChatHub,
    normalize_chat_message,
)
from app.supabase_client import (
    get_recent_chat_messages,
    save_chat_message,
)

logger = logging.getLogger(__name__)

router = APIRouter()

# 모든 채팅 접속자가 공유하는 단일 허브
chat_hub = AnonymousChatHub()


def current_kst():
    return datetime.now(ZoneInfo("Asia/Seoul"))


@router.get("/api/chat/recent")
async def recent_chat_messages(
    limit: int = Query(default=5, ge=1, le=50),
):
    """
    최근 익명 채팅 메시지 조회
    기본 5개, 최대 50개
    """
    try:
        items = await run_in_threadpool(
            get_recent_chat_messages,
            limit,
        )
        return {"items": items}

    except Exception:
        logger.exception("최근 익명 채팅 조회 실패")
        raise HTTPException(
            status_code=503,
            detail="최근 채팅 메시지를 불러오지 못했습니다.",
        )


@router.websocket("/api/chat/ws")
async def anonymous_chat(websocket: WebSocket):
    client = await chat_hub.connect(websocket)

    try:
        while True:
            try:
                payload = await websocket.receive_json()
                content = normalize_chat_message(payload)

            except ValueError as error:
                await websocket.send_json(
                    {
                        "type": "error",
                        "message": str(error),
                    }
                )
                continue

            if not await chat_hub.allow_message(websocket):
                await websocket.send_json(
                    {
                        "type": "error",
                        "message": "메시지 전송이 너무 잦습니다. 잠시 후 다시 보내 주세요.",
                    }
                )
                continue

            sent_at = current_kst()

            # Supabase 저장 실패가 실시간 채팅을 중단시키지 않도록 처리
            try:
                await run_in_threadpool(
                    save_chat_message,
                    client.nickname,
                    content,
                )
            except Exception:
                logger.exception("익명 채팅 메시지 저장 실패")

            # 기존 실시간 채팅 브로드캐스트 유지
            await chat_hub.broadcast(
                {
                    "type": "message",
                    "nickname": client.nickname,
                    "content": content,
                    "sentAt": sent_at.strftime("%H:%M"),
                }
            )

    except WebSocketDisconnect:
        pass

    finally:
        await chat_hub.disconnect(websocket)
① 변경 파일 전체 등록
