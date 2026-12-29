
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
// 온비드 공매 목록 렌더링
// =========================================================

function renderPublicAuctions(data) {
  const list = document.getElementById("publicList");
  const status = document.querySelector("#sec-public .status-panel");

  if (!list) return;

  const items = Array.isArray(data?.items) ? data.items : [];
  const totalCount = Number(data?.totalCount ?? items.length);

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
    return;
  }

  list.innerHTML = items.map((item) => `
    <article class="result-card">
      <div class="result-card-content">

        <div class="result-meta">
          ${escapeAuctionHTML(item.prptDivNm || "재산 구분 미확인")}
          ·
          ${escapeAuctionHTML(item.dspsMthodNm || "처분 방식 미확인")}
        </div>

        <h3>
          ${escapeAuctionHTML(item.onbidPbancNm || "공고명 미확인")}
        </h3>

        <p>
          공고기관:
          ${escapeAuctionHTML(item.orgNm || "기관 정보 없음")}
        </p>

        <p>
          공고번호:
          ${escapeAuctionHTML(item.pbancMngNo || "번호 없음")}
        </p>

        <p>
          입찰 방식:
          ${escapeAuctionHTML(item.bidDivNm || "정보 없음")}
        </p>

        <p>
          공고일:
          ${escapeAuctionHTML(formatAuctionDate(item.pbancYmd))}
        </p>

        <p>
          입찰 기간:
          ${escapeAuctionHTML(formatAuctionDate(item.cltrBidBgngDt))}
          ~
          ${escapeAuctionHTML(formatAuctionDate(item.cltrBidEndDt))}
        </p>

        <p>
          개찰 일시:
          ${escapeAuctionHTML(formatAuctionDate(item.cltrOpbdDt))}
        </p>

      </div>
    </article>
  `).join("");
}

// =========================================================
// 온비드 공매 조회
// =========================================================

async function loadPublicAuctions() {
  const list = document.getElementById("publicList");
  const status = document.querySelector("#sec-public .status-panel");

  if (list) {
    list.innerHTML = `
      <div class="empty-box">
        온비드 공매 공고를 불러오는 중입니다...
      </div>
    `;
  }

  if (status) {
    status.innerHTML = `
      <strong>온비드 공매 데이터 조회 중</strong>
      <p>한국자산관리공사 공공데이터를 확인하고 있습니다.</p>
    `;
  }

  try {
    const now = new Date();
    const end = new Date(now);

    end.setDate(end.getDate() + 90);

    const toDateString = (date) => {
      return (
        `${date.getFullYear()}` +
        `${String(date.getMonth() + 1).padStart(2, "0")}` +
        `${String(date.getDate()).padStart(2, "0")}`
      );
    };

    const data = await fetchPublicAuctions({
      startDate: toDateString(now),
      endDate: toDateString(end),
      pageNo: 1,
      numOfRows: 20,
    });

    renderPublicAuctions(data);

  } catch (error) {
    console.error("온비드 공매 조회 실패:", error);

    if (status) {
      status.innerHTML = `
        <strong>온비드 공매 데이터 조회 실패</strong>
        <p>${escapeAuctionHTML(error.message)}</p>
      `;
    }

    if (list) {
      list.innerHTML = `
        <div class="empty-box">
          온비드 공고를 불러오지 못했습니다.
          잠시 후 다시 시도해 주세요.
        </div>
      `;
    }
  }
}

// =========================================================
// 화면 및 기능 초기화
// =========================================================

initNavigation();

initAiWidget({
  getUserCoords: () => userCoords,
  getTransactions: () => transactionsData,
});

initAnonymousChat();
initCommunity();
initBannerSlider({ intervalMs: 4000 });

const transactionExplorer = initTransactionExplorer();

// =========================================================
// 검색 및 목록 초기화
// =========================================================

let renderAllLists = () => {};

renderAllLists = initSearchAndRecommend(
  () => transactionsData,
  () => userCoords,
  () => renderAllLists(),
  () => relativePriceAnalysis,

  async (params) => {
    const [txResult, listingResult] = await Promise.all([
      fetchProperties(params),
      fetchLiveListings(params),
    ]);

    transactionsData = Array.isArray(txResult.items)
      ? txResult.items
      : [];

    liveListingsData = listingResult.items;
    relativePriceAnalysis = txResult.relativePriceAnalysis;

    applyDataModeUI(
      txResult.isLive,
      txResult.error,
      txResult.warnings
    );

    renderRegionChart(
      getRegionTrend(transactionsData),
      txResult.isLive
    );

    renderAllLists();

    transactionExplorer.updateTransactions(transactionsData);
    mapControls?.updateProperties(liveListingsData);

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
          `좌표 확인됨 · 주소 조회 실패: ${error.message}`;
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
  const mapPromise = initKakaoMap();

  const [health, propRes, listingRes] = await Promise.all([
    fetchHealth(),
    fetchProperties(),
    fetchLiveListings()
  ]);

  transactionsData = Array.isArray(propRes.items)
    ? propRes.items
    : [];

  liveListingsData = listingRes.items;
  relativePriceAnalysis = propRes.relativePriceAnalysis;

  applyDataModeUI(
    Boolean(propRes.isLive),
    propRes.error,
    propRes.warnings
  );

  renderRegionChart(
    getRegionTrend(transactionsData),
    Boolean(propRes.isLive)
  );

  renderAllLists();

  transactionExplorer.updateTransactions(transactionsData);

  // 온비드 공매 조회는 독립적으로 처리
  loadPublicAuctions();

  const apiStatus = document.getElementById("apiStatus");

  if (apiStatus) {
    apiStatus.textContent = health?.status === "ok"
      ? "백엔드 연결됨"
      : "백엔드 연결 실패";
  }

  mapControls = await mapPromise;

  mapControls?.updateProperties(liveListingsData);

  if (userCoords) {
    mapControls?.updateUserLocation(userCoords);
  }
}

bootstrap();
