"use strict";
window.mayflyWorld = (() => {
  const paper = document.getElementById("paper");
  const WIDTH = paper.offsetWidth;
  const HEIGHT = paper.offsetHeight;
  const RADII = [750, 1500, 2250];
  const DIALOGUE_COLUMNS = 10;
  const chapterTransitions = { 2: "./transition_01.html", 3: "./transition_02.html", 4: "./transition-03.html", ending: "./ending.html" };
  const TEXTS = Array.from({ length: 4 }, (_, index) =>
    (window.MAYFLY_TEXTS[`stage${index + 1}`] || [])
      .map((entry) => (typeof entry === "string" ? { text: entry } : entry))
      .filter((entry) => entry.text.trim()),
  );
  const layer = document.getElementById("discoveries");
  const dialogue = document.getElementById("dialogue");
  const textElement = document.getElementById("dialogue-text");
  const line = document.getElementById("dialogue-line");
  const screen = document.getElementById("screen");
  const chapterFrame = document.getElementById("chapter-transition");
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
  let previousStage = 1,
    activeChapter,
    chapterReady = false,
    chapterTimeout;
  let closeTimer = null,
    currentPoint = null,
    cancelDialogueTyping;
  let dialoguePages = [],
    dialoguePage = 0;
  let currentX = WIDTH / 2,
    currentY = HEIGHT / 2;
  function stageAt(x, y) {
    const radius = Math.hypot(x - WIDTH / 2, y - HEIGHT / 2);
    const index = RADII.findIndex((edge) => radius < edge);
    return index < 0 ? 4 : index + 1;
  }
  function positionDialogue() {
    if (!currentPoint || dialogue.hidden) return;
    const frame = screen.getBoundingClientRect();
    const surface = paper.getBoundingClientRect();
    const scale = frame.width / screen.clientWidth;
    const x = (surface.left - frame.left) / scale + currentPoint.x;
    const y = (surface.top - frame.top) / scale + currentPoint.y;
    const width = dialogue.offsetWidth;
    const above = y >= dialogue.offsetHeight + 28;
    const left = Math.max(
      12,
      Math.min(screen.clientWidth - width - 12, x - width / 2),
    );
    dialogue.style.left = `${left}px`;
    dialogue.style.top = `${above ? y - dialogue.offsetHeight - 16 : y + 16}px`;
    dialogue.classList.toggle("below", !above);
  }
  function dialogueRows(text, credit = false) {
    const rows = [];
    let remaining = text.trim().normalize("NFC").replace(/\s+/g, " ");
    while (remaining) {
      const letters = Array.from(remaining);
      const tail = letters.slice(DIALOGUE_COLUMNS).join("");
      const end = /^[,.，。?!！？]+$/u.test(tail)
        ? DIALOGUE_COLUMNS - 1
        : DIALOGUE_COLUMNS;
      rows.push({ text: letters.slice(0, end).join("").trimEnd(), credit });
      remaining = letters.slice(end).join("").trimStart();
    }
    return rows;
  }
  function paginateDialogue({ text, author }) {
    const pages = [];
    for (const phrase of text.split(/(?<=[,.，。])(?![,.，。])/u)) {
      const rows = dialogueRows(phrase);
      for (let i = 0; i < rows.length; i += 2) pages.push(rows.slice(i, i + 2));
    }
    if (author) {
      for (const row of dialogueRows(author, true)) {
        if (pages.at(-1).length === 2) pages.push([]);
        pages.at(-1).push(row);
      }
    }
    return pages;
  }
  function showDialoguePage() {
    closeTimer = null;
    const rows = dialoguePages[dialoguePage];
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
    cancelDialogueTyping = window.mayflyBitmapText.type(parts, () => {
      closeTimer = setTimeout(advanceDialoguePage, Math.max(200, letters * 95));
    });
  }
  function advanceDialoguePage() {
    clearTimeout(closeTimer);
    dialoguePage++;
    if (dialoguePage < dialoguePages.length) showDialoguePage();
    else close();
  }
  function show(point) {
    point.armed = false;
    currentPoint = point;
    previousFocus = document.activeElement;
    const { text, author } = point.entry;
    textElement.textContent = author ? `${text} ${author}` : text;
    dialoguePages = paginateDialogue(point.entry);
    dialoguePage = 0;
    showDialoguePage();
    dialogue.hidden = false;
    open = true;
    document.body.classList.add("dialogue-open");
    positionDialogue();
    dialogue.focus({ preventScroll: true });
    window.dispatchEvent(new Event("mayfly-dialogue"));
  }
  function close() {
    if (!open) return;
    cancelDialogueTyping?.();
    clearTimeout(closeTimer);
    closeTimer = null;
    dialogue.hidden = true;
    open = false;
    document.body.classList.remove("dialogue-open");
    const point = currentPoint;
    currentPoint = null;
    complete(point);
    window.dispatchEvent(new Event("mayfly-story-read"));
    if (previousFocus?.isConnected && previousFocus !== document.body)
      previousFocus.focus({ preventScroll: true });
    window.dispatchEvent(new Event("mayfly-dialogue"));
  }
  dialogue.addEventListener("keydown", (event) => {
    if (event.key === "Enter" || event.key === "Escape") {
      event.preventDefault();
      if (event.key === "Escape") close();
      else if (closeTimer !== null) advanceDialoguePage();
    }
  });
  function addPoint(point, label) {
    const element = document.createElement("button");
    element.type = "button";
    element.className = "discovery";
    element.dataset.stage = point.stage;
    element.dataset.kind = point.kind;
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
    { id: "scene_03", title: "집에서 재활운동", x: 285, y: -125, color: "#371f5c" },
    { id: "scene_04", title: "밤", x: -510, y: 240, color: "#000000" },
    { id: "scene_05", title: "야외운동기구 하러가기", x: 510, y: -275, color: "#ff7a18" },
    { id: "scene_06", title: "타로카드 리딩", x: -805, y: -390, color: "#9900ff" },
    { id: "scene_07", title: "어느 병원에 갈까?", x: 830, y: 400, color: "#2d5228" },
  ];
  for (const { id, title, x, y, color } of scenes) {
    const sceneX = WIDTH / 2 + x;
    const sceneY = HEIGHT / 2 + y;
    addPoint({
      id,
      kind: "scene",
      stage: stageAt(sceneX, sceneY),
      x: sceneX,
      y: sceneY,
      entry: { text: title },
      color,
      destination: `./${id}.html`,
    }, `${title} 열기`);
  }

  function closeChapter() {
    clearTimeout(chapterTimeout);
    activeChapter = undefined;
    if (chapterFrame.hidden) return;
    chapterFrame.hidden = true;
    chapterFrame.removeAttribute("src");
    document.getElementById("viewport").focus({ preventScroll: true });
    window.dispatchEvent(new Event("mayfly-dialogue"));
  }
  function showChapter(stage) {
    activeChapter = stage;
    chapterReady = false;
    chapterFrame.title = stage === "ending" ? "엔딩" : `${stage}단계 전환`;
    chapterFrame.src = chapterTransitions[stage];
    chapterFrame.hidden = false;
    if (!reduced.matches) {
      drawIris(1);
      transitionCanvas.hidden = false;
    }
    chapterTimeout = setTimeout(revealChapter, 15000);
  }
  function revealChapter() {
    if (chapterFrame.hidden || chapterReady) return;
    chapterReady = true;
    clearTimeout(chapterTimeout);
    const videoEndsAt = performance.now() + 3630;
    beginWipe(
      "#000000",
      () => {
        if (activeChapter !== 2) {
          sendChapterMessage("mayfly-chapter-captions-start");
          if (activeChapter !== "ending") chapterTimeout = setTimeout(finishChapter, 60000);
          return;
        }
        chapterTimeout = setTimeout(showChapterTitle, Math.max(0, videoEndsAt - performance.now()));
      },
      drawIrisOpen,
    );
  }
  function sendChapterMessage(type) {
    const origin = location.protocol === "file:" ? "*" : location.origin;
    chapterFrame.contentWindow.postMessage({ type }, origin);
  }
  function showChapterTitle() {
    sendChapterMessage("mayfly-chapter-title-start");
    chapterTimeout = setTimeout(finishChapter, 2000);
  }
  function finishChapter() {
    clearTimeout(chapterTimeout);
    beginWipe(
      "#000000",
      () => {
        if (activeChapter === "ending") {
          window.mayflyHome.goHome();
          return;
        }
        closeChapter();
        window.mayflyLife.reset();
        beginWipe("#000000", null, drawIrisOpen);
      },
      drawIris,
    );
  }
  window.addEventListener("message", (event) => {
    if (chapterFrame.hidden || event.source !== chapterFrame.contentWindow) return;
    if (event.data?.type === "mayfly-chapter-transition-ready") revealChapter();
    if (activeChapter !== 2 && event.data?.type === "mayfly-chapter-transition-ended") finishChapter();
  });

  function activate(point) {
    if (
      open ||
      transition ||
      !chapterFrame.hidden ||
      window.mayflyHome?.waiting ||
      window.mayflyMinigame.active ||
      point.visited ||
      !point.armed
    )
      return;
    if (point.kind === "scene") {
      point.armed = false;
      window.dispatchEvent(
        new CustomEvent("mayfly-minigame", {
          detail: { id: point.id, stage: point.stage, x: point.x, y: point.y },
        }),
      );
      beginWipe(point.color, () => window.mayflyMinigame.open(point));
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
  const OPENING_BLINK_SECONDS = 0.36;
  const OPENING_LID_CURVE = 0.24;
  function blinkProgress(elapsed) {
    if (elapsed < BLINK_CLOSE) return elapsed / BLINK_CLOSE;
    if (elapsed < BLINK_CLOSE + BLINK_HOLD) return 1;
    return Math.max(0, 1 - (elapsed - BLINK_CLOSE - BLINK_HOLD) / BLINK_OPEN);
  }
  function drawTransition(
    progress,
    shade = transition?.shade ?? 255,
    curvature = 0,
  ) {
    const width = transitionCanvas.width,
      height = transitionCanvas.height;
    const image = transitionContext.createImageData(width, height);
    const eased = progress * progress * (3 - 2 * progress),
      edge = 1;
    const gap = (height / 2 + edge) * (1 - eased) - edge / 2;
    const arc = height * curvature * 4 * eased * (1 - eased);
    const centerY = height / 2 + arc * 0.22;
    for (let y = 0; y < height; y++)
      for (let x = 0; x < width; x++) {
        const horizontal = (2 * (x + 0.5)) / width - 1;
        const lidGap = gap - arc * horizontal ** 2;
        const distance = Math.abs(y + 0.5 - centerY);
        const density = Math.max(
          0,
          Math.min(1, (distance - lidGap) / edge + 0.5),
        );
        if (density > (bayer[(y % 8) * 8 + (x % 8)] + 0.5) / 64) {
          const i = (y * width + x) * 4;
          image.data[i] = image.data[i + 1] = image.data[i + 2] = shade;
          image.data[i + 3] = 255;
        }
      }
    transitionContext.putImageData(image, 0, 0);
  }
  function closeOpeningEye() {
    if (reduced.matches) return Promise.resolve();
    drawTransition(0, 0);
    transitionCanvas.classList.add("opening-blink");
    transitionCanvas.hidden = false;
    return new Promise((resolve) => {
      const start = performance.now();
      function closeFrame(now) {
        const progress = Math.max(
          0,
          Math.min(1, (now - start) / (OPENING_BLINK_SECONDS * 1000)),
        );
        drawTransition(progress, 0, OPENING_LID_CURVE);
        if (progress < 1) {
          requestAnimationFrame(closeFrame);
          return;
        }
        transitionCanvas.hidden = true;
        transitionCanvas.classList.remove("opening-blink");
        resolve();
      }
      requestAnimationFrame(closeFrame);
    });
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
  function drawIrisOpen(progress) {
    drawIris(1 - progress);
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
    else if (!chapterFrame.hidden && !chapterReady && !transitionCanvas.hidden)
      drawIris(1);
    requestAnimationFrame(positionDialogue);
  });
  return {
    stageAt,
    closeOpeningEye,
    complete,
    get paused() {
      return (
        open ||
        !chapterFrame.hidden ||
        transition !== null ||
        window.mayflyMinigame.active ||
        !!window.mayflyAdmin?.paused ||
        !!window.mayflyHome?.waiting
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
      transitionCanvas.hidden = true;
      currentX = WIDTH / 2;
      currentY = HEIGHT / 2;
      previousStage = 1;
      playedChapters.clear();
      closeChapter();
      points.forEach((point) => {
        point.armed = true;
        point.visited = false;
        point.element.disabled = false;
        point.element.classList.remove("visited");
      });
    },
    wipe: beginWipe,
    reachEdge() {
      if (transition || !chapterFrame.hidden) return;
      window.dispatchEvent(new Event("mayfly-dialogue"));
      beginWipe("#000000", () => showChapter("ending"), drawIris);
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
      if (window.mayflyAdmin?.paused || window.mayflyHome?.waiting) return;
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
      if (open || !chapterFrame.hidden || window.mayflyMinigame.active) return;
      const stage = stageAt(x, y);
      const crossed = previousStage + 1 === stage;
      previousStage = stage;
      if (crossed && chapterTransitions[stage] && !playedChapters.has(stage)) {
        playedChapters.add(stage);
        window.dispatchEvent(new Event("mayfly-dialogue"));
        beginWipe("#000000", () => showChapter(stage), drawIris);
        return;
      }
      for (const point of points) {
        if (
          !point.visited &&
          point.armed &&
          Math.hypot(x - point.x, y - point.y) <= 28
        ) {
          activate(point);
          break;
        }
      }
    },
  };
})();
