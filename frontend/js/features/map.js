/*
==================================================
LANDSCOPE KAKAO MAP
카카오 지도 · GPS · 조작 컨트롤 · 장소 검색 관리
==================================================
*/
import { requestAPI } from "../core/api.js";

const DEFAULT_COORDS = { lat: 35.1595, lng: 129.0756 };

let mapInstance = null;
let userMarker = null;
let propertyMarkers = [];
let searchMarkers = [];
let infoWindow = null;
let sdkPromise = null;
let controlsBound = false;
let currentCoords = { ...DEFAULT_COORDS };

function escapeMapHTML(value) {
    return String(value ?? "").replace(/[&<>"']/g, (char) => ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#039;"
    }[char]));
}

function isValidCoords(lat, lng) {
    return (
        Number.isFinite(lat) &&
        Number.isFinite(lng) &&
        lat >= -90 &&
        lat <= 90 &&
        lng >= -180 &&
        lng <= 180
    );
}

function setMapMessage(text) {
    const message = document.getElementById("mapMessage");
    if (message) message.textContent = text;
}

function syncCoordInputs(lat = currentCoords.lat, lng = currentCoords.lng) {
    const latInput = document.getElementById("mapLatInput");
    const lngInput = document.getElementById("mapLngInput");
    if (latInput) latInput.value = lat.toFixed(5);
    if (lngInput) lngInput.value = lng.toFixed(5);
}

function syncCoordReadout() {
    const el = document.getElementById("mapCoordLabel");
    if (el) {
        el.textContent = `${currentCoords.lat.toFixed(5)}, ${currentCoords.lng.toFixed(5)}`;
    }
}

function clearMarkers(markers) {
    markers.forEach((marker) => marker.setMap(null));
    return [];
}

function clearSearchMarkers() {
    searchMarkers = clearMarkers(searchMarkers);
}

function clearPropertyMarkers() {
    propertyMarkers = clearMarkers(propertyMarkers);
}

function loadScriptTag(appKey) {
    return new Promise((resolve, reject) => {
        const existing = document.querySelector('script[data-kakao-map-sdk="true"]');
        const onReady = () => {
            if (!window.kakao?.maps) {
                reject(new Error("카카오 지도 SDK를 불러오지 못했습니다."));
                return;
            }
            window.kakao.maps.load(resolve);
        };
        const onError = () => {
            reject(new Error("카카오 지도 SDK 로딩 실패. 앱 키와 도메인을 확인하세요."));
        };

        if (existing) {
            existing.addEventListener("load", onReady, { once: true });
            existing.addEventListener("error", onError, { once: true });
            return;
        }

        const script = document.createElement("script");
        script.dataset.kakaoMapSdk = "true";
        script.async = true;
        script.src = `https://dapi.kakao.com/v2/maps/sdk.js?appkey=${encodeURIComponent(appKey)}&autoload=false`;
        script.onload = onReady;
        script.onerror = onError;
        document.head.appendChild(script);
    });
}

async function loadKakaoSDK() {
    if (window.kakao?.maps) {
        await new Promise((resolve) => window.kakao.maps.load(resolve));
        return;
    }

    if (sdkPromise) {
        return sdkPromise;
    }

    sdkPromise = (async () => {
        const config = await requestAPI("/api/config");
        const appKey = String(config?.kakaoMapJsKey ?? "").trim();
        if (!appKey) {
            throw new Error("카카오 JavaScript 키가 설정되지 않았습니다.");
        }
        await loadScriptTag(appKey);
    })();

    try {
        await sdkPromise;
    } catch (err) {
        sdkPromise = null;
        throw err;
    }
}

function openPlaceInfoWindow(doc, anchorMarker) {
    const maps = window.kakao?.maps;
    if (!maps || !mapInstance || !infoWindow) return;

    const address = escapeMapHTML(doc.road_address_name || doc.address_name || "");
    infoWindow.setContent(`
        <div style="padding:10px;font-size:13px;line-height:1.5;">
            <strong>${escapeMapHTML(doc.place_name)}</strong>
            <div>${address}</div>
        </div>
    `);
    infoWindow.open(mapInstance, anchorMarker);
}

function placeUserMarker(lat, lng, { pan = true, level = null, syncInputs = true } = {}) {
    const nextLat = Number(lat);
    const nextLng = Number(lng);
    if (!isValidCoords(nextLat, nextLng)) return;

    currentCoords = { lat: nextLat, lng: nextLng };
    syncCoordReadout();
    if (syncInputs) {
        syncCoordInputs(nextLat, nextLng);
    }

    if (!mapInstance || !window.kakao?.maps) return;

    const maps = window.kakao.maps;
    const position = new maps.LatLng(nextLat, nextLng);

    mapInstance.relayout();
    if (typeof level === "number") {
        mapInstance.setLevel(level);
    }
    if (pan) {
        mapInstance.panTo(position);
    }

    if (!userMarker) {
        userMarker = new maps.Marker({
            position,
            zIndex: 10,
            draggable: true,
            title: "기준 위치 (드래그하여 조절)"
        });
        userMarker.setMap(mapInstance);

        maps.event.addListener(userMarker, "dragend", () => {
            const pos = userMarker.getPosition();
            currentCoords = { lat: pos.getLat(), lng: pos.getLng() };
            syncCoordReadout();
            syncCoordInputs();
            setMapMessage(
                `기준 위치가 이동되었습니다 (${currentCoords.lat.toFixed(4)}, ${currentCoords.lng.toFixed(4)}).`
            );
        });
    } else {
        userMarker.setPosition(position);
        userMarker.setMap(mapInstance);
    }
}

function adjustZoom(delta) {
    if (!mapInstance) return;
    const nextLevel = Math.min(14, Math.max(1, mapInstance.getLevel() + delta));
    mapInstance.setLevel(nextLevel);
    setMapMessage(`지도 확대 레벨: ${nextLevel}`);
}

function bindMapControls() {
    syncCoordInputs();
    if (controlsBound) return;
    controlsBound = true;

    const zoomInBtn = document.getElementById("mapZoomInBtn");
    const zoomOutBtn = document.getElementById("mapZoomOutBtn");
    const recenterBtn = document.getElementById("mapRecenterBtn");
    const applyCoordBtn = document.getElementById("mapApplyCoordBtn");
    const latInput = document.getElementById("mapLatInput");
    const lngInput = document.getElementById("mapLngInput");

    zoomInBtn?.addEventListener("click", () => adjustZoom(-1));
    zoomOutBtn?.addEventListener("click", () => adjustZoom(1));

    recenterBtn?.addEventListener("click", () => {
        placeUserMarker(currentCoords.lat, currentCoords.lng, { pan: true, level: 5 });
        setMapMessage("현재 기준 위치로 중심을 맞췄습니다.");
    });

    applyCoordBtn?.addEventListener("click", () => {
        const lat = Number(latInput?.value);
        const lng = Number(lngInput?.value);
        if (!isValidCoords(lat, lng)) {
            setMapMessage("올바른 위도(-90~90)·경도(-180~180) 숫자를 입력하세요.");
            return;
        }
        placeUserMarker(lat, lng, { pan: true, level: 5 });
        setMapMessage(`입력한 좌표로 이동했습니다 (${lat.toFixed(4)}, ${lng.toFixed(4)}).`);
    });

    const searchForm = document.getElementById("mapSearchForm");
    const searchInput = document.getElementById("mapSearchInput");
    if (searchForm && searchInput) {
        searchForm.addEventListener("submit", async (e) => {
            e.preventDefault();
            const query = searchInput.value.trim();
            if (!query) return;
            await searchPlaces(query);
        });
    }
}

export async function searchPlaces(query) {
    const listEl = document.getElementById("mapSearchResults");
    if (listEl) {
        listEl.innerHTML = `<div class="map-search-status">검색 중...</div>`;
    }

    try {
        const params = new URLSearchParams({
            query,
            x: String(currentCoords.lng),
            y: String(currentCoords.lat),
            radius: "5000",
            size: "8"
        });
        const data = await requestAPI(`/api/kakao/search?${params.toString()}`);
        const docs = Array.isArray(data?.documents) ? data.documents : [];

        clearSearchMarkers();
        if (!listEl) return docs;

        if (!docs.length) {
            listEl.innerHTML = `<div class="map-search-status">검색 결과가 없습니다.</div>`;
            return [];
        }

        listEl.innerHTML = docs.map((doc, idx) => `
            <button type="button" class="map-result-item" data-idx="${idx}">
                <strong>${escapeMapHTML(doc.place_name)}</strong>
                <span>${escapeMapHTML(doc.road_address_name || doc.address_name || "")}</span>
            </button>
        `).join("");

        const maps = window.kakao?.maps;
        const markersByIndex = new Map();

        if (maps && mapInstance) {
            docs.forEach((doc, idx) => {
                const lat = Number(doc.y);
                const lng = Number(doc.x);
                if (!isValidCoords(lat, lng)) return;

                const marker = new maps.Marker({
                    position: new maps.LatLng(lat, lng),
                    title: doc.place_name
                });
                marker.setMap(mapInstance);
                searchMarkers.push(marker);
                markersByIndex.set(idx, marker);

                maps.event.addListener(marker, "click", () => {
                    placeUserMarker(lat, lng, { pan: true, level: 4 });
                    openPlaceInfoWindow(doc, userMarker || marker);
                    setMapMessage(`선택됨: ${doc.place_name}`);
                });
            });
        }

        listEl.querySelectorAll(".map-result-item").forEach((btn) => {
            btn.addEventListener("click", () => {
                const idx = Number(btn.dataset.idx);
                const doc = docs[idx];
                if (!doc) return;

                const lat = Number(doc.y);
                const lng = Number(doc.x);
                if (!isValidCoords(lat, lng)) return;

                placeUserMarker(lat, lng, { pan: true, level: 4 });
                openPlaceInfoWindow(doc, userMarker || markersByIndex.get(idx));
                setMapMessage(`선택됨: ${doc.place_name}`);
            });
        });

        return docs;
    } catch (error) {
        if (listEl) {
            listEl.innerHTML = `<div class="map-search-status">${escapeMapHTML(error.message)} (카카오 콘솔 서비스 활성화·라우터 확인 필요)</div>`;
        }
        return [];
    }
}

export async function initKakaoMap() {
    const container = document.getElementById("kakaoMap");
    bindMapControls();
    syncCoordReadout();

    const api = {
        updateUserLocation,
        updateProperties,
        searchPlaces,
        adjustZoom
    };

    if (!container) {
        console.warn("kakaoMap 요소를 찾을 수 없습니다.");
        return null;
    }

    try {
        await loadKakaoSDK();

        const maps = window.kakao.maps;
        const center = new maps.LatLng(currentCoords.lat, currentCoords.lng);

        if (!mapInstance) {
            mapInstance = new maps.Map(container, { center, level: 7 });
            maps.event.addListener(mapInstance, "click", (mouseEvent) => {
                const latlng = mouseEvent.latLng;
                placeUserMarker(latlng.getLat(), latlng.getLng(), { pan: false });
                setMapMessage(
                    `지도 클릭으로 기준 위치를 변경했습니다 (${latlng.getLat().toFixed(4)}, ${latlng.getLng().toFixed(4)}).`
                );
            });
        } else {
            mapInstance.relayout();
            mapInstance.setCenter(center);
        }

        if (!infoWindow) {
            infoWindow = new maps.InfoWindow({ removable: true });
        }

        setMapMessage("지도가 연결되었습니다. 드래그·클릭·줌·검색으로 위치를 조절해 보세요.");
        return api;
    } catch (error) {
        console.error("카카오 지도 오류:", error);
        setMapMessage(`${error.message} · 좌표 입력/검색 UI는 계속 사용할 수 있습니다.`);
        return api;
    }
}

function updateUserLocation(coords) {
    if (!coords) return;
    const lat = Number(coords.lat);
    const lng = Number(coords.lng);
    if (!isValidCoords(lat, lng)) return;

    placeUserMarker(lat, lng, { pan: true, level: 5 });
    setMapMessage("현재 위치가 지도에 표시되었습니다. 마커를 끌거나 클릭해 조절할 수 있습니다.");
}

function updateProperties(properties) {
    if (!mapInstance || !Array.isArray(properties) || !window.kakao?.maps) return;

    infoWindow?.close();
    clearPropertyMarkers();

    const maps = window.kakao.maps;
    properties.forEach((item) => {
        const lat = Number(item.lat);
        const lng = Number(item.lng);
        if (!isValidCoords(lat, lng)) return;

        const position = new maps.LatLng(lat, lng);
        const marker = new maps.Marker({ position, title: item.name });
        marker.setMap(mapInstance);

        maps.event.addListener(marker, "click", () => {
            const numericPrice = Number(item.priceMan);
            const priceText = Number.isFinite(numericPrice)
                ? `${numericPrice.toLocaleString("ko-KR")}만원`
                : "가격 정보 없음";

            infoWindow?.setContent(`
                <div style="padding:12px;min-width:180px;font-size:13px;line-height:1.6;">
                    <strong>${escapeMapHTML(item.name)}</strong>
                    <div>${escapeMapHTML(item.district)}</div>
                    <div>${escapeMapHTML(item.type)} · ${escapeMapHTML(item.dealType)}</div>
                    <strong style="color:#2563eb;">${priceText}</strong>
                </div>
            `);
            infoWindow?.open(mapInstance, marker);
        });

        propertyMarkers.push(marker);
    });
}
