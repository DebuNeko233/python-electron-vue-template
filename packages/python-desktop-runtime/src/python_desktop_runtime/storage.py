"""本地 SQLite 应用数据。调用方选择目录，不在业务进程外暴露数据库。"""

import hashlib
import hmac
import json
import os
import re
import sqlite3
from contextlib import closing, contextmanager
from dataclasses import dataclass
from pathlib import Path
from typing import Iterable, Iterator


@dataclass(frozen=True)
class User:
    username: str
    permissions: frozenset[str]


def _derive(password: str, salt: bytes) -> bytes:
    # scrypt 参数在 schema 中以算法版本标识。更新时需要同时支持旧记录的迁移。
    return hashlib.scrypt(
        password.encode(), salt=salt, n=2**15, r=8, p=3, maxmem=64 * 1024 * 1024, dklen=32,
    )


class DesktopStore:
    """每个事务独立连接，供同步路由或工作线程调用。"""

    def __init__(self, path: Path):
        self.path = path.resolve()
        self.path.parent.mkdir(parents=True, exist_ok=True)
        with self.transaction() as db:
            db.execute("""
                CREATE TABLE IF NOT EXISTS desktop_settings (
                    name TEXT PRIMARY KEY, value TEXT NOT NULL
                )
            """)
            db.execute("""
                CREATE TABLE IF NOT EXISTS desktop_users (
                    username TEXT PRIMARY KEY, salt BLOB NOT NULL,
                    scrypt_v1 BLOB NOT NULL, permissions TEXT NOT NULL
                )
            """)

    @contextmanager
    def transaction(self) -> Iterator[sqlite3.Connection]:
        with closing(sqlite3.connect(self.path, timeout=5)) as db:
            db.execute("PRAGMA foreign_keys=ON")
            with db:
                # sqlite3 默认不会为 DDL 自动开启事务，必须让首条建表或删表语句也能回滚。
                db.execute("BEGIN")
                yield db

    def get(self, name: str, default=None):
        with self.transaction() as db:
            row = db.execute("SELECT value FROM desktop_settings WHERE name=?", (name,)).fetchone()
        return default if row is None else json.loads(row[0])

    def set(self, name: str, value) -> None:
        encoded = json.dumps(value, allow_nan=False, ensure_ascii=False)
        with self.transaction() as db:
            db.execute("""
                INSERT INTO desktop_settings(name,value) VALUES (?,?)
                ON CONFLICT(name) DO UPDATE SET value=excluded.value
            """, (name, encoded))

    def create_user(self, username: str, password: str, permissions: Iterable[str] = ()) -> None:
        if not re.fullmatch(r"[\w.-]{1,64}", username):
            raise ValueError("Invalid account name")
        if not 12 <= len(password) <= 256:
            raise ValueError("Password must have 12 to 256 characters")
        if isinstance(permissions, str):
            raise ValueError("Pass a collection of permissions")
        grants = sorted(set(permissions))
        if any(not re.fullmatch(r"[a-z][a-z0-9._-]{0,63}", grant) for grant in grants):
            raise ValueError("Invalid permission")
        salt = os.urandom(16)
        digest = _derive(password, salt)
        with self.transaction() as db:
            db.execute("""
                INSERT INTO desktop_users(username,salt,scrypt_v1,permissions) VALUES (?,?,?,?)
            """, (username, salt, digest, json.dumps(grants)))

    def remove_user(self, username: str) -> bool:
        """仅供停机后的本机管理使用。"""
        with self.transaction() as db:
            changed = db.execute("DELETE FROM desktop_users WHERE username=?", (username,))
            return changed.rowcount == 1

    def authenticate(self, username: str, password: str) -> User | None:
        with self.transaction() as db:
            row = db.execute("""
                SELECT salt,scrypt_v1,permissions FROM desktop_users WHERE username=?
            """, (username,)).fetchone()
        # 未知账号也执行同等成本的校验。口令与派生值都不写日志。
        salt, expected, permissions = row or (bytes(16), bytes(32), "[]")
        if not hmac.compare_digest(_derive(password, salt), expected) or row is None:
            return None
        return User(username, frozenset(json.loads(permissions)))
