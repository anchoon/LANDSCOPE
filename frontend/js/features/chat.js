const MAX_VISIBLE_MESSAGES = 200;

export function initAnonymousChat() {
  const connectButton = document.getElementById("chatConnectBtn");
  const status = document.getElementById("chatStatus");
  const presence = document.getElementById("chatPresence");
  const messages = document.getElementById("chatMessages");
  const form = document.getElementById("chatForm");
  const input = document.getElementById("chatInput");
  const sendButton = form?.querySelector("button[type='submit']");
  if (!connectButton || !status || !presence || !messages || !form || !input || !sendButton) return;

  let socket = null;

  function addMessage(kind, text, author = "", sentAt = "") {
    const row = document.createElement("div");
    row.className = `chat-message chat-message--${kind}`;

    if (kind === "system") {
      row.textContent = text;
    } else {
      const meta = document.createElement("span");
      meta.className = "chat-message-meta";
      meta.textContent = [author, sentAt].filter(Boolean).join(" · ");
      const body = document.createElement("span");
      body.textContent = text;
      row.append(meta, body);
    }

    messages.appendChild(row);
    while (messages.childElementCount > MAX_VISIBLE_MESSAGES) {
      messages.firstElementChild.remove();
    }
    messages.scrollTop = messages.scrollHeight;
  }

  function setFormEnabled(enabled) {
    input.disabled = !enabled;
    sendButton.disabled = !enabled;
  }

  function connect() {
    if (document.getElementById("aiWidget")?.classList.contains("is-open")) {
      document.getElementById("aiCloseBtn")?.click();
    }
    if (socket?.readyState === WebSocket.OPEN) {
      socket.close(1000, "user left");
      connectButton.disabled = true;
      return;
    }
    if (socket?.readyState === WebSocket.CONNECTING) return;

    const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
    socket = new WebSocket(`${protocol}//${window.location.host}/api/chat/ws`);
    connectButton.disabled = true;
    status.textContent = "채팅방 연결 중...";
    setFormEnabled(false);

    socket.addEventListener("open", () => {
      status.textContent = "익명 채팅 연결됨";
      connectButton.textContent = "채팅 나가기";
      connectButton.disabled = false;
      setFormEnabled(true);
      input.focus();
    });

    socket.addEventListener("message", (event) => {
      let payload;
      try {
        payload = JSON.parse(event.data);
      } catch (error) {
        console.warn("채팅 서버에서 올바르지 않은 메시지를 받았습니다.", error);
        return;
      }

      if (payload.type === "welcome") {
        const nickname = payload.nickname;
        presence.textContent = `${payload.activeUsers}명 접속 중`;
        addMessage("system", `${nickname} 이름으로 입장했습니다.`);
      } else if (payload.type === "presence") {
        presence.textContent = `${payload.activeUsers}명 접속 중`;
      } else if (payload.type === "message") {
        addMessage("user", payload.content, payload.nickname, payload.sentAt);
      } else if (payload.type === "error") {
        addMessage("system", payload.message || "메시지를 처리하지 못했습니다.");
      }
    });

    socket.addEventListener("error", () => {
      status.textContent = "채팅 서버에 연결할 수 없습니다.";
      setFormEnabled(false);
    });

    socket.addEventListener("close", () => {
      socket = null;
      status.textContent = "채팅 연결이 종료되었습니다.";
      connectButton.textContent = "다시 참여";
      connectButton.disabled = false;
      setFormEnabled(false);
    });
  }

  connectButton.addEventListener("click", connect);
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const content = input.value.trim();
    if (!content || socket?.readyState !== WebSocket.OPEN) return;
    socket.send(JSON.stringify({ type: "message", content }));
    input.value = "";
  });

  window.addEventListener("pagehide", () => socket?.close(1000, "page closed"), { once: true });
}
