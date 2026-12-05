FROM python:3.12-slim

WORKDIR /app

RUN pip install --no-cache-dir livekit==1.3.0 "aiohttp>=3.11,<4"

COPY backend/app/room_sfu.py backend/app/room_sfu_control.py backend/app/room_sfu_ingress.py /app/app/
COPY services/voice-smoke/smoke.py /app/smoke.py

COPY services/voice-smoke/guard_smoke.py /app/guard_smoke.py

ENV PYTHONUNBUFFERED=1

CMD ["python", "-u", "smoke.py"]
