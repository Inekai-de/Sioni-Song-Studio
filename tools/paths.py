from pathlib import Path
import os

SOURCE = Path(__file__).resolve().parents[1]
FRONTEND = SOURCE / "frontend"
ROOT = Path(os.environ.get("SIONI_BUILD_ROOT", SOURCE)).resolve()
