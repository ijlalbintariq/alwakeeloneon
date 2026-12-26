#!/bin/bash
set -euo pipefail
umask 077
cd /opt/alwakeelo/legal-module-indexes
exec 9>/run/alwakeelo-legal-index.lock
flock -n 9 || exit 0
version=$({ sha256sum index.py run-index.sh export-verified-reports.mjs; /opt/alwakeelo/ps -qAt <<'SQL'
SELECT md5(concat_ws(':',
  (SELECT count(*) FROM oracle_delivery),
  (SELECT max(imported_at) FROM oracle_delivery),
  (SELECT count(*) FROM saved_report_imports r JOIN judgments j ON j.id=r.judgment_id WHERE j.is_active AND j.text_status='own'),
  (SELECT max(r.imported_at) FROM saved_report_imports r JOIN judgments j ON j.id=r.judgment_id WHERE j.is_active AND j.text_status='own'),
  (SELECT max(updated_at) FROM judgments WHERE is_active AND text_status='own'),
  (SELECT count(*) FROM desktop_metadata_repair_events)
));
SQL
} | sha256sum | cut -d' ' -f1)
if [[ -s refreshed-import-version && "$version" == "$(cat refreshed-import-version)" ]]; then
 echo "No new verified judgments since the last index refresh"
 exit 0
fi
bash run-index.sh
bash run-treatment.sh
/opt/alwakeelo/venv/bin/python treatment-second.py >pending-treatment-review.csv.tmp
mv pending-treatment-review.csv.tmp pending-treatment-review.csv
printf '%s\n' "$version" >refreshed-import-version.tmp
mv refreshed-import-version.tmp refreshed-import-version
