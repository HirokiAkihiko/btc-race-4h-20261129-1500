// btc-race-4h-20261129-1500: a laddered dip-buying scalper for cbBTC/USDC.
//
// Idea, in one paragraph: BTC on 1-minute bars spends most of its time
// drifting sideways in a narrow band, with occasional sharp 5-minute drops
// that revert over the next 5-20 minutes. This bot fishes those dips with a
// ladder: it opens with two $100 lots, then adds two more $100 lots every
// time the close falls a further 6 bps below its last buy fill, up to ten
// lots ($1,000, fully invested). Every lot is sold whole the moment the
// close stands 25 bps above that lot's own fill price, which is wide enough
// to clear the ~15 bps a $100 round trip pays in fee, slippage and pool
// impact, and narrow enough to fire often. If the close ever falls 100 bps
// below the oldest lot's entry the whole book is flattened at once, so a
// real downtrend cannot trap the ladder. No shorts, no leverage, no clock,
// no network, no randomness: every decision is integer math on the closes
// and fills the harness has already sent, so two runs agree bar for bar.
//
// Wire: agent-fun/bars-replay/v1 via the vendored shim in vendor/.

import { runBars } from "./vendor/makefun-bars.ts";
import type { BarsState, Batch, OrderInput } from "./vendor/makefun-bars.ts";

const SYMBOL = "CBBTC";
// One lot is $100 of notional: 100_000_000 quote units at quote_scale 6.
// That is also the harness minimum buy notional, so a lot is always legal.
const LOT_NOTIONAL = 100_000_000n;
// Two lots per ladder step, so one step puts $200 to work.
const TRANCHES_PER_STEP = 2;
// Ten lots is the whole $1,000 of starting capital.
const MAX_LOTS = 10;
// Ladder rung, take-profit and stop, all in basis points.
const STEP_BPS = 6n;
const TAKE_PROFIT_BPS = 25n;
const STOP_BPS = 100n;
// Most sells per bar; buys are decided only on a bar with no sell.
const MAX_SELLS_PER_BAR = 2;
// Slippage cap on every order, measured from the latest close the bot saw.
const MAX_SLIPPAGE_BPS = 100;

interface Lot {
  id: number;
  qty: bigint;
  entry: bigint;
}

const lots: Lot[] = [];
let nextLotId = 1;
let nextOrderNo = 1;
// Fill price of the most recent buy or sell; the ladder hangs its next rung
// off it. Using the last sell too matters: after a lot is sold 25 bps up,
// the next dip is measured from that sale, not from the old buy far below,
// so the bot re-enters the oscillation instead of waiting for the price to
// fall all the way back.
let lastTradePrice: bigint | null = null;
// Client id of each sell sent on the last reply, to the lot it sells. The
// harness rejects a reused client id, so a retried sell gets a fresh one
// and the map is what ties its fill back to the lot.
const pendingSells = new Map<string, number>();

function bpsUp(from: bigint, to: bigint): boolean {
  // True when `to` stands at least TAKE_PROFIT_BPS above `from`, in integers.
  return (to - from) * 10_000n >= TAKE_PROFIT_BPS * from;
}

function bpsDown(from: bigint, to: bigint, step: bigint): boolean {
  // True when `to` stands at least `step` bps below `from`, in integers.
  return (from - to) * 10_000n >= step * from;
}

function sellOrder(lot: Lot): OrderInput {
  const clientId = `s${nextOrderNo++}`;
  pendingSells.set(clientId, lot.id);
  return {
    side: "sell",
    symbol: SYMBOL,
    qty: lot.qty,
    max_slippage_bps: MAX_SLIPPAGE_BPS,
    client_id: clientId,
  };
}

// One order for the whole book. A single lot sold while under water can be
// worth under the $100 minimum and is refused, because it does not empty
// the position; a single order for every lot held empties it, so the
// minimum does not apply to it.
function flattenOrder(): OrderInput {
  const clientId = `f${nextOrderNo++}`;
  pendingSells.set(clientId, -1);
  const qty = lots.reduce((sum, lot) => sum + lot.qty, 0n);
  return {
    side: "sell",
    symbol: SYMBOL,
    qty,
    max_slippage_bps: MAX_SLIPPAGE_BPS,
    client_id: clientId,
  };
}

function buyOrders(count: number): OrderInput[] {
  const orders: OrderInput[] = [];
  for (let i = 0; i < count; i++) {
    orders.push({
      side: "buy",
      symbol: SYMBOL,
      notional_quote_units: LOT_NOTIONAL,
      max_slippage_bps: MAX_SLIPPAGE_BPS,
      client_id: `b${nextOrderNo++}`,
    });
  }
  return orders;
}

await runBars({
  onBatch(state: BarsState, batch: Batch): OrderInput[] {
    // Reconcile the book against what actually filled last bar. A rejected
    // order leaves no fill, so its lot is never added or removed here; the
    // next bar simply retries the same decision from the same book.
    for (const fill of batch.fills) {
      if (fill.status !== "filled") continue;
      if (fill.symbol !== SYMBOL) continue;
      if (fill.side === "buy") {
        const entry = BigInt(fill.price);
        lots.push({ id: nextLotId++, qty: BigInt(fill.qty), entry });
        lastTradePrice = entry;
      } else {
        lastTradePrice = BigInt(fill.price);
        const id = pendingSells.get(fill.client_id);
        pendingSells.delete(fill.client_id);
        if (id === undefined) continue;
        // A flatten fill (-1) clears the whole book at once.
        if (id === -1) {
          lots.length = 0;
          continue;
        }
        const at = lots.findIndex((lot) => lot.id === id);
        if (at >= 0) lots.splice(at, 1);
      }
    }

    if (state.warmingUp) return [];
    const close = state.close(SYMBOL);
    if (close === null) return [];

    // Stop: the oldest lot is 100 bps under water, so the dip is a trend.
    // Flatten everything with one order and let the ladder rebuild from cash.
    if (lots.length > 0) {
      const oldest = lots[0];
      if (bpsDown(oldest.entry, close, STOP_BPS)) {
        return [flattenOrder()];
      }
    }

    // Take profit, oldest lot first, at most two lots a bar. A sold lot
    // leaves the book when its fill arrives with the next batch; a sell the
    // harness rejected leaves no fill, so the lot stays and is retried with
    // a fresh client id on the next bar.
    const sells: OrderInput[] = [];
    for (const lot of lots) {
      if (sells.length >= MAX_SELLS_PER_BAR) break;
      if (bpsUp(lot.entry, close)) sells.push(sellOrder(lot));
    }
    if (sells.length > 0) return sells;

    // Ladder buys. The first bar opens the book with two lots so the bot is
    // invested from the start; later steps need a fresh 6 bps dip below the
    // last trade fill, buy or sell. Cash decides how many tranches fit: two
    // while $200 is free, one while only $100 is, none below that.
    if (lots.length >= MAX_LOTS) return [];
    const tranches =
      state.cash >= LOT_NOTIONAL * BigInt(TRANCHES_PER_STEP)
        ? TRANCHES_PER_STEP
        : state.cash >= LOT_NOTIONAL
          ? 1
          : 0;
    if (tranches === 0) return [];
    if (lots.length === 0 && lastTradePrice === null) return buyOrders(tranches);
    if (lastTradePrice !== null && bpsDown(lastTradePrice, close, STEP_BPS)) {
      return buyOrders(tranches);
    }
    return [];
  },
});
