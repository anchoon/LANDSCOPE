import { escapeHTML } from "./utils.js";

export function renderRegionChart(trendData, isLive = false) {
  const container = document.getElementById("regionChart");
  const badge = document.getElementById("chartBadge");
  const footnote = document.getElementById("chartFootnote");

  if (!container || !Array.isArray(trendData) || trendData.length === 0) return;

  if (badge) badge.textContent = isLive ? "실시간/집계" : "예시 데이터";
  if (footnote) {
    footnote.textContent = isLive
      ? "수집된 거래 데이터 기준 집계입니다."
      : "디자인 예시이며 실제 거래 통계가 아닙니다.";
  }

  const maxCount = Math.max(...trendData.map((d) => Number(d.count) || 0), 1);
  container.innerHTML = trendData
    .map((d) => {
      const pct = Math.max(10, Math.round((Number(d.count) / maxCount) * 100));
      return `
        <div class="bar-col">
          <span class="bar-value">${Number(d.count)}건</span>
          <div class="bar-fill" style="height: ${pct}%;"></div>
          <span class="bar-label">${escapeHTML(d.name)}</span>
        </div>
      `;
    })
    .join("");

  // 마우스 움직임에 따라 막대 강조 & 살짝 기울기 반응
  container.onmousemove = (e) => {
    const r = container.getBoundingClientRect();
    const x = ((e.clientX - r.left) / r.width - 0.5) * 6;  // 좌우 살짝 기울기
    const y = ((e.clientY - r.top) / r.height - 0.5) * -5; // 상하 살짝 기울기
    container.style.transform = `perspective(600px) rotateY(${x.toFixed(1)}deg) rotateX(${y.toFixed(1)}deg)`;

    const hoveredCol = e.target.closest(".bar-col");
    container.querySelectorAll(".bar-col").forEach((col) => {
      const active = col === hoveredCol;
      col.style.opacity = hoveredCol ? (active ? "1" : "0.55") : "1";
      col.style.transform = active ? "translateY(-4px)" : "translateY(0)";
    });
  };

  container.onmouseleave = () => {
    container.style.transform = "";
    container.querySelectorAll(".bar-col").forEach((col) => {
      col.style.opacity = "1";
      col.style.transform = "";
    });
  };
}

export function applyDataModeUI(isLive) {
  const modeLabel = document.getElementById("dataModeLabel");
  const noticeBanner = document.getElementById("dataNoticeBanner");
  if (modeLabel) {
    modeLabel.textContent = isLive ? "API 연동 모드" : "샘플 데이터 모드";
  }
  if (noticeBanner && isLive) {
    noticeBanner.style.display = "none";
  }
}
