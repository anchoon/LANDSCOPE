import asyncio
import re
import time
from datetime import datetime

import httpx
from fastapi import APIRouter, HTTPException, Query, Response

from app.core.config import DATA_GO_KR_SERVICE_KEY
from app.services.onbid import fetch_onbid_pbanc_list


router = APIRouter(tags=["공공 공매"])

CACHE_TTL_SECONDS = 600          # 정상 응답 캐시: 10분
STALE_MAX_AGE_SECONDS = 3600     # 장애 시 직전 캐시 허용: 1시간
RATE_LIMIT_COOLDOWN_SECONDS = 60 # 429 발생 시 외부 재호출 쿨다운

_cache: dict[tuple, tuple[float, dict]] = {}
_inflight: dict[tuple, asyncio.Task] = {}
_cooldown_until: float = 0.0
_lock = asyncio.Lock()


def _make_cache_key(
    opbd_dt_start: str,
    opbd_dt_end: str,
    page_no: int,
    num_of_rows: int,
    prpt_div_cd: str,
    bid_div_cd: str | None,
    dsps_mthod_cd: str | None,
) -> tuple:
    return (
        opbd_dt_start,
        opbd_dt_end,
        page_no,
        num_of_rows,
        prpt_div_cd,
        bid_div_cd or "",
        dsps_mthod_cd or "",
    )


@router.get("/api/public-auctions")
async def get_public_auctions(
    response: Response,
    opbd_dt_start: str = Query(...),
    opbd_dt_end: str = Query(...),
    page_no: int = Query(1, ge=1),
    num_of_rows: int = Query(20, ge=1, le=100),
    prpt_div_cd: str = Query("0007,0010,0005"),
    bid_div_cd: str | None = None,
    dsps_mthod_cd: str | None = None,
):
    global _cooldown_until
    for date_value in (opbd_dt_start, opbd_dt_end):
        if not re.fullmatch(r"\d{8}", date_value):
            raise HTTPException(
                status_code=422,
                detail="날짜는 YYYYMMDD 형식이어야 합니다.",
            )

        try:
            datetime.strptime(date_value, "%Y%m%d")
        except ValueError as error:
            raise HTTPException(
                status_code=422,
                detail="올바른 날짜를 입력해 주세요.",
            ) from error

    if opbd_dt_start > opbd_dt_end:
        raise HTTPException(
            status_code=422,
            detail="개찰 시작일은 종료일보다 늦을 수 없습니다.",
        )

    if not DATA_GO_KR_SERVICE_KEY:
        raise HTTPException(
            status_code=503,
            detail="공공데이터 인증키가 설정되지 않았습니다.",
        )

    key = _make_cache_key(
        opbd_dt_start,
        opbd_dt_end,
        page_no,
        num_of_rows,
        prpt_div_cd,
        bid_div_cd,
        dsps_mthod_cd,
    )
    now = time.monotonic()

    # 1. 유효 캐시 즉시 반환
    cached = _cache.get(key)
    if cached and (now - cached[0]) <= CACHE_TTL_SECONDS:
        response.headers["X-Cache"] = "HIT"
        return cached[1]

    # 2. 쿨다운 중이면 stale 캐시 우선, 없으면 429 반환
    if now < _cooldown_until:
        if cached and (now - cached[0]) <= STALE_MAX_AGE_SECONDS:
            response.headers["X-Cache"] = "STALE-COOLDOWN"
            return {**cached[1], "stale": True}
        retry_after = max(1, int(_cooldown_until - now))
        raise HTTPException(
            status_code=429,
            detail=f"온비드 API 호출 제한 쿨다운 중입니다. ({retry_after}초 후 재시도)",
            headers={"Retry-After": str(retry_after)},
        )

    # 3. 동일 키 동시 요청 병합(single-flight)
    async with _lock:
        cached = _cache.get(key)
        if cached and (now - cached[0]) <= CACHE_TTL_SECONDS:
            response.headers["X-Cache"] = "HIT"
            return cached[1]

        task = _inflight.get(key)
        if task is None:
            task = asyncio.create_task(
                fetch_onbid_pbanc_list(
                    service_key=DATA_GO_KR_SERVICE_KEY,
                    opbd_dt_start=opbd_dt_start,
                    opbd_dt_end=opbd_dt_end,
                    page_no=page_no,
                    num_of_rows=num_of_rows,
                    prpt_div_cd=prpt_div_cd,
                    bid_div_cd=bid_div_cd,
                    dsps_mthod_cd=dsps_mthod_cd,
                )
            )
            _inflight[key] = task

    try:
        result = await task
        payload = {
            "ok": True,
            "source": "한국자산관리공사 온비드",
            "stale": False,
            **result,
        }
        _cache[key] = (time.monotonic(), payload)
        response.headers["X-Cache"] = "MISS"
        return payload

    except httpx.HTTPStatusError as error:
        status = error.response.status_code
        if status == 429:
            _cooldown_until = time.monotonic() + RATE_LIMIT_COOLDOWN_SECONDS
            if cached and (time.monotonic() - cached[0]) <= STALE_MAX_AGE_SECONDS:
                response.headers["X-Cache"] = "STALE-429"
                return {**cached[1], "stale": True}
            raise HTTPException(
                status_code=429,
                detail="온비드 API HTTP 오류: 429",
                headers={"Retry-After": str(RATE_LIMIT_COOLDOWN_SECONDS)},
            ) from error

        raise HTTPException(
            status_code=502,
            detail=f"온비드 API HTTP 오류: {status}",
        ) from error

    except httpx.RequestError as error:
        if cached and (time.monotonic() - cached[0]) <= STALE_MAX_AGE_SECONDS:
            response.headers["X-Cache"] = "STALE-ERR"
            return {**cached[1], "stale": True}
        raise HTTPException(
            status_code=502,
            detail=f"온비드 API 연결 실패: {type(error).__name__}",
        ) from error

    except RuntimeError as error:
        raise HTTPException(
            status_code=502,
            detail=str(error),
        ) from error

    finally:
        async with _lock:
            if _inflight.get(key) is task:
                _inflight.pop(key, None)
