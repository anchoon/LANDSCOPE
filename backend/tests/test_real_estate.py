import importlib.util
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import AsyncMock, patch
from urllib.parse import parse_qs, urlparse

import httpx
from fastapi.testclient import TestClient

from app import main
from app.services import real_estate
from app.services import transaction_model, transaction_store


def build_xml(total_count, apartment_name):
    return f"""<?xml version="1.0" encoding="UTF-8"?>
<response>
  <header><resultCode>00</resultCode><resultMsg>NORMAL SERVICE.</resultMsg></header>
  <body>
    <items><item><aptNm>{apartment_name}</aptNm></item></items>
    <totalCount>{total_count}</totalCount>
  </body>
</response>"""


class RealEstateServiceTests(unittest.IsolatedAsyncioTestCase):
    async def test_molit_response_without_success_code_is_rejected(self):
        with self.assertRaises(RuntimeError):
            real_estate._parse_xml_response("<response><body><items /></body></response>")

    async def test_molit_pagination_fetches_every_reported_page(self):
        requested_pages = []

        class FakeAsyncClient:
            def __init__(self, timeout):
                self.timeout = timeout

            async def __aenter__(self):
                return self

            async def __aexit__(self, *_args):
                return None

            async def get(self, url):
                page = int(parse_qs(urlparse(url).query)["pageNo"][0])
                requested_pages.append(page)
                return httpx.Response(
                    200,
                    text=build_xml(1001, f"page-{page}"),
                    request=httpx.Request("GET", "https://example.test"),
                )

        with patch.object(real_estate.httpx, "AsyncClient", FakeAsyncClient):
            items = await real_estate._fetch_molit(
                real_estate.APT_TRADE_URL,
                "26350",
                "202611",
                "test-key",
            )

        self.assertEqual(requested_pages, [1, 2])
        self.assertEqual(len(items), 2)

    async def test_trade_mapping_preserves_source_fields_and_cancellation(self):
        source_row = {
            "aptNm": "테스트아파트",
            "umdNm": "우동",
            "jibun": "123",
            "dealAmount": "50,000",
            "dealYear": "2026",
            "dealMonth": "11",
            "dealDay": "8",
            "excluUseAr": "84.9",
            "floor": "12",
            "buildYear": "2010",
            "cdealType": "O",
            "cdealDay": "1210",
        }

        with patch.object(
            real_estate,
            "_fetch_molit",
            new=AsyncMock(return_value=[source_row]),
        ):
            items = await real_estate.fetch_apt_trade("26350", "202611", "test-key")

        self.assertEqual(len(items), 1)
        self.assertTrue(items[0]["cancelled"])
        self.assertEqual(items[0]["priceMan"], 50000)
        self.assertEqual(items[0]["original"], source_row)
        self.assertFalse(items[0]["isCurrentListing"])


class PropertiesRouteTests(unittest.TestCase):
    def setUp(self):
        self.client = TestClient(main.app)

    def test_properties_returns_source_and_fetch_timestamp(self):
        trade = {
            "id": "test-trade",
            "dealDate": "2026-11-08",
            "dealType": "매매",
            "priceMan": 50000,
            "dataType": "actual_transaction",
            "source": "국토교통부 실거래가 공개시스템",
        }
        rent = {
            "id": "test-rent",
            "dealDate": "2026-11-09",
            "dealType": "전세",
            "priceMan": 30000,
            "dataType": "actual_transaction",
            "source": "국토교통부 실거래가 공개시스템",
        }

        with (
            patch.object(main, "DATA_GO_KR_SERVICE_KEY", "test-key"),
            patch.object(main, "fetch_apt_trade", new=AsyncMock(return_value=[trade])),
            patch.object(main, "fetch_apt_rent", new=AsyncMock(return_value=[rent])),
            patch.object(main, "score_relative_prices", return_value={"available": False, "items": []}),
            patch.object(main, "store_transactions", return_value=2) as store,
        ):
            response = self.client.get(
                "/api/properties",
                params={"lawd_cd": "26350", "deal_ym": "202611", "deal_type": "all"},
            )

        self.assertEqual(response.status_code, 200)
        payload = response.json()
        self.assertTrue(payload["isLive"])
        self.assertFalse(payload["isCurrentListing"])
        self.assertEqual(payload["count"], 2)
        self.assertEqual(payload["source"], "국토교통부 실거래가 공개시스템")
        self.assertTrue(payload["fetchedAt"])
        self.assertEqual(payload["items"][0]["dealDate"], "2026-11-09")
        self.assertEqual(payload["trainingDataStore"]["processedCount"], 2)
        store.assert_called_once_with([rent, trade])

    def test_properties_reports_missing_key_as_unavailable(self):
        with patch.object(main, "DATA_GO_KR_SERVICE_KEY", ""):
            response = self.client.get(
                "/api/properties",
                params={"lawd_cd": "26350", "deal_ym": "202611"},
            )

        self.assertEqual(response.status_code, 503)
        self.assertIn("API 키가 설정되지 않았습니다", response.json()["detail"])

    def test_properties_does_not_store_or_mask_molit_forbidden_response(self):
        response_error = httpx.Response(
            403,
            request=httpx.Request("GET", "https://example.test"),
        )
        with (
            patch.object(main, "DATA_GO_KR_SERVICE_KEY", "test-key"),
            patch.object(
                main,
                "fetch_apt_trade",
                new=AsyncMock(
                    side_effect=httpx.HTTPStatusError(
                        "forbidden",
                        request=response_error.request,
                        response=response_error,
                    )
                ),
            ),
            patch.object(main, "store_transactions") as store,
        ):
            response = self.client.get(
                "/api/properties",
                params={
                    "lawd_cd": "26350",
                    "deal_ym": "202611",
                    "deal_type": "trade",
                },
            )

        self.assertEqual(response.status_code, 502)
        self.assertIn("HTTP 오류: 403", response.json()["detail"])
        store.assert_not_called()

    def test_properties_returns_live_trades_with_explicit_rent_warning(self):
        trade = {
            "id": "test-trade",
            "dealDate": "2026-11-09",
            "dealType": "매매",
            "priceMan": 30000,
            "dataType": "actual_transaction",
            "source": "국토교통부 실거래가 공개시스템",
        }
        response_error = httpx.Response(
            403,
            request=httpx.Request("GET", "https://example.test"),
        )
        with (
            patch.object(main, "DATA_GO_KR_SERVICE_KEY", "test-key"),
            patch.object(main, "fetch_apt_trade", new=AsyncMock(return_value=[trade])),
            patch.object(
                main,
                "fetch_apt_rent",
                new=AsyncMock(
                    side_effect=httpx.HTTPStatusError(
                        "forbidden",
                        request=response_error.request,
                        response=response_error,
                    )
                ),
            ),
            patch.object(main, "score_relative_prices", return_value={"available": False, "items": []}),
            patch.object(main, "store_transactions", return_value=1),
        ):
            response = self.client.get(
                "/api/properties",
                params={"lawd_cd": "26350", "deal_ym": "202611", "deal_type": "all"},
            )

        self.assertEqual(response.status_code, 200)
        payload = response.json()
        self.assertTrue(payload["isLive"])
        self.assertTrue(payload["partial"])
        self.assertEqual(payload["count"], 1)
        self.assertEqual(payload["warnings"], ["전월세 조회 실패 (HTTP 403)"])

    def test_region_trend_does_not_claim_static_values_are_live(self):
        response = self.client.get("/api/region-trend")

        self.assertEqual(response.status_code, 200)
        self.assertFalse(response.json()["isLive"])
        self.assertEqual(response.json()["items"], [])


class AssistantRouteTests(unittest.TestCase):
    def setUp(self):
        self.client = TestClient(main.app)

    def test_ai_route_supplies_conversation_location_and_real_transactions(self):
        captured = {}

        class FakeAsyncClient:
            def __init__(self, timeout):
                self.timeout = timeout

            async def __aenter__(self):
                return self

            async def __aexit__(self, *_args):
                return None

            async def post(self, url, json):
                captured["url"] = url
                captured["payload"] = json
                return httpx.Response(
                    200,
                    json={"message": {"content": "실거래와 주변 정보를 확인했습니다."}},
                    request=httpx.Request("POST", url),
                )

        with (
            patch.object(
                main,
                "build_assistant_context",
                new=AsyncMock(
                    return_value=(
                        "Open-Meteo 날씨: 맑음",
                        {"weather": {"ok": True, "source": "Open-Meteo"}},
                    )
                ),
            ) as build_context,
            patch.object(main.httpx, "AsyncClient", FakeAsyncClient),
        ):
            response = self.client.post(
                "/api/ai/ask",
                json={
                    "prompt": "근처 지하철과 거래를 알려줘",
                    "latitude": 35.1,
                    "longitude": 129.0,
                    "history": [{"role": "user", "content": "안녕하세요"}],
                    "transactions": [
                        {
                            "name": "실거래 단지",
                            "dealType": "매매",
                            "priceMan": 45000,
                            "dealDate": "2026-01-02",
                        }
                    ],
                },
            )

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["tools"]["weather"]["source"], "Open-Meteo")
        self.assertEqual(response.json()["answer"], "실거래와 주변 정보를 확인했습니다.")
        build_context.assert_awaited_once()
        self.assertEqual(build_context.await_args.args[1:3], (35.1, 129.0))
        messages = captured["payload"]["messages"]
        self.assertEqual([message["role"] for message in messages], [
            "system", "user", "user"
        ])
        self.assertIn("Open-Meteo 날씨", messages[0]["content"])
        self.assertEqual(messages[1]["content"], "안녕하세요")
        self.assertEqual(messages[2]["content"], "근처 지하철과 거래를 알려줘")

    def test_weather_route_reports_provider_failure_as_gateway_error(self):
        with patch.object(
            main,
            "fetch_current_weather",
            new=AsyncMock(side_effect=httpx.ConnectError("unavailable")),
        ):
            response = self.client.get(
                "/api/weather/current",
                params={"latitude": 35.1, "longitude": 129.0},
            )

        self.assertEqual(response.status_code, 502)
        self.assertIn("날씨 자료를 가져오지 못했습니다", response.json()["detail"])

    def test_ai_route_rejects_out_of_range_coordinates(self):
        response = self.client.post(
            "/api/ai/ask",
            json={"prompt": "오늘 날씨?", "latitude": 200, "longitude": 129},
        )

        self.assertEqual(response.status_code, 422)


class TransactionModelDataTests(unittest.TestCase):
    def test_store_deduplicates_and_training_load_excludes_cancelled_and_rent(self):
        with TemporaryDirectory() as temp_dir:
            database_path = Path(temp_dir) / "transactions.sqlite3"
            base_item = {
                "id": "sale-1",
                "legalDongCode": "26350",
                "dealDate": "2026-11-08",
                "dealType": "매매",
                "name": "실거래 단지",
                "dong": "우동",
                "priceMan": 50000,
                "area": 84.9,
                "floor": 12,
                "buildYear": 2010,
                "cancelled": False,
                "isCurrentListing": False,
                "dataType": "actual_transaction",
                "source": "국토교통부 실거래가 공개시스템",
                "original": {"aptNm": "실거래 단지"},
            }
            transaction_store.store_transactions(
                [
                    base_item,
                    {**base_item, "id": "cancelled", "cancelled": True},
                    {**base_item, "id": "rent", "dealType": "전세"},
                    {**base_item, "id": "listing", "isCurrentListing": True},
                    base_item,
                ],
                database_path,
            )

            rows = transaction_store.load_training_transactions("26350", database_path)

        self.assertEqual(len(rows), 1)
        self.assertEqual(rows[0]["transaction_id"], "sale-1")

    def test_training_refuses_to_fit_with_too_few_real_transactions(self):
        with TemporaryDirectory() as temp_dir:
            database_path = Path(temp_dir) / "transactions.sqlite3"
            transaction_store.store_transactions(
                [
                    {
                        "id": "sale-1",
                        "legalDongCode": "26350",
                        "dealDate": "2026-11-08",
                        "dealType": "매매",
                        "priceMan": 50000,
                        "area": 84.9,
                        "floor": 12,
                        "buildYear": 2010,
                        "dataType": "actual_transaction",
                        "source": "국토교통부 실거래가 공개시스템",
                    }
                ],
                database_path,
            )

            with self.assertRaisesRegex(
                transaction_model.InsufficientTransactionData,
                "최소 200건",
            ):
                transaction_model.train_transaction_model("26350", database_path)

    def test_scoring_is_explicitly_unavailable_before_model_training(self):
        with TemporaryDirectory() as temp_dir:
            result = transaction_model.score_relative_prices(
                [],
                "26350",
                Path(temp_dir) / "missing-model.pt",
            )

        self.assertFalse(result["available"])
        self.assertEqual(result["items"], [])

    @unittest.skipUnless(importlib.util.find_spec("torch"), "optional PyTorch dependency is not installed")
    def test_scoring_loads_model_artifact_and_only_scores_real_trade_shape(self):
        import torch
        from torch import nn

        with TemporaryDirectory() as temp_dir:
            model_path = Path(temp_dir) / "model.pt"
            model = transaction_model._create_network(nn, 6)
            for parameter in model.parameters():
                nn.init.zeros_(parameter)
            torch.save(
                {
                    "lawd_cd": "26350",
                    "sample_count": 200,
                    "mean_absolute_relative_error_percent": 8.0,
                    "numeric_feature_means": [0.0] * 5,
                    "numeric_feature_scales": [1.0] * 5,
                    "dong_categories": ["우동"],
                    "training_transaction_ids": [],
                    "state_dict": model.state_dict(),
                },
                model_path,
            )
            result = transaction_model.score_relative_prices(
                [
                    {
                        "id": "new-trade",
                        "legalDongCode": "26350",
                        "dealDate": "2026-11-08",
                        "dealType": "매매",
                        "name": "검증용 단지",
                        "dong": "우동",
                        "priceMan": 50000,
                        "area": 84.9,
                        "floor": 12,
                        "buildYear": 2010,
                        "cancelled": False,
                        "isCurrentListing": False,
                        "source": "국토교통부 실거래가 공개시스템",
                    }
                ],
                "26350",
                model_path,
            )

        self.assertTrue(result["available"])
        self.assertEqual(result["items"][0]["transactionId"], "new-trade")
        self.assertFalse(result["items"][0]["isCurrentListing"])
        self.assertEqual(result["evaluationErrorPercent"], 8.0)


class AnonymousChatRouteTests(unittest.TestCase):
    def setUp(self):
        self.client = TestClient(main.app)

    def test_anonymous_chat_broadcasts_between_connected_clients(self):
        with self.client.websocket_connect("/api/chat/ws") as first:
            first_welcome = first.receive_json()
            first_presence = first.receive_json()
            self.assertEqual(first_welcome["type"], "welcome")
            self.assertRegex(first_welcome["nickname"], r"^익명-\d{4}$")
            self.assertEqual(first_presence["activeUsers"], 1)

            with self.client.websocket_connect("/api/chat/ws") as second:
                second_welcome = second.receive_json()
                second_presence = second.receive_json()
                first_presence = first.receive_json()
                self.assertEqual(second_welcome["type"], "welcome")
                self.assertEqual(second_presence["activeUsers"], 2)
                self.assertEqual(first_presence["activeUsers"], 2)

                first.send_json({"type": "message", "content": "안녕하세요"})
                first_message = first.receive_json()
                second_message = second.receive_json()

                self.assertEqual(first_message["content"], "안녕하세요")
                self.assertEqual(second_message, first_message)
                self.assertEqual(first_message["nickname"], first_welcome["nickname"])

    def test_anonymous_chat_rejects_long_messages_and_rate_limits(self):
        with self.client.websocket_connect("/api/chat/ws") as websocket:
            websocket.receive_json()
            websocket.receive_json()
            websocket.send_json({"type": "message", "content": "x" * 501})
            self.assertEqual(websocket.receive_json()["type"], "error")

            for index in range(5):
                websocket.send_json(
                    {"type": "message", "content": f"message {index}"}
                )
                self.assertEqual(websocket.receive_json()["type"], "message")

            websocket.send_json({"type": "message", "content": "rate limited"})
            error = websocket.receive_json()
            self.assertEqual(error["type"], "error")
            self.assertIn("너무 잦습니다", error["message"])


if __name__ == "__main__":
    unittest.main()
