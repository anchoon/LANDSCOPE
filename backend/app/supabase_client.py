
import os
from functools import lru_cache

from supabase import create_client


@lru_cache(maxsize=1)
def get_supabase_client():
    """
    Supabase 연결 객체를 한 번 생성하고 재사용합니다.
    """

    url = os.getenv("SUPABASE_URL", "").strip()
    key = os.getenv("SUPABASE_ANON_KEY", "").strip()

    if not url or not key:
        raise RuntimeError("Supabase 환경변수가 설정되지 않았습니다.")

    return create_client(url, key)


def save_chat_message(nickname: str, content: str):
    """
    익명 채팅 메시지를 Supabase에 저장합니다.
    """

    client = get_supabase_client()

    result = (
        client
        .table("anonymous_chat_messages")
        .insert({
            "nickname": nickname,
            "content": content,
        })
        .execute()
    )

    return result.data


def get_recent_chat_messages(limit: int = 50):
    """
    최근 채팅 메시지를 가져옵니다.
    """

    client = get_supabase_client()

    result = (
        client
        .table("anonymous_chat_messages")
        .select("id, nickname, content, created_at")
        .order("created_at", desc=True)
        .limit(limit)
        .execute()
    )

    # 오래된 메시지부터 표시하도록 순서를 뒤집습니다.
    return list(reversed(result.data))
