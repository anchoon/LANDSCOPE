import asyncio
import httpx


OPEN_METEO_URL = "https://api.open-meteo.com/v1/forecast"
FRANKFURTER_URL = "https://api.frankfurter.dev/v2"
KAKAO_CATEGORY_URL = "https://dapi.kakao.com/v2/local/search/category.json"

WEATHER_LABELS = {
    0: "맑음",
    1: "대체로 맑음",
    2: "부분적으로 흐림",
    3: "흐림",
    45: "안개",
    48: "착빙 안개",
    51: "약한 이슬비",
    53: "이슬비",
    55: "강한 이슬비",
    61: "약한 비",
    63: "비",
    65: "강한 비",
    71: "약한 눈",
    73: "눈",
    75: "강한 눈",
    80: "약한 소나기",
    81: "소나기",
    82: "강한 소나기",
    95: "뇌우",
    96: "우박을 동반한 뇌우",
    99: "강한 우박을 동반한 뇌우",
}

NEARBY_CATEGORIES = {
    "SW8": "지하철역",
    "SC4": "학교",
    "HP8": "병원",
    "MT1": "대형마트",
    "BK9": "은행",
}


async def fetch_current_weather(latitude: float, longitude: float) -> dict:
    params = {
        "latitude": latitude,
        "longitude": longitude,
        "current": (
            "temperature_2m,relative_humidity_2m,apparent_temperature,"
            "precipitation,weather_code,wind_speed_10m"
        ),
        "timezone": "auto",
    }
    async with httpx.AsyncClient(timeout=8.0) as client:
        response = await client.get(OPEN_METEO_URL, params=params)
        response.raise_for_status()
        payload = response.json()

    current = payload.get("current")
    if not isinstance(current, dict):
        raise ValueError("날씨 응답에 현재 관측 자료가 없습니다.")

    weather_code = current.get("weather_code")
    return {
        "time": current.get("time"),
        "temperatureC": current.get("temperature_2m"),
        "feelsLikeC": current.get("apparent_temperature"),
        "humidityPercent": current.get("relative_humidity_2m"),
        "precipitationMm": current.get("precipitation"),
        "windSpeedKmh": current.get("wind_speed_10m"),
        "condition": WEATHER_LABELS.get(weather_code, "기상 상태 미분류"),
        "timezone": payload.get("timezone"),
        "source": "Open-Meteo",
    }


async def fetch_exchange_rate(base: str, quote: str) -> dict:
    base_code = base.upper()
    quote_code = quote.upper()
    if len(base_code) != 3 or not base_code.isalpha():
        raise ValueError("기준 통화 코드는 영문 3자리여야 합니다.")
    if len(quote_code) != 3 or not quote_code.isalpha():
        raise ValueError("비교 통화 코드는 영문 3자리여야 합니다.")

    url = f"{FRANKFURTER_URL}/rate/{base_code.lower()}/{quote_code.lower()}"
    async with httpx.AsyncClient(timeout=8.0) as client:
        response = await client.get(url)
        response.raise_for_status()
        payload = response.json()

    return {
        "date": payload.get("date"),
        "base": payload.get("base", base_code),
        "quote": payload.get("quote", quote_code),
        "rate": payload.get("rate"),
        "source": "Frankfurter (중앙은행 기준 환율)",
    }


async def fetch_nearby_places(
    api_key: str,
    latitude: float,
    longitude: float,
    category_code: str,
    radius_m: int = 2000,
) -> dict:
    if not api_key:
        raise ValueError("카카오 REST API 키가 설정되지 않았습니다.")
    if category_code not in NEARBY_CATEGORIES:
        raise ValueError("지원하지 않는 주변 장소 분류입니다.")

    headers = {"Authorization": f"KakaoAK {api_key}"}
    params = {
        "category_group_code": category_code,
        "x": longitude,
        "y": latitude,
        "radius": radius_m,
        "sort": "distance",
        "size": 5,
    }
    async with httpx.AsyncClient(timeout=8.0) as client:
        response = await client.get(KAKAO_CATEGORY_URL, headers=headers, params=params)
        response.raise_for_status()
        payload = response.json()

    places = []
    for item in payload.get("documents", []):
        places.append(
            {
                "name": item.get("place_name"),
                "category": item.get("category_name"),
                "distanceMeters": item.get("distance"),
                "address": item.get("road_address_name") or item.get("address_name"),
                "url": item.get("place_url"),
            }
        )

    return {
        "category": NEARBY_CATEGORIES[category_code],
        "places": places,
        "source": "Kakao Local",
    }


def _assistant_intents(prompt: str) -> tuple[bool, bool, bool]:
    text = prompt.lower()
    wants_weather = any(word in text for word in ("날씨", "기온", "비 올", "강수", "바람"))
    wants_exchange = any(word in text for word in ("환율", "환률", "환전", "달러", "엔화", "유로"))
    wants_nearby = any(
        word in text
        for word in (
            "주변",
            "근처",
            "지형지물",
            "지형",
            "건물",
            "학교",
            "병원",
            "마트",
            "지하철",
            "역세권",
            "시설",
        )
    )
    return wants_weather, wants_exchange, wants_nearby


def _exchange_pair(prompt: str) -> tuple[str, str]:
    text = prompt.lower()
    for keyword, currency in (("엔화", "JPY"), ("일본 엔", "JPY"), ("유로", "EUR")):
        if keyword in text:
            return currency, "KRW"
    return "USD", "KRW"


def _nearby_category_codes(prompt: str) -> list[str]:
    text = prompt.lower()
    requested = []
    if any(word in text for word in ("학교", "학군")):
        requested.append("SC4")
    if any(word in text for word in ("병원", "의료")):
        requested.append("HP8")
    if any(word in text for word in ("마트", "장보기")):
        requested.append("MT1")
    if any(word in text for word in ("역", "지하철", "교통", "역세권")):
        requested.append("SW8")
    return requested or ["SW8", "SC4", "HP8", "MT1"]


async def build_assistant_context(
    prompt: str,
    latitude: float | None,
    longitude: float | None,
    api_key: str,
    transactions: list[dict],
) -> tuple[str, dict]:
    wants_weather, wants_exchange, wants_nearby = _assistant_intents(prompt)
    if not any((wants_weather, wants_exchange, wants_nearby, transactions)):
        return "", {}

    sections = []
    statuses = {}
    has_location = latitude is not None and longitude is not None

    if wants_weather:
        if not has_location:
            statuses["weather"] = {"ok": False, "error": "현재 위치가 전달되지 않았습니다."}
        else:
            try:
                weather = await fetch_current_weather(latitude, longitude)
                statuses["weather"] = {"ok": True, **weather}
                sections.append(f"현재 날씨 자료: {weather}")
            except (httpx.HTTPError, ValueError) as error:
                statuses["weather"] = {
                    "ok": False,
                    "error": f"실시간 날씨 조회 실패 ({type(error).__name__})",
                }

    if wants_exchange:
        base, quote = _exchange_pair(prompt)
        try:
            exchange = await fetch_exchange_rate(base, quote)
            statuses["exchange"] = {"ok": True, **exchange}
            sections.append(f"최근 공개 환율 자료: {exchange}")
        except (httpx.HTTPError, ValueError) as error:
            statuses["exchange"] = {
                "ok": False,
                "error": f"환율 조회 실패 ({type(error).__name__})",
            }

    if wants_nearby:
        if not has_location:
            statuses["nearby"] = {"ok": False, "error": "GPS 위치 허용 후 다시 질문해 주세요."}
        else:
            category_codes = _nearby_category_codes(prompt)
            results = await asyncio.gather(
                *(
                    fetch_nearby_places(api_key, latitude, longitude, code)
                    for code in category_codes
                ),
                return_exceptions=True,
            )
            place_results = []
            failures = []
            for code, result in zip(category_codes, results):
                if isinstance(result, Exception):
                    failures.append(f"{NEARBY_CATEGORIES[code]} 조회 실패")
                    continue
                place_results.append(result)
            if place_results:
                statuses["nearby"] = {
                    "ok": not failures,
                    "source": "Kakao Local",
                    "categories": place_results,
                    "error": "; ".join(failures) if failures else "",
                }
                sections.append(f"현재 위치 주변 장소 검색 결과: {place_results}")
            else:
                statuses["nearby"] = {
                    "ok": False,
                    "error": "; ".join(failures) or "주변 장소 자료가 없습니다.",
                }

    available_transactions = [
        transaction
        for transaction in transactions
        if not transaction.get("cancelled") and not transaction.get("isCurrentListing")
    ][:20]
    if available_transactions:
        statuses["transactions"] = {
            "ok": True,
            "count": len(available_transactions),
            "source": "국토교통부 실거래가 공개시스템",
        }
        sections.append(
            "사용자가 조회한 과거 실거래 자료(현재 매물 아님): "
            f"{available_transactions}"
        )

    if not sections:
        sections.append(
            "요청한 실시간 자료를 제공할 수 없습니다. 해당 정보는 추측하지 말고 조회 실패 또는 위치 권한 필요를 안내하세요."
        )
    else:
        sections.append(
            "모든 실거래는 과거 계약 자료이며 현재 매물이 아니다. "
            "주변 장소나 환율만으로 특정 건물을 추천하거나 저평가라고 단정하지 말고, "
            "비교 자료가 없으면 그 한계를 명시한다."
        )

    return "\n".join(sections), statuses
