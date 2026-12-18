import { formatManWon, calcDistanceKm, escapeHTML } from "./utils.js";
import { getFavorites } from "./storage.js";

const WEIGHTS_BY_AGE = {
  "2030": { price: 0.4, location: 0.35, age: 0.25 },
  "4050": { price: 0.3, location: 0.3, age: 0.4 },
  "60plus": { price: 0.35, location: 0.4, age: 0.25 }
};

function calculateObjectiveScore(item, minPrice, maxPrice, ageGroup) {
  const w = WEIGHTS_BY_AGE[ageGroup] || WEIGHTS_BY_AGE["2030"];

  const inBudget = item.priceMan >= minPrice && item.priceMan <= maxPrice ? 70 : 35;
  const discountRatio = item.marketAvgMan
    ? Math.max(0, Math.min(30, Math.round(((item.marketAvgMan - item.priceMan) / item.marketAvgMan) * 150)))
    : 15;
  const priceScore = Math.min(100, inBudget + discountRatio);

  const locationScore = Math.max(20, Math.min(100, 100 - (item.subwayMin - 2) * 8));

  const currentYear = new Date().getFullYear();
  const age = Math.max(0, currentYear - item.builtYear);
  const ageScore = Math.max(25, Math.min(100, 100 - age * 2.5));

  const total = Math.round(
    priceScore * w.price + locationScore * w.location + ageScore * w.age
  );

  return {
    total,
    reason: `역 도보 ${item.subwayMin}분 · 시세 대비 ${
      item.priceMan < item.marketAvgMan ? "저렴" : "보통"
    } · ${item.builtYear}년 준공`
  };
}

export function renderPropertyRow(item, favorites, userCoords, scoreInfo = null) {
  const isFav = favorites.includes(item.id);
  const distText = userCoords
    ? ` · 내 위치에서 ${calcDistanceKm(userCoords.lat, userCoords.lng, item.lat, item.lng).toFixed(1)}km`
    : "";

  const scoreBadge = scoreInfo
    ? `<span class="score-pill">${scoreInfo.total}점</span>`
    : "";

  const extraMeta = scoreInfo
    ? `<div class="item-meta">${escapeHTML(scoreInfo.reason)}</div>`
    : "";

  return `
    <article class="item-row">
      <div>
        <div class="item-title">${escapeHTML(item.name)}${scoreBadge}</div>
        <div class="item-meta">${escapeHTML(item.region)} ${escapeHTML(item.district)} · ${escapeHTML(item.type)} · ${escapeHTML(item.dealType)}${distText}</div>
        ${extraMeta}
      </div>
      <div class="item-right">
        <span class="item-price">${formatManWon(item.priceMan)}</span>
        <button type="button" class="fav-btn ${isFav ? "active" : ""}" data-fav-id="${escapeHTML(item.id)}">
          ${isFav ? "관심 저장됨" : "관심 저장"}
        </button>
      </div>
    </article>
  `;
}

export function initSearchAndRecommend(getProperties, getUserCoords, onStateRender) {
  const minInput = document.getElementById("minPriceInput");
  const maxInput = document.getElementById("maxPriceInput");
  const minRange = document.getElementById("minPriceRange");
  const maxRange = document.getElementById("maxPriceRange");
  const chips = Array.from(document.querySelectorAll(".price-chip"));

  function syncPrice(source) {
    let min = Number(minInput.value || 0);
    let max = Number(maxInput.value || 0);

    if (source === "minRange") min = Number(minRange.value);
    if (source === "maxRange") max = Number(maxRange.value);

    min = Math.max(0, Math.min(150000, min));
    max = Math.max(0, Math.min(150000, max));
    if (min > max) {
      if (source.includes("min")) max = min;
      else min = max;
    }

    minInput.value = min;
    maxInput.value = max;
    minRange.value = min;
    maxRange.value = max;
    onStateRender();
  }

  minRange.addEventListener("input", () => syncPrice("minRange"));
  maxRange.addEventListener("input", () => syncPrice("maxRange"));
  minInput.addEventListener("change", () => syncPrice("minInput"));
  maxInput.addEventListener("change", () => syncPrice("maxInput"));

  chips.forEach((chip) => {
    chip.addEventListener("click", () => {
      chips.forEach((c) => c.classList.remove("active"));
      chip.classList.add("active");
      minInput.value = chip.dataset.min;
      maxInput.value = chip.dataset.max;
      syncPrice("chip");
    });
  });

  document.getElementById("resetBtn").addEventListener("click", () => {
    document.getElementById("regionSelect").value = "";
    document.getElementById("propertyTypeSelect").value = "전체";
    document.getElementById("dealTypeSelect").value = "전체";
    document.getElementById("keywordInput").value = "";
    minInput.value = 0;
    maxInput.value = 50000;
    syncPrice("reset");
  });

  document.getElementById("searchBtn").addEventListener("click", () => {
    onStateRender();
    document.getElementById("searchResultList").scrollIntoView({ behavior: "smooth", block: "nearest" });
  });

  document.getElementById("ageGroupSelect").addEventListener("change", onStateRender);

  return function renderLists() {
    const properties = getProperties();
    const region = document.getElementById("regionSelect").value;
    const propType = document.getElementById("propertyTypeSelect").value;
    const dealType = document.getElementById("dealTypeSelect").value;
    const keyword = document.getElementById("keywordInput").value.trim().toLowerCase();
    const minPrice = Number(minInput.value || 0);
    const maxPrice = Number(maxInput.value || 150000);
    const ageGroup = document.getElementById("ageGroupSelect").value;
    const favorites = getFavorites();
    const userCoords = getUserCoords();

    const filtered = properties.filter((item) => {
      const matchRegion = !region || item.region === region;
      const matchType = propType === "전체" || item.type === propType;
      const matchDeal = dealType === "전체" || item.dealType === dealType;
      const matchPrice = item.priceMan >= minPrice && item.priceMan <= maxPrice;
      const matchKeyword =
        !keyword ||
        item.name.toLowerCase().includes(keyword) ||
        item.district.toLowerCase().includes(keyword);
      return matchRegion && matchType && matchDeal && matchPrice && matchKeyword;
    });

    document.getElementById("searchResultList").innerHTML = filtered.length
      ? filtered.map((it) => renderPropertyRow(it, favorites, userCoords)).join("")
      : `<div class="empty-box">조건에 맞는 물건이 없습니다. 금액 범위나 검색어를 조정해 보세요.</div>`;

    const scored = properties
      .map((it) => ({
        item: it,
        score: calculateObjectiveScore(it, minPrice, maxPrice, ageGroup)
      }))
      .sort((a, b) => b.score.total - a.score.total);

    document.getElementById("recommendList").innerHTML = scored
      .map(({ item, score }) => renderPropertyRow(item, favorites, userCoords, score))
      .join("");

    const publicItems = properties.filter((it) => it.dealType === "공매");
    document.getElementById("publicList").innerHTML = publicItems.length
      ? publicItems.map((it) => renderPropertyRow(it, favorites, userCoords)).join("")
      : `<div class="empty-box">공매 물건이 없습니다.</div>`;

    const favItems = properties.filter((it) => favorites.includes(it.id));
    document.getElementById("favCount").textContent = String(favItems.length);
    document.getElementById("favoriteList").innerHTML = favItems.length
      ? favItems.map((it) => renderPropertyRow(it, favorites, userCoords)).join("")
      : `<div class="empty-box">아직 저장한 관심 물건이 없습니다. 물건 카드의 [관심 저장]을 눌러보세요.</div>`;
  };
}
