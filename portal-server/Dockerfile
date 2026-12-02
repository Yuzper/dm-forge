FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PORTAL_DATA=/data

WORKDIR /srv
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY app ./app

# Fixed uid so the bind-mounted data folder can be chowned to match on the host.
RUN useradd --system --uid 10001 --no-create-home portal \
 && mkdir -p /data && chown portal:portal /data
USER portal

EXPOSE 8000 8001
