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
// 실거래 군집 표시용
let transactionClusterer = null;
let transactionGeocodeCache = new Map();
let infoWindow = null;
let sdkPromise = null;
let controlsBound = false;
let currentCoords = { ...DEFAULT_COORDS };
let transactionRadius = 1000; // 실거래 검색 반경: 1km
let latestTransactions = [];
let hasReferenceLocation = false; // 실제 GPS 또는 사용자가 지정한 기준 위치 여부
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
        script.src = `https://dapi.kakao.com/v2/maps/sdk.js?appkey=${encodeURIComponent(appKey)}&autoload=false&libraries=services,clusterer`;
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
    hasReferenceLocation = true;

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
            if (latestTransactions.length > 0) {
                updateTransactions(latestTransactions);
            }
            setMapMessage(
                `기준 위치가 이동되었습니다 (${currentCoords.lat.toFixed(4)}, ${currentCoords.lng.toFixed(4)}).`
            );
        });
    } else {
        userMarker.setPosition(position);
        userMarker.setMap(mapInstance);
    }

    if (latestTransactions.length > 0) {
        updateTransactions(latestTransactions);
    }
}

// GPS 기준 위치와 실거래 위치 사이의 거리 계산 (미터)
function calculateDistance(lat1, lng1, lat2, lng2) {
    const EARTH_RADIUS = 6371000;

    const toRadians = (degrees) => degrees * Math.PI / 180;

    const dLat = toRadians(lat2 - lat1);
    const dLng = toRadians(lng2 - lng1);

    const a =
        Math.sin(dLat / 2) ** 2 +
        Math.cos(toRadians(lat1)) *
        Math.cos(toRadians(lat2)) *
        Math.sin(dLng / 2) ** 2;

    return EARTH_RADIUS * 2 * Math.atan2(
        Math.sqrt(a),
        Math.sqrt(1 - a)
    );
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
        updateTransactions,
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
// 실거래 주소를 카카오 좌표로 변환
function geocodeTransactionAddress(address, geocoder, maps) {
    if (!address) return Promise.resolve(null);

    if (transactionGeocodeCache.has(address)) {
        return transactionGeocodeCache.get(address);
    }

    const promise = new Promise((resolve) => {
        geocoder.addressSearch(address, (result, status) => {
            if (
                status === maps.services.Status.OK &&
                result.length > 0
            ) {
                resolve({
                    lat: Number(result[0].y),
                    lng: Number(result[0].x)
                });
            } else {
                resolve(null);
            }
        });
    });

    transactionGeocodeCache.set(address, promise);
    return promise;
}


// 실거래 데이터를 지도에 군집으로 표시
async function updateTransactions(transactions) {
    if (
        !mapInstance ||
        !Array.isArray(transactions) ||
        !window.kakao?.maps?.services ||
        !window.kakao?.maps?.MarkerClusterer
    ) {
        return;
    }

    const maps = window.kakao.maps;
    latestTransactions = transactions;

    const geocoder = new maps.services.Geocoder();

    infoWindow?.close();

    if (!transactionClusterer) {
        transactionClusterer = new maps.MarkerClusterer({
            map: mapInstance,
            averageCenter: true,
            minLevel: 5,
            disableClickZoom: false
        });
    }

    transactionClusterer.clear();

    // 같은 주소의 거래는 하나의 위치로 묶습니다.
    const addressGroups = new Map();

    transactions.forEach((item) => {
        if (
            item.isCurrentListing === true ||
            item.dataType !== "actual_transaction"
        ) {
            return;
        }

        const original = item.original || {};

        const roadName = item.roadAddress || original.roadnm || "";
        const dong = item.dong || original.umdNm || "";
        const jibun = item.jibun || original.jibun || "";

        let address = "";

        if (roadName) {
            address = roadName.startsWith("부산광역시")
                ? roadName
                : `부산광역시 해운대구 ${roadName}`;
        } else if (dong && jibun) {
            address = `부산광역시 해운대구 ${dong} ${jibun}`;
        }

        if (!address) return;

        if (!addressGroups.has(address)) {
            addressGroups.set(address, []);
        }

        addressGroups.get(address).push(item);
    });

    const markers = [];
    let successCount = 0;

    for (const [address, items] of addressGroups) {
        const coords = await geocodeTransactionAddress(
            address,
            geocoder,
            maps
        );

        if (!coords || !isValidCoords(coords.lat, coords.lng)) {
            continue;
        }

        // 기준 위치가 지정된 경우에만 반경 검색 적용
        if (hasReferenceLocation) {
            const distance = calculateDistance(
                currentCoords.lat,
                currentCoords.lng,
                coords.lat,
                coords.lng
            );

            if (distance > transactionRadius) {
                continue;
            }
        }

        const position = new maps.LatLng(coords.lat, coords.lng);

        const marker = new maps.Marker({
            position,
            title: items[0].name || "실거래 단지"
        });

        markers.push(marker);
        successCount++;

        maps.event.addListener(marker, "click", () => {
            window.dispatchEvent(
                new CustomEvent("landscope:map-transactions-selected", {
                    detail: { items }
                })
            );

            const transactionHTML = items
                .slice(0, 8)
                .map((item) => {
                    const price = Number(
                        item.priceMan ?? item.depositMan
                    );

                    const priceText = Number.isFinite(price)
                        ? `${price.toLocaleString("ko-KR")}만원`
                        : "가격 확인 불가";

                    const monthly = Number(item.monthlyRentMan) || 0;

                    return `
                        <div style="border-top:1px solid #eee;padding:7px 0;">
                            <strong>${escapeMapHTML(item.dealDate || "")}</strong>
                            <div>
                                ${escapeMapHTML(item.dealType || "")}
                                · ${priceText}
                                ${monthly > 0
                            ? ` / 월 ${monthly.toLocaleString("ko-KR")}만원`
                            : ""}
                            </div>
                            <div>
                                ${escapeMapHTML(item.area || "")}㎡
                                · ${escapeMapHTML(item.floor || "")}층
                            </div>
                        </div>
                    `;
                })
                .join("");

            infoWindow?.setContent(`
                <div style="padding:12px;width:230px;max-height:280px;overflow-y:auto;font-size:12px;line-height:1.6;">
                    <strong style="font-size:14px;">
                        ${escapeMapHTML(items[0].name || "단지명 미확인")}
                    </strong>
                    <div>${escapeMapHTML(address)}</div>
                    <div style="margin-top:5px;color:#059669;">
                        실거래 기록 ${items.length}건
                    </div>
                    ${transactionHTML}
                    ${items.length > 8
                    ? `<div>외 ${items.length - 8}건</div>`
                    : ""}
                    <div style="margin-top:7px;color:#888;">
                        국토교통부 실거래 기록 · 현재 매물 아님
                    </div>
                </div>
            `);

            infoWindow?.open(mapInstance, marker);
        });
    }

    transactionClusterer.addMarkers(markers);
    console.log("[군집 최종 등록 진단]", {
        markerCount: markers.length,
        clustererType: transactionClusterer?.constructor?.name,
        mapLevel: mapInstance?.getLevel(),
        mapReady: Boolean(mapInstance)
    });
    setMapMessage(
        `기준 위치 반경 ${transactionRadius / 1000}km 내 실거래 위치 ${successCount}개 / 전체 거래 기록 ${transactions.length}건`
    );

    console.log("[실거래 군집] 주소 그룹:", addressGroups.size);
    console.log("[실거래 군집] 좌표 변환 성공:", successCount);
}