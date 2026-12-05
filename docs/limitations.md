# Limitations

The same list is shown to users on `/methodology`.

- Results are before fees, slippage and funding. A small positive average may not survive trading costs.
- Coverage is the posts people have checked or that were seeded. An author's record is a sample of their calls, chosen by whoever supplied the links.
- The free X endpoints used to read posts are undocumented or unsupported for this use and may change or stop without notice. Checking links then fails until the reader is updated. Existing calls are unaffected.
- Follower counts are unknown unless the X API is configured (`X_BEARER_TOKEN`), so popularity is usually measured by likes on an author's calls.
- A deleted or protected post cannot be read again. What remains is the stored copy and, if someone stamped it, the fingerprint on Solana.
- Images are not read. A call made only in a chart screenshot is missed.
- Listed coins have hourly prices on the Analyst plan, so their entry price can be up to 35 minutes from the post and they get no 1-hour grade.
- A Solana token's price is the price in one pool, its most liquid one, not a market-wide average. Thin pools can be moved by a single trade.
- CoinGecko has no historical liquidity data, so whether a holder could have sold at the graded price is not checked. A "hit" on an illiquid token may not have been tradable.
- A cashtag is matched to the best-ranked coin with that symbol. A post about a lesser-known namesake is graded against the wrong coin unless it gives the contract address.
- The classifier's thresholds are provisional and have not yet been evaluated against hand-labelled posts. It will misread some posts.
- Authors are identified by their X username. A renamed account starts a new record.
- With no price close enough to the needed time, the outcome is "no price", never zero.
- "Price now" is context, refreshed at most every five minutes. It is never a grade.
- Short histories make every rate uncertain. The Wilson interval shows by how much.
- The verdict rules are simple by design and have not been tuned on real data.
- A past hit rate does not predict future calls. Nothing here is financial advice.
