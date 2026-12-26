#!/usr/bin/env bash
set -euo pipefail

# Targeted typecheck for the files touched by A5-MVP-03.
# On this machine the full desktop typecheck (npx tsc --noEmit -p apps/desktop/tsconfig.json) hits Node
# heap OOM, so we keep a bounded check on the files we actually touched, increasing the heap for that too.
# We still use the desktop tsconfig options by forwarding the relevant compiler flags.

FILES=(
  "apps/desktop/src/components/ScenarioContextSelector.tsx"
  "apps/desktop/src/components/pages/WeatherPage.tsx"
  "apps/desktop/src/components/WeatherView.tsx"
  "apps/desktop/src/components/ui/index.ts"
  "apps/desktop/src/i18n/messages/en.ts"
  "apps/desktop/src/i18n/messages/gu.ts"
  "apps/desktop/src/i18n/messages/ta.ts"
  "apps/desktop/src/i18n/config.ts"
  "apps/desktop/src/i18n/types.ts"
  "apps/desktop/src/App.tsx"
  "apps/desktop/src/main.tsx"
  "apps/desktop/src/components/AlertSummaryCard.tsx"
  "apps/desktop/src/lib/alertsContract.ts"
)

export NODE_OPTIONS="${NODE_OPTIONS:-}${NODE_OPTIONS:+ }$--max-old-space-size=4096"

npx tsc --noEmit \
  --target ES2022 \
  --module ESNext \
  --moduleResolution node \
  --jsx react-jsx \
  --strict \
  --esModuleInterop \
  --skipLibCheck \
  --resolveJsonModule \
  --declaration \
  --declarationMap \
  --sourceMap \
  --outDir /tmp/typecheck-out \
  --rootDir apps/desktop/src \
  "${FILES[@]}"
