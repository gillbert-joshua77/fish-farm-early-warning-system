"""Bounded request-body guard for evidence attachment uploads.

The guard rejects an excessive Content-Length before body parsing and bounds
streamed bodies before they are fully accumulated. It uses only the ASGI
interface and the existing framework. The decoded attachment limit stays in
the store.
"""

from __future__ import annotations

import contextlib
import json
from typing import Any

from app.evidence.store import MAX_ATTACHMENT_BYTES

# Base64 expansion for the decoded limit plus room for filenames and JSON keys.
BASE64_OVERHEAD_BYTES = 128 * 1024
MAX_ATTACHMENT_REQUEST_BYTES = (
    ((MAX_ATTACHMENT_BYTES + 2) // 3) * 4 + BASE64_OVERHEAD_BYTES
)


class _RequestBodyTooLarge(Exception):
    pass


def _is_attachment_upload(scope: dict[str, Any]) -> bool:
    path = scope.get("path") or ""
    return (
        scope.get("method") == "POST"
        and path.startswith("/api/v1/evidence/records/")
        and path.endswith("/attachments")
        and path.count("/") == 6
    )


def _content_length(scope: dict[str, Any]) -> int | None:
    for raw_name, raw_value in scope.get("headers", []):
        if raw_name.lower() == b"content-length":
            try:
                value = int(raw_value.decode("ascii"))
            except (UnicodeDecodeError, ValueError):
                return None
            return value if value >= 0 else None
    return None


async def _send_too_large(send: Any, limit: int) -> None:
    body = json.dumps(
        {
            "detail": (
                f"Attachment request exceeds the maximum size of {limit} bytes."
            )
        }
    ).encode("utf-8")
    headers = [
        (b"content-type", b"application/json"),
        (b"content-length", str(len(body)).encode("ascii")),
    ]
    await send(
        {"type": "http.response.start", "status": 413, "headers": headers}
    )
    await send({"type": "http.response.body", "body": body})


class AttachmentUploadBodyLimitMiddleware:
    """Reject oversized attachment upload bodies before full accumulation."""

    def __init__(self, app: Any) -> None:
        self.app = app

    async def __call__(self, scope: dict[str, Any], receive: Any, send: Any) -> None:
        if scope.get("type") != "http" or not _is_attachment_upload(scope):
            await self.app(scope, receive, send)
            return

        limit = MAX_ATTACHMENT_REQUEST_BYTES
        content_length = _content_length(scope)
        if content_length is not None and content_length > limit:
            await _send_too_large(send, limit)
            return

        received = 0
        response_started = False
        too_large = False

        async def limited_receive() -> Any:
            nonlocal received, too_large
            message = await receive()
            if message.get("type") == "http.request":
                body = message.get("body", b"")
                received += len(body)
                if received > limit:
                    too_large = True
                    raise _RequestBodyTooLarge
            return message

        async def controlled_send(message: dict[str, Any]) -> None:
            nonlocal response_started
            if too_large:
                # FastAPI may translate the receive failure into a 400 body
                # parsing response. Drop it and send the bounded 413 instead.
                return
            if message.get("type") == "http.response.start":
                response_started = True
            await send(message)

        with contextlib.suppress(_RequestBodyTooLarge):
            await self.app(scope, limited_receive, controlled_send)
        if too_large:
            if response_started:
                raise RuntimeError("Attachment body exceeded limit after response start")
            await _send_too_large(send, limit)
