import { escapeHTML } from "../core/utils.js";

export function renderRegionChart(trendData, isLive = false) {
  const container = document.getElementById("regionChart");
  const badge = document.getElementById("chartBadge");
  const footnote = document.getElementById("chartFootnote");

  if (!container || !Array.isArray(trendData)) return;

  if (badge) badge.textContent = isLive ? "실거래 집계" : "API 미연결";
  if (footnote) {
    footnote.textContent = isLive
      ? "현재 선택 지역의 국토교통부 실거래 건수를 법정동별로 집계했습니다."
      : "백엔드와 국토교통부 API를 연결하면 실거래 건수가 표시됩니다.";
  }

  if (trendData.length === 0) {
    container.innerHTML = `<div class="empty-box">표시할 실거래 자료가 없습니다.</div>`;
    return;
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

export function applyDataModeUI(isLive, error = "", warnings = []) {
  const modeLabel = document.getElementById("dataModeLabel");
  const noticeBanner = document.getElementById("dataNoticeBanner");
  if (modeLabel) {
    modeLabel.textContent = isLive
      ? warnings.length ? "실거래 API 일부 연결" : "실거래 API 연결됨"
      : "API 확인 필요";
  }
  if (noticeBanner) {
    noticeBanner.style.display = "";
    noticeBanner.querySelector("strong").textContent = isLive
      ? warnings.length ? "일부 거래 자료만 조회됨" : "실거래 자료 안내"
      : "API 연결 안내";
    noticeBanner.querySelector("p").textContent = isLive
      ? `${warnings.length ? `${warnings.join(" · ")}. ` : ""}국토교통부 아파트 실거래 자료입니다. 현재 판매 중인 매물이 아니며, 시세·교통 정보는 포함되지 않습니다.`
      : error || "백엔드 API 연결 및 공공데이터포털 서비스 키 설정을 확인해 주세요.";
  }
}
