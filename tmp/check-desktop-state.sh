#!/bin/bash
set -e
PROJECT="/c/Users/User/Desktop/TechExpo 2027"
cd "$PROJECT/apps/desktop"
echo "PWD: $(pwd)"
echo "---node---"
node --version
echo "---npm---"
npm --version
echo "---root listing---"
ls -la
echo "---node_modules head---"
ls node_modules 2>/dev/null | head -n 60 || echo "no node_modules"
echo "---electron/typescript/vite in package.json node_modules---"
ls node_modules/electron node_modules/typescript node_modules/vite node_modules/react node_modules/react-dom 2>/dev/null || echo "some missing"
