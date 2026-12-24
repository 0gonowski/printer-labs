#!/usr/bin/env python3
"""Saves all the data of a Grafana panel as CSV or Excel. Python 3.9 or newer; .xlsx files also need openpyxl.

  export GRAFANA_TOKEN=glsa_...      # a service account token with the Viewer role
  python3 panel-to-csv.py http://localhost:3000 client-service "Tickets closed" tickets.csv \\
      --from now-1M/M --to now-1M/M --zone Europe/London --var "client=Oakline Dental"

The panel is given by its title or its number, the dashboard by the part after /d/ in its address.
"""
import argparse, csv, json, os, re, sys, urllib.error, urllib.request
from datetime import datetime, timezone
from zoneinfo import ZoneInfo

args = argparse.ArgumentParser(usage=__doc__)
for name in ("grafana", "dashboard", "panel", "file"):
    args.add_argument(name)
args.add_argument("--from", dest="start", default="now-1M/M")
args.add_argument("--to", dest="end", default="now-1M/M")
args.add_argument("--zone", default="UTC")
args.add_argument("--var", action="append", default=[], help="name=value")
args.add_argument("--separator", default=",", help='";" for Excel in much of Europe')
args.add_argument("--allow-empty", action="store_true", help="write a file even if there are no rows")
args = args.parse_args()


def call(path, body=None):
    request = urllib.request.Request(
        args.grafana.rstrip("/") + path, data=json.dumps(body).encode() if body else None,
        headers={"Authorization": "Bearer " + os.environ["GRAFANA_TOKEN"], "Content-Type": "application/json"})
    try:
        with urllib.request.urlopen(request, timeout=120) as answer:
            return json.load(answer)
    except urllib.error.HTTPError as error:
        sys.exit(f"{path}: {error.code} {error.read().decode(errors='replace')[:300]}")


def panels(items):
    for item in items:
        yield item
        yield from panels(item.get("panels") or [])     # a collapsed row keeps its panels inside


dashboard = call("/api/dashboards/uid/" + args.dashboard)["dashboard"]
panel = next((p for p in panels(dashboard.get("panels") or [])
              if args.panel in (p.get("title"), str(p.get("id")))), None)
if not panel:
    sys.exit(f"No panel {args.panel!r} in {dashboard['title']!r}")

# Variables: the values saved with the dashboard, then those given with --var. Several values become a|b,
# which is right in a Prometheus =~ filter; an SQL query needs its own list in --var.
values = {}
for variable in dashboard.get("templating", {}).get("list", []):
    value = (variable.get("current") or {}).get("value", "")
    if value in ("$__all", ["$__all"]):
        value = variable.get("allValue") or [o["value"] for o in variable.get("options", []) if o["value"] != "$__all"] or ".*"
    values[variable["name"]] = "|".join(map(str, value)) if isinstance(value, list) else str(value)
values.update(pair.split("=", 1) for pair in args.var)


def insert(match):
    name = match[1] or match[2] or match[3]
    if values.get(name) == "":
        sys.exit(f"The dashboard was saved without a value of {name}: add --var {name}=...")
    return values.get(name, match[0])                   # $__range and the like are filled in by Grafana


def fill(value):
    if isinstance(value, str):
        return re.sub(r"\$\{(\w+)(?::\w+)?\}|\$(\w+)|\[\[(\w+)\]\]", insert, value)
    if isinstance(value, list):
        return [fill(v) for v in value]
    return {k: fill(v) for k, v in value.items()} if isinstance(value, dict) else value


# A graph gets one row an hour, unless the panel has a "Min interval" of its own such as 1d or 5m.
step = re.fullmatch(r">?(\d+)([smhdw])", panel.get("interval") or "1h")
step = int(step[1]) * {"s": 1, "m": 60, "h": 3600, "d": 86400, "w": 604800}[step[2]] * 1000 if step else 3600000
queries = [fill({"datasource": panel.get("datasource"), "intervalMs": step, "maxDataPoints": 5000, **target})
           for target in panel.get("targets", []) if not target.get("hide")]
answer = call("/api/ds/query", {"from": args.start, "to": args.end, "queries": queries})

zone = ZoneInfo(args.zone)
columns, rows = ["Query"] if len(answer["results"]) > 1 else [], []
for query, result in answer["results"].items():
    if result.get("error"):
        sys.exit(f"Query {query}: {result['error']}")
    for frame in result.get("frames", []):
        fields = frame["schema"]["fields"]
        for field in fields:
            columns += [name for name in [*(field.get("labels") or {}), field["name"]] if name not in columns]
        for cells in zip(*frame["data"]["values"]):
            row = {"Query": query}
            for field, cell in zip(fields, cells):
                row.update(field.get("labels") or {})
                if field["type"] == "time" and cell is not None:
                    cell = datetime.fromtimestamp(cell / 1000, timezone.utc).astimezone(zone).replace(tzinfo=None, microsecond=0)
                row[field["name"]] = cell
            rows.append(row)
if not rows and not args.allow_empty:
    sys.exit(f"No rows from {args.panel!r}, so no file. Check --var, --from and --to, "
             "or add --allow-empty if the table may be empty.")


def as_text(cell):
    """Excel would run a text such as =1+1 in a CSV file as a formula; with an apostrophe in front it stays a text."""
    risky = isinstance(cell, str) and cell[:1] in ("=", "+", "-", "@") and not re.fullmatch(r"-[\d.,]*", cell)
    return "'" + cell if risky else cell


table = [columns] + [[row.get(name) for name in columns] for row in rows]
if args.file.endswith(".xlsx"):
    from openpyxl import Workbook
    book = Workbook()
    for line in table:
        book.active.append(line)
    for line in book.active.iter_rows():
        for cell in line:
            if cell.data_type == "f":                   # a text that begins with = is no formula here
                cell.data_type = "s"
    book.save(args.file)
else:
    with open(args.file, "w", newline="", encoding="utf-8-sig") as out:     # with the mark Excel needs to read accents
        csv.writer(out, delimiter=args.separator).writerows([as_text(cell) for cell in line] for line in table)
print(f"{len(rows)} rows, {len(columns)} columns: {args.file}")
