"""开发重载与发行版启动都交给独立运行时。"""

from python_desktop_runtime.server import run


def main() -> None:
    run("sample_backend.main:app")


if __name__ == "__main__":
    main()
