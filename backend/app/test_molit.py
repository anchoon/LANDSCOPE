import os
import xml.etree.ElementTree as ET
from dotenv import load_dotenv
import httpx

load_dotenv()

SERVICE_KEY = (
    os.getenv("MOLIT_API_KEY")
    or os.getenv("DATA_GO_KR_SERVICE_KEY")
    or ""
).strip()

# 방금 확인하신 상세 자료(Dev) 최종 주소
MOLIT_URL = "https://apis.data.go.kr/1613000/RTMSDataSvcAptTradeDev/getRTMSDataSvcAptTradeDev"


def fetch_apt_trades(lawd_cd: str = "26290", deal_ymd: str = "202611"):
    if not SERVICE_KEY:
        print("오류: .env에서 인증키를 읽지 못했습니다.")
        return

    params = {
        "serviceKey": SERVICE_KEY,
        "LAWD_CD": lawd_cd,   # 26290 = 부산 남구
        "DEAL_YMD": deal_ymd, # YYYYMM
        "pageNo": "1",
        "numOfRows": "10",
    }

    try:
        with httpx.Client(timeout=15.0) as client:
            res = client.get(MOLIT_URL, params=params)
            print("HTTP 상태코드:", res.status_code)

            root = ET.fromstring(res.text)
            result_code = root.findtext(".//resultCode")
            result_msg = root.findtext(".//resultMsg")
            print(f"응답 코드: {result_code} / 메시지: {result_msg}")

            items = root.findall(".//item")
            print(f"조회된 거래 건수: {len(items)}건\n")

            for item in items[:5]:
                apt_nm = item.findtext("aptNm", "").strip()
                price = item.findtext("dealAmount", "").strip()
                area = item.findtext("excluUseAr", "").strip()
                floor = item.findtext("floor", "").strip()
                year = item.findtext("dealYear", "").strip()
                month = item.findtext("dealMonth", "").strip()
                day = item.findtext("dealDay", "").strip()
                print(f"- {apt_nm} | {area}㎡ | {floor}층 | {price}만원 | {year}-{month}-{day}")

    except ET.ParseError:
        print("XML 파싱 실패. 원본 응답 일부:")
        print(res.text[:500])
    except Exception as exc:
        print("요청 실패:", exc)


if __name__ == "__main__":
    fetch_apt_trades(lawd_cd="26290", deal_ymd="202611")
