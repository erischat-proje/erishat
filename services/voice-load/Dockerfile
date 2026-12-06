FROM python:3.12-slim

WORKDIR /app

RUN pip install --no-cache-dir livekit==1.3.0

COPY worker.py auto.py capacity.py measurement.py /app/
COPY secure_client.py secure_cohort.py /app/

ENV PYTHONUNBUFFERED=1

CMD ["python","worker.py"]
