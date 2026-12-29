import re
from datetime import datetime

import httpx
from fastapi import APIRouter, HTTPException, Query

from app.core.config import DATA_GO_KR_SERVICE_KEY
from app.services.onbid import fetch_onbid_pbanc_list


router = APIRouter(tags=["공공 공매"])


@router.get("/api/public-auctions")
async def get_public_auctions(
    opbd_dt_start: str = Query(...),
    opbd_dt_end: str = Query(...),
    page_no: int = Query(1, ge=1),
    num_of_rows: int = Query(20, ge=1, le=100),
    prpt_div_cd: str = Query("0007,0010,0005"),
    bid_div_cd: str | None = None,
    dsps_mthod_cd: str | None = None,
):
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

    try:
        result = await fetch_onbid_pbanc_list(
            service_key=DATA_GO_KR_SERVICE_KEY,
            opbd_dt_start=opbd_dt_start,
            opbd_dt_end=opbd_dt_end,
            page_no=page_no,
            num_of_rows=num_of_rows,
            prpt_div_cd=prpt_div_cd,
            bid_div_cd=bid_div_cd,
            dsps_mthod_cd=dsps_mthod_cd,
        )

        return {
            "ok": True,
            "source": "한국자산관리공사 온비드",
            **result,
        }

    except httpx.HTTPStatusError as error:
        raise HTTPException(
            status_code=502,
            detail=f"온비드 API HTTP 오류: {error.response.status_code}",
        ) from error

    except httpx.RequestError as error:
        raise HTTPException(
            status_code=502,
            detail=f"온비드 API 연결 실패: {type(error).__name__}",
        ) from error

    except RuntimeError as error:
        raise HTTPException(
            status_code=502,
            detail=str(error),
        ) from error

