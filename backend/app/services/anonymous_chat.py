import asyncio
import secrets
import time
from collections import deque
from dataclasses import dataclass, field

from fastapi import WebSocket, WebSocketDisconnect


MAX_MESSAGE_LENGTH = 500
MAX_MESSAGES_PER_WINDOW = 5
RATE_LIMIT_WINDOW_SECONDS = 10


@dataclass
class ChatClient:
    nickname: str
    message_times: deque[float] = field(default_factory=deque)


class AnonymousChatHub:
    def __init__(self):
        self._clients: dict[WebSocket, ChatClient] = {}
        self._lock = asyncio.Lock()

    async def connect(self, websocket: WebSocket) -> ChatClient:
        await websocket.accept()
        client = ChatClient(f"익명-{secrets.randbelow(9000) + 1000}")
        async with self._lock:
            self._clients[websocket] = client
            active_users = len(self._clients)
        await websocket.send_json(
            {
                "type": "welcome",
                "nickname": client.nickname,
                "activeUsers": active_users,
            }
        )
        await self.broadcast_presence()
        return client

    async def disconnect(self, websocket: WebSocket) -> None:
        async with self._lock:
            removed = self._clients.pop(websocket, None)
            active_users = len(self._clients)
        if removed:
            await self._broadcast(
                {"type": "presence", "activeUsers": active_users}
            )

    async def allow_message(self, websocket: WebSocket) -> bool:
        async with self._lock:
            client = self._clients.get(websocket)
            if client is None:
                return False
            now = time.monotonic()
            while (
                client.message_times
                and now - client.message_times[0] >= RATE_LIMIT_WINDOW_SECONDS
            ):
                client.message_times.popleft()
            if len(client.message_times) >= MAX_MESSAGES_PER_WINDOW:
                return False
            client.message_times.append(now)
            return True

    async def broadcast(self, message: dict) -> None:
        await self._broadcast(message)

    async def broadcast_presence(self) -> None:
        async with self._lock:
            active_users = len(self._clients)
        await self._broadcast(
            {"type": "presence", "activeUsers": active_users}
        )

    async def _broadcast(self, message: dict) -> None:
        async with self._lock:
            sockets = list(self._clients)

        disconnected = []
        for websocket in sockets:
            try:
                await websocket.send_json(message)
            except (RuntimeError, WebSocketDisconnect):
                disconnected.append(websocket)

        if disconnected:
            async with self._lock:
                for websocket in disconnected:
                    self._clients.pop(websocket, None)
                active_users = len(self._clients)
            await self._broadcast(
                {"type": "presence", "activeUsers": active_users}
            )


def normalize_chat_message(payload: object) -> str:
    if not isinstance(payload, dict) or payload.get("type") != "message":
        raise ValueError("전송할 메시지 형식이 올바르지 않습니다.")
    content = payload.get("content")
    if not isinstance(content, str):
        raise ValueError("메시지는 텍스트로 입력해 주세요.")
    content = content.strip()
    if not content:
        raise ValueError("빈 메시지는 보낼 수 없습니다.")
    if len(content) > MAX_MESSAGE_LENGTH:
        raise ValueError(f"메시지는 {MAX_MESSAGE_LENGTH}자 이하로 입력해 주세요.")
    return content
