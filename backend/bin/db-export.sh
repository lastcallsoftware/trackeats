#!/bin/bash
# Before using this script, make sure to export an auth token using:
#   export ACCESS_TOKEN="tokendata"
# A token can be obtained and exported automatically using:
#   source ./bin/test-login.sh


# Usage: ./bin/db-export.sh output.json [user_id]
# Reads BACKEND_BASE_URL from .env
set -a
[ -f .env ] && . .env
set +a


if [ -z "$BACKEND_BASE_URL" ]; then
	echo "BACKEND_BASE_URL is not set. Please set it in your .env file."
	exit 1
fi

if [ "$#" -lt 1 ] || [ "$#" -gt 2 ]; then
	echo "Usage: $0 output.json [user_id]" >&2
	exit 1
fi

query=()
if [ "$#" -eq 2 ]; then
	query=(--data-urlencode "user_id=$2")
fi

curl --fail --silent --show-error --get \
  -H "Authorization: Bearer $ACCESS_TOKEN" \
  "${query[@]}" \
  --output "$1" \
  "$BACKEND_BASE_URL/api/db/export"
