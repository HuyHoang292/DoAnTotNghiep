FROM python:3.11-slim

# Thư viện hệ thống mà OpenCV cần
RUN apt-get update \
    && apt-get install -y --no-install-recommends libgl1 libglib2.0-0 \
    && rm -rf /var/lib/apt/lists/*

# Hugging Face Spaces chạy container bằng user có uid 1000
RUN useradd -m -u 1000 user
USER user
ENV HOME=/home/user \
    PATH=/home/user/.local/bin:$PATH \
    YOLO_CONFIG_DIR=/tmp/Ultralytics \
    PYTHONUNBUFFERED=1 \
    PORT=7860

WORKDIR /home/user/app

COPY --chown=user requirements.txt .
RUN pip install --no-cache-dir --user -r requirements.txt

# Code + thư mục models/ (chứa các file .pt)
COPY --chown=user . .

EXPOSE 7860
# Chỉ 1 worker: trạng thái giám sát camera được giữ trong bộ nhớ của tiến trình
CMD ["sh", "-c", "uvicorn main:app --host 0.0.0.0 --port ${PORT}"]
