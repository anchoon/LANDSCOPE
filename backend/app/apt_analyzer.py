from datetime import datetime
import os
import xml.etree.ElementTree as ET

from dotenv import load_dotenv
import httpx

load_dotenv()

MOLIT_URL = (
    "https://apis.data.go.kr/1613000/RTMSDataSvcAptTradeDev/getRTMSDataSvcAptTradeDev"
)


def get_molit_key() -> str:
    return (
        os.getenv("MOLIT_API_KEY")
        or os.getenv("DATA_GO_KR_SERVICE_KEY")
        or ""
    ).strip()


def get_recent_year_months(months: int = 12, ref_date: datetime | None = None) -> list[str]:
    """현재 기준 최근 N개월의 YYYYMM 문자열 리스트를 반환합니다."""
    base = ref_date or datetime.now()
    year = base.year
    month = base.month
    result: list[str] = []

    for _ in range(months):
        result.append(f"{year:04d}{month:02d}")
        month -= 1
        if month == 0:
            month = 12
            year -= 1

    return result


def parse_price_man(raw_price: str | None) -> int | None:
    """'33,500' 같은 문자열 거래금액(만원)을 정수로 변환합니다."""
    if not raw_price:
        return None
    cleaned = raw_price.replace(",", "").strip()
    if not cleaned.isdigit():
        return None
    return int(cleaned)


def parse_area(raw_area: str | None) -> float | None:
    """전용면적 문자열을 실수로 변환합니다."""
    if not raw_area:
        return None
    try:
        return float(raw_area.strip())
    except ValueError:
        return None


def fetch_month_trades(
    lawd_cd: str,
    deal_ymd: str,
    service_key: str | None = None,
    num_of_rows: int = 1000,
    timeout: float = 15.0,
) -> list[dict]:
    """특정 지역코드(5자리)와 계약년월(YYYYMM)의 유효 거래 목록을 가져옵니다."""
    key = (service_key or get_molit_key()).strip()
    if not key:
        raise ValueError("공공데이터포털 인증키(MOLIT_API_KEY / DATA_GO_KR_SERVICE_KEY)가 없습니다.")

    params = {
        "serviceKey": key,
        "LAWD_CD": lawd_cd,
        "DEAL_YMD": deal_ymd,
        "pageNo": "1",
        "numOfRows": str(num_of_rows),
    }

    with httpx.Client(timeout=timeout) as client:
        res = client.get(MOLIT_URL, params=params)
        res.raise_for_status()

    root = ET.fromstring(res.text)
    result_code = (root.findtext(".//resultCode") or "").strip()
    result_msg = (root.findtext(".//resultMsg") or "").strip()

    # 공공데이터 정상 코드는 보통 '00' 또는 '000'
    if result_code not in {"00", "000"}:
        raise RuntimeError(f"국토부 API 오류 [{result_code}]: {result_msg}")

    trades: list[dict] = []
    for item in root.findall(".//item"):
        # 계약해제 여부(cdealType)가 있으면 실거래 통계에서 제외
        cdeal_type = (item.findtext("cdealType") or "").strip()
        if cdeal_type:
            continue

        price_man = parse_price_man(item.findtext("dealAmount"))
        area = parse_area(item.findtext("excluUseAr"))
        apt_nm = (item.findtext("aptNm") or "").strip()
        if price_man is None or area is None or not apt_nm:
            continue

        year = (item.findtext("dealYear") or "").strip()
        month = (item.findtext("dealMonth") or "").strip().zfill(2)
        day = (item.findtext("dealDay") or "").strip().zfill(2)
        deal_date = f"{year}-{month}-{day}" if year and month and day else deal_ymd

        trades.append({
            "aptName": apt_nm,
            "dong": (item.findtext("aptDong") or "").strip(),
            "umdName": (item.findtext("umdNm") or "").strip(),
            "area": area,
            "areaBucket": round(area),  # 59.95 -> 60, 84.99 -> 85 등 면적대 묶음용
            "floor": (item.findtext("floor") or "").strip(),
            "buildYear": (item.findtext("buildYear") or "").strip(),
            "priceMan": price_man,
            "dealDate": deal_date,
            "dealingGbn": (item.findtext("dealingGbn") or "").strip(),
        })

    return trades


def analyze_drop_and_volume(
    lawd_cd: str = "26290",
    months: int = 12,
    min_samples: int = 3,
) -> list[dict]:
    """
    최근 N개월 거래를 모아 (단지명, 면적대)별로
    최고가 대비 최신가 하락률, 거래 건수, 데이터 충분 여부를 계산합니다.
    """
    ym_list = get_recent_year_months(months=months)
    all_trades: list[dict] = []

    for ym in ym_list:
        try:
            month_items = fetch_month_trades(lawd_cd=lawd_cd, deal_ymd=ym)
            all_trades.extend(month_items)
        except Exception as exc:
            print(f"[경고] {ym} 조회 실패: {exc}")

    # (단지명, 면적대) 그룹화
    grouped: dict[tuple[str, int], list[dict]] = {}
    for trade in all_trades:
        key = (trade["aptName"], trade["areaBucket"])
        grouped.setdefault(key, []).append(trade)

    results: list[dict] = []
    for (apt_name, area_bucket), items in grouped.items():
        # 계약일 기준 최신순 정렬 (YYYY-MM-DD 형식이라 문자열 정렬 가능)
        items_sorted = sorted(items, key=lambda x: x["dealDate"], reverse=True)
        latest = items_sorted[0]
        peak_price = max(x["priceMan"] for x in items_sorted)
        latest_price = latest["priceMan"]

        # 양수면 최고가 대비 하락률(%), 음수면 최고가 대비 상승(0 미만 처리 가능)
        drop_pct = round(((peak_price - latest_price) / peak_price) * 100, 2)
        sample_count = len(items_sorted)
        is_enough_data = sample_count >= min_samples

        if not is_enough_data:
            status = "자료 부족 (판단 보류)"
        elif drop_pct >= 15.0:
            status = "하락 확인 (추가 조사 필요)"
        else:
            status = "보통/변동 제한"

        results.append({
            "aptName": apt_name,
            "umdName": latest["umdName"],
            "areaBucket": area_bucket,
            "sampleCount": sample_count,
            "peakPriceMan": peak_price,
            "latestPriceMan": latest_price,
            "latestDate": latest["dealDate"],
            "dropPct": drop_pct,
            "dataSufficiency": "충분" if is_enough_data else f"부족 ({sample_count}/{min_samples}건)",
            "status": status,
        })

    # 데이터 충분한 항목 우선, 그중 하락률 높은 순 정렬
    results.sort(key=lambda x: (x["sampleCount"] < min_samples, -x["dropPct"]))
    return results


if __name__ == "__main__":
    summary = analyze_drop_and_volume(lawd_cd="26290", months=12, min_samples=3)
    print(f"총 분석 그룹 수: {len(summary)}개\n")

    for row in summary[:15]:
        print(
            f"[{row['status']}] {row['umdName']} {row['aptName']} ({row['areaBucket']}㎡대) | "
            f"최고가 {row['peakPriceMan']:,}만 -> 최근 {row['latestPriceMan']:,}만 ({row['latestDate']}) | "
            f"하락률 {row['dropPct']}% | 거래 {row['sampleCount']}건 ({row['dataSufficiency']})"
        )
