"""Domain exceptions and uniform HTTP error mapping."""

from fastapi import status


class RepoPilotError(Exception):
    """Base application exception."""

    status_code: int = status.HTTP_500_INTERNAL_SERVER_ERROR
    error_code: str = "internal_error"

    def __init__(self, message: str, *, status_code: int | None = None, error_code: str | None = None, details: dict | None = None):
        super().__init__(message)
        self.message = message
        if status_code is not None:
            self.status_code = status_code
        if error_code is not None:
            self.error_code = error_code
        self.details = details or {}


class ConfigurationError(RepoPilotError):
    """Raised when a required external service or secret is not configured."""

    status_code = status.HTTP_503_SERVICE_UNAVAILABLE
    error_code = "configuration_error"


class AuthenticationError(RepoPilotError):
    """Raised when credentials or JWT tokens are invalid or missing."""

    status_code = status.HTTP_401_UNAUTHORIZED
    error_code = "authentication_error"


class AuthorizationError(RepoPilotError):
    """Raised when a user lacks permission to access a resource."""

    status_code = status.HTTP_403_FORBIDDEN
    error_code = "authorization_error"


class NotFoundError(RepoPilotError):
    """Raised when a requested resource does not exist."""

    status_code = status.HTTP_404_NOT_FOUND
    error_code = "not_found"


class ValidationError(RepoPilotError):
    """Raised when user input violates domain or security constraints."""

    status_code = status.HTTP_400_BAD_REQUEST
    error_code = "validation_error"


class ConflictError(RepoPilotError):
    """Raised on duplicate or conflicting state transitions."""

    status_code = status.HTTP_409_CONFLICT
    error_code = "conflict"


class ExternalServiceError(RepoPilotError):
    """Raised when GitHub, Groq, Qdrant, or MongoDB returns an error."""

    status_code = status.HTTP_502_BAD_GATEWAY
    error_code = "external_service_error"


class RateLimitError(RepoPilotError):
    """Raised when request rate limits are exceeded."""

    status_code = status.HTTP_429_TOO_MANY_REQUESTS
    error_code = "rate_limit_exceeded"
