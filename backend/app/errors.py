"""Error responses in the shape the frontend reads: {"detail": {"code", "message", ...}}."""

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException as StarletteHTTPException


class ApiError(Exception):
    def __init__(self, status: int, code: str, message: str | None = None, **extra):
        self.status = status
        self.code = code
        self.message = message or code.replace("_", " ").capitalize() + "."
        self.extra = extra


def not_found(what: str = "resource") -> ApiError:
    return ApiError(404, "not_found", f"The {what} does not exist or is not available to you.")


def forbidden(message: str = "Your project role does not allow this action.") -> ApiError:
    return ApiError(403, "forbidden", message)


def install_error_handlers(app: FastAPI) -> None:
    @app.exception_handler(ApiError)
    async def _api_error(_: Request, exc: ApiError):
        return JSONResponse(
            status_code=exc.status,
            content={"detail": {"code": exc.code, "message": exc.message, **exc.extra}},
        )

    @app.exception_handler(RequestValidationError)
    async def _validation(_: Request, exc: RequestValidationError):
        errors = [
            {"loc": list(err.get("loc", [])), "msg": err.get("msg", ""), "type": err.get("type")}
            for err in exc.errors()
        ]
        code = "password_policy" if any(e["type"] == "password_policy" for e in errors) else "validation"
        return JSONResponse(
            status_code=422,
            content={"detail": {"code": code, "message": "Check the highlighted fields.", "errors": errors}},
        )

    @app.exception_handler(StarletteHTTPException)
    async def _http(_: Request, exc: StarletteHTTPException):
        code = {401: "unauthorized", 403: "forbidden", 404: "not_found", 405: "method_not_allowed"}.get(
            exc.status_code, "error"
        )
        return JSONResponse(
            status_code=exc.status_code,
            content={"detail": {"code": code, "message": str(exc.detail)}},
            headers=getattr(exc, "headers", None),
        )
