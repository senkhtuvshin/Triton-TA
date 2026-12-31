# Triton TA backend for hosting (e.g. Render's free web service).
# Build from the backend/ folder. Settings (keys, URLs) come from the host's
# environment variables, never from files in the image.
FROM python:3.10-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    FASTEMBED_CACHE_PATH=/app/models_cache

WORKDIR /app

COPY requirements.txt .
RUN pip install -r requirements.txt

# Download the embedding model now, so a server waking up doesn't fetch it again
RUN python -c "from fastembed import TextEmbedding; TextEmbedding('sentence-transformers/all-MiniLM-L6-v2')"

COPY . .

# Run as a normal user, not root
RUN useradd --create-home app && chown -R app /app
USER app

# Hosts tell the app which port to use through $PORT (Render uses 10000 by default)
CMD ["sh", "-c", "uvicorn main:app --host 0.0.0.0 --port ${PORT:-10000}"]
