FROM postgres:16-alpine@sha256:e7642ac3e515e24afb33f63eb6a21f3326e4c0ae6110129f5ef206ee48502c93
# The official image pre-owns PGDATA and the socket directory as postgres.
# Never start as root, so the entrypoint has no privilege switch to perform.
RUN apk upgrade --no-cache && rm /usr/local/bin/su-exec /usr/local/bin/gosu
USER postgres
RUN test "$(id -u)" != 0 && test -w /var/run/postgresql && test -w "$PGDATA"
