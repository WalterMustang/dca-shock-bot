# Historical replay data

Datasets and examples for the demo's **Replay** tab (`/dca-shock-bot/#replay`), and [monthly data](#monthly-data-for-compare) for its **Compare** tab (`#compare`) and Replay's monthly buys. The replay logic in `src/replay/` reads any dataset in this format. A new JSON file plus an entry in `examples.json` makes the build write that example's chart file; to offer weekly buys of another asset on the page, also add it to `WEEKLY_DATASETS` in `src/replay/demo.js`. The page opens on `WHATIF_DEFAULT_FORM` in the same file.

## License: not MIT

The code in this repository is MIT licensed. **The data in this folder is not.**

`btc-usd.json` is derived from [Coin Metrics Community Data](https://github.com/coinmetrics/data) by Coin Metrics, Inc., licensed under [CC BY-NC 4.0](https://creativecommons.org/licenses/by-nc/4.0/): you may share and adapt it with attribution, **for non-commercial purposes only**. Change made: kept the `PriceUSD` value of every 7th day from 2021-01-04 to 2025-12-29 (Mondays); values unchanged. The data comes without warranty.

`monthly/btc.json`, `monthly/eth.json` and `monthly/sol.json` are also Coin Metrics Community Data under CC BY-NC 4.0. `monthly/sp500.json` has a different source and license, [below](#monthly-data-for-compare).

If you fork this repository for commercial use, remove or replace the Coin Metrics data.

## Files

| File | What it is |
| --- | --- |
| `btc-usd.json` | Weekly BTC/USD prices: Coin Metrics daily `PriceUSD` for each Monday (UTC date), 261 weeks, from `csv/btc.csv` at commit `f1a36afb962731c387bb03982758ab0103063da5`. Price only: bitcoin pays no dividends. |
| `examples.json` | Replay examples the build renders as chart files: dataset, weekly amount and window. The BTC one matches the form the Replay tab opens on. |
| `monthly/*.json` | Monthly prices for the Compare tab, Replay's monthly buys and `npm run compare`. |

## Rules for a weekly dataset

- One observation per week, in date order, exactly 7 days apart. A missing week is an error: the replay never fills a gap or substitutes data.
- Prices are positive numbers in the dataset's `currency`. No FX conversion.
- `source` names the file, column and commit, and `license` names the terms and the changes made, so anyone can rebuild the file and check it.

## Rebuild `btc-usd.json`

```sh
git clone https://github.com/coinmetrics/data coinmetrics-data
git -C coinmetrics-data checkout f1a36afb962731c387bb03982758ab0103063da5
node scripts/import-coinmetrics.js coinmetrics-data/csv/btc.csv \
  --commit f1a36afb962731c387bb03982758ab0103063da5 --from 2021-01-04 --to 2025-12-29 \
  > data/replay/btc-usd.json
```

The output is byte-for-byte the committed file.

## Monthly data for Compare

One price per calendar month: the average of that month's daily prices, in USD, price only.

The tab's **Start dates** mode reads the same files, unchanged: it runs a monthly plan in every window of a fixed length and uses a window only when every chosen asset has all its months. Nothing is filled in or extrapolated, and the licenses and attribution below apply to what it shows.

| File | Months | Source | License |
| --- | --- | --- | --- |
| `monthly/btc.json` | 2020-01 to 2025-12 | [Coin Metrics Community Data](https://github.com/coinmetrics/data), `csv/btc.csv` `PriceUSD`, commit `f1a36afb962731c387bb03982758ab0103063da5` | CC BY-NC 4.0 |
| `monthly/eth.json` | 2020-01 to 2025-12 | The same commit, `csv/eth.csv` `PriceUSD` | CC BY-NC 4.0 |
| `monthly/sol.json` | 2020-05 to 2025-12 | Coin Metrics community API, `PriceUSD`, retrieved 2026-12-23 (the repository's `sol.csv` holds only a few days of prices) | CC BY-NC 4.0 |
| `monthly/sp500.json` | 2020-01 to 2025-12 | [DataHub S&P 500 dataset](https://github.com/datasets/s-and-p-500), `data/data.csv` `SP500`, commit `e047b638c47206bc4edddc1c52be1c94d6e6baf1` | ODC-PDDL-1.0, see below |

Changes made: the crypto files average `PriceUSD` over every day of each month; the S&P 500 file keeps the source's own monthly average of daily closes. All values are rounded to 4 decimals. SOL starts in May 2020 because its prices start on 10 April 2020 and a partial month is not used.

**S&P 500 license.** The series is Robert Shiller's, repackaged by DataHub, whose maintainer publishes it under the [Public Domain Dedication and License](https://opendatacommons.org/licenses/pddl/). The maintainer also says that there is no exact license statement for the original data, and that its size and factual nature suggest it is public domain. Treat that as the maintainer's reading, not a grant from the index provider. S&P 500® is a trademark of S&P Dow Jones Indices LLC, which has no connection to this project.

**Rules.** One observation per month, in order, none missing. A day without a price is an error in the import, and a missing month is an error in the comparison: nothing is filled in.

**Custom shock.** It uses no prices from these files at run time. Its crash shapes (`CRASH_REGIMES` in `src/compare/compare.js`) are measured from them, and a test recomputes them.

### Rebuild

```sh
git -C coinmetrics-data checkout f1a36afb962731c387bb03982758ab0103063da5   # cloned as above
for asset in btc eth; do
  node scripts/import-monthly.js $asset coinmetrics-data/csv/$asset.csv \
    --commit f1a36afb962731c387bb03982758ab0103063da5 --from 2020-01 --to 2025-12 \
    > data/replay/monthly/$asset.json
done

git clone https://github.com/datasets/s-and-p-500 sp500-data
git -C sp500-data checkout e047b638c47206bc4edddc1c52be1c94d6e6baf1
node scripts/import-monthly.js sp500 sp500-data/data/data.csv \
  --commit e047b638c47206bc4edddc1c52be1c94d6e6baf1 --from 2020-01 --to 2025-12 \
  > data/replay/monthly/sp500.json

curl -o sol.csv 'https://community-api.coinmetrics.io/v4/timeseries/asset-metrics?assets=sol&metrics=PriceUSD&frequency=1d&start_time=2020-05-01&end_time=2025-12-31&page_size=10000&paging_from=start&format=csv'
node scripts/import-monthly.js sol sol.csv --retrieved 2026-12-23 --from 2020-05 --to 2025-12 \
  > data/replay/monthly/sol.json
```

The BTC, ETH and S&P 500 output is byte-for-byte the committed file. An API has no commit to pin, so the SOL file records the query, the date and the SHA-256 of the download instead: if Coin Metrics revises a price, the hash changes.
