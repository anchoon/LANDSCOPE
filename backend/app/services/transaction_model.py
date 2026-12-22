import math
import statistics
from datetime import datetime
from pathlib import Path

from app.services.transaction_store import DATABASE_PATH, load_training_transactions


MINIMUM_SAMPLE_COUNT = 200
MINIMUM_EVALUATION_COUNT = 40
MODEL_DIRECTORY = Path(__file__).resolve().parents[2] / "models"


class InsufficientTransactionData(ValueError):
    pass


def _validated_rows(rows: list[dict], lawd_cd: str) -> list[dict]:
    validated = []
    seen_ids = set()
    for row in rows:
        if row.get("lawd_cd") != lawd_cd:
            continue
        if row.get("source") != "국토교통부 실거래가 공개시스템":
            continue
        try:
            deal_date = datetime.strptime(row["deal_date"], "%Y-%m-%d")
            price_man = float(row["price_man"])
            area_sqm = float(row["area_sqm"])
            floor = int(row["floor"])
            build_year = int(row["build_year"])
        except (KeyError, TypeError, ValueError):
            continue
        if not all(math.isfinite(value) for value in (price_man, area_sqm)):
            continue
        if price_man <= 0 or area_sqm <= 0 or build_year < 1900:
            continue
        if build_year > deal_date.year:
            continue
        transaction_id = row.get("transaction_id")
        if not transaction_id or transaction_id in seen_ids:
            continue
        seen_ids.add(transaction_id)
        validated.append(
            {
                **row,
                "deal_date": deal_date,
                "price_man": price_man,
                "area_sqm": area_sqm,
                "floor": floor,
                "build_year": build_year,
                "dong": str(row.get("dong") or "정보 없음"),
            }
        )
    return sorted(validated, key=lambda row: (row["deal_date"], row["transaction_id"]))


def _feature_row(row: dict, dong_categories: list[str]) -> list[float]:
    age = max(0, row["deal_date"].year - row["build_year"])
    month_angle = 2 * math.pi * (row["deal_date"].month - 1) / 12
    numeric = [
        math.log(row["area_sqm"]),
        float(row["floor"]),
        float(age),
        math.sin(month_angle),
        math.cos(month_angle),
    ]
    return numeric + [float(row["dong"] == dong) for dong in dong_categories]


def _create_network(nn, input_count: int):
    return nn.Sequential(
        nn.Linear(input_count, 24),
        nn.ReLU(),
        nn.Linear(24, 12),
        nn.ReLU(),
        nn.Linear(12, 1),
    )


def train_transaction_model(
    lawd_cd: str,
    database_path: Path = DATABASE_PATH,
    model_path: Path | None = None,
) -> dict:
    if not lawd_cd.isdigit() or len(lawd_cd) != 5:
        raise ValueError("법정동 코드는 숫자 5자리여야 합니다.")

    rows = _validated_rows(load_training_transactions(lawd_cd, database_path), lawd_cd)
    if len(rows) < MINIMUM_SAMPLE_COUNT:
        raise InsufficientTransactionData(
            f"학습 가능한 실제 매매 자료가 {len(rows)}건입니다. "
            f"최소 {MINIMUM_SAMPLE_COUNT}건이 쌓인 뒤 다시 실행해 주세요."
        )

    try:
        import torch
        from torch import nn
    except ImportError as error:
        raise RuntimeError(
            "PyTorch가 설치되지 않았습니다. backend/requirements-ml.txt를 설치해 주세요."
        ) from error

    evaluation_count = max(MINIMUM_EVALUATION_COUNT, math.ceil(len(rows) * 0.2))
    training_rows = rows[:-evaluation_count]
    evaluation_rows = rows[-evaluation_count:]
    if len(training_rows) < MINIMUM_SAMPLE_COUNT - MINIMUM_EVALUATION_COUNT:
        raise InsufficientTransactionData(
            "시간 순서 검증에 필요한 학습·평가 거래 수가 부족합니다."
        )

    dong_categories = sorted({row["dong"] for row in training_rows})
    raw_training_features = [_feature_row(row, dong_categories) for row in training_rows]
    numeric_feature_count = 5
    feature_means = [
        statistics.fmean(row[index] for row in raw_training_features)
        for index in range(numeric_feature_count)
    ]
    feature_scales = [
        statistics.pstdev(row[index] for row in raw_training_features) or 1.0
        for index in range(numeric_feature_count)
    ]

    def encode(row: dict) -> list[float]:
        values = _feature_row(row, dong_categories)
        return [
            (values[index] - feature_means[index]) / feature_scales[index]
            if index < numeric_feature_count
            else values[index]
            for index in range(len(values))
        ]

    training_features = [encode(row) for row in training_rows]
    evaluation_features = [encode(row) for row in evaluation_rows]
    training_targets = [
        math.log(row["price_man"] / row["area_sqm"]) for row in training_rows
    ]
    evaluation_targets = [
        math.log(row["price_man"] / row["area_sqm"]) for row in evaluation_rows
    ]

    torch.manual_seed(42)
    torch.set_num_threads(1)
    model = _create_network(nn, len(training_features[0]))
    optimizer = torch.optim.Adam(model.parameters(), lr=0.01)
    loss_function = nn.SmoothL1Loss()
    inputs = torch.tensor(training_features, dtype=torch.float32)
    targets = torch.tensor(training_targets, dtype=torch.float32).reshape(-1, 1)

    model.train()
    for _ in range(150):
        optimizer.zero_grad()
        loss = loss_function(model(inputs), targets)
        loss.backward()
        optimizer.step()

    model.eval()
    with torch.no_grad():
        predictions = model(
            torch.tensor(evaluation_features, dtype=torch.float32)
        ).reshape(-1).tolist()
    absolute_relative_errors = [
        abs(math.exp(predicted - actual) - 1) * 100
        for predicted, actual in zip(predictions, evaluation_targets)
    ]
    mean_absolute_relative_error = statistics.fmean(absolute_relative_errors)

    output_path = model_path or MODEL_DIRECTORY / f"transaction-price-{lawd_cd}.pt"
    output_path.parent.mkdir(parents=True, exist_ok=True)
    torch.save(
        {
            "version": 1,
            "lawd_cd": lawd_cd,
            "source": "국토교통부 실거래가 공개시스템",
            "sample_count": len(rows),
            "training_count": len(training_rows),
            "evaluation_count": len(evaluation_rows),
            "mean_absolute_relative_error_percent": mean_absolute_relative_error,
            "numeric_feature_means": feature_means,
            "numeric_feature_scales": feature_scales,
            "dong_categories": dong_categories,
            "training_transaction_ids": [
                row["transaction_id"] for row in training_rows
            ],
            "state_dict": model.state_dict(),
        },
        output_path,
    )
    return {
        "lawdCd": lawd_cd,
        "sampleCount": len(rows),
        "trainingCount": len(training_rows),
        "evaluationCount": len(evaluation_rows),
        "meanAbsoluteRelativeErrorPercent": mean_absolute_relative_error,
        "source": "국토교통부 실거래가 공개시스템",
        "modelPath": str(output_path),
        "warning": "상대가격 참고용이며 현재 매물 가격이나 저평가·투자 가치를 뜻하지 않습니다.",
    }


def score_relative_prices(
    items: list[dict],
    lawd_cd: str,
    model_path: Path | None = None,
) -> dict:
    model_path = model_path or MODEL_DIRECTORY / f"transaction-price-{lawd_cd}.pt"
    if not model_path.exists():
        return {
            "available": False,
            "reason": "해당 지역의 PyTorch 모델이 아직 학습되지 않았습니다.",
            "items": [],
        }

    try:
        import torch
        from torch import nn
    except ImportError as error:
        raise RuntimeError(
            "학습된 모델을 사용하려면 PyTorch를 설치해 주세요."
        ) from error

    artifact = torch.load(model_path, map_location="cpu", weights_only=True)
    if not isinstance(artifact, dict) or artifact.get("lawd_cd") != lawd_cd:
        raise RuntimeError("저장된 상대가격 모델의 지역 코드가 올바르지 않습니다.")

    dong_categories = artifact.get("dong_categories")
    means = artifact.get("numeric_feature_means")
    scales = artifact.get("numeric_feature_scales")
    if not isinstance(dong_categories, list) or not isinstance(means, list) or not isinstance(scales, list):
        raise RuntimeError("저장된 상대가격 모델의 전처리 정보가 손상되었습니다.")

    model = _create_network(nn, 5 + len(dong_categories))
    model.load_state_dict(artifact["state_dict"])
    model.eval()
    training_ids = set(artifact.get("training_transaction_ids", []))
    rows = []
    excluded_training_count = 0
    for item in items:
        if (
            item.get("dealType") != "매매"
            or item.get("cancelled")
            or item.get("isCurrentListing")
        ):
            continue
        row = {
            "transaction_id": str(item.get("id", "")),
            "lawd_cd": str(item.get("legalDongCode") or lawd_cd),
            "deal_date": item.get("dealDate"),
            "apartment_name": item.get("name", ""),
            "dong": item.get("dong") or item.get("region") or item.get("district"),
            "price_man": item.get("priceMan"),
            "area_sqm": item.get("area"),
            "floor": item.get("floor"),
            "build_year": item.get("buildYear"),
            "source": item.get("source"),
        }
        valid = _validated_rows([row], lawd_cd)
        if not valid:
            continue
        row = valid[0]
        if row["transaction_id"] in training_ids:
            excluded_training_count += 1
            continue
        feature_values = _feature_row(row, dong_categories)
        feature_values = [
            (feature_values[index] - means[index]) / scales[index]
            if index < 5
            else feature_values[index]
            for index in range(len(feature_values))
        ]
        with torch.no_grad():
            predicted_log_unit_price = model(
                torch.tensor([feature_values], dtype=torch.float32)
            ).item()
        expected_unit_price = math.exp(predicted_log_unit_price)
        actual_unit_price = row["price_man"] / row["area_sqm"]
        rows.append(
            {
                "transactionId": row["transaction_id"],
                "apartmentName": row["apartment_name"],
                "dong": row["dong"],
                "dealDate": row["deal_date"].date().isoformat(),
                "actualPriceMan": row["price_man"],
                "estimatedPriceMan": round(expected_unit_price * row["area_sqm"], 2),
                "deviationPercent": round(
                    (actual_unit_price / expected_unit_price - 1) * 100,
                    2,
                ),
                "areaSqm": row["area_sqm"],
                "source": row["source"],
                "isCurrentListing": False,
            }
        )

    rows.sort(key=lambda row: row["deviationPercent"])
    return {
        "available": True,
        "lawdCd": lawd_cd,
        "modelSampleCount": artifact.get("sample_count", 0),
        "evaluationErrorPercent": artifact.get(
            "mean_absolute_relative_error_percent"
        ),
        "excludedTrainingTransactionCount": excluded_training_count,
        "items": rows,
        "source": "국토교통부 실거래가 공개시스템",
        "warning": "모델 추정과의 통계적 편차일 뿐, 저평가·투자 가치 또는 현재 매물을 의미하지 않습니다.",
    }
