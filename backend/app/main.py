from pathlib import Path
import os
import threading
import webbrowser

from dotenv import load_dotenv
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel
import httpx

load_dotenv()


def env_str(key: str, default: str = "") -> str:
    return os.getenv(key, default).strip()


# 외부 서비스 키
DISCORD_TOKEN = env_str("DISCORD_TOKEN")
CHANNEL_ID = env_str("CHANNEL_ID")
EXCHANGE_API_KEY = env_str("EXCHANGE_API_KEY")
GOOGLE_CLOUD_API_KEY = env_str("GOOGLE_CLOUD_API_KEY")

# 공공데이터포털 공통 키 및 도메인별 키
DATA_GO_KR_SERVICE_KEY = env_str("DATA_GO_KR_SERVICE_KEY")
WEATHER_API_KEY = env_str("WEATHER_API_KEY") or DATA_GO_KR_SERVICE_KEY
MOLIT_API_KEY = env_str("MOLIT_API_KEY") or DATA_GO_KR_SERVICE_KEY
REAL_ESTATE_API_KEY = env_str("REAL_ESTATE_API_KEY") or DATA_GO_KR_SERVICE_KEY
ONBID_API_KEY = env_str("ONBID_API_KEY") or DATA_GO_KR_SERVICE_KEY
FINANCE_API_KEY = env_str("FINANCE_API_KEY") or DATA_GO_KR_SERVICE_KEY

# 로컬 Ollama 설정
OLLAMA_URL = env_str("OLLAMA_URL", "http://localhost:11434/api/chat")
OLLAMA_MODEL = env_str("OLLAMA_MODEL", "qwen2.5:7b")
OLLAMA_TIMEOUT = float(env_str("OLLAMA_TIMEOUT", "60.0"))

SYSTEM_PROMPT = (
    "당신은 LANDSCOPE의 범용 대화 및 부동산 분석 AI입니다. "
    "사용자의 질문 의도를 먼저 파악하고 자연스럽게 대화하세요. "
    "부동산과 공매 질문에는 전문적인 분석을 제공하세요. "
    "일반 상식, 날씨, IT, 경제 등 다른 분야 질문에도 "
    "불필요하게 앱의 기능을 설명하거나 질문을 거부하지 마세요. "
    "실시간 데이터가 필요한 경우 실제 조회하지 않았다면 "
    "조회한 것처럼 답변하지 마세요. "
    "확인되지 않은 부동산 가격과 매물 정보는 만들어내지 마세요."
)

# 개발용 샘플 데이터 (추후 실제 API/일회성 계산 결과로 교체)
SAMPLE_PROPERTIES = [
    {
        "id": "P-1",
        "name": "대연힐스테이트 84㎡",
        "region": "부산광역시",
        "district": "남구 대연동",
        "type": "아파트",
        "dealType": "매매",
        "priceMan": 46500,
        "marketAvgMan": 51000,
        "subwayMin": 5,
        "builtYear": 2018,
        "lat": 35.1342,
        "lng": 129.0921,
    },
    {
        "id": "P-2",
        "name": "문현동 근린상가 68㎡ (온비드 공매)",
        "region": "부산광역시",
        "district": "남구 문현동",
        "type": "상가·업무용",
        "dealType": "공매",
        "priceMan": 28500,
        "marketAvgMan": 35000,
        "subwayMin": 4,
        "builtYear": 2012,
        "lat": 35.1388,
        "lng": 129.0685,
    },
    {
        "id": "P-3",
        "name": "용호동 다세대주택 59㎡ (온비드 공매)",
        "region": "부산광역시",
        "district": "남구 용호동",
        "type": "빌라·연립",
        "dealType": "공매",
        "priceMan": 16200,
        "marketAvgMan": 19500,
        "subwayMin": 12,
        "builtYear": 2015,
        "lat": 35.1225,
        "lng": 129.1180,
    },
    {
        "id": "P-4",
        "name": "해운대 센텀 오피스텔 48㎡",
        "region": "부산광역시",
        "district": "해운대구 우동",
        "type": "오피스텔",
        "dealType": "매매",
        "priceMan": 23800,
        "marketAvgMan": 25000,
        "subwayMin": 3,
        "builtYear": 2020,
        "lat": 35.1695,
        "lng": 129.1312,
    },
]

SAMPLE_REGION_TREND = [
    {"name": "해운대", "count": 42},
    {"name": "수영", "count": 31},
    {"name": "남구", "count": 23},
    {"name": "동래", "count": 36},
]

app = FastAPI(
    title="LANDSCOPE API",
    description="부동산 통합 플랫폼 백엔드",
    version="1.0.0",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


class AiAskRequest(BaseModel):
    prompt: str


@app.get("/api/health")
def health_check():
    return {
        "status": "ok",
        "service": "LANDSCOPE",
        "keysConfigured": {
            "dataGoKr": bool(DATA_GO_KR_SERVICE_KEY),
            "discord": bool(DISCORD_TOKEN and CHANNEL_ID),
        },
    }


@app.get("/api/properties")
def get_properties():
    return {"isLive": True, "items": SAMPLE_PROPERTIES}


@app.get("/api/region-trend")
def get_region_trend():
    return {"isLive": True, "items": SAMPLE_REGION_TREND}


@app.post("/api/ai/ask")
async def ask_local_ai(req: AiAskRequest):
    user_text = req.prompt.strip()
    if not user_text:
        return {"ok": False, "answer": "질문을 입력해 주세요."}

    payload = {
        "model": OLLAMA_MODEL,
        "stream": False,
        "messages": [
            {"role": "system", "content": SYSTEM_PROMPT},
            {"role": "user", "content": user_text},
        ],
    }

    try:
        async with httpx.AsyncClient(timeout=OLLAMA_TIMEOUT) as client:
            res = await client.post(OLLAMA_URL, json=payload)
            res.raise_for_status()
            data = res.json()
            answer = data.get("message", {}).get("content", "").strip()
            return {
                "ok": True,
                "model": OLLAMA_MODEL,
                "answer": answer or "응답이 비어 있습니다.",
            }
    except Exception as exc:
        return {
            "ok": False,
            "answer": f"Ollama 연결 실패: {exc}",
        }


# LANDSCOPE/backend/app/main.py 기준 -> 부모 두 단계 위가 LANDSCOPE/frontend
FRONTEND_DIR = Path(__file__).resolve().parents[2] / "frontend"
if FRONTEND_DIR.exists():
    app.mount("/", StaticFiles(directory=FRONTEND_DIR, html=True), name="frontend")


if __name__ == "__main__":
    import uvicorn

    threading.Timer(1.5, lambda: webbrowser.open("http://127.0.0.1:8000")).start()
    uvicorn.run(app, host="127.0.0.1", port=8000, reload=False)
