"""Run the English Laya encoder locally. Each line carries one batch."""
import contextlib
import json
import os
import sys

os.environ["HF_HUB_DISABLE_TELEMETRY"] = "1"
os.environ["HF_HUB_DISABLE_XET"] = "1"
if "--prepare" not in sys.argv:
    os.environ["HF_HUB_OFFLINE"] = "1"

with contextlib.redirect_stdout(sys.stderr):
    import torch
    import laya

    torch.set_num_threads(min(4, os.cpu_count() or 1))
    model = laya.Agent()

if "--prepare" in sys.argv:
    print("Laya is ready for offline searches.")
    sys.exit(0)

for line in sys.stdin:
    try:
        data = json.loads(line)
        topic = data["topic"]
        schema = {"match": {
            "type": "choice",
            "instructions": "Does this message discuss the following topic? " + topic,
            "criteria": {"yes": topic, "no": "Other topic"},
        }}
        with contextlib.redirect_stdout(sys.stderr), torch.inference_mode():
            results = model.predict_batch(data["texts"], schema, batch_size=16)
        scores = [r["answers"]["match"]["probabilities"]["yes"] for r in results]
        print(json.dumps(scores, allow_nan=False), flush=True)
    except Exception:
        print("null", flush=True)
