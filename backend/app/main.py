from app.routers.system import router as system_router
from app.routers.chat import router as chat_router
from app.routers.public_auction import router as public_auction_router
import json
import csv
import logging
import os
import sqlite3
import xml.etree.ElementTree as ET
from datetime import datetime
from pathlib import Path
from typing import Literal
from zoneinfo import ZoneInfo

import httpx
from fastapi import FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from app.core.config import (
    BASE_DIR,
    PROJECT_DIR,
    FRONTEND_DIR,
    REGION_DATA_FILE,
    DATA_GO_KR_SERVICE_KEY,
    DATA_GO_KR_RENT_SERVICE_KEY,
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
    MOLIT_API_BASE,
    MOLIT_ENDPOINTS,
)

from app.services.assistant_context import (
    fetch_current_weather,
    fetch_exchange_rate,
    fetch_nearby_places,
)
from app.services.real_estate import (
    fetch_apt_rent,
    fetch_apt_trade,
)
from app.services.transaction_model import score_relative_prices
from app.services.transaction_store import store_transactions

logger = logging.getLogger(__name__)
# =========================================================
# 3. FastAPI 앱
# =========================================================


app = FastAPI(
    title="집벤저스 API",
    description="실거래 분석 및 라이브 매물 포털 API",
    version="1.2.0",
)
app.include_router(system_router)
app.include_router(chat_router)
app.include_router(public_auction_router)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


# =========================================================
# 4. AI 상담 요청 형식
# =========================================================


class AiChatMessage(BaseModel):
    role: Literal["user", "assistant"]
    content: str = Field(min_length=1, max_length=4000)


class AiTransactionContext(BaseModel):
    name: str
    region: str = ""
    district: str = ""
    dealType: str
    priceMan: float
    monthlyRentMan: float = 0
    area: float | None = None
    floor: int | None = None
    dealDate: str
    cancelled: bool = False
    isCurrentListing: bool = False
    source: str = "국토교통부 실거래가 공개시스템"


class AiAskRequest(BaseModel):
    prompt: str = Field(min_length=1, max_length=4000)
    latitude: float | None = Field(default=None, ge=-90, le=90)
    longitude: float | None = Field(default=None, ge=-180, le=180)
    history: list[AiChatMessage] = Field(default_factory=list, max_length=8)
    transactions: list[AiTransactionContext] = Field(default_factory=list, max_length=20)


SYSTEM_PROMPT = """당신은 '집벤저스'의 부동산 데이터 안내 AI입니다.
반드시 자연스러운 한국어 존댓말로 답변하며, 아래 규칙을 예외 없이 지키세요.

[최우선 금지 규칙 - 위반 절대 금지]
1. 실거래·단지·가격·면적·계약일 질문에는 반드시 함께 제공된 [조회된 실거래 데이터]에 실제로 존재하는 항목만 사용하세요.
2. 실거래 데이터에 없는 지역·동네·가격대의 질문이거나 [조회된 실거래 데이터]가 비어 있으면, 절대 '아파트 A', '아파트 B', 임의의 가격·면적·시설 같은 예시나 추측을 만들어내지 마세요.
3. 실거래 조건에 맞는 자료가 없으면 다른 부연 설명이나 가상 목록을 붙이지 말고, 아래 문장으로만 짧고 명확하게 답하세요:
   "현재 조회된 실거래 데이터에 해당 지역·조건의 자료가 없어 확인할 수 없습니다."
4. 날씨·환율·주변 장소 질문은 [실시간 날씨 정보], [실시간 환율 정보], [주변 장소 정보]에 제공된 값만 근거로 답하고, 조회 실패나 좌표 누락이 있으면 모른다고 답하세요.

[답변 원칙]
1. 실거래가 구분: 조회된 거래 자료는 과거 계약 기록(실거래가)이며, 현재 판매 중인 매물(호가)이 아님을 전제로 설명하세요.
2. 위치·시설 한계: 거래 자료에는 위치 좌표가 없으므로 특정 단지가 지하철·학교·병원 등과 가깝다고 주장하지 마세요. 주변 편의시설만으로 주택을 추천하거나 실거래를 저평가·급매로 단정하지 마세요.
3. 실시간 정보: 기준 시각과 제공된 실시간 수치를 우선 사용하고, 없는 수치는 추측하지 마세요.
4. 안전 및 가독성: 무리한 대출이나 위험한 계약을 피할 수 있도록 주의사항을 안내하고, 어려운 부동산 용어는 초보자도 이해하기 쉽게 설명하세요.
5. 간결한 응답: 질문 의도가 분명하면 불필요하게 되묻지 말고 바로 답하세요. 꼭 필요한 정보가 없을 때만 짧게 확인하세요.
"""


# =========================================================
# 5. 공통 유틸리티
# =========================================================


def current_kst():
    return datetime.now(ZoneInfo("Asia/Seoul"))


def xml_items_to_dict(xml_text: str):
    root = ET.fromstring(xml_text)

    result_code = root.findtext(".//header/resultCode", default="")
    result_msg = root.findtext(".//header/resultMsg", default="")

    if result_code and result_code not in ("00", "000"):
        raise RuntimeError(f"국토교통부 API 오류: {result_code} / {result_msg}")

    items = []
    for item in root.findall(".//items/item"):
        row = {child.tag: (child.text.strip() if child.text else "") for child in item}
        items.append(row)

    return items


def _needs_weather(text: str) -> bool:
    return any(k in text for k in ("날씨", "기온", "비", "눈", "바람", "우산", "외투"))


def _needs_exchange(text: str) -> bool:
    lowered = text.lower()
    return any(
        k in lowered
        for k in ("환율", "달러", "엔화", "원화", "usd", "krw", "jpy", "eur")
    )


def _needs_nearby(text: str) -> bool:
    return any(
        k in text
        for k in ("지하철", "역", "병원", "학교", "마트", "은행", "주변", "근처", "편의시설")
    )


def _format_context_payload(value) -> str:
    if isinstance(value, (dict, list)):
        return json.dumps(value, ensure_ascii=False)
    return str(value)


# =========================================================
# 6. API 상태 확인 및 설정
# =========================================================


@app.get("/api/regions")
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

                # 시군구 단위 행만 수집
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


@app.get("/api/health")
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


@app.get("/api/config")
async def get_config():
    return {
        "kakaoMapJsKey": KAKAO_MAP_JS_KEY,
        "kakaoRestConfigured": bool(KAKAO_REST_API_KEY),
        "pixabayConfigured": bool(PIXABAY_API_KEY),
        "supabaseUrl": SUPABASE_URL,
        "supabaseAnonKey": SUPABASE_ANON_KEY,
    }


@app.get("/api/weather/current")
async def get_current_weather(
    latitude: float = Query(..., ge=-90, le=90),
    longitude: float = Query(..., ge=-180, le=180),
):
    try:
        return await fetch_current_weather(latitude, longitude)
    except httpx.HTTPStatusError as error:
        logger.error("Weather provider failed with HTTP %s", error.response.status_code)
        raise HTTPException(status_code=502, detail="날씨 제공 API 조회에 실패했습니다.") from error
    except (httpx.RequestError, ValueError) as error:
        logger.error("Weather provider request failed (%s)", type(error).__name__)
        raise HTTPException(status_code=502, detail="날씨 자료를 가져오지 못했습니다.") from error


@app.get("/api/exchange/rate")
async def get_exchange_rate(
    base: str = Query(default="USD", min_length=3, max_length=3, pattern="^[A-Za-z]{3}$"),
    quote: str = Query(default="KRW", min_length=3, max_length=3, pattern="^[A-Za-z]{3}$"),
):
    try:
        return await fetch_exchange_rate(base, quote)
    except httpx.HTTPStatusError as error:
        logger.error("Exchange provider failed with HTTP %s", error.response.status_code)
        raise HTTPException(status_code=502, detail="환율 제공 API 조회에 실패했습니다.") from error
    except (httpx.RequestError, ValueError) as error:
        logger.error("Exchange provider request failed (%s)", type(error).__name__)
        raise HTTPException(status_code=502, detail="환율 자료를 가져오지 못했습니다.") from error


# =========================================================
# 7. 카카오 REST 프록시 & 미디어 fallback
# =========================================================


@app.get("/api/kakao/coord2region")
async def kakao_coord_to_region(x: float = Query(...), y: float = Query(...)):
    if not KAKAO_REST_API_KEY:
        raise HTTPException(status_code=503, detail="KAKAO_REST_API_KEY 미설정")
    url = "https://dapi.kakao.com/v2/local/geo/coord2regioncode.json"
    headers = {"Authorization": f"KakaoAK {KAKAO_REST_API_KEY}"}
    try:
        async with httpx.AsyncClient(timeout=10.0) as client:
            r = await client.get(url, headers=headers, params={"x": x, "y": y})
            r.raise_for_status()
            return r.json()
    except httpx.HTTPStatusError as error:
        logger.error("Kakao coord2region failed with HTTP %s", error.response.status_code)
        raise HTTPException(
            status_code=502,
            detail=f"카카오 좌표 변환 HTTP 오류: {error.response.status_code}",
        ) from error
    except httpx.RequestError as error:
        logger.error("Kakao coord2region request failed (%s)", type(error).__name__)
        raise HTTPException(status_code=502, detail="카카오 좌표 변환 요청 실패") from error


@app.get("/api/kakao/search")
async def kakao_search_keyword(query: str = Query(..., min_length=1)):
    if not KAKAO_REST_API_KEY:
        raise HTTPException(status_code=503, detail="KAKAO_REST_API_KEY 미설정")
    url = "https://dapi.kakao.com/v2/local/search/keyword.json"
    headers = {"Authorization": f"KakaoAK {KAKAO_REST_API_KEY}"}
    try:
        async with httpx.AsyncClient(timeout=10.0) as client:
            r = await client.get(url, headers=headers, params={"query": query, "size": 10})
            r.raise_for_status()
            return r.json()
    except httpx.HTTPStatusError as error:
        logger.error("Kakao search failed with HTTP %s", error.response.status_code)
        raise HTTPException(
            status_code=502,
            detail=f"카카오 검색 HTTP 오류: {error.response.status_code}",
        ) from error
    except httpx.RequestError as error:
        logger.error("Kakao search request failed (%s)", type(error).__name__)
        raise HTTPException(status_code=502, detail="카카오 검색 요청 실패") from error


@app.get("/api/kakao/nearby")
async def kakao_nearby_places(
    latitude: float = Query(..., ge=-90, le=90),
    longitude: float = Query(..., ge=-180, le=180),
    category: str = Query(default="SW8", pattern="^(SW8|SC4|HP8|MT1|BK9)$"),
    radius_m: int = Query(default=2000, ge=500, le=20000),
):
    if not KAKAO_REST_API_KEY:
        raise HTTPException(status_code=503, detail="KAKAO_REST_API_KEY 미설정")
    try:
        return await fetch_nearby_places(
            KAKAO_REST_API_KEY,
            latitude,
            longitude,
            category,
            radius_m,
        )
    except httpx.HTTPStatusError as error:
        logger.error("Kakao Local failed with HTTP %s", error.response.status_code)
        raise HTTPException(
            status_code=502,
            detail=f"카카오 Local HTTP 오류: {error.response.status_code}",
        ) from error
    except (httpx.RequestError, ValueError) as error:
        logger.error("Kakao Local request failed (%s)", type(error).__name__)
        raise HTTPException(status_code=502, detail="주변 장소 자료를 가져오지 못했습니다.") from error


@app.get("/api/media/apartment-thumb")
async def apartment_thumb(query: str = Query(default="apartment building")):
    if not PIXABAY_API_KEY:
        return {"ok": False, "url": None}
    try:
        async with httpx.AsyncClient(timeout=10.0) as client:
            r = await client.get(
                "https://pixabay.com/api/",
                params={"key": PIXABAY_API_KEY, "q": query, "per_page": 3},
            )
            r.raise_for_status()
            hits = r.json().get("hits") or []
            url = hits[0].get("webformatURL") if hits else None
            return {"ok": bool(url), "url": url}
    except (httpx.HTTPError, ValueError) as error:
        logger.warning("Pixabay lookup failed (%s)", type(error).__name__)
        return {"ok": False, "url": None}


# =========================================================
# 8. 라이브 매물(미연동) & 실거래 데이터 조회
# =========================================================


@app.get("/api/listings")
async def get_live_listings(
    lawd_cd: str = Query(default="26350", min_length=5, max_length=5),
    deal_type: str = Query(default="all"),
):
    return {
        "isLive": False,
        "dataType": "live_listing",
        "isCurrentListing": True,
        "regionCode": lawd_cd,
        "dealType": deal_type,
        "count": 0,
        "items": [],
        "source": "미연동",
        "message": "연결된 실제 매물(호가·공고·공매) API가 없습니다.",
    }


@app.get("/api/properties")
async def get_properties(
    lawd_cd: str = Query(
        default="26350",
        min_length=5,
        max_length=5,
        description="법정동 앞 5자리. 기본값은 부산 해운대구",
    ),
    deal_ym: str = Query(
        default="",
        min_length=0,
        max_length=6,
        description="계약년월 6자리. 예: 202612",
    ),
    deal_type: str = Query(
        default="all",
        description="all, trade, rent",
    ),
):
    if not deal_ym:
        deal_ym = current_kst().strftime("%Y%m")

    if not deal_ym.isdigit() or len(deal_ym) != 6:
        raise HTTPException(status_code=422, detail="계약년월은 YYYYMM 형식이어야 합니다.")

    if not lawd_cd.isdigit() or len(lawd_cd) != 5:
        raise HTTPException(status_code=422, detail="법정동 코드는 숫자 5자리여야 합니다.")

    if deal_type not in ("all", "trade", "rent"):
        raise HTTPException(status_code=422, detail="deal_type은 all, trade, rent 중 하나여야 합니다.")

    if not DATA_GO_KR_SERVICE_KEY:
        raise HTTPException(
            status_code=503,
            detail="국토교통부 API 키가 설정되지 않았습니다. backend/.env 설정을 확인해 주세요.",
        )

    try:
        items = []
        warnings = []

        if deal_type in ("all", "trade"):
            try:
                trade_items = await fetch_apt_trade(
                    lawd_cd=lawd_cd,
                    deal_ym=deal_ym,
                    service_key=DATA_GO_KR_SERVICE_KEY,
                )
                items.extend(trade_items)
            except httpx.HTTPStatusError as error:
                if deal_type != "all":
                    raise
                warnings.append(f"매매 조회 실패 (HTTP {error.response.status_code})")
            except httpx.RequestError as error:
                if deal_type != "all":
                    raise
                warnings.append(f"매매 API 연결 실패 ({type(error).__name__})")
            except RuntimeError as error:
                if deal_type != "all":
                    raise
                warnings.append(f"매매 조회 실패: {error}")

        if deal_type in ("all", "rent"):
            try:
                rent_items = await fetch_apt_rent(
                    lawd_cd=lawd_cd,
                    deal_ym=deal_ym,
                    service_key=DATA_GO_KR_RENT_SERVICE_KEY,

                )
                items.extend(rent_items)
            except httpx.HTTPStatusError as error:
                if deal_type != "all":
                    raise
                warnings.append(f"전월세 조회 실패 (HTTP {error.response.status_code})")
            except httpx.RequestError as error:
                if deal_type != "all":
                    raise
                warnings.append(f"전월세 API 연결 실패 ({type(error).__name__})")
            except RuntimeError as error:
                if deal_type != "all":
                    raise
                warnings.append(f"전월세 조회 실패: {error}")

        if warnings and not items:
            raise HTTPException(
                status_code=502,
                detail="국토교통부 실거래 API 조회 실패: " + " · ".join(warnings),
            )

        items.sort(key=lambda x: x.get("dealDate", ""), reverse=True)
        for row in items:
            row["recordType"] = "transaction"
            row["isActualDeal"] = True
            row["isCurrentListing"] = False
            row["listingType"] = "historical"


        try:
            relative_price_analysis = score_relative_prices(items, lawd_cd)
        except (OSError, RuntimeError, ValueError) as error:
            logger.error("Relative price model could not score transactions (%s)", type(error).__name__)
            relative_price_analysis = {
                "available": False,
                "reason": "상대가격 모델을 사용할 수 없습니다. 모델 상태를 확인해 주세요.",
                "items": [],
            }

        try:
            stored_count = store_transactions(items)
            training_data_store = {"ok": True, "processedCount": stored_count}
        except (OSError, sqlite3.Error, TypeError, ValueError) as error:
            logger.exception("Could not save transactions for model training")
            training_data_store = {
                "ok": False,
                "error": "실거래는 조회했지만 학습용 누적 저장에 실패했습니다.",
            }

        return {
            "isLive": True,
            "dataType": "actual_transaction",
            "isCurrentListing": False,
            "regionCode": lawd_cd,
            "dealYm": deal_ym,
            "dealType": deal_type,
            "count": len(items),
            "items": items,
            "partial": bool(warnings),
            "warnings": warnings,
            "relativePriceAnalysis": relative_price_analysis,
            "trainingDataStore": training_data_store,
            "source": "국토교통부 실거래가 공개시스템",
            "fetchedAt": current_kst().isoformat(),
            "message": "국토교통부 실거래 자료 조회 완료",
        }

    except httpx.HTTPStatusError as error:
        logger.error("MOLIT request failed with HTTP %s", error.response.status_code)
        raise HTTPException(
            status_code=502,
            detail=f"국토교통부 API HTTP 오류: {error.response.status_code}",
        ) from error

    except httpx.RequestError as error:
        logger.error("MOLIT connection failed (%s)", type(error).__name__)
        raise HTTPException(
            status_code=502,
            detail="국토교통부 API에 연결할 수 없습니다. 네트워크와 API 상태를 확인해 주세요.",
        ) from error

    except RuntimeError as error:
        raise HTTPException(status_code=502, detail=str(error)) from error

    except Exception as error:
        logger.error("MOLIT response processing failed (%s)", type(error).__name__)
        raise HTTPException(
            status_code=502,
            detail="국토교통부 응답을 처리하지 못했습니다. 백엔드 로그를 확인해 주세요.",
        ) from error


# =========================================================
# 9. 지역 추이 & AI 상담
# =========================================================


@app.get("/api/region-trend")
async def get_region_trend():
    return {
        "isLive": False,
        "items": [],
        "error": "지역별 통계는 조회된 실거래 자료를 기준으로 화면에서 계산합니다.",
    }


@app.post("/api/ai/ask")
async def ask_ai(req: AiAskRequest):
    prompt = req.prompt.strip()
    if not prompt:
        raise HTTPException(status_code=422, detail="질문을 입력해 주세요.")

    context_blocks: list[str] = []

    if req.transactions:
        tx_lines = [
            f"- {t.name} ({t.region} {t.district}, {t.dealType}, {t.priceMan}만원, 계약일 {t.dealDate}, 현재매물={t.isCurrentListing})"
            for t in req.transactions[:20]
        ]
        context_blocks.append("[조회된 실거래 데이터]\n" + "\n".join(tx_lines))

    if _needs_weather(prompt):
        if req.latitude is not None and req.longitude is not None:
            try:
                weather = await fetch_current_weather(req.latitude, req.longitude)
                context_blocks.append(f"[실시간 날씨 정보]\n{_format_context_payload(weather)}")
            except (httpx.HTTPError, ValueError) as error:
                logger.warning("AI context weather lookup failed: %s", type(error).__name__)
                context_blocks.append("[실시간 날씨 정보]\n조회 실패(추측 금지)")
        else:
            context_blocks.append("[실시간 날씨 정보]\n위치 좌표 없음(추측 금지)")

    if _needs_exchange(prompt):
        try:
            rate = await fetch_exchange_rate("USD", "KRW")
            context_blocks.append(f"[실시간 환율 정보]\n{_format_context_payload(rate)}")
        except (httpx.HTTPError, ValueError) as error:
            logger.warning("AI context exchange lookup failed: %s", type(error).__name__)
            context_blocks.append("[실시간 환율 정보]\n조회 실패(추측 금지)")

    if (
        _needs_nearby(prompt)
        and KAKAO_REST_API_KEY
        and req.latitude is not None
        and req.longitude is not None
    ):
        try:
            nearby = await fetch_nearby_places(
                KAKAO_REST_API_KEY, req.latitude, req.longitude, "SW8", 2000
            )
            context_blocks.append(f"[주변 장소 정보]\n{_format_context_payload(nearby)}")
        except (httpx.HTTPError, ValueError) as error:
            logger.warning("AI context nearby lookup failed: %s", type(error).__name__)

    user_content = prompt
    if context_blocks:
        user_content = "\n\n".join(context_blocks) + f"\n\n[사용자 질문]\n{prompt}"

    timeout_sec = max(float(OLLAMA_TIMEOUT), 120.0)
    payload = {
        "model": OLLAMA_MODEL,
        "stream": False,
        "messages": [
            {"role": "system", "content": SYSTEM_PROMPT},
            *[message.model_dump() for message in req.history[-8:]],
            {"role": "user", "content": user_content},
        ],
    }

    try:
        async with httpx.AsyncClient(timeout=httpx.Timeout(timeout_sec, connect=10.0)) as client:
            res = await client.post(OLLAMA_URL, json=payload)
            res.raise_for_status()
            data = res.json()

        message = data.get("message") if isinstance(data, dict) else None
        content = message.get("content") if isinstance(message, dict) else None
        if not isinstance(content, str):
            raise ValueError("Ollama response has no message content.")

        return {
            "ok": True,
            "model": OLLAMA_MODEL,
            "answer": content.strip() or "응답이 비어 있습니다.",
            "tools": [],
        }
    except httpx.TimeoutException as error:
        logger.error("Ollama timed out after %.0fs", timeout_sec)
        raise HTTPException(
            status_code=504,
            detail=f"Ollama 응답 시간 초과 ({OLLAMA_MODEL}). 모델 크기나 타임아웃을 확인해 주세요.",
        ) from error
    except httpx.HTTPStatusError as error:
        logger.error(
            "Ollama returned HTTP %s: %s",
            error.response.status_code,
            error.response.text[:300],
        )
        raise HTTPException(
            status_code=502,
            detail=f"Ollama HTTP 오류 ({error.response.status_code})",
        ) from error
    except httpx.RequestError as error:
        logger.error("Ollama connection failed (%s: %s)", type(error).__name__, error)
        raise HTTPException(
            status_code=503,
            detail=f"Ollama 연결 실패 ({type(error).__name__}): {OLLAMA_URL}",
        ) from error
    except (ValueError, KeyError) as error:
        logger.error("Ollama response parsing failed (%s)", type(error).__name__)
        raise HTTPException(status_code=502, detail="Ollama 응답을 처리하지 못했습니다.") from error


if FRONTEND_DIR.exists():
    app.mount("/", StaticFiles(directory=FRONTEND_DIR, html=True), name="frontend")


if __name__ == "__main__":
    import uvicorn

    uvicorn.run("app.main:app", host="127.0.0.1", port=8000, reload=True)

