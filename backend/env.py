"""Load environment variables from a .env file or the process' environment."""

import os
import dotenv

__authors__ = ["Kris Jordan"]
__copyright__ = "Copyright 2023"
__license__ = "MIT"

# Load envirnment variables from .env file upon module start.
dotenv.load_dotenv(f"{os.path.dirname(__file__)}/.env", verbose=True)


def getenv(variable: str) -> str:
    """Get value of environment variable or raise an error if undefined.

    Unlike `os.getenv`, our application expects all environment variables it needs to be defined
    and we intentionally fast error out with a diagnostic message to avoid scenarios of running
    the application when expected environment variables are not set.
    """
    value = os.getenv(variable)
    if value is not None:
        return value
    else:
        raise NameError(f"Error: {variable} Environment Variable not Defined")


# OAuth is opt-in. Incomplete settings leave all issuer routes disabled.
HYDRA_ADMIN_URL = os.getenv("HYDRA_ADMIN_URL", "").rstrip("/")
HYDRA_ISSUER_URL = os.getenv("HYDRA_ISSUER_URL", "").rstrip("/")
HYDRA_ADMIN_TOKEN = os.getenv("HYDRA_ADMIN_TOKEN", "")
HYDRA_ADMIN_CA = os.getenv("HYDRA_ADMIN_CA", "")


def _oauth_issuer() -> str | None:
    """Allow an unprotected Admin API only inside the optional local stack."""
    if not HYDRA_ADMIN_URL or not HYDRA_ISSUER_URL:
        return None
    if (
        os.getenv("MODE") == "development"
        and HYDRA_ADMIN_URL == "http://hydra:4445"
        and HYDRA_ISSUER_URL == "http://localhost:4444"
        and not HYDRA_ADMIN_TOKEN
    ):
        return HYDRA_ISSUER_URL
    if (
        HYDRA_ADMIN_URL.startswith("https://")
        and HYDRA_ISSUER_URL.startswith("https://")
        and len(HYDRA_ADMIN_TOKEN) >= 32
        and HYDRA_ADMIN_CA
    ):
        return HYDRA_ISSUER_URL
    return None


OAUTH_ISSUER = _oauth_issuer()
