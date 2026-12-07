FROM python:3.11-slim

# Hugging Face Spaces runs containers as UID 1000
RUN useradd -m -u 1000 user

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    HOME=/home/user \
    PATH="/home/user/.local/bin:$PATH" \
    HF_HOME=/app/.cache/huggingface

WORKDIR /app

# Create writable directories for workspaces and model cache
RUN mkdir -p /app/workspaces /app/.cache/huggingface && \
    chown -R user:user /app

USER user

# Install CPU-only PyTorch BEFORE requirements.txt so pip skips CUDA wheels
COPY --chown=user:user requirements.txt .
RUN pip install --no-cache-dir --upgrade pip && \
    pip install --no-cache-dir torch --index-url https://download.pytorch.org/whl/cpu && \
    pip install --no-cache-dir -r requirements.txt

# Pre-cache the embedding model into the image so cold starts are fast
# (If app/rag_engine.py uses a different model, replace the ID below)
RUN python -c "from huggingface_hub import snapshot_download; snapshot_download('BAAI/bge-small-en-v1.5')"

# Copy only the backend source code
COPY --chown=user:user app ./app

EXPOSE 7860

CMD ["uvicorn", "app.server:app", "--host", "0.0.0.0", "--port", "7860"]