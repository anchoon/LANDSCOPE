import { formatManWon, escapeHTML } from "../core/utils.js";
import { requestAPI } from "../core/api.js";
const PAGE_SIZE = 10;

function isLiveListing(item) {
  if (!item || typeof item !== "object") return false;
  if (item.isCurrentListing !== true) return false;
  if (item.isActualDeal === true || item.recordType === "transaction") return false;
  if (item.dealDate) return false;
  if (String(item.source || "").includes("실거래가 공개시스템")) return false;
  return item.listingType === "live" || item.sourceKind === "listing";
}

function paginateItems(items, page = 1, pageSize = PAGE_SIZE) {
  const list = Array.isArray(items) ? items : [];
  const totalItems = list.length;
  const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
  const safePage = Math.min(Math.max(1, page), totalPages);
  const start = (safePage - 1) * pageSize;

  return {
    items: list.slice(start, start + pageSize),
    page: safePage,
    pageSize,
    totalItems,
    totalPages,
  };
}

function renderPaginationBar(containerId, pageState, onSelectPage) {
  const container = document.getElementById(containerId);
  if (!container) return;

  const totalItems = Number(pageState.totalItems) || 0;
  const pageSize = Number(pageState.pageSize) || PAGE_SIZE;
  const totalPages = Math.max(1, Number(pageState.totalPages) || 1);
  const currentPage = Math.min(
    totalPages,
    Math.max(1, Number(pageState.page) || 1)
  );

  if (totalItems <= pageSize || totalPages <= 1) {
    container.innerHTML = "";
    container.onclick = null;
    return;
  }

  const buttons = [];

  const addButton = (page, label, className = "", disabled = false, ariaLabel = "") => {
    buttons.push(`
      <button
        type="button"
        class="btn btn-light pagination-button ${className}"
        data-page="${page}"
        ${disabled ? "disabled" : ""}
        ${ariaLabel ? `aria-label="${ariaLabel}"` : ""}
        ${page === currentPage ? 'aria-current="page"' : ""}
      >${label}</button>
    `);
  };

  const addEllipsis = () => {
    buttons.push('<span class="pagination-ellipsis" aria-hidden="true">...</span>');
  };

  addButton(
    currentPage - 1,
    String.fromCharCode(0xC774, 0xC804) + " " + String.fromCharCode(0xD398, 0xC774, 0xC9C0),
    "pagination-prev",
    currentPage <= 1,
    String.fromCharCode(0xC774, 0xC804) + " " + String.fromCharCode(0xD398, 0xC774, 0xC9C0)
  );

  const visiblePages = new Set([
    1,
    totalPages,
    currentPage - 1,
    currentPage,
    currentPage + 1
  ]);

  const pagesToShow = [...visiblePages]
    .filter((page) => page >= 1 && page <= totalPages)
    .sort((a, b) => a - b);

  let previousPage = 0;

  pagesToShow.forEach((page) => {
    if (previousPage && page - previousPage > 1) {
      addEllipsis();
    }

    addButton(
      page,
      page,
      page === currentPage ? "active" : "",
      false,
      `${page}` + String.fromCharCode(0xD398, 0xC774, 0xC9C0) + " " + String.fromCharCode(0xD398, 0xC774, 0xC9C0)
    );

    previousPage = page;
  });

  addButton(
    currentPage + 1,
    String.fromCharCode(0xB2E4, 0xC74C) + " " + String.fromCharCode(0xD398, 0xC774, 0xC9C0),
    "pagination-next",
    currentPage >= totalPages,
    String.fromCharCode(0xB2E4, 0xC74C) + " " + String.fromCharCode(0xD398, 0xC774, 0xC9C0)
  );

  container.innerHTML = buttons.join("");

  container.onclick = (event) => {
    const button = event.target.closest("button[data-page]");
    if (!button || button.disabled) return;

    const nextPage = Number(button.dataset.page);

    if (
      Number.isFinite(nextPage) &&
      nextPage >= 1 &&
      nextPage <= totalPages &&
      nextPage !== currentPage
    ) {
      onSelectPage(nextPage);
    }
  };
}

export function renderPropertyRow(item) {
  if (!isLiveListing(item)) return "";
  return "";
}

export function initSearchAndRecommend(
  getProperties,
  getUserCoords,
  onStateRender,
  getRelativePriceAnalysis,
  onSearch
) {
  const minInput = document.getElementById("minPriceInput");
  const maxInput = document.getElementById("maxPriceInput");
  const minRange = document.getElementById("minPriceRange");
  const maxRange = document.getElementById("maxPriceRange");
  const monthInput = document.getElementById("dealMonthInput");
  const chips = Array.from(document.querySelectorAll(".price-chip"));

  const pages = {
    relativePrice: 1,
    search: 1,
  };
  const currentMonth = () => {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
  };
  if (monthInput && !monthInput.value) monthInput.value = currentMonth();
  // =========================================================
  // 전국 시도 / 시군구 데이터 불러오기
  // =========================================================

  const provinceSelect = document.getElementById("provinceSelect");
  const regionSelect = document.getElementById("regionSelect");

  let regionData = [];

  async function loadRegions() {
    if (!provinceSelect || !regionSelect) {
      console.error("지역 선택 HTML 요소를 찾을 수 없습니다.");
      return;
    }

    provinceSelect.disabled = true;
    regionSelect.disabled = true;

    provinceSelect.innerHTML = `
      <option value="">전국 시도 불러오는 중...</option>
    `;

    regionSelect.innerHTML = `
      <option value="">먼저 시도를 선택하세요</option>
    `;

      try {
        const data = await requestAPI("/api/regions");

      if (!Array.isArray(data.items) || !data.items.length) {
        throw new Error("지역 데이터가 비어 있습니다.");
      }

      regionData = data.items;


      // 시도 목록 표시
      provinceSelect.innerHTML = `
        <option value="">시도 선택</option>
      `;

      regionData.forEach((province) => {
        const option = document.createElement("option");
        option.value = province.name;
        option.textContent = province.name;
        provinceSelect.appendChild(option);
      });

      provinceSelect.disabled = false;

      // 시도 선택 시 해당 시군구 표시
      provinceSelect.addEventListener("change", () => {
        const selectedProvince = regionData.find(
          (item) => item.name === provinceSelect.value
        );

        regionSelect.innerHTML = `
          <option value="">시군구 선택</option>
        `;

        if (!selectedProvince) {
          regionSelect.disabled = true;
          return;
        }

        selectedProvince.districts.forEach((district) => {
          const option = document.createElement("option");

          option.value = district.code;
          option.textContent = district.name;
          option.dataset.label =
            `${selectedProvince.name} ${district.name}`;

          regionSelect.appendChild(option);
        });

        regionSelect.disabled =
          selectedProvince.districts.length === 0;
      });

      // 기본 지역: 부산광역시 해운대구
      const defaultProvince = regionData.find(
        (item) => item.name === "부산광역시"
      );

      if (defaultProvince) {
        provinceSelect.value = defaultProvince.name;
        provinceSelect.dispatchEvent(new Event("change"));

        regionSelect.value = "26350";
      }

      console.log("전국 지역 데이터 로딩 완료:", regionData.length);

    } catch (error) {
      console.error("전국 지역 데이터 로딩 실패:", error);

      provinceSelect.innerHTML = `
        <option value="">지역 데이터를 불러오지 못했습니다.</option>
      `;

      regionSelect.innerHTML = `
        <option value="">지역 API를 확인해 주세요.</option>
      `;

      provinceSelect.disabled = true;
      regionSelect.disabled = true;
    }
  }

  // 페이지 초기화 시 지역 데이터 불러오기
  loadRegions();

  function resetPages() {
    pages.relativePrice = 1;
    pages.search = 1;
  }

  function renderRelativePriceAnalysis(analysis, properties) {
    const status = document.getElementById("relativePriceStatus");
    const list = document.getElementById("relativePriceList");
    if (!status || !list) return;

    if (!analysis?.available) {
      status.textContent = analysis?.reason || "실거래를 조회하면 학습 준비 상태를 확인합니다.";
      list.innerHTML = "";
      renderPaginationBar("relativePricePagination", { totalItems: 0, pageSize: PAGE_SIZE, page: 1, totalPages: 1 }, () => { });
      return;
    }

    const belowEstimate = (analysis.items || [])
      .filter((item) => Number.isFinite(item.deviationPercent) && item.deviationPercent < 0);
    const evaluationError = Number(analysis.evaluationErrorPercent);
    status.textContent = [
      `실거래 ${Number(analysis.modelSampleCount || 0).toLocaleString()}건으로 학습`,
      Number.isFinite(evaluationError) ? `시계열 평가 오차 약 ${evaluationError.toFixed(1)}%` : "",
      `검토 가능한 거래 ${belowEstimate.length}건`,
    ].filter(Boolean).join(" · ");

    if (!belowEstimate.length) {
      list.innerHTML = `<div class="empty-box">모델 추정가보다 낮게 나타난 신규 실거래가 없습니다.</div>`;
      renderPaginationBar("relativePricePagination", { totalItems: 0, pageSize: PAGE_SIZE, page: 1, totalPages: 1 }, () => { });
      return;
    }

    const paged = paginateItems(belowEstimate, pages.relativePrice);
    pages.relativePrice = paged.page;

    list.innerHTML = paged.items.map((score) => {
      const property = (properties || []).find((item) => item.id === score.transactionId);
      const name = property?.name || score.apartmentName || "단지명 미확인";
      const district = property?.district || score.dong || "";
      return `
        <article class="item-row">
          <div>
            <div class="item-title">${escapeHTML(name)}</div>
            <div class="item-meta">${escapeHTML(district)} · 계약일 ${escapeHTML(score.dealDate)} · ${escapeHTML(score.areaSqm)}㎡</div>
            <div class="item-meta">실거래 ${escapeHTML(formatManWon(score.actualPriceMan))} · 모델 기준 ${escapeHTML(formatManWon(score.estimatedPriceMan))}</div>
          </div>
          <div class="item-right">
            <span class="item-price">${escapeHTML(Number(score.deviationPercent).toFixed(1))}%</span>
            <span class="item-meta">모델 추정 대비</span>
          </div>
        </article>
      `;
    }).join("");

    renderPaginationBar("relativePricePagination", paged, (nextPage) => {
      pages.relativePrice = nextPage;
      renderLists();
    });
  }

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
    resetPages();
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
    provinceSelect.value = "부산광역시";
    provinceSelect.dispatchEvent(new Event("change"));

    regionSelect.value = "26350";

    document.getElementById("propertyTypeSelect").value = "전체";
    document.getElementById("dealTypeSelect").value = "전체";
    document.getElementById("keywordInput").value = "";

    monthInput.value = currentMonth();
    minInput.value = 0;
    maxInput.value = 50000;

    syncPrice("reset");
  });



  document.getElementById("searchBtn").addEventListener("click", async () => {
    const button = document.getElementById("searchBtn");
    const status = document.getElementById("searchStatus");
    const regionSelect = document.getElementById("regionSelect");
    const selectedRegion = regionSelect.selectedOptions[0];
    const dealChoice = document.getElementById("dealTypeSelect").value;
    const dealType = dealChoice === "매매"
      ? "trade"
      : ["전월세", "전세", "월세"].includes(dealChoice)
        ? "rent"
        : "all";
    const dealYm = monthInput.value.replace("-", "");

    resetPages();

    if (!onSearch) {
      onStateRender();
      return;
    }

    if (!/^\d{6}$/.test(dealYm)) {
      if (status) status.textContent = "조회할 계약월을 선택해 주세요.";
      return;
    }
    if (!regionSelect.value) {
      if (status) status.textContent = "조회할 시군구를 선택해 주세요.";
      return;
    }

    button.disabled = true;
    if (status) status.textContent = "실거래 데이터를 조회하고 있습니다...";
    try {
      const result = await onSearch({
        lawdCd: regionSelect.value,
        regionLabel: selectedRegion?.dataset.label || selectedRegion?.textContent || "",
        dealType,
        dealYm,
      });
      if (status && result.error) {
        status.textContent = `조회 실패: ${result.error}`;
      }
    } catch (error) {
      console.error("검색 요청 실패:", error);
      if (status) status.textContent = `조회 실패: ${error.message}`;
    } finally {
      button.disabled = false;
    }
    document.getElementById("searchResultList")?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  });

  function renderLists() {
    const transactions = getProperties() || [];

    renderRelativePriceAnalysis(
      getRelativePriceAnalysis(),
      transactions
    );

    const keyword = (
      document.getElementById("keywordInput")?.value || ""
    ).trim().toLowerCase();

    const minPrice = Number(minInput.value || 0);
    const maxPrice = Number(maxInput.value || 150000);

    const propertyType =
      document.getElementById("propertyTypeSelect")?.value || "전체";

    const dealChoice =
      document.getElementById("dealTypeSelect")?.value || "전체";

    const filtered = transactions.filter((item) => {
      const name = String(item.name || "").toLowerCase();
      const district = String(item.district || "").toLowerCase();

      if (keyword && !name.includes(keyword) && !district.includes(keyword)) {
        return false;
      }

      if (
        propertyType !== "전체" &&
        propertyType !== item.type
      ) {
        return false;
      }

      const isTrade = ["trade", "매매"].includes(item.dealType);
      const isMonthly = Number(item.monthlyRentMan) > 0;

      if (dealChoice === "매매" && !isTrade) return false;
      if (dealChoice === "전세" && (isTrade || isMonthly)) return false;
      if (dealChoice === "월세" && (isTrade || !isMonthly)) return false;
      if (dealChoice === "전월세" && isTrade) return false;

      const price = Number(item.priceMan) || 0;

      if (price < minPrice || price > maxPrice) return false;

      return true;
    });

    // 실제 검색 조건이 적용된 결과 건수 표시
    const searchStatus = document.getElementById("searchStatus");

    if (searchStatus) {
      const period = monthInput.value.replace("-", "");
      const periodLabel = /^\d{6}$/.test(period)
        ? `${period.slice(0, 4)}년 ${period.slice(4, 6)}월`
        : "";

      searchStatus.textContent =
        `${periodLabel} 선택 조건에 맞는 실거래 ${filtered.length.toLocaleString()}건 · 과거 계약 기록 · 현재 매물 API 미연동`;
    }

    const searchEl = document.getElementById("searchResultList");

    if (searchEl) {
      if (!filtered.length) {
        const searchEl = document.getElementById("searchResultList");
        searchEl.innerHTML = `
          <div class="empty-box">
            검색 조건에 맞는 실거래 내역이 없습니다.
          </div>
        `;

        renderPaginationBar(
          "searchPagination",
          { totalItems: 0, pageSize: PAGE_SIZE, page: 1, totalPages: 1 },
          () => { }
        );
      } else {
        const paged = paginateItems(filtered, pages.search);
        pages.search = paged.page;

        searchEl.innerHTML = paged.items.map((item) => {
          const isTrade = ["trade", "매매"].includes(item.dealType);
          const isMonthly = Number(item.monthlyRentMan) > 0;

          const dealLabel = isTrade
            ? "매매"
            : isMonthly ? "월세" : "전세";

          const priceLabel = isTrade
            ? formatManWon(item.priceMan)
            : `보증금 ${formatManWon(item.priceMan)}${isMonthly
              ? ` · 월세 ${formatManWon(item.monthlyRentMan)}`
              : ""}`;

          const details = [
            item.district,
            item.dealDate ? `계약일 ${item.dealDate}` : "",
            item.area ? `${item.area}㎡` : "",
            item.floor ? `${item.floor}층` : "",
            item.builtYear ? `${item.builtYear}년 준공` : "",
          ].filter(Boolean).join(" · ");

          return `
            <article class="item-row">
              <div>
                <div class="item-title">
                  ${escapeHTML(item.name || "단지명 미확인")}
                  ${item.cancelled
              ? '<span class="item-meta">· 계약 취소</span>'
              : ""}
                </div>
                <div class="item-meta">${escapeHTML(details)}</div>
                <div class="item-meta">
                  국토교통부 실거래 기록 · ${escapeHTML(dealLabel)}
                  ${item.cancelDate
              ? ` · 취소일 ${escapeHTML(item.cancelDate)}`
              : ""}
                </div>
              </div>
              <div class="item-right">
                <span class="item-price">${escapeHTML(priceLabel)}</span>
                <span class="item-meta">
                  ${item.cancelled ? "취소된 거래" : "거래 기록"}
                </span>
              </div>
            </article>
          `;
        }).join("");

        renderPaginationBar(
          "searchPagination",
          paged,
          (nextPage) => {
            pages.search = nextPage;
            renderLists();
          }
        );
      }
    }

    const emptyMsg = `
      <div class="empty-box">
        현재 연결된 실제 매물 API가 없습니다.
      </div>
    `;

    const recEl = document.getElementById("recommendList");
    if (recEl) recEl.innerHTML = emptyMsg;

    renderPaginationBar(
      "recommendPagination",
      { totalItems: 0, pageSize: PAGE_SIZE, page: 1, totalPages: 1 },
      () => { }
    );

    const favCountEl = document.getElementById("favCount");
    if (favCountEl) favCountEl.textContent = "0";

    const favEl = document.getElementById("favoriteList");
    if (favEl) {
      favEl.innerHTML = `
        <div class="empty-box">
          현재 등록된 관심 매물이 없습니다.
        </div>
      `;
    }

    renderPaginationBar(
      "favoritePagination",
      { totalItems: 0, pageSize: PAGE_SIZE, page: 1, totalPages: 1 },
      () => { }
    );
  }

  return renderLists;
}