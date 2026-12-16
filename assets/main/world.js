"use strict";
const PREVIEW_TRANSITION_01 = false; // true면 2단계 전환에 테스트용 타임라인 표시

window.midgeWorld = (() => {
  const paper = document.getElementById("paper");
  if (!paper) return;
  const WIDTH = paper.offsetWidth;
  const HEIGHT = paper.offsetHeight;
  const RADII = [750, 1500, 2250];
  const STAGE_LAST_SCENES = [5, 9, 14];
  // Only automatic chapter triggers are optional; scene entry wipes still run.
  const transitionTriggersEnabled = () => document.body.dataset.transitionTrigger !== "off";
  const TRIGGER_RADIUS = 28;
  const DIALOGUE_FALLBACK_COLUMNS = 21;
  const TRIGGER_PAGE_DELAY_MS = 300; // 마지막 글자가 나온 뒤 다음 페이지까지
  const DIALOGUE_CLOSE_MIN_MS = 70; // 자막을 닫기 전 최소 대기 시간
  const DIALOGUE_CLOSE_MS_PER_LETTER = 95; // 마지막 페이지의 글자당 대기 시간
  const chapterTransitions = {
    2: "./transition_01.html?v=no-background-audio17",
    3: "./transition_02.html?v=movie-captions1",
    4: "./transition_03.html?v=instant-title2",
    ending: "./ending.html?v=intro-return2",
  };
  const TEXTS = Array.from({ length: 4 }, (_, index) =>
    (window.MIDGE_TEXTS[`stage${index + 1}`] || [])
      .map((entry) => (typeof entry === "string" ? { text: entry } : entry))
      .filter((entry) => entry.text.trim()),
  );
  const layer = document.getElementById("discoveries");
  const dialogue = document.getElementById("dialogue");
  const textElement = document.getElementById("dialogue-text");
  const line = document.getElementById("dialogue-line");
  const screen = document.getElementById("screen");
  const chapterFrame = document.getElementById("chapter-transition");
  const endingFade = document.getElementById("ending-fade");
  const endingFadeDurationMs = 5000;
  let endingFadeAnimation = null;
  let endingFadeToken = 0;
  let endingFadeOutReady = Promise.resolve();
  const previewButton = document.getElementById("chapter-preview-button");
  const transitionCanvas = document.getElementById("transition-overlay");
  const transitionContext = transitionCanvas.getContext("2d");
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  const bayer = [
    0, 32, 8, 40, 2, 34, 10, 42, 48, 16, 56, 24, 50, 18, 58, 26, 12, 44, 4, 36,
    14, 46, 6, 38, 60, 28, 52, 20, 62, 30, 54, 22, 3, 35, 11, 43, 1, 33, 9, 41,
    51, 19, 59, 27, 49, 17, 57, 25, 15, 47, 7, 39, 13, 45, 5, 37, 63, 31, 55,
    23, 61, 29, 53, 21,
  ];
  const points = [];
  let open = false,
    transition = null,
    previousFocus = null;
  const playedChapters = new Set();
  let currentStage = 1,
    previousStage = 1,
    endingExitPending = false,
    activeChapter,
    chapterReady = false,
    chapterTimeout;
  let chapterLoaded = false, chapterSignaled = false;
  let closeTimer = null,
    currentPoint = null,
    cancelDialogueTyping;
  let dialoguePages = [],
    dialoguePage = 0;
  let dialogueSource = null;
  let currentX = WIDTH / 2,
    currentY = HEIGHT / 2;
  function stageAt(x, y) {
    const radius = Math.hypot(x - WIDTH / 2, y - HEIGHT / 2);
    const index = RADII.findIndex((edge) => radius < edge);
    return index < 0 ? 4 : index + 1;
  }
  function setStage(stage) {
    if (stage === currentStage) return;
    const previous = currentStage;
    currentStage = stage;
    window.dispatchEvent(new CustomEvent("midge-stage-change", {
      detail: { stage, previous },
    }));
  }
  function dialogueColumns() {
    // Use layout pixels: #screen may be uniformly scaled by display.js.
    const style = getComputedStyle(line);
    const height = parseFloat(style.getPropertyValue("--subtitle-height")) || 36;
    const font = window.MIDGE_BITSY_FONT;
    const advance = font ? height * font.width / font.height : height;
    // Reserve the book marker on excerpt pages, including its italic overhang.
    const inset = line.classList.contains("hedva-quote") ? height + 8 + height * 0.22 : 0;
    return line.clientWidth > 0
      ? Math.max(1, Math.floor((line.clientWidth - inset) / advance))
      : DIALOGUE_FALLBACK_COLUMNS;
  }
  function dialogueRows(text, credit = false, columns = dialogueColumns()) {
    const rows = [];
    const letters = Array.from(text);
    let start = 0;
    while (start < letters.length) {
      let end = Math.min(start + columns, letters.length);
      // Keep trailing punctuation with the preceding text when possible.
      if (columns > 1 && /^[,.，。?!！？]+$/u.test(letters.slice(end).join(""))) end--;
      rows.push({ text: letters.slice(start, end).join("").trimEnd(), credit, start });
      start = end;
      while (/\s/u.test(letters[start] || "") && start < letters.length) start++;
    }
    return rows;
  }
  function paginateDialogue({ text, author }) {
    const pages = [];
    const columns = dialogueColumns();
    const rows = dialogueRows(text, false, columns);
    for (let i = 0; i < rows.length; i += 2) pages.push(rows.slice(i, i + 2));
    if (author) {
      for (const row of dialogueRows(author, true, columns)) {
        if (!pages.length || pages.at(-1).length === 2) pages.push([]);
        pages.at(-1).push(row);
      }
    }
    return pages;
  }
  function reflowDialogue() {
    if (!open || !dialogueSource) return;
    const first = dialoguePages[dialoguePage]?.[0];
    if (!first) return;
    cancelDialogueTyping?.();
    clearTimeout(closeTimer);
    // Previously read pages stay consumed; restart only the current page.
    dialogueSource = first.credit
      ? { text: "", author: Array.from(dialogueSource.author).slice(first.start).join("") }
      : { ...dialogueSource, text: Array.from(dialogueSource.text).slice(first.start).join("") };
    dialoguePages = paginateDialogue(dialogueSource);
    dialoguePage = 0;
    showDialoguePage();
  }
  if (window.ResizeObserver) new ResizeObserver(reflowDialogue).observe(line);
  else window.addEventListener("resize", reflowDialogue);
  function showDialoguePage() {
    closeTimer = null;
    const rows = dialoguePages[dialoguePage];
    line.classList.toggle(
      "excerpt-start",
      dialoguePage === 0 && line.classList.contains("hedva-quote"),
    );
    line.replaceChildren();
    const parts = rows.map(({ text, credit }) => {
      const row = document.createElement(credit ? "sup" : "div");
      const canvas = document.createElement("canvas");
      row.append(canvas);
      line.append(row);
      return [canvas, text];
    });
    const letters = rows.reduce(
      (total, row) => total + Array.from(row.text).length,
      0,
    );
    const isTextTrigger = currentPoint.kind === "text";
    const onPageTyped = () => {
      const hasNextPage = dialoguePage + 1 < dialoguePages.length;
      const delay =
        isTextTrigger && hasNextPage
          ? TRIGGER_PAGE_DELAY_MS
          : Math.max(
              DIALOGUE_CLOSE_MIN_MS,
              letters * DIALOGUE_CLOSE_MS_PER_LETTER,
            );
      closeTimer = setTimeout(advanceDialoguePage, delay);
    };
    cancelDialogueTyping = window.midgeBitmapText.type(parts, onPageTyped);
  }
  function advanceDialoguePage() {
    clearTimeout(closeTimer);
    dialoguePage++;
    if (dialoguePage < dialoguePages.length) showDialoguePage();
    else close(true);
  }
  function show(point) {
    point.armed = false;
    currentPoint = point;
    previousFocus = document.activeElement;
    const { text, author } = point.entry;
    const isExcerpt = author === "요하나 헤드바";
    textElement.textContent = isExcerpt
      ? `${author}의 책에서 발췌. ${text}`
      : author
        ? `${text} ${author}`
        : text;
    line.classList.toggle("hedva-quote", isExcerpt);
    const normalize = value => (value || "").trim().normalize("NFC").replace(/\s+/g, " ");
    dialogueSource = { text: normalize(text), author: isExcerpt ? "" : normalize(author) };
    dialogue.hidden = false;
    dialoguePages = paginateDialogue(dialogueSource);
    dialoguePage = 0;
    showDialoguePage();
    dialogue.hidden = false;
    open = true;
    document.body.classList.add("dialogue-open");
    dialogue.focus({ preventScroll: true });
    window.dispatchEvent(new Event("midge-text-trigger"));
    window.dispatchEvent(new Event("midge-dialogue"));
  }
  function close(finishedReading) {
    if (!open) return;
    cancelDialogueTyping?.();
    clearTimeout(closeTimer);
    closeTimer = null;
    dialogue.hidden = true;
    open = false;
    document.body.classList.remove("dialogue-open");
    const point = currentPoint;
    currentPoint = null;
    dialogueSource = null;
    complete(point);
    const isQuote = point.element.dataset.quote === "true";
    if (finishedReading || isQuote) {
      window.dispatchEvent(new CustomEvent("midge-story-read", { detail: { isQuote } }));
    }
    if (previousFocus?.isConnected && previousFocus !== document.body)
      previousFocus.focus({ preventScroll: true });
    window.dispatchEvent(new Event("midge-dialogue"));
  }
  dialogue.addEventListener("keydown", (event) => {
    if (event.key === "Enter" || event.key === "Escape") {
      event.preventDefault();
      if (event.key === "Escape") close(dialoguePage === dialoguePages.length - 1 && closeTimer !== null);
      else if (closeTimer !== null) advanceDialoguePage();
    }
  });
  function addPoint(point, label) {
    const element = document.createElement("button");
    element.type = "button";
    element.className = "discovery";
    element.dataset.stage = point.stage;
    element.dataset.kind = point.kind;
    const isQuote = point.kind === "text" && Boolean(point.entry.author?.trim());
    element.dataset.quote = String(isQuote);
    element.setAttribute("aria-label", label);
    element.style.left = `${point.x}px`;
    element.style.top = `${point.y}px`;
    element.style.setProperty("--twinkle-delay", `${-Math.random() * 0.8}s`);
    Object.assign(point, { element, visited: false, armed: true });
    points.push(point);
    element.addEventListener("click", () => activate(point));
    layer.append(element);
  }
  for (let stage = 1; stage <= 4; stage++) {
    TEXTS[stage - 1].forEach((entry, index, entries) => {
      const angle =
        stage === 1
          ? -Math.PI * 0.75 +
            ((index % 4) * Math.PI) / 2 +
            Math.floor(index / 4) * 0.3
          : -Math.PI * 0.75 + (index * Math.PI * 2) / entries.length;
      const ring =
        Math.floor(index / 4) / Math.max(1, Math.ceil(entries.length / 4) - 1);
      const radius = stage === 1 ? 150 + 445 * ring : RADII[stage - 2] + 340;
      addPoint(
        {
          kind: "text",
          stage,
          entry,
          x: WIDTH / 2 + Math.cos(angle) * radius,
          y: HEIGHT / 2 + Math.sin(angle) * radius,
        },
        `${stage}단계 이야기 ${index + 1} 열기`,
      );
    });
  }
  const scenes = [
    { id: "scene_01", title: "어깨 주사", x: 185, y: 140, color: "#59ff43" },
    { id: "scene_02", title: "병원", x: -230, y: -45, color: "#00ccff" },
    {
      id: "scene_03",
      title: "집에서 재활운동",
      x: 285,
      y: -125,
      color: "#371f5c",
    },
    { id: "scene_04", title: "밤", x: -510, y: 240, color: "#000000" },
    {
      id: "scene_05",
      title: "야외운동기구 하러가기",
      x: 510,
      y: -275,
      color: "#ff7a18",
    },
    {
      id: "scene_06",
      title: "타로카드 리딩",
      x: -805,
      y: -390,
      color: "#9900ff",
    },
    {
      id: "scene_07",
      title: "어느 병원에 갈까?",
      x: 830,
      y: 400,
      color: "#2d5228",
    },
    {
      id: "scene_08",
      title: "어떤 의사선생님이 나를 고쳐줄 수 있을까...",
      x: 1100,
      y: 530,
      color: "#a11117",
    },
    {
      id: "scene_09",
      title: "소원탑 쌓기",
      x: 2160,
      y: -920,
      color: "#7b756d",
    },
    { id: "scene_10", title: "수술실", x: 1920, y: -500, color: "#58647a" },
    { id: "scene_11", title: "더디다", x: 2080, y: -300, color: "#ffe34d" },
    { id: "scene_12", title: "거스러미", x: 2175, y: -90, color: "#ff0000" },
    { id: "scene_13", title: "통증을 설명하기", x: 2410, y: -345, color: "#2439e6" },
    { id: "scene_14", title: "하늘을 비난하기", x: 2730, y: -585, color: "#3479a4" },
    { id: "scene_15", title: "나를 우주의 점처럼 느끼기", x: 2730, y: -90, color: "#000000" },
    { id: "scene_17", title: "춤추기", x: 3040, y: 420, color: "#74ff92" },
  ];
  for (const { id, title, x, y, color } of scenes) {
    const number = Number(id.slice("scene_".length));
    const stageIndex = STAGE_LAST_SCENES.findIndex((last) => number <= last);
    const stage = stageIndex < 0 ? 4 : stageIndex + 1;
    const innerEdge = RADII[stage - 2] ?? 0;
    const outerEdge = RADII[stage - 1] ?? Infinity;
    // Leave room for the entire trigger inside the scene's stage ring.
    const padding = TRIGGER_RADIUS + 1;
    const radius = Math.max(
      innerEdge + padding,
      Math.min(outerEdge - padding, Math.hypot(x, y)),
    );
    const angle = Math.atan2(y, x);
    addPoint(
      {
        id,
        kind: "scene",
        stage,
        x: WIDTH / 2 + Math.cos(angle) * radius,
        y: HEIGHT / 2 + Math.sin(angle) * radius,
        entry: { text: title },
        color,
        destination: `./${id}.html${id === "scene_01" ? "?v=wheel-axes4" : id === "scene_02" ? "?v=wheel-dialogue2" : id === "scene_03" ? "?v=left-stop-right-move1" : id === "scene_04" ? "?v=wheel-choice30" : id === "scene_06" ? "?v=wheel-choice30" : id === "scene_07" ? "?v=wheel-lift-roll1" : id === "scene_08" ? "?v=wheel-choice30" : id === "scene_09" ? "?v=wheel-stone-rotate1" : id === "scene_10" ? "?v=wheel-intro-wipe1" : id === "scene_11" ? "?v=right-hand-steering1" : id === "scene_12" ? "?v=right-hand-steering1" : id === "scene_13" ? "?v=wheel-axes-score1" : id === "scene_14" ? "?v=wheel-seek-jump10s" : id === "scene_15" ? "?v=left-jump-right-steer1" : id === "scene_17" ? "?v=shared-wheel-input1" : ""}`,
      },
      `${title} 열기`,
    );
  }

  function randomizeStageOne() {
    const stagePoints = points.filter((point) => point.stage === 1);
    const positions = [];
    const innerRadius = 150;
    const outerRadius = RADII[0] - TRIGGER_RADIUS;
    const spacing = TRIGGER_RADIUS * 2 + 8;

    while (positions.length < stagePoints.length) {
      let position;
      for (let attempt = 0; attempt < 200; attempt++) {
        const angle = Math.random() * 2 * Math.PI;
        const radius = Math.sqrt(
          innerRadius ** 2 +
            Math.random() * (outerRadius ** 2 - innerRadius ** 2),
        );
        const x = WIDTH / 2 + Math.cos(angle) * radius;
        const y = HEIGHT / 2 + Math.sin(angle) * radius;
        if (
          positions.every(
            (other) => Math.hypot(x - other.x, y - other.y) >= spacing,
          )
        ) {
          position = { x, y };
          break;
        }
      }
      if (!position) return;
      positions.push(position);
    }

    stagePoints.forEach((point, index) => {
      const { x, y } = positions[index];
      point.x = x;
      point.y = y;
      point.element.style.left = `${x}px`;
      point.element.style.top = `${y}px`;
    });
  }
  randomizeStageOne();

  function cancelEndingFade() {
    endingFadeToken++;
    endingFadeAnimation?.cancel();
    endingFadeAnimation = null;
    endingFadeOutReady = Promise.resolve();
    endingFade.hidden = true;
    endingFade.style.removeProperty("opacity");
  }

  function startEndingFadeOut() {
    cancelEndingFade();
    endingFade.hidden = false;
    try {
      endingFadeAnimation = endingFade.animate(
        [{ opacity: 0 }, { opacity: 1 }],
        { duration: endingFadeDurationMs, easing: "ease-in-out", fill: "forwards" },
      );
      // Start fading the game immediately, independently of iframe loading.
      endingFadeOutReady = endingFadeAnimation.finished.catch(error => {
        if (error.name !== "AbortError") console.warn("엔딩 페이드아웃 실패", error);
      });
    } catch (error) {
      endingFade.style.opacity = "1";
      endingFadeOutReady = Promise.resolve();
      console.warn("엔딩 페이드아웃 실패", error);
    }
  }

  async function fadeIntoEnding(reveal) {
    const token = endingFadeToken;
    let revealed = false;
    const current = () => token === endingFadeToken &&
      activeChapter === "ending" && !chapterFrame.hidden;
    try {
      await endingFadeOutReady;
      if (!current()) return;
      reveal();
      revealed = true;
      // Keep black until the iframe has painted before fading the ending in.
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      if (!current()) return;
      const fadeOut = endingFadeAnimation;
      endingFadeAnimation = endingFade.animate(
        [{ opacity: 1 }, { opacity: 0 }],
        { duration: endingFadeDurationMs, easing: "ease-in-out", fill: "forwards" },
      );
      fadeOut?.cancel();
      await endingFadeAnimation.finished;
      if (current()) {
        cancelEndingFade();
        sendChapterMessage("midge-chapter-captions-start");
      }
    } catch (error) {
      if (error.name === "AbortError" || !current()) return;
      if (!revealed) reveal();
      cancelEndingFade();
      sendChapterMessage("midge-chapter-captions-start");
      console.warn("엔딩 페이드 전환 실패", error);
    }
  }

  function closeChapter() {
    cancelEndingFade();
    clearTimeout(chapterTimeout);
    activeChapter = undefined;
    chapterReady = chapterLoaded = chapterSignaled = false;
    if (chapterFrame.hidden) return;
    chapterFrame.hidden = true;
    chapterFrame.style.removeProperty("visibility");
    chapterFrame.removeAttribute("src");
    document.getElementById("viewport").focus({ preventScroll: true });
    window.dispatchEvent(new Event("midge-dialogue"));
  }
  function showChapter(stage) {
    activeChapter = stage;
    chapterReady = chapterLoaded = chapterSignaled = false;
    chapterFrame.title = stage === "ending" ? "엔딩" : `${stage}단계 전환`;
    if (stage === "ending") startEndingFadeOut();
    const timeline = PREVIEW_TRANSITION_01 && stage === 2
      ? `${chapterTransitions[stage].includes("?") ? "&" : "?"}timeline=1` : "";
    // Load behind the current game, then switch only when the chapter is ready.
    chapterFrame.style.visibility = "hidden";
    chapterFrame.src = chapterTransitions[stage] + timeline;
    chapterFrame.hidden = false;
    window.dispatchEvent(new Event("midge-chapter-open"));
    transitionCanvas.hidden = true;
    chapterTimeout = setTimeout(revealChapter, 15000);
  }
  function revealChapter() {
    if (chapterFrame.hidden || chapterReady) return;
    chapterReady = true;
    clearTimeout(chapterTimeout);
    const chapter = activeChapter;
    const reveal = () => {
      chapterFrame.style.visibility = "visible";
      if (chapter !== "ending") {
        sendChapterMessage("midge-page-fade-out");
        sendChapterMessage("midge-chapter-captions-start");
      }
    };
    if (chapter === "ending") { fadeIntoEnding(reveal); return; }
    switchIris(reveal, () => {
      if (!chapterFrame.hidden && activeChapter === chapter &&
          chapter !== "ending" && !(PREVIEW_TRANSITION_01 && chapter === 2))
        chapterTimeout = setTimeout(finishChapter, chapter === 2 ? 180000 : 90000);
    });
  }
  function sendChapterMessage(type) {
    const origin = location.protocol === "file:" ? "*" : location.origin;
    chapterFrame.contentWindow.postMessage({ type }, origin);
  }
  function finishChapter() {
    if (chapterFrame.hidden) return;
    clearTimeout(chapterTimeout);
    sendChapterMessage("midge-page-fade-out");
    if (activeChapter === "ending") {
      if (transition) return;
      beginWipe("#000000", () => window.midgeHome.goHome(), drawIris);
      return;
    }
    closeChapter();
    window.midgeLife.reset({ highlightGain: true });
  }
  chapterFrame.addEventListener("load", () => {
    if (chapterFrame.hidden) return;
    chapterLoaded = true;
    if (chapterSignaled) revealChapter();
  });
  window.addEventListener("message", (event) => {
    if (chapterFrame.hidden || event.source !== chapterFrame.contentWindow ||
        (event.origin !== location.origin && !(location.protocol === "file:" && event.origin === "null")))
      return;
    if (event.data?.type === "midge-chapter-transition-ready") {
      chapterSignaled = true;
      if (chapterLoaded) revealChapter();
    }
    if (event.data?.type === "midge-chapter-transition-ended") finishChapter();
  });
  if (PREVIEW_TRANSITION_01 && previewButton) {
    previewButton.hidden = false;
    previewButton.addEventListener("click", () => {
      if (window.midgeWorld.paused) return;
      window.dispatchEvent(new Event("midge-dialogue"));
      startChapter(2);
    });
  }

  function activate(point) {
    if (
      open ||
      endingExitPending ||
      transition ||
      !chapterFrame.hidden ||
      window.midgeHome?.waiting ||
      window.midgeMinigame.active ||
      point.visited ||
      !point.armed
    )
      return;
    if (point.kind === "scene") {
      point.armed = false;
      window.dispatchEvent(
        new CustomEvent("midge-minigame", {
          detail: { id: point.id, stage: point.stage, x: point.x, y: point.y },
        }),
      );
      beginWipe(point.color, () => window.midgeMinigame.open(point));
      return;
    }
    show(point);
  }
  function complete(point) {
    if (!point) return;
    point.visited = true;
    point.armed = false;
    point.element.disabled = true;
    point.element.classList.add("visited");
  }
  function beginWipe(color, onComplete, paint = drawWipe) {
    if (transition) return;
    if (reduced.matches) {
      onComplete?.();
      return;
    }
    transition = { kind: "wipe", elapsed: 0, color, onComplete, paint };
    paint(0, color);
    transitionCanvas.hidden = false;
  }
  function resizeTransition() {
    transitionCanvas.width = Math.ceil(screen.clientWidth / 4);
    transitionCanvas.height = Math.ceil(screen.clientHeight / 4);
  }
  const BLINK_CLOSE = 0.18,
    BLINK_HOLD = 0.08,
    BLINK_OPEN = 0.28;
  const BLINK_DURATION = BLINK_CLOSE + BLINK_HOLD + BLINK_OPEN;
  function blinkProgress(elapsed) {
    if (elapsed < BLINK_CLOSE) return elapsed / BLINK_CLOSE;
    if (elapsed < BLINK_CLOSE + BLINK_HOLD) return 1;
    return Math.max(0, 1 - (elapsed - BLINK_CLOSE - BLINK_HOLD) / BLINK_OPEN);
  }
  function drawTransition(progress) {
    const width = transitionCanvas.width,
      height = transitionCanvas.height;
    const image = transitionContext.createImageData(width, height);
    const shade = transition?.shade ?? 255;
    const eased = progress * progress * (3 - 2 * progress),
      edge = 1;
    const gap = (height / 2 + edge) * (1 - eased) - edge / 2;
    for (let y = 0; y < height; y++)
      for (let x = 0; x < width; x++) {
        const distance = Math.abs(y + 0.5 - height / 2);
        const density = Math.max(0, Math.min(1, (distance - gap) / edge + 0.5));
        if (density > (bayer[(y % 8) * 8 + (x % 8)] + 0.5) / 64) {
          const i = (y * width + x) * 4;
          image.data[i] = image.data[i + 1] = image.data[i + 2] = shade;
          image.data[i + 3] = 255;
        }
      }
    transitionContext.putImageData(image, 0, 0);
  }
  const WIPE_DURATION = 1;
  function drawWipe(progress, color) {
    const width = transitionCanvas.width,
      height = transitionCanvas.height;
    const image = transitionContext.createImageData(width, height);
    const edge = 12,
      band = width * 0.25;
    const front = width + edge / 2 - (width + band + edge) * progress;
    const rgb = [1, 3, 5].map((offset) =>
      parseInt(color.slice(offset, offset + 2), 16),
    );
    for (let y = 0; y < height; y++)
      for (let x = 0; x < width; x++) {
        const threshold = (bayer[(y % 8) * 8 + (x % 8)] + 0.5) / 64;
        const cover = Math.max(0, Math.min(1, (x + 0.5 - front) / edge + 0.5));
        if (cover <= threshold) continue;
        const white =
          Math.max(0, Math.min(1, (x + 0.5 - front - band) / edge + 0.5)) >
          threshold;
        const i = (y * width + x) * 4;
        image.data[i] = white ? 255 : rgb[0];
        image.data[i + 1] = white ? 255 : rgb[1];
        image.data[i + 2] = white ? 255 : rgb[2];
        image.data[i + 3] = 255;
      }
    transitionContext.putImageData(image, 0, 0);
  }
  function startChapter(stage) {
    window.dispatchEvent(new Event("midge-chapter-fade-out"));
    showChapter(stage);
  }
  function drawIris(progress) {
    const width = transitionCanvas.width,
      height = transitionCanvas.height;
    const image = transitionContext.createImageData(width, height);
    const edge = 10;
    const eased = progress * progress * (3 - 2 * progress);
    const radius =
      (Math.hypot(width / 2, height / 2) + edge) * (1 - eased) - edge / 2;
    for (let y = 0; y < height; y++)
      for (let x = 0; x < width; x++) {
        const distance = Math.hypot(x + 0.5 - width / 2, y + 0.5 - height / 2);
        const coverage = (distance - radius) / edge + 0.5;
        if (coverage > (bayer[(y % 8) * 8 + (x % 8)] + 0.5) / 64) {
          image.data[(y * width + x) * 4 + 3] = 255;
        }
      }
    transitionContext.putImageData(image, 0, 0);
  }

  function drawIrisOpen(progress) { drawIris(1 - progress); }
  function switchIris(onCovered, onComplete) {
    if (transition) return false;
    beginWipe("#000000", () => {
      onCovered?.();
      beginWipe("#000000", onComplete, drawIrisOpen);
    }, drawIris);
    return true;
  }

  resizeTransition();
  window.addEventListener("resize", () => {
    resizeTransition();
    if (transition?.kind === "wipe")
      transition.paint(
        Math.min(1, transition.elapsed / WIPE_DURATION),
        transition.color,
      );
    else if (transition) drawTransition(blinkProgress(transition.elapsed));
  });
  return {
    stageAt,
    complete,
    get stage() {
      return currentStage;
    },
    get paused() {
      return (
        open ||
        endingExitPending ||
        !chapterFrame.hidden ||
        transition !== null ||
        window.midgeMinigame.active ||
        !!window.midgeAdmin?.paused ||
        !!window.midgeHome?.waiting
      );
    },
    get transitioning() {
      return transition !== null;
    },
    reset() {
      cancelDialogueTyping?.();
      clearTimeout(closeTimer);
      closeTimer = null;
      open = false;
      currentPoint = null;
      previousFocus = null;
      dialogue.hidden = true;
      document.body.classList.remove("dialogue-open");
      transition = null;
      endingExitPending = false;
      transitionCanvas.hidden = true;
      currentX = WIDTH / 2;
      currentY = HEIGHT / 2;
      setStage(1);
      previousStage = 1;
      playedChapters.clear();
      closeChapter();
      randomizeStageOne();
      points.forEach((point) => {
        point.armed = true;
        point.visited = false;
        point.element.disabled = false;
        point.element.classList.remove("visited");
      });
    },
    wipe: beginWipe,
    irisSwitch: switchIris,
    beginEndingExit() {
      if (this.paused) return false;
      endingExitPending = true;
      window.dispatchEvent(new Event("midge-dialogue"));
      return true;
    },
    reachEdge() {
      if (transition || !chapterFrame.hidden) return;
      endingExitPending = false;
      window.dispatchEvent(new Event("midge-dialogue"));
      showChapter("ending");
    },
    wrap(teleport, onComplete) {
      if (transition) return;
      if (reduced.matches) {
        teleport();
        onComplete?.();
        return;
      }
      transition = {
        elapsed: 0,
        teleport,
        onComplete,
        jumped: false,
        shade: stageAt(currentX, currentY) <= 2 ? 255 : 0,
      };
      drawTransition(0);
      transitionCanvas.hidden = false;
    },
    update(dt, x, y) {
      currentX = x;
      currentY = y;
      setStage(stageAt(x, y));
      if (window.midgeAdmin?.paused || endingExitPending ||
          (window.midgeHome?.waiting && !transition)) return;
      if (transition) {
        transition.elapsed += dt;
        const t = transition.elapsed;
        if (transition.kind === "wipe") {
          transition.paint(Math.min(1, t / WIPE_DURATION), transition.color);
          if (t >= WIPE_DURATION) {
            const onComplete = transition.onComplete;
            transition = null;
            transitionCanvas.hidden = true;
            onComplete?.();
          }
          return;
        }
        drawTransition(blinkProgress(t));
        if (t >= BLINK_CLOSE && !transition.jumped) {
          transition.teleport();
          transition.jumped = true;
        }
        if (t >= BLINK_DURATION) {
          const onComplete = transition.onComplete;
          transition = null;
          transitionCanvas.hidden = true;
          onComplete?.();
        }
        return;
      }
      if (open || !chapterFrame.hidden || window.midgeMinigame.active) return;
      const stage = stageAt(x, y);
      const crossed = previousStage + 1 === stage;
      previousStage = stage;
      if (transitionTriggersEnabled() && crossed && chapterTransitions[stage] && !playedChapters.has(stage)) {
        playedChapters.add(stage);
        window.dispatchEvent(new Event("midge-dialogue"));
        startChapter(stage);
        return;
      }
      for (const point of points) {
        if (
          !point.visited &&
          point.armed &&
          Math.hypot(x - point.x, y - point.y) <= TRIGGER_RADIUS
        ) {
          activate(point);
          break;
        }
      }
    },
  };
})();
