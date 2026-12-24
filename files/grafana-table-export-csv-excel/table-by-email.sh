#!/bin/sh
# Saves the data of one panel for last month and e-mails it. Name the file .csv or .xlsx.
set -eu
cd "$(dirname "$0")"
GRAFANA_TOKEN=$(sed 's/.*Bearer //' grafana-auth)
export GRAFANA_TOKEN

file=tickets-$(date +%F).xlsx
python3 panel-to-csv.py http://localhost:3000 client-service "Tickets closed" "$file" \
  --from now-1M/M --to now-1M/M --zone Europe/London --var "client=Oakline Dental"
./send-file.sh office@oakline.example "Tickets closed last month" "$file"
rm "$file"
