#!/bin/sh
# Prints a Grafana dashboard to PDF through Grafana's image renderer and e-mails it. Needs only curl.
#   ./grafana-report.sh recipient@example.com                    the dashboard as it is saved
#   ./grafana-report.sh recipient@example.com "Oakline Dental"   with its variable "client" set to that value
set -eu

GRAFANA=${GRAFANA:-http://localhost:3000}
DASHBOARD=${DASHBOARD:-client-service}        # the part after /d/ in the dashboard's address
PERIOD=${PERIOD:-now-1M/M}                    # last month; now-1w/w is last week, now-1d/d is yesterday
ZONE=${ZONE:-Europe/London}                   # where the first day of the month begins

# grafana-auth, beside this script, holds one line: Authorization: Bearer glsa_...
here=$(dirname "$0")
auth=@$here/grafana-auth
to=$1
client=${2:-}
folder=$(mktemp -d)
trap 'rm -r "$folder"' EXIT
pdf=$folder/$DASHBOARD-$(date +%F).pdf

# Ask for the dashboard first: the renderer turns "Dashboard not found" into a PDF like any other page.
curl -fsS -H "$auth" -o "$folder/dashboard.json" "$GRAFANA/api/dashboards/uid/$DASHBOARD"

curl -fsS -G -H "$auth" -o "$pdf" --max-time 180 "$GRAFANA/render/d/$DASHBOARD" \
  --data-urlencode "from=$PERIOD" --data-urlencode "to=$PERIOD" --data-urlencode "timezone=$ZONE" \
  ${client:+--data-urlencode} ${client:+"var-client=$client"} \
  -d encoding=pdf -d pdf.format=A4 -d pdf.landscape=true -d pdf.printBackground=true \
  -d kiosk=1 -d hideLogo=1 -d theme=light -d refresh=1d -d timeout=150

if [ "$(head -c 4 "$pdf")" != %PDF ]; then
  echo "Grafana sent no PDF for $DASHBOARD $client" >&2
  exit 1
fi
"$here/send-file.sh" "$to" "Grafana report${client:+: $client}" "$pdf"
