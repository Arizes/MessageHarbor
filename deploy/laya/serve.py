"""Start Laya's authenticated batch API on the host's assigned port."""
import os

if len(os.environ.get("LAYA_API_KEY", "").strip()) < 32:
    raise SystemExit("Set LAYA_API_KEY to a random secret of at least 32 characters.")

os.environ["LAYA_PORT"] = os.environ.get("PORT", "8000")
os.environ.setdefault("LAYA_HOST", "127.0.0.1")
os.environ.setdefault("LAYA_MODELS", "english")
os.environ.setdefault("LAYA_DEFAULT_MODEL", "english")
os.environ.setdefault("LAYA_VEGA_DEFAULT", "0")
os.environ.setdefault("LAYA_THREADS", "2")
os.environ.setdefault("HF_HUB_DISABLE_TELEMETRY", "1")

from laya.serve import main

main()
