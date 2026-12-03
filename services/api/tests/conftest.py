import sys
import asyncio
import pytest
import pytest_asyncio
from httpx import AsyncClient, ASGITransport

if sys.platform == "win32":
    asyncio.set_event_loop_policy(asyncio.WindowsSelectorEventLoopPolicy())

from src.main import app
from src.core.security import create_access_token


@pytest_asyncio.fixture
async def client():
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://testserver") as ac:
        yield ac


@pytest.fixture
def admin_token():
    return create_access_token(data={"sub": "usr-admin-000", "role": "admin"})


@pytest.fixture
def candidate1_token():
    return create_access_token(data={"sub": "usr-candidate-001", "role": "primary_user"})


@pytest.fixture
def caretaker1_token():
    return create_access_token(data={"sub": "usr-caretaker-001", "role": "caregiver"})


@pytest.fixture
def caretaker2_token():
    return create_access_token(data={"sub": "usr-caretaker-002", "role": "caregiver"})


@pytest.fixture
def admin_headers(admin_token):
    return {"Authorization": f"Bearer {admin_token}"}


@pytest.fixture
def candidate1_headers(candidate1_token):
    return {"Authorization": f"Bearer {candidate1_token}"}


@pytest.fixture
def caretaker1_headers(caretaker1_token):
    return {"Authorization": f"Bearer {caretaker1_token}"}


@pytest.fixture
def caretaker2_headers(caretaker2_token):
    return {"Authorization": f"Bearer {caretaker2_token}"}
