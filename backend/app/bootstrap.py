from __future__ import annotations

import argparse
from dataclasses import dataclass

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.audit import record_audit
from app.config import Settings, get_settings
from app.database import build_engine, build_session_factory
from app.errors import invalid
from app.models import Role, User
from app.security import hash_password
from app.services import normalize_email


@dataclass(frozen=True, slots=True)
class BootstrapResult:
    created: bool
    user_id: str


def ensure_bootstrap_admin(db: Session, settings: Settings) -> BootstrapResult:
    email = settings.bootstrap_admin_email
    password = settings.bootstrap_admin_password
    if not email and not password:
        return BootstrapResult(created=False, user_id="")
    if not email or not password:
        raise invalid(
            "BOOTSTRAP_ADMIN_EMAIL and BOOTSTRAP_ADMIN_PASSWORD must be provided together."
        )
    if len(password) < 12:
        raise invalid("BOOTSTRAP_ADMIN_PASSWORD must contain at least 12 characters.")

    normalized_email = normalize_email(email)
    existing = db.scalar(select(User).where(User.email == normalized_email))
    if existing is not None:
        return BootstrapResult(created=False, user_id=str(existing.id))

    user = User(
        email=normalized_email,
        full_name=settings.bootstrap_admin_name.strip(),
        role=Role.ADMIN,
        password_hash=hash_password(password),
        is_active=True,
    )
    db.add(user)
    db.flush()
    record_audit(
        db,
        actor_id=None,
        action="user.bootstrapped",
        entity_type="user",
        entity_id=user.id,
        details={"email": user.email, "role": user.role.value},
    )
    db.commit()
    return BootstrapResult(created=True, user_id=str(user.id))


def main() -> None:
    parser = argparse.ArgumentParser(description="Create the configured bootstrap administrator.")
    parser.add_argument(
        "--check",
        action="store_true",
        help="Exit with status 0 without creating an account when bootstrap settings are absent.",
    )
    args = parser.parse_args()
    settings = get_settings()
    if args.check and not settings.bootstrap_admin_email:
        print("Bootstrap administrator is not configured; skipping.")
        return

    engine = build_engine(settings.database_url)
    session_factory = build_session_factory(engine)
    try:
        with session_factory() as db:
            result = ensure_bootstrap_admin(db, settings)
    finally:
        engine.dispose()

    if result.created:
        print(f"Created bootstrap administrator {result.user_id}.")
    elif result.user_id:
        print(f"Bootstrap administrator already exists ({result.user_id}); no changes made.")
    else:
        print("Bootstrap administrator is not configured; nothing to do.")


if __name__ == "__main__":
    main()
