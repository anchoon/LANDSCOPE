export function initBannerSlider({ intervalMs = 4000 } = {}) {
  const slider = document.getElementById("bannerSlider");
  const track = document.getElementById("bannerTrack");
  const prevBtn = document.getElementById("prevSlide");
  const nextBtn = document.getElementById("nextSlide");
  if (!slider || !track) return;

  const slides = track.children;
  const total = slides.length;
  if (total <= 1) return;

  let index = 0;
  let timer = null;

  const goTo = (nextIndex) => {
    index = (nextIndex + total) % total;
    track.style.transform = `translateX(-${index * 100}%)`;
  };

  const startAuto = () => {
    stopAuto();
    timer = setInterval(() => goTo(index + 1), intervalMs);
  };

  const stopAuto = () => {
    if (timer) clearInterval(timer);
    timer = null;
  };

  prevBtn?.addEventListener("click", () => {
    goTo(index - 1);
    startAuto();
  });

  nextBtn?.addEventListener("click", () => {
    goTo(index + 1);
    startAuto();
  });

  slider.addEventListener("pointerenter", stopAuto);
  slider.addEventListener("pointerleave", startAuto);

  startAuto();
}
