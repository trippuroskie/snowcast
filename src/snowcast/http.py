"""A small JSON GET helper with backoff for rate limits and transient errors."""

from __future__ import annotations

import time
from typing import Any

import requests

USER_AGENT = "snowcast/0.1 (personal research project)"
RETRY_STATUS = {429, 500, 502, 503, 504}

_session = requests.Session()
_session.headers["User-Agent"] = USER_AGENT


def get_json(url: str, params: dict[str, Any], retries: int = 5, timeout: float = 120) -> Any:
    last_error: Exception | None = None
    for attempt in range(retries):
        try:
            resp = _session.get(url, params=params, timeout=timeout)
        except requests.RequestException as exc:
            last_error = exc
        else:
            if resp.status_code == 200:
                return resp.json()
            if resp.status_code not in RETRY_STATUS:
                raise RuntimeError(f"HTTP {resp.status_code} for {resp.url}: {resp.text[:500]}")
            last_error = RuntimeError(f"HTTP {resp.status_code}: {resp.text[:200]}")
        # Open-Meteo's per-minute limit resets within 60 s.
        time.sleep(min(60, 4 * 2**attempt))
    raise RuntimeError(f"giving up on {url} after {retries} attempts") from last_error
