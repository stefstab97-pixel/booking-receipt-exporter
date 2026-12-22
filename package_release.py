#!/usr/bin/env python3
"""
Local Release Packager for Receipt & Expense CSV Exporter for Booking.com (MV3)

Builds a clean, store-ready ZIP archive inside dist/ using a strict explicit
allowlist of extension runtime files ONLY. Rigorously excludes /tests,
/store_assets, GEMINI.md, all *.md documentation, scripts, and temporary files.

Usage:
    python package_release.py
"""

from __future__ import annotations

import json
import re
import sys
import zipfile
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parent
DIST_DIR = ROOT_DIR / "dist"

# Strict allowlist: ONLY runtime files required by Chrome / Edge Manifest V3
ALLOWED_FILES = (
    "manifest.json",
    "content.js",
    "popup.html",
    "popup.css",
    "popup.js",
    "icons/icon16.png",
    "icons/icon48.png",
    "icons/icon128.png",
)

PNG_MAGIC = b"\x89PNG\r\n\x1a\n"
FORBIDDEN_PATTERNS = (
    (re.compile(r"\binnerHTML\b"), "innerHTML sink"),
    (re.compile(r"\bouterHTML\b"), "outerHTML sink"),
    (re.compile(r"\binsertAdjacentHTML\b"), "insertAdjacentHTML sink"),
    (re.compile(r"\bdocument\.write\b"), "document.write sink"),
    (re.compile(r"\beval\s*\("), "eval() call"),
    (re.compile(r"\bnew\s+Function\b"), "new Function() call"),
    (re.compile(r"auth_key=[A-Za-z0-9_\-]{20,}"), "possible hardcoded Booking.com auth_key"),
    (re.compile(r"\bsid=[0-9a-f]{24,}\b", re.IGNORECASE), "possible hardcoded Booking.com sid"),
)


def strip_js_comments(source: str) -> str:
    without_block = re.sub(r"/\*[\s\S]*?\*/", "", source)
    return re.sub(r"//[^\n]*", "", without_block)


def validate_manifest(manifest_path: Path) -> dict:
    data = json.loads(manifest_path.read_text(encoding="utf-8"))

    if data.get("manifest_version") != 3:
        raise ValueError("manifest_version must be 3")

    name = data.get("name", "")
    if not name or len(name) > 75:
        raise ValueError(f"Extension name length invalid ({len(name)} chars; max 75)")

    desc = data.get("description", "")
    if not desc or len(desc) > 132:
        raise ValueError(f"Extension description length invalid ({len(desc)} chars; max 132)")

    if data.get("permissions") != ["activeTab", "downloads"]:
        raise ValueError(f"Unexpected permissions: {data.get('permissions')}")

    if data.get("host_permissions") != ["https://secure.booking.com/*"]:
        raise ValueError(f"Unexpected host_permissions: {data.get('host_permissions')}")

    csp = (data.get("content_security_policy") or {}).get("extension_pages", "")
    if csp != "script-src 'self'; object-src 'none';":
        raise ValueError(f"Unexpected CSP: {csp!r}")

    return data


def preflight_check() -> dict:
    manifest = validate_manifest(ROOT_DIR / "manifest.json")

    for rel in ALLOWED_FILES:
        abs_path = ROOT_DIR / rel
        if not abs_path.is_file():
            raise FileNotFoundError(f"Missing required runtime file: {rel}")

        if rel.endswith(".png"):
            header = abs_path.read_bytes()[:8]
            if header != PNG_MAGIC:
                raise ValueError(f"Invalid PNG file header: {rel}")
        elif rel.endswith((".js", ".html")):
            raw = abs_path.read_text(encoding="utf-8")
            check_text = strip_js_comments(raw) if rel.endswith(".js") else raw
            for regex, label in FORBIDDEN_PATTERNS:
                if regex.search(check_text):
                    raise ValueError(f"Security/secret preflight failed in {rel}: found {label}")

    return manifest


def build_release_zip(version: str) -> Path:
    DIST_DIR.mkdir(parents=True, exist_ok=True)
    zip_path = DIST_DIR / f"release_v{version}.zip"

    with zipfile.ZipFile(zip_path, mode="w", compression=zipfile.ZIP_DEFLATED, compresslevel=9) as zf:
        for rel in ALLOWED_FILES:
            abs_path = ROOT_DIR / rel
            # Force POSIX '/' archive path separators for Chrome Web Store Linux validator
            arcname = Path(rel).as_posix()
            zf.write(abs_path, arcname=arcname)

    # Post-build verification: ensure exact allowlist match and zero excluded files
    with zipfile.ZipFile(zip_path, mode="r") as zf:
        entries = sorted(zf.namelist())
        expected = sorted(Path(p).as_posix() for p in ALLOWED_FILES)
        if entries != expected:
            raise RuntimeError(f"Archive contents mismatch!\nExpected: {expected}\nActual:   {entries}")
        for entry in entries:
            if entry.endswith(".md") or entry.startswith(("tests/", "store_assets/", "dist/")) or "GEMINI" in entry.upper():
                raise RuntimeError(f"Forbidden file leaked into archive: {entry}")

    return zip_path


def main() -> int:
    try:
        manifest = preflight_check()
        version = manifest["version"]
        zip_path = build_release_zip(version)
        size_kb = zip_path.stat().st_size / 1024.0

        print("Preflight checks passed:")
        print(f"  Name:        {manifest['name']} ({len(manifest['name'])} chars)")
        print(f"  Description: {len(manifest['description'])}/132 chars")
        print(f"  Version:     {version}")
        print(f"  Output ZIP:  {zip_path}")
        print(f"  Archive size:{size_kb:.2f} KB ({len(ALLOWED_FILES)} files)")
        print("  Included files:")
        for rel in ALLOWED_FILES:
            print(f"    - {rel}")
        return 0
    except Exception as exc:
        print(f"[ERROR] Packaging failed: {exc}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
