#!/bin/sh
# Avvia MovieTheater sul telefono con Node al posto di Python
cd "$(dirname "$0")" || exit 1
exec node server.js
