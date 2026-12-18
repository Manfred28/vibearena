#!/usr/bin/env python3
"""
Captures deterministic 960x540 in-game tutorial screenshots from the live
Abyssal Hunter renderer (`?tutorialShot=<scene>`) into `public/tutorial/`.

Usage:
  python3 scripts/capture-tutorial-shots.py
"""
import os
import subprocess
import sys
import time
import urllib.request
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
OUT_DIR = ROOT / "public" / "tutorial"
PORT = 4179
SCENES = [
    "slipstream",
    "armor-crack",
    "melee-whip",
    "telegraph",
    "billiard-mine",
    "maps-sudden-death",
    "core-hulls",
    "bio-anchor",
    "voltaic-ink",
]


def wait_for_server(url: str, timeout_s: float = 20.0) -> None:
    deadline = time.time() + timeout_s
    while time.time() < deadline:
        try:
            with urllib.request.urlopen(url, timeout=1.0) as resp:
                if resp.status == 200:
                    return
        except Exception:
            time.sleep(0.25)
    raise RuntimeError(f"Timed out waiting for dev server at {url}")


def main() -> None:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    server = subprocess.Popen(
        ["./node_modules/.bin/vite", "--host", "127.0.0.1", "--port", str(PORT), "--strictPort"],
        cwd=str(ROOT),
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )
    try:
        base_url = f"http://127.0.0.1:{PORT}"
        wait_for_server(base_url)

        with sync_playwright() as p:
            browser = p.chromium.launch(
                executable_path="/usr/bin/google-chrome"
                if os.path.exists("/usr/bin/google-chrome")
                else None,
                headless=True,
                args=["--no-sandbox", "--disable-gpu-sandbox"],
            )
            page = browser.new_page(viewport={"width": 960, "height": 540})
            page.on("pageerror", lambda err: print(f"[pageerror] {err}", file=sys.stderr))
            page.on("console", lambda msg: print(f"[{msg.type}] {msg.text}", file=sys.stderr) if msg.type == "error" else None)
            for scene in SCENES:
                url = f"{base_url}/?tutorialShot={scene}"
                page.goto(url, wait_until="networkidle")
                page.wait_for_selector('#tutorial-shot-canvas[data-ready="true"]', timeout=10000)
                out_path = OUT_DIR / f"{scene}.png"
                page.locator("#tutorial-shot-canvas").screenshot(path=str(out_path))
                print(f"[ok] captured {out_path.relative_to(ROOT)}")
            browser.close()
    finally:
        server.terminate()
        try:
            server.wait(timeout=5)
        except subprocess.TimeoutExpired:
            server.kill()


if __name__ == "__main__":
    try:
        main()
    except Exception as exc:
        print(f"[error] {exc}", file=sys.stderr)
        sys.exit(1)
