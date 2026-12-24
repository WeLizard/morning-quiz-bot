"""Admin: what the players of «Ночной город» say about a closed case (behind the admin auth middleware)."""
from typing import Annotated

from fastapi import APIRouter, Query, Request
from fastapi.responses import JSONResponse

from application.night_case_survey import answers_page


def make_night_survey_router():
    router = APIRouter()

    @router.get('/api/admin/night-surveys')
    async def list_surveys(request: Request, limit: Annotated[int, Query(ge=1, le=100)] = 30):
        async with request.app.state.admin_database.transaction() as session:
            return JSONResponse({'items': await answers_page(session, limit=limit)}, headers={'Cache-Control': 'private, no-store'})

    return router
