#!/bin/sh
# Scarica l'ultima versione dell'app, lasciando il file .env
cd "$(dirname "$0")" || exit 1
git fetch --depth 1 origin local-bundle && git reset --hard FETCH_HEAD
