"""Run hiring stories against a fresh private PostgreSQL cluster and the built Angular app.

Run from the repository root with the backend virtual environment's Python.
Requires PostgreSQL server tools on PATH or pg_config, frontend dependencies and Playwright Chromium.
"""

from collections.abc import Sequence
from typing import TextIO

import argparse
import json
import os
import secrets
import shutil
import socket
import subprocess
import sys
import tempfile
import time
from pathlib import Path
from urllib.request import urlopen

ROOT = Path(__file__).resolve().parents[3]


def run(
    cmd: Sequence[str | Path],
    *,
    env: dict[str, str] | None = None,
    stdout: TextIO | int | None = None,
) -> None:
    subprocess.run([str(c) for c in cmd], check=True, cwd=ROOT, env=env, stdout=stdout)


def story_fixture(work: Path, pg: Path, env: dict[str, str]) -> str:
    """Snapshot the freshly migrated private database for independent browser stories."""
    client = [
        shutil.which("psql", path=str(pg)) or "psql",
        "-X",
        "-h",
        str(work),
        "-U",
        env["POSTGRES_USER"],
        "-d",
        env["POSTGRES_DATABASE"],
    ]
    tables = subprocess.check_output(
        [
            *client,
            "-Atc",
            (
                "SELECT string_agg(format('%I.%I', schemaname, tablename), ', ' ORDER BY tablename) "
                "FROM pg_tables WHERE schemaname = 'public'"
            ),
        ],
        text=True,
    ).strip()
    restore = work / "story-fixture.sql"
    with restore.open("w") as script:
        script.write(f"TRUNCATE TABLE {tables} RESTART IDENTITY;\n")
        script.flush()
        run(
            [
                shutil.which("pg_dump", path=str(pg)) or "pg_dump",
                "--data-only",
                "--disable-triggers",
                "-h",
                work,
                "-U",
                env["POSTGRES_USER"],
                env["POSTGRES_DATABASE"],
            ],
            stdout=script,
        )
    return json.dumps(
        [
            *client,
            "-q",
            "--single-transaction",
            "-v",
            "ON_ERROR_STOP=1",
            "-f",
            str(restore),
        ]
    )


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    reports = parser.add_mutually_exclusive_group()
    reports.add_argument(
        "--output",
        type=Path,
        help="Destination directory for the selected local PDF edition",
    )
    reports.add_argument(
        "--no-pdfs",
        action="store_true",
        help="Run the browser assertions without capturing screenshots or writing PDFs",
    )
    parser.add_argument(
        "--build", type=Path, help="Reuse a compiled Angular browser directory"
    )
    parser.add_argument(
        "--pytest",
        nargs="+",
        help="Run service tests in the private cluster instead of browser stories",
    )
    edition = parser.add_mutually_exclusive_group()
    edition.add_argument(
        "--match", help="Run only browser stories matching this test name"
    )
    edition.add_argument(
        "--guides",
        action="store_true",
        help="Publish the Payroll, Coordinator and Instructor user guides",
    )
    args = parser.parse_args()
    output = args.output or ROOT / "artifacts/hiring-stories" / (
        "excerpts" if args.match else "guides" if args.guides else "personas"
    )
    pg = Path(
        os.environ.get("PGBIN")
        or subprocess.check_output(["pg_config", "--bindir"], text=True).strip()
    )
    with tempfile.TemporaryDirectory(prefix="csxl-hiring-") as tmp:
        work = Path(tmp)
        # Only this process's user can reach the Unix socket. The cluster never listens on TCP.
        env = {
            **os.environ,
            "POSTGRES_HOST": "",
            "PGHOST": str(work),
            "POSTGRES_USER": "hiring_test",
            "POSTGRES_DATABASE": "hiring_stories",
            "POSTGRES_PORT": "5432",
            "POSTGRES_PASSWORD": "",
            "MODE": "development",
            "JWT_SECRET": secrets.token_hex(32),
            "GITHUB_CLIENT_ID": "hiring-story-fixture",
            "GITHUB_CLIENT_SECRET": "unused-test-value",
            "PYTHONPATH": str(ROOT),
        }
        run(
            [
                pg / "initdb",
                "-D",
                work / "pg",
                "-U",
                "hiring_test",
                "--no-locale",
                "--encoding=UTF8",
                "--auth-local=trust",
                "--auth-host=reject",
            ],
            stdout=subprocess.DEVNULL,
        )
        run(
            [
                pg / "pg_ctl",
                "-D",
                work / "pg",
                "-l",
                work / "postgres.log",
                "-o",
                f"-k {work} -c listen_addresses='' -c timezone=UTC",
                "-w",
                "start",
            ]
        )
        try:
            run(
                [
                    shutil.which("createdb") or pg / "createdb",
                    "-h",
                    work,
                    "-U",
                    "hiring_test",
                    "hiring_stories",
                ]
            )
            if args.pytest:
                run(
                    [
                        shutil.which("createdb") or pg / "createdb",
                        "-h",
                        work,
                        "-U",
                        "hiring_test",
                        "hiring_test",
                    ]
                )
                run([sys.executable, "-m", "pytest", "-q", *args.pytest], env=env)
                return
            # Exercise the real migration over an existing prior term and an empty Spring.
            run(
                [sys.executable, "-m", "backend.test.hiring_stories.seed", "baseline"],
                env=env,
            )
            run(
                [sys.executable, "-m", "backend.test.hiring_stories.seed", "terms"],
                env=env,
            )
            run(
                [sys.executable, "-m", "backend.test.hiring_stories.seed", "actors"],
                env=env,
            )
            run([sys.executable, "-m", "alembic", "stamp", "head"], env=env)
            run([sys.executable, "-m", "alembic", "downgrade", "b27e20261108"], env=env)
            run([sys.executable, "-m", "alembic", "upgrade", "head"], env=env)
            run(
                [sys.executable, "-m", "backend.test.hiring_stories.seed", "verify"],
                env=env,
            )
            env["HIRING_STORY_RESTORE"] = story_fixture(work, pg, env)
            build = args.build.resolve() if args.build else work / "dist/browser"
            if not args.build:
                subprocess.run(
                    [
                        str(ROOT / "frontend/node_modules/.bin/ng"),
                        "build",
                        "--configuration",
                        "development",
                        "--output-path",
                        str(build.parent),
                    ],
                    cwd=ROOT / "frontend",
                    check=True,
                )
            assert (build / "index.html").is_file(), build
            # Serve real API routes and browser assets at one local origin.
            with socket.socket() as sock:
                sock.bind(("127.0.0.1", 0))
                port = sock.getsockname()[1]
            clock = work / "clock"
            clock.write_text("2026-12-07T15:00:00+00:00")
            env.update(
                HOST=f"127.0.0.1:{port}",
                HIRING_STORY_CLOCK=str(clock),
                HIRING_STORY_BUILD=str(build),
            )
            with (work / "server.log").open("w") as log:
                server = subprocess.Popen(
                    [
                        sys.executable,
                        "-m",
                        "uvicorn",
                        "backend.test.hiring_stories.server:app",
                        "--host",
                        "127.0.0.1",
                        "--port",
                        str(port),
                    ],
                    cwd=ROOT,
                    env=env,
                    stdout=log,
                    stderr=subprocess.STDOUT,
                )
                try:
                    origin = f"http://127.0.0.1:{port}"
                    for _ in range(200):
                        if server.poll() is not None:
                            raise RuntimeError(
                                (work / "server.log").read_text()[-4000:]
                            )
                        try:
                            with urlopen(origin, timeout=1):
                                break
                        except OSError:
                            time.sleep(0.1)
                    run(
                        [
                            "node",
                            "--test",
                            *(
                                ["--test-name-pattern", args.match]
                                if args.match
                                else []
                            ),
                            "frontend/e2e/hiring.stories.mjs",
                        ],
                        env={
                            **env,
                            "HIRING_STORY_ORIGIN": origin,
                            "HIRING_STORY_WORK": str(work),
                            "HIRING_STORY_FILTER": args.match or "",
                            "HIRING_USER_GUIDES": "1" if args.guides else "",
                            "HIRING_STORY_PYTHON": sys.executable,
                            "HIRING_STORY_OUTPUT": ""
                            if args.no_pdfs
                            else str(output.resolve()),
                        },
                    )
                finally:
                    server.terminate()
                    server.wait(timeout=15)
        finally:
            run([pg / "pg_ctl", "-D", work / "pg", "-m", "fast", "-w", "stop"])


if __name__ == "__main__":
    main()
