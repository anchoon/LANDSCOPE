import { fetchProperties, fetchRegionTrend } from "./api.js";
import { toggleFavorite } from "./storage.js";
import { initNavigation } from "./navigation.js";
import { initLocation } from "./location.js";
import { renderRegionChart, applyDataModeUI } from "./dashboard.js";
import { initSearchAndRecommend } from "./search.js";
import { initAiWidget } from "./ai-widget.js";
import { initBannerSlider } from "./bannerSlider.js";

// 기존 초기화 코드들과 함께 실행

let propertiesData = [];
let userCoords = null;

initNavigation();
initAiWidget();
initBannerSlider({ intervalMs: 4000 });

const renderAllLists = initSearchAndRecommend(
  () => propertiesData,
  () => userCoords,
  () => renderAllLists()
);

initLocation((coords) => {
  userCoords = coords;
  renderAllLists();
});

document.addEventListener("click", (e) => {
  const favBtn = e.target.closest("[data-fav-id]");
  if (!favBtn) return;
  toggleFavorite(favBtn.dataset.favId);
  renderAllLists();
});

async function bootstrap() {
  const [propRes, trendRes] = await Promise.all([
    fetchProperties(),
    fetchRegionTrend()
  ]);

  propertiesData = propRes.items || [];
  applyDataModeUI(Boolean(propRes.isLive));
  renderRegionChart(trendRes.items || [], Boolean(trendRes.isLive));
  renderAllLists();
}

bootstrap();
