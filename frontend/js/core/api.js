
let propertiesRequestCount = 0;

// 로컬 프론트엔드(5500)에서는 백엔드(8000)로 요청합니다.
// 백엔드와 프론트엔드가 같은 서버에서 실행되면 현재 주소를 사용합니다.
const API_BASE_URL =
    ["127.0.0.1", "localhost"].includes(window.location.hostname) &&
        window.location.port === "5500"
        ? "http://127.0.0.1:8000"
        : "";

// 공통 API 요청 함수
export async function requestAPI(url, options = {}) {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 30000);

    try {
        const response = await fetch(`${API_BASE_URL}${url}`, {
            ...options,
            signal: controller.signal,
        });

        const data = await response.json().catch(() => ({}));

        if (!response.ok) {
            const detail = Array.isArray(data.detail)
                ? data.detail.map((issue) => issue.msg).filter(Boolean).join(", ")
                : data.detail;

            throw new Error(detail || `API 요청 실패: ${response.status}`);
        }

        return data;
    } catch (error) {
        if (error.name === "AbortError") {
            throw new Error(`API 요청 시간 초과 (30초): ${url}`);
        }

        throw error;
    } finally {
        clearTimeout(timeoutId);
    }
}

// 숫자 데이터 안전하게 변환
function toNumber(value) {
    if (value === null || value === undefined || value === "") {
        return 0;
    }

    const parsed = Number(String(value).replace(/,/g, ""));
    return Number.isFinite(parsed) ? parsed : 0;
}

// 좌표는 실제 값이 없으면 null 유지
function normalizeCoordinate(value) {
    if (value === null || value === undefined || value === "") {
        return null;
    }

    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
}

// 실거래가 데이터를 프론트엔드 형식으로 변환
function normalizeProperty(item, regionLabel) {
    const original = item.original || {};

    return {
        id: String(item.id ?? ""),
        name: item.name || original.aptNm || "단지명 미확인",
        region: regionLabel,
        district: item.dong || item.region || original.umdNm || "",
        type: item.propertyType || "아파트",
        dealType: item.dealType || "",

        // 가격 정보
        priceMan: toNumber(item.priceMan),
        depositMan: toNumber(item.depositMan ?? original.deposit),
        monthlyRentMan: toNumber(item.monthlyRentMan ?? original.monthlyRent),

        // 면적 및 건물 정보
        // 면적 및 건물 정보
        area: toNumber(item.area ?? original.excluUseAr),
        floor: toNumber(item.floor ?? original.floor),
        buildYear: toNumber(item.buildYear ?? item.builtYear ?? original.buildYear),

        // 아파트 동 정보
        aptDong: item.aptDong || original.aptDong || "",

        // 주소 정보
        address: item.address || "",
        roadAddress: item.roadAddress || original.roadAddress || original.roadnm || "",
        jibun: item.jibun || original.jibun || "",
        aptSeq: original.aptSeq || "",

        // 원본 주소 구성 정보
        roadnmbonbun: original.roadnmbonbun || "",
        roadnmbubun: original.roadnmbubun || "",
        roadnm: original.roadnm || "",
        umdNm: original.umdNm || "",

        // 좌표 정보
        // 실제 좌표가 확보되기 전까지 null 유지
        lat: normalizeCoordinate(item.lat),
        lng: normalizeCoordinate(item.lng),

        // 거래 정보
        dealDate: item.dealDate || "",
        cancelled: Boolean(item.cancelled),
        cancelDate: item.cancelDate || "",
        legalDongCode: item.legalDongCode || "",

        // 데이터 구분
        dataType: item.dataType || "actual_transaction",
        isCurrentListing: Boolean(item.isCurrentListing),

        // 출처
        source: item.source || "국토교통부 실거래가 공개시스템",

        // 원본 데이터 보존
        original: original,
    };
}

// 실거래가 조회
export async function fetchProperties({
    lawdCd = "26350",
    dealYm = "",
    dealType = "all",
    regionLabel = "부산 해운대구",
} = {}) {
    propertiesRequestCount++;

    console.count("[API 진단] fetchProperties 호출 횟수");

    try {
        const params = new URLSearchParams({
            lawd_cd: lawdCd,
            deal_type: dealType,
        });

        if (dealYm) {
            params.set("deal_ym", dealYm);
        }

        const data = await requestAPI(
            `/api/properties?${params.toString()}`
        );

        return {
            isLive: Boolean(data.isLive),

            items: Array.isArray(data.items)
                ? data.items.map((item) =>
                    normalizeProperty(item, regionLabel)
                )
                : [],

            error: data.error || "",
            partial: Boolean(data.partial),
            warnings: Array.isArray(data.warnings)
                ? data.warnings
                : [],

            dealYm: data.dealYm || dealYm,
            fetchedAt: data.fetchedAt || "",
            source: data.source || "국토교통부 실거래가 공개시스템",

            relativePriceAnalysis:
                data.relativePriceAnalysis || null,

            trainingDataStore:
                data.trainingDataStore || null,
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

        return {
            kakaoMapJsKey: "",
        };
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
        headers: {
            "Content-Type": "application/json",
        },
        body: JSON.stringify({
            prompt,
            ...context,
        }),
    });
}

// 온비드 공매 공고 조회
export async function fetchPublicAuctions({
    startDate,
    endDate,
    pageNo = 1,
    numOfRows = 10,
} = {}) {
    const params = new URLSearchParams({
        opbd_dt_start: startDate,
        opbd_dt_end: endDate,
        page_no: String(pageNo),
        num_of_rows: String(numOfRows),
    });

    return requestAPI(
        `/api/public-auctions?${params.toString()}`,
        {
            cache: "no-store",
        }
    );
}
