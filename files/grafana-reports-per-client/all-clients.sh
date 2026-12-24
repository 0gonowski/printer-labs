#!/bin/sh
# Sends one report per line of clients.csv: client name,recipient
cd "$(dirname "$0")" || exit 1
bom=$(printf '\357\273\277') cr=$(printf '\r')    # what Windows adds to the start of a file and to each line
failed=0
while IFS=, read -r client to || [ -n "$client" ]; do
  client=${client#"$bom"}
  client=${client%"$cr"}
  to=${to%"$cr"}
  [ -n "$client" ] || continue
  ./grafana-report.sh "$to" "$client" </dev/null || { echo "Not sent: $client" >&2; failed=1; }
done < clients.csv
exit $failed
