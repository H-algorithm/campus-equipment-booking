from __future__ import annotations

import json
import sys
from pathlib import Path

from app.main import create_app


def main() -> None:
    destination = Path(sys.argv[1]) if len(sys.argv) > 1 else Path("openapi.json")
    destination.parent.mkdir(parents=True, exist_ok=True)
    destination.write_text(
        json.dumps(create_app().openapi(), indent=2),
        encoding="utf-8",
    )
    print(f"Wrote OpenAPI schema to {destination}")


if __name__ == "__main__":
    main()
