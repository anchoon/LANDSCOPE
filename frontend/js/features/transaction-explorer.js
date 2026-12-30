import { getFavorites, toggleFavorite } from "../core/storage.js";

function escapeHTML(value) {
  return String(value ?? "").replace(/[&<>"']/g, (char) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  })[char]);
}

function formatPrice(value) {
  const price = Number(value);
  return Number.isFinite(price)
    ? `${price.toLocaleString("ko-KR")}만원`
    : "가격 정보 없음";
}

export function initTransactionExplorer() {
  const panel = document.getElementById("mapClusterPanel");

  if (!panel) {
    console.warn("지도 거래 탐색 패널을 찾을 수 없습니다.");
    return { updateTransactions: () => { } };
  }

  const cards = panel.querySelectorAll(
    ".map-workspace-grid > .map-workspace-card"
  );

  if (cards.length < 3) {
    console.warn("지도 거래 탐색 카드 구조가 예상과 다릅니다.");
    return { updateTransactions: () => { } };
  }

  const [clusterCard, listCard, detailCard] = cards;

  const clusterHeading = clusterCard.querySelector(
    ".map-workspace-card-heading"
  );
  const listHeading = listCard.querySelector(
    ".map-workspace-card-heading"
  );
  const detailHeading = detailCard.querySelector(
    ".map-workspace-card-heading"
  );

  if (!clusterHeading || !listHeading || !detailHeading) {
    return { updateTransactions: () => { } };
  }

  const clusterContent = document.createElement("div");
  clusterContent.className = "map-explorer-status";

  const listContent = document.createElement("div");
  listContent.className = "map-explorer-list";

  const detailContent = document.createElement("div");
  detailContent.className = "map-explorer-detail";

  clusterHeading.insertAdjacentElement("afterend", clusterContent);
  listHeading.insertAdjacentElement("afterend", listContent);
  detailHeading.insertAdjacentElement("afterend", detailContent);

  clusterCard.querySelector(".map-workspace-empty")?.remove();
  listCard.querySelector(".map-workspace-empty")?.remove();
  detailCard.querySelector(".map-workspace-empty")?.remove();

  detailCard.querySelector(".map-favorite-button")?.remove();

  let allTransactions = [];
  let transactions = [];
  let selectedTransaction = null;

  function renderClusterStatus() {
    clusterContent.innerHTML = `
      <div class="map-explorer-status-icon">◎</div>
      <strong>지도 좌표 데이터 미연동</strong>
      <p>
        현재 실거래 자료에는 지도에 표시할 위도·경도가 없습니다.
        실제 위치가 확인되기 전까지 군집 마커를 생성하지 않습니다.
      </p>
      <div class="map-explorer-count">
        확인된 실거래 ${transactions.length.toLocaleString("ko-KR")}건
      </div>
    `;
  }

  function renderList() {
    if (!transactions.length) {
      listContent.innerHTML = `
        <div class="map-explorer-empty">
          <strong>조회된 실거래가 없습니다.</strong>
          <p>실거래 데이터가 연결되면 이곳에 표시됩니다.</p>
        </div>
      `;
      return;
    }

    listContent.innerHTML = transactions.map((item) => `
      <button
        type="button"
        class="map-explorer-item ${selectedTransaction?.id === item.id ? "is-selected" : ""}"
        data-map-transaction-id="${escapeHTML(item.id)}"
      >
        <span class="map-explorer-item-main">
          <strong>${escapeHTML(item.name || "아파트명 미확인")}</strong>
          <span>
            ${escapeHTML(item.dong || item.region || item.district || "지역 정보 없음")}
            · ${escapeHTML(item.dealDate || "계약일 미확인")}
          </span>
        </span>
        <span class="map-explorer-item-price">
          ${escapeHTML(formatPrice(item.priceMan))}
        </span>
      </button>
    `).join("");
  }

  function renderDetail() {
    if (!selectedTransaction) {
      detailContent.innerHTML = `
        <div class="map-explorer-empty">
          <strong>선택된 거래가 없습니다.</strong>
          <p>왼쪽 거래 목록에서 항목을 선택해 주세요.</p>
        </div>
      `;
      return;
    }

    const item = selectedTransaction;
    const favoriteIds = getFavorites();
    const isFavorite = favoriteIds.includes(String(item.id));

    const areaText = item.area
      ? `${item.area}㎡ (약 ${(item.area * 0.3025).toFixed(1)}평)`
      : "정보 없음";

    const details = [
      ["거래 가격", formatPrice(item.priceMan)],
      ["계약일", item.dealDate || "정보 없음"],
      ["전용 면적", areaText],
      ["층수", item.floor ? `${item.floor}층` : "정보 없음"],
      ["준공 연도", item.buildYear ? `${item.buildYear}년` : "정보 없음"],
      ["아파트 동", item.aptDong || "정보 없음"],
      ["지역", item.dong || item.region || "정보 없음"],
      ["도로명 주소", item.roadAddress || "정보 없음"],
      ["지번", item.jibun || "정보 없음"],
      ["거래 상태", item.cancelled ? "계약 취소" : "거래 기록"]
    ];

    detailContent.innerHTML = `
      <div class="map-explorer-detail-title">
        <strong>${escapeHTML(item.name || "아파트명 미확인")}</strong>
        <span>국토교통부 실거래 기록</span>
      </div>

      <div class="map-explorer-detail-grid">
        ${details.map(([label, value]) => `
          <div class="map-explorer-detail-row">
            <span>${escapeHTML(label)}</span>
            <strong>${escapeHTML(value)}</strong>
          </div>
        `).join("")}
      </div>

      <p class="map-explorer-data-note">
        과거 실거래 기록이며 현재 매물의 판매 가격이나 현재 시세를 의미하지 않습니다.
      </p>

      <button
        type="button"
        class="map-favorite-button map-favorite-active"
        data-map-favorite
      >
        ${isFavorite ? "★ 관심 거래 해제" : "☆ 관심 거래 등록"}
      </button>

      <button
        type="button"
        class="map-explorer-back"
        data-map-back
      >
        ← 거래 목록으로 돌아가기
      </button>
    `;
  }

  listContent.addEventListener("click", (event) => {
    const button = event.target.closest("[data-map-transaction-id]");
    if (!button) return;

    const id = button.dataset.mapTransactionId;
    selectedTransaction = transactions.find(
      (item) => String(item.id) === id
    ) || null;

    renderList();
    renderDetail();
  });

  detailContent.addEventListener("click", (event) => {
    if (event.target.closest("[data-map-back]")) {
      selectedTransaction = null;
      renderList();
      renderDetail();
      return;
    }

    if (event.target.closest("[data-map-favorite]") && selectedTransaction) {
      toggleFavorite(String(selectedTransaction.id));
      renderDetail();
    }
  });

  function updateTransactions(items) {
    console.count("[군집 거래] updateTransactions 호출");
    console.log(
      "[군집 거래] 전달 데이터:",
      Array.isArray(items) ? items.length : "배열 아님"
    );

    allTransactions = Array.isArray(items)
      ? items.filter((item) =>
        item &&
        item.id &&
        item.isCurrentListing === false &&
        item.dataType === "actual_transaction"
      )
      : [];

    transactions = [...allTransactions];

    selectedTransaction = null;

    console.log("[군집 거래] 필터 통과 건수:", transactions.length);
    console.log("[군집 거래] 첫 거래 필드:", items?.[0]);

    renderClusterStatus();
    renderList();
    renderDetail();
  }

  window.addEventListener("landscope:map-transactions-selected", (event) => {
    const selectedItems = event.detail?.items;

    if (!Array.isArray(selectedItems) || !selectedItems.length) return;

    const selectedIds = new Set(
      selectedItems
        .filter((item) => item?.id)
        .map((item) => String(item.id))
    );

    if (!selectedIds.size) return;

    transactions = allTransactions.filter((item) =>
      selectedIds.has(String(item.id))
    );

    selectedTransaction = null;

    renderClusterStatus();
    renderList();
    renderDetail();

    panel.scrollIntoView({
      behavior: "smooth",
      block: "start"
    });

    console.log("[지도 선택] 탐색기에 표시된 거래:", transactions.length);
  });

  return { updateTransactions };
}