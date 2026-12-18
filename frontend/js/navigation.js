export function initNavigation() {
  const triggers = Array.from(document.querySelectorAll("[data-target]"));
  const navIndicators = Array.from(
    document.querySelectorAll(".sidebar .nav-item, .bottom-nav button")
  );

  function setActive(targetId) {
    navIndicators.forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.target === targetId);
    });
  }

  triggers.forEach((btn) => {
    btn.addEventListener("click", () => {
      const targetId = btn.dataset.target;
      const el = document.getElementById(targetId);
      if (!el) return;
      setActive(targetId);
      el.scrollIntoView({ behavior: "smooth", block: "start" });
    });
  });

  const sections = ["sec-dashboard", "sec-statistics", "sec-search", "sec-recommend", "sec-public", "sec-favorites", "sec-ai"]
    .map((id) => document.getElementById(id))
    .filter(Boolean);

  const observer = new IntersectionObserver(
    (entries) => {
      const visible = entries
        .filter((e) => e.isIntersecting)
        .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
      if (visible.length > 0) {
        setActive(visible[0].target.id);
      }
    },
    { rootMargin: "-15% 0px -65% 0px", threshold: 0.05 }
  );

  sections.forEach((sec) => observer.observe(sec));

  // initNavigation() 안쪽에서 실행되도록 배치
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
