from datetime import datetime, timezone
from types import SimpleNamespace
from unittest.mock import MagicMock

import pytest
import requests

from fastapi import HTTPException, Response

from backend.app import admob_reporting as report
from backend.app import admob_reward_routes as ads

APP = "ca-app-pub-1234567890123456~1234567890"


@pytest.fixture(autouse=True)
def env(monkeypatch):
    values = {
        "ENABLED": "false",
        "PUBLISHER_ID": "pub-1234567890123456",
        "APP_ID": APP,
        "CLIENT_ID": "test-client",
        "CLIENT_SECRET": "test-secret",
        "REFRESH_TOKEN": "test-refresh",
    }

    for key, value in values.items():
        monkeypatch.setenv(
            "LIDYACHAT_ADMOB_REPORT_" + key,
            value
        )

    report._cache.clear()
    yield
    report._cache.clear()


def enable(monkeypatch):
    monkeypatch.setenv(
        "LIDYACHAT_ADMOB_REPORT_ENABLED",
        "true"
    )


def sample(spec):
    return [
        {"header": {
            "dateRange": spec["dateRange"],
            "localizationSettings": {
                "currencyCode": "USD"
            },
        }},
        {"row": {
            "dimensionValues": {
                "APP": {"value": APP},
                "FORMAT": {"value": "REWARDED"},
            },
            "metricValues": {
                "AD_REQUESTS": {"integerValue": "20"},
                "MATCHED_REQUESTS": {"integerValue": "15"},
                "IMPRESSIONS": {"integerValue": "10"},
                "CLICKS": {"integerValue": "2"},
                "ESTIMATED_EARNINGS": {
                    "microsValue": "1250000"
                },
            },
        }},
        {"footer": {"matchingRowCount": "1"}},
    ]


def test_disabled_no_network(monkeypatch):
    fetch = MagicMock()

    monkeypatch.setattr(
        report, "fetch_report", fetch
    )

    assert report.get_report(7) == {
        "status": "disabled"
    }

    fetch.assert_not_called()


def test_missing_credentials(monkeypatch):
    enable(monkeypatch)

    monkeypatch.delenv(
        "LIDYACHAT_ADMOB_REPORT_REFRESH_TOKEN"
    )

    assert report.get_report(7) == {
        "status": "not_configured"
    }


@pytest.mark.parametrize("days", [0, 1, 365])
def test_invalid_period(days):
    with pytest.raises(ValueError):
        report.get_report(days)


def test_date_range():
    spec = report.report_spec(
        APP, 7,
        datetime(2026, 12, 3, 12,
                 tzinfo=timezone.utc)
    )

    assert spec["dateRange"] == {
        "startDate": {
            "year": 2026, "month": 11, "day": 26
        },
        "endDate": {
            "year": 2026, "month": 12, "day": 2
        }
    }


def test_report_metrics():
    spec = report.report_spec(APP, 7)

    result = report.summarize(
        sample(spec), APP, spec
    )

    assert result["currency"] == "USD"
    assert result["estimated"] is True

    assert result["totals"] == {
        "requests": 20,
        "matched": 15,
        "impressions": 10,
        "clicks": 2,
        "earnings_micros": 1250000,
    }


def test_wrong_app_rejected():
    spec = report.report_spec(APP, 7)
    data = sample(spec)

    data[1]["row"]["dimensionValues"][
        "APP"
    ]["value"] = "another-app"

    with pytest.raises(ValueError):
        report.summarize(data, APP, spec)


def test_incomplete_report_rejected():
    spec = report.report_spec(APP, 7)
    data = sample(spec)

    data[-1]["footer"]["matchingRowCount"] = "101"

    with pytest.raises(ValueError):
        report.summarize(data, APP, spec)


def test_provider_failure_no_secret(monkeypatch):
    enable(monkeypatch)

    fetch = MagicMock(
        side_effect=requests.RequestException(
            "private-token"
        )
    )

    monkeypatch.setattr(
        report, "fetch_report", fetch
    )

    for _ in range(2):
        assert report.get_report(7) == {
            "status": "unavailable"
        }

    fetch.assert_called_once()


def test_cache(monkeypatch):
    enable(monkeypatch)

    def fake(cfg, spec):
        return report.summarize(
            sample(spec), cfg["app"], spec
        )

    fetch = MagicMock(side_effect=fake)

    monkeypatch.setattr(
        report, "fetch_report", fetch
    )

    a = report.get_report(7)
    b = report.get_report(7)

    assert a == b
    assert a["status"] == "ready"
    fetch.assert_called_once()


def test_oauth_request(monkeypatch):
    spec = report.report_spec(APP, 7)

    token = MagicMock()
    token.json.return_value = {
        "access_token": "mock-access"
    }

    data = MagicMock()
    data.json.return_value = sample(spec)

    post = MagicMock(
        side_effect=[token, data]
    )

    monkeypatch.setattr(
        report.requests, "post", post
    )

    result = report.fetch_report(
        report.settings(), spec
    )

    assert result["status"] == "ready"
    assert post.call_count == 2

    first, second = post.call_args_list

    assert first.args[0] == report.TOKEN_URL
    assert first.kwargs["allow_redirects"] is False

    assert second.kwargs["headers"][
        "Authorization"
    ] == "Bearer mock-access"

    assert second.kwargs["allow_redirects"] is False

    assert second.kwargs["json"] == {
        "reportSpec": spec
    }


def endpoint():
    path = "/v1/admob/admin/report"

    if not any(
        getattr(r, "path", None) == path
        for r in ads.router.routes
    ):
        ads.register_auth(lambda: None)

    return next(
        r.endpoint for r in ads.router.routes
        if getattr(r, "path", None) == path
    )


def test_owner_required(monkeypatch):
    denied = MagicMock(
        side_effect=HTTPException(403, "Forbidden")
    )

    fetch = MagicMock()

    monkeypatch.setattr(
        ads, "require_center_owner", denied
    )

    monkeypatch.setattr(
        report, "get_report", fetch
    )

    with pytest.raises(HTTPException) as error:
        endpoint()(
            response=Response(),
            days=7,
            user=SimpleNamespace(id="ordinary"),
            db=MagicMock(),
        )

    assert error.value.status_code == 403
    fetch.assert_not_called()


def test_owner_report_no_store(monkeypatch):
    monkeypatch.setattr(
        ads, "require_center_owner",
        MagicMock()
    )

    response = Response()

    result = endpoint()(
        response=response,
        days=30,
        user=SimpleNamespace(id="owner"),
        db=MagicMock(),
    )

    assert result["status"] == "disabled"

    assert response.headers[
        "cache-control"
    ] == "no-store"

def test_provider_count_mismatch():
    spec = report.report_spec(APP, 7)
    data = sample(spec)
    data[-1]["footer"]["matchingRowCount"] = "2"

    result = report.summarize(data, APP, spec)

    assert result["row_count_mismatch"] is True
    assert result["warnings_present"] is True
    assert result["received_rows"] == 1


def test_v13_empty_report_is_successful():
    spec = report.report_spec(APP, 7)

    data = sample(spec)
    data.pop(1)
    data[-1]["footer"]["matchingRowCount"] = "0"

    result = report.summarize(data, APP, spec)

    assert result["status"] == "ready"
    assert result["received_rows"] == 0
    assert result["formats"] == []
    assert result["warnings_present"] is False
    assert result["row_count_mismatch"] is False

    assert all(
        value == 0
        for value in result["totals"].values()
    )


def test_v13_successful_report_timestamp(monkeypatch):
    enable(monkeypatch)

    def fake(cfg, spec):
        return report.summarize(
            sample(spec), cfg["app"], spec
        )

    monkeypatch.setattr(
        report, "fetch_report", fake
    )

    result = report.get_report(7)

    assert result["status"] == "ready"

    fetched = datetime.fromisoformat(
        result["fetched_at"]
    )

    assert fetched.tzinfo is not None

    assert report.get_report(7)["fetched_at"] == \
        result["fetched_at"]
