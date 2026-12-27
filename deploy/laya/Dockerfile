FROM python:3.12-slim
ARG TORCH_INDEX=https://download.pytorch.org/whl/cpu
ENV HF_HOME=/opt/models HF_HUB_DISABLE_TELEMETRY=1 PYTHONUNBUFFERED=1 \
    LAYA_HOST=0.0.0.0 LAYA_MODELS=english LAYA_DEFAULT_MODEL=english \
    LAYA_VEGA_DEFAULT=0 LAYA_THREADS=2
RUN pip install --no-cache-dir torch --index-url "${TORCH_INDEX}" \
    && pip install --no-cache-dir "laya[serve]==0.7.0" \
    && python -c "import laya; laya.Agent(device='cpu')" \
    && useradd --create-home --uid 10001 harbor && chown -R harbor /opt/models
ENV HF_HUB_OFFLINE=1
COPY serve.py /opt/serve.py
USER harbor
EXPOSE 8000
HEALTHCHECK --start-period=150s --interval=30s --timeout=5s CMD python -c "import os,urllib.request; urllib.request.urlopen('http://127.0.0.1:'+os.getenv('PORT','8000')+'/health',timeout=4)"
CMD ["python", "/opt/serve.py"]
