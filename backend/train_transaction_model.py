import argparse
import json

from app.services.transaction_model import train_transaction_model


def main():
    parser = argparse.ArgumentParser(
        description="Train a regional relative-price model from stored MOLIT transactions."
    )
    parser.add_argument(
        "--lawd-cd",
        required=True,
        help="5-digit legal-dong district code, for example 26350",
    )
    args = parser.parse_args()

    try:
        result = train_transaction_model(args.lawd_cd)
    except (RuntimeError, ValueError) as error:
        parser.error(str(error))
    print(json.dumps(result, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
