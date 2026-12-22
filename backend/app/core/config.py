
"""
집벤저스 공통 환경설정
환경변수, 프로젝트 경로, 외부 API 주소 관리
"""

import os
from pathlib import Path

from dotenv import load_dotenv


# =========================================================
# 1. 프로젝트 경로
# =========================================================

# 현재 파일: backend/app/core/config.py
APP_DIR = Path(__file__).resolve().parents[1]

# 기존 main.py와의 호환성을 위한 경로 별칭
BASE_DIR = APP_DIR

PROJECT_DIR = APP_DIR.parents[1]
# 프론트엔드 경로
FRONTEND_DIR = PROJECT_DIR / "frontend"

# 전국 법정동 코드 CSV
REGION_DATA_FILE = APP_DIR / "data" / "legal_dong_codes.csv"


# =========================================================
# 2. 환경변수 로드
# =========================================================

# 기존과 동일하게 backend/.env 사용
ENV_FILE = APP_DIR.parent / ".env"
load_dotenv(ENV_FILE)


def env_str(key: str, default: str = "") -> str:
    """환경변수를 문자열로 가져옵니다."""
    return os.getenv(key, default).strip()


# =========================================================
# 3. 국토교통부 API
# =========================================================

DATA_GO_KR_SERVICE_KEY = (
    env_str("MOLIT_API_KEY")
    or env_str("REAL_ESTATE_API_KEY")
    or env_str("DATA_GO_KR_SERVICE_KEY")
)

DATA_GO_KR_RENT_SERVICE_KEY = (
    env_str("MOLIT_RENT_API_KEY")
    or DATA_GO_KR_SERVICE_KEY
)

MOLIT_API_BASE = "https://apis.data.go.kr/1613000"

MOLIT_ENDPOINTS = {
    "apt_trade": (
        f"{MOLIT_API_BASE}/RTMSDataSvcAptTrade/"
        "getRTMSDataSvcAptTrade"
    ),
    "apt_rent": (
        f"{MOLIT_API_BASE}/RTMSDataSvcAptRent/"
        "getRTMSDataSvcAptRent"
    ),
}


# =========================================================
# 4. 외부 서비스 API 키
# =========================================================

GOOGLE_CLOUD_API_KEY = env_str("GOOGLE_CLOUD_API_KEY")

KAKAO_MAP_JS_KEY = env_str("KAKAO_MAP_JS_KEY")
KAKAO_REST_API_KEY = env_str("KAKAO_REST_API_KEY")

PIXABAY_API_KEY = env_str("PIXABAY_API_KEY")

DISCORD_TOKEN = env_str("DISCORD_TOKEN")
CHANNEL_ID = env_str("CHANNEL_ID")


# =========================================================
# 5. Ollama 설정
# =========================================================

OLLAMA_URL = env_str(
    "OLLAMA_URL",
    "http://127.0.0.1:11434/api/chat"
)

OLLAMA_MODEL = env_str("OLLAMA_MODEL", "qwen2.5:7b")

OLLAMA_TIMEOUT = float(
    env_str("OLLAMA_TIMEOUT", "120")
)


# =========================================================
# 6. Supabase 설정
# =========================================================

SUPABASE_URL = env_str("SUPABASE_URL")
SUPABASE_ANON_KEY = env_str("SUPABASE_ANON_KEY")
