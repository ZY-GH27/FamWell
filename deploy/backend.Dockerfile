ARG PYTHON_IMAGE=python:3.11-slim
FROM ${PYTHON_IMAGE} AS runtime
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 PIP_DISABLE_PIP_VERSION_CHECK=1
ENV PYTHONPATH=/workspace:/workspace/backend
WORKDIR /workspace/backend
COPY backend/requirements.lock ./requirements.lock
RUN for source in /etc/apt/sources.list /etc/apt/sources.list.d/*.list /etc/apt/sources.list.d/*.sources; do \
      if [ -f "$source" ]; then sed -i 's|http://deb.debian.org/|https://deb.debian.org/|g' "$source"; fi; \
    done && apt-get update && apt-get install -y --no-install-recommends fonts-wqy-zenhei && rm -rf /var/lib/apt/lists/*
RUN pip install --no-cache-dir -r requirements.lock
COPY backend/app ./app
COPY agent_tools/ocr /workspace/agent_tools/ocr
COPY agent_tools/device_sim /workspace/agent_tools/device_sim
COPY agent_tools/report_rules.py agent_tools/monitor_rules.py agent_tools/drug_normalize.py agent_tools/drug_screen.py /workspace/agent_tools/
COPY agent_tools/data /workspace/agent_tools/data
COPY agent_tools/rules /workspace/agent_tools/rules
COPY agentarts/knowledge/evidence.yaml /workspace/agentarts/knowledge/evidence.yaml
COPY backend/alembic.ini ./alembic.ini
COPY backend/alembic ./alembic
COPY docs/api/openapi.yaml /workspace/docs/api/openapi.yaml
USER 10001
EXPOSE 8000
CMD ["python", "-m", "app"]

FROM runtime AS development
COPY scripts/seed_demo.py /workspace/scripts/seed_demo.py
COPY docs/api/mock/*.json /workspace/docs/api/mock/

FROM runtime AS production
