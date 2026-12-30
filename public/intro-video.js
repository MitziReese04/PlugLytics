// Homepage "What is PlugLytics?" video: a large play button, chapter links,
// and a hero button that scrolls down to the video and starts it.
(() => {
  const video = document.getElementById("intro-video");
  if (!video) return;
  const frame = video.closest(".intro-video-frame");
  const playButton = frame.querySelector(".intro-video-play");
  const chapterButtons = [...document.querySelectorAll("[data-chapter]")];
  const chapterTimes = chapterButtons.map((button) => Number(button.dataset.chapter));

  // Without this script the video keeps its own controls; with it, a large play button shows first.
  video.controls = false;
  playButton.hidden = false;

  function play(at) {
    if (Number.isFinite(at)) {
      if (video.readyState > 0) video.currentTime = at;
      else video.addEventListener("loadedmetadata", () => { video.currentTime = at; }, { once: true });
    }
    frame.classList.add("is-playing");
    video.controls = true;
    const started = video.play();
    if (started) started.catch(() => { video.controls = true; });
  }

  function showFrame() {
    const box = frame.getBoundingClientRect();
    if (box.top < 0 || box.bottom > window.innerHeight) {
      const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      document.getElementById("what-is-pluglytics").scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
    }
  }

  playButton.addEventListener("click", () => play());
  chapterButtons.forEach((button, index) => {
    button.addEventListener("click", () => { showFrame(); play(chapterTimes[index]); });
  });
  document.querySelectorAll("[data-play-intro]").forEach((link) => {
    link.addEventListener("click", (event) => {
      event.preventDefault();
      showFrame();
      play();
    });
  });

  video.addEventListener("timeupdate", () => {
    let current = 0;
    chapterTimes.forEach((time, index) => { if (video.currentTime >= time) current = index; });
    chapterButtons.forEach((button, index) => {
      if (index === current) button.setAttribute("aria-current", "true");
      else button.removeAttribute("aria-current");
    });
  });

  video.addEventListener("ended", () => {
    frame.classList.remove("is-playing");
    video.controls = false;
    playButton.querySelector(".intro-video-play-label").innerHTML = "Watch again <small>3:38</small>";
    playButton.setAttribute("aria-label", "Watch the video again: What is PlugLytics? 3 minutes 38 seconds");
  });
})();
