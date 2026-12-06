FROM livekit/livekit-server:v1.13.11

USER root

RUN apk add --no-cache python3 haproxy py3-aiohttp \
    && if [ -x /livekit-server ]; then \
         ln -sf /livekit-server /usr/local/bin/livekit-server; \
       else \
         command -v livekit-server; \
       fi

COPY bootstrap.py /opt/lidya/bootstrap.py
COPY ingress.py /opt/lidya/ingress.py

ENV PORT=7880
ENV PYTHONUNBUFFERED=1

EXPOSE 7880 7881

ENTRYPOINT ["python3","/opt/lidya/bootstrap.py"]
