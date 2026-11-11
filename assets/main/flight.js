"use strict";
// Paper coordinates are independent of screen size. The camera follows the insect.
const paper = document.getElementById("paper");
const WORLD = Object.freeze({ width: paper.offsetWidth, height: paper.offsetHeight });
const ROTATION_SPEED = 60; // degrees per second
const pressedKeys = new Set();
const SPEED = 50; // pixels per second
const ACCELERATION_TIME = 0.45; // seconds to build speed
const COAST_TIME = 1.1; // larger values give a longer glide after release
const TURN_ACCELERATION_TIME = 0.18;
const TURN_COAST_TIME = 0.3;
const viewport = document.getElementById("viewport");
const mayfly = document.getElementById("mayfly");
const trail = document.getElementById("flight-trail");
const TRAIL_SPACING = 10; // paper pixels between marks
const TRAIL_FADE_MS = 4000;
const TRAIL_PIXEL_SIZE = 4; // matches one pixel of the mayfly sprite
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
function render() {
  window.mayflyLife.position(flight.x, flight.y);
  // Keep the insect centered; reveal the paper's edges only near its boundaries.
  const cameraX = Math.max(
    0,
    Math.min(
      WORLD.width - viewport.clientWidth,
      flight.x - viewport.clientWidth / 2,
    ),
  );
  const cameraY = Math.max(
    0,
    Math.min(
      WORLD.height - viewport.clientHeight,
      flight.y - viewport.clientHeight / 2,
    ),
  );
  paper.style.transform = `translate3d(${-cameraX}px, ${-cameraY}px, 0)`;
  mayfly.style.transform = `translate3d(${flight.x - 32}px, ${flight.y - 32}px, 0) rotate(${flight.angle}deg)`;
}
function animate(time) {
  const elapsed = lastTime === null ? 0 : Math.max(0, (time - lastTime) / 1000);
  const dt = Math.min(elapsed, 0.05);
  lastTime = time;
  let wings = "idle";
  if (
    !document.hidden &&
    !window.mayflyWorld.paused &&
    window.mayflyLife.update(elapsed)
  ) {
    pressedKeys.clear();
    window.mayflyWorld.wrap(
      () => {
        flight.x = WORLD.width / 2;
        flight.y = WORLD.height / 2;
        flight.angle = 0;
        flight.vx = flight.vy = flight.angularVelocity = 0;
        flight.elapsed = 0;
        clearTrail();
        window.mayflyLife.reset();
      },
      () => window.mayflyLife.showRespawn(),
    );
  }
  if (!document.hidden && !window.mayflyWorld.paused) {
    // Mirrored wheels: positive values mean forward propulsion on that side.
    // Left wheel: ← forward, ↑ backward. Right wheel: → forward, ↓ backward.
    // Opposing directions on the same wheel cancel before mixing the wheels.
    const wheels = window.mayflyController?.sample() || { left: 0, right: 0 };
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
    const thrust = leftWheel * rightWheel > 0 ? (leftWheel + rightWheel) / 2 : 0;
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
    const wind = window.mayflyWind.update(dt);
    const dx = (flight.vx + wind.x) * dt;
    const dy = (flight.vy + wind.y) * dt;
    markTrail(dx, dy, heading, time);
    flight.x += dx;
    flight.y += dy;
    // The ending starts when the rotated image touches any edge.
    const radians = (flight.angle * Math.PI) / 180;
    const halfWidth =
      Math.abs(Math.cos(radians)) * 32 + Math.abs(Math.sin(radians)) * 32;
    const halfHeight =
      Math.abs(Math.sin(radians)) * 32 + Math.abs(Math.cos(radians)) * 32;
    const crossLeft = flight.x <= halfWidth,
      crossRight = flight.x >= WORLD.width - halfWidth;
    const crossTop = flight.y <= halfHeight,
      crossBottom = flight.y >= WORLD.height - halfHeight;
    if (crossLeft || crossRight || crossTop || crossBottom) {
      window.mayflyWorld.reachEdge();
    }
  }
  if (mayfly.dataset.wings !== wings) mayfly.dataset.wings = wings;
  if (!document.hidden) window.mayflyWorld.update(dt, flight.x, flight.y);

  fadeTrail(time);
  render();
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
  if (window.mayflyAdmin?.paused) return;
  if (window.mayflyHome?.waiting) window.mayflyHome.start();
  if (!window.mayflyWorld.paused) pressedKeys.add(event.key);
});
window.addEventListener("keyup", (event) => pressedKeys.delete(event.key));
window.addEventListener("blur", () => pressedKeys.clear());
window.addEventListener("mayfly-dialogue", () => {
  pressedKeys.clear();
  lastTime = null;
});
window.addEventListener("mayfly-minigame-state", () => {
  pressedKeys.clear();
  lastTime = null;
});
window.addEventListener("mayfly-admin-state", () => {
  pressedKeys.clear();
  lastTime = null;
});
document.addEventListener("visibilitychange", () => {
  lastTime = null;
  if (document.hidden) pressedKeys.clear();
});
window.addEventListener("mayfly-home-state", () => {
  pressedKeys.clear();
  lastTime = null;
  if (window.mayflyHome.waiting) {
    clearTrail();
    flight.x = WORLD.width / 2;
    flight.y = WORLD.height / 2;
    flight.angle = 0;
    flight.vx = flight.vy = flight.angularVelocity = flight.elapsed = 0;
    render();
  }
});
window.addEventListener("resize", render);
render();
requestAnimationFrame(animate);
