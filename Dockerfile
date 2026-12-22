# python:3.12.16-slim-bookworm, pinned by digest
FROM python@sha256:632b142d1919e68b62ff253ce73cec78dc0ea7ae7809f096f50e36311ac3d0b2 AS base
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 PIP_NO_CACHE_DIR=1 PIP_DISABLE_PIP_VERSION_CHECK=1
WORKDIR /app
COPY requirements.txt .
RUN pip install --require-hashes -r requirements.txt
COPY app.py core.py index.html get_token.py ./
COPY data ./data

FROM base AS test
COPY requirements-dev.txt evals.py ./
RUN pip install --require-hashes -r requirements-dev.txt
COPY tests ./tests
CMD ["python", "-m", "pytest", "-q", "-p", "no:cacheprovider"]

FROM base AS runtime
RUN useradd --create-home app && mkdir db && chown app db
USER app
ENV DB_PATH=/app/db/twiggy.db
HEALTHCHECK --interval=5s --timeout=3s --retries=12 CMD python -c "import os,urllib.request as u; u.urlopen('http://127.0.0.1:'+os.getenv('PORT','8000'))"
CMD ["sh", "-c", "exec uvicorn app:app --host 0.0.0.0 --port ${PORT:-8000} --workers 1"]
