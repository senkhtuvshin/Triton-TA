"""Fakes, test signing keys and request helpers shared by the backend tests."""
from __future__ import annotations

import base64
import copy
import hashlib
import hmac
import json
import math
import os
import re
import time
import uuid
from dataclasses import dataclass, field
from types import SimpleNamespace

import jwt
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import ec
from fastapi.testclient import TestClient

# ── Test auth: a local Supabase-style project ───────────────────────────────

SUPABASE_URL = "https://test-project.supabase.co"
ISSUER = f"{SUPABASE_URL}/auth/v1"
KID = "test-key-1"

# Generated fresh for each test run; never a real key.
TEST_PRIVATE_KEY = ec.generate_private_key(ec.SECP256R1())
OTHER_PRIVATE_KEY = ec.generate_private_key(ec.SECP256R1())   # an attacker's key
TEST_PUBLIC_PEM = TEST_PRIVATE_KEY.public_key().public_bytes(
    serialization.Encoding.PEM, serialization.PublicFormat.SubjectPublicKeyInfo
)
TEST_JWKS = {"keys": [{
    **json.loads(jwt.algorithms.ECAlgorithm.to_jwk(TEST_PRIVATE_KEY.public_key())),
    "kid": KID, "alg": "ES256", "use": "sig",
}]}


def user_uuid(name: str) -> str:
    """Stable fake Supabase user id per test name ("alice", "bob")."""
    return str(uuid.uuid5(uuid.NAMESPACE_URL, f"triton-test/{name}"))


def make_token(name: str = "alice", *, key=None, alg: str = "ES256", kid: str | None = KID,
               ttl: int = 3600, drop: tuple[str, ...] = (), **overrides) -> str:
    """A Supabase-shaped access token signed with the test key unless told otherwise."""
    now = int(time.time())
    claims = {
        "sub": user_uuid(name), "aud": "authenticated", "role": "authenticated",
        "iss": ISSUER, "iat": now, "exp": now + ttl, "email": f"{name}@example.com",
    }
    claims.update(overrides)
    for k in drop:
        claims.pop(k, None)
    headers = {"kid": kid} if kid else {}
    return jwt.encode(claims, key if key is not None else TEST_PRIVATE_KEY, algorithm=alg, headers=headers)


def hs256_token_signed_with(secret: bytes, name: str = "alice") -> str:
    """Hand-rolled HS256 token. PyJWT refuses to HMAC with a PEM key, so build it manually."""
    def b64(data: bytes) -> str:
        return base64.urlsafe_b64encode(data).rstrip(b"=").decode()
    now = int(time.time())
    header = b64(json.dumps({"alg": "HS256", "typ": "JWT", "kid": KID}).encode())
    payload = b64(json.dumps({
        "sub": user_uuid(name), "aud": "authenticated", "role": "authenticated",
        "iss": ISSUER, "iat": now, "exp": now + 3600,
    }).encode())
    sig = b64(hmac.new(secret, f"{header}.{payload}".encode(), hashlib.sha256).digest())
    return f"{header}.{payload}.{sig}"


def as_user(name: str) -> dict[str, str]:
    """Request headers for a signed-in user: a verified Bearer token, nothing else."""
    return {"Authorization": f"Bearer {make_token(name)}"}


# ── Fakes ───────────────────────────────────────────────────────────────────

EMBED_DIM = 64


def fake_embed_texts(texts: list[str]) -> list[list[float]]:
    """Hashed bag-of-words vectors: texts that share tokens are close in cosine space."""
    vectors = []
    for text in texts:
        vec = [0.0] * EMBED_DIM
        for token in re.findall(r"[a-z0-9-]+", text.lower()):
            bucket = int(hashlib.md5(token.encode()).hexdigest(), 16) % EMBED_DIM
            vec[bucket] += 1.0
        norm = math.sqrt(sum(v * v for v in vec)) or 1.0
        vectors.append([v / norm for v in vec])
    return vectors


def fake_parse_and_chunk_pdf(file_path: str, course_id: str) -> list[dict]:
    """Treat the upload as UTF-8 text; each blank-line-separated paragraph is one chunk."""
    with open(file_path, encoding="utf-8") as f:
        paragraphs = [p.strip() for p in f.read().split("\n\n") if p.strip()]
    return [
        {
            "text": p,
            "metadata": {
                "course_id": course_id,
                "source_file": os.path.basename(file_path),
                "chunk_index": i,
            },
        }
        for i, p in enumerate(paragraphs)
    ]


@dataclass
class LLMRecorder:
    """Stands in for services.llm_service.stream_chat and remembers each prompt."""
    system_prompts: list[str] = field(default_factory=list)

    def stream_chat(self, system_prompt, messages, max_tokens=None):
        self.system_prompts.append(system_prompt)
        return iter([{"message": {"content": "stub answer"}}])

    @property
    def last_prompt(self) -> str:
        return self.system_prompts[-1]


class FakeSupabase:
    """
    In-memory stand-in for the supabase-py query builder, covering only the calls
    supabase_service.py makes (select/insert/update/delete + eq/order). It applies
    the filters it is given, so a missing user_id filter would leak in tests too.
    It does NOT model Postgres, RLS policies or constraints.
    """

    def __init__(self):
        self.tables: dict[str, list[dict]] = {}
        self.log: list[tuple[str, str, list[tuple[str, str]]]] = []
        self.fail = False

    def table(self, name: str) -> "_FakeQuery":
        return _FakeQuery(self, name)


class _FakeQuery:
    def __init__(self, db: FakeSupabase, table: str):
        self.db, self.table, self.op = db, table, "select"
        self.filters: list[tuple[str, str]] = []
        self.payload = None
        self.order_by = None

    def select(self, *_):
        self.op = "select"; return self

    def insert(self, rows):
        self.op, self.payload = "insert", rows; return self

    def update(self, updates):
        self.op, self.payload = "update", updates; return self

    def delete(self):
        self.op = "delete"; return self

    def eq(self, column, value):
        self.filters.append((column, str(value))); return self

    def order(self, column, desc=False):
        self.order_by = (column, desc); return self

    def execute(self):
        self.db.log.append((self.table, self.op, list(self.filters)))
        if self.db.fail:
            raise RuntimeError("simulated Supabase outage")
        rows = self.db.tables.setdefault(self.table, [])
        match = lambda r: all(str(r.get(c)) == v for c, v in self.filters)  # noqa: E731
        if self.op == "insert":
            new = self.payload if isinstance(self.payload, list) else [self.payload]
            new = [{"id": str(uuid.uuid4()), **copy.deepcopy(r)} for r in new]
            rows.extend(new)
            data = copy.deepcopy(new)
        elif self.op == "update":
            hit = [r for r in rows if match(r)]
            for r in hit:
                r.update(self.payload)
            data = copy.deepcopy(hit)
        elif self.op == "delete":
            data = [r for r in rows if match(r)]
            rows[:] = [r for r in rows if not match(r)]
        else:
            data = copy.deepcopy([r for r in rows if match(r)])
            if self.order_by:
                col, desc = self.order_by
                data.sort(key=lambda r: str(r.get(col, "")), reverse=desc)
        return SimpleNamespace(data=data)


# ── Request helpers ─────────────────────────────────────────────────────────

def upload(client: TestClient, user: str, course_id: str, file_name: str, text: str,
           document_type: str = "homework"):
    """Upload `text` as a PDF. 'homework' skips the LLM syllabus extraction."""
    return client.post(
        "/api/upload-pdf",
        headers=as_user(user),
        data={"course_id": course_id, "document_type": document_type},
        files={"file": (file_name, text.encode(), "application/pdf")},
    )


def chat(client: TestClient, user: str, course_id: str, message: str) -> list[dict]:
    """Send a chat message and return the parsed SSE events."""
    res = client.post(
        "/api/chat",
        headers=as_user(user),
        json={"message": message, "course_id": course_id, "conversation_history": []},
    )
    assert res.status_code == 200, res.text
    return [
        json.loads(line[len("data: "):])
        for line in res.text.splitlines()
        if line.startswith("data: ")
    ]


def sources(events: list[dict]) -> list[dict]:
    return next((e["sources"] for e in events if e["type"] == "sources"), [])


def documents(client: TestClient, user: str, course_id: str | None = None) -> list[dict]:
    params = {"course_id": course_id} if course_id else {}
    res = client.get("/api/documents", params=params, headers=as_user(user))
    assert res.status_code == 200, res.text
    return res.json()["documents"]
