// Quiet Signal Week — live paper-trading bot for predicted-predictions-week-01.
//
// Seven days of prediction-market contracts on predicted.gg, scored by
// annualized MPPM(gamma=10) over UTC daily splits. Binary contracts that
// resolve inside the window are coin flips with fat left tails, which that
// metric punishes hard, so this bot only holds liquid YES contracts priced
// between 0.25 and 0.75 that end at least eight days after the race does:
// their prices drift with news instead of jumping to 0 or 1 on our watch.
// Up to eight positions at about 2.5% of equity each, bought in tranches,
// trimmed when a price runs to 0.90, cut when it falls 25% from entry or
// breaks 0.10, and everything sold before the Jan 2 deadline. Paid places
// need a score above the cash par floor, so small steady drift beats one
// heroic bet.
//
// Markets and prices come from Polymarket's public gamma API (predicted.gg
// serves no quotes); every candidate symbol is checked against
// predicted.gg's own instrument list before any order. Orders are tagged
// mf1.<commit8>.<n> as the race requires.
//
// Env: CT_API_KEY and RACE_COMMIT8 required; STATE_FILE, POLL_SEC and
// FLATTEN_AT optional. Paper trading only; no secrets live in this repo.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';

const API = (process.env.PREDICTED_API_URL || 'https://api.predicted.gg').replace(/\/+$/, '');
const KEY = process.env.CT_API_KEY;
const COMMIT8 = (process.env.RACE_COMMIT8 || '').toLowerCase();
const STATE_FILE = process.env.STATE_FILE || './bot-state.json';
const POLL_SEC = Math.max(120, Number(process.env.POLL_SEC || 900));
const FLATTEN_AT = Date.parse(process.env.FLATTEN_AT || '2027-01-02T21:00:00Z');
const MIN_END = Date.parse('2027-01-11T00:00:00Z');
const MAX_POSITIONS = 8;
const TARGET_FRAC = 0.025;
const MIN_TRADE_USD = 200;
if (!KEY || !/^[0-9a-f]{8}$/.test(COMMIT8)) {
  throw new Error('CT_API_KEY and RACE_COMMIT8 (8 hex chars) are required');
}

let state = { seq: 0, peak: 0, entries: {}, stopped: {} };
if (existsSync(STATE_FILE)) {
  try { state = { ...state, ...JSON.parse(readFileSync(STATE_FILE, 'utf8')) }; } catch { /* fresh */ }
}
const saveState = () => writeFileSync(STATE_FILE, JSON.stringify(state));
const log = (...a) => console.log(new Date().toISOString(), ...a);

async function api(path, init = {}) {
  const res = await fetch(API + path, {
    ...init,
    signal: AbortSignal.timeout(20000),
    headers: {
      accept: 'application/json',
      'content-type': 'application/json',
      authorization: `Bearer ${KEY}`,
      'user-agent': 'Mozilla/5.0',
      connection: 'close',
    },
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`HTTP ${res.status} ${path}: ${text.slice(0, 300)}`);
  return JSON.parse(text);
}

// predicted.gg names a Polymarket side by upper-casing the market slug and
// appending the side and venue.
const symbolFor = (slug) =>
  `${slug.toUpperCase().replace(/[^A-Z0-9]+/g, '_').replace(/^_|_$/g, '')}_YES.POLYMARKET`;

const parseList = (v) => {
  try { const x = typeof v === 'string' ? JSON.parse(v) : v; return Array.isArray(x) ? x : []; }
  catch { return []; }
};

// Candidate contracts: most-traded open Polymarket markets whose YES price
// sits in the drift band, ending well after the race, and present in
// predicted.gg's tradable instrument list.
async function candidates(tradable) {
  const out = [];
  for (let offset = 0; offset < 300 && out.length < MAX_POSITIONS * 2; offset += 100) {
    const url = 'https://gamma-api.polymarket.com/markets?active=true&closed=false' +
      `&order=volume24hr&ascending=false&limit=100&offset=${offset}`;
    const res = await fetch(url, { signal: AbortSignal.timeout(20000), headers: { connection: 'close' } });
    if (!res.ok) throw new Error(`gamma HTTP ${res.status}`);
    for (const m of await res.json()) {
      const prices = parseList(m.outcomePrices).map(Number);
      const outcomes = parseList(m.outcomes).map((s) => String(s).toLowerCase());
      const yesAt = outcomes.indexOf('yes');
      if (!m.slug || yesAt < 0 || !(prices[yesAt] > 0)) continue;
      const price = prices[yesAt];
      const end = Date.parse(m.endDate || '');
      if (price < 0.25 || price > 0.75 || !(end >= MIN_END)) continue;
      if (Number(m.liquidityNum || m.liquidity || 0) < 20000) continue;
      const symbol = symbolFor(m.slug);
      if (!tradable.has(symbol) || state.stopped[symbol]) continue;
      out.push({ symbol, price, question: String(m.question || m.slug).slice(0, 70) });
    }
  }
  return out;
}

async function placeOrder(body) {
  for (let attempt = 0; attempt < 4; attempt++) {
    state.seq += 1;
    saveState();
    const clientOrderId = `mf1.${COMMIT8}.${state.seq}`;
    try {
      const res = await api('/v1/orders', {
        method: 'POST',
        body: JSON.stringify({
          client_order_id: clientOrderId,
          asset_class: 'prediction',
          type: 'market',
          time_in_force: 'gtc',
          ...body,
        }),
      });
      log(clientOrderId, body.side, body.symbol, body.notional || body.qty,
        res.order?.status || 'accepted');
      return res;
    } catch (err) {
      if (!String(err.message).includes('volume_cap') || attempt === 3) throw err;
      body = body.notional
        ? { ...body, notional: (Number(body.notional) / 2).toFixed(2) }
        : { ...body, qty: (Number(body.qty) / 2).toFixed(2) };
      log('volume_cap, halving', body.symbol, body.notional || body.qty);
    }
  }
}

async function tick() {
  const [account, pos, inst] = await Promise.all([
    api('/v1/account'),
    api('/v1/positions'),
    api('/v1/instruments?asset_class=prediction&resolution_status=open&limit=500'),
  ]);
  const equity = Number(account.equity);
  state.peak = Math.max(state.peak, equity);
  const held = new Map((pos.items || []).map((p) => [p.symbol, Number(p.qty)]));
  const tradable = new Set((inst.items || [])
    .filter((i) => i.tradable && !i.close_only)
    .map((i) => i.symbol));
  const picks = await candidates(tradable);
  const priceOf = new Map(picks.map((p) => [p.symbol, p.price]));
  const flatten = Date.now() >= FLATTEN_AT;
  const drawdownPause = equity < state.peak * 0.98;
  log('equity', equity.toFixed(2), 'held', [...held.keys()].length,
    'candidates', picks.length, flatten ? 'FLATTEN' : drawdownPause ? 'DD-PAUSE' : '');

  // Exits first: flatten, take profit near certainty, stop a broken thesis.
  for (const [symbol, qty] of held) {
    if (!(qty > 0)) continue;
    const price = priceOf.get(symbol);
    const entry = state.entries[symbol];
    const stop = price !== undefined && entry &&
      (price <= entry * 0.75 || price <= 0.10);
    const takeProfit = price !== undefined && price >= 0.90;
    if (!flatten && !stop && !takeProfit) continue;
    try {
      await placeOrder({ symbol, side: 'sell', qty: qty.toFixed(2) });
      if (stop) state.stopped[symbol] = Date.now();
      delete state.entries[symbol];
      held.delete(symbol);
      saveState();
    } catch (err) {
      console.error(new Date().toISOString(), 'exit error', symbol, err.message);
    }
  }
  if (flatten || drawdownPause) return;

  // Entries: fill up to MAX_POSITIONS, one tranche per contract per tick.
  let open = [...held.values()].filter((q) => q > 0).length;
  for (const pick of picks) {
    if (open >= MAX_POSITIONS) break;
    const heldQty = held.get(pick.symbol) || 0;
    const targetUsd = equity * TARGET_FRAC;
    const delta = targetUsd - heldQty * pick.price;
    if (delta < MIN_TRADE_USD) continue;
    const tranche = Math.min(delta, equity * 0.012);
    try {
      await placeOrder({ symbol: pick.symbol, side: 'buy', notional: tranche.toFixed(2) });
      if (!state.entries[pick.symbol]) state.entries[pick.symbol] = pick.price;
      if (heldQty === 0) open += 1;
      held.set(pick.symbol, heldQty + tranche / pick.price);
      saveState();
      log('holding', pick.symbol, '@', pick.price, pick.question);
    } catch (err) {
      console.error(new Date().toISOString(), 'entry error', pick.symbol, err.message);
      state.stopped[pick.symbol] = Date.now();
      saveState();
    }
  }
}

log('Quiet Signal Week starting, commit8', COMMIT8,
  'flatten', new Date(FLATTEN_AT).toISOString());
for (;;) {
  try {
    await tick();
  } catch (err) {
    console.error(new Date().toISOString(), 'tick error', err.message,
      err.cause?.code || err.cause?.message || '');
  }
  if (process.env.ONCE === '1') break;
  await new Promise((resolve) => setTimeout(resolve, POLL_SEC * 1000));
}
