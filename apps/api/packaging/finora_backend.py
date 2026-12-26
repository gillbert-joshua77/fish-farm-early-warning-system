"""Frozen entry point for the FINORA demo API backend.

The desktop app launches this program instead of ``python -m uvicorn`` when it
runs as a packaged application. It embeds the existing FastAPI app unchanged:
the import of ``app.main`` performs the same startup sequence as the development
Uvicorn launch, including the demo stream, health components and shutdown hooks.

Only a loopback listener is allowed. The host is validated here so a bad command
line cannot expose the API on a network interface.
"""

from __future__ import annotations

import argparse
import multiprocessing
import sys

DEFAULT_HOST = "127.0.0.1"
DEFAULT_PORT = 8000
ALLOWED_HOSTS = frozenset({"127.0.0.1", "localhost", "::1"})
EXIT_BAD_HOST = 2


def parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        prog="finora-backend",
        description="FINORA bundled demo API (simulated data only).",
    )
    parser.add_argument("--host", default=DEFAULT_HOST, help="Loopback bind host.")
    parser.add_argument("--port", type=int, default=DEFAULT_PORT, help="Bind port.")
    parser.add_argument(
        "--workers",
        type=int,
        default=1,
        help="Worker count. The packaged backend supports exactly one worker.",
    )
    return parser.parse_args(argv)


def main(argv: list[str] | None = None) -> int:
    # Required for frozen programs that may spawn helper processes.
    multiprocessing.freeze_support()
    args = parse_args(argv)

    if args.host not in ALLOWED_HOSTS:
        print(
            f"finora-backend: refusing non-loopback host {args.host!r}",
            file=sys.stderr,
        )
        return EXIT_BAD_HOST
    if args.workers != 1:
        print("finora-backend: exactly one worker is required", file=sys.stderr)
        return EXIT_BAD_HOST
    if not 1 <= args.port <= 65535:
        print(f"finora-backend: invalid port {args.port!r}", file=sys.stderr)
        return EXIT_BAD_HOST

    import uvicorn

    from app.main import app

    uvicorn.run(
        app,
        host=args.host,
        port=args.port,
        workers=1,
        log_level="info",
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
