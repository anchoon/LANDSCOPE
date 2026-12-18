
/*
==================================================
LANDSCOPE API
백엔드 FastAPI와 통신하는 데이터 관리 모듈
==================================================

역할
1. 매물 데이터 가져오기
2. 지역 통계 데이터 가져오기
3. API 오류 처리
4. 데이터 응답 형식 통일

백엔드 주소
http://127.0.0.1:8000

현재는 상대 경로(/api/...)를 사용하므로
로컬 및 배포 환경에서 동일하게 사용할 수 있습니다.
*/


// ================================================
// 1. 공통 API 요청 함수
// ================================================

async function requestAPI(url) {
    try {
        const response = await fetch(url);

        // HTTP 응답 오류 확인
        if (!response.ok) {
            throw new Error(`HTTP 오류: ${response.status}`);
        }

        // JSON 데이터 변환
        return await response.json();

    } catch (error) {
        console.error("API 요청 실패:", error);

        throw error;
    }
}


// ================================================
// 2. 매물 데이터 가져오기
// ================================================

export async function fetchProperties() {

    try {
        const data = await requestAPI("/api/properties");

        return {
            isLive: data.isLive ?? false,
            items: Array.isArray(data.items) ? data.items : []
        };

    } catch (error) {

        console.warn("매물 데이터 로딩 실패:", error);

        return {
            isLive: false,
            items: []
        };
    }
}


// ================================================
// 3. 지역 통계 데이터 가져오기
// ================================================

export async function fetchRegionTrend() {

    try {
        const data = await requestAPI("/api/region-trend");

        return {
            isLive: data.isLive ?? false,
            items: Array.isArray(data.items) ? data.items : []
        };

    } catch (error) {

        console.warn("지역 통계 데이터 로딩 실패:", error);

        return {
            isLive: false,
            items: []
        };
    }
}


// ================================================
// 4. 서버 상태 확인
// ================================================

export async function fetchHealth() {

    try {
        const data = await requestAPI("/api/health");

        return {
            isConnected: data.status === "ok",
            service: data.service
        };

    } catch (error) {

        console.warn("서버 연결 확인 실패:", error);

        return {
            isConnected: false,
            service: null
        };
    }
}
