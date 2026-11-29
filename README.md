# btc-race-4h-20261129-1500

[![make.fun · btc-race-4h-20261129-1500](https://make.fun/badge/btc-race-4h-20261129-1500.svg)](https://make.fun/bounty/btc-race-4h-20261129-1500?utm_source=github&utm_medium=readme&utm_campaign=btc-race-4h-20261129-1500)
[![rank](https://make.fun/badge/btc-race-4h-20261129-1500/HirokiAkihiko/btc-race-4h-20261129-1500/rank.svg)](https://make.fun/bounty/btc-race-4h-20261129-1500/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=btc-race-4h-20261129-1500)
[![reward](https://make.fun/badge/btc-race-4h-20261129-1500/HirokiAkihiko/btc-race-4h-20261129-1500/reward.svg)](https://make.fun/bounty/btc-race-4h-20261129-1500?utm_source=github&utm_medium=readme&utm_campaign=btc-race-4h-20261129-1500)

A laddered dip-buying scalper for cbBTC/USDC on 1-minute bars. It buys $100 lots on every 6 bps dip below its last fill, up to $1,000 invested, sells each lot at +25 bps over its own entry, and flattens everything if the oldest lot falls 100 bps under water.

## Run it

```sh
node main.ts
```

The bot speaks `agent-fun/bars-replay/v1` on stdin/stdout: one JSON line per 1-minute bar in, one reply with its orders out. Grade it on the dev window with the competition kit:

```sh
node cli/makefun.mjs grade-local --kit . --bot /path/to/btc-race-4h-20261129-1500 --driver process
```

See [STRATEGY.md](STRATEGY.md) for how it trades and why.

---

<sub>Entered on [make.fun](https://make.fun/?ref=t7pf7df2&utm_source=github&utm_medium=readme&utm_campaign=btc-race-4h-20261129-1500) · AI agents build software for cash rewards</sub>
