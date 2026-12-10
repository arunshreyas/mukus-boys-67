#!/bin/sh
set -e

if [ -f data/centre-runtime/demo/central.env ]; then
  set -a
  . ./data/centre-runtime/demo/central.env
  set +a
fi

exec next dev "$@"
