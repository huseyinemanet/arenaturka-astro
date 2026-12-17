# Admin release calendar design — 17 December 2026

The calendar now uses the existing admin heading, tabs, statistic cards, table,
badges, search field, alerts, empty states and Control primitives. Editor fields
use two columns on desktop and one on mobile. Existing POST operations, revision
checks, CSRF and database behavior remain unchanged.

Validation:
- `npm run verify:release`: 804 tests passed; typecheck reported zero errors and
  warnings; canonical production build passed.
- `python3 -m unittest discover -s deploy -p 'test_*.py'`: 118 tests passed.
- Disposable local database and one owned Chrome page: eight views at 1400px and
  390px, including overview, list, review, history, settings, existing/new editor
  and empty search. No document overflow or JavaScript errors.
- Visually inspected desktop overview/settings and mobile editor, including a
  long game title and proposed date change. Editor save, settings save, search
  submission and keyboard focus passed.
- The preview test originally let a canonical-host redirect escape to the real
  login page; using a loopback browser origin fixed the test routing. All writes
  used the disposable database. Browser and preview runtime were closed.

This record verifies the local build, not a production deployment.
