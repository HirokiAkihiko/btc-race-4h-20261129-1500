# Strategy

## What the dev data showed

The dev window (1,440 one-minute cbBTC bars, BTC ~$58.3k–$60.1k, +1.04%
over 24 hours) is quiet: the 1-minute log-return standard deviation is
5.7 bps and 30% of bars are flat. A full-size round trip costs about
15–26 bps (4 bps fee + 2 bps slippage each way, plus pool impact that
grows with size), so a trade has to catch a move wider than that. Two
patterns survived a backtest with the exact fill model (fee, slippage and
constant-product impact against each bar's open depth):

- Sharp 5-minute drops revert: after a 5-bar drop of 25 bps or more, the
  next 5 bars average +8 bps (80% of them up). After a 5-bar rise of 25 bps
  the next 10–20 bars average negative.
- Being invested through the window's rallies pays: buy-and-hold nets about
  +$6 on the dev window, and a dip-buying ladder that keeps buying lower
  and selling small rebounds does better, because it is invested for the
  trend while harvesting the oscillations around it.

A trend filter (only buy above a 60/120-bar EMA, flatten on a cross down)
was tested and rejected: it whipsawed and lost money on this window.
Mean-reversion against a trailing mean was also tested and rejected: it
fired only ~6 times a day, far below the 20 trades the race guardrail
needs in 4 hours.

## The bot

A ladder of $100 lots (the harness minimum buy), at most 10 lots:

- **Open:** two lots ($200) on the first bar, so the bot is invested from
  the start.
- **Add:** two more lots every time the close falls 6 bps below the last
  trade fill, buy or sell, while cash remains. Measuring the dip from the
  last sell too is what keeps the bot trading: after a lot is sold 25 bps
  up, the next dip is measured from that sale, so the bot re-enters the
  oscillation instead of waiting for the price to fall all the way back to
  the old buy. A falling market loads the ladder; a flat market leaves it
  alone.
- **Take profit:** each lot is sold whole when the close stands 25 bps
  above that lot's own fill price — wide enough to clear the ~15 bps a
  $100 round trip pays, narrow enough to fire often. At most two lots are
  sold per bar.
- **Stop:** if the close falls 100 bps below the oldest lot's entry, the
  whole book is flattened with a single order for the full position. One
  order matters: a single under-water lot sold alone can be worth under
  the $100 minimum and is refused, because it does not empty the position;
  the combined order empties it, so the minimum does not apply. The dip
  was a trend, not a dip.
- **Slippage cap:** every order carries `max_slippage_bps: 100`.

The book is reconciled from the fills each batch reports, never assumed:
a rejected order leaves no fill, so its lot is never added or removed and
the same decision is simply retried next bar with a fresh client id.

## Local grade (kit `grade-local`, process driver)

| Variant | Net PnL | Trades | Max DD | Rejected |
| --- | --- | --- | --- | --- |
| Ladder, buy anchor only, step 6 / TP 25 | +$7.47 | 78 | 0.72% | 0 |
| Same, step 4 | −$9.70 | 73 | 2.12% | 0 |
| Same, uncapped sells | +$4.64 | 78 | 0.79% | 0 |
| Same, step 5 / TP 20 | +$4.68 | 80 | 0.67% | 0 |
| **Buy+sell anchor, step 6 / TP 25 (shipped)** | **+$2.26** | **161** | **1.98%** | **0** |
| Same, TP 30 | −$11.40 | 61 | 1.97% | 0 |
| Same, step 8 | −$1.21 | 123 | 1.94% | 0 |

The buy-anchor-only variants earn more on the dev window but trade about
13 times per 240 bars, below the race guardrail of 20. The shipped variant
trades 161 times over the 1,440-bar dev window — about 27 per 240 bars —
while staying profitable after every fee, which is the combination the
race actually needs. A wider stop (150 bps) graded identically, so the
100 bps stop was kept as the crash guard.

## Determinism

No clock, no network, no environment, no randomness. All comparisons are
integer (BigInt) basis-point math on closes and fill prices, so two runs on
the same data send the same orders.
