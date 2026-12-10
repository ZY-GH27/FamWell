#!/usr/bin/env bash
set -euo pipefail
cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.."
if [[ -z ${PYTHON:-} ]]; then
  if [[ -x backend/.venv/bin/python ]]; then
    PYTHON=backend/.venv/bin/python
  elif [[ -x backend/.venv/Scripts/python.exe ]]; then
    PYTHON=backend/.venv/Scripts/python.exe
  else
    PYTHON=python3
  fi
fi
"$PYTHON" -m pytest backend/tests "$@"
"$PYTHON" scripts/generate-mocks.py --check
