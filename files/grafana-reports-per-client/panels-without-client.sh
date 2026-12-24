#!/bin/sh
# Lists the panels whose queries do not mention the variable "client", so that they show the same to everybody.
#   ./panels-without-client.sh client-service
cd "$(dirname "$0")" || exit 1
dashboard=$(curl -fsS -H @grafana-auth "${GRAFANA:-http://localhost:3000}/api/dashboards/uid/$1") || exit 1
printf %s "$dashboard" | python3 -c '
import json, re, sys
def panels(items):
    for item in items:
        yield item
        yield from panels(item.get("panels") or [])
for panel in panels(json.load(sys.stdin)["dashboard"]["panels"]):
    if panel.get("targets") and not re.search(r"\$\{?client\b|\[\[client\b", json.dumps(panel["targets"])):
        print(panel.get("title") or "(no title)")'
