import { askAI } from "../core/api.js";

function formatToolSources(tools = {}) {
  const sources = [];
  if (tools.weather) {
    sources.push(tools.weather.ok
      ? `${tools.weather.source} · ${tools.weather.time || "현재 관측"}`
      : `날씨 미조회: ${tools.weather.error}`);
  }
  if (tools.exchange) {
    sources.push(tools.exchange.ok
      ? `${tools.exchange.source} · ${tools.exchange.date || "기준일 미확인"}`
      : `환율 미조회: ${tools.exchange.error}`);
  }
  if (tools.nearby) {
    const categories = (tools.nearby.categories || [])
      .map((item) => `${item.category} ${item.places.length}곳`)
      .join(", ");
    sources.push(tools.nearby.ok
      ? `${tools.nearby.source} · ${categories}`
      : `주변 장소 미조회: ${tools.nearby.error}`);
  }
  if (tools.transactions) {
    sources.push(`${tools.transactions.source} · 실거래 ${tools.transactions.count}건`);
  }
  return sources;
}

function toTransactionContext(items) {
  return (Array.isArray(items) ? items : []).slice(0, 20).map((item) => ({
    name: item.name || "단지명 미확인",
    region: item.region || "",
    district: item.district || "",
    dealType: item.dealType || "",
    priceMan: Number(item.priceMan) || 0,
    monthlyRentMan: Number(item.monthlyRentMan) || 0,
    area: Number(item.area) || null,
    floor: Number(item.floor) || null,
    dealDate: item.dealDate || "",
    cancelled: Boolean(item.cancelled),
    isCurrentListing: Boolean(item.isCurrentListing),
    source: item.source || "국토교통부 실거래가 공개시스템",
  }));
}

export function initAiWidget({ getUserCoords = () => null, getTransactions = () => [] } = {}) {
  const widget = document.getElementById("aiWidget");
  const closeBtn = document.getElementById("aiCloseBtn");
  const startBtn = document.getElementById("aiStartBtn");
  const sectionStartBtn = document.getElementById("aiSectionStartBtn");
  const header = widget?.querySelector(".ai-widget-header");
  const body = widget?.querySelector(".ai-widget-body");
  if (!widget || !body || !header) return;

  // 1. 닫았을 때 다시 여는 버튼
  let openBtn = document.getElementById("aiOpenBtn");
  if (!openBtn) {
    openBtn = document.createElement("button");
    openBtn.type = "button";
    openBtn.id = "aiOpenBtn";
    openBtn.className = "ai-open-btn";
    openBtn.textContent = "AI 상담";
    document.body.appendChild(openBtn);
  }
  openBtn.hidden = widget.classList.contains("is-open");

  // 2. 헤더에 크기 축소/확장(-/+) 버튼 추가
  let actions = header.querySelector(":scope > .ai-widget-actions");
  let sizeBtn = document.getElementById("aiToggleSizeBtn");
  if (!actions) {
    actions = document.createElement("div");
    actions.className = "ai-widget-actions";

    sizeBtn = document.createElement("button");
    sizeBtn.type = "button";
    sizeBtn.id = "aiToggleSizeBtn";
    sizeBtn.setAttribute("aria-label", "크기 접기/펴기");
    sizeBtn.textContent = "−";

    actions.appendChild(sizeBtn);
    if (closeBtn) {
      closeBtn.remove();
      actions.appendChild(closeBtn);
    }
    header.appendChild(actions);
  }

  // 3. 하단 드래그 크기 조절 핸들 (중복 생성 방지)
  let resizeHandle = widget.querySelector(":scope > .ai-resize-handle");
  if (!resizeHandle) {
    resizeHandle = document.createElement("div");
    resizeHandle.className = "ai-resize-handle";
    resizeHandle.setAttribute("aria-label", "창 크기 조절");
    widget.appendChild(resizeHandle);
  }

  function setOpen(isOpen) {
    widget.classList.toggle("is-open", isOpen);
    openBtn.hidden = isOpen;
  }

  function openChatPanel() {
    setOpen(true);
    widget.classList.remove("is-compact");
    widget.style.height = "";
    if (sizeBtn) sizeBtn.textContent = "−";
    widget.classList.add("is-chatting");

    if (startBtn) startBtn.style.display = "none";
    const introText = body.querySelector(":scope > p");
    if (introText) introText.style.display = "none";

    let panel = body.querySelector(".ai-chat-panel");
    if (!panel) {
      panel = document.createElement("div");
      panel.className = "ai-chat-panel";
      panel.innerHTML = `
        <div id="aiMessages" class="ai-messages"></div>
        <form id="aiForm" class="ai-form">
          <input
            id="aiInput"
            type="text"
            placeholder="예: 부산 남구 5억 이하 아파트 검색 조건 정리해줘"
            autocomplete="off"
          />
          <button type="submit">전송</button>
        </form>
      `;
      body.appendChild(panel);

      const form = panel.querySelector("#aiForm");
      const input = panel.querySelector("#aiInput");
      const messages = panel.querySelector("#aiMessages");
      const conversation = [];

      const scrollDown = () => {
        messages.scrollTop = messages.scrollHeight;
      };

      const addMsg = (role, text) => {
        const el = document.createElement("div");
        el.className = `ai-msg ai-msg--${role}`;
        el.textContent = text;
        messages.appendChild(el);
        scrollDown();
        return el;
      };

      addMsg("assistant", "무엇을 도와드릴까요?");

      form.addEventListener("submit", async (e) => {
        e.preventDefault();
        const prompt = input.value.trim();
        if (!prompt) return;

        addMsg("user", prompt);
        input.value = "";
        input.disabled = true;
        const replyEl = addMsg("assistant", "답변 생성 중...");

        try {
          const coords = getUserCoords();
          const data = await askAI(prompt, {
            history: conversation.slice(-8),
            latitude: coords?.lat,
            longitude: coords?.lng,
            transactions: toTransactionContext(getTransactions()),
          });
          if (!data.ok) throw new Error(data.answer || "AI 응답을 받지 못했습니다.");
          const answer = data.answer || "응답을 받지 못했습니다.";
          const sourceNotes = formatToolSources(data.tools);
          replyEl.textContent = sourceNotes.length
            ? `${answer}\n\n자료 확인: ${sourceNotes.join(" · ")}`
            : answer;
          conversation.push(
            { role: "user", content: prompt },
            { role: "assistant", content: answer }
          );
        } catch (err) {
          replyEl.textContent = `연결 오류: ${err.message}`;
        } finally {
          input.disabled = false;
          input.focus();
          scrollDown();
        }
      });
    }

    panel.style.display = "flex";
    panel.querySelector("#aiInput")?.focus();
  }

  // 버튼 이벤트
  openBtn.addEventListener("click", () => setOpen(true));
  closeBtn?.addEventListener("click", (e) => {
    e.stopPropagation();
    setOpen(false);
  });
  sizeBtn?.addEventListener("click", (e) => {
    e.stopPropagation();
    const compact = widget.classList.toggle("is-compact");
    sizeBtn.textContent = compact ? "+" : "−";
    if (compact) {
      widget.style.height = "";
    }
  });

  startBtn?.addEventListener("click", openChatPanel);
  sectionStartBtn?.addEventListener("click", openChatPanel);

  // 4. 헤더 드래그 이동 (마우스 & 터치)
  let moveState = null;
  header.style.touchAction = "none";
  header.style.cursor = "grab";

  header.addEventListener("pointerdown", (e) => {
    if (e.target.closest("button")) return;
    const rect = widget.getBoundingClientRect();
    moveState = { x: e.clientX - rect.left, y: e.clientY - rect.top };

    widget.style.left = `${rect.left}px`;
    widget.style.top = `${rect.top}px`;
    widget.style.right = "auto";
    widget.style.bottom = "auto";
    header.style.cursor = "grabbing";
    header.setPointerCapture(e.pointerId);
  });

  header.addEventListener("pointermove", (e) => {
    if (!moveState) return;
    const rect = widget.getBoundingClientRect();
    const maxX = Math.max(8, window.innerWidth - rect.width - 8);
    const maxY = Math.max(8, window.innerHeight - rect.height - 8);

    widget.style.left = `${Math.min(Math.max(8, e.clientX - moveState.x), maxX)}px`;
    widget.style.top = `${Math.min(Math.max(8, e.clientY - moveState.y), maxY)}px`;
  });

  const endMove = (e) => {
    if (!moveState) return;
    moveState = null;
    header.style.cursor = "grab";
    if (header.hasPointerCapture(e.pointerId)) {
      header.releasePointerCapture(e.pointerId);
    }
  };
  header.addEventListener("pointerup", endMove);
  header.addEventListener("pointercancel", endMove);

  // 5. 하단 드래그 크기 조절 (마우스 & 터치)
  let resizeState = null;

  resizeHandle.addEventListener("pointerdown", (e) => {
    e.stopPropagation();
    const rect = widget.getBoundingClientRect();
    resizeState = {
      startX: e.clientX,
      startY: e.clientY,
      startW: rect.width,
      startH: rect.height,
    };

    widget.style.left = `${rect.left}px`;
    widget.style.top = `${rect.top}px`;
    widget.style.right = "auto";
    widget.style.bottom = "auto";
    widget.style.width = `${rect.width}px`;
    widget.style.height = `${rect.height}px`;
    resizeHandle.setPointerCapture(e.pointerId);
  });

  resizeHandle.addEventListener("pointermove", (e) => {
    if (!resizeState) return;
    const minW = window.innerWidth <= 768 ? 220 : 260;
    const minH = 210;
    const left = parseFloat(widget.style.left) || 8;
    const top = parseFloat(widget.style.top) || 8;
    const maxW = Math.max(minW, window.innerWidth - left - 8);
    const maxH = Math.max(minH, window.innerHeight - top - 8);

    const nextW = Math.min(
      Math.max(minW, resizeState.startW + (e.clientX - resizeState.startX)),
      maxW
    );
    const nextH = Math.min(
      Math.max(minH, resizeState.startH + (e.clientY - resizeState.startY)),
      maxH
    );

    widget.style.width = `${nextW}px`;
    widget.style.height = `${nextH}px`;

    const messages = widget.querySelector("#aiMessages");
    if (messages) messages.scrollTop = messages.scrollHeight;
  });

  const endResize = (e) => {
    if (!resizeState) return;
    resizeState = null;
    if (resizeHandle.hasPointerCapture(e.pointerId)) {
      resizeHandle.releasePointerCapture(e.pointerId);
    }
  };
  resizeHandle.addEventListener("pointerup", endResize);
  resizeHandle.addEventListener("pointercancel", endResize);
}
