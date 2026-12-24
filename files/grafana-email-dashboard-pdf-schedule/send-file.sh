#!/bin/sh
# E-mails files with curl, through your own mail server.
#   ./send-file.sh recipient@example.com "Subject" report.pdf [more files]
set -eu

SMTP=${SMTP:-smtp://smtp.example.com:587}
SENDER=${SENDER:-reports@example.com}

# smtp-login, beside this script, holds one line: machine smtp.example.com login reports@example.com password ...
login=$(dirname "$0")/smtp-login
to=$1
subject=$2
shift 2

for file do                                   # each file name becomes an attachment
  set -- "$@" -F "file=@$file;encoder=base64"
  shift
done
curl -fsS --ssl-reqd --netrc-file "$login" "$SMTP" --mail-from "$SENDER" --mail-rcpt "$to" \
  -H "From: $SENDER" -H "To: $to" -H "Date: $(date -R)" \
  -H "Subject: =?UTF-8?B?$(printf %s "$subject" | base64 | tr -d '\n')?=" \
  -F "=The report is attached.;type=text/plain" "$@"
