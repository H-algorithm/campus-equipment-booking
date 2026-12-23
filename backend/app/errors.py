from __future__ import annotations

from typing import Any

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException as StarletteHTTPException


class AppError(Exception):
    def __init__(
        self,
        status_code: int,
        title: str,
        detail: str,
        *,
        type_uri: str = "about:blank",
        errors: list[dict[str, Any]] | None = None,
        headers: dict[str, str] | None = None,
    ) -> None:
        super().__init__(detail)
        self.status_code = status_code
        self.title = title
        self.detail = detail
        self.type_uri = type_uri
        self.errors = errors
        self.headers = headers


def problem_payload(
    request: Request,
    status_code: int,
    title: str,
    detail: str,
    *,
    type_uri: str = "about:blank",
    errors: list[dict[str, Any]] | None = None,
) -> dict[str, Any]:
    payload: dict[str, Any] = {
        "type": type_uri,
        "title": title,
        "status": status_code,
        "detail": detail,
        "instance": request.url.path,
    }
    if errors:
        payload["errors"] = errors
    return payload


def problem_response(
    request: Request,
    status_code: int,
    title: str,
    detail: str,
    *,
    type_uri: str = "about:blank",
    errors: list[dict[str, Any]] | None = None,
    headers: dict[str, str] | None = None,
) -> JSONResponse:
    return JSONResponse(
        status_code=status_code,
        content=problem_payload(
            request,
            status_code,
            title,
            detail,
            type_uri=type_uri,
            errors=errors,
        ),
        media_type="application/problem+json",
        headers=headers,
    )


def install_exception_handlers(app: FastAPI) -> None:
    @app.exception_handler(AppError)
    async def handle_app_error(request: Request, exc: AppError) -> JSONResponse:
        return problem_response(
            request,
            exc.status_code,
            exc.title,
            exc.detail,
            type_uri=exc.type_uri,
            errors=exc.errors,
            headers=exc.headers,
        )

    @app.exception_handler(RequestValidationError)
    async def handle_validation_error(
        request: Request, exc: RequestValidationError
    ) -> JSONResponse:
        errors = [
            {
                "location": ".".join(str(part) for part in error["loc"]),
                "message": error["msg"],
                "type": error["type"],
            }
            for error in exc.errors()
        ]
        return problem_response(
            request,
            422,
            "Request validation failed",
            "One or more request fields are invalid.",
            type_uri="urn:campus-booking:problem:validation",
            errors=errors,
        )

    @app.exception_handler(StarletteHTTPException)
    async def handle_http_error(request: Request, exc: StarletteHTTPException) -> JSONResponse:
        title = {
            401: "Authentication required",
            403: "Forbidden",
            404: "Not found",
            405: "Method not allowed",
        }.get(exc.status_code, "Request failed")
        headers = dict(exc.headers) if exc.headers else None
        return problem_response(
            request,
            exc.status_code,
            title,
            str(exc.detail),
            headers=headers,
        )


def conflict(detail: str) -> AppError:
    return AppError(
        409,
        "State or time conflict",
        detail,
        type_uri="urn:campus-booking:problem:conflict",
    )


def forbidden(detail: str = "You do not have permission to perform this action.") -> AppError:
    return AppError(
        403,
        "Forbidden",
        detail,
        type_uri="urn:campus-booking:problem:forbidden",
    )


def unauthorized(detail: str = "Sign in to continue.") -> AppError:
    return AppError(
        401,
        "Authentication required",
        detail,
        type_uri="urn:campus-booking:problem:authentication",
    )


def not_found(resource: str) -> AppError:
    return AppError(
        404,
        "Not found",
        f"{resource} was not found.",
        type_uri="urn:campus-booking:problem:not-found",
    )


def invalid(detail: str, *, errors: list[dict[str, Any]] | None = None) -> AppError:
    return AppError(
        422,
        "Invalid request",
        detail,
        type_uri="urn:campus-booking:problem:validation",
        errors=errors,
    )


def too_many_requests(detail: str, *, retry_after_seconds: int) -> AppError:
    return AppError(
        429,
        "Too many requests",
        detail,
        type_uri="urn:campus-booking:problem:rate-limit",
        headers={"Retry-After": str(max(1, retry_after_seconds))},
    )


def service_unavailable(detail: str) -> AppError:
    return AppError(
        503,
        "Service unavailable",
        detail,
        type_uri="urn:campus-booking:problem:service-unavailable",
    )
