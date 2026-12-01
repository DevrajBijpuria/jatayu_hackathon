"""make demo-users — create the demo officers in Keycloak (skips any that already exist).

The people are fictional and use the reserved .example domain, so no real address appears in
seed data or screenshots. Their password comes from DEMO_USER_PASSWORD in .env (never committed)
and is not temporary, so a demo can sign in straight away. Run it while the API is stopped:
the creations are recorded in admin_audit (DuckDB allows one writer).
"""
from __future__ import annotations

import os
import sys

from truthguard import config
from truthguard.auth import admin_audit
from truthguard.auth import keycloak_admin as kc

# name, email, access group, admin
DEMO_USERS = [
    ("Anjali Mehra", "anjali.mehra@demo.truthguard.example", "tg-compliance", True),
    ("Rohit Verma", "rohit.verma@demo.truthguard.example", "tg-employees", False),
    ("Farah Siddiqui", "farah.siddiqui@demo.truthguard.example", "tg-compliance", False),
    ("Suresh Nair", "suresh.nair@demo.truthguard.example", "tg-board", False),
]


def main() -> int:
    password = os.getenv("DEMO_USER_PASSWORD", "")
    if len(password) < 12:
        print("Set DEMO_USER_PASSWORD (at least 12 characters) in .env first.")
        return 2
    existing = {(u.get("email") or "").lower() for u in kc.list_users()}
    for name, email, group, is_admin in DEMO_USERS:
        if email in existing:
            print(f"exists   {email}")
            continue
        first, _, last = name.partition(" ")
        groups = [group, config.ADMIN_GROUP] if is_admin else [group]
        user_id = kc.create_user(email, first, last, groups)
        kc.set_temporary_password(user_id, password, temporary=False)
        admin_audit.record("seed-demo-users", "make demo-users", user_id, email, "create",
                           {"name": name, "access_group": group, "is_admin": is_admin, "password_setup": "demo"})
        print(f"created  {email}  ({group}{', admin' if is_admin else ''})")
    return 0


if __name__ == "__main__":
    sys.exit(main())
