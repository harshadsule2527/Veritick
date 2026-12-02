#!/usr/bin/env sh
# Daily backup of the TradeVisor database (orders, audit trail, kill switch).
# Run from the repo directory on the server, e.g. cron:  15 2 * * * cd /opt/tradevisor-ai && ./deploy/backup.sh
set -eu
BACKUP_DIR="${BACKUP_DIR:-/var/backups/tradevisor}"
KEEP_DAYS="${KEEP_DAYS:-30}"
mkdir -p "$BACKUP_DIR"
# The app writes the file atomically (temp file + rename), so a plain copy is consistent.
docker compose cp app:/app/data/tradevisor.sqlite "$BACKUP_DIR/tradevisor-$(date +%F-%H%M).sqlite"
find "$BACKUP_DIR" -name 'tradevisor-*.sqlite' -mtime +"$KEEP_DAYS" -delete
echo "Backup written to $BACKUP_DIR"
