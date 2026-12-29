
// 로컬 프론트엔드(5500)에서는 백엔드(8000)로 요청합니다.
// 백엔드와 프론트엔드가 같은 서버에서 실행되면 현재 주소를 사용합니다.
const API_BASE_URL =
    ["127.0.0.1", "localhost"].includes(window.location.hostname) &&
    window.location.port === "5500"
        ? "http://127.0.0.1:8000"
        : "";

// 공통 API 요청 함수
export async function requestAPI(url, options = {}) {
    const response = await fetch(`${API_BASE_URL}${url}`, options);
    const data = await response.json().catch(() => ({}));

    if (!response.ok) {
        const detail = Array.isArray(data.detail)
            ? data.detail.map((issue) => issue.msg).filter(Boolean).join(", ")
            : data.detail;

        throw new Error(detail || `API 요청 실패: ${response.status}`);
    }

    return data;
}

// 실거래가 데이터를 프론트엔드 형식으로 변환
function normalizeProperty(item, regionLabel) {
    return {
        id: String(item.id),
        name: item.name || "단지명 미확인",
        region: regionLabel,
        district: item.dong || item.region || "",
        type: item.propertyType || "아파트",
        dealType: item.dealType || "",
        priceMan: Number(item.priceMan) || 0,
        monthlyRentMan: Number(item.monthlyRentMan) || 0,
        area: Number(item.area) || 0,
        floor: Number(item.floor) || 0,
        builtYear: Number(item.buildYear) || 0,
        lat: null,
        lng: null,
        dealDate: item.dealDate || "",
        cancelled: Boolean(item.cancelled),
        cancelDate: item.cancelDate || "",
        legalDongCode: item.legalDongCode || "",
        dataType: item.dataType || "actual_transaction",
        isCurrentListing: Boolean(item.isCurrentListing),
        source: item.source || "국토교통부 실거래가 공개시스템",
    };
}

// 실거래가 조회
export async function fetchProperties({
    lawdCd = "26350",
    dealYm = "",
    dealType = "all",
    regionLabel = "부산 해운대구",
} = {}) {
    try {
        const params = new URLSearchParams({
            lawd_cd: lawdCd,
            deal_type: dealType,
        });

        if (dealYm) params.set("deal_ym", dealYm);

        const data = await requestAPI(
            `/api/properties?${params.toString()}`
        );

        return {
            isLive: Boolean(data.isLive),
            items: Array.isArray(data.items)
                ? data.items.map((item) => normalizeProperty(item, regionLabel))
                : [],
            error: data.error || "",
            partial: Boolean(data.partial),
            warnings: Array.isArray(data.warnings) ? data.warnings : [],
            dealYm: data.dealYm || dealYm,
            fetchedAt: data.fetchedAt || "",
            source: data.source || "국토교통부 실거래가 공개시스템",
            relativePriceAnalysis: data.relativePriceAnalysis || null,
            trainingDataStore: data.trainingDataStore || null,
        };
    } catch (error) {
        console.error("매물 데이터 조회 실패:", error);

        return {
            isLive: false,
            items: [],
            error: error.message,
            relativePriceAnalysis: {
                available: false,
                reason: `실거래 API 조회 실패: ${error.message}`,
                items: [],
            },
            trainingDataStore: null,
        };
    }
}

// 백엔드 상태 확인
export async function fetchHealth() {
    try {
        return await requestAPI("/api/health");
    } catch (error) {
        console.error("서버 상태 확인 실패:", error);
        return null;
    }
}

// 환경설정 조회
export async function fetchConfig() {
    try {
        return await requestAPI("/api/config");
    } catch (error) {
        console.error("환경설정 조회 실패:", error);
        return { kakaoMapJsKey: "" };
    }
}

// 좌표를 행정구역으로 변환
export async function fetchRegionAtCoordinates({ lat, lng }) {
    const params = new URLSearchParams({
        x: String(lng),
        y: String(lat),
    });

    return requestAPI(
        `/api/kakao/coord2region?${params.toString()}`
    );
}

// Ollama AI 질문
export async function askAI(prompt, context = {}) {
    return requestAPI("/api/ai/ask", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prompt, ...context }),
    });
}
// 온비드 공매 공고 조회
export async function fetchPublicAuctions({
    startDate,
    endDate,
    pageNo = 1,
    numOfRows = 20,
} = {}) {
    const params = new URLSearchParams({
        opbd_dt_start: startDate,
        opbd_dt_end: endDate,
        page_no: String(pageNo),
        num_of_rows: String(numOfRows),
    });

    return requestAPI(
        `/api/public-auctions?${params.toString()}`,
        { cache: "no-store" }
    );
}