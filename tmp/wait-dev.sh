#!/bin/bash
set -e
for i in $(seq 1 30); do
  if curl -s -o /dev/null -w "%{http_code}" http://127.0.0.1:5173/ 2>/dev/null | grep -q 200; then
    echo "dev server up after ${i}x"
    exit 0
  fi
  sleep 1
done
echo "dev server not ready"
exit 1
