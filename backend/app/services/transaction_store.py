import json
import sqlite3
from contextlib import closing
from datetime import datetime, timezone
from pathlib import Path


DATABASE_PATH = Path(__file__).resolve().parents[2] / "data" / "transactions.sqlite3"


def store_transactions(items: list[dict], database_path: Path = DATABASE_PATH) -> int:
    rows = []
    fetched_at = datetime.now(timezone.utc).isoformat()
    for item in items:
        if item.get("dataType") != "actual_transaction" or item.get("isCurrentListing"):
            continue
        rows.append(
            (
                str(item.get("id", "")),
                str(item.get("legalDongCode", "")),
                str(item.get("dealDate", "")),
                str(item.get("dealType", "")),
                str(item.get("name", "")),
                str(item.get("dong") or item.get("region", "")),
                str(item.get("jibun", "")),
                float(item.get("priceMan") or 0),
                float(item.get("area") or 0),
                int(item.get("floor") or 0),
                int(item.get("buildYear") or 0),
                int(bool(item.get("cancelled"))),
                str(item.get("source", "")),
                json.dumps(item.get("original", {}), ensure_ascii=False),
                fetched_at,
            )
        )

    if not rows:
        return 0

    database_path.parent.mkdir(parents=True, exist_ok=True)
    with closing(sqlite3.connect(database_path)) as connection:
        with connection:
            connection.execute(
                """
                CREATE TABLE IF NOT EXISTS transactions (
                    transaction_id TEXT PRIMARY KEY,
                    lawd_cd TEXT NOT NULL,
                    deal_date TEXT NOT NULL,
                    deal_type TEXT NOT NULL,
                    apartment_name TEXT NOT NULL,
                    dong TEXT NOT NULL,
                    jibun TEXT NOT NULL,
                    price_man REAL NOT NULL,
                    area_sqm REAL NOT NULL,
                    floor INTEGER NOT NULL,
                    build_year INTEGER NOT NULL,
                    cancelled INTEGER NOT NULL,
                    source TEXT NOT NULL,
                    original_json TEXT NOT NULL,
                    fetched_at TEXT NOT NULL
                )
                """
            )
            connection.executemany(
                """
                INSERT INTO transactions (
                    transaction_id, lawd_cd, deal_date, deal_type, apartment_name,
                    dong, jibun, price_man, area_sqm, floor, build_year, cancelled,
                    source, original_json, fetched_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(transaction_id) DO UPDATE SET
                    lawd_cd = excluded.lawd_cd,
                    deal_date = excluded.deal_date,
                    deal_type = excluded.deal_type,
                    apartment_name = excluded.apartment_name,
                    dong = excluded.dong,
                    jibun = excluded.jibun,
                    price_man = excluded.price_man,
                    area_sqm = excluded.area_sqm,
                    floor = excluded.floor,
                    build_year = excluded.build_year,
                    cancelled = excluded.cancelled,
                    source = excluded.source,
                    original_json = excluded.original_json,
                    fetched_at = excluded.fetched_at
                """,
                rows,
            )
    return len(rows)


def load_training_transactions(
    lawd_cd: str,
    database_path: Path = DATABASE_PATH,
) -> list[dict]:
    if not database_path.exists():
        return []

    with closing(sqlite3.connect(database_path)) as connection:
        connection.row_factory = sqlite3.Row
        rows = connection.execute(
            """
            SELECT transaction_id, lawd_cd, deal_date, apartment_name, dong,
                   price_man, area_sqm, floor, build_year, source
            FROM transactions
            WHERE lawd_cd = ?
              AND deal_type = '매매'
              AND cancelled = 0
              AND source = '국토교통부 실거래가 공개시스템'
            ORDER BY deal_date ASC, transaction_id ASC
            """,
            (lawd_cd,),
        ).fetchall()
    return [dict(row) for row in rows]
