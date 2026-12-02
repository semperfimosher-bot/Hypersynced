from datetime import UTC, datetime
from types import SimpleNamespace
from typing import cast
from uuid import uuid4

import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from backend.app.api.routes import (
    users as users_route,
)
from backend.app.models.account import User
from backend.app.models.media import Track
from backend.app.services import track_urls


def make_track() -> tuple[
    object,
    Track,
]:
    track_id = uuid4()

    track = cast(
        Track,
        SimpleNamespace(
            id=track_id,
            b2_object_key=("audio/demo.mp3"),
            artwork_object_key=("artwork/demo.jpg"),
        ),
    )

    return track_id, track


def test_profile_media_urls_are_direct_in_production(
    monkeypatch,
) -> None:
    _, track = make_track()

    monkeypatch.setattr(
        track_urls,
        "get_settings",
        lambda: SimpleNamespace(
            environment="production",
        ),
    )

    def fake_sign(
        object_key: str,
    ) -> str:
        return f"https://s3.example.test/bucket/{object_key}?X-Amz-Signature=test"

    monkeypatch.setattr(
        track_urls,
        "create_presigned_download_url",
        fake_sign,
    )

    assert (
        users_route.audio_url(
            track,
        )
        == "https://s3.example.test/"
        "bucket/audio/demo.mp3"
        "?X-Amz-Signature=test"
    )

    assert (
        users_route.artwork_url(
            track,
        )
        == f"/api/catalog/tracks/{track.id}/artwork"
    )


def test_profile_media_urls_use_local_api_in_development(
    monkeypatch,
) -> None:
    track_id, track = make_track()

    monkeypatch.setattr(
        track_urls,
        "get_settings",
        lambda: SimpleNamespace(
            environment="development",
        ),
    )

    assert (
        users_route.audio_url(
            track,
        )
        == f"/api/audio/{track_id}"
    )

    assert users_route.artwork_url(
        track,
    ) == (f"/api/catalog/tracks/{track_id}/artwork")


def test_profile_media_urls_fall_back_when_signing_fails(
    monkeypatch,
) -> None:
    track_id, track = make_track()

    monkeypatch.setattr(
        track_urls,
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
        track_urls,
        "create_presigned_download_url",
        fail_sign,
    )

    assert (
        users_route.audio_url(
            track,
        )
        == f"/api/audio/{track_id}"
    )

    assert users_route.artwork_url(
        track,
    ) == (f"/api/catalog/tracks/{track_id}/artwork")


def test_profile_track_summary_exposes_media_cache_metadata() -> None:
    summary = users_route.TrackSummary(
        id=uuid4(),
        title="Fast Song",
        artist="HyperSync",
        album="Direct B2",
        audio_url=("https://media.example.test/audio/fast-song.mp3"),
        artwork_url=None,
        mime_type="audio/mpeg",
        file_size=5_000_000,
        media_version="media-version-test",
        play_count=1,
        last_played_at=datetime.now(
            UTC,
        ),
    )

    assert (
        getattr(
            summary,
            "mime_type",
            None,
        )
        == "audio/mpeg"
    )

    assert (
        getattr(
            summary,
            "file_size",
            None,
        )
        == 5_000_000
    )

    assert (
        getattr(
            summary,
            "media_version",
            None,
        )
        == "media-version-test"
    )


@pytest.mark.asyncio
async def test_profile_dashboard_populates_media_cache_metadata() -> None:
    track_id = uuid4()

    track = SimpleNamespace(
        id=track_id,
        title="Fast Song",
        artist="HyperSync",
        album="Direct B2",
        duration_seconds=180,
        mime_type="audio/mpeg",
        file_size=5_000_000,
        b2_object_key=("https://media.example.test/audio/fast-song.mp3"),
        artwork_object_key=None,
    )

    now = datetime.now(
        UTC,
    )

    class FakeResult:
        def __init__(
            self,
            *,
            scalar=0,
            rows=None,
        ) -> None:
            self.scalar = scalar
            self.rows = rows if rows is not None else []

        def scalar_one(self):
            return self.scalar

        def all(self):
            return self.rows

    class FakeSession:
        def __init__(self) -> None:
            self.statements = []
            self.results = iter(
                [
                    FakeResult(scalar=0),
                    FakeResult(scalar=0),
                    FakeResult(scalar=0),
                    FakeResult(scalar=1),
                    FakeResult(scalar=180),
                    FakeResult(
                        rows=[
                            (
                                track,
                                1,
                                now,
                            )
                        ],
                    ),
                    FakeResult(rows=[]),
                ]
            )

        async def execute(
            self,
            _statement,
        ):
            self.statements.append(
                _statement,
            )

            return next(
                self.results,
            )

    user = cast(
        User,
        SimpleNamespace(
            id=uuid4(),
            username="listener",
            created_at=now,
            role=SimpleNamespace(
                value="user",
            ),
            profile=SimpleNamespace(
                display_name="Listener",
                bio=None,
                music_activity_public=True,
                avatar_object_key=None,
            ),
        ),
    )

    fake_session = FakeSession()

    session = cast(
        AsyncSession,
        fake_session,
    )

    dashboard = await users_route.build_dashboard(
        session,
        user,
    )

    recent_query = str(
        fake_session.statements[5],
    ).upper()

    assert "LIMIT" in recent_query

    assert (
        len(
            dashboard.recently_played,
        )
        == 1
    )

    recent = dashboard.recently_played[0]

    assert recent.mime_type == ("audio/mpeg")

    assert recent.file_size == (5_000_000)

    assert recent.media_version is not None



@pytest.mark.asyncio
async def test_recently_played_endpoint_uses_one_focused_database_query() -> None:
    track_id = uuid4()
    now = datetime.now(UTC)
    track = SimpleNamespace(
        id=track_id,
        title="Fast Song",
        artist="HyperSync",
        album="Direct B2",
        genre="Electronic",
        release_year=2026,
        mime_type="audio/mpeg",
        file_size=5_000_000,
        b2_object_key="audio/demo.mp3",
        artwork_object_key="artwork/demo.jpg",
    )

    class FakeResult:
        def all(self):
            return [(track, 3, now)]

    class FakeSession:
        def __init__(self):
            self.statements = []

        async def execute(self, statement):
            self.statements.append(statement)
            return FakeResult()

    user = cast(User, SimpleNamespace(id=uuid4()))
    fake_session = FakeSession()

    result = await users_route.get_my_recently_played(
        user,
        cast(AsyncSession, fake_session),
        limit=12,
    )

    assert len(fake_session.statements) == 1
    assert len(result) == 1
    assert result[0].id == track_id
    assert result[0].play_count == 3
    assert result[0].last_played_at == now
    assert result[0].audio_url is not None


@pytest.mark.asyncio
async def test_profile_top_artists_include_their_own_stable_artwork_url() -> None:
    now = datetime.now(UTC)
    artist_track = SimpleNamespace(
        id=uuid4(),
        title="Top Track",
        artist="HyperSync",
        album="Artwork",
        artwork_object_key="artwork/top-track.jpg",
    )

    class FakeResult:
        def __init__(self, *, scalar=0, rows=None, first=None):
            self.scalar = scalar
            self.rows = rows or []
            self._first = first

        def scalar_one(self):
            return self.scalar

        def all(self):
            return self.rows

        def scalars(self):
            return self

        def first(self):
            return self._first

    class FakeSession:
        def __init__(self):
            self.results = iter([
                FakeResult(scalar=0),
                FakeResult(scalar=0),
                FakeResult(scalar=0),
                FakeResult(scalar=4),
                FakeResult(scalar=120),
                FakeResult(rows=[]),
                FakeResult(rows=[("HyperSync", 4)]),
                FakeResult(first=artist_track),
            ])

        async def execute(self, _statement):
            return next(self.results)

    user = cast(
        User,
        SimpleNamespace(
            id=uuid4(),
            username="listener",
            created_at=now,
            role=SimpleNamespace(value="user"),
            profile=SimpleNamespace(
                display_name="Listener",
                bio=None,
                music_activity_public=True,
                avatar_object_key=None,
            ),
        ),
    )
    dashboard = await users_route.build_dashboard(
        cast(AsyncSession, FakeSession()),
        user,
    )
    assert dashboard.top_artists[0].artist == "HyperSync"
    assert dashboard.top_artists[0].artwork_url == (
        f"/api/catalog/tracks/{artist_track.id}/artwork"
    )
