
import {
  requestAPI,
  fetchHealth,
  fetchProperties,
  fetchRegionAtCoordinates,
  fetchPublicAuctions
} from "./core/api.js";

import { toggleFavorite } from "./core/storage.js";
import { initNavigation } from "./components/navigation.js";
import { initLocation } from "./features/location.js";
import {
  renderRegionChart,
  applyDataModeUI
} from "./features/dashboard.js";
import { initSearchAndRecommend } from "./features/search.js";
import { initAiWidget } from "./features/ai-widget.js";
import { initAnonymousChat } from "./features/chat.js";
import { initCommunity } from "./features/community.js";
import { initBannerSlider } from "./components/bannerSlider.js";
import { initKakaoMap } from "./features/map.js";
import { initTransactionExplorer } from "./features/transaction-explorer.js";

// =========================================================
// 전역 데이터
// =========================================================

let transactionsData = [];
let liveListingsData = [];
let userCoords = null;
let mapControls = null;
let relativePriceAnalysis = null;

// 최신 데이터 요청 구분 번호
let dataRequestId = 0;

// 거래 탐색기는 실제 데이터가 준비된 뒤 초기화
let transactionExplorer = null;
// =========================================================
// 온비드 공매 페이지 상태
// =========================================================

let publicAuctionDateRange = null;
let publicAuctionRequestId = 0;
const PUBLIC_AUCTION_PAGE_SIZE = 10;
// =========================================================
// 거래 탐색기 안전 초기화 및 갱신
// =========================================================

function updateTransactionExplorer(items) {
  if (!transactionExplorer) {
    transactionExplorer = initTransactionExplorer();
  }

  transactionExplorer.updateTransactions(
    Array.isArray(items) ? items : []
  );
}

// =========================================================
// 실매물 검증
// =========================================================

export function isVerifiedLiveListing(item) {
  if (!item || typeof item !== "object") return false;
  if (item.isCurrentListing !== true) return false;
  if (item.isActualDeal === true || item.recordType === "transaction") return false;
  if (item.dealDate) return false;
  if (String(item.source || "").includes("실거래가 공개시스템")) return false;

  return item.listingType === "live" || item.sourceKind === "listing";
}

// =========================================================
// 실매물 조회
// =========================================================

async function fetchLiveListings(params = {}) {
  const qs = new URLSearchParams({
    lawd_cd: params.lawdCd || "26350",
    deal_type: params.dealType || "all",
  });

  try {
    const data = await requestAPI(
      `/api/listings?${qs.toString()}`,
      { cache: "no-store" }
    );

    const raw = Array.isArray(data?.items) ? data.items : [];

    return {
      ...data,
      items: raw.filter(isVerifiedLiveListing)
    };

  } catch (error) {
    console.warn("실매물 API 요청 실패:", error);
    return { items: [] };
  }
}


// =========================================================
// 공매 데이터 HTML 안전 처리
// =========================================================

function escapeAuctionHTML(value) {
  return String(value ?? "").replace(/[&<>"']/g, (char) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#039;"
  })[char]);
}

// =========================================================
// 공매 날짜 표시
// =========================================================

function formatAuctionDate(value) {
  const text = String(value ?? "");

  if (/^\d{12}$/.test(text)) {
    return `${text.slice(0, 4)}.${text.slice(4, 6)}.${text.slice(6, 8)} ${text.slice(8, 10)}:${text.slice(10, 12)}`;
  }

  if (/^\d{8}$/.test(text)) {
    return `${text.slice(0, 4)}.${text.slice(4, 6)}.${text.slice(6, 8)}`;
  }

  return text || "정보 없음";
}

// =========================================================
// 온비드 공매 목록 및 페이지네이션
// =========================================================

function renderPublicAuctions(data) {
  const list = document.getElementById("publicList");
  const status = document.querySelector("#sec-public .status-panel");

  if (!list) return;

  const items = Array.isArray(data?.items) ? data.items : [];
  const totalCount = Number(data?.totalCount ?? items.length);
  const pageNo = Number(data?.pageNo || 1);
  const pageSize = Number(data?.numOfRows || PUBLIC_AUCTION_PAGE_SIZE);
  const totalPages = Math.ceil(totalCount / pageSize);

  if (status) {
    status.innerHTML = `
      <strong>한국자산관리공사 온비드 공매 공고</strong>
      <p>
        전체 조회 결과 ${totalCount.toLocaleString("ko-KR")}건 중
        현재 ${items.length}건을 표시하고 있습니다.
        공고 목록이며 개별 물건의 현재 입찰 가능 여부와는 다를 수 있습니다.
      </p>
    `;
  }

  if (items.length === 0) {
    list.innerHTML = `
      <div class="empty-box">
        조회 기간에 해당하는 공매 공고가 없습니다.
      </div>
    `;
    document.getElementById("auctionPagination")?.remove();
    return;
  }

  // 공매 카드 출력
  list.innerHTML = items.map((item) => `
    <article class="result-card auction-card">
      <div class="result-card-content">

        <div class="auction-card-top">
          <span class="auction-category">
            ${escapeAuctionHTML(item.prptDivNm || "재산 구분 미확인")}
          </span>
          <span class="auction-method">
            ${escapeAuctionHTML(item.dspsMthodNm || "처분 방식 미확인")}
          </span>
        </div>

        <h3 class="auction-title">
          ${escapeAuctionHTML(item.onbidPbancNm || "공고명 미확인")}
        </h3>

        <div class="auction-info-grid">

          <div class="auction-info-item">
            <span>공고기관</span>
            <strong>${escapeAuctionHTML(item.orgNm || "기관 정보 없음")}</strong>
          </div>

          <div class="auction-info-item">
            <span>공고번호</span>
            <strong>${escapeAuctionHTML(item.pbancMngNo || "번호 없음")}</strong>
          </div>

          <div class="auction-info-item">
            <span>입찰 방식</span>
            <strong>${escapeAuctionHTML(item.bidDivNm || "정보 없음")}</strong>
          </div>

          <div class="auction-info-item">
            <span>공고일</span>
            <strong>${escapeAuctionHTML(formatAuctionDate(item.pbancYmd))}</strong>
          </div>

          <div class="auction-info-item auction-period">
            <span>입찰 기간</span>
            <strong>
              ${escapeAuctionHTML(formatAuctionDate(item.cltrBidBgngDt))}
              <span class="auction-period-separator">~</span>
              ${escapeAuctionHTML(formatAuctionDate(item.cltrBidEndDt))}
            </strong>
          </div>

          <div class="auction-info-item">
            <span>개찰 일시</span>
            <strong>${escapeAuctionHTML(formatAuctionDate(item.cltrOpbdDt))}</strong>
          </div>

        </div>
      </div>
    </article>
  `).join("");

  // 기존 페이지네이션 제거
  document.getElementById("auctionPagination")?.remove();

  if (totalPages <= 1) return;

  // 페이지네이션 생성
  const pagination = document.createElement("div");
  pagination.id = "auctionPagination";
  pagination.className = "auction-pagination";

  pagination.innerHTML = `
    <button
      type="button"
      class="auction-page-button"
      data-page="${pageNo - 1}"
      ${pageNo <= 1 ? "disabled" : ""}
    >
      이전
    </button>

    <span class="auction-page-current">
      ${pageNo.toLocaleString("ko-KR")}
      <span>/</span>
      ${totalPages.toLocaleString("ko-KR")}
    </span>

    <button
      type="button"
      class="auction-page-button"
      data-page="${pageNo + 1}"
      ${pageNo >= totalPages ? "disabled" : ""}
    >
      다음
    </button>
  `;

  list.insertAdjacentElement("afterend", pagination);

  pagination.querySelectorAll("[data-page]").forEach((button) => {
    button.addEventListener("click", () => {
      const nextPage = Number(button.dataset.page);

      if (nextPage >= 1 && nextPage <= totalPages) {
        loadPublicAuctions(nextPage);

        document.getElementById("sec-public")?.scrollIntoView({
          behavior: "smooth",
          block: "start",
        });
      }
    });
  });
}

// =========================================================
// 온비드 공매 데이터 조회
// =========================================================

async function loadPublicAuctions(pageNo = 1) {
  const list = document.getElementById("publicList");
  const status = document.querySelector("#sec-public .status-panel");

  if (!list) return;

  const requestId = ++publicAuctionRequestId;

  if (!publicAuctionDateRange) {
    const now = new Date();
    const end = new Date(now);

    end.setDate(end.getDate() + 90);

    const toDateString = (date) =>
      `${date.getFullYear()}` +
      `${String(date.getMonth() + 1).padStart(2, "0")}` +
      `${String(date.getDate()).padStart(2, "0")}`;

    publicAuctionDateRange = {
      startDate: toDateString(now),
      endDate: toDateString(end),
    };
  }

  if (status) {
    status.innerHTML = `
      <strong>온비드 공매 데이터 조회 중</strong>
      <p>${pageNo}페이지 공고를 불러오고 있습니다.</p>
    `;
  }

  try {
    const data = await fetchPublicAuctions({
      ...publicAuctionDateRange,
      pageNo,
      numOfRows: PUBLIC_AUCTION_PAGE_SIZE,
    });

    if (requestId !== publicAuctionRequestId) return;

    renderPublicAuctions(data);

  } catch (error) {
    if (requestId !== publicAuctionRequestId) return;

    console.error("온비드 공매 조회 실패:", error);

    if (status) {
      status.innerHTML = `
        <strong>온비드 공매 조회 실패</strong>
        <p>${escapeAuctionHTML(error.message)}</p>
      `;
    }

    list.innerHTML = `
      <div class="empty-box">
        온비드 공고를 불러오지 못했습니다.
        잠시 후 다시 시도해 주세요.
      </div>
    `;

    document.getElementById("auctionPagination")?.remove();
  }
}

initNavigation();

initAiWidget({
  getUserCoords: () => userCoords,
  getTransactions: () => transactionsData,
});

initAnonymousChat();
initCommunity();
initBannerSlider({ intervalMs: 4000 });

// =========================================================
// 검색 및 목록 초기화
// =========================================================

let renderAllLists = () => { };

renderAllLists = initSearchAndRecommend(
  () => transactionsData,
  () => userCoords,
  () => renderAllLists(),
  () => relativePriceAnalysis,

  async (params) => {
    // 새 검색 요청 번호 발급
    const requestId = ++dataRequestId;

    const [txResult, listingResult] = await Promise.all([
      fetchProperties(params),
      fetchLiveListings(params),
    ]);

    // 더 최신 요청이 시작되었다면 이전 결과 무시
    if (requestId !== dataRequestId) {
      console.log("[진단] 오래된 검색 결과 무시");
      return txResult;
    }

    // 거래 API 실패 시 기존 데이터 보존
    const searchRequestFailed =
      Boolean(txResult?.error) &&
      (!Array.isArray(txResult?.items) || txResult.items.length === 0);

    if (!searchRequestFailed) {
      transactionsData = Array.isArray(txResult?.items)
        ? txResult.items
        : [];

      relativePriceAnalysis =
        txResult.relativePriceAnalysis ?? null;
    } else {
      console.warn(
        "[데이터 보호] 검색 API 실패 - 기존 거래 데이터 유지:",
        txResult.error
      );
    }

    liveListingsData = Array.isArray(listingResult?.items)
      ? listingResult.items
      : [];

    applyDataModeUI(
      Boolean(txResult.isLive),
      txResult.error,
      txResult.warnings
    );

    renderRegionChart(
      getRegionTrend(transactionsData),
      Boolean(txResult.isLive)
    );

    renderAllLists();

    console.log("[검색] 군집 전달:", transactionsData.length);

    // 거래 탐색기는 데이터 준비 후 초기화
    updateTransactionExplorer(transactionsData);

    mapControls?.updateProperties(liveListingsData);
    mapControls?.updateTransactions(transactionsData);

    return txResult;
  }
);

// =========================================================
// GPS 위치 초기화
// =========================================================

initLocation((coords) => {
  userCoords = coords;

  renderAllLists();
  mapControls?.updateUserLocation(coords);

  fetchRegionAtCoordinates(coords)
    .then((data) => {
      const region = data.documents?.[0];
      const status = document.getElementById("gpsStatus");

      if (region && status) {
        status.textContent = [
          region.region_1depth_name,
          region.region_2depth_name,
          region.region_3depth_name,
        ].filter(Boolean).join(" ");
      }
    })
    .catch((error) => {
      console.error("현재 위치 주소 조회 실패:", error);

      const status = document.getElementById("gpsStatus");

      if (status) {
        status.textContent =
          `좌표 확인됨 · 주소 조회 실패: ${error.message} `;
      }
    });
});

// =========================================================
// 관심 물건 이벤트
// =========================================================

document.addEventListener("click", (e) => {
  const favBtn = e.target.closest("[data-fav-id]");

  if (!favBtn) return;

  toggleFavorite(favBtn.dataset.favId);
  renderAllLists();
});

// =========================================================
// 지역별 거래 통계
// =========================================================

function getRegionTrend(items) {
  const counts = new Map();

  items.forEach((item) => {
    if (!item.district || item.cancelled) return;

    counts.set(
      item.district,
      (counts.get(item.district) || 0) + 1
    );
  });

  return [...counts.entries()]
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 6);
}

// =========================================================
// 메인 부트스트랩
// =========================================================

async function bootstrap() {
  // 최초 로딩 요청 번호 발급
  const requestId = ++dataRequestId;

  console.log("[진단] bootstrap 시작");

  const mapPromise = initKakaoMap();

  const healthPromise = fetchHealth();

  const propertiesPromise = fetchProperties();

  const listingsPromise = fetchLiveListings();

  const [health, propRes, listingRes] = await Promise.all([
    healthPromise,
    propertiesPromise,
    listingsPromise
  ]);

  console.log("[진단] 최초 API 응답 완료");
  console.log("[진단] 거래 데이터:", propRes?.items?.length);
  console.log("[진단] 상태 API:", health?.status);
  console.log("[진단] 실매물 데이터:", listingRes?.items?.length);

  // 최초 로딩 이후 더 최신 검색이 시작되지 않았을 때만 반영
  if (requestId === dataRequestId) {
    // 거래 API 실패 시 기존 거래 데이터 보존
    const propertiesRequestFailed =
      Boolean(propRes?.error) &&
      (!Array.isArray(propRes?.items) || propRes.items.length === 0);

    if (!propertiesRequestFailed) {
      transactionsData = Array.isArray(propRes?.items)
        ? propRes.items
        : [];

      relativePriceAnalysis =
        propRes?.relativePriceAnalysis ?? null;

    } else {
      console.warn(
        "[데이터 보호] 거래 API 실패 - 기존 데이터 유지:",
        propRes.error
      );
    }

    liveListingsData = Array.isArray(listingRes?.items)
      ? listingRes.items
      : [];

    applyDataModeUI(
      Boolean(propRes?.isLive),
      propRes?.error || "",
      propRes?.warnings || []
    );

    renderRegionChart(
      getRegionTrend(transactionsData),
      Boolean(propRes?.isLive)
    );

    renderAllLists();

    // 데이터가 준비된 다음 거래 탐색기를 초기화하고 한 번에 반영
    updateTransactionExplorer(transactionsData);

    // 연결 상태도 최신 요청일 때만 갱신
    const apiStatus = document.getElementById("apiStatus");

    if (apiStatus) {
      apiStatus.textContent = health?.status === "ok"
        ? "백엔드 연결됨"
        : "백엔드 연결 실패";
    }

    console.log(
      "[부트스트랩] 화면 반영 완료:",
      transactionsData.length
    );

  } else {
    console.log("[진단] 오래된 최초 로딩 결과 무시");
  }

  // 온비드 공매 조회는 독립적으로 처리
  loadPublicAuctions();

  // 지도 초기화는 데이터 요청 순번과 독립적으로 진행
  mapControls = await mapPromise;

  // 최신 전역 데이터만 지도에 전달
  mapControls?.updateProperties(liveListingsData);
  mapControls?.updateTransactions(transactionsData);

  if (userCoords) {
    mapControls?.updateUserLocation(userCoords);
  }
}

// =========================================================
// 앱 시작
// =========================================================

bootstrap();

