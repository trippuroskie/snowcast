import pytest
import requests

from snowcast import http


class Reply:
    url = "https://example.test"

    def __init__(self, status, body=None):
        self.status_code = status
        self.text = str(body)
        self._body = body

    def json(self):
        return self._body


@pytest.fixture
def fake(monkeypatch):
    """Queue up replies (or exceptions); returns the queue, the waits and the timeouts used."""
    replies, waits, timeouts = [], [], []

    def get(url, params, timeout):
        timeouts.append(timeout)
        reply = replies.pop(0)
        if isinstance(reply, Exception):
            raise reply
        return reply

    monkeypatch.setattr(http._session, "get", get)
    monkeypatch.setattr(http.time, "sleep", waits.append)
    return replies, waits, timeouts


def test_rate_limit_waits_out_the_minute(fake):
    replies, waits, _ = fake
    replies += [Reply(429), Reply(429), Reply(200, {"ok": 1})]
    assert http.get_json("u", {}) == {"ok": 1}
    assert len(waits) == 2 and min(waits) > 60


def test_outage_is_retried_for_minutes_without_a_wait_after_the_last_try(fake):
    replies, waits, _ = fake
    replies += [Reply(503)] * 7
    with pytest.raises(RuntimeError, match="after 7 attempts"):
        http.get_json("u", {})
    assert waits == [4, 8, 16, 32, 60, 60]


def test_unreachable_host_fails_fast_and_recovers(fake):
    replies, _, timeouts = fake
    replies += [requests.ConnectTimeout("timed out"), Reply(200, [1])]
    assert http.get_json("u", {}) == [1]
    assert all(connect <= 10 for connect, _read in timeouts)


def test_client_errors_are_not_retried(fake):
    replies, waits, _ = fake
    replies += [Reply(400, "bad request")]
    with pytest.raises(RuntimeError, match="HTTP 400"):
        http.get_json("u", {})
    assert waits == []
