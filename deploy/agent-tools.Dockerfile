ARG PYTHON_IMAGE=python:3.11-slim
FROM ${PYTHON_IMAGE}
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 PIP_DISABLE_PIP_VERSION_CHECK=1
WORKDIR /workspace
ARG INSTALL_PADDLE=false
COPY agent_tools/requirements.txt /tmp/requirements.txt
RUN if [ "$INSTALL_PADDLE" = true ]; then \
      for source in /etc/apt/sources.list /etc/apt/sources.list.d/*.list /etc/apt/sources.list.d/*.sources; do \
        if [ -f "$source" ]; then sed -i 's|http://deb.debian.org/|https://deb.debian.org/|g' "$source"; fi; \
      done && apt-get update && apt-get install -y --no-install-recommends libgl1 libglib2.0-0 libgomp1 && rm -rf /var/lib/apt/lists/* && \
      pip install --no-cache-dir -r /tmp/requirements.txt paddlepaddle==3.2.2 paddleocr==3.3.3; \
    else pip install --no-cache-dir -r /tmp/requirements.txt; fi
COPY agent_tools /workspace/agent_tools
USER 10001
EXPOSE 8100
CMD ["python", "-m", "uvicorn", "agent_tools.main:app", "--host", "0.0.0.0", "--port", "8100", "--no-access-log"]
