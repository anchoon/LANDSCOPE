import {
  requestAPI,
  fetchHealth,
  fetchProperties,
  fetchRegionAtCoordinates
} from "./core/api.js";

import { toggleFavorite } from "./core/storage.js";
import { initNavigation } from "./components/navigation.js";
import { initLocation } from "./features/location.js";
import { renderRegionChart, applyDataModeUI } from "./features/dashboard.js";
import { initSearchAndRecommend } from "./features/search.js";
import { initAiWidget } from "./features/ai-widget.js";
import { initAnonymousChat } from "./features/chat.js";
import { initBannerSlider } from "./components/bannerSlider.js";
import { initKakaoMap } from "./features/map.js";



let transactionsData = [];
let liveListingsData = [];
let userCoords = null;
let mapControls = null;
let relativePriceAnalysis = null;

export function isVerifiedLiveListing(item) {
  if (!item || typeof item !== "object") return false;
  if (item.isCurrentListing !== true) return false;
  if (item.isActualDeal === true || item.recordType === "transaction") return false;
  if (item.dealDate) return false;
  if (String(item.source || "").includes("실거래가 공개시스템")) return false;
  return item.listingType === "live" || item.sourceKind === "listing";
}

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

initNavigation();
initAiWidget({
  getUserCoords: () => userCoords,
  getTransactions: () => transactionsData,
});
initAnonymousChat();
initBannerSlider({ intervalMs: 4000 });

let renderAllLists = () => { };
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

    transactionsData = Array.isArray(txResult.items) ? txResult.items : [];
    liveListingsData = listingResult.items;
    relativePriceAnalysis = txResult.relativePriceAnalysis;

    applyDataModeUI(txResult.isLive, txResult.error, txResult.warnings);
    renderRegionChart(getRegionTrend(transactionsData), txResult.isLive);
    renderAllLists();
    mapControls?.updateProperties(liveListingsData);
    return txResult;
  }
);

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
      if (status) status.textContent = `좌표 확인됨 · 주소 조회 실패: ${error.message}`;
    });
});

document.addEventListener("click", (e) => {
  const favBtn = e.target.closest("[data-fav-id]");
  if (!favBtn) return;
  toggleFavorite(favBtn.dataset.favId);
  renderAllLists();
});
async function bootstrap() {
  const mapPromise = initKakaoMap();

  const [health, propRes, listingRes] = await Promise.all([
    fetchHealth(),
    fetchProperties(),
    fetchLiveListings()
  ]);

  transactionsData = Array.isArray(propRes.items) ? propRes.items : [];
  liveListingsData = listingRes.items;
  relativePriceAnalysis = propRes.relativePriceAnalysis;

  applyDataModeUI(Boolean(propRes.isLive), propRes.error, propRes.warnings);
  renderRegionChart(getRegionTrend(transactionsData), Boolean(propRes.isLive));
  renderAllLists();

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

function getRegionTrend(items) {
  const counts = new Map();
  items.forEach((item) => {
    if (!item.district || item.cancelled) return;
    counts.set(item.district, (counts.get(item.district) || 0) + 1);
  });
  return [...counts.entries()]
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 6);
}

bootstrap();
