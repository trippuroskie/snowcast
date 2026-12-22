"""A small JSON GET helper with backoff for rate limits and transient errors."""

from __future__ import annotations

import time
from typing import Any

import requests

USER_AGENT = "snowcast/0.1 (personal research project)"
RETRY_STATUS = {429, 500, 502, 503, 504}
# Seconds to (connect, read). A host that doesn't answer in 10 s is down; a slow reply isn't.
TIMEOUT = (10, 60)
MAX_WAIT_S = 60
# Open-Meteo's per-minute limit clears when its minute ends, so a shorter wait only spends an attempt.
RATE_LIMIT_WAIT_S = 65

_session = requests.Session()
_session.headers["User-Agent"] = USER_AGENT


def get_json(url: str, params: dict[str, Any], retries: int = 7,
             timeout: float | tuple[float, float] = TIMEOUT) -> Any:
    last_error: Exception | None = None
    for attempt in range(retries):
        wait = min(MAX_WAIT_S, 4 * 2**attempt)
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
            if resp.status_code == 429:
                wait = RATE_LIMIT_WAIT_S
        if attempt < retries - 1:  # no point waiting after the last try
            time.sleep(wait)
    raise RuntimeError(f"giving up on {url} after {retries} attempts") from last_error
