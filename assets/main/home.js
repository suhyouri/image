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
  let phase = "game";
  let tutorialLoaded = false;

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
    if (isTutorialMessage(event) && event.data?.type === "midge-tutorial-complete")
      enterGame();
  });

  document.getElementById("home-button").addEventListener("click", goHome);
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
