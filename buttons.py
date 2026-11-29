#!/usr/bin/env python3
"""Pi 4 kiosk buttons. Run as the desktop user, not with sudo.

Physical pin 11 / BCM17: hold 3 seconds to shut down.
Physical pin 13 / BCM27: press to send F5 to the focused window.
Physical pin 15 / BCM22: hold 3 seconds to reboot.
Connect each normally-open button between its GPIO and GND (e.g. pin 9).
The fourth, hardware reset button uses GLOBAL_EN and needs no Python code.
"""

import argparse
from contextlib import ExitStack
import logging
import os
from pathlib import Path
import shutil
import signal
import subprocess
import threading
import time

from gpiozero import Button


LOG = logging.getLogger("kiosk-buttons")
SHUTDOWN_GPIO = 17
REFRESH_GPIO = 27
REBOOT_GPIO = 22


def desktop_connection(backend):
    """Use inherited desktop settings, or this user's single Wayland socket."""
    env = os.environ.copy()
    if backend == "auto":
        if env.get("WAYLAND_DISPLAY") or env.get("XDG_SESSION_TYPE") == "wayland":
            backend = "wayland"
        elif env.get("DISPLAY"):
            return "x11", env

    if backend in ("auto", "wayland"):
        runtime = Path(env.get("XDG_RUNTIME_DIR") or f"/run/user/{os.getuid()}")
        if env.get("WAYLAND_DISPLAY"):
            env.setdefault("XDG_RUNTIME_DIR", str(runtime))
            return "wayland", env
        try:
            candidates = sorted(
                path for path in runtime.glob("wayland-*")
                if path.is_socket() and path.stat().st_uid == os.getuid()
            )
        except OSError as exc:
            LOG.error("Cannot inspect desktop sockets: %s", exc)
            return None
        if len(candidates) == 1:
            env["XDG_RUNTIME_DIR"] = str(runtime)
            env["WAYLAND_DISPLAY"] = candidates[0].name
            LOG.info("Detected Wayland display: %s", candidates[0])
            return "wayland", env
        if len(candidates) > 1:
            LOG.error("Multiple Wayland displays: %s. Set WAYLAND_DISPLAY to the kiosk display.",
                      ", ".join(path.name for path in candidates))
            return None

    if backend == "x11" and env.get("DISPLAY"):
        return "x11", env
    LOG.error("No desktop session found. Run as the kiosk desktop user from its desktop terminal; "
              "Wayland needs XDG_RUNTIME_DIR/WAYLAND_DISPLAY, X11 needs DISPLAY/XAUTHORITY.")
    return None


class KioskButtons:
    def __init__(self, *, dry_run=False, backend="auto", hold_seconds=3.0):
        self.dry_run = dry_run
        self.backend = backend
        self.hold_seconds = hold_seconds
        self._lock = threading.Lock()
        self._power_pending = False
        self._last_refresh = float("-inf")

    def _run(self, command, *, env=None):
        if self.dry_run:
            LOG.info("[TEST ONLY] %s", " ".join(command))
            return True
        try:
            result = subprocess.run(
                command, capture_output=True, text=True, timeout=5, check=False, env=env
            )
        except (OSError, subprocess.TimeoutExpired) as exc:
            LOG.error("Command failed: %s", exc)
            return False
        if result.returncode:
            LOG.error(
                "Command failed (%s): %s",
                result.returncode,
                result.stderr.strip() or result.stdout.strip(),
            )
            return False
        return True

    def refresh(self):
        with self._lock:
            now = time.monotonic()
            if self._power_pending or now - self._last_refresh < 0.5:
                return
            self._last_refresh = now

        # Wiring tests must work over SSH/Pi Connect remote shell too.
        # There is no reason to require a display when no key will be sent.
        if self.dry_run:
            LOG.info("[TEST ONLY] Refresh detected; no F5 sent (desktop not required).")
            return

        connection = desktop_connection(self.backend)
        if connection is None:
            return
        backend, env = connection

        command = (
            ["wtype", "-P", "F5", "-p", "F5"]
            if backend == "wayland"
            else ["xdotool", "key", "--clearmodifiers", "F5"]
        )
        if not shutil.which(command[0]):
            LOG.error("Missing program: %s. See docs/kiosk-buttons.md.", command[0])
            return
        LOG.info("Refresh: sending F5 to the focused window (%s)", backend)
        self._run(command, env=env)

    def power(self, action):
        if action not in ("poweroff", "reboot"):
            raise ValueError("Unsupported power action")
        with self._lock:
            if self._power_pending:
                return
            self._power_pending = True
        # sudo -n cannot open a password prompt inside a button callback.
        command = ["/usr/bin/systemctl", "--no-ask-password", action]
        if os.geteuid() != 0:
            command = ["sudo", "-n"] + command
        LOG.info("Button held: %s", action)
        succeeded = self._run(command)
        if not succeeded and action == "poweroff":
            LOG.error("To allow password-free shutdown, run once on the Pi: "
                      "sh setup_button_poweroff.sh (as the desktop user).")
        if self.dry_run or not succeeded:
            with self._lock:
                self._power_pending = False

    def attach(self, stack):
        def configure(device, physical, bcm, label, event, handler):
            def pressed():
                if event == "when_held":
                    LOG.info("PRESSED: physical %s / GPIO%s (%s); hold %.1fs to act.",
                             physical, bcm, label, self.hold_seconds)
                else:
                    LOG.info("PRESSED: physical %s / GPIO%s (%s).", physical, bcm, label)
                    handler()

            def released():
                LOG.info("RELEASED: physical %s / GPIO%s (%s).", physical, bcm, label)

            def enable():
                device.when_released = released
                device.when_pressed = pressed
                if event == "when_held":
                    device.when_held = handler

            def arm():
                released()
                enable()
                LOG.info("Physical %s (%s) armed.", physical, label)

            if device.is_pressed:
                LOG.warning("Physical %s (%s) is pressed at startup; release it to arm.",
                            physical, label)
                device.when_released = arm
                # Cover a release between is_pressed and installing the handler.
                if not device.is_pressed:
                    arm()
            else:
                enable()

        def button(pin):
            return stack.enter_context(Button(
                pin,
                pull_up=True,
                bounce_time=0.05,
                hold_time=self.hold_seconds,
                hold_repeat=False,
            ))

        shutdown = button(SHUTDOWN_GPIO)
        refresh = button(REFRESH_GPIO)
        reboot = button(REBOOT_GPIO)

        # Require release after startup before arming. A stuck button or a
        # restarted process must not repeatedly request power actions.
        for device, physical, bcm, label, event, handler in (
            (shutdown, 11, SHUTDOWN_GPIO, "shutdown", "when_held", lambda: self.power("poweroff")),
            (refresh, 13, REFRESH_GPIO, "refresh", "when_pressed", self.refresh),
            (reboot, 15, REBOOT_GPIO, "reboot", "when_held", lambda: self.power("reboot")),
        ):
            configure(device, physical, bcm, label, event, handler)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dry-run", action="store_true", help="Log only; no refresh, shutdown or reboot")
    parser.add_argument("--backend", choices=("auto", "wayland", "x11"), default="auto")
    args = parser.parse_args()
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
    stopped = threading.Event()
    signal.signal(signal.SIGINT, lambda *_: stopped.set())
    signal.signal(signal.SIGTERM, lambda *_: stopped.set())
    controller = KioskButtons(dry_run=args.dry_run, backend=args.backend)
    with ExitStack() as stack:
        controller.attach(stack)
        LOG.info("Ready: physical 11=shutdown (3s), 13=refresh, 15=reboot (3s).")
        if args.dry_run:
            LOG.info("TEST MODE: no commands will execute. Ctrl+C to exit.")
        stopped.wait()


if __name__ == "__main__":
    main()
