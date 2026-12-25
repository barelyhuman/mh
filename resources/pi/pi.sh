#!/bin/sh
# pi-acp takes a command but no arguments, so this adds Plan Flow's gate.
# The app runs adapters with Electron as Node; pi's own commands must not inherit that.
unset ELECTRON_RUN_AS_NODE
pi=$(command -v pi || echo "$HOME/.local/bin/pi")
if [ ! -x "$pi" ]; then
  echo "pi is not installed. Install it with: npm install -g @earendil-works/pi-coding-agent" >&2
  exit 127
fi
# PLANFLOW_PI_ARGS: extra pi flags, split on spaces. Evals use it to pick a model.
# shellcheck disable=SC2086
exec "$pi" -e "$(dirname "$0")/gate.ts" ${PLANFLOW_PI_ARGS:-} "$@"
