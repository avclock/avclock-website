#!/bin/bash
# ============================================================
# Set Up Dashboard.command -- connects avclockapp.com/analytics's
# "Everything at a Glance" to App Store Connect, Google Search Console,
# Google Analytics (the Chrome listing), and notyetcb.com's counts.
#
# Double-click it. It opens each page you need, waits while you click,
# then stores each key as a Cloudflare Worker secret with wrangler. Keys
# go from your files straight to Cloudflare: never into this repo, never
# into a chat. Run it again any time to change or add a key; press
# Return at any question to skip that part.
#
# Needs Node.js (nodejs.org) for wrangler, and python3 (built in).
# ============================================================
set -u
cd "$(dirname "$0")" || exit 1
B=$'\033[1m'; N=$'\033[0m'
step() { printf "\n${B}%s${N}\n" "$1"; }
pause() { read -r -p "   Press Return when that's done. " _; }
clean() { local p="$1"; p="${p%\"}"; p="${p#\"}"; p="${p%\'}"; p="${p#\'}"; printf %s "${p%% }" | sed 's/\\ / /g'; }

if ! command -v npx >/dev/null 2>&1; then
  echo "Node.js is needed for Cloudflare's wrangler. Install the LTS version from nodejs.org, then double-click this again."
  read -r -p "Press Return to close. " _; exit 1
fi
W="npx --yes wrangler@4"
put() { # put NAME VALUE WORKER
  if printf %s "$2" | $W secret put "$1" --name "$3" >/dev/null 2>&1; then echo "   Saved $1 on $3."
  else echo "   Couldn't save $1 on $3. Run: $W secret put $1 --name $3"; fi
}

step "1 of 4. Cloudflare"
if ! $W whoami 2>/dev/null | grep -qi "logged in"; then
  echo "   A browser window opens to sign in to Cloudflare. Allow access, then come back."
  $W login
fi
TOKEN=$(openssl rand -hex 32)
put FEED_TOKEN "$TOKEN" avclock-website
put FEED_TOKEN "$TOKEN" not-yet-website
echo "   notyetcb.com's visit counts are now shared with the dashboard."

step "2 of 4. App Store Connect (downloads, Premium purchases, proceeds)"
echo "   Opening Users and Access > Integrations > App Store Connect API."
echo "   Click + (Generate API Key). Name: Dashboard. Access: Sales. Then Download"
echo "   the key file (Apple lets you download it only once: keep it somewhere safe)."
open "https://appstoreconnect.apple.com/access/integrations/api"
read -r -p "   Issuer ID (shown above the keys list), or Return to skip: " ISSUER
if [ -n "$ISSUER" ]; then
  read -r -p "   Key ID (in the row for your new key): " KEYID
  read -r -p "   Drag the downloaded AuthKey_....p8 file here, then press Return: " P8
  P8=$(clean "$P8")
  echo "   Opening Payments and Financial Reports for your vendor number (top left, under your name)."
  open "https://appstoreconnect.apple.com/itc/payments_and_financial_reports"
  read -r -p "   Vendor number (8 digits): " VENDOR
  if [ -f "$P8" ] && [ -n "$KEYID" ] && [ -n "$VENDOR" ]; then
    put ASC_ISSUER_ID "$ISSUER" avclock-website
    put ASC_KEY_ID "$KEYID" avclock-website
    put ASC_VENDOR_NUMBER "$VENDOR" avclock-website
    put ASC_PRIVATE_KEY "$(cat "$P8")" avclock-website
  else
    echo "   Skipped: the key file wasn't found, or the Key ID or vendor number was empty."
  fi
fi

step "3 of 4. Google (Search Console, and the Chrome listing's visitors)"
echo "   One Google service account reads both. In the pages that open:"
echo "   a) Pick or create a project (any name), and click Enable on each API page."
open "https://console.cloud.google.com/apis/library/searchconsole.googleapis.com"
open "https://console.cloud.google.com/apis/library/analyticsdata.googleapis.com"
pause
echo "   b) Service accounts > Create service account. Name: dashboard. Skip the roles."
echo "      Open it > Keys > Add key > Create new key > JSON. A .json file downloads."
open "https://console.cloud.google.com/iam-admin/serviceaccounts"
read -r -p "   Drag that .json file here, then press Return (or Return to skip): " SAJ
SAJ=$(clean "$SAJ")
if [ -n "$SAJ" ] && [ -f "$SAJ" ]; then
  EMAIL=$(python3 -c 'import json,sys;print(json.load(open(sys.argv[1]))["client_email"])' "$SAJ" 2>/dev/null)
  if [ -n "$EMAIL" ]; then
    put GOOGLE_SA_JSON "$(cat "$SAJ")" avclock-website
    printf %s "$EMAIL" | pbcopy
    echo "   The service account's email is copied: $EMAIL"
    echo "   c) Add it as a user on both Search Console properties: Settings > Users and"
    echo "      permissions > Add user > paste > Restricted."
    open "https://search.google.com/search-console/users?resource_id=sc-domain%3Aavclockapp.com"
    open "https://search.google.com/search-console/users?resource_id=sc-domain%3Anotyetcb.com"
    pause
    echo "   d) Optional, for the Chrome listing's visitors: in Google Analytics, open the"
    echo "      property your Chrome Web Store listing reports to, Admin > Property access"
    echo "      management > + > paste the email > Viewer. Then copy the Property ID"
    echo "      (Admin > Property details, a number)."
    open "https://analytics.google.com/analytics/web/#/admin"
    read -r -p "   Property ID, or Return to skip: " GA4
    [ -n "$GA4" ] && put GA4_PROPERTY_ID "$GA4" avclock-website
  else
    echo "   That file isn't a service account key (no client_email). Skipped."
  fi
fi

step "4 of 4. First run"
echo "   Gathering everything now (about 30 seconds)..."
sleep 8
curl -sS -X POST "https://avclockapp.com/api/feed/refresh" -H "Authorization: Bearer $TOKEN" \
  | python3 -c 'import json,sys
try:
    d=json.load(sys.stdin)
except Exception:
    print("   The site did not answer yet. Wait a minute and open the dashboard: it refreshes itself every day."); sys.exit()
for k,v in d.get("status",{}).items(): print("   %-8s %s" % (k, v))'
echo
echo "   Opening the dashboard. Search Console can take a day to accept a new user;"
echo "   anything not connected shows what it still needs, at the bottom."
open "https://avclockapp.com/analytics"
read -r -p "Press Return to close. " _
