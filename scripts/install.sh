#!/bin/sh
# Install Chipmunk with Docker Compose.
#
#   curl -fsSL https://raw.githubusercontent.com/3355859875/chipmunk/main/scripts/install.sh | sh
#
# Read it first; it only does what is written here:
#   1. checks that Docker and Docker Compose v2 are installed (it installs neither);
#   2. creates $CHIPMUNK_DIR (default ~/chipmunk) with docker-compose.yml and .env;
#   3. starts the container and prints the first-run setup code.
# Re-running it upgrades: it pulls the image again and keeps the data volume.
#
# Settings (environment variables):
#   CHIPMUNK_DIR      where to put the files        (default: ~/chipmunk)
#   CHIPMUNK_VERSION  image tag, e.g. 0.2.0          (default: latest)
#   CHIPMUNK_IMAGE    image name, e.g. a mirror      (default: ghcr.io/3355859875/chipmunk)
#   CHIPMUNK_PORT     port on this machine           (default: 4517)
#   CHIPMUNK_REF      git ref to fetch files from    (default: main)
set -eu

DIR="${CHIPMUNK_DIR:-$HOME/chipmunk}"
REF="${CHIPMUNK_REF:-main}"
RAW="https://raw.githubusercontent.com/3355859875/chipmunk/$REF"
PORT="${CHIPMUNK_PORT:-4517}"

say() { printf '%s\n' "$*"; }
die() { printf 'chipmunk install: %s\n' "$*" >&2; exit 1; }

command -v docker >/dev/null 2>&1 || die "Docker is not installed. See https://docs.docker.com/engine/install/"
docker compose version >/dev/null 2>&1 || die "Docker Compose v2 is missing (the 'docker compose' command)."
docker info >/dev/null 2>&1 || die "Cannot talk to the Docker daemon. Is it running, and may this user use it?"
command -v curl >/dev/null 2>&1 || die "curl is needed."

mkdir -p "$DIR"
cd "$DIR"

# TLS is verified (no -k): a download that cannot be verified stops here.
say "Fetching docker-compose.yml ($REF) into $DIR"
curl -fsSL "$RAW/docker-compose.yml" -o docker-compose.yml.new
mv docker-compose.yml.new docker-compose.yml

if [ ! -f .env ]; then
  {
    say "# Chipmunk settings; see https://github.com/3355859875/chipmunk/blob/main/docs/operations.md"
    say "CHIPMUNK_PORT=$PORT"
    [ -n "${CHIPMUNK_VERSION:-}" ] && say "CHIPMUNK_VERSION=$CHIPMUNK_VERSION"
    [ -n "${CHIPMUNK_IMAGE:-}" ] && say "CHIPMUNK_IMAGE=$CHIPMUNK_IMAGE"
    say "# The address people and the CLI use, e.g. http://192.168.1.20:$PORT"
    say "# CHIPMUNK_PUBLIC_URL="
  } > .env
  say "Wrote $DIR/.env"
else
  say "Keeping your $DIR/.env"
fi

docker compose pull
docker compose up -d

say "Waiting for Chipmunk to answer on port $PORT…"
i=0
until curl -fs "http://127.0.0.1:$PORT/api/health" >/dev/null 2>&1; do
  i=$((i + 1))
  [ "$i" -ge 60 ] && die "It did not come up within a minute. Look at: cd $DIR && docker compose logs"
  sleep 1
done

say ""
say "Chipmunk is running: http://<this machine>:$PORT"
CODE=""
if curl -fs "http://127.0.0.1:$PORT/api/setup" | grep -q '"needsSetup":true'; then
  CODE=$(docker compose logs chipmunk 2>/dev/null | sed -n 's/.*"setupCode":"\([A-Z]*\)".*/\1/p' | tail -n 1)
fi
if [ -n "$CODE" ]; then
  say "First run: open http://<this machine>:$PORT/setup and enter the setup code  $CODE"
fi
say "Files: $DIR   Logs: docker compose logs -f   Stop: docker compose down"
