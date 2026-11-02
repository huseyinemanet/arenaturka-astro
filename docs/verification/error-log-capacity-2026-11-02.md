# Error diagnostic capacity, 2 November 2026

Production inspection before release: running source f2bcb76, healthy container, SQLite quick_check=ok, 25 GB free disk. All 4,778 retained error rows were HTTP 404, including retired paths and automated probes. No failed/running background jobs were present at the later check. These rows were already hidden from the admin error list but still consumed the bounded error writer. No production fault injection or data deletion was performed.

The reported 33 lost diagnostics cannot be individually recovered. Their live category counters could not be read because the supplied admin request returned expired elevation. Do not attribute all 33 to one failure mode or claim their underlying cause was proven. The change removes the observed unnecessary write source and makes future losses diagnosable.

Automatic HTTP 404 responses now increment a RAM counter, retain request IDs and remain in proxy access logs without entering SQLite admission. Explicit diagnostic calls and all other HTTP errors retain persistence, redaction and retention. The private status adds only a fixed loss reason, timestamp and numeric SQLite primary code; Site Health separates capacity rejections, timeouts and write failures. Queue bounds and deadlines are unchanged.

Validation: 573 tests passed, Astro check had zero errors/warnings, canonical production build passed, and 44 Python deployment tests passed. Coverage includes a 200-response 404 burst with no diagnostic admissions, continued 403/429/500 persistence, redacted permanent SQLite failure and recovery, and contention timeouts. The candidate HTTP contention gate additionally verifies a real 404 does not enter the write queue while an external writer holds the database lock.
