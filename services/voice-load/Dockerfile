FROM python:3.12-slim

WORKDIR /app

RUN pip install --no-cache-dir livekit==1.3.0

COPY worker.py /app/worker.py

ENV PYTHONUNBUFFERED=1

CMD ["python","worker.py"]
