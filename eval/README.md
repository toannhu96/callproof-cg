# Classifier evaluation set

`labels.jsonl` holds hand-labelled X posts, one JSON object per line:

```json
{"text": "$BTC to 80k by Friday", "candidateSymbols": ["BTC"], "isCall": true, "direction": "bullish"}
```

- `candidateSymbols`: the coins the post names, in order, as the pipeline would find them (cashtags and Solana token addresses resolved to symbols).
- `isCall`: true only if the author states their own expectation that a named coin will rise or fall.
- `direction`: `"bullish"`, `"bearish"` or `null`. It is scored only when `isCall` is true.

The file starts empty on purpose. Label about 150 real posts (include news
reposts, questions, adverts and memes as negatives), then run:

```bash
ANTHROPIC_API_KEY=... pnpm eval
```

It prints precision and recall for the call threshold at several cut-offs and the
model's direction accuracy. Update `packages/core/src/config.ts` from the result.
Until this has been run, the thresholds there are provisional and no accuracy
claim should be published.
