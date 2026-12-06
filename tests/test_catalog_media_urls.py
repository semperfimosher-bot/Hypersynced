from types import SimpleNamespace
from typing import cast
from uuid import uuid4

import pytest
from httpx import (
    ASGITransport,
    AsyncClient,
)

from backend.app.api.routes import (
    catalog as catalog_route,
)
from backend.app.main import app
from backend.app.models.media import Track


@pytest.mark.asyncio
async def test_catalog_returns_stable_artwork_and_signed_audio_urls(
    monkeypatch,
) -> None:
    track_id = uuid4()

    track = SimpleNamespace(
        id=track_id,
        title="Fast Song",
        artist="HyperSync",
        album="Direct B2",
        genre="Electronic",
        duration_seconds=180,
        mime_type="audio/mpeg",
        file_size=5_000_000,
        b2_object_key=("audio/fast-song.mp3"),
        artwork_object_key=("artwork/fast-song.jpg"),
        is_published=True,
    )

    class FakeResult:
        @staticmethod
        def scalars():
            return FakeResult()

        @staticmethod
        def all():
            return [track]

        async def partitions(self, size):
            yield [track]

        async def close(self):
            pass

    class FakeSession:
        async def __aenter__(self):
            return self

        async def __aexit__(
            self,
            exc_type,
            exc,
            tb,
        ):
            return False

        async def execute(
            self,
            *args,
            **kwargs,
        ):
            return FakeResult()

        async def stream(self, *args, **kwargs):
            return FakeResult()

    monkeypatch.setattr(
        catalog_route,
        "get_session_factory",
        lambda: lambda: FakeSession(),
    )

    monkeypatch.setattr(
        catalog_route,
        "get_settings",
        lambda: SimpleNamespace(
            environment="production",
        ),
    )

    def fake_sign(
        object_key,
        *,
        ttl_seconds=None,
    ):
        return f"https://s3.example.test/bucket/{object_key}?X-Amz-Signature=test"

    monkeypatch.setattr(
        catalog_route,
        "create_presigned_download_url",
        fake_sign,
        raising=False,
    )

    transport = ASGITransport(
        app=app,
    )

    async with AsyncClient(
        transport=transport,
        base_url="http://test",
    ) as client:
        response = await client.get(
            "/api/catalog/tracks",
        )

    assert response.status_code == 200

    payload = response.json()

    assert len(payload) == 1

    assert payload[0]["audio_url"] == (
        "https://s3.example.test/bucket/audio/fast-song.mp3?X-Amz-Signature=test"
    )

    assert payload[0]["artwork_url"] == (
        f"/api/catalog/tracks/{track_id}/artwork"
    )
    assert payload[0]["artwork_source_url"].startswith("https://s3.example.test/bucket/artwork/fast-song.jpg")
    assert payload[0]["artwork_source_expires_at"] > 0

    assert payload[0]["mime_type"] == ("audio/mpeg")

    assert payload[0]["file_size"] == (5_000_000)

    assert payload[0]["media_version"] is not None

    assert isinstance(
        payload[0]["media_version"],
        str,
    )

    assert payload[0]["media_version"]


def test_catalog_media_urls_fall_back_when_signing_fails(
    monkeypatch,
) -> None:
    track_id = uuid4()

    track = cast(
        Track,
        SimpleNamespace(
            id=track_id,
            b2_object_key="audio/demo.mp3",
            artwork_object_key="artwork/demo.jpg",
        ),
    )

    monkeypatch.setattr(
        catalog_route,
        "get_settings",
        lambda: SimpleNamespace(
            environment="production",
        ),
    )

    def fail_sign(
        object_key: str,
    ) -> str:
        raise RuntimeError("B2_ENDPOINT is not configured.")

    monkeypatch.setattr(
        catalog_route,
        "create_presigned_download_url",
        fail_sign,
    )

    assert (
        catalog_route._track_audio_url(
            track,
        )
        == f"/api/audio/{track_id}"
    )

    assert catalog_route._track_artwork_url(
        track,
    ) == (f"/api/catalog/tracks/{track_id}/artwork")


def test_catalog_track_response_exposes_media_cache_metadata() -> None:
    response = catalog_route.TrackResponse(
        id=uuid4(),
        title="Fast Song",
        artist="HyperSync",
        album="Direct B2",
        genre="Electronic",
        duration_seconds=180,
        mime_type="audio/mpeg",
        file_size=5_000_000,
        media_version="media-v1",
    )

    assert response.genre == ("Electronic")

    assert response.mime_type == ("audio/mpeg")

    assert response.file_size == (5_000_000)

    assert response.media_version == ("media-v1")


@pytest.mark.asyncio
async def test_get_track_returns_media_cache_metadata(
    monkeypatch,
) -> None:
    track_id = uuid4()

    track = cast(
        Track,
        SimpleNamespace(
            id=track_id,
            title="Fast Song",
            artist="HyperSync",
            album="Direct B2",
            genre="Electronic",
            duration_seconds=180,
            mime_type="audio/mpeg",
            file_size=5_000_000,
            b2_object_key="audio/fast-song.mp3",
            artwork_object_key=None,
            is_published=True,
        ),
    )

    class FakeResult:
        @staticmethod
        def scalar_one_or_none():
            return track

    class FakeSession:
        async def __aenter__(self):
            return self

        async def __aexit__(
            self,
            exc_type,
            exc,
            tb,
        ):
            return False

        async def execute(
            self,
            *args,
            **kwargs,
        ):
            return FakeResult()

    monkeypatch.setattr(
        catalog_route,
        "get_session_factory",
        lambda: lambda: FakeSession(),
    )

    monkeypatch.setattr(
        catalog_route,
        "get_settings",
        lambda: SimpleNamespace(
            environment="development",
        ),
    )

    response = await catalog_route.get_track(
        track_id,
    )

    assert response.genre == ("Electronic")

    assert response.mime_type == ("audio/mpeg")

    assert response.file_size == (5_000_000)

    assert response.media_version is not None



@pytest.mark.asyncio
async def test_artwork_proxy_redirects_to_b2_without_server_side_stream(
    monkeypatch,
) -> None:
    track = SimpleNamespace(
        id=uuid4(),
        is_published=True,
        artwork_object_key="artwork/private.jpg",
    )

    class FakeResult:
        @staticmethod
        def scalar_one_or_none():
            return track

    class FakeSession:
        async def __aenter__(self):
            return self
        async def __aexit__(self, exc_type, exc, tb):
            return False

        async def execute(self, *args, **kwargs):
            return FakeResult()

    monkeypatch.setattr(
        catalog_route,
        "get_session_factory",
        lambda: lambda: FakeSession(),
    )
    monkeypatch.setattr(
        catalog_route,
        "create_presigned_download_url",
        lambda key: f"https://b2.example.test/{key}?signature=test",
    )
    monkeypatch.setattr(
        catalog_route,
        "get_settings",
        lambda: SimpleNamespace(client_cache_hours=24),
    )

    response = await catalog_route.get_track_artwork(track.id)

    assert response.status_code == 302
    assert response.headers["location"] == (
        "https://b2.example.test/artwork/private.jpg?signature=test"
    )
    assert response.headers["cache-control"] == (
        "no-store, no-cache, must-revalidate, max-age=0"
    )
    assert response.headers["cdn-cache-control"] == "no-store"
    assert response.headers["surrogate-control"] == "no-store"


@pytest.mark.asyncio
async def test_artwork_proxy_returns_retryable_503_when_signing_fails(
    monkeypatch,
) -> None:
    from fastapi import HTTPException

    track = SimpleNamespace(
        id=uuid4(),
        is_published=True,
        artwork_object_key="artwork/private.jpg",
    )

    class FakeResult:
        @staticmethod
        def scalar_one_or_none():
            return track

    class FakeSession:
        async def __aenter__(self):
            return self
        async def __aexit__(self, exc_type, exc, tb):
            return False
        async def execute(self, *args, **kwargs):
            return FakeResult()

    monkeypatch.setattr(catalog_route, "get_session_factory", lambda: lambda: FakeSession())

    def fail_signing(object_key: str) -> str:
        raise RuntimeError("private-storage-credentials-detail")

    monkeypatch.setattr(
        catalog_route,
        "create_presigned_download_url",
        fail_signing,
    )
    with pytest.raises(HTTPException) as caught:
        await catalog_route.get_track_artwork(track.id)

    assert caught.value.status_code == 503
    assert caught.value.headers == {"Retry-After": "5"}
    assert caught.value.detail == (
        "Artwork is temporarily unavailable. Please retry later."
    )
    assert "private-storage-credentials-detail" not in caught.value.detail
