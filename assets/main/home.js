"use strict";
window.midgeHome = (() => {
  const showIntroOnLoad = document.body.dataset.showIntroOnLoad === "on";
  const playTutorial = document.body.dataset.playTutorial === "on";
  const frame = document.getElementById("home-frame");
  const screen = document.getElementById("screen");
  const viewport = document.getElementById("viewport");
  const siteTitle = document.getElementById("site-title");
  const origin = location.protocol === "file:" ? "null" : location.origin;
  const targetOrigin = origin === "null" ? "*" : origin;
  const enterSound = window.midgeSound.audio("./assets/audio/enter.wav");
  let phase = "game";
  let tutorialLoaded = false;
  const curtain = document.getElementById("home-fade");
  let fadeAnimation;
  function cancelFade() {
    fadeAnimation?.cancel();
    fadeAnimation = undefined;
    curtain.hidden = true;
  }
  async function finishTutorial() {
    if (fadeAnimation) return;
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) {
      enterGame();
      return;
    }
    frame.contentWindow.postMessage({ type: "midge-page-fade-out" }, targetOrigin);
    curtain.hidden = false;
    const fade = (from, to) => curtain.animate([{opacity: from}, {opacity: to}],
      { duration: 1000, easing: "ease-in-out", fill: "forwards" });
    try {
      fadeAnimation = fade(0, 1);
      await fadeAnimation.finished;
      enterGame();
      fadeAnimation.cancel();
      fadeAnimation = fade(1, 0);
      await fadeAnimation.finished;
      cancelFade();
    } catch (error) {
      if (error.name !== "AbortError") throw error;
    }
  }

  function notify() {
    window.dispatchEvent(new Event("midge-home-state"));
  }

  function focus() {
    if (phase === "tutorial" && tutorialLoaded)
      frame.focus({ preventScroll: true });
    else if (phase === "game") viewport.focus({ preventScroll: true });
    else screen.focus({ preventScroll: true });
  }

  function showIntro() {
    viewport.inert = true;
    document.body.classList.add("home-waiting");
    frame.title = "게임 시작 대기";
    frame.src = "./intro.html";
    frame.hidden = false;
  }

  function goHome() {
    cancelFade();
    enterSound.pause();
    phase = "intro";
    tutorialLoaded = false;
    window.midgeMinigame.cancel();
    window.midgeWorld.reset();
    window.midgeLife.reset();
    showIntro();
    notify();
    focus();
  }

  function enterGame() {
    frame.hidden = true;
    frame.removeAttribute("src");
    window.midgeBitmapText.draw(
      siteTitle.querySelector("canvas"),
      siteTitle.getAttribute("aria-label"),
    );
    phase = "game";
    viewport.inert = false;
    document.body.classList.remove("home-waiting");
    notify();
    focus();
  }

  function start() {
    if (
      phase !== "intro" ||
      window.midgeAdmin?.paused ||
      window.midgeController.diagnostics.panelVisible
    )
      return;
    window.midgeWind.start();
    enterSound.currentTime = 0;
    enterSound.play().catch(() => {});
    if (!playTutorial) {
      enterGame();
      return;
    }
    phase = "tutorial";
    frame.title = "하루살이 비행 연습";
    frame.src = "./tutorial.html?opening=1&v=3";
    notify();
  }

  function isTutorialMessage(event) {
    return (
      phase === "tutorial" &&
      event.source === frame.contentWindow &&
      event.origin === origin
    );
  }

  frame.addEventListener("load", () => {
    if (phase !== "tutorial") return;
    tutorialLoaded = true;
    if (!window.midgeController.diagnostics.panelVisible) focus();
  });

  window.addEventListener("message", (event) => {
    if (!isTutorialMessage(event)) return;
    if (event.data?.type === "midge-tutorial-idle") goHome();
    else if (event.data?.type === "midge-tutorial-complete") finishTutorial();
  });

  document.getElementById("home-button")?.addEventListener("click", goHome);
  if (showIntroOnLoad) {
    phase = "intro";
    showIntro();
  }
  return {
    get waiting() {
      return phase !== "game";
    },
    start,
    goHome,
    focus,
    isTutorialMessage,
    sendWheelInput(wheels) {
      if (phase !== "tutorial" || !tutorialLoaded) return;
      frame.contentWindow.postMessage(
        { type: "midge-wheel-input", ...wheels },
        targetOrigin,
      );
    },
  };
})();
