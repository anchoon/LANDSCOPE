import httpx
from urllib.parse import unquote
ONBID_PBANC_LIST_URL = (
    "https://apis.data.go.kr/B010003/"
    "OnbidPbancListSrvc2/getPbancList2"
)


async def fetch_onbid_pbanc_list(
    service_key: str,
    opbd_dt_start: str,
    opbd_dt_end: str,
    page_no: int = 1,
    num_of_rows: int = 20,
    cltr_type_cd: str = "0001",
    prpt_div_cd: str = "0007,0010,0005",
    bid_div_cd: str | None = None,
    dsps_mthod_cd: str | None = None,
) -> dict:

    params = {
        "serviceKey": unquote(service_key),
        "pageNo": page_no,
        "numOfRows": num_of_rows,
        "resultType": "json",
        "cltrTypeCd": cltr_type_cd,
        "prptDivCd": prpt_div_cd,
        "opbdDtStart": opbd_dt_start,
        "opbdDtEnd": opbd_dt_end,
    }

    if bid_div_cd:
        params["bidDivCd"] = bid_div_cd

    if dsps_mthod_cd:
        params["dspsMthodCd"] = dsps_mthod_cd

    async with httpx.AsyncClient(
        timeout=httpx.Timeout(30.0, connect=10.0)
    ) as client:
        response = await client.get(
            ONBID_PBANC_LIST_URL,
            params=params,
        )
        response.raise_for_status()

    try:
        data = response.json()
    except ValueError as error:
        raise RuntimeError(
            "온비드 API 응답이 JSON 형식이 아닙니다."
        ) from error

    if not isinstance(data, dict):
        raise RuntimeError("온비드 API 응답 구조가 올바르지 않습니다.")

    response_data = data.get("response", data)
    header = response_data.get("header", {})

    result_code = str(header.get("resultCode", ""))

    if result_code and result_code not in ("00", "0000"):
        message = header.get("resultMsg", "알 수 없는 API 오류")
        raise RuntimeError(
            f"온비드 API 오류 ({result_code}): {message}"
        )

    body = response_data.get("body", {})
    items_container = body.get("items", {})

    if isinstance(items_container, dict):
        rows = items_container.get("item", [])
    elif isinstance(items_container, list):
        rows = items_container
    else:
        rows = []

    if isinstance(rows, dict):
        rows = [rows]

    if not isinstance(rows, list):
        rows = []

    return {
        "items": rows,
        "totalCount": body.get("totalCount", len(rows)),
        "pageNo": body.get("pageNo", page_no),
        "numOfRows": body.get("numOfRows", num_of_rows),
    }
