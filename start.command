#!/bin/sh
# Serves the fly on this computer and opens it. Needs python3 (it comes with Apple's command line tools).
cd "$(dirname "$0")/web"
PORT=8797
(sleep 1; open "http://localhost:$PORT/") &
exec python3 -m http.server "$PORT" --bind 127.0.0.1
