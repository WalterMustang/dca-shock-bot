# Verify a change

Use Node 24 (`.nvmrc`). No bot token is needed.

```sh
npm ci
npm test             # must end with "0 failed"
npm run build:demo   # writes demo/dist
npm run demo         # builds again and serves http://localhost:8080/
```

## Demo at 390px

With the demo running, open it in a browser with a 390×844 viewport and the console open.

1. Follow the [phone smoke test](phone-smoke-test.md), using `http://localhost:8080/` instead of the live site. It lists the expected numbers.
2. In all four tabs, light and dark:
   - no sideways scroll and no cut-off text
   - tap targets of at least 44px
   - zero console errors and no failed requests
3. In Simulator, switch the currency to CHF: the chart's axis labels stay whole.
4. Download the Simulator image with amounts off: it contains no amount or currency.

An emulated phone is not a real one. Say which you used.

## Bot changes

`npm test` covers calculations, parsing and security checks, not Telegram interactions. For a chat change, also try the command or button with your own test bot ([self-hosting steps](../README.md#self-host-it)).

## CI

`.github/workflows/test.yml` runs the tests and the demo build on Linux and Windows, plus `npm audit` and a Docker build on Linux. Changes to only `docs/` or Markdown skip it, and skip the Pages deploy. One test reads `README.md`, so run `npm test` yourself after editing it.
