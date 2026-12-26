from fastapi import APIRouter

from app.api.v1 import alerts, evidence, forecast, health, live, water_quality, weather
from app.snapshot.adapter import router as snapshot_router

api_router = APIRouter()
api_router.include_router(health.router)
api_router.include_router(alerts.router)
api_router.include_router(water_quality.router)
api_router.include_router(live.router)
api_router.include_router(forecast.router)
api_router.include_router(weather.router)
api_router.include_router(snapshot_router)
api_router.include_router(evidence.router)
