from __future__ import annotations

from datetime import (
    UTC,
    datetime,
    timedelta,
)

import pytest
from sqlalchemy import select
from sqlalchemy.ext.asyncio import async_sessionmaker

from backend.app.api.routes import (
    artists as artist_routes,
)
from backend.app.models.account import (
    AccountType,
    ListeningEvent,
    User,
    UserProfile,
)
from backend.app.models.artist import (
    ArtistFollow,
    ArtistProfile,
)
from backend.app.models.base import Base
from backend.app.models.media import (
    Track,
    TrackArtistCredit,
    TrackIdentity,
)
from backend.app.services.artists import (
    backfill_missing_artist_profiles,
    ensure_artist_profile,
)
from backend.app.services.media_identity import (
    sync_track_media_identity,
)
from scripts.verification.postgres_database import create_postgres_test_engine


@pytest.mark.asyncio
async def test_artist_profile_is_unique_and_reports_stats_and_follow_state(monkeypatch) -> None:
    engine = create_postgres_test_engine()

    async with engine.begin() as connection:
        await connection.run_sync(
            Base.metadata.create_all,
            tables=[
                Base.metadata.tables[
                    User.__tablename__
                ],
                Base.metadata.tables[
                    UserProfile.__tablename__
                ],
                Base.metadata.tables[
                    Track.__tablename__
                ],
                Base.metadata.tables[
                    TrackIdentity.__tablename__
                ],
                Base.metadata.tables[
                    TrackArtistCredit.__tablename__
                ],
                Base.metadata.tables[
                    ListeningEvent.__tablename__
                ],
                Base.metadata.tables[
                    ArtistProfile.__tablename__
                ],
                Base.metadata.tables[
                    ArtistFollow.__tablename__
                ],
            ],
        )

    session_factory = async_sessionmaker(
        engine,
        expire_on_commit=False,
    )

    async with session_factory() as session:
        listener = User(
            account_type=(
                AccountType.REGISTERED
            ),
            email="artist-listener@example.test",
            username="artist-listener",
            username_normalized="artist-listener",
            password_hash="hash",
        )

        session.add(listener)
        await session.flush()

        public_profile = UserProfile(
            user_id=listener.id,
            display_name="Public Listener",
            is_public=True,
            music_activity_public=True,
        )
        private_listener = User(
            account_type=AccountType.REGISTERED,
            email="private-listener@example.test",
            username="private-listener",
            username_normalized="private-listener",
            password_hash="hash",
        )
        session.add(private_listener)
        guest_listener = User(account_type=AccountType.GUEST)
        session.add(guest_listener)
        await session.flush()
        session.add_all([
            public_profile,
            UserProfile(
                user_id=private_listener.id,
                display_name="Private Listener",
                is_public=True,
                music_activity_public=False,
            ),
        ])

        release_base = datetime(
            2026,
            1,
            1,
            tzinfo=UTC,
        )

        first = Track(
            title="First Song",
            artist="Example Artist",
            album="First Album",
            b2_object_key="audio/artist-first.mp3",
            artwork_object_key="artwork/first-album-cover.jpg",
            mime_type="audio/mpeg",
            file_size=100,
            duration_seconds=120,
            is_published=True,
            created_at=release_base,
        )

        second = Track(
            title="New Single",
            artist="Example Artist",
            album=None,
            b2_object_key="audio/artist-second.mp3",
            mime_type="audio/mpeg",
            file_size=100,
            duration_seconds=140,
            is_published=True,
            created_at=(
                release_base
                + timedelta(
                    days=1,
                )
            ),
        )

        session.add_all(
            [
                first,
                second,
            ]
        )

        await session.flush()

        session.add_all(
            [
                ListeningEvent(
                    user_id=listener.id,
                    track_id=first.id,
                ),
                ListeningEvent(
                    user_id=listener.id,
                    track_id=first.id,
                ),
                ListeningEvent(
                    user_id=listener.id,
                    track_id=second.id,
                ),
                ListeningEvent(
                    user_id=private_listener.id,
                    track_id=first.id,
                ),
                ListeningEvent(
                    user_id=guest_listener.id,
                    track_id=second.id,
                ),
            ]
        )

        profile_a = await ensure_artist_profile(
            session,
            "Example Artist",
        )

        profile_b = await ensure_artist_profile(
            session,
            "example artist",
        )

        assert profile_a.id == profile_b.id

        await session.commit()

        monkeypatch.setattr(
            artist_routes,
            "_track_artwork_url",
            lambda track: (
                "https://art.example/cover.jpg"
                if track.artwork_object_key
                else None
            ),
        )

        response = await artist_routes.get_artist_profile(
            "Example Artist",
            session,
            listener,
        )

        assert response.name == "Example Artist"
        # Artist hero art now reuses existing album artwork.
        assert response.artwork_url == "https://art.example/cover.jpg"
        assert response.track_count == 2
        assert response.album_count == 2
        assert response.total_plays == 5
        assert response.monthly_listeners == 3
        assert response.followers_count == 0
        assert response.is_following is False
        assert len(
            response.tracks,
        ) == 2
        assert [
            track.title
            for track
            in response.tracks
        ] == [
            "New Single",
            "First Song",
        ]
        assert len(
            response.popular_tracks,
        ) == 2
        assert (
            response.popular_tracks[0].title
            == "First Song"
        )

        followed = await artist_routes.follow_artist(
            "Example Artist",
            listener,
            session,
        )

        assert followed.is_following is True
        assert followed.followers_count == 1

        followers = await artist_routes.get_artist_followers(
            "Example Artist",
            session,
        )
        assert followers.total_count == 1
        assert followers.visible_count == 1
        assert followers.private_count == 0
        assert followers.followers[0].username == "artist-listener"

        listeners = await artist_routes.get_artist_listeners(
            "Example Artist",
            session,
        )
        assert listeners.total_count == 3
        assert listeners.visible_count == 1
        assert listeners.private_count == 2
        assert {item.display_name for item in listeners.listeners} == {"Public Listener"}
        assert {item.track_title for item in listeners.listeners} == {"First Song", "New Single"}

        unfollowed = await artist_routes.unfollow_artist(
            "Example Artist",
            listener,
            session,
        )

        assert unfollowed.is_following is False
        assert unfollowed.followers_count == 0

    await engine.dispose()


@pytest.mark.asyncio
async def test_existing_catalog_artist_is_created_lazily() -> None:
    engine = create_postgres_test_engine()

    async with engine.begin() as connection:
        await connection.run_sync(
            Base.metadata.create_all,
            tables=[
                Base.metadata.tables[
                    User.__tablename__
                ],
                Base.metadata.tables[
                    Track.__tablename__
                ],
                Base.metadata.tables[
                    TrackIdentity.__tablename__
                ],
                Base.metadata.tables[
                    TrackArtistCredit.__tablename__
                ],
                Base.metadata.tables[
                    ListeningEvent.__tablename__
                ],
                Base.metadata.tables[
                    ArtistProfile.__tablename__
                ],
                Base.metadata.tables[
                    ArtistFollow.__tablename__
                ],
            ],
        )

    session_factory = async_sessionmaker(
        engine,
        expire_on_commit=False,
    )

    async with session_factory() as session:
        session.add(
            Track(
                title="Legacy Song",
                artist="Legacy Artist",
                album="Archive",
                b2_object_key="audio/legacy-artist.mp3",
                mime_type="audio/mpeg",
                is_published=True,
            )
        )

        await session.commit()

        response = await artist_routes.get_artist_profile(
            "Legacy Artist",
            session,
            None,
        )

        assert response.name == "Legacy Artist"
        assert response.track_count == 1

        profile_count = (
            await session.execute(
                select(
                    ArtistProfile,
                )
            )
        ).scalars().all()

        assert len(profile_count) == 1

    await engine.dispose()


@pytest.mark.asyncio
async def test_artist_profiles_include_collaboration_credits() -> None:
    engine = create_postgres_test_engine()

    async with engine.begin() as connection:
        await connection.run_sync(
            Base.metadata.create_all,
            tables=[
                Base.metadata.tables[
                    User.__tablename__
                ],
                Base.metadata.tables[
                    Track.__tablename__
                ],
                Base.metadata.tables[
                    TrackIdentity.__tablename__
                ],
                Base.metadata.tables[
                    TrackArtistCredit.__tablename__
                ],
                Base.metadata.tables[
                    ListeningEvent.__tablename__
                ],
                Base.metadata.tables[
                    ArtistProfile.__tablename__
                ],
                Base.metadata.tables[
                    ArtistFollow.__tablename__
                ],
            ],
        )

    session_factory = async_sessionmaker(
        engine,
        expire_on_commit=False,
    )

    async with session_factory() as session:
        track = Track(
            title="Collaboration Song",
            artist=(
                "Bailey Zimmerman & Brandon Lake"
            ),
            album="Collaboration Album",
            b2_object_key=(
                "audio/collaboration-song.mp3"
            ),
            mime_type="audio/mpeg",
            is_published=True,
        )

        session.add(
            track,
        )

        await session.commit()

        bailey = await artist_routes.get_artist_profile(
            "Bailey Zimmerman",
            session,
            None,
        )

        brandon = await artist_routes.get_artist_profile(
            "Brandon Lake",
            session,
            None,
        )

        assert bailey.track_count == 1
        assert brandon.track_count == 1

        assert [
            item.id
            for item in bailey.tracks
        ] == [
            track.id,
        ]

        assert [
            item.id
            for item in brandon.tracks
        ] == [
            track.id,
        ]

        profiles = list(
            (
                await session.execute(
                    select(
                        ArtistProfile,
                    )
                )
            )
            .scalars()
            .all()
        )

        assert {
            profile.name
            for profile in profiles
        } == {
            "Bailey Zimmerman",
            "Brandon Lake",
        }

    await engine.dispose()


@pytest.mark.asyncio
async def test_artist_profile_backfill_converges_legacy_track_credits(
    monkeypatch,
) -> None:
    engine = create_postgres_test_engine()

    async with engine.begin() as connection:
        await connection.run_sync(
            Base.metadata.create_all,
            tables=[
                Base.metadata.tables[
                    Track.__tablename__
                ],
                Base.metadata.tables[
                    TrackIdentity.__tablename__
                ],
                Base.metadata.tables[
                    TrackArtistCredit.__tablename__
                ],
                Base.metadata.tables[
                    ArtistProfile.__tablename__
                ],
            ],
        )

    session_factory = async_sessionmaker(
        engine,
        expire_on_commit=False,
    )

    async with session_factory() as session:
        track = Track(
            title="Legacy Collaboration",
            artist="Bailey Zimmerman & Brandon Lake",
            album="Archive",
            b2_object_key="audio/legacy-collab.mp3",
            mime_type="audio/mpeg",
            is_published=True,
        )

        session.add(
            track,
        )

        await sync_track_media_identity(
            session,
            track,
        )

        await session.commit()

    from backend.app import database as database_module

    monkeypatch.setattr(
        database_module,
        "get_session_factory",
        lambda:
            session_factory,
    )

    processed = (
        await backfill_missing_artist_profiles(
            batch_size=50,
        )
    )

    assert processed == 2

    async with session_factory() as session:
        profiles = list(
            (
                await session.execute(
                    select(
                        ArtistProfile,
                    )
                )
            )
            .scalars()
            .all()
        )

        assert {
            profile.name
            for profile
            in profiles
        } == {
            "Bailey Zimmerman",
            "Brandon Lake",
        }

    await engine.dispose()
