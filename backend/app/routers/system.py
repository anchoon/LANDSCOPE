"""
집벤저스 시스템 라우터
지역 목록, API 상태, 프론트엔드 설정
"""

import csv
import logging

from fastapi import APIRouter, HTTPException

from app.core.config import (
    REGION_DATA_FILE,
    DATA_GO_KR_SERVICE_KEY,
    GOOGLE_CLOUD_API_KEY,
    KAKAO_MAP_JS_KEY,
    KAKAO_REST_API_KEY,
    PIXABAY_API_KEY,
    DISCORD_TOKEN,
    CHANNEL_ID,
    OLLAMA_URL,
    OLLAMA_MODEL,
    OLLAMA_TIMEOUT,
    SUPABASE_URL,
    SUPABASE_ANON_KEY,
)

logger = logging.getLogger(__name__)

router = APIRouter()


def current_kst():
    """한국 표준시 반환"""
    from datetime import datetime
    from zoneinfo import ZoneInfo

    return datetime.now(ZoneInfo("Asia/Seoul"))


@router.get("/api/regions")
async def get_regions():
    """전국 법정동 CSV에서 시도 및 시군구 목록을 반환합니다."""

    if not REGION_DATA_FILE.exists():
        raise HTTPException(
            status_code=500,
            detail="전국 법정동 코드 파일을 찾을 수 없습니다.",
        )

    try:
        regions = {}

        with REGION_DATA_FILE.open(
            "r",
            encoding="utf-8-sig",
            newline="",
        ) as file:
            reader = csv.DictReader(file)

            required_columns = {
                "법정동코드",
                "시도명",
                "시군구명",
                "읍면동명",
            }

            if not required_columns.issubset(reader.fieldnames or []):
                raise ValueError("CSV 파일의 열 구성이 올바르지 않습니다.")

            for row in reader:
                sido = (row.get("시도명") or "").strip()
                sigungu = (row.get("시군구명") or "").strip()
                emd = (row.get("읍면동명") or "").strip()
                legal_code = (row.get("법정동코드") or "").strip()

                if not sido:
                    continue

                if sido not in regions:
                    regions[sido] = {}

                if (
                    sigungu
                    and not emd
                    and len(legal_code) == 10
                    and legal_code.isdigit()
                ):
                    code = legal_code[:5]

                    regions[sido][code] = {
                        "code": code,
                        "name": sigungu,
                    }

        result = [
            {
                "name": sido,
                "districts": sorted(
                    districts.values(),
                    key=lambda item: item["name"],
                ),
            }
            for sido, districts in regions.items()
        ]

        return {
            "count": len(result),
            "items": result,
            "source": "전국 법정동 코드 CSV",
        }

    except (OSError, UnicodeError, csv.Error, ValueError) as error:
        logger.exception("전국 지역 데이터 처리 실패")

        raise HTTPException(
            status_code=500,
            detail="전국 지역 데이터를 읽지 못했습니다.",
        ) from error


@router.get("/api/health")
async def health():
    return {
        "status": "ok",
        "service": "집벤저스",
        "version": "1.2.0",
        "keysConfigured": {
            "molit": bool(DATA_GO_KR_SERVICE_KEY),
            "googleCloud": bool(GOOGLE_CLOUD_API_KEY),
            "kakaoMap": bool(KAKAO_MAP_JS_KEY),
            "kakaoRest": bool(KAKAO_REST_API_KEY),
            "pixabay": bool(PIXABAY_API_KEY),
            "discord": bool(DISCORD_TOKEN),
            "discordChannel": bool(CHANNEL_ID),
            "supabaseUrl": bool(SUPABASE_URL),
            "supabaseAnonKey": bool(SUPABASE_ANON_KEY),
            "ollama": bool(OLLAMA_URL),
        },
        "ollama": {
            "url": OLLAMA_URL,
            "model": OLLAMA_MODEL,
            "timeout": OLLAMA_TIMEOUT,
        },
        "time": current_kst().isoformat(),
    }


@router.get("/api/config")
async def get_config():
    return {
        "kakaoMapJsKey": KAKAO_MAP_JS_KEY,
        "kakaoRestConfigured": bool(KAKAO_REST_API_KEY),
        "pixabayConfigured": bool(PIXABAY_API_KEY),
        "supabaseUrl": SUPABASE_URL,
        "supabaseAnonKey": SUPABASE_ANON_KEY,
    }