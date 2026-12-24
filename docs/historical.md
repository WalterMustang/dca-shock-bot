# Local Replay candidates

Use Node 24 and a separate working directory for private files. From the repo root run

```sh
node scripts/import-replay.js --help
node scripts/import-replay.js ../sample.csv ../meta.json
node scripts/import-replay.js ../sample.csv ../meta.json --out ../orb-usd.json
```

The second command only validates. The third creates a new restricted weekly
[Replay JSON](../data/replay/README.md) using an exclusive hard link (requires
filesystem support). Use an existing directory outside data, demo and .git,
and a basename of letters, digits, underscores or hyphens plus .json.
No network, overwrite, gap filling, FX or runtime registration.

Fictional sample.csv and meta.json

```csv
day,value,quote
2024-01-01,10,USD
2024-01-08,12.50,USD
```

```json
{
  "name": "Orb", "unit": "ORB", "currency": "USD",
  "frequency": "weekly", "calendar": "24/7",
  "priceType": "price-only", "measure": "close",
  "from": "2024-01-01", "to": "2024-01-08",
  "dateColumn": "day", "priceColumn": "value", "currencyColumn": "quote",
  "source": "Fictional Observatory", "url": "https://example.invalid/orb",
  "file": "sample.csv", "revision": "fixture-1",
  "license": "unknown", "licenseUrl": "unknown", "attribution": "Fictional Observatory"
}
```

Expect `Dry run: 2 weekly observations (restricted)`. Output prices are
`[["2024-01-01",10],["2024-01-08",12.5]]`.

Use UTF-8, LF or CRLF, comma-separated nonempty fields with optional enclosing
double quotes. No embedded quotes, commas, blank lines or multiline fields.
Map exactly the supplied headers in any order. Only currencyColumn and
unitColumn are optional. If absent, verify the declared single USD quote
and uppercase asset externally. Supply the exact inclusive UTC Monday bounds,
one row per Monday (weekly) or every calendar day (daily), ascending.
Use UTC YYYY-MM-DD only, no timestamps, and positive decimal prices parsed
as JS numbers. Declare close or reference for the named UTC day. Exchange
holidays, mixed calendars, total returns and monthly averages are unsupported.

Metadata is a declaration. No input grants publication rights. Unknown and
non-commercial terms stay restricted. Before any separate adoption, verify
primary terms for commercial redistribution and derivatives, attribution,
pinned provenance, observation timing and maintainer approval (#108).
Cross-market holidays and common windows still need agreement (#110, #113).

## Read-only quality report

```sh
node scripts/replay-quality.js --help
node scripts/replay-quality.js ../orb-usd.json
node scripts/replay-quality.js ../orb-usd.json --json
```

Fictional excerpt from the sample above

```text
Window 2024-01-01 to 2024-01-08 | rows 2 | expected 2 | observed 2 | usable 2 | missing 0
Invalid prices 0 | duplicates 0 | conflicts 0
```

Expected periods use source.from and source.to when supplied, otherwise the
earliest and latest valid dates (outer gaps then unknowable). Observed counts
distinct valid dates. Missing means absent. Usable dates have a single valid
pair on schedule. Gaps count consecutive absent weeks or months. Buy dates
show coverage only. Any runtime rejection still applies to the whole series.
Replay buys at each observation. Compare buys once per month or once per
Monday at that month's average, even on holidays. No exact close is implied
unless the source declares one.

Exit 0 means no data issues, 1 means reported issues, 2 means usage/read
failure. Rights remain unverified at every exit status.

Monthly observation labels must start with `Monthly average` (case insensitive).
Other monthly conventions flag an issue and withhold Monday buy dates.
