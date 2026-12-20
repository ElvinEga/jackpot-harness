"""Build the compact, goal-only season history used by Predictor V2."""
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / "data/processed/seasons"
OUTPUT = ROOT / "data/processed/predictor-history.json"


def main():
    rows = []
    for folder in sorted(p for p in SOURCE.iterdir() if p.is_dir()):
        for file in sorted(folder.glob("*.json")):
            if file.name == "index.json":
                continue
            for match in json.loads(file.read_text(encoding="utf-8")):
                if (match.get("result") in ("home", "draw", "away")
                        and isinstance(match.get("home_goals"), int)
                        and isinstance(match.get("away_goals"), int)):
                    rows.append([match["date"], match["home_team"], match["away_team"],
                                 match["league"], match["home_goals"], match["away_goals"]])
    rows.sort()
    OUTPUT.write_text(json.dumps(rows, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
    print(f"{len(rows)} fixtures written to {OUTPUT.relative_to(ROOT)}")


if __name__ == "__main__":
    main()
