#!/bin/bash
set -e
PROJECT="/c/Users/User/Desktop/TechExpo 2027"
cd "$PROJECT"
npx tsx tmp/tsc-desktop-scenario-subset.ts
