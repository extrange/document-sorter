# syntax=docker/dockerfile:1.7
ARG NODE_VERSION=24-bookworm-slim
ARG PYTHON_VERSION=3.12-slim-bookworm

FROM node:${NODE_VERSION} AS frontend
WORKDIR /src/frontend
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci
COPY frontend/ ./
RUN npm run build

FROM python:${PYTHON_VERSION} AS runtime

ARG PADDLE_VARIANT=cpu
ARG PADDLE_VERSION=3.2.2

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1 \
    PYTHONPATH=/app/backend \
    DOCSORTER_DATA_DIR=/data \
    DOCSORTER_FRONTEND_DIST=/app/frontend/dist \
    PADDLE_PDX_DISABLE_MODEL_SOURCE_CHECK=True \
    PADDLE_PDX_CACHE_HOME=/data/paddlex

RUN apt-get update \
    && apt-get install -y --no-install-recommends \
        ghostscript \
        fonts-dejavu-core \
        fonts-noto-cjk \
        fontconfig \
        libgl1 \
        libglib2.0-0 \
        libgomp1 \
        libstdc++6 \
    && rm -rf /var/lib/apt/lists/*

COPY --from=ghcr.io/astral-sh/uv:0.13.7 /uv /uvx /usr/local/bin/

WORKDIR /tmp/build
COPY backend/pyproject.toml backend/uv.lock ./
RUN uv export --frozen --no-dev --no-hashes --format requirements-txt -o requirements.txt \
    && grep -v '^paddlepaddle==' requirements.txt > requirements-runtime.txt \
    && uv pip install --system --no-cache -r requirements-runtime.txt

RUN if [ "${PADDLE_VARIANT}" = "gpu" ]; then \
        uv pip install --system --no-cache \
            --default-index https://pypi.org/simple \
            --index https://www.paddlepaddle.org.cn/packages/stable/cu126/ \
            --index-strategy unsafe-best-match \
            "paddlepaddle-gpu==${PADDLE_VERSION}" \
            nvidia-cuda-runtime-cu12==12.6.77 \
            nvidia-cuda-nvrtc-cu12==12.6.77 \
            nvidia-cublas-cu12==12.6.4.1 \
            nvidia-cudnn-cu12==9.5.1.17 \
            nvidia-cufft-cu12==11.3.0.4 \
            nvidia-curand-cu12==10.3.7.77 \
            nvidia-cusolver-cu12==11.7.1.2 \
            nvidia-cusparse-cu12==12.5.4.2 \
            nvidia-nvjitlink-cu12==12.6.85 \
            "numpy==2.3.5" \
        && for lib in /usr/local/lib/python3.12/site-packages/nvidia/*/lib; do \
            echo "${lib}"; \
        done > /etc/ld.so.conf.d/nvidia.conf \
        && ldconfig; \
    else \
        uv pip install --system --no-cache "paddlepaddle==${PADDLE_VERSION}" "numpy==2.3.5"; \
    fi

WORKDIR /app
COPY backend/app ./backend/app
COPY backend/scripts ./backend/scripts
COPY --from=frontend /src/frontend/dist ./frontend/dist

RUN useradd --uid 1000 --create-home --shell /usr/sbin/nologin app \
    && mkdir -p /data \
    && chown -R app:app /app /data

USER app
EXPOSE 8000

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
    CMD python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8000/api/health', timeout=3)"

CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000"]
