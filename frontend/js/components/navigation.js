export function initNavigation() {
  if (window.__landscopeNavInitialized) return;
  window.__landscopeNavInitialized = true;

  const sections = Array.from(document.querySelectorAll(".scroll-section")).filter(
    (s) => s.id !== "sec-chat"
  );
  const navItems = Array.from(
    document.querySelectorAll(".sidebar .nav-item, .bottom-nav button")
  );
  let isProgrammaticScroll = false;
  let scrollUnlockTimer = null;

  function setActiveNav(targetId) {
    navItems.forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.target === targetId);
    });
  }

  function scrollToSection(targetId, behavior = "smooth") {
    if (targetId === "sec-map") targetId = "dashboardMapBlock";
    if (targetId === "sec-chat") {
      if (document.getElementById("aiWidget")?.classList.contains("is-open")) {
        document.getElementById("aiCloseBtn")?.click();
      }
      document.getElementById("dockChat")?.click();
      return;
    }

    const targetEl = document.getElementById(targetId);
    if (!targetEl) return;

    const sectionId = targetEl.classList.contains("scroll-section")
      ? targetEl.id
      : "sec-dashboard";

    setActiveNav(sectionId);
    isProgrammaticScroll = true;
    clearTimeout(scrollUnlockTimer);

    targetEl.hidden = false;
    targetEl.scrollIntoView({ behavior, block: "start" });

    scrollUnlockTimer = setTimeout(() => {
      isProgrammaticScroll = false;
      syncActiveByScroll();
    }, behavior === "smooth" ? 650 : 50);

    const slug = sectionId.replace(/^sec-/, "");
    const nextHash = `#${slug}`;
    if (window.location.hash !== nextHash) {
      history.replaceState(null, "", nextHash);
    }

    document.dispatchEvent(new CustomEvent("view:show", { detail: { id: sectionId } }));
  }

  document.addEventListener("click", (e) => {
    const trigger = e.target.closest("[data-target]");
    if (!trigger) return;

    const targetId = trigger.dataset.target;
    if (!targetId) return;

    e.preventDefault();
    scrollToSection(targetId, "smooth");
  });

  function syncActiveByScroll() {
    if (isProgrammaticScroll || !sections.length) return;

    // 문서 최하단에 가까우면 마지막 섹션 기준 보정
    const doc = document.documentElement;
    const atBottom = window.scrollY + window.innerHeight >= doc.scrollHeight - 24;
    if (atBottom) {
      const last = sections[sections.length - 1];
      if (last) setActiveNav(last.id);
      return;
    }

    let currentId = sections[0].id;
    for (const sec of sections) {
      const rect = sec.getBoundingClientRect();
      if (rect.top <= 140) {
        currentId = sec.id;
      }
    }
    setActiveNav(currentId);
  }

  window.addEventListener("scroll", syncActiveByScroll, { passive: true });
  window.addEventListener("hashchange", () => {
    const slug = window.location.hash.replace(/^#/, "") || "dashboard";
    const id = `sec-${slug}`;
    if (document.getElementById(id)) {
      scrollToSection(id, "auto");
    }
  });

  const initialSlug = window.location.hash.replace(/^#/, "") || "dashboard";
  const initialId = `sec-${initialSlug}`;
  if (initialSlug !== "dashboard" && document.getElementById(initialId)) {
    scrollToSection(initialId, "auto");
  } else {
    syncActiveByScroll();
  }

  // 서비스 카드 미세 틸트 효과
  const serviceCards = Array.from(document.querySelectorAll(".service-card"));
  serviceCards.forEach((card) => {
    card.addEventListener("mousemove", (e) => {
      const r = card.getBoundingClientRect();
      const rx = ((e.clientY - r.top) / r.height - 0.5) * -3;
      const ry = ((e.clientX - r.left) / r.width - 0.5) * 3;
      card.style.transform = `perspective(600px) rotateX(${rx.toFixed(1)}deg) rotateY(${ry.toFixed(1)}deg) translateY(-2px)`;
    });

    card.addEventListener("mouseleave", () => {
      card.style.transform = "";
    });
  });
}
