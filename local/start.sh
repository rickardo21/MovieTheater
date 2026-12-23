#!/bin/sh
# Avvia MovieTheater sul telefono
cd "$(dirname "$0")" || exit 1
exec python3 server.py
