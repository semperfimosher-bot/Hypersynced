import asyncio
import hashlib
from datetime import UTC, datetime, timedelta
from uuid import uuid4

import pytest
from httpx import ASGITransport, AsyncClient
from sqlalchemy import func, select

from backend.app.config import get_settings
from backend.app.database import (
    get_engine,
    get_session_factory,
)
from backend.app.main import app
from backend.app.models.account import (
    User,
    UserRole,
    UserSession,
)
from backend.app.models.base import Base
from backend.app.models.visitor import VisitorDevice
from backend.app.security.tokens import (
    create_refresh_token,
    decode_access_token,
    hash_refresh_token,
)


@pytest.fixture(autouse=True)
async def auth_session_database_schema(
    monkeypatch: pytest.MonkeyPatch,
):
    monkeypatch.setenv(
        "JWT_SECRET",
        "auth-session-test-secret-that-is-longer-than-thirty-two-characters",
    )
    monkeypatch.setenv(
        "JWT_ISSUER",
        "hypersync-auth-session-test",
    )
    monkeypatch.setenv(
        "JWT_AUDIENCE",
        "hypersync-auth-session-client",
    )
    monkeypatch.setenv(
        "ACCESS_TOKEN_TTL_MINUTES",
        "60",
    )
    monkeypatch.setenv(
        "AUTH_REGISTER_RATE_LIMIT",
        "1000",
    )
    monkeypatch.setenv(
        "AUTH_LOGIN_IP_RATE_LIMIT",
        "1000",
    )
    monkeypatch.setenv(
        "AUTH_REFRESH_RATE_LIMIT",
        "1000",
    )

    get_settings.cache_clear()

    async with get_engine().begin() as connection:
        await connection.run_sync(
            Base.metadata.create_all,
        )

    yield

    get_settings.cache_clear()


async def _register(
    client: AsyncClient,
) -> dict:
    run_id = uuid4().hex[:10]

    response = await client.post(
        "/api/auth/register",
        json={
            "username": f"session-{run_id}",
            "email": f"session-{run_id}@example.com",
            "password": "stable-session-test-password",
        },
    )

    assert response.status_code == 201, response.text

    return response.json()


@pytest.mark.asyncio
async def test_session_only_login_uses_no_refresh_cookie_and_logout_deletes_database_row() -> None:
    transport = ASGITransport(app=app)
    visitor_token = "session-only-visitor-" + uuid4().hex
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        registered = await _register(client)
        username = registered["user"]["username"]
        login = await client.post(
            "/api/auth/login",
            json={
                "username": username,
                "password": "stable-session-test-password",
                "remember_me": False,
            },
            headers={"x-hs-visitor-id": visitor_token},
        )
        assert login.status_code == 200, login.text
        login_cookie = login.headers.get("set-cookie", "").lower()
        assert "hypersync_refresh=" in login_cookie
        assert "max-age=0" in login_cookie
        claims = decode_access_token(login.json()["access_token"])
        session_factory = get_session_factory()
        async with session_factory() as session:
            row = await session.get(UserSession, claims.session_id)
            assert row is not None
            assert row.remember_me is False
            visitor_hash = hashlib.sha256(visitor_token.encode()).hexdigest()
            assert row.visitor_token_hash == visitor_hash
            session.add(
                UserSession(
                    user_id=row.user_id,
                    visitor_token_hash=visitor_hash,
                    refresh_token_hash=hash_refresh_token(create_refresh_token()),
                    expires_at=datetime.now(UTC) + timedelta(days=2),
                )
            )
            await session.commit()

        refresh = await client.post("/api/auth/refresh")
        assert refresh.status_code == 401
        async with session_factory() as session:
            row = await session.get(UserSession, claims.session_id)
            assert row is not None

        logout = await client.post(
            "/api/auth/logout",
            json={"session_id": str(claims.session_id)},
            headers={"x-hs-visitor-id": visitor_token},
        )
        assert logout.status_code == 200
        async with session_factory() as session:
            rows = await session.execute(
                select(UserSession).where(UserSession.visitor_token_hash == visitor_hash)
            )
            assert rows.scalars().all() == []


@pytest.mark.asyncio
async def test_refresh_keeps_one_stable_browser_session_and_purges_dead_rows() -> None:
    transport = ASGITransport(
        app=app,
    )

    async with AsyncClient(
        transport=transport,
        base_url="http://test",
    ) as client:
        registered = await _register(
            client,
        )

        first_claims = decode_access_token(
            registered["access_token"],
        )

        refresh_token = client.cookies.get(
            "hypersync_refresh",
        )

        assert refresh_token

        session_factory = (
            get_session_factory()
        )

        async with session_factory() as session:
            current = await session.get(
                UserSession,
                first_claims.session_id,
            )

            assert current is not None

            session.add(
                UserSession(
                    user_id=current.user_id,
                    family_id=current.family_id,
                    refresh_token_hash=(
                        hash_refresh_token(
                            create_refresh_token(),
                        )
                    ),
                    expires_at=(
                        datetime.now(UTC)
                        + timedelta(days=2)
                    ),
                    revoked_at=datetime.now(UTC),
                    revoke_reason="rotated",
                )
            )

            session.add(
                UserSession(
                    user_id=current.user_id,
                    family_id=current.family_id,
                    refresh_token_hash=(
                        hash_refresh_token(
                            create_refresh_token(),
                        )
                    ),
                    expires_at=(
                        datetime.now(UTC)
                        - timedelta(seconds=1)
                    ),
                )
            )

            await session.commit()

        refreshed = await client.post(
            "/api/auth/refresh",
        )

        assert refreshed.status_code == 200, refreshed.text

        second_claims = decode_access_token(
            refreshed.json()[
                "access_token"
            ],
        )

        assert (
            second_claims.session_id
            == first_claims.session_id
        )

        rotated_refresh_token = (
            client.cookies.get(
                "hypersync_refresh",
            )
        )

        assert rotated_refresh_token
        assert (
            rotated_refresh_token
            != refresh_token
        )

        # Simulate a second tab that started
        # refreshing with the just-rotated
        # token before the first response
        # updated the shared browser cookie.
        async with AsyncClient(
            transport=transport,
            base_url="http://test",
            headers={
                "Cookie":
                    f"hypersync_refresh={refresh_token}",
            },
        ) as stale_tab:
            concurrent = await stale_tab.post(
                "/api/auth/refresh",
            )

            assert (
                concurrent.status_code
                == 200
            ), concurrent.text

            concurrent_claims = (
                decode_access_token(
                    concurrent.json()[
                        "access_token"
                    ],
                )
            )

            assert (
                concurrent_claims.session_id
                == first_claims.session_id
            )

            concurrent_refresh_token = (
                stale_tab.cookies.get(
                    "hypersync_refresh",
                )
            )

            assert concurrent_refresh_token

        async with session_factory() as session:
            row = await session.get(
                UserSession,
                first_claims.session_id,
            )

            assert row is not None
            assert row.revoked_at is None
            assert (
                row.refresh_token_hash
                == hash_refresh_token(
                    concurrent_refresh_token,
                )
            )

            assert (
                row.previous_refresh_token_hash
                == hash_refresh_token(
                    rotated_refresh_token,
                )
            )

            assert (
                row.previous_refresh_valid_until
                is not None
            )

            count_result = (
                await session.execute(
                    select(
                        func.count(
                            UserSession.id,
                        )
                    ).where(
                        UserSession.user_id
                        == row.user_id,
                    )
                )
            )

            assert count_result.scalar_one() == 1


@pytest.mark.asyncio
async def test_concurrent_refreshes_share_one_stable_session() -> None:
    transport = ASGITransport(
        app=app,
    )

    async with AsyncClient(
        transport=transport,
        base_url="http://test",
    ) as client:
        registered = await _register(
            client,
        )

        claims = decode_access_token(
            registered["access_token"],
        )

        original_refresh_token = (
            client.cookies.get(
                "hypersync_refresh",
            )
        )

        assert original_refresh_token

    cookie_header = (
        "hypersync_refresh="
        + original_refresh_token
    )

    async with AsyncClient(
        transport=transport,
        base_url="http://test",
        headers={
            "Cookie": cookie_header,
        },
    ) as first_tab:
        async with AsyncClient(
            transport=transport,
            base_url="http://test",
            headers={
                "Cookie": cookie_header,
            },
        ) as second_tab:
            first_response, second_response = (
                await asyncio.gather(
                    first_tab.post(
                        "/api/auth/refresh",
                    ),
                    second_tab.post(
                        "/api/auth/refresh",
                    ),
                )
            )

            assert (
                first_response.status_code
                == 200
            ), first_response.text

            assert (
                second_response.status_code
                == 200
            ), second_response.text

            first_claims = decode_access_token(
                first_response.json()[
                    "access_token"
                ],
            )

            second_claims = decode_access_token(
                second_response.json()[
                    "access_token"
                ],
            )

            assert (
                first_claims.session_id
                == claims.session_id
            )
            assert (
                second_claims.session_id
                == claims.session_id
            )

            rotated_tokens = {
                first_tab.cookies.get(
                    "hypersync_refresh",
                ),
                second_tab.cookies.get(
                    "hypersync_refresh",
                ),
            }

    assert None not in rotated_tokens
    assert len(rotated_tokens) == 2

    session_factory = (
        get_session_factory()
    )

    async with session_factory() as session:
        row = await session.get(
            UserSession,
            claims.session_id,
        )

        assert row is not None

        stored_hashes = {
            row.refresh_token_hash,
            row.previous_refresh_token_hash,
        }

        assert stored_hashes == {
            hash_refresh_token(
                token,
            )
            for token in rotated_tokens
            if token is not None
        }

        count_result = (
            await session.execute(
                select(
                    func.count(
                        UserSession.id,
                    )
                ).where(
                    UserSession.user_id
                    == row.user_id,
                )
            )
        )

        assert count_result.scalar_one() == 1


@pytest.mark.asyncio
async def test_legacy_reuse_row_deletes_only_itself_not_live_sibling() -> None:
    transport = ASGITransport(
        app=app,
    )

    async with AsyncClient(
        transport=transport,
        base_url="http://test",
    ) as client:
        registered = await _register(
            client,
        )

        claims = decode_access_token(
            registered["access_token"],
        )

        session_factory = (
            get_session_factory()
        )

        sibling_id = uuid4()

        async with session_factory() as session:
            current = await session.get(
                UserSession,
                claims.session_id,
            )

            assert current is not None

            current.revoked_at = (
                datetime.now(UTC)
            )
            current.revoke_reason = (
                "refresh_reuse_detected"
            )

            sibling_token = (
                create_refresh_token()
            )

            session.add(
                UserSession(
                    id=sibling_id,
                    user_id=current.user_id,
                    family_id=current.family_id,
                    refresh_token_hash=(
                        hash_refresh_token(
                            sibling_token,
                        )
                    ),
                    expires_at=(
                        datetime.now(UTC)
                        + timedelta(days=2)
                    ),
                )
            )

            await session.commit()

        response = await client.post(
            "/api/auth/refresh",
        )

        assert response.status_code == 401

        async with session_factory() as session:
            dead = await session.get(
                UserSession,
                claims.session_id,
            )

            live = await session.get(
                UserSession,
                sibling_id,
            )

            assert dead is None
            assert live is not None
            assert live.revoked_at is None


@pytest.mark.asyncio
async def test_logout_physically_deletes_current_browser_session() -> None:
    transport = ASGITransport(
        app=app,
    )

    async with AsyncClient(
        transport=transport,
        base_url="http://test",
    ) as client:
        registered = await _register(
            client,
        )

        claims = decode_access_token(
            registered["access_token"],
        )

        response = await client.post(
            "/api/auth/logout",
        )

        assert response.status_code == 200

        session_factory = (
            get_session_factory()
        )

        async with session_factory() as session:
            row = await session.get(
                UserSession,
                claims.session_id,
            )

            assert row is None


@pytest.mark.asyncio
async def test_logout_accepts_immediately_previous_refresh_secret() -> None:
    transport = ASGITransport(
        app=app,
    )

    async with AsyncClient(
        transport=transport,
        base_url="http://test",
    ) as client:
        registered = await _register(
            client,
        )

        claims = decode_access_token(
            registered["access_token"],
        )

        original_refresh_token = (
            client.cookies.get(
                "hypersync_refresh",
            )
        )

        assert original_refresh_token

        refreshed = await client.post(
            "/api/auth/refresh",
        )

        assert refreshed.status_code == 200

    async with AsyncClient(
        transport=transport,
        base_url="http://test",
        headers={
            "Cookie": (
                "hypersync_refresh="
                + original_refresh_token
            ),
        },
    ) as stale_tab:
        response = await stale_tab.post(
            "/api/auth/logout",
        )

        assert response.status_code == 200

    session_factory = (
        get_session_factory()
    )

    async with session_factory() as session:
        row = await session.get(
            UserSession,
            claims.session_id,
        )

        assert row is None


@pytest.mark.asyncio
async def test_logout_all_accepts_previous_secret_and_deletes_siblings() -> None:
    transport = ASGITransport(
        app=app,
    )

    async with AsyncClient(
        transport=transport,
        base_url="http://test",
    ) as client:
        registered = await _register(
            client,
        )

        claims = decode_access_token(
            registered["access_token"],
        )

        original_refresh_token = (
            client.cookies.get(
                "hypersync_refresh",
            )
        )

        assert original_refresh_token

        refreshed = await client.post(
            "/api/auth/refresh",
        )

        assert refreshed.status_code == 200

    session_factory = (
        get_session_factory()
    )

    async with session_factory() as session:
        current = await session.get(
            UserSession,
            claims.session_id,
        )

        assert current is not None

        session.add(
            UserSession(
                user_id=current.user_id,
                family_id=current.family_id,
                refresh_token_hash=(
                    hash_refresh_token(
                        create_refresh_token(),
                    )
                ),
                expires_at=(
                    datetime.now(UTC)
                    + timedelta(days=2)
                ),
            )
        )

        await session.commit()

        user_id = current.user_id

    async with AsyncClient(
        transport=transport,
        base_url="http://test",
        headers={
            "Cookie": (
                "hypersync_refresh="
                + original_refresh_token
            ),
        },
    ) as stale_tab:
        response = await stale_tab.post(
            "/api/auth/logout-all",
        )

        assert response.status_code == 200

    async with session_factory() as session:
        count_result = await session.execute(
            select(
                func.count(
                    UserSession.id,
                )
            ).where(
                UserSession.user_id
                == user_id,
            )
        )

        assert count_result.scalar_one() == 0


@pytest.mark.asyncio
async def test_expired_access_session_deletes_itself_from_database() -> None:
    transport = ASGITransport(
        app=app,
    )

    async with AsyncClient(
        transport=transport,
        base_url="http://test",
    ) as client:
        registered = await _register(
            client,
        )

        access_token = registered[
            "access_token"
        ]

        claims = decode_access_token(
            access_token,
        )

        session_factory = (
            get_session_factory()
        )

        async with session_factory() as session:
            row = await session.get(
                UserSession,
                claims.session_id,
            )

            assert row is not None

            row.expires_at = (
                datetime.now(UTC)
                - timedelta(seconds=1)
            )

            await session.commit()

        response = await client.get(
            "/api/users/me",
            headers={
                "Authorization":
                    f"Bearer {access_token}",
            },
        )

        assert response.status_code == 401

        async with session_factory() as session:
            row = await session.get(
                UserSession,
                claims.session_id,
            )

            assert row is None

@pytest.mark.asyncio
async def test_expired_previous_refresh_token_does_not_affect_other_session() -> None:
    transport = ASGITransport(
        app=app,
    )

    async with AsyncClient(
        transport=transport,
        base_url="http://test",
    ) as client:
        registered = await _register(client)

        claims = decode_access_token(
            registered["access_token"],
        )

        original_refresh_token = client.cookies.get(
            "hypersync_refresh",
        )

        assert original_refresh_token

        refreshed = await client.post(
            "/api/auth/refresh",
        )

        assert refreshed.status_code == 200

        current_refresh_token = client.cookies.get(
            "hypersync_refresh",
        )

        assert current_refresh_token
        assert current_refresh_token != original_refresh_token

    session_factory = get_session_factory()
    sibling_id = uuid4()
    sibling_token = create_refresh_token()

    async with session_factory() as session:
        current = await session.get(
            UserSession,
            claims.session_id,
        )

        assert current is not None

        # Expire the previous-token grace period.
        current.previous_refresh_valid_until = (
            datetime.now(UTC) - timedelta(seconds=1)
        )

        # Create a separate active browser session.
        session.add(
            UserSession(
                id=sibling_id,
                user_id=current.user_id,
                family_id=uuid4(),
                refresh_token_hash=hash_refresh_token(
                    sibling_token,
                ),
                expires_at=(
                    datetime.now(UTC) + timedelta(days=2)
                ),
            )
        )

        await session.commit()

    async with AsyncClient(
        transport=transport,
        base_url="http://test",
        headers={
            "Cookie": (
                "hypersync_refresh="
                + original_refresh_token
            ),
        },
    ) as stale_tab:
        response = await stale_tab.post(
            "/api/auth/refresh",
        )

        assert response.status_code == 401

    async with session_factory() as session:
        current = await session.get(
            UserSession,
            claims.session_id,
        )

        sibling = await session.get(
            UserSession,
            sibling_id,
        )

        assert current is not None
        assert current.revoked_at is None
        assert (
            current.refresh_token_hash
            == hash_refresh_token(current_refresh_token)
        )

        assert sibling is not None
        assert sibling.revoked_at is None


@pytest.mark.asyncio
async def test_logout_revokes_session_and_deletes_refresh_cookie() -> None:
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        registered = await _register(client)
        claims = decode_access_token(registered["access_token"])
        assert client.cookies.get("hypersync_refresh")

        response = await client.post("/api/auth/logout")
        assert response.status_code == 200, response.text
        deletion_cookie = response.headers.get("set-cookie", "").lower()
        assert "hypersync_refresh=" in deletion_cookie
        assert "max-age=0" in deletion_cookie
        assert "path=/api/auth" in deletion_cookie
        assert "httponly" in deletion_cookie
        assert "samesite=lax" in deletion_cookie
        assert client.cookies.get("hypersync_refresh") is None

        async with get_session_factory()() as session:
            row = await session.get(UserSession, claims.session_id)
            assert row is None

        refresh = await client.post("/api/auth/refresh")
        assert refresh.status_code == 401



@pytest.mark.asyncio
async def test_admin_device_revoke_invalidates_linked_access_session() -> None:
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        registered = await _register(client)
        claims = decode_access_token(registered["access_token"])
        session_factory = get_session_factory()
        visitor_token = "test-visitor-device-token-" + uuid4().hex
        token_hash = hashlib.sha256(visitor_token.encode("utf-8")).hexdigest()

        async with session_factory() as session:
            user_session = await session.get(UserSession, claims.session_id)
            assert user_session is not None
            user_session.visitor_token_hash = token_hash
            account = await session.get(User, claims.user_id)
            assert account is not None
            account.role = UserRole.ADMIN
            device = VisitorDevice(
                token_hash=token_hash,
                user_agent="test browser",
                account_user_id=claims.user_id,
                visit_count=1,
            )
            session.add(device)
            session.add(
                UserSession(
                    user_id=claims.user_id,
                    visitor_token_hash=token_hash,
                    refresh_token_hash=hash_refresh_token(create_refresh_token()),
                    expires_at=datetime.now(UTC) + timedelta(days=2),
                )
            )
            await session.commit()
            device_number = device.id

        revoke = await client.delete(
            f"/api/visitors/admin/{device_number}",
            headers={"Authorization": f"Bearer {registered['access_token']}"},
        )
        assert revoke.status_code == 200, revoke.text

        protected = await client.get(
            "/api/users/me",
            headers={"Authorization": f"Bearer {registered['access_token']}"},
        )
        assert protected.status_code == 401, protected.text
        async with session_factory() as session:
            remaining = await session.execute(
                select(UserSession).where(UserSession.visitor_token_hash == token_hash)
            )
            assert remaining.scalars().all() == []

        heartbeat = await client.post(
            "/api/visitors/heartbeat",
            headers={"x-hs-visitor-id": visitor_token},
        )
        assert heartbeat.status_code == 200, heartbeat.text
        assert heartbeat.json()["revoked"] is True

@pytest.mark.asyncio
async def test_visitor_heartbeat_notifies_only_for_new_device(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    recorded_activity: list[dict] = []

    async def fake_record_admin_activity(**kwargs) -> None:
        recorded_activity.append(kwargs)

    monkeypatch.setattr(
        "backend.app.api.routes.visitors.record_admin_activity",
        fake_record_admin_activity,
    )

    transport = ASGITransport(app=app)
    visitor_token = "test-visitor-heartbeat-token-" + uuid4().hex
    headers = {"x-hs-visitor-id": visitor_token}
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        first = await client.post("/api/visitors/heartbeat", headers=headers)
        second = await client.post("/api/visitors/heartbeat", headers=headers)

    assert first.status_code == 200, first.text
    assert first.json()["registered"] is True
    assert second.status_code == 200, second.text
    assert second.json()["registered"] is True
    assert len(recorded_activity) == 1
    assert recorded_activity[0]["kind"] == "new_visitor_device"
