# Historical replay data

Datasets and examples for the demo's **Replay** tab (`/dca-shock-bot/#replay`). The replay logic in `src/replay/` reads any dataset in this format, so another asset is a new JSON file plus an entry in `examples.json`; no code change.

## License: not MIT

The code in this repository is MIT licensed. **The data in this folder is not.**

`btc-usd.json` is derived from [Coin Metrics Community Data](https://github.com/coinmetrics/data) by Coin Metrics, Inc., licensed under [CC BY-NC 4.0](https://creativecommons.org/licenses/by-nc/4.0/): you may share and adapt it with attribution, **for non-commercial purposes only**. Change made: kept the `PriceUSD` value of every 7th day from 2021-01-04 to 2025-12-29 (Mondays); values unchanged. The data comes without warranty.

If you fork this repository for commercial use, remove or replace this data.

## Files

| File | What it is |
| --- | --- |
| `btc-usd.json` | Weekly BTC/USD prices: Coin Metrics daily `PriceUSD` for each Monday (UTC date), 261 weeks, from `csv/btc.csv` at commit `f1a36afb962731c387bb03982758ab0103063da5`. Price only: bitcoin pays no dividends. |
| `examples.json` | Replay examples shown in the demo: dataset, weekly amount and window. |

## Rules for a dataset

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
