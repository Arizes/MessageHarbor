# Deploy Laya separately

This directory builds an inference service using [Laya's native HTTP server](https://github.com/NandhaKishorM/laya) and the [English checkpoint](https://huggingface.co/convaiinnovations/laya). The service takes batches of text and returns decisions. It has no Discord integration. Keep the bot token on the computer running MessageHarbor.

## Run a container

Use a secret manager to inject the same randomly generated `LAYA_API_KEY` into both processes. Use at least 32 characters. Never put it in a Docker build argument, client bundle, commit or screenshot. The server refuses to start without a key.

From the repository root, with Docker installed and the key in your shell environment, run

```sh
docker build -t harbor-laya deploy/laya
docker run --rm -p 127.0.0.1:8000:8000 -e LAYA_API_KEY harbor-laya
```

The build fetches the model. At runtime the container starts with the model cache offline, listens on `PORT` (default 8000) and serves `GET /health` and authenticated `POST /v1/systemone/batch`. Wait for a healthy response before sending work. A health check proves reachability. Use a synthetic topic search to check inference.

## Host it

Choose a private container service or a GPU machine. For [Railway](https://docs.railway.com/builds/dockerfiles), set the service root to `/deploy/laya` so Railway sees this Dockerfile. Configure the runtime secret, set the [health check](https://docs.railway.com/deployments/healthchecks) path to `/health` and allow time for model loading. Use an HTTPS endpoint. Restrict access to your workspace, set a usage budget and disable request-body logging at the proxy. A leaked key lets others use your compute.

The default image uses CPU PyTorch. For an NVIDIA host, choose a compatible CUDA wheel index from [PyTorch](https://pytorch.org/get-started/locally/). Pass the index as the `TORCH_INDEX` build argument, allocate a GPU to the container and set `LAYA_DEVICE=cuda`. Check the actual compute device in the server logs before benchmarking. No GPU is required on the computer running MessageHarbor.

## Connect MessageHarbor

Set `LAYA_URL` to the base address, without the API path, and inject `LAYA_API_KEY` into the local Node server. For example, in PowerShell with the key already set

```powershell
$env:LAYA_URL = 'https://your-laya-host.example'
npm start
```

For a local container use `http://127.0.0.1:8000`. MessageHarbor rejects other plain HTTP addresses. Restart the app after changing hosts. Clear `LAYA_URL` and restart to return to local inference.

Check the displayed host before clicking **Search with Laya**. The Node service sends the topic and candidate text. It omits channel IDs, author fields, attachment fields and the Discord token. Message text can still contain names, links, secrets or personal information. Keyword search, **Find similar** and JSON export do not use this endpoint. For shared servers, follow their data handling rules.

This service hosts inference only. Keep MessageHarbor's single-user moderation server on loopback. It has no multi-user login or per-user Discord roles.
