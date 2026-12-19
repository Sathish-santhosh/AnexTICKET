"""AnexTicket internal Python FastAPI data & AI service (Phase 1 scaffold).

Never owns ticket state or public customer APIs (ADR-004).
Planned workloads:
- Phase 2: Document intelligence OCR (Textract / Document AI)
- Phase 5: Heavy Excel/PDF report generation & nightly scorecard analytics
- Phase 6: AI issue triage, perceptual photo fraud signals, ETA/ranking models
"""

from datetime import UTC, datetime
from typing import Annotated, Any

from fastapi import Depends, FastAPI

from app.security import verify_service_jwt

app = FastAPI(
    title="AnexTicket Data & AI Service",
    version="0.1.0",
    docs_url=None,
    redoc_url=None,
    openapi_url="/internal/openapi.json",
)


@app.get("/health/live")
def health_live() -> dict[str, Any]:
    return {
        "status": "ok",
        "service": "anexticket-data-service",
        "timestamp": datetime.now(UTC).isoformat(),
    }


@app.get("/internal/capabilities")
def capabilities(
    claims: Annotated[dict[str, Any], Depends(verify_service_jwt)],
) -> dict[str, Any]:
    return {
        "service": "anexticket-data-service",
        "caller": claims.get("sub", "unknown"),
        "status": "scaffold_ready",
        "modules": [
            {"name": "docintel", "phase": 2, "enabled": False},
            {"name": "pincode_etl", "phase": 2, "enabled": False},
            {"name": "reports_export", "phase": 5, "enabled": False},
            {"name": "ai_issue_triage", "phase": 6, "enabled": False},
            {"name": "fraud_photo_signals", "phase": 6, "enabled": False},
        ],
    }
