#!/bin/sh
set -eu
/opt/alwakeelo/venv/bin/python /opt/alwakeelo/build-public-url-map.py
/usr/bin/python3 /opt/alwakeelo/run_refine.py
