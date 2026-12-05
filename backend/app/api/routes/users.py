import asyncio
import logging
import mimetypes
from datetime import (
    UTC,
    datetime,
    timedelta,
)
from typing import (
    Annotated,
    Literal,
    cast,
)
from uuid import UUID, uuid4

from fastapi import (
    APIRouter,
    File,
    HTTPException,
    Query,
    UploadFile,
    status,
)
from fastapi.responses import StreamingResponse
from pydantic import (
    BaseModel,
    Field,
)
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import selectinload
from sqlalchemy.orm.attributes import flag_modified
from sqlalchemy.sql.elements import ColumnElement

from ...config import get_settings
from ...database import get_session_factory
from ...models.account import (
    ListeningEvent,
    User,
    UserAppState,
    UserFollow,
    UserProfile,
    UserRole,
)
from ...models.media import Track
from ...services.b2 import (
    delete_all_object_versions,
    get_b2_bucket,
)
from ...services.track_urls import (
    artwork_url,
    audio_url,
)
from ..dependencies import (
    CurrentUser,
    DatabaseSession,
    OptionalCurrentUser,
)
from .audio import stream_b2_file
from .catalog import (
    _track_artwork_source_fields,
    _track_artwork_version,
    _track_media_version,
)

logger = logging.getLogger(__name__)

router = APIRouter(
    prefix="/users",
    tags=["users"],
)


class ProfileUpdateRequest(BaseModel):
    display_name: str = Field(
        min_length=1,
        max_length=80,
    )

    bio: str | None = Field(
        default=None,
        max_length=500,
    )


class PrivacyUpdateRequest(BaseModel):
    music_activity_public: bool


AppPage = Literal[
    "home",
    "search",
    "library",
    "messages",
    "profile",
    "public-profile",
    "admin",
    "admin-bot",
    "admin-uploads",
    "admin-catalog",
]

VALID_APP_PAGES: set[AppPage] = {
    "home",
    "search",
    "library",
    "messages",
    "profile",
    "public-profile",
    "admin",
    "admin-bot",
    "admin-uploads",
    "admin-catalog",
}

ADMIN_APP_PAGES: set[AppPage] = {
    "admin",
    "admin-bot",
    "admin-uploads",
    "admin-catalog",
}


class AppStateResponse(BaseModel):
    active_page: AppPage
    search_query: str = ""
    profile_username: str | None = None
    updated_at: datetime | None = None


class AppStateUpdateRequest(
    BaseModel,
):
    active_page: AppPage

    search_query: str = Field(
        default="",
        max_length=200,
    )

    profile_username: str | None = Field(
        default=None,
        max_length=32,
    )
    expected_updated_at: datetime | None

class ListeningOutcomeRequest(
    BaseModel,
):
    outcome: Literal[
        "progress",
        "paused",
        "completed",
        "skipped",
    ]

    position_seconds: int = Field(
        default=0,
        ge=0,
        le=86_400,
    )

class ListeningRequest(BaseModel):
    track_id: UUID
    event_id: UUID | None = None
    listened_at: datetime | None = None


class TrackSummary(BaseModel):
    id: UUID
    title: str
    artist: str
    album: str | None
    genre: str | None = None
    release_year: int | None = None
    audio_url: str | None = None
    artwork_url: str | None = None

    mime_type: str | None = None
    file_size: int | None = None
    media_version: str | None = None
    artwork_version: str | None = None
    artwork_source_url: str | None = None
    artwork_source_expires_at: int | None = None

    play_count: int
    last_played_at: datetime


class ArtistSummary(BaseModel):
    artist: str
    plays: int
    artwork_url: str | None = None


class UserSearchResult(BaseModel):
    username: str
    display_name: str
    avatar_url: str | None = None
    followers_count: int
    member_since: datetime


class ConnectionSummary(BaseModel):
    username: str
    display_name: str
    avatar_url: str | None = None
    followers_count: int
    member_since: datetime


class ProfileDashboardResponse(BaseModel):
    id: UUID
    username: str
    display_name: str
    role: str
    bio: str | None
    avatar_url: str | None = None

    music_activity_public: bool
    member_since: datetime

    followers_count: int
    following_count: int
    pending_requests_count: int

    tracks_played: int
    hours_listened: float

    recently_played: list[TrackSummary]
    top_artists: list[ArtistSummary]


class PublicProfileResponse(BaseModel):
    id: UUID
    username: str
    display_name: str
    avatar_url: str | None = None

    followers_count: int
    member_since: datetime

    music_activity_public: bool
    can_view_activity: bool

    follow_status: Literal[
        "none",
        "pending",
        "accepted",
        "self",
    ]

    bio: str | None = None
    following_count: int | None = None
    tracks_played: int | None = None
    hours_listened: float | None = None

    recently_played: list[TrackSummary]
    top_artists: list[ArtistSummary]


def avatar_url(
    user: User,
) -> str | None:
    if user.profile is None or not user.profile.avatar_object_key:
        return None

    return f"/api/users/{user.username}/avatar"


async def get_user_by_username(
    session: DatabaseSession,
    username: str,
) -> User | None:
    normalized = username.strip().lower()

    result = await session.execute(
        select(User)
        .options(
            selectinload(
                User.profile,
            ),
        )
        .where(
            User.username_normalized == normalized,
            User.is_active.is_(True),
        )
    )

    return result.scalar_one_or_none()


def default_app_state(updated_at: datetime | None = None) -> AppStateResponse:
    return AppStateResponse(
        active_page="home",
        search_query="",
        profile_username=None,
        updated_at=updated_at,
    )


async def build_app_state(
    session: DatabaseSession,
    user: User,
) -> AppStateResponse:
    state = await session.get(
        UserAppState,
        user.id,
    )

    if state is None:
        return default_app_state()

    if state.active_page not in VALID_APP_PAGES:
        return default_app_state(state.updated_at)

    active_page = cast(
        AppPage,
        state.active_page,
    )

    if active_page in ADMIN_APP_PAGES and user.role != UserRole.ADMIN:
        return default_app_state(state.updated_at)

    profile_username = state.profile_username

    if active_page == "public-profile":
        if not profile_username:
            return default_app_state(state.updated_at)

        target = await get_user_by_username(
            session,
            profile_username,
        )

        if target is None:
            return default_app_state(state.updated_at)

    else:
        profile_username = None

    return AppStateResponse(
        active_page=active_page,
        search_query=(state.search_query or ""),
        profile_username=(profile_username),
        updated_at=state.updated_at,
    )


async def accepted_followers_count(
    session: DatabaseSession,
    user_id: UUID,
) -> int:
    result = await session.execute(
        select(
            func.count(
                UserFollow.follower_id,
            )
        ).where(
            UserFollow.following_id == user_id,
            UserFollow.accepted_at.is_not(None),
        )
    )

    return result.scalar_one() or 0


async def connection_summary(
    session: DatabaseSession,
    user: User,
) -> ConnectionSummary:
    return ConnectionSummary(
        username=user.username or "",
        display_name=(user.profile.display_name if user.profile else user.username or "User"),
        avatar_url=avatar_url(user),
        followers_count=await accepted_followers_count(
            session,
            user.id,
        ),
        member_since=user.created_at,
    )


async def follow_status_for(
    session: DatabaseSession,
    viewer: User | None,
    target: User,
) -> Literal[
    "none",
    "pending",
    "accepted",
    "self",
]:
    if viewer is None:
        return "none"

    if viewer.id == target.id:
        return "self"

    result = await session.execute(
        select(UserFollow).where(
            UserFollow.follower_id == viewer.id,
            UserFollow.following_id == target.id,
        )
    )

    relationship = result.scalar_one_or_none()

    if relationship is None:
        return "none"

    if relationship.accepted_at is None:
        return "pending"

    return "accepted"


def can_view_music_activity(
    target: User,
    relationship_status: str,
) -> bool:
    return bool(
        (target.profile and target.profile.music_activity_public)
        or relationship_status in {"self", "accepted"}
    )


async def build_dashboard(
    session: DatabaseSession,
    user: User,
) -> ProfileDashboardResponse:
    profile = user.profile

    if profile is None:
        profile = UserProfile(
            user_id=user.id,
            display_name=user.username or "User",
        )

        session.add(profile)
        await session.flush()

    followers_result = await session.execute(
        select(
            func.count(
                UserFollow.follower_id,
            )
        ).where(
            UserFollow.following_id == user.id,
            UserFollow.accepted_at.is_not(None),
        )
    )

    following_result = await session.execute(
        select(
            func.count(
                UserFollow.following_id,
            )
        ).where(
            UserFollow.follower_id == user.id,
            UserFollow.accepted_at.is_not(None),
        )
    )

    pending_result = await session.execute(
        select(
            func.count(
                UserFollow.follower_id,
            )
        ).where(
            UserFollow.following_id == user.id,
            UserFollow.accepted_at.is_(None),
        )
    )

    # A play is recorded when the audio element confirms actual playback.
    # Do not delay the count until a listening-time threshold is reached.
    plays_result = await session.execute(
        select(func.count(ListeningEvent.id)).where(
            ListeningEvent.user_id == user.id,
        )
    )

    # Sum measured audible time rather than full duration of selected tracks.
    hours_result = await session.execute(
        select(
            func.coalesce(func.sum(ListeningEvent.progress_seconds), 0)
        ).where(
            ListeningEvent.user_id == user.id,
        )
    )

    recent_summary = (
        select(
            ListeningEvent.track_id.label(
                "track_id",
            ),
            func.count(ListeningEvent.id).label(
                "play_count",
            ),
            func.max(
                ListeningEvent.listened_at,
            ).label(
                "last_played_at",
            ),
        )
        .join(
            Track,
            Track.id == ListeningEvent.track_id,
        )
        .where(
            ListeningEvent.user_id == user.id,
        )
        .group_by(
            ListeningEvent.track_id,
        )
        .subquery()
    )

    recent_result = await session.execute(
        select(
            Track,
            recent_summary.c.play_count,
            recent_summary.c.last_played_at,
        )
        .join(
            recent_summary,
            recent_summary.c.track_id == Track.id,
        )
        .order_by(
            recent_summary.c.last_played_at.desc(),
        )
        .limit(12)
    )

    recently_played = [
        TrackSummary(
            id=track.id,
            title=track.title,
            artist=track.artist,
            album=track.album,
            genre=getattr(
            track,
            "genre",
            None,
        ),
            release_year=getattr(
            track,
            "release_year",
            None,
        ),
            audio_url=audio_url(
                track,
            ),
            artwork_url=artwork_url(
                track,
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
            play_count=play_count,
            last_played_at=last_played_at,
        )
        for (
            track,
            play_count,
            last_played_at,
        ) in recent_result.all()
    ]

    top_artists_result = await session.execute(
        select(
            Track.artist,
            func.count(
                ListeningEvent.id,
            ).label(
                "plays",
            ),
        )
        .join(
            ListeningEvent,
            ListeningEvent.track_id == Track.id,
        )
        .where(
            ListeningEvent.user_id == user.id,
            Track.artist.is_not(None),
            func.trim(Track.artist) != "",
        )
        .group_by(
            Track.artist,
        )
        .order_by(
            func.count(
                ListeningEvent.id,
            ).desc(),
            Track.artist.asc(),
        )
        .limit(5)
    )

    top_artists = []
    for artist, plays in top_artists_result.all():
        # Use the most-played track with artwork for this artist. Top artist
        # rows must not depend on the short Recently Played list for images.
        artist_artwork_result = await session.execute(
            select(
                Track,
                func.count(ListeningEvent.id).label("artist_track_plays"),
            )
            .join(
                ListeningEvent,
                ListeningEvent.track_id == Track.id,
            )
            .where(
                ListeningEvent.user_id == user.id,
                Track.artist == artist,
                Track.artwork_object_key.is_not(None),
            )
            .group_by(Track.id)
            .order_by(
                func.count(ListeningEvent.id).desc(),
                Track.title.asc(),
                Track.id.asc(),
            )
            .limit(1)
        )
        artwork_track = artist_artwork_result.scalars().first()
        top_artists.append(
            ArtistSummary(
                artist=artist,
                plays=plays,
                artwork_url=artwork_url(artwork_track) if artwork_track else None,
            )
        )

    total_seconds = hours_result.scalar_one() or 0

    return ProfileDashboardResponse(
        id=user.id,
        username=user.username or "",
        display_name=profile.display_name,
        role=user.role.value,
        bio=profile.bio,
        avatar_url=avatar_url(user),
        music_activity_public=(profile.music_activity_public),
        member_since=user.created_at,
        followers_count=(followers_result.scalar_one() or 0),
        following_count=(following_result.scalar_one() or 0),
        pending_requests_count=(pending_result.scalar_one() or 0),
        tracks_played=(plays_result.scalar_one() or 0),
        hours_listened=round(
            total_seconds / 3600,
            1,
        ),
        recently_played=recently_played,
        top_artists=top_artists,
    )


@router.get(
    "/me",
    response_model=ProfileDashboardResponse,
)
async def get_me(
    user: CurrentUser,
    session: DatabaseSession,
):
    return await build_dashboard(
        session,
        user,
    )

@router.get(
    "/me/recently-played",
    response_model=list[TrackSummary],
)
async def get_my_recently_played(
    user: CurrentUser,
    session: DatabaseSession,
    limit: int = Query(default=12, ge=1, le=1000),
) -> list[TrackSummary]:
    """Return listening history ordered newest-first for Home and Library sorting."""
    recent_summary = (
        select(
            ListeningEvent.track_id.label("track_id"),
            func.count(ListeningEvent.id).label("play_count"),
            func.max(ListeningEvent.listened_at).label("last_played_at"),
        )
        .join(Track, Track.id == ListeningEvent.track_id)
        .where(ListeningEvent.user_id == user.id)
        .group_by(ListeningEvent.track_id)
        .subquery()
    )

    result = await session.execute(
        select(
            Track,
            recent_summary.c.play_count,
            recent_summary.c.last_played_at,
        )
        .join(
            recent_summary,
            recent_summary.c.track_id == Track.id,
        )
        .order_by(recent_summary.c.last_played_at.desc())
        .limit(limit)
    )

    return [
        TrackSummary(
            id=track.id,
            title=track.title,
            artist=track.artist,
            album=track.album,
            genre=getattr(track, "genre", None),
            release_year=getattr(track, "release_year", None),
            audio_url=audio_url(track),
            artwork_url=artwork_url(track),
            mime_type=track.mime_type,
            file_size=track.file_size,
            media_version=_track_media_version(track),
            artwork_version=_track_artwork_version(track),
            **_track_artwork_source_fields(track),
            play_count=play_count,
            last_played_at=last_played_at,
        )
        for track, play_count, last_played_at in result.all()
    ]


@router.get(
    "/me/total-played",
    response_model=list[TrackSummary],
)
async def get_my_total_played(
    user: CurrentUser,
    session: DatabaseSession,
    limit: int = 100,
    offset: int = 0,
) -> list[TrackSummary]:
    """Return all unique tracks in account listening history, newest plays first."""
    page_limit = max(1, min(limit, 100))
    page_offset = max(0, offset)
    play_summary = (
        select(
            ListeningEvent.track_id.label("track_id"),
            func.count(ListeningEvent.id).label("play_count"),
            func.max(ListeningEvent.listened_at).label("last_played_at"),
        )
        .join(Track, Track.id == ListeningEvent.track_id)
        .where(ListeningEvent.user_id == user.id)
        .group_by(ListeningEvent.track_id)
        .subquery()
    )
    result = await session.execute(
        select(
            Track,
            play_summary.c.play_count,
            play_summary.c.last_played_at,
        )
        .join(play_summary, play_summary.c.track_id == Track.id)
        .order_by(
            play_summary.c.last_played_at.desc(),
            Track.title.asc(),
        )
        .limit(page_limit)
        .offset(page_offset)
    )
    return [
        TrackSummary(
            id=track.id,
            title=track.title,
            artist=track.artist,
            album=track.album,
            genre=getattr(track, "genre", None),
            release_year=getattr(track, "release_year", None),
            audio_url=audio_url(track),
            artwork_url=artwork_url(track),
            mime_type=track.mime_type,
            file_size=track.file_size,
            media_version=_track_media_version(track),
            artwork_version=_track_artwork_version(track),
            play_count=play_count,
            last_played_at=last_played_at,
        )
        for track, play_count, last_played_at in result.all()
    ]


@router.patch(
    "/me/profile",
    response_model=ProfileDashboardResponse,
)
async def update_my_profile(
    payload: ProfileUpdateRequest,
    user: CurrentUser,
    session: DatabaseSession,
):
    display_name = payload.display_name.strip()

    if not display_name:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=("Display name cannot be empty."),
        )

    profile = user.profile

    if profile is None:
        profile = UserProfile(
            user_id=user.id,
            display_name=display_name,
            bio=(payload.bio.strip() if payload.bio else None),
        )

        session.add(profile)

    else:
        profile.display_name = display_name

        profile.bio = payload.bio.strip() if payload.bio else None

    await session.commit()

    await session.refresh(
        user,
        attribute_names=[
            "profile",
        ],
    )

    return await build_dashboard(
        session,
        user,
    )


@router.patch(
    "/me/privacy",
    response_model=ProfileDashboardResponse,
)
async def update_my_privacy(
    payload: PrivacyUpdateRequest,
    user: CurrentUser,
    session: DatabaseSession,
):
    profile = user.profile

    if profile is None:
        profile = UserProfile(
            user_id=user.id,
            display_name=(user.username or "User"),
        )

        session.add(profile)

    profile.music_activity_public = payload.music_activity_public

    # Accounts themselves remain discoverable.
    profile.is_public = True

    await session.commit()

    await session.refresh(
        user,
        attribute_names=[
            "profile",
        ],
    )

    return await build_dashboard(
        session,
        user,
    )

@router.post(
    "/me/listening",
    status_code=status.HTTP_201_CREATED,
)
async def record_listening(
    payload: ListeningRequest,
    user: CurrentUser,
    session: DatabaseSession,
):
    if payload.event_id is not None:
        existing = await session.get(
            ListeningEvent,
            payload.event_id,
        )
        if existing is not None:
            if (
                existing.user_id != user.id
                or existing.track_id != payload.track_id
            ):
                raise HTTPException(
                    status_code=status.HTTP_409_CONFLICT,
                    detail=(
                        "Listening event ID conflicts with an existing event."
                    ),
                )
            return {
                "recorded": True,
                "duplicate": True,
                "event_id": str(existing.id),
                "track_id": str(existing.track_id),
            }

    track_result = await session.execute(
        select(Track).where(
            Track.id == payload.track_id,
            Track.is_published.is_(True),
        )
    )
    track = track_result.scalar_one_or_none()
    if track is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Track not found.",
        )

    listened_at = payload.listened_at
    if listened_at is not None:
        if listened_at.tzinfo is None:
            listened_at = listened_at.replace(tzinfo=UTC)
        if listened_at > datetime.now(UTC) + timedelta(minutes=5):
            listened_at = datetime.now(UTC)

    event = ListeningEvent(
        **(
            {"id": payload.event_id}
            if payload.event_id is not None
            else {}
        ),
        user_id=user.id,
        track_id=track.id,
        **(
            {"listened_at": listened_at}
            if listened_at is not None
            else {}
        ),
    )
    session.add(event)
    try:
        await session.flush()
    except IntegrityError as error:
        await session.rollback()
        if payload.event_id is not None:
            duplicate = await session.get(
                ListeningEvent,
                payload.event_id,
            )
            if (
                duplicate is not None
                and duplicate.user_id == user.id
                and duplicate.track_id == track.id
            ):
                return {
                    "recorded": True,
                    "duplicate": True,
                    "event_id": str(duplicate.id),
                    "track_id": str(duplicate.track_id),
                }
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Listening event ID conflicts with an existing event.",
        ) from error
    event_id = event.id
    await session.commit()
    return {
        "recorded": True,
        "duplicate": False,
        "event_id": str(event_id),
        "track_id": str(track.id),
    }


@router.patch(
    "/me/listening/{event_id}",
)
async def finish_listening(
    event_id: UUID,
    payload: ListeningOutcomeRequest,
    user: CurrentUser,
    session: DatabaseSession,
):
    event = await session.get(
        ListeningEvent,
        event_id,
    )

    if (
        event is None
        or event.user_id != user.id
    ):
        raise HTTPException(
            status_code=404,
            detail="Listening event not found.",
        )

    track = await session.get(
        Track,
        event.track_id,
    )

    if track is None:
        raise HTTPException(
            status_code=404,
            detail="Track not found.",
        )


    duration = max(
        int(track.duration_seconds or 0),
        0,
    )

    # progress_seconds is measured audible playback time, not media seek position.
    position = max(
        int(event.progress_seconds or 0),
        int(payload.position_seconds),
    )

    if event.ended_at is not None:
        return {
            "completed": event.completed,
            "skipped": event.skipped,
            "completion_ratio": event.completion_ratio,
            "progress_seconds": int(event.progress_seconds or 0),
        }

    if payload.outcome == "progress":
        event.progress_seconds = position
        await session.commit()
        return {
            "saved": True,
            "counted": (
                position >= min(30, duration / 2)
                if duration > 0
                else position >= 30
            ),
            "progress_seconds": position,
        }

    ratio = min(position / duration, 1.0) if duration > 0 else None
    completed = (
        payload.outcome == "completed"
        and (ratio is None or ratio >= 0.85)
    )
    skipped = (
        payload.outcome == "skipped"
        and (ratio is None or ratio < 0.90)
    )

    event.progress_seconds = position
    event.completion_ratio = ratio
    event.completed = completed
    event.skipped = skipped
    event.ended_at = datetime.now(UTC)

    await session.commit()


    return {
        "completed":
            completed,

        "skipped":
            skipped,

        "completion_ratio":
            ratio,

        "progress_seconds":
            position,
    }

@router.post(
    "/me/avatar",
    response_model=ProfileDashboardResponse,
)
async def upload_my_avatar(
    user: CurrentUser,
    session: DatabaseSession,
    file: Annotated[
        UploadFile,
        File(),
    ],
):
    allowed_types = {
        "image/jpeg",
        "image/png",
        "image/webp",
    }

    if file.content_type not in allowed_types:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=("Profile picture must be a JPG, PNG, or WebP image."),
        )

    avatar_limit = 5 * 1024 * 1024
    image_data = await file.read(avatar_limit + 1)

    if not image_data:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=("Profile picture is empty."),
        )

    if len(image_data) > avatar_limit:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=("Profile picture must be 5 MB or smaller."),
        )

    profile = user.profile

    if profile is None:
        profile = UserProfile(
            user_id=user.id,
            display_name=(user.username or "User"),
        )

        session.add(profile)
        await session.flush()

    old_object_key = profile.avatar_object_key

    settings = get_settings()

    extension = {
        "image/jpeg": "jpg",
        "image/png": "png",
        "image/webp": "webp",
    }[file.content_type]

    object_key = f"{settings.b2_profile_prefix}/{user.id}/{uuid4()}.{extension}"

    bucket = await asyncio.to_thread(get_b2_bucket)

    try:
        await asyncio.to_thread(
            bucket.upload_bytes,
            image_data,
            object_key,
            content_type=(file.content_type),
        )

        profile.avatar_object_key = object_key

        await session.commit()

    except Exception as exc:
        await session.rollback()

        raise HTTPException(
            status_code=(status.HTTP_500_INTERNAL_SERVER_ERROR),
            detail=("Failed to upload profile picture."),
        ) from exc

    if old_object_key:
        try:
            await delete_all_object_versions(
                bucket,
                old_object_key,
            )
        except Exception:
            logger.warning(
                "Failed to clean up old profile avatar %s",
                old_object_key,
                exc_info=True,
            )

    await session.refresh(
        user,
        attribute_names=[
            "profile",
        ],
    )

    return await build_dashboard(
        session,
        user,
    )


@router.delete(
    "/me/avatar",
    response_model=ProfileDashboardResponse,
)
async def remove_my_avatar(
    user: CurrentUser,
    session: DatabaseSession,
):
    profile = user.profile

    if profile is None or not profile.avatar_object_key:
        return await build_dashboard(
            session,
            user,
        )

    object_key = profile.avatar_object_key

    profile.avatar_object_key = None

    await session.commit()

    try:
        bucket = await asyncio.to_thread(get_b2_bucket)

        await delete_all_object_versions(
            bucket,
            object_key,
        )

    except Exception:
        logger.warning(
            "Failed to clean up removed profile avatar %s",
            object_key,
            exc_info=True,
        )

    await session.refresh(
        user,
        attribute_names=[
            "profile",
        ],
    )

    return await build_dashboard(
        session,
        user,
    )


@router.get(
    "/me/follow-requests",
    response_model=list[ConnectionSummary],
)
async def get_follow_requests(
    user: CurrentUser,
    session: DatabaseSession,
):
    result = await session.execute(
        select(User)
        .join(
            UserFollow,
            UserFollow.follower_id == User.id,
        )
        .options(
            selectinload(
                User.profile,
            ),
        )
        .where(
            UserFollow.following_id == user.id,
            UserFollow.accepted_at.is_(
                None,
            ),
            User.is_active.is_(True),
        )
        .order_by(
            UserFollow.created_at.desc(),
        )
    )

    requesters = result.scalars().all()

    return [
        await connection_summary(
            session,
            requester,
        )
        for requester in requesters
    ]


@router.post(
    "/me/follow-requests/{username}/accept",
)
async def accept_follow_request(
    username: str,
    user: CurrentUser,
    session: DatabaseSession,
):
    requester = await get_user_by_username(
        session,
        username,
    )

    if requester is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="User not found.",
        )

    result = await session.execute(
        select(UserFollow).where(
            UserFollow.follower_id == requester.id,
            UserFollow.following_id == user.id,
            UserFollow.accepted_at.is_(
                None,
            ),
        )
    )

    relationship = result.scalar_one_or_none()

    if relationship is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=("Follow request not found."),
        )

    relationship.accepted_at = datetime.now(UTC)

    await session.commit()

    return {
        "status": "accepted",
    }


@router.delete(
    "/me/follow-requests/{username}",
)
async def decline_follow_request(
    username: str,
    user: CurrentUser,
    session: DatabaseSession,
):
    requester = await get_user_by_username(
        session,
        username,
    )

    if requester is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="User not found.",
        )

    result = await session.execute(
        select(UserFollow).where(
            UserFollow.follower_id == requester.id,
            UserFollow.following_id == user.id,
            UserFollow.accepted_at.is_(
                None,
            ),
        )
    )

    relationship = result.scalar_one_or_none()

    if relationship is not None:
        await session.delete(
            relationship,
        )

        await session.commit()

    return {
        "status": "declined",
    }


class PlaybackStateUpdateRequest(BaseModel):
    track_id: UUID | None = None
    position_seconds: float = Field(default=0, ge=0, le=86_400)
    paused: bool = True
    expected_playback_updated_at: datetime | None


class PlaybackTrackSummary(BaseModel):
    id: UUID
    title: str
    artist: str
    album: str | None = None
    genre: str | None = None
    release_year: int | None = None
    audio_url: str | None = None
    artwork_url: str | None = None
    mime_type: str | None = None
    file_size: int | None = None
    duration_seconds: int | None = None
    media_version: str | None = None
    artwork_version: str | None = None
    artwork_source_url: str | None = None
    artwork_source_expires_at: int | None = None


class PlaybackStateResponse(BaseModel):
    track: PlaybackTrackSummary | None = None
    position_seconds: float = 0
    paused: bool = True
    updated_at: datetime | None = None


@router.get(
    "/me/playback-state",
    response_model=PlaybackStateResponse,
)
async def get_my_playback_state(
    user: CurrentUser,
    session: DatabaseSession,
):
    state = await session.get(UserAppState, user.id)
    if state is None:
        return PlaybackStateResponse()

    if state.playback_track_id is None:
        return PlaybackStateResponse(
            position_seconds=state.playback_position_seconds,
            paused=state.playback_paused,
            updated_at=state.playback_updated_at,
        )

    # A saved playback reference belongs to the account, not the public
    # catalog listing. A track can be unpublished after it was played while
    # still being a valid saved player item. Only a genuinely missing row
    # should produce an empty track in the restore response.
    track = await session.get(Track, state.playback_track_id)
    if track is None:
        return PlaybackStateResponse(
            position_seconds=state.playback_position_seconds,
            paused=state.playback_paused,
            updated_at=state.playback_updated_at,
        )
    return PlaybackStateResponse(
        track=PlaybackTrackSummary(
            id=track.id,
            title=track.title,
            artist=track.artist,
            album=track.album,
            genre=track.genre,
            release_year=track.release_year,
            audio_url=audio_url(track),
            artwork_url=artwork_url(track),
            mime_type=track.mime_type,
            file_size=track.file_size,
            duration_seconds=track.duration_seconds,
            media_version=_track_media_version(track),
            artwork_version=_track_artwork_version(track),
            **_track_artwork_source_fields(track),
        ),
        position_seconds=state.playback_position_seconds,
        paused=state.playback_paused,
        updated_at=state.playback_updated_at,
    )


@router.put(
    "/me/playback-state",
    response_model=PlaybackStateResponse,
)
async def update_my_playback_state(
    payload: PlaybackStateUpdateRequest,
    user: CurrentUser,
    session: DatabaseSession,
):
    track = None
    if payload.track_id is not None:
        track_result = await session.execute(
            select(Track).where(
                Track.id == payload.track_id,
                Track.is_published.is_(True),
            )
        )
        track = track_result.scalar_one_or_none()
        if track is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Track not found.",
            )

    # Serialize first-time row creation and compare-and-swap writes per account.
    await session.execute(
        select(User.id).where(User.id == user.id).with_for_update()
    )
    state = await session.get(UserAppState, user.id)
    existing_state = state is not None
    if state is None:
        current_playback_version = None
        state = UserAppState(user_id=user.id)
        session.add(state)
    else:
        current_playback_version = state.playback_updated_at

    if current_playback_version != payload.expected_playback_updated_at:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Playback state changed on another session. Refresh before saving.",
        )

    state.playback_track_id = track.id if track is not None else None
    state.playback_position_seconds = payload.position_seconds
    state.playback_paused = payload.paused
    next_playback_version = datetime.now(UTC)
    if current_playback_version is not None and next_playback_version <= current_playback_version:
        next_playback_version = current_playback_version + timedelta(microseconds=1)
    state.playback_updated_at = next_playback_version
    # Playback writes must not invalidate the independent app-navigation version.
    if existing_state:
        # Mark the existing value as explicitly written so TimestampMixin.onupdate
        # cannot advance the independent app-navigation version.
        flag_modified(state, "updated_at")
    await session.commit()
    await session.refresh(state)

    if track is None:
        return PlaybackStateResponse(
            position_seconds=payload.position_seconds,
            paused=payload.paused,
            updated_at=state.playback_updated_at,
        )
    return PlaybackStateResponse(
        track=PlaybackTrackSummary(
            id=track.id,
            title=track.title,
            artist=track.artist,
            album=track.album,
            genre=track.genre,
            release_year=track.release_year,
            audio_url=audio_url(track),
            artwork_url=artwork_url(track),
            mime_type=track.mime_type,
            file_size=track.file_size,
            duration_seconds=track.duration_seconds,
            media_version=_track_media_version(track),
            artwork_version=_track_artwork_version(track),
        ),
        position_seconds=payload.position_seconds,
        paused=payload.paused,
        updated_at=state.playback_updated_at,
    )


@router.get(
    "/me/app-state",
    response_model=AppStateResponse,
)
async def get_my_app_state(
    user: CurrentUser,
    session: DatabaseSession,
):
    return await build_app_state(
        session,
        user,
    )


@router.patch(
    "/me/app-state",
    response_model=AppStateResponse,
)
async def update_my_app_state(
    payload: AppStateUpdateRequest,
    user: CurrentUser,
    session: DatabaseSession,
):
    if payload.active_page in ADMIN_APP_PAGES and user.role != UserRole.ADMIN:
        raise HTTPException(
            status_code=(status.HTTP_403_FORBIDDEN),
            detail=("Administrator access is required for this page."),
        )

    profile_username = payload.profile_username.strip() if payload.profile_username else None

    if payload.active_page == "public-profile":
        if not profile_username:
            raise HTTPException(
                status_code=(status.HTTP_400_BAD_REQUEST),
                detail=("A profile username is required."),
            )

        target = await get_user_by_username(
            session,
            profile_username,
        )

        if target is None:
            raise HTTPException(
                status_code=(status.HTTP_404_NOT_FOUND),
                detail=("Profile not found."),
            )

        profile_username = target.username

    else:
        profile_username = None

    # A per-account row lock makes the version check and write atomic,
    # including the first write when user_app_state does not exist yet.
    await session.execute(
        select(User.id).where(User.id == user.id).with_for_update()
    )
    app_state = await session.get(UserAppState, user.id)
    current_app_version = app_state.updated_at if app_state is not None else None
    if current_app_version != payload.expected_updated_at:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="App view changed on another session. Refresh before saving.",
        )

    if app_state is None:
        app_state = UserAppState(user_id=user.id)
        session.add(app_state)

    app_state.active_page = payload.active_page
    app_state.search_query = payload.search_query
    app_state.profile_username = profile_username

    next_app_version = datetime.now(UTC)
    if current_app_version is not None and next_app_version <= current_app_version:
        next_app_version = current_app_version + timedelta(microseconds=1)
    app_state.updated_at = next_app_version

    await session.commit()

    await session.refresh(app_state)
    return AppStateResponse(
        active_page=payload.active_page,
        search_query=app_state.search_query,
        profile_username=app_state.profile_username,
        updated_at=app_state.updated_at,
    )


@router.get(
    "/search",
    response_model=list[UserSearchResult],
)
async def search_users(
    q: str,
    session: DatabaseSession,
):
    term = (q or "").strip()
    pattern = f"%{term}%"

    filters: list[ColumnElement[bool]] = [User.is_active.is_(True)]
    if term:
        filters.append(
            User.username.ilike(pattern)
            | UserProfile.display_name.ilike(pattern)
        )

    result = await session.execute(
        select(User)
        .outerjoin(
            UserProfile,
            UserProfile.user_id == User.id,
        )
        .options(
            selectinload(
                User.profile,
            ),
        )
        .where(*filters)
        .order_by(
            User.username.asc(),
        )
        .limit(16 if not term else 20)
    )

    users = result.scalars().all()
    follower_counts: dict[UUID, int] = {}
    if users:
        follower_result = await session.execute(
            select(
                UserFollow.following_id,
                func.count(UserFollow.follower_id),
            )
            .where(
                UserFollow.following_id.in_(
                    [found_user.id for found_user in users],
                ),
                UserFollow.accepted_at.is_not(None),
            )
            .group_by(
                UserFollow.following_id,
            )
        )
        follower_counts = {
            following_id: int(count or 0)
            for following_id, count in follower_result.all()
        }

    return [
        UserSearchResult(
            username=(found_user.username or ""),
            display_name=(
                found_user.profile.display_name
                if found_user.profile
                else found_user.username or "User"
            ),
            avatar_url=avatar_url(
                found_user,
            ),
            followers_count=follower_counts.get(found_user.id, 0),
            member_since=(found_user.created_at),
        )
        for found_user in users
    ]

@router.get(
    "/{username}/avatar",
)
async def get_user_avatar(
    username: str,
):
    normalized = username.strip().lower()

    session_factory = get_session_factory()

    async with session_factory() as session:
        result = await session.execute(
            select(User)
            .options(
                selectinload(
                    User.profile,
                ),
            )
            .where(
                User.username_normalized == normalized,
                User.is_active.is_(
                    True,
                ),
            )
        )

        target = result.scalar_one_or_none()

    if target is None or target.profile is None or not target.profile.avatar_object_key:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=("Profile picture not found."),
        )

    object_key = target.profile.avatar_object_key

    try:
        bucket = await asyncio.to_thread(get_b2_bucket)

        downloaded = await asyncio.to_thread(
            bucket.download_file_by_name,
            object_key,
        )

        content_type, _ = mimetypes.guess_type(
            object_key,
        )

        if not content_type:
            content_type = "image/jpeg"

        return StreamingResponse(
            stream_b2_file(
                downloaded,
            ),
            media_type=content_type,
            headers={
                "Cache-Control": ("public, max-age=300, stale-while-revalidate=600"),
            },
        )

    except Exception as exc:
        raise HTTPException(
            status_code=(status.HTTP_500_INTERNAL_SERVER_ERROR),
            detail=("Profile picture unavailable."),
        ) from exc


@router.get(
    "/{username}/followers",
    response_model=list[ConnectionSummary],
)
async def get_followers(
    username: str,
    session: DatabaseSession,
):
    target = await get_user_by_username(
        session,
        username,
    )

    if target is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="User not found.",
        )

    result = await session.execute(
        select(User)
        .join(
            UserFollow,
            UserFollow.follower_id == User.id,
        )
        .options(
            selectinload(
                User.profile,
            ),
        )
        .where(
            UserFollow.following_id == target.id,
            UserFollow.accepted_at.is_not(
                None,
            ),
            User.is_active.is_(True),
        )
        .order_by(
            User.username.asc(),
        )
        .limit(100)
    )

    users = result.scalars().all()

    return [
        await connection_summary(
            session,
            found_user,
        )
        for found_user in users
    ]


@router.get(
    "/{username}/following",
    response_model=list[ConnectionSummary],
)
async def get_following(
    username: str,
    session: DatabaseSession,
    viewer: OptionalCurrentUser,
):
    target = await get_user_by_username(
        session,
        username,
    )

    if target is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="User not found.",
        )

    relationship_status = await follow_status_for(session, viewer, target)
    if not can_view_music_activity(target, relationship_status):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Music activity is private.",
        )

    result = await session.execute(
        select(User)
        .join(
            UserFollow,
            UserFollow.following_id == User.id,
        )
        .options(
            selectinload(
                User.profile,
            ),
        )
        .where(
            UserFollow.follower_id == target.id,
            UserFollow.accepted_at.is_not(
                None,
            ),
            User.is_active.is_(True),
        )
        .order_by(
            User.username.asc(),
        )
        .limit(100)
    )

    users = result.scalars().all()

    return [
        await connection_summary(
            session,
            found_user,
        )
        for found_user in users
    ]


@router.get(
    "/{username}",
    response_model=PublicProfileResponse,
)
async def get_public_profile(
    username: str,
    session: DatabaseSession,
    viewer: OptionalCurrentUser,
):
    target = await get_user_by_username(
        session,
        username,
    )

    if target is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Profile not found.",
        )

    dashboard = await build_dashboard(
        session,
        target,
    )

    relationship_status = await follow_status_for(
        session,
        viewer,
        target,
    )

    profile = target.profile

    activity_public = bool(profile and profile.music_activity_public)

    can_view_activity = can_view_music_activity(target, relationship_status)

    return PublicProfileResponse(
        id=target.id,
        username=(target.username or ""),
        display_name=(profile.display_name if profile else target.username or "User"),
        avatar_url=avatar_url(
            target,
        ),
        followers_count=(dashboard.followers_count),
        member_since=(target.created_at),
        music_activity_public=(activity_public),
        can_view_activity=(can_view_activity),
        follow_status=(relationship_status),
        bio=(dashboard.bio if can_view_activity else None),
        following_count=(dashboard.following_count if can_view_activity else None),
        tracks_played=(dashboard.tracks_played if can_view_activity else None),
        hours_listened=(dashboard.hours_listened if can_view_activity else None),
        recently_played=(dashboard.recently_played if can_view_activity else []),
        top_artists=(dashboard.top_artists if can_view_activity else []),
    )


@router.post(
    "/{username}/follow",
)
async def follow_user(
    username: str,
    user: CurrentUser,
    session: DatabaseSession,
):
    target = await get_user_by_username(
        session,
        username,
    )

    if target is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="User not found.",
        )

    if target.id == user.id:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=("You cannot follow yourself."),
        )

    result = await session.execute(
        select(UserFollow).where(
            UserFollow.follower_id == user.id,
            UserFollow.following_id == target.id,
        )
    )

    existing = result.scalar_one_or_none()

    if existing is not None:
        return {
            "status": ("accepted" if existing.accepted_at else "pending"),
        }

    session.add(
        UserFollow(
            follower_id=user.id,
            following_id=target.id,
            accepted_at=None,
        )
    )

    await session.commit()

    return {
        "status": "pending",
    }


@router.delete(
    "/{username}/follow",
)
async def unfollow_user(
    username: str,
    user: CurrentUser,
    session: DatabaseSession,
):
    target = await get_user_by_username(
        session,
        username,
    )

    if target is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="User not found.",
        )

    result = await session.execute(
        select(UserFollow).where(
            UserFollow.follower_id == user.id,
            UserFollow.following_id == target.id,
        )
    )

    relationship = result.scalar_one_or_none()

    if relationship is not None:
        await session.delete(
            relationship,
        )

        await session.commit()

    return {
        "status": "none",
    }
