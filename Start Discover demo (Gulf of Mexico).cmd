@echo off
rem ASCEND Discover - Gulf of Mexico operations demo.
rem Needs: Docker running (container gom-ops-postgres on port 5440) and "aws sso login --profile forge" for Ask Discover.
docker start gom-ops-postgres >nul 2>&1
cd /d "%~dp0gom"
set NODE_OPTIONS=--dns-result-order=ipv4first
start "" http://127.0.0.1:8720
node server.js
