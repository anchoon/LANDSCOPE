export function initLocation(onLocationUpdate) {
  const btn = document.getElementById("gpsButton");
  const statusEl = document.getElementById("gpsStatus");
  const titleEl = document.getElementById("gpsTitle");

  if (!btn || !statusEl) return;

  btn.addEventListener("click", () => {
    if (!navigator.geolocation) {
      statusEl.textContent = "이 브라우저는 GPS를 지원하지 않습니다.";
      return;
    }

    statusEl.textContent = "현재 위치 확인 중...";

    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const lat = pos.coords.latitude;
        const lng = pos.coords.longitude;
        if (titleEl) titleEl.textContent = "내 위치 연결 완료";
        statusEl.textContent = `위도 ${lat.toFixed(4)} / 경도 ${lng.toFixed(4)}`;
        if (typeof onLocationUpdate === "function") {
          onLocationUpdate({ lat, lng });
        }
      },
      () => {
        statusEl.textContent = "위치 권한을 허용해 주세요. (기본 기준 좌표 유지)";
      },
      { enableHighAccuracy: true, timeout: 8000, maximumAge: 60000 }
    );
  });
}
