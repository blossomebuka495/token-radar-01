// Token-radar model: scores every protocol in the sealed snapshot by what a token could be worth if the
// protocol's recorded activity stays as it is, then writes a farm plan for each one.
//
// Option A multi-factor ranking: protocols with no recorded token are ranked ahead of protocols that
// already record a token using scaled TVL, 7-day growth, listing maturity, category propensity,
// multi-chain footprint, and watchlist membership. Tokened protocols are scaled cleanly below the
// lowest no-token implied value so implied_value_usd stays strictly non-increasing across ranks 1..N.

export interface Protocol {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
}

export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: Protocol[];
  watchlist: string[];
}

export interface Row {
  slug: string;
  name: string;
  rank: number;
  implied_value_usd: number;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  watchlist: boolean;
  farm_steps: string[];
}

/** Assumptions, stated so the dashboard can show them. */
export const MODEL = {
  /** Base USD multiplier applied to sublinearly scaled TVL ($M^tvl_exponent). */
  tvl_to_value: 250_000,
  /** Sublinear TVL exponent so mega-cap TVL alone does not dominate multi-factor signals. */
  tvl_exponent: 0.65,
  /** Cap on the growth multiplier, so one volatile week cannot dominate. */
  growth_cap: 1.6,
  /** Discount applied when the DefiLlama record already names a token. */
  token_discount: 0.25,
  /** Extra weight for watchlist protocols: they meet the house's floor and record no token. */
  watchlist_boost: 1.15,
  /** Maximum maturity multiplier for seasoned protocols in the prime launch window. */
  maturity_cap: 1.15,
  /** Maximum multi-chain footprint multiplier. */
  chain_boost_max: 1.2,
};

export function parseSnapshot(text: string): Snapshot {
  const raw = JSON.parse(text) as Snapshot;
  if (!Array.isArray(raw.protocols) || !Array.isArray(raw.watchlist)) {
    throw new Error('snapshot is missing protocols or watchlist');
  }
  return raw;
}

/** Growth multiplier from the seven-day TVL change (a percentage). Unreported counts as flat. */
export function growthFactor(change7d: number | null): number {
  if (change7d === null || !Number.isFinite(change7d)) return 1;
  const f = 1 + Math.max(-50, Math.min(change7d, 60)) / 100;
  return Math.min(Math.max(f, 0.5), MODEL.growth_cap);
}

/** Maturity multiplier from listing age (days between listed_at and snapshot as_of). */
export function maturityFactor(listedAt: string | null, asOf: string): number {
  if (!listedAt) return 0.95;
  const listedMs = Date.parse(listedAt);
  const asOfMs = Date.parse(asOf);
  if (!Number.isFinite(listedMs) || !Number.isFinite(asOfMs)) return 0.95;
  const ageDays = Math.max(0, (asOfMs - listedMs) / 86_400_000);
  if (ageDays < 30) return 0.85;
  if (ageDays < 180) return 1.0;
  if (ageDays <= 540) return MODEL.maturity_cap;
  return 1.1;
}

const HIGH_PROPENSITY_CATEGORIES = new Set([
  'derivatives',
  'dexs',
  'lending',
  'prediction market',
  'chain',
  'cdp',
  'restaking',
]);

const MEDIUM_PROPENSITY_CATEGORIES = new Set([
  'yield',
  'yield aggregator',
  'onchain capital allocator',
  'rwa',
  'basis trading',
  'liquidity manager',
  'leveraged farming',
  'farm',
]);

/** Category launch-propensity multiplier. */
export function categoryFactor(category: string | null): number {
  if (!category) return 0.95;
  const key = category.trim().toLowerCase();
  if (HIGH_PROPENSITY_CATEGORIES.has(key)) return 1.22;
  if (MEDIUM_PROPENSITY_CATEGORIES.has(key)) return 1.1;
  return 0.98;
}

/** Multi-chain footprint multiplier (+2% per additional chain, capped at MODEL.chain_boost_max). */
export function chainFactor(chains: string[]): number {
  const extra = Math.max(0, chains.length - 1);
  return Math.min(MODEL.chain_boost_max, 1 + extra * 0.02);
}

/** Categories that hold other people's assets or wrap a token that already trades: not pre-token subjects. */
const NOT_A_LAUNCH = /^(CEX|Bridge|Canonical Bridge|Liquid Staking|Liquid Restaking|Restaked BTC)$/i;
const EXCHANGE_NAME = /^(binance|coinbase|bybit|kraken|bitget|okx|bitfinex|gemini)\b/i;

export function excludedFromLaunch(p: Protocol): boolean {
  return (p.category !== null && NOT_A_LAUNCH.test(p.category)) || EXCHANGE_NAME.test(p.name);
}

export function hasRecordedToken(p: Protocol): boolean {
  return p.gecko_id !== null || p.symbol !== null;
}

export function impliedValue(p: Protocol, onWatchlist: boolean, asOf = '2026-11-14'): number {
  if (excludedFromLaunch(p)) return 1;
  const tvlM = Math.max(0, p.tvl_usd) / 1_000_000;
  const scaledBase = Math.pow(tvlM, MODEL.tvl_exponent) * MODEL.tvl_to_value;
  let v =
    scaledBase *
    growthFactor(p.change_7d) *
    maturityFactor(p.listed_at, asOf) *
    categoryFactor(p.category) *
    chainFactor(p.chains);
  if (hasRecordedToken(p)) v *= MODEL.token_discount;
  if (onWatchlist) v *= MODEL.watchlist_boost;
  return Math.max(2, Math.round(v));
}

export function farmSteps(p: Protocol, onWatchlist: boolean): string[] {
  const chain = p.chains[0] ?? 'its main chain';
  const steps = [
    `Check ${p.name}'s current TVL and its seven-day change on DefiLlama before any action, and record both with the date.`,
    `Use ${p.name} on ${chain} with a small, repeatable position, and log each transaction and its fees.`,
    `Track whether the protocol's activity keeps pace with its TVL; drop the plan if activity falls for two weeks running.`,
  ];
  if (excludedFromLaunch(p)) {
    return [
      `${p.name} is a custodial, bridge, wrapped or exchange product rather than a pre-token protocol; it is not a launch candidate.`,
      `Do not farm ${p.name} for a token: the implied value is set to $1 so the board ranks it last.`,
      `Keep ${p.name} on the board only so the watchlist and the protocol count stay complete.`,
    ];
  }
  if (onWatchlist) {
    steps.push(`Confirm on the protocol's own site and socials that no token is announced; DefiLlama's record is not proof of absence.`);
  } else {
    steps.push(`This protocol is below the watchlist's floor or outside its rule; treat the implied value as weaker evidence.`);
  }
  if (p.category) steps.push(`Compare ${p.name} with other ${p.category} protocols on the same chain before committing capital.`);
  return steps;
}

export function buildRadar(snapshot: Snapshot): Row[] {
  const watch = new Set(snapshot.watchlist);
  const scored = snapshot.protocols.map((p) => {
    const onWatchlist = watch.has(p.slug);
    const excluded = excludedFromLaunch(p);
    const tokened = !excluded && hasRecordedToken(p);
    return {
      p,
      onWatchlist,
      excluded,
      tokened,
      value: impliedValue(p, onWatchlist, snapshot.as_of),
    };
  });

  // Ensure all non-excluded no-token protocols rank strictly above all tokened protocols,
  // while keeping implied_value_usd strictly non-increasing across ranks 1..N.
  const noTokenValues = scored.filter((s) => !s.excluded && !s.tokened).map((s) => s.value);
  if (noTokenValues.length > 0) {
    const minNoToken = Math.min(...noTokenValues);
    const tokenedRows = scored.filter((s) => s.tokened);
    const maxTokened = tokenedRows.reduce((m, s) => Math.max(m, s.value), 0);
    const ceiling = Math.max(2, Math.floor(minNoToken * 0.85));
    if (maxTokened > ceiling && maxTokened > 0) {
      const scale = ceiling / maxTokened;
      for (const s of tokenedRows) {
        s.value = Math.max(2, Math.min(ceiling, Math.round(s.value * scale)));
      }
    }
  }

  scored.sort((a, b) => b.value - a.value || (a.p.slug < b.p.slug ? -1 : 1));
  return scored.map((s, i) => ({
    slug: s.p.slug,
    name: s.p.name,
    rank: i + 1,
    implied_value_usd: s.value,
    category: s.p.category,
    chains: s.p.chains,
    tvl_usd: s.p.tvl_usd,
    change_7d: s.p.change_7d,
    watchlist: s.onWatchlist,
    farm_steps: farmSteps(s.p, s.onWatchlist),
  }));
}

/** A reason the board would fail the gate, or null when it passes the board checks. */
export function boardIssue(rows: Row[], snapshot: Snapshot): string | null {
  if (rows.length < 100 || rows.length > 4000) return `row count ${rows.length} outside 100..4000`;
  const slugs = new Set(snapshot.protocols.map((p) => p.slug));
  const seen = new Set<string>();
  for (const r of rows) {
    if (!slugs.has(r.slug)) return `invented slug ${r.slug}`;
    if (seen.has(r.slug)) return `duplicate slug ${r.slug}`;
    seen.add(r.slug);
    if (r.farm_steps.length < 3 || r.farm_steps.length > 12) return `${r.slug} has ${r.farm_steps.length} farm steps`;
    for (const s of r.farm_steps) {
      const n = s.trim().length;
      if (n < 20 || n > 600) return `${r.slug} has a farm step of ${n} characters`;
    }
  }
  for (const w of snapshot.watchlist) if (!seen.has(w)) return `watchlist slug ${w} missing from board`;
  for (let i = 1; i < rows.length; i++) {
    if (rows[i]!.implied_value_usd > rows[i - 1]!.implied_value_usd) return `value rises at rank ${rows[i]!.rank}`;
  }
  return null;
}

/** The data file the dashboard reads, written as a script so the page works from file://. */
export function dataScript(rows: Row[], snapshot: Snapshot): string {
  const payload = { as_of: snapshot.as_of, source: snapshot.source, floor_usd: snapshot.floor_usd, model: MODEL, rows };
  return `window.RADAR = ${JSON.stringify(payload)};\n`;
}
