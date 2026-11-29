from __future__ import annotations

from datetime import (
    UTC,
    datetime,
    timedelta,
)
from uuid import UUID

from fastapi import (
    APIRouter,
    BackgroundTasks,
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
)
from ...models.artist import (
    ArtistFollow,
    ArtistProfile,
)
from ...models.media import Track
from ...services.artist_artwork import enqueue_artist_artwork, is_formal_artist_portrait_candidate
from ...services.artists import (
    ensure_artist_profile,
    load_published_artist_tracks,
    normalize_artist_name,
)
from ...services.b2 import create_presigned_download_url
from ..dependencies import (
    CurrentUser,
    DatabaseSession,
    OptionalCurrentUser,
)
from .catalog import (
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
    global_play_count: int = 0
    released_at: datetime


class ArtistAlbumResponse(BaseModel):
    title: str
    track_count: int
    artwork_url: str | None = None
    released_at: datetime


class ArtistProfileResponse(BaseModel):
    id: UUID
    name: str
    bio: str | None = None
    artwork_url: str | None = None
    artwork_license: str | None = None
    artwork_credit: str | None = None
    artwork_source_page_url: str | None = None
    artwork_status: str = "missing"
    has_profile_picture: bool = False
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

    # Artist hero artwork must be a verified artist portrait, never track cover art.
    artwork_url = (
        create_presigned_download_url(profile.artwork_object_key)
        if profile.artwork_object_key
        else (
            profile.artwork_temporary_url
            if profile.artwork_status == "uploading" and profile.artwork_temporary_url
            else None
        )
    )

    return ArtistProfileResponse(
        id=profile.id,
        name=profile.name,
        bio=profile.bio,
        artwork_url=artwork_url,
        artwork_license=profile.artwork_license,
        artwork_credit=profile.artwork_credit,
        artwork_source_page_url=profile.artwork_source_page_url,
        artwork_status=profile.artwork_status,
        has_profile_picture=profile.has_profile_picture,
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
    """Return the current user's followed artist portraits for their Library."""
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
    return [
        {
            "id": str(profile.id),
            "name": profile.name,
            "artwork_url": (
                create_presigned_download_url(profile.artwork_object_key)
                if profile.has_profile_picture and profile.artwork_object_key
                else (
                    profile.artwork_temporary_url
                    if profile.artwork_status == "uploading"
                    else None
                )
            ),
            "has_profile_picture": bool(profile.has_profile_picture),
            "artwork_status": profile.artwork_status,
        }
        for profile in profiles
    ]


@router.get(
    "/{artist_name}/artwork",
)
async def get_artist_artwork_status(
    artist_name: str,
    session: DatabaseSession,
) -> dict[str, str | None]:
    """Small status endpoint for fast portrait polling without loading profile stats."""
    try:
        profile = await _artist_entity(session, artist_name)
    except HTTPException as exc:
        # Search entity rows can include combined credits and catalog names
        # without a standalone artist profile. Portrait status is optional:
        # report "missing" instead of returning 404 and causing repeated
        # polling errors in the client.
        if exc.status_code == status.HTTP_404_NOT_FOUND:
            return {"status": "missing", "artwork_url": None}
        raise
    if not profile.artwork_object_key and profile.artwork_status in {"missing", "failed"}:
        await enqueue_artist_artwork(profile.id, force=True)
        profile.artwork_status = "queued"
    artwork_url = (
        create_presigned_download_url(profile.artwork_object_key)
        if profile.artwork_object_key
        else (
            profile.artwork_temporary_url
            if profile.artwork_status == "uploading"
            else None
        )
    )
    return {
        "status": profile.artwork_status,
        "artwork_url": artwork_url,
    }


@router.get(
    "/{artist_name}",
    response_model=ArtistProfileResponse,
)
async def get_artist_profile(
    artist_name: str,
    session: DatabaseSession,
    viewer: OptionalCurrentUser,
    background_tasks: BackgroundTasks,
) -> ArtistProfileResponse:
    profile = await _artist_entity(
        session,
        artist_name,
    )

    # Revalidate legacy cached artwork against the stricter portrait-only
    # policy. Older records accepted generic file extensions as proof of a
    # portrait, which could cache logos/signatures/text graphics.
    legacy_source = profile.artwork_source_page_url or ""
    if profile.artwork_object_key and not is_formal_artist_portrait_candidate(
        legacy_source,
        "",
    ):
        profile.artwork_object_key = None
        profile.artwork_temporary_url = None
        profile.has_profile_picture = False
        profile.artwork_status = "missing"
        profile.artwork_artist_qid = None
        profile.artwork_source_url = None
        profile.artwork_source_page_url = None
        profile.artwork_license = None
        profile.artwork_credit = None
        await session.commit()

    if not profile.artwork_object_key:
        queued = await enqueue_artist_artwork(
            profile.id,
            force=True,
        )
        if queued:
            profile.artwork_status = "queued"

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
