"""交互式本机开户，密码不出现在参数列表中。"""

import argparse
from getpass import getpass
from pathlib import Path

from .storage import DesktopStore


def main() -> None:
    parser = argparse.ArgumentParser(description="Manage local desktop accounts while the app is stopped")
    parser.add_argument("database", type=Path, help="Path to the application's desktop.sqlite3")
    parser.add_argument("username")
    parser.add_argument("--grant", action="append", default=[])
    parser.add_argument("--remove", action="store_true", help="Remove an existing account")
    args = parser.parse_args()
    if args.remove:
        if args.grant or not args.database.is_file():
            parser.error("Specify only an existing database and username to remove")
        if not DesktopStore(args.database).remove_user(args.username):
            parser.error("Account does not exist")
        return
    password = getpass("Password: ")
    if password != getpass("Repeat password: "):
        parser.error("Passwords did not match")
    DesktopStore(args.database).create_user(args.username, password, args.grant)


if __name__ == "__main__":
    main()
