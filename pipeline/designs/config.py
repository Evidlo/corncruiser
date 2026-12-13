"""Places and names that the design scripts share. Environment variables override them."""
import os
import time
from pathlib import Path

SIM = Path(os.environ.get("SIM", Path(__file__).resolve().parents[2]))   # the game's folder; another checkout works too
DATA = Path(os.environ.get("CHAMBANA_DATA", "/large/resources/facades_uc"))  # photos, scans, results
LIDAR = Path("/large/resources/lidar_uc_2019/points.npz")
PAGES = Path(os.environ.get("PAGES", "/srv/www/buildings"))   # the pages for looking at buildings and picking designs
DESIGNS = DATA / "designs"                   # what the model made: state, tries, logs, picks
COMMONS = DATA / "commons"                   # Wikimedia photos and what they show
MODEL = "qwen3.8-flash"
AGENT = {"User-Agent": "landmark-reference/0.1 (python-urllib)"}


def log(*args):
    print(time.strftime("%m-%d %H:%M:%S"), *args, flush=True)
