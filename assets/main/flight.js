"use strict";
// Paper coordinates are independent of screen size. The camera follows the insect.
const paper = document.getElementById("paper");
const WORLD = Object.freeze({
  width: paper.offsetWidth,
  height: paper.offsetHeight,
});
const ROTATION_SPEED = 60; // degrees per second
const pressedKeys = new Set();
const SPEED = 80; // 50 pixels per second
const ACCELERATION_TIME = 0.45; // seconds to build speed
const COAST_TIME = 1.1; // larger values give a longer glide after release
const TURN_ACCELERATION_TIME = 0.18;
const TURN_COAST_TIME = 0.3;
const viewport = document.getElementById("viewport");
// Measure only when the viewport changes, never after frame-by-frame style writes.
let viewportWidth = viewport.clientWidth;
let viewportHeight = viewport.clientHeight;
function measureViewport() {
  viewportWidth = viewport.clientWidth;
  viewportHeight = viewport.clientHeight;
  render();
}
if (window.ResizeObserver) new ResizeObserver(measureViewport).observe(viewport);
const midge = document.getElementById("midge");
const trail = document.getElementById("flight-trail");
const TRAIL_SPACING = 10; // paper pixels between marks
const TRAIL_FADE_MS = 4000;
const TRAIL_PIXEL_SIZE = 4; // matches one pixel of the midge sprite
const TAIL_OFFSET = 26; // distance from the center of the sprite to the tail
trail.width = WORLD.width / TRAIL_PIXEL_SIZE;
trail.height = WORLD.height / TRAIL_PIXEL_SIZE;
const trailContext = trail.getContext("2d");
trailContext.fillStyle = "#ff84d3";
const trailPixels = new Map();
let trailDistance = 0;
const flight = {
  x: WORLD.width / 2,
  y: WORLD.height / 2,
  elapsed: 0,
  angle: 0,
  vx: 0,
  vy: 0,
  angularVelocity: 0,
};
let lastTime = null;
const ENDING_TRIGGER_INSET = 50;
let endingExit = null;
let respawning = false;
function respawn(reason = "time") {
  if (
    respawning ||
    window.midgeWorld.paused ||
    document.hidden ||
    window.midgeHome.waiting
  )
    return;
  respawning = true;
  pressedKeys.clear();
  window.dispatchEvent(new CustomEvent("midge-death", { detail: { reason } }));
  window.midgeWorld.wrap(
    () => {
      flight.x = WORLD.width / 2;
      flight.y = WORLD.height / 2;
      flight.angle = 0;
      flight.vx = flight.vy = flight.angularVelocity = flight.elapsed = 0;
      clearTrail();
      window.midgeController?.resetInput?.();
      window.midgeLife.reset();
    },
    () => {
      respawning = false;
      if (window.midgeHome.waiting) return;
      window.midgeLife.showRespawn(
        reason === "overload" ? "몸이 속도를 견디지 못했다." : undefined,
      );
      window.dispatchEvent(new Event("midge-respawn"));
    },
  );
}
window.addEventListener("midge-wheel-overload", () => respawn("overload"));
function markTrail(dx, dy, heading, time) {
  const distance = Math.hypot(dx, dy);
  if (!distance) return;
  const tailX = flight.x - Math.cos(heading) * TAIL_OFFSET;
  const tailY = flight.y - Math.sin(heading) * TAIL_OFFSET;
  let nextMark = TRAIL_SPACING - trailDistance;
  while (nextMark <= distance) {
    const fraction = nextMark / distance;
    const x = Math.floor((tailX + dx * fraction) / TRAIL_PIXEL_SIZE);
    const y = Math.floor((tailY + dy * fraction) / TRAIL_PIXEL_SIZE);
    trailPixels.set(`${x},${y}`, { x, y, time });
    nextMark += TRAIL_SPACING;
  }
  trailDistance = TRAIL_SPACING + distance - nextMark;
}
function fadeTrail(time) {
  for (const [key, pixel] of trailPixels) {
    const opacity = 1 - (time - pixel.time) / TRAIL_FADE_MS;
    trailContext.clearRect(pixel.x, pixel.y, 1, 1);
    if (opacity <= 0) {
      trailPixels.delete(key);
    } else {
      trailContext.globalAlpha = opacity;
      trailContext.fillRect(pixel.x, pixel.y, 1, 1);
    }
  }
}
function clearTrail() {
  trailContext.clearRect(0, 0, trail.width, trail.height);
  trailPixels.clear();
  trailDistance = 0;
}
function cameraPosition() {
  return {
    x: Math.max(
      0,
      Math.min(
        WORLD.width - viewportWidth,
        flight.x - viewportWidth / 2,
      ),
    ),
    y: Math.max(
      0,
      Math.min(
        WORLD.height - viewportHeight,
        flight.y - viewportHeight / 2,
      ),
    ),
  };
}
function beginEndingExit(vx, vy) {
  const speed = Math.hypot(vx, vy);
  if (!speed || !window.midgeWorld.beginEndingExit()) return;
  const exitSpeed = Math.max(SPEED, speed);
  endingExit = {
    vx: (vx / speed) * exitSpeed,
    vy: (vy / speed) * exitSpeed,
    camera: cameraPosition(),
    finished: false,
  };
  flight.angularVelocity = 0;
  pressedKeys.clear();
}
function advanceEndingExit(dt, time) {
  const dx = endingExit.vx * dt,
    dy = endingExit.vy * dt;
  const heading = ((flight.angle - 135) * Math.PI) / 180;
  markTrail(dx, dy, heading, time);
  flight.x += dx;
  flight.y += dy;
  flight.elapsed += dt;
  flight.vx = endingExit.vx;
  flight.vy = endingExit.vy;
  const radians = (flight.angle * Math.PI) / 180;
  const halfSize =
    32 * (Math.abs(Math.cos(radians)) + Math.abs(Math.sin(radians)));
  const { x, y } = endingExit.camera;
  const outside =
    flight.x + halfSize < x ||
    flight.x - halfSize > x + viewportWidth ||
    flight.y + halfSize < y ||
    flight.y - halfSize > y + viewportHeight;
  if (outside) {
    endingExit.finished = true;
    window.midgeWorld.reachEdge();
  }
}
function render() {
  window.midgeLife.position(flight.x, flight.y);
  // Freeze the camera during the exit so the insect can leave the visible screen.
  const { x: cameraX, y: cameraY } = endingExit?.camera ?? cameraPosition();
  paper.style.transform = `translate3d(${-cameraX}px, ${-cameraY}px, 0)`;
  midge.style.transform = `translate3d(${flight.x - 32}px, ${flight.y - 32}px, 0) rotate(${flight.angle}deg)`;
}
function animate(time) {
  const elapsed = lastTime === null ? 0 : Math.max(0, (time - lastTime) / 1000);
  const dt = Math.min(elapsed, 0.05);
  lastTime = time;
  if (window.midgeHome.waiting) {
    // Intro/tutorial are rendered in home-frame. Keep input and health alive,
    // but do not render or measure the obscured 8000px game world underneath.
    // Only the requested entry transition runs while the home iframe owns the screen.
    if (window.midgeWorld.transitioning)
      window.midgeWorld.update(dt, flight.x, flight.y);
    window.midgeHealth?.frame(time);
    requestAnimationFrame(animate);
    return;
  }
  let wings = "idle";
  if (
    !document.hidden &&
    !window.midgeWorld.paused &&
    window.midgeLife.update(elapsed)
  ) {
    respawn();
  }
  if (
    endingExit &&
    !endingExit.finished &&
    !document.hidden &&
    !window.midgeAdmin?.paused &&
    !window.midgeHome?.waiting
  ) {
    wings = "both";
    advanceEndingExit(dt, time);
  } else if (!document.hidden && !window.midgeWorld.paused) {
    // Mirrored wheels: positive values mean forward propulsion on that side.
    // Left wheel: ← forward, ↑ backward. Right wheel: → forward, ↓ backward.
    // Opposing directions on the same wheel cancel before mixing the wheels.
    const wheels = window.midgeController?.sample() || { left: 0, right: 0 };
    const clamp = (value) => Math.max(-1, Math.min(1, value));
    const leftWheel = clamp(
      Number(pressedKeys.has("ArrowLeft")) -
        Number(pressedKeys.has("ArrowUp")) +
        wheels.left,
    );
    const rightWheel = clamp(
      Number(pressedKeys.has("ArrowRight")) -
        Number(pressedKeys.has("ArrowDown")) +
        wheels.right,
    );
    const thrust =
      leftWheel * rightWheel > 0 ? (leftWheel + rightWheel) / 2 : 0;
    const direction = thrust ? 0 : (rightWheel - leftWheel) / 2;
    if (leftWheel && rightWheel) wings = "both";
    else if (leftWheel) wings = "left";
    else if (rightWheel) wings = "right";

    if (thrust || direction * flight.angularVelocity < 0)
      flight.angularVelocity = 0;
    const turnResponse =
      1 -
      Math.exp(-dt / (direction ? TURN_ACCELERATION_TIME : TURN_COAST_TIME));
    flight.angularVelocity +=
      (direction * ROTATION_SPEED - flight.angularVelocity) * turnResponse;
    if (!direction && Math.abs(flight.angularVelocity) < 0.1)
      flight.angularVelocity = 0;
    flight.angle = (flight.angle + flight.angularVelocity * dt) % 360;
    flight.elapsed += dt;
    const heading = ((flight.angle - 135) * Math.PI) / 180;
    if (direction) flight.vx = flight.vy = 0;
    const response =
      1 - Math.exp(-dt / (thrust ? ACCELERATION_TIME : COAST_TIME));
    flight.vx += (Math.cos(heading) * SPEED * thrust - flight.vx) * response;
    flight.vy += (Math.sin(heading) * SPEED * thrust - flight.vy) * response;
    if (!thrust && Math.hypot(flight.vx, flight.vy) < 0.15) {
      flight.vx = 0;
      flight.vy = 0;
    }
    const wind = window.midgeWind.update(dt);
    const dx = (flight.vx + wind.x) * dt;
    const dy = (flight.vy + wind.y) * dt;
    markTrail(dx, dy, heading, time);
    flight.x += dx;
    flight.y += dy;
    // Latch the actual travel direction 50px inside the outer world boundary.
    const crossLeft = flight.x <= ENDING_TRIGGER_INSET && dx < 0;
    const crossRight = flight.x >= WORLD.width - ENDING_TRIGGER_INSET && dx > 0;
    const crossTop = flight.y <= ENDING_TRIGGER_INSET && dy < 0;
    const crossBottom =
      flight.y >= WORLD.height - ENDING_TRIGGER_INSET && dy > 0;
    if (crossLeft || crossRight || crossTop || crossBottom) {
      beginEndingExit(flight.vx + wind.x, flight.vy + wind.y);
    }
  }
  if (midge.dataset.wings !== wings) midge.dataset.wings = wings;
  if (!document.hidden) window.midgeWorld.update(dt, flight.x, flight.y);

  fadeTrail(time);
  render();
  window.midgeHealth?.frame(time);
  requestAnimationFrame(animate);
}
window.addEventListener("keydown", (event) => {
  if (!["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(event.key))
    return;
  if (event.metaKey || event.ctrlKey || event.altKey) return;
  if (
    event.target?.closest?.('input, textarea, select, [contenteditable="true"]')
  )
    return;
  event.preventDefault();
  if (window.midgeAdmin?.paused) return;
  if (window.midgeHome.waiting) {
    respawning = false;
    if (!event.repeat) window.midgeHome.start();
    return;
  }
  if (!window.midgeWorld.paused) pressedKeys.add(event.key);
});
window.addEventListener("keyup", (event) => pressedKeys.delete(event.key));
window.addEventListener("blur", () => pressedKeys.clear());
window.addEventListener("midge-dialogue", () => {
  pressedKeys.clear();
  lastTime = null;
});
window.addEventListener("midge-minigame-state", () => {
  pressedKeys.clear();
  lastTime = null;
});
window.addEventListener("midge-admin-state", () => {
  pressedKeys.clear();
  lastTime = null;
});
document.addEventListener("visibilitychange", () => {
  lastTime = null;
  if (document.hidden) pressedKeys.clear();
});
window.addEventListener("midge-home-state", () => {
  pressedKeys.clear();
  lastTime = null;
  if (window.midgeHome.waiting) {
    endingExit = null;
    clearTrail();
    flight.x = WORLD.width / 2;
    flight.y = WORLD.height / 2;
    flight.angle = 0;
    flight.vx = flight.vy = flight.angularVelocity = flight.elapsed = 0;
    render();
  }
});
window.addEventListener("resize", measureViewport);
render();
requestAnimationFrame(animate);
