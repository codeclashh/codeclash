#!/usr/bin/env bash
# Local repo hygiene check. Run from repo root: ./scripts/check-repo.sh
set -u
fail=0

echo "1) .env must not be tracked"
if git ls-files --error-unmatch .env >/dev/null 2>&1; then
  echo "   FAIL: .env is tracked"; fail=1
else echo "   ok"; fi

echo "2) grep tracked files for secret-looking strings"
if git grep -nEI "(client_secret|jwt_secret|secret|password|token)[\"' ]*[:=][\"' ]*[A-Za-z0-9_\-]{16,}|ghp_[A-Za-z0-9]{20,}|gho_[A-Za-z0-9]{20,}|AKIA[0-9A-Z]{16}" \
   -- . ':!package-lock.json' ':!scripts/check-repo.sh' ':!*.test.ts'; then
  echo "   FAIL: possible secret above"; fail=1
else echo "   ok"; fi

echo "3) gitleaks (working tree + history)"
if command -v gitleaks >/dev/null 2>&1; then
  gitleaks detect --source . --no-banner || fail=1
else
  echo "   skipped: install gitleaks (brew install gitleaks) or run:"
  echo "   docker run --rm -v \"\$PWD:/repo\" zricethezav/gitleaks:latest detect --source /repo"
fi

exit $fail
