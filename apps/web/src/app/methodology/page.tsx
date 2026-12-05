import type { Metadata } from "next";
import { CLASSIFIER, GRADING, HORIZONS, LEADERBOARD, PRICING, PRIMARY_HORIZON, VERDICT } from "@tr/core";
import { Card, PageHeader } from "@/components/ui";

export const metadata: Metadata = { title: "Methodology", description: "Exactly how calls are found, graded and ranked, and what the numbers cannot tell you." };

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="mb-8">
      <h2 className="mb-2 text-lg font-bold">{title}</h2>
      <div className="max-w-prose space-y-3 text-ink-2">{children}</div>
    </section>
  );
}

export default function MethodologyPage() {
  return (
    <>
      <PageHeader title="Methodology" lead="Every rule and threshold used on this site. The values below are read from the same configuration the pipeline runs on." />

      <Section title="1. Reading a post">
        <p>
          Posts come from links. Anyone can paste an X post link on the home page. Only the post id is taken from what was pasted. Our server then reads that one public post from X: first from the endpoint X&apos;s own embeds use, then from X&apos;s oEmbed endpoint, and from the X API only when this deployment has a token for it. The author, text and exact time come from X, not from whoever pasted the link. There is no crawling.
        </p>
        <p>A post is stored once. Checking the same link again shows the stored call and changes nothing.</p>
        <p>Follower counts are only returned by the X API. Without it they are unknown, and reach is measured by likes on an author&apos;s calls.</p>
      </Section>

      <Section title="2. Finding the coin">
        <p>
          A post must name a coin, either by $cashtag or by a Solana token (mint) address in its text or links. Code finds these, not a model. A mint address is looked up in CoinGecko&apos;s on-chain data; a cashtag is searched on CoinGecko and matched to the best-ranked coin with exactly that symbol. A name CoinGecko does not track is dropped, and a post with no confirmed coin is not graded.
        </p>
        <p>Post times are exact: X gives the time, and the post id itself encodes it to the millisecond.</p>
      </Section>

      <Section title="3. Deciding what counts as a call">
        <p>
          A post becomes a call only if it states the author&apos;s own expectation that a named coin will rise or fall. X posts carry no bullish or bearish tag, so every post is read by a model: Claude Haiku ({CLASSIFIER.model}) through the Anthropic API. It answers five bounded questions about the text: is it a call, which of the coins found in step 2 it is about, which direction, how specific, and is it a news repost.
        </p>
        <ul className="list-disc space-y-1 pl-5">
          <li>Call probability must be at least {CLASSIFIER.minCallProbability}.</li>
          <li>News-repost probability must be at most {CLASSIFIER.maxNewsRepostProbability}.</li>
          <li>The direction is used only at confidence {CLASSIFIER.minDirectionConfidence} or higher.</li>
          <li>The model picks the coin by its position in the list code built, at most {CLASSIFIER.maxCandidates} coins. It cannot name a coin of its own.</li>
          <li>If the model refuses or fails, the post is marked unclassified. It is never counted as &ldquo;not a call&rdquo;.</li>
        </ul>
        <p>The model reads text. It never produces a price, a return, a hit rate or a verdict.</p>
      </Section>

      <Section title="4. Grading">
        <p>
          A call is graded at {HORIZONS.map((h) => h.key).join(", ")} after the post. The headline figures use {PRIMARY_HORIZON}.
        </p>
        <ul className="list-disc space-y-1 pl-5">
          <li>
            <strong className="text-ink">Result</strong> is the coin's percentage move from the post to the horizon, sign-flipped for bearish calls.
          </li>
          <li>
            <strong className="text-ink">vs BTC</strong> subtracts the same stance on Bitcoin over the same window, so a bullish call in a rising market is not credited for the market.
          </li>
          <li>
            A result within ±{GRADING.flatBandPct}% is <strong className="text-ink">flat</strong>: neither hit nor miss.
          </li>
          <li>
            <strong className="text-ink">Solana tokens</strong> are priced from the one-minute candles of the token&apos;s most liquid pool, from CoinGecko&apos;s on-chain data (GeckoTerminal). Quiet minutes carry the previous price, and pools that have gone inactive are still read, so a token that died keeps its history. All three horizons are graded.
          </li>
          <li>
            <strong className="text-ink">Other listed coins</strong> are priced from CoinGecko&apos;s market chart, which is hourly for past dates on this project&apos;s plan. The nearest point within {PRICING.coingecko.toleranceMs / 60_000} minutes is used. An hourly price cannot grade a one-hour window honestly, so the 1h horizon shows &ldquo;Not graded&rdquo; for these coins.
          </li>
          <li>
            If no price lies close enough to the needed time, the outcome is recorded as <strong className="text-ink">no price</strong>, not as zero.
          </li>
        </ul>
        <p>Call pages also show the coin&apos;s price now. It is refreshed at most every five minutes and is shown for context only: it is never a grade.</p>
        <p>Every request to X, CoinGecko and Anthropic is logged with its endpoint, parameters, HTTP status and a SHA-256 hash of the response. Keys and tokens are never stored in a receipt.</p>
      </Section>

      <Section title="5. Ranking authors">
        <p>
          Hit rate is hits divided by hits plus misses. Authors are ranked by the lower bound of the 95% Wilson interval of that rate, which rewards a long consistent record over a short lucky one. An author needs {LEADERBOARD.minGradedCalls} decided calls to be ranked.
        </p>
      </Section>

      <Section title="6. The verdict">
        <p>The verdict is issued when a call is posted, from fixed rules over the author's record at that moment:</p>
        <Card className="p-4">
          <ol className="list-decimal space-y-1.5 pl-5 text-sm">
            <li>
              No decided calls on record: <strong className="text-ink">No record</strong>.
            </li>
            <li>
              Fewer than {VERDICT.minRecord} decided calls: <strong className="text-ink">Skip</strong>.
            </li>
            <li>
              Upper bound of the hit rate below {VERDICT.fadeUpperBound * 100}%: <strong className="text-ink">Fade</strong>.
            </li>
            <li>
              The coin already moved {VERDICT.lateDriftPct24h}% in 24 hours or {VERDICT.lateDriftPct1h}% in one hour in the call's direction: <strong className="text-ink">Skip</strong> (late call).
            </li>
            <li>
              Lower bound of the hit rate at or above {VERDICT.followLowerBound * 100}%, and the post gives at least a direction: <strong className="text-ink">Follow</strong>.
            </li>
            <li>
              Anything else: <strong className="text-ink">Skip</strong>.
            </li>
          </ol>
        </Card>
        <p>The home page shows how calls under each verdict actually turned out, so the rules themselves are graded in public.</p>
      </Section>

      <Section title="7. Proof on Solana">
        <p>
          Every call has a fingerprint: the SHA-256 of a fixed JSON object holding the post id, the author&apos;s handle, the post time, a hash of the post text, the coin, the direction and the entry price. The call page shows that object so anyone can recompute the hash.
        </p>
        <p>
          Any wallet can stamp a fingerprint on Solana as a memo transaction, from the call page or through the Solana Action (Blink) at <code>/api/actions/stamp/&lt;call id&gt;</code>. The signer pays the network fee; this site holds no key. Before a stamp is shown, our server reads the transaction back from the chain and checks that it succeeded and carries the right memo.
        </p>
        <p>A stamp proves that this post, with this text, existed and was priced this way no later than the transaction&apos;s time. It still holds if the post is deleted or edited afterwards.</p>
      </Section>

      <Section title="Limitations">
        <ul className="list-disc space-y-1 pl-5">
          <li>Results are before fees, slippage and funding. A small positive average may not survive trading costs.</li>
          <li>Coverage is the posts people have checked or that were seeded. An author&apos;s record is a sample of their calls, chosen by whoever supplied the links, not all of them.</li>
          <li>The free X endpoints used to read posts are undocumented or unsupported for this use and may change or stop without notice. Checking links then fails until the reader is updated; existing calls are unaffected.</li>
          <li>Follower counts are unknown unless the X API is configured, so popularity is usually measured by likes on an author&apos;s calls.</li>
          <li>A deleted or protected post cannot be read again. What remains is the stored copy and, if someone stamped it, the fingerprint on Solana.</li>
          <li>Images are not read. A call made only in a chart screenshot is missed.</li>
          <li>Listed coins have hourly prices, so their entry price can be up to {PRICING.coingecko.toleranceMs / 60_000} minutes from the post and they get no 1-hour grade.</li>
          <li>A Solana token&apos;s price is the price in one pool, its most liquid one, not a market-wide average. Thin pools can be moved by a single trade.</li>
          <li>There is no historical liquidity data, so whether a holder could actually have sold at the graded price is not checked. A &ldquo;hit&rdquo; on an illiquid token may not have been tradable.</li>
          <li>A cashtag is matched to the best-ranked coin with that symbol. A post about a lesser-known namesake is graded against the wrong coin unless it gives the contract address.</li>
          <li>The classifier&apos;s thresholds are provisional and have not yet been evaluated against hand-labelled posts. It will misread some posts.</li>
          <li>An author is identified by their X username. A renamed account starts a new record.</li>
          <li>Short histories make every rate uncertain; the plausible range shows how uncertain.</li>
          <li>The verdict rules are simple by design and have not been tuned on real data.</li>
          <li>A past hit rate does not predict future calls. Nothing here is financial advice.</li>
        </ul>
      </Section>
    </>
  );
}
