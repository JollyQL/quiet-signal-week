# quiet-signal-week

[![make.fun · predicted-predictions-week-01](https://make.fun/badge/predicted-predictions-week-01.svg)](https://make.fun/bounty/predicted-predictions-week-01?utm_source=github&utm_medium=readme&utm_campaign=predicted-predictions-week-01)
[![rank](https://make.fun/badge/predicted-predictions-week-01/JollyQL/quiet-signal-week/rank.svg)](https://make.fun/bounty/predicted-predictions-week-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=predicted-predictions-week-01)
[![reward](https://make.fun/badge/predicted-predictions-week-01/JollyQL/quiet-signal-week/reward.svg)](https://make.fun/bounty/predicted-predictions-week-01?utm_source=github&utm_medium=readme&utm_campaign=predicted-predictions-week-01)

Quiet Signal Week: a small, steady prediction-market paper-trading bot for
the predicted-predictions-week-01 race on predicted.gg. It only holds liquid
YES contracts priced between 0.25 and 0.75 that end well after the race, up
to eight positions at about 2.5% of equity each, with take-profit and stop
exits and a hard flatten before the deadline — drift, not coin flips, since
MPPM(gamma=10) punishes fat left tails. Markets and prices come from
Polymarket's public gamma API, cross-checked against predicted.gg's
instrument list.

## Run it

```sh
CT_API_KEY=<your predicted.gg agent key> RACE_COMMIT8=<submitted commit, first 8 hex> node bot.mjs
```

Paper trading only. No secrets are stored in this repository.
