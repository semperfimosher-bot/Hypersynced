from types import SimpleNamespace
from unittest.mock import Mock

import pytest

from backend.app.services import b2 as b2_service

VALID_SETTINGS = {
    "b2_key_id": "fixture-key-id",
    "b2_application_key": "fixture-application-key",
    "b2_bucket_name": "fixture-bucket",
}


@pytest.mark.parametrize(
    "endpoint",
    [
        "http://s3.us-west-004.backblazeb2.com",
        "https://user:password@s3.us-west-004.backblazeb2.com",
        "https://s3.us-west-004.backblazeb2.com/other-bucket",
        "https://s3.us-west-004.backblazeb2.com/?redirect=example",
        "https://s3.us-west-004.backblazeb2.com/#fragment",
        "https://s3.us-west-004.backblazeb2.com:8443",
        "https://storage.attacker.example",
        "https://s3.us-west-004.attacker.backblazeb2.com",
    ],
)
def test_s3_client_rejects_unsafe_or_malformed_endpoint_origins(
    monkeypatch,
    endpoint: str,
) -> None:
    client_factory = Mock()
    monkeypatch.setattr(
        b2_service,
        "get_settings",
        lambda: SimpleNamespace(
            **VALID_SETTINGS,
            b2_endpoint=endpoint,
        ),
    )
    monkeypatch.setattr(
        b2_service,
        "boto3",
        SimpleNamespace(client=client_factory),
    )
    b2_service.get_b2_s3_client.cache_clear()

    try:
        with pytest.raises(
            RuntimeError,
            match="HTTPS Backblaze S3 endpoint origin",
        ):
            b2_service.get_b2_s3_client()

        client_factory.assert_not_called()
    finally:
        b2_service.get_b2_s3_client.cache_clear()


def test_s3_client_accepts_https_backblaze_endpoint_origin(monkeypatch) -> None:
    client_factory = Mock(return_value=object())
    endpoint = "https://s3.us-west-004.backblazeb2.com"
    monkeypatch.setattr(
        b2_service,
        "get_settings",
        lambda: SimpleNamespace(
            **VALID_SETTINGS,
            b2_endpoint=endpoint,
        ),
    )
    monkeypatch.setattr(
        b2_service,
        "boto3",
        SimpleNamespace(client=client_factory),
    )
    b2_service.get_b2_s3_client.cache_clear()

    try:
        assert b2_service.get_b2_s3_client() is not None
        assert client_factory.call_args.kwargs["endpoint_url"] == endpoint
        assert client_factory.call_args.kwargs["region_name"] == "us-west-004"
    finally:
        b2_service.get_b2_s3_client.cache_clear()


def test_ensure_b2_bucket_cors_merges_app_origins_without_removing_existing_rules(monkeypatch):
    existing = {
        "ID": "existing-upload-rule",
        "AllowedOrigins": ["https://admin.example.test"],
        "AllowedMethods": ["PUT"],
        "AllowedHeaders": ["content-type"],
        "MaxAgeSeconds": 600,
    }
    calls = {}
    class FakeClient:
        def get_bucket_cors(self, **kwargs):
            assert kwargs == {"Bucket": "hypersync"}
            return {"CORSRules": [existing]}
        def put_bucket_cors(self, **kwargs):
            calls.update(kwargs)

    monkeypatch.setattr(b2_service, "get_b2_s3_client", lambda: FakeClient())
    monkeypatch.setattr(
        b2_service,
        "get_settings",
        lambda: SimpleNamespace(
            b2_bucket_name="hypersync",
            frontend_origins="https://hypersynced.app,https://preview.hypersynced.app",
            frontend_public_url="https://hypersynced.app",
        ),
    )

    assert b2_service.ensure_b2_bucket_cors() is True
    rules = calls["CORSConfiguration"]["CORSRules"]
    assert existing in rules
    app_rule = next(rule for rule in rules if rule["ID"] == "hypersynced-browser-media")
    assert app_rule["AllowedOrigins"] == [
        "https://hypersynced.app",
        "https://preview.hypersynced.app",
    ]
    assert app_rule["AllowedMethods"] == ["GET", "HEAD"]
    assert "Range" in app_rule["AllowedHeaders"]
    assert "Content-Range" in app_rule["ExposeHeaders"]


def test_ensure_b2_bucket_cors_does_not_rewrite_identical_rule(monkeypatch):
    rule = {
        "ID": "hypersynced-browser-media",
        "AllowedOrigins": ["https://hypersynced.app"],
        "AllowedMethods": ["GET", "HEAD"],
        "AllowedHeaders": [
            "Range", "If-Range", "If-None-Match", "If-Modified-Since",
            "Origin", "Content-Type",
        ],
        "ExposeHeaders": [
            "Accept-Ranges", "Content-Range", "Content-Length",
            "Content-Type", "ETag", "Last-Modified",
        ],
        "MaxAgeSeconds": 86400,
    }
    class FakeClient:
        def get_bucket_cors(self, **kwargs):
            return {"CORSRules": [rule]}
        def put_bucket_cors(self, **kwargs):
            raise AssertionError("Identical CORS rules must not be rewritten")

    monkeypatch.setattr(b2_service, "get_b2_s3_client", lambda: FakeClient())
    monkeypatch.setattr(
        b2_service,
        "get_settings",
        lambda: SimpleNamespace(
            b2_bucket_name="hypersync",
            frontend_origins="https://hypersynced.app",
            frontend_public_url="https://hypersynced.app",
        ),
    )

    assert b2_service.ensure_b2_bucket_cors() is False
