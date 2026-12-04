FROM livekit/livekit-server:v1.13.11

USER root

RUN apk add --no-cache python3 socat \
    && command -v livekit-server

COPY bootstrap.py /opt/lidya/bootstrap.py

ENV PORT=7880
ENV PYTHONUNBUFFERED=1

EXPOSE 7880 7881

ENTRYPOINT ["python3","/opt/lidya/bootstrap.py"]
