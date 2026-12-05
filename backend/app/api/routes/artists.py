from __future__ import annotations

from datetime import (
    UTC,
    datetime,
    timedelta,
)
from uuid import UUID

from fastapi import (
    APIRouter,
    HTTPException,
    status,
)
from pydantic import BaseModel
from sqlalchemy import (
    func,
    select,
)

from ...models.account import (
    AccountType,
    ListeningEvent,
    User,
    UserProfile,
)
from ...models.artist import (
    ArtistFollow,
    ArtistProfile,
)
from ...models.media import Track
from ...services.artists import (
    ensure_artist_profile,
    load_published_artist_tracks,
    normalize_artist_name,
)
from ..dependencies import (
    CurrentUser,
    DatabaseSession,
    OptionalCurrentUser,
)
from .catalog import (
    _track_artwork_source_fields,
    _track_artwork_url,
    _track_artwork_version,
    _track_audio_url,
    _track_media_version,
)

router = APIRouter(
    prefix="/artists",
    tags=["artists"],
)


class ArtistTrackResponse(BaseModel):
    id: UUID
    title: str
    artist: str
    album: str | None
    genre: str | None = None
    release_year: int | None = None
    duration_seconds: int | None
    audio_url: str | None = None
    artwork_url: str | None = None
    mime_type: str | None = None
    file_size: int | None = None
    media_version: str | None = None
    artwork_version: str | None = None
    artwork_source_url: str | None = None
    artwork_source_expires_at: int | None = None
    global_play_count: int = 0
    released_at: datetime


class ArtistAlbumResponse(BaseModel):
    title: str
    track_count: int
    artwork_url: str | None = None
    released_at: datetime




class ArtistFollowerResponse(BaseModel):
    id: UUID
    username: str
    display_name: str
    avatar_url: str | None = None


class ArtistFollowersResponse(BaseModel):
    total_count: int
    visible_count: int
    private_count: int
    followers: list[ArtistFollowerResponse]


class ArtistListenerResponse(BaseModel):
    id: UUID
    username: str
    display_name: str
    avatar_url: str | None = None
    track_id: UUID
    track_title: str
    track_album: str | None = None
    track_artwork_url: str | None = None
    play_count: int
    last_listened_at: datetime


class ArtistListenersResponse(BaseModel):
    total_count: int
    visible_count: int
    private_count: int
    listeners: list[ArtistListenerResponse]


class ArtistProfileResponse(BaseModel):
    id: UUID
    name: str
    bio: str | None = None
    artwork_url: str | None = None
    followers_count: int
    is_following: bool
    track_count: int
    album_count: int
    total_plays: int
    monthly_listeners: int
    tracks: list[ArtistTrackResponse]
    popular_tracks: list[ArtistTrackResponse]
    new_releases: list[ArtistTrackResponse]
    albums: list[ArtistAlbumResponse]


async def _artist_entity(
    session: DatabaseSession,
    artist_name: str,
) -> ArtistProfile:
    clean = artist_name.strip()
    normalized = normalize_artist_name(
        clean,
    )

    if not normalized:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Artist not found.",
        )

    result = await session.execute(
        select(
            ArtistProfile,
        ).where(
            ArtistProfile.normalized_name
            == normalized,
        )
    )

    profile = result.scalar_one_or_none()

    if profile is not None:
        return profile

    matching_tracks = (
        await load_published_artist_tracks(
            session,
            clean,
            primary_only=False,
            limit=1,
        )
    )

    if not matching_tracks:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Artist not found.",
        )

    profile = await ensure_artist_profile(
        session,
        clean,
    )

    await session.commit()

    return profile


def _track_response(
    track: Track,
    play_count: int,
) -> ArtistTrackResponse:
    return ArtistTrackResponse(
        id=track.id,
        title=track.title,
        artist=track.artist,
        album=track.album,
        genre=track.genre,
        release_year=track.release_year,
        duration_seconds=(
            track.duration_seconds
        ),
        audio_url=(
            _track_audio_url(
                track,
            )
        ),
        artwork_url=(
            _track_artwork_url(
                track,
            )
        ),
        mime_type=track.mime_type,
        file_size=track.file_size,
        media_version=(
            _track_media_version(
                track,
            )
        ),
        artwork_version=(
            _track_artwork_version(
                track,
            )
        ),
        **_track_artwork_source_fields(track),
        global_play_count=max(
            int(
                play_count,
            ),
            0,
        ),
        released_at=track.created_at,
    )


async def _artist_profile_response(
    session: DatabaseSession,
    profile: ArtistProfile,
    viewer: User | None,
) -> ArtistProfileResponse:
    tracks = (
        await load_published_artist_tracks(
            session,
            profile.name,
            primary_only=False,
        )
    )

    tracks.sort(
        key=lambda track:
            track.created_at,
        reverse=True,
    )

    track_ids = [
        track.id
        for track in tracks
    ]

    play_counts: dict[
        UUID,
        int,
    ] = {}

    total_plays = 0
    monthly_listeners = 0

    if track_ids:
        plays_result = await session.execute(
            select(
                ListeningEvent.track_id,
                func.count(
                    ListeningEvent.id,
                ),
            )
            .where(
                ListeningEvent.track_id.in_(
                    track_ids,
                ),
            )
            .group_by(
                ListeningEvent.track_id,
            )
        )

        play_counts = {
            track_id: int(
                count or 0,
            )
            for (
                track_id,
                count,
            ) in plays_result.all()
        }

        total_plays = sum(
            play_counts.values(),
        )

        monthly_result = await session.execute(
            select(
                func.count(
                    func.distinct(
                        ListeningEvent.user_id,
                    ),
                ),
            ).where(
                ListeningEvent.track_id.in_(
                    track_ids,
                ),
                ListeningEvent.listened_at
                >= (
                    datetime.now(
                        UTC,
                    )
                    - timedelta(
                        days=28,
                    )
                ),
            )
        )

        monthly_listeners = int(
            monthly_result.scalar_one()
            or 0
        )

    followers_result = await session.execute(
        select(
            func.count(
                ArtistFollow.user_id,
            ),
        ).where(
            ArtistFollow.artist_id
            == profile.id,
        )
    )

    followers_count = int(
        followers_result.scalar_one()
        or 0
    )

    is_following = False

    if (
        viewer is not None
        and viewer.account_type
        == AccountType.REGISTERED
    ):
        follow_result = await session.execute(
            select(
                ArtistFollow.user_id,
            ).where(
                ArtistFollow.artist_id
                == profile.id,
                ArtistFollow.user_id
                == viewer.id,
            )
        )

        is_following = (
            follow_result.scalar_one_or_none()
            is not None
        )

    ranked_tracks = sorted(
        tracks,
        key=lambda track: (
            -play_counts.get(
                track.id,
                0,
            ),
            -track.created_at.timestamp(),
        ),
    )

    all_tracks = [
        _track_response(
            track,
            play_counts.get(
                track.id,
                0,
            ),
        )
        for track in tracks
    ]

    popular_tracks = [
        _track_response(
            track,
            play_counts.get(
                track.id,
                0,
            ),
        )
        for track in ranked_tracks[:10]
    ]

    new_releases = [
        _track_response(
            track,
            play_counts.get(
                track.id,
                0,
            ),
        )
        for track in tracks[:12]
    ]

    albums_by_key: dict[
        str,
        dict,
    ] = {}

    for track in tracks:
        album_title = (
            track.album.strip()
            if track.album
            and track.album.strip()
            else "Singles"
        )

        key = album_title.casefold()

        if key not in albums_by_key:
            albums_by_key[key] = {
                "title":
                    album_title,
                "track_count":
                    0,
                "artwork_url":
                    _track_artwork_url(
                        track,
                    ),
                "released_at":
                    track.created_at,
            }

        album = albums_by_key[key]
        album["track_count"] += 1

        if (
            not album["artwork_url"]
            and track.artwork_object_key
        ):
            album["artwork_url"] = (
                _track_artwork_url(
                    track,
                )
            )

        if (
            track.created_at
            > album["released_at"]
        ):
            album["released_at"] = (
                track.created_at
            )

    albums = [
        ArtistAlbumResponse(
            **album,
        )
        for album in sorted(
            albums_by_key.values(),
            key=lambda item:
                item["released_at"],
            reverse=True,
        )
    ]

    # Reuse album artwork already in the catalog for artist imagery.
    artwork_url = next((album.artwork_url for album in albums if album.artwork_url), None)
    if not artwork_url:
        artwork_url = next((track.artwork_url for track in all_tracks if track.artwork_url), None)

    return ArtistProfileResponse(
        id=profile.id,
        name=profile.name,
        bio=profile.bio,
        artwork_url=artwork_url,
        followers_count=(
            followers_count
        ),
        is_following=is_following,
        track_count=len(
            tracks,
        ),
        album_count=len(
            albums,
        ),
        total_plays=total_plays,
        monthly_listeners=(
            monthly_listeners
        ),
        tracks=all_tracks,
        popular_tracks=popular_tracks,
        new_releases=new_releases,
        albums=albums,
    )


@router.get(
    "/following",
)
async def get_followed_artists(
    user: CurrentUser,
    session: DatabaseSession,
) -> list[dict[str, object]]:
    """Return followed artists; Library album covers are resolved from local tracks."""
    result = await session.execute(
        select(ArtistProfile)
        .join(
            ArtistFollow,
            ArtistFollow.artist_id == ArtistProfile.id,
        )
        .where(
            ArtistFollow.user_id == user.id,
        )
        .order_by(
            ArtistProfile.name.asc(),
        )
    )
    profiles = result.scalars().all()
    return [{"id": str(profile.id), "name": profile.name} for profile in profiles]




@router.get(
    "/{artist_name}/followers",
    response_model=ArtistFollowersResponse,
)
async def get_artist_followers(
    artist_name: str,
    session: DatabaseSession,
) -> ArtistFollowersResponse:
    profile = await _artist_entity(session, artist_name)

    total_result = await session.execute(
        select(func.count(ArtistFollow.user_id)).where(
            ArtistFollow.artist_id == profile.id,
        )
    )
    total_count = int(total_result.scalar_one() or 0)

    visible_result = await session.execute(
        select(User, UserProfile)
        .join(UserProfile, UserProfile.user_id == User.id)
        .join(ArtistFollow, ArtistFollow.user_id == User.id)
        .where(
            ArtistFollow.artist_id == profile.id,
            User.is_active.is_(True),
            UserProfile.is_public.is_(True),
        )
        .order_by(UserProfile.display_name.asc(), User.username.asc())
    )
    followers = [
        ArtistFollowerResponse(
            id=user.id,
            username=user.username or "",
            display_name=user_profile.display_name or user.username or "User",
            avatar_url=(
                f"/api/users/{user.username}/avatar"
                if user.username and user_profile.avatar_object_key
                else None
            ),
        )
        for user, user_profile in visible_result.all()
    ]

    return ArtistFollowersResponse(
        total_count=total_count,
        visible_count=len(followers),
        private_count=max(0, total_count - len(followers)),
        followers=followers,
    )


@router.get(
    "/{artist_name}/listeners",
    response_model=ArtistListenersResponse,
)
async def get_artist_listeners(
    artist_name: str,
    session: DatabaseSession,
) -> ArtistListenersResponse:
    profile = await _artist_entity(session, artist_name)
    tracks = await load_published_artist_tracks(
        session,
        profile.name,
        primary_only=False,
    )
    track_ids = [track.id for track in tracks]
    if not track_ids:
        return ArtistListenersResponse(
            total_count=0,
            visible_count=0,
            private_count=0,
            listeners=[],
        )

    cutoff = datetime.now(UTC) - timedelta(days=28)
    total_result = await session.execute(
        select(func.count(func.distinct(ListeningEvent.user_id))).where(
            ListeningEvent.track_id.in_(track_ids),
            ListeningEvent.listened_at >= cutoff,
        )
    )
    total_count = int(total_result.scalar_one() or 0)

    visible_result = await session.execute(
        select(
            User,
            UserProfile,
            Track,
            func.count(ListeningEvent.id).label("play_count"),
            func.max(ListeningEvent.listened_at).label("last_listened_at"),
        )
        .join(ListeningEvent, ListeningEvent.user_id == User.id)
        .join(Track, Track.id == ListeningEvent.track_id)
        .join(UserProfile, UserProfile.user_id == User.id)
        .where(
            ListeningEvent.track_id.in_(track_ids),
            ListeningEvent.listened_at >= cutoff,
            User.account_type == AccountType.REGISTERED,
            User.is_active.is_(True),
            UserProfile.is_public.is_(True),
            UserProfile.music_activity_public.is_(True),
        )
        .group_by(User.id, UserProfile.user_id, Track.id)
        .order_by(
            func.max(ListeningEvent.listened_at).desc(),
            UserProfile.display_name.asc(),
            Track.title.asc(),
        )
    )
    rows = visible_result.all()
    listeners = [
        ArtistListenerResponse(
            id=user.id,
            username=user.username or "",
            display_name=user_profile.display_name or user.username or "User",
            avatar_url=(
                f"/api/users/{user.username}/avatar"
                if user.username and user_profile.avatar_object_key
                else None
            ),
            track_id=track.id,
            track_title=track.title,
            track_album=track.album,
            track_artwork_url=_track_artwork_url(track),
            play_count=int(play_count or 0),
            last_listened_at=last_listened_at,
        )
        for user, user_profile, track, play_count, last_listened_at in rows
    ]
    visible_count = len({listener.id for listener in listeners})

    return ArtistListenersResponse(
        total_count=total_count,
        visible_count=visible_count,
        private_count=max(0, total_count - visible_count),
        listeners=listeners,
    )


@router.get(
    "/{artist_name}",
    response_model=ArtistProfileResponse,
)
async def get_artist_profile(
    artist_name: str,
    session: DatabaseSession,
    viewer: OptionalCurrentUser,
) -> ArtistProfileResponse:
    profile = await _artist_entity(
        session,
        artist_name,
    )

    return await _artist_profile_response(
        session,
        profile,
        viewer,
    )


@router.post(
    "/{artist_name}/follow",
    response_model=ArtistProfileResponse,
)
async def follow_artist(
    artist_name: str,
    user: CurrentUser,
    session: DatabaseSession,
) -> ArtistProfileResponse:
    if (
        user.account_type
        != AccountType.REGISTERED
    ):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=(
                "A registered account is required "
                "to follow artists."
            ),
        )

    profile = await _artist_entity(
        session,
        artist_name,
    )

    existing = await session.execute(
        select(
            ArtistFollow,
        ).where(
            ArtistFollow.user_id
            == user.id,
            ArtistFollow.artist_id
            == profile.id,
        )
    )

    if existing.scalar_one_or_none() is None:
        session.add(
            ArtistFollow(
                user_id=user.id,
                artist_id=profile.id,
            )
        )

        await session.commit()

    return await _artist_profile_response(
        session,
        profile,
        user,
    )


@router.delete(
    "/{artist_name}/follow",
    response_model=ArtistProfileResponse,
)
async def unfollow_artist(
    artist_name: str,
    user: CurrentUser,
    session: DatabaseSession,
) -> ArtistProfileResponse:
    if (
        user.account_type
        != AccountType.REGISTERED
    ):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=(
                "A registered account is required "
                "to follow artists."
            ),
        )

    profile = await _artist_entity(
        session,
        artist_name,
    )

    existing = await session.execute(
        select(
            ArtistFollow,
        ).where(
            ArtistFollow.user_id
            == user.id,
            ArtistFollow.artist_id
            == profile.id,
        )
    )

    follow = existing.scalar_one_or_none()

    if follow is not None:
        await session.delete(
            follow,
        )
        await session.commit()

    return await _artist_profile_response(
        session,
        profile,
        user,
    )
