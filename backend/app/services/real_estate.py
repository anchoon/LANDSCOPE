
import urllib.parse
import xml.etree.ElementTree as ET
import httpx


# 국토교통부 API 기본 주소
MOLIT_API_BASE = "https://apis.data.go.kr/1613000"

# 아파트 매매 API
APT_TRADE_URL = (
    f"{MOLIT_API_BASE}/RTMSDataSvcAptTrade/getRTMSDataSvcAptTrade"
)

# 아파트 전월세 API
APT_RENT_URL = (
    f"{MOLIT_API_BASE}/RTMSDataSvcAptRent/getRTMSDataSvcAptRent"
)


# 숫자 변환 함수
def _parse_int(value, default=0):
    try:
        return int(str(value).replace(",", "").strip())
    except (ValueError, TypeError):
        return default


def _parse_float(value, default=0.0):
    try:
        return float(str(value).replace(",", "").strip())
    except (ValueError, TypeError):
        return default


# XML 응답 데이터 파싱
def _parse_xml_response(xml_text: str) -> tuple[list[dict], int]:
    root = ET.fromstring(xml_text)

    result_code = root.findtext(".//header/resultCode", default="")
    result_msg = root.findtext(".//header/resultMsg", default="")

    if result_code not in ("00", "000"):
        raise RuntimeError(
            f"국토교통부 API 오류: {result_code} / {result_msg}"
        )

    items = []

    for item in root.findall(".//items/item"):
        row = {
            child.tag: (child.text.strip() if child.text else "")
            for child in item
        }
        items.append(row)

    total_count = _parse_int(
        root.findtext(".//body/totalCount"),
        len(items)
    )

    return items, total_count


# 국토교통부 API 요청 주소 생성
def _build_molit_url(
    base_url: str,
    lawd_cd: str,
    deal_ym: str,
    service_key: str,
    page_no: int = 1,
) -> str:

    key = (service_key or "").strip()

    # 이미 URL 인코딩된 키라면 디코딩
    decoded_key = urllib.parse.unquote(key) if "%" in key else key

    query = urllib.parse.urlencode(
        {
            "serviceKey": decoded_key,
            "LAWD_CD": lawd_cd,
            "DEAL_YMD": deal_ym,
            "pageNo": page_no,
            "numOfRows": 1000,
        }
    )

    return f"{base_url}?{query}"


# HTTP 응답 오류 확인
def _check_response(response):

    if response.status_code != 200:
        raise RuntimeError(
            f"국토교통부 API HTTP 오류: "
            f"{response.status_code} / "
            f"{response.text[:1000]}"
        )


# 국토교통부 API 공통 요청 함수
async def _fetch_molit(
    url: str,
    lawd_cd: str,
    deal_ym: str,
    service_key: str
) -> list[dict]:

    if not service_key:
        raise RuntimeError(
            "공공데이터포털 서비스키가 설정되지 않았습니다."
        )

    first_page_url = _build_molit_url(
        url,
        lawd_cd,
        deal_ym,
        service_key
    )

    async with httpx.AsyncClient(timeout=20.0) as client:

        # 첫 번째 페이지 요청
        response = await client.get(first_page_url)

        # HTTP 오류 상세 내용 확인
        _check_response(response)

        items, total_count = _parse_xml_response(response.text)

        # 전체 페이지 수 계산
        page_count = (total_count + 999) // 1000

        # 두 번째 페이지부터 추가 요청
        for page_no in range(2, page_count + 1):

            page_url = _build_molit_url(
                url,
                lawd_cd,
                deal_ym,
                service_key,
                page_no
            )

            response = await client.get(page_url)

            # 추가 페이지도 오류 확인
            _check_response(response)

            page_items, _ = _parse_xml_response(response.text)

            items.extend(page_items)

        return items


# 아파트 매매 데이터 조회
async def fetch_apt_trade(
    lawd_cd: str,
    deal_ym: str,
    service_key: str
) -> list[dict]:

    rows = await _fetch_molit(
        APT_TRADE_URL,
        lawd_cd,
        deal_ym,
        service_key
    )

    results = []

    for row in rows:

        deal_amount = _parse_int(row.get("dealAmount"))

        year = row.get("dealYear", "")
        month = row.get("dealMonth", "").zfill(2)
        day = row.get("dealDay", "").zfill(2)

        apt_name = row.get("aptNm", "")
        jibun = row.get("jibun", "")
        floor = row.get("floor", "")
        area = row.get("excluUseAr", "")

        results.append(
            {
                "id": (
                    f"APT-TRADE-{lawd_cd}-{year}{month}{day}-"
                    f"{apt_name}-{jibun}-{floor}-{area}-"
                    f"{row.get('dealAmount', '')}"
                ),
                "propertyType": "아파트",
                "dealType": "매매",
                "name": apt_name or "단지명 미확인",
                "region": row.get("umdNm", ""),
                "dong": row.get("umdNm", ""),
                "jibun": jibun,
                "priceMan": deal_amount,
                "depositMan": 0,
                "monthlyRentMan": 0,
                "area": _parse_float(area),
                "floor": _parse_int(floor),
                "buildYear": _parse_int(row.get("buildYear")),
                "dealDate": f"{year}-{month}-{day}",
                "cancelled": bool(row.get("cdealType")),
                "cancelDate": row.get("cdealDay", ""),
                "legalDongCode": lawd_cd,
                "dataType": "actual_transaction",
                "isCurrentListing": False,
                "source": "국토교통부 실거래가 공개시스템",
                "original": row,
            }
        )

    return results


# 아파트 전월세 데이터 조회
async def fetch_apt_rent(
    lawd_cd: str,
    deal_ym: str,
    service_key: str
) -> list[dict]:

    rows = await _fetch_molit(
        APT_RENT_URL,
        lawd_cd,
        deal_ym,
        service_key
    )

    results = []

    for row in rows:

        deposit = _parse_int(row.get("deposit"))
        monthly_rent = _parse_int(row.get("monthlyRent"))

        year = row.get("dealYear", "")
        month = row.get("dealMonth", "").zfill(2)
        day = row.get("dealDay", "").zfill(2)

        apt_name = row.get("aptNm", "")
        jibun = row.get("jibun", "")
        floor = row.get("floor", "")
        area = row.get("excluUseAr", "")

        results.append(
            {
                "id": (
                    f"APT-RENT-{lawd_cd}-{year}{month}{day}-"
                    f"{apt_name}-{jibun}-{floor}-{area}-"
                    f"{deposit}-{monthly_rent}"
                ),
                "propertyType": "아파트",
                "dealType": "월세" if monthly_rent > 0 else "전세",
                "name": apt_name or "단지명 미확인",
                "region": row.get("umdNm", ""),
                "dong": row.get("umdNm", ""),
                "jibun": jibun,
                "priceMan": deposit,
                "depositMan": deposit,
                "monthlyRentMan": monthly_rent,
                "area": _parse_float(area),
                "floor": _parse_int(floor),
                "buildYear": _parse_int(row.get("buildYear")),
                "dealDate": f"{year}-{month}-{day}",
                "cancelled": bool(row.get("cdealType")),
                "cancelDate": row.get("cdealDay", ""),
                "contractType": row.get("contractType", ""),
                "legalDongCode": lawd_cd,
                "dataType": "actual_transaction",
                "isCurrentListing": False,
                "source": "국토교통부 실거래가 공개시스템",
                "original": row,
            }
        )

    return results
