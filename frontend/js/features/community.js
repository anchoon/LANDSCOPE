export function initCommunity() {
  const tabs = document.querySelectorAll("[data-community-tab]");
  const panels = document.querySelectorAll("[data-community-panel]");
  const openChatButton = document.getElementById("communityChatOpenBtn");
  const dockChat = document.getElementById("dockChat");

  if (!tabs.length || !panels.length) return;

  function activateTab(name) {
    tabs.forEach((tab) => {
      const active = tab.dataset.communityTab === name;
      tab.classList.toggle("active", active);
      tab.setAttribute("aria-selected", String(active));
      tab.setAttribute("tabindex", active ? "0" : "-1");
    });

    panels.forEach((panel) => {
      panel.hidden = panel.dataset.communityPanel !== name;
    });
  }

  tabs.forEach((tab, index) => {
    tab.addEventListener("click", () => {
      activateTab(tab.dataset.communityTab);
    });

    tab.addEventListener("keydown", (event) => {
      if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;

      event.preventDefault();

      let nextIndex = index;

      if (event.key === "ArrowRight") nextIndex = (index + 1) % tabs.length;
      if (event.key === "ArrowLeft") nextIndex = (index - 1 + tabs.length) % tabs.length;
      if (event.key === "Home") nextIndex = 0;
      if (event.key === "End") nextIndex = tabs.length - 1;

      tabs[nextIndex].focus();
      activateTab(tabs[nextIndex].dataset.communityTab);
    });
  });

  openChatButton?.addEventListener("click", () => {
    if (dockChat) dockChat.click();
  });

  const categoryButtons = document.querySelectorAll("[data-board-category]");
  categoryButtons.forEach((button) => {
    button.addEventListener("click", () => {
      categoryButtons.forEach((item) => item.classList.remove("active"));
      button.classList.add("active");
    });
  });

  const boardWriteButton = document.getElementById("boardWriteBtn");
  const boardWriteForm = document.getElementById("boardWriteForm");
  const boardWriteCancelButton = document.getElementById("boardWriteCancelBtn");
  const boardPostForm = document.getElementById("boardPostForm");

  const boardToolbar = document.querySelector(".board-toolbar");
  const boardSearch = document.querySelector(".board-search");
  const boardList = document.getElementById("boardPostList");
  const boardNotice = document.querySelector(".board-panel-notice");
  const boardSearchInput = document.getElementById("boardSearchInput");
  const boardEmptyTitle = boardList?.querySelector(".board-empty strong");
  const boardEmptyDescription = boardList?.querySelector(".board-empty p");

  boardSearchInput?.addEventListener("input", () => {
    const hasQuery = boardSearchInput.value.trim().length > 0;

    if (boardEmptyTitle) {
      boardEmptyTitle.textContent = hasQuery
        ? "게시글 데이터가 아직 연결되지 않았습니다."
        : "아직 등록된 게시글이 없습니다.";
    }

    if (boardEmptyDescription) {
      boardEmptyDescription.textContent = hasQuery
        ? "게시글 데이터 연결 후 제목과 내용을 검색할 수 있습니다."
        : "주거 생활에 관한 첫 번째 이야기를 기다리고 있습니다.";
    }
  });

  function showBoardList() {
    if (boardWriteForm) boardWriteForm.hidden = true;
    if (boardToolbar) boardToolbar.hidden = false;
    if (boardSearch) boardSearch.hidden = false;
    if (boardList) boardList.hidden = false;
    if (boardNotice) boardNotice.hidden = false;
  }

  boardWriteButton?.addEventListener("click", () => {
    if (boardWriteForm) boardWriteForm.hidden = false;
    if (boardToolbar) boardToolbar.hidden = true;
    if (boardSearch) boardSearch.hidden = true;
    if (boardList) boardList.hidden = true;

    if (boardNotice) boardNotice.hidden = true;

    document.getElementById("boardPostTitle")?.focus();
  });

  boardWriteCancelButton?.addEventListener("click", () => {
    showBoardList();
  });

  boardPostForm?.addEventListener("submit", (event) => {
    event.preventDefault();
  });

  activateTab("board");
}



