"""
Give one user the sample data from data/seed/.

Runtime data lives under backend/data/users/<user_id>/ and is git-ignored.

    cd backend
    python scripts/init_data.py                    # sample data for "local-dev"
    python scripts/init_data.py --user <user-id>   # ...or for a specific user

"local-dev" is the identity used by the development auth bypass
(AUTH_DEV_BYPASS=true). For a real Supabase user, pass their user id.

Existing files are never overwritten, so it is safe to re-run.
"""
from __future__ import annotations
import argparse
import os
import shutil
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from services.user_storage import USER_ID_RE, data_root  # noqa: E402

BACKEND_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SEED_DIR = os.path.join(BACKEND_DIR, "data", "seed")


def seed_user(user_id: str) -> tuple[list[str], list[str]]:
    if not USER_ID_RE.match(user_id):
        raise SystemExit(f"Invalid user id: {user_id!r}")
    target = os.path.join(data_root(), "users", user_id)
    copied, kept = [], []
    for root, _dirs, files in os.walk(SEED_DIR):
        for name in files:
            src = os.path.join(root, name)
            rel = os.path.relpath(src, SEED_DIR)
            dest = os.path.join(target, rel)
            if os.path.exists(dest):
                kept.append(rel)
                continue
            os.makedirs(os.path.dirname(dest), exist_ok=True)
            shutil.copy2(src, dest)
            copied.append(rel)
    return copied, kept


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--user", default="local-dev", help="user id to receive the sample data")
    args = parser.parse_args()

    copied, kept = seed_user(args.user)
    for rel in sorted(copied):
        print(f"created  data/users/{args.user}/{rel}")
    for rel in sorted(kept):
        print(f"kept     data/users/{args.user}/{rel} (already exists)")


if __name__ == "__main__":
    main()
