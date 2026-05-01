#!/usr/bin/env bash
set -euo pipefail

npm run build
forge deploy -e production
forge install --upgrade -e production
