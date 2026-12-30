
// Dev: Vite serves the app on :5173, so API calls must cross to :8000.
// Prod: FastAPI serves both the app and the API from ONE origin, so requests
// use a relative path ("" = same domain the page loaded from).
const BASE_URL = import.meta.env.DEV ? "http://localhost:8000" : "";
interface GroupCreate {
  name: string;
  entry_fee: number;   // coins, matches the backend
  closes_at: string;   // ISO datetime string, e.g. "2026-08-01T18:00:00Z"
  is_public: boolean;  // public = anyone can find it; private = friends only
}

export type CoinPack = "small" | "medium" | "large";

export type RoomPage = {          // paginated envelope from the browse endpoints
  rooms: Room[];
  total: number;
  page: number;
  page_size: number;
};

export type Room = {              // list item (from GET /api/groups, /api/rooms/*)
  id: number;
  name: string;
  entry_fee: number;
  closes_at: string;
  is_public: boolean;
  owner_id: number;
  owner_name: string;             // email prefix, links to /users/:owner_id
  member_count: number;           // active (paid) members
  cover_url: string | null;       // owner's uploaded photo; null → generated RoomCover
};

export type RoomMember = { id: number; name: string; avatar_url: string | null };

export type RoomDetail = Room & { // from GET /api/groups/{id}
  is_open: boolean;
  pot: number;
  member_count: number;
  members: RoomMember[];
  is_member: boolean;
  is_owner: boolean;
  has_reported_cover: boolean;    // this viewer already flagged the current cover
};



// one of the benefits of typscript is that we can define the shape of responses
export type PredictResult = {
  fighter_a: string;
  fighter_b: string;
  style_a: string;
  style_b: string;
  prob_a: number;
  prob_b: number;
  pick: string;
  confidence: number;
  // Tale of the tape
  factors: {
    label: string;
    value_a: string;
    value_b: string;
    favors: string;
  }[];
  free_remaining: number | null;   // free predictions left; null = unlimited (subscriber)
};

export type CareerStage = "Early" | "Prime" | "Late";

// What the model averaged to build one side of a dream fight — shown under the
// fighter so "Prime" is never just a claim the UI is making.
export type StageMeta = {
  stage: CareerStage;
  span: string;      // "2011–2015"
  fights: number;
  avg_age: number;
  avg_elo: number;
  style: string;
};

// Same shape as PredictResult (so it renders through ResultCard) plus the two
// career-stage summaries.
export type DreamResult = PredictResult & {
  stage_a: StageMeta;
  stage_b: StageMeta;
};

/** A preset homepage dream fight: the result plus both fighters' pictures. */
export type ShowcaseFight = DreamResult & { img_a: string | null; img_b: string | null };

export async function getDreamShowcase(): Promise<ShowcaseFight[]> {
  const res = await fetch(`${BASE_URL}/api/dream/showcase`);
  if (!res.ok) throw new Error("Could not load dream fights");
  return (await res.json()).fights;
}
export type PhaseBout = {
  fight_number: number;
  opponent: string;
  won: boolean;
  event: string;
  date: string | null;    // YYYY-MM-DD
  method: string | null;  // short form: "KO R2", "UD", "SUB R1"
  adj_perf: number;
};
export type Phase = {
  fights: number;
  win_rate: number;
  perf: number;   // PERF rating for the phase, 0-99 like the rings
  opp: number;    // OPP rating for the phase, 0-99 like the rings
  bouts: PhaseBout[];
};
export type UserEvents = {
  event_id: number;
  title: string;
  date: number;
  poster: string | null;
  upcoming: boolean;   // true = event hasn't happened yet (predictions, pre-results)
}

export type TaleOfTheTape = {
  str_acc: number | null;   // %
  str_def: number | null;   // %
  td_acc: number | null;    // %
  td_def: number | null;    // %
  slpm: number | null;      // sig strikes landed / min
  sapm: number | null;      // sig strikes absorbed / min
  td_avg: number | null;    // takedowns / 15 min
  sub_avg: number | null;   // sub attempts / 15 min
  height_cm: number | null;
  reach_cm: number | null;
  stance: string | null;
};

// One fight in the career chart: how the fighter performed, and how strong the
// opponent was — both on the same 0-99 ratings as PERF and OPP.
export type TimelineFight = {
  fight_number: number;
  opponent: string;
  won: boolean;
  event: string;
  perf: number;       // PERF rating for this fight
  opp: number;        // OPP rating for this opponent
};


export type AgedWell = {
  fight_number: number;
  opponent: string;
  won: boolean;
  event: string;
  then: number;              // opponent rating on the night, 0-99 (= the chart's dot)
  peak_after: number | null; // best rating they reached later, null if never fought again
  became_champion: boolean;
  champion_years_later: number | null;  // null only when became_champion is false —
                                        // a belt won IN this fight is the result, not foresight
};

// Time since the last bout. Thresholds come from the data: 90% of consecutive
// fights fall within ~1 year, so 18 months is outside a normal rhythm and 3
// years is past the 99th percentile.
export type Activity = {
  status: "active" | "inactive" | "retired" | "unknown";
  last_fight: string | null;   // "2017-11-04"
  years_since: number | null;
};

export type CareerSummary = {
  fighter: string;
  activity: Activity;
  timeline: TimelineFight[];
  aged_well: AgedWell[];
  image_url: string | null;   // scraped UFC standing headshot
  tale_of_the_tape: TaleOfTheTape | null;
  total_fights: number;
  win_rate: number;       // percent
  avg_raw_perf: number;
  avg_adj_perf: number;
  perf_label: string;
  recent_perf: number;       // FORM: last 3 fights, same scale as avg_adj_perf
  recent_record: string;     // e.g. "2 - 1"
  avg_opp_strength: number;
  opp_label: string;
  recent_opp_strength: number;  // last-5 opposition on the same 0–100 scale
  recent_opp_label: string;
  volatility: number;
  volatility_label: string;
  career_score: number;   // CAREER, 0–99
  career_label: string;
  trajectory: string | null;
  phases: {
    early: Phase | null;              // can be null
    mid:   Phase | null;
    late:  Phase | null;
  };
  record: string;
  
};

export type Bout = {
  /** {
                        "matchup": f.matchup,
                        "fighter_a": f.fighter_a,
                        "fighter_b": f.fighter_b,
                        "odds_a": f.odds_a,
                        "odds_b": f.odds_b,
                    } */
  id: number;
  matchup: string;
  fighter_a: string;
  fighter_b: string;
  odds_a: string | null;   // can be null
  odds_b: string | null;
  img_a: string | null;
  img_b: string | null;
  // Flag image URL from ufc.com + the country name for the tooltip.
  // null on rows scraped before these columns existed.
  flag_a: string | null;
  flag_b: string | null;
  country_a: string | null;
  country_b: string | null;
  bout_order: number | null;          // 1 = main event
  card_section: string | null;        // "Main Card" | "Prelims" | "Early Prelims"
}
export type UFCEvent = {
  /**
                "title": e.title,
                "event_link": e.event_link,
                "date": e.date,
                "venue": e.venue,
                "poster": e.poster,
                "fights": [ */
  id: number;
  title: string;
  event_link: string;
  date: number;
  venue: string | null;
  poster: string | null;
  phase: "upcoming" | "in_progress" | "past";
  fights: Bout[];

}
export type NewsArticle = {
  title: string;
  url: string;
  source: string | null;
  published_at: string | null;
  image: string | null;
};
export type TopCareer = {           // shape → export type
  fighter: string;
  career_score: number;
  total_fights: number;
};

export type LoginResponse = { message: string };
export type SignupResponse = { message: string };
export type MeResponse = {
  id: number;
  email: string;
  username: string;
  avatar_url: string | null;
  subscription_status: string | null; // Stripe status: active | past_due | canceled | ...
  has_billing: boolean;               // has a Stripe Customer, so the portal can open
};

// Upload the current user's avatar (multipart). Returns the new public URL.
export async function uploadAvatar(file: File): Promise<{ avatar_url: string }> {
  const form = new FormData();
  form.append("file", file);
  const res = await fetch(`${BASE_URL}/api/me/avatar`, {
    method: "POST",
    credentials: "include",
    body: form, // no Content-Type header — the browser sets the multipart boundary
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({})); //catch the error from the backend
    throw new Error(err.detail || "Could not upload avatar"); //serve it if not defailt error message
  }
  return res.json() as Promise<{ avatar_url: string }>; // retirn it
}

export async function getPublicRooms(q = "", page = 1): Promise<RoomPage> {
  const res = await fetch(
    `${BASE_URL}/api/rooms/public?q=${encodeURIComponent(q)}&page=${page}`,
    { credentials: "include" },
  );
  if (res.status === 401) throw new AuthError("Not authenticated");
  if (!res.ok) throw new Error("Could not load public rooms");
  return res.json() as Promise<RoomPage>;
}

export async function getPrivateRooms(q = "", page = 1): Promise<RoomPage> {
  const res = await fetch(
    `${BASE_URL}/api/rooms/private?q=${encodeURIComponent(q)}&page=${page}`,
    { credentials: "include" },
  );
  if (res.status === 401) throw new AuthError("Not authenticated");
  if (!res.ok) throw new Error("Could not load private rooms");
  return res.json() as Promise<RoomPage>;
}

export async function getBalance(): Promise<number> {
  const res = await fetch(`${BASE_URL}/api/coins/balance`, {
    credentials: "include", // authed endpoint — send the cookie
  });
  if (res.status === 401) throw new AuthError("Not authenticated");
  if (!res.ok) throw new Error("Could not load balance");
  const data: { balance: number } = await res.json();
  return data.balance;
}

export async function buyCoins(pack: CoinPack): Promise<string> {
  
  const res = await fetch(`${BASE_URL}/api/coin/checkout?pack_id=${pack}`, {
    method: "POST",
    credentials: "include",
  });
  if (res.status === 401) throw new AuthError("Not authenticated");
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.detail || "Could not buy coins");
  }
  const data: { url: string } = await res.json();
  return data.url;
}

export type TotwPlayer = {
  fighter: string;
  won: boolean;
  opponent: string;
  method: string | null;        // "UD", "SUB R4", "TKO R1"
  event: string;
  date: string;                 // YYYY-MM-DD
  division: string | null;
  night: number;                // that fight's performance, 0-100
  career_score: number;         // integer, rounded like CareerScoreChip
  career_delta: number | null;  // change from before this fight; null = debut
  form: number;                 // FORM after this fight, integer like the card's FORM dot
  form_delta: number | null;    // change from before this fight; null = debut
  record: string;
  image_url: string | null;
  flag_url: string | null;
  country: string | null;
};

export type Totw = { week_start: string; week_end: string; events: string[]; team: TotwPlayer[] };

export async function getTotw(): Promise<Totw | null> {
  const res = await fetch(`${BASE_URL}/api/totw`);
  if (!res.ok) throw new Error("Could not load Fighters of the Week");
  const data: { totw: Totw | null } = await res.json();
  return data.totw;
}

export type Intro = {
  rank: number | null;   // world-leaderboard position; null = unranked (< 3 settled picks)
  settled: number;
  correct: number;
  next: {
    id: number;
    title: string;
    date: number;        // unix seconds
    phase: "upcoming" | "in_progress" | "past";
    fights: number;
    picked: number;      // how many of this card's fights the user has picked
    settled: number;     // ...of those, how many have results
    correct: number;
  } | null;
};

export async function getIntro(): Promise<Intro> {
  const res = await fetch(`${BASE_URL}/api/me/intro`, { credentials: "include" });
  if (res.status === 401) throw new AuthError("Not authenticated");
  if (!res.ok) throw new Error("Could not load intro");
  return res.json();
}

export type BillingSummary = {
  status: string | null;            // Stripe status we store: active | past_due | canceled | ...
  free_left: number;
  free_limit: number;
  price_label: string;              // "$10 / month"
  period_end: number | null;        // unix seconds — next renewal, or when access ends
  cancel_at_period_end: boolean;    // cancelled, but still active until period_end
  card: { brand: string; last4: string } | null;
};

export async function getBillingSummary(): Promise<BillingSummary> {
  const res = await fetch(`${BASE_URL}/api/billing/summary`, { credentials: "include" });
  if (res.status === 401) throw new AuthError("Not authenticated");
  if (!res.ok) throw new Error("Could not load your plan");
  return res.json();
}

export async function openBillingPortal(): Promise<string> {
  // Stripe-hosted page to cancel / update card / view invoices; returns its URL
  const res = await fetch(`${BASE_URL}/api/billing/portal`, {
    method: "POST",
    credentials: "include",
  });
  if (res.status === 401) throw new AuthError("Not authenticated");
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.detail || "Could not open billing portal");
  }
  const data: { url: string } = await res.json();
  return data.url;
}

export async function startSubscription(): Promise<string> {
  // opens a $10/mo subscription checkout; returns the Stripe URL to redirect to
  const res = await fetch(`${BASE_URL}/api/billing/checkout`, {
    method: "POST",
    credentials: "include",
  });
  if (res.status === 401) throw new AuthError("Not authenticated");
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.detail || "Could not start subscription");
  }
  const data: { url: string } = await res.json();
  return data.url;
}

export async function getMyRooms(): Promise<Room[]> {
  const res = await fetch(`${BASE_URL}/api/groups`, {
    credentials: "include",
  });
  if (res.status === 401) throw new AuthError("Not authenticated");
  if (!res.ok) throw new Error("Could not load rooms");
  const data: { groups: Room[] } = await res.json();
  return data.groups;
}

export async function createRoom(body: GroupCreate): Promise<Room> {
  const res = await fetch(`${BASE_URL}/api/groups`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "include",
    body: JSON.stringify(body),
  });
  if (res.status === 401) throw new AuthError("Not authenticated");
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.detail || "Could not create room");
  }
  return res.json() as Promise<Room>;
}

export async function getRoom(id: number): Promise<RoomDetail> {
  const res = await fetch(`${BASE_URL}/api/groups/${id}`, {
    credentials: "include",
  });
  if (res.status === 401) throw new AuthError("Not authenticated");
  if (!res.ok) throw new Error("Could not load room");
  return res.json() as Promise<RoomDetail>; // endpoint returns the object directly
}

// Upload (or replace) a room's cover photo — owner only. The backend resizes it,
// so phone photos straight off the camera are fine (up to 10 MB).
export async function uploadRoomCover(id: number, file: File): Promise<{ cover_url: string }> {
  const form = new FormData();
  form.append("file", file);
  const res = await fetch(`${BASE_URL}/api/groups/${id}/cover`, {
    method: "POST",
    credentials: "include",
    body: form, // no Content-Type header — the browser sets the multipart boundary
  });
  if (res.status === 401) throw new AuthError("Not authenticated");
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.detail || "Could not upload cover");
  }
  return res.json() as Promise<{ cover_url: string }>;
}

// Flag a room's cover. cover_removed = this report was the one that took it down.
export async function reportRoomCover(id: number): Promise<{ cover_removed: boolean }> {
  const res = await fetch(`${BASE_URL}/api/groups/${id}/cover/report`, {
    method: "POST",
    credentials: "include",
  });
  if (res.status === 401) throw new AuthError("Not authenticated");
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.detail || "Could not report cover");
  }
  return res.json() as Promise<{ cover_removed: boolean }>;
}

export async function joinRoom(id: number): Promise<void> {
  const res = await fetch(`${BASE_URL}/api/groups/${id}/join`, {
    method: "POST",
    credentials: "include",
  });
  if (res.status === 401) throw new AuthError("Not authenticated");
  if (!res.ok) {
    // backend explains WHY (not enough coins / closed / already in) — surface it
    const err = await res.json().catch(() => ({}));
    throw new Error(err.detail || "Could not join room");
  }
}

export async function getRoomLeaderboard(id: number): Promise<LeaderboardRow[]> {
  const res = await fetch(`${BASE_URL}/api/groups/${id}/leaderboard`, {
    credentials: "include",
  });
  if (res.status === 401) throw new AuthError("Not authenticated");
  if (!res.ok) throw new Error("Could not load room leaderboard");
  const data: { leaderboard: LeaderboardRow[] } = await res.json();
  return data.leaderboard;
}
export async function getUpcomingEvents(): Promise<UFCEvent[]> {
  const res = await fetch(`${BASE_URL}/api/events/upcoming`);
  if (!res.ok) throw new Error("Could not load events");
  const data: { events: UFCEvent[] } = await res.json();
  return data.events;
}

export type PunditVoter = {
  username: string;
  avatar_url: string | null;
  picked: string;               // always one of the fight's two corner names
  video_id: string | null;      // the video the pick was extracted from
  video_url: string | null;
};

export type PunditFightPicks = {
  a_votes: number;
  b_votes: number;
  voters: PunditVoter[];
};

export type EventPunditPicks = {
  event_id: number;
  phase: "upcoming" | "in_progress" | "past";
  // false until picks lock for this card — the server withholds the data,
  // it isn't just hidden in the UI
  revealed: boolean;
  roster: number;                              // pundits tracked, for "3 of 5"
  picks: Record<string, PunditFightPicks>;     // keyed by fight id (JSON keys are strings)
};

export async function getEventPunditPicks(eventId: number): Promise<EventPunditPicks> {
  const res = await fetch(`${BASE_URL}/api/events/${eventId}/pundit-picks`);
  if (!res.ok) throw new Error("Could not load pundit picks");
  return res.json();
}

export async function getCareerSummary(fighter: string): Promise<CareerSummary> {
  const res = await  fetch(`${BASE_URL}/api/fighters/${encodeURIComponent(fighter)}/career`);
  if (!res.ok) throw new Error("Could not load career summary");
  const data: CareerSummary = await res.json();
  return data;
}

// Latest news for a query like a fighter. The backend call newsapiu
export async function getNews(q: string): Promise<NewsArticle[]> {
  const res = await fetch(`${BASE_URL}/api/news?q=${encodeURIComponent(q)}`); // make it url safe
  if (!res.ok) throw new Error("Could not load news");
  const data: { query: string; articles: NewsArticle[] } = await res.json();
  return data.articles;
}

export type Video = {
  video_id: string;
  title: string;
  thumbnail: string | null;
  channel_title: string | null;
  published_at: string | null;
};

// Prediction videos from the YouTube channel (already filtered + cached backend).
export async function getVideos(): Promise<Video[]> {
  const res = await fetch(`${BASE_URL}/api/videos`);
  if (!res.ok) return []; // tile just stays empty if unconfigured/unavailable
  const data: { videos: Video[] } = await res.json();
  return data.videos;
}

export type NotableUser = {
  id: number;
  username: string;
  avatar_url: string | null;
  winrate: number | null;      // % over settled picks, or null
  fights_settled: number;
  picks_made: number;
  have_youtube: boolean;
  youtube_channel_id: string | null;
};

export async function getNotable(): Promise<NotableUser[]> {
  const res = await fetch(`${BASE_URL}/api/notable`);
  if (!res.ok) return [];
  const data: { notable: NotableUser[] } = await res.json();
  return data.notable;
}

// ── Pundit consensus for the next event's MAIN EVENT ────────────────────────
// Backed by GET /api/consensus/next (public). Any of the three can be null:
// event null = no upcoming card; fight null = main event couldn't be matched;
// consensus.voted 0 = no pundits have posted yet ("picks coming in").
export type ConsensusVoter = {
  username: string;
  avatar_url: string | null;
  picked: string;          // the corner they picked (fighter_a or fighter_b)
};

export type NextConsensus = {
  event: { id: number; title: string; date: number; poster: string | null } | null;
  fight: {
    id: number;
    fighter_a: string;
    fighter_b: string;
    img_a: string | null;
    img_b: string | null;
    odds_a: string | null;
    odds_b: string | null;
  } | null;
  consensus: {
    roster: number;        
    voted: number;        
    a_votes: number;
    b_votes: number;
    a_pct: number;         
    b_pct: number;
    lean: string | null;   
    voters: ConsensusVoter[];
  } | null;
};

export async function getNextConsensus(): Promise<NextConsensus> {
  const res = await fetch(`${BASE_URL}/api/consensus/next`);
  if (!res.ok) throw new Error("Could not load consensus");
  return res.json() as Promise<NextConsensus>;
}

// Fetch the list of fighter names for the dropdowns.
// One card on the Fighters page. Numbers are null for a UFC debutant (no
// career data) — render "UFC debut", never zeros.
export type FighterCardData = {
  name: string;
  image_url: string | null;     // event headshot, ufc.com, or Commons; null → placeholder
  // Wikimedia Commons photos must be credited; null for UFC images
  image_credit: { author: string | null; license: string; url: string } | null;
  // from the most recent scraped event card; null for anyone not on one (legends)
  flag_url: string | null;
  country: string | null;
  career_score: number | null;  // 0-100, same chip as the event page
  record: string | null;        // "wins - losses"
  division: string | null;
  overall_perf: number | null;  // 0-100, same as the profile's career rings
  overall_opp: number | null;
  recent_perf: number | null;   // last 3 fights
  // the stat they're best at relative to the roster (chosen by percentile).
  // The bar is drawn from `value` with lib/statScale (same as the profile);
  // display is the real figure; top_pct is "Top X%" of fighters with 5+ UFC fights.
  best_metric: {
    key: string;
    label: string;
    value: number;
    display: string;
    percentile: number;
    top_pct: number;
  } | null;
  // leaderboard cards only: the list's own stat, shown instead of best_metric.
  // fill is the bar (0-100); note is the line under it ("Last 3: 2 - 1").
  highlight?: {
    label: string;
    value: number;
    display: string;
    fill: number;
    note: string;
  };
};

export type Leaderboard = {
  key: string;
  title: string;
  meta: string;
  fighters: FighterCardData[];   // ranked, #1 first
};

export type BrowseFighters = {
  next_card: {
    event: { id: number; title: string; date: number; event_link: string };
    fighters: FighterCardData[];   // whole card, bout order (main event first)
  } | null;
  top_careers: FighterCardData[];
  leaderboards: Leaderboard[];
};

export async function getBrowseFighters(): Promise<BrowseFighters> {
  const res = await fetch(`${BASE_URL}/api/fighters/browse`);
  if (!res.ok) throw new Error("Could not load fighters");
  return res.json() as Promise<BrowseFighters>;
}

export async function getFighters(): Promise<string[]> {
  const res = await fetch(`${BASE_URL}/api/fighters`);
  if (!res.ok) throw new Error("Could not load fighters");
  const data: { fighters: string[] } = await res.json();
  return data.fighters;
}

// Shorter than getFighters(): only fighters with enough UFC bouts to split into
// three career stages, so the dream picker can't offer someone /api/dream would
// then reject.
export async function getDreamFighters(): Promise<string[]> {
  const res = await fetch(`${BASE_URL}/api/dream/fighters`);
  if (!res.ok) throw new Error("Could not load fighters");
  const data: { fighters: string[] } = await res.json();
  return data.fighters;
}

export async function dreamFight(
  fighterA: string,
  stageA: CareerStage,
  fighterB: string,
  stageB: CareerStage,
): Promise<DreamResult> {
  const res = await fetch(`${BASE_URL}/api/dream`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      fighter_a: fighterA, stage_a: stageA,
      fighter_b: fighterB, stage_b: stageB,
    }),
    credentials: "include",
  });
  if (res.status === 401) throw new AuthError("Not authenticated");
  if (res.status === 402) {
    const err = await res.json().catch(() => ({}));
    throw new PaywallError(err.detail || "You've used your free predictions.");
  }
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.detail || "Dream fight failed");
  }
  return res.json() as Promise<DreamResult>;
}
export async function get_user_past_events(userId: number): Promise<UserEvents[]> {
  const res = await fetch(`${BASE_URL}/api/users/${userId}/events`, {
    credentials: "include", // endpoint requires the auth cookie
  });
  if (!res.ok) throw new Error("Could not load events");
  const data: { events: UserEvents[] } = await res.json();
  return data.events;
}

// One fight in a user's event breakdown: who they picked, who won, did they nail it.
export type UserEventFight = {
  event_id: number;
  matchup: string;
  fighter_a: string;
  fighter_b: string;
  img_a: string | null;
  img_b: string | null;
  picked: string;
  winner: string | null;   // null until the fight is settled
  correct: boolean;
};

// A user's stats for one event: summary numbers + the per-fight breakdown.
export type UserEventStats = {
  user_id: number;
  event_id: number | null;
  picks_made: number;
  fights_settled: number;
  correct: number;
  winrate: number | null;  // null until at least one fight settles
  fights: UserEventFight[];
};

export async function getUserEventStats(
  userId: number,
  eventId: number,
): Promise<UserEventStats> {
  const res = await fetch(
    `${BASE_URL}/api/users/${userId}/stats?event_id=${eventId}`,
    { credentials: "include" }, // endpoint requires the auth cookie
  );
  if (!res.ok) throw new Error("Could not load event stats");
  return res.json() as Promise<UserEventStats>;
}

export type NotableUserPicks = {
  id: number;
  matchup: string;
  fighter_a: string;
  fighter_b: string;
  img_a: string | null;
  img_b: string | null;
  odds_a: string | null;
  odds_b: string | null;
  picked: string | null;        // null = pundit made no pick for this fight
  winner: string | null;        // null until the fight is settled
  settled: boolean;
  correct: boolean | null;      // null when unsettled or no pick was made
};

export type EventCard = {
  user: {
    id: number;
    username: string;
    avatar_url: string | null;
    have_youtube: boolean;
    youtube_channel_id: string | null;
  };
  event: {
    id: number;
    title: string;
    date: number;               // unix seconds
    venue: string | null;
    poster: string | null;
  };
  source_video: { video_id: string; url: string } | null;
  summary: {
    picks_made: number;
    fights_settled: number;
    correct: number;
    winrate: number | null;     // null until at least one fight settles
  };
  fights: NotableUserPicks[];
};

export async function getUserEventCard(
  userId: number,
  eventId: number,
): Promise<EventCard> {
  const res = await fetch(
    `${BASE_URL}/api/users/${userId}/events/${eventId}/card`,
    { credentials: "include" }, // endpoint requires the auth cookie
  );
  if (!res.ok) throw new Error("Could not load event card");
  return res.json() as Promise<EventCard>;
}

// A user's full profile — identity, overall stats, world rank, and highlights.
export type UserProfile = {
  id: number;
  name: string;
  avatar_url: string | null;            // null → Avatar shows initials fallback
  member_since: number | null;          // unix seconds
  stats: {
    total_picks: number;
    settled: number;
    correct: number;
    winrate: number | null;
  };
  world_rank: { rank: number; total_ranked: number } | null;  // null if unranked
  friends_count: number;
  events_count: number;
  recent_form: string[];               
  current_streak: { type: "win" | "loss"; count: number } | null;
  best_event: {
    event_id: number;
    title: string;
    correct: number;
    of: number;
    winrate: number;
  } | null;
};

export async function getUserProfile(userId: number): Promise<UserProfile> {
  const res = await fetch(`${BASE_URL}/api/users/${userId}/profile`, {
    credentials: "include", // endpoint requires the auth cookie
  });
  if (!res.ok) throw new Error("Could not load profile");
  return res.json() as Promise<UserProfile>;
}

export async function predict(
  fighterA: string,
  fighterB: string,
): Promise<PredictResult> { // the odel is expecting the return type to be PredictResult, that is the promise
  const res = await fetch(`${BASE_URL}/api/predict`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ fighter_a: fighterA, fighter_b: fighterB }),
    credentials: "include", //tell the browser to imnclude the cookie
  });
  if (res.status === 402) {
    // free predictions used up — a distinct error so the page can show a paywall
    const err = await res.json().catch(() => ({}));
    throw new PaywallError(err.detail || "You've used your free predictions.");
  }
  if (!res.ok) {
    // FastAPI puts error text in `detail`.
    const err = await res.json().catch(() => ({}));
    throw new Error(err.detail || "Prediction failed");
  }
  return res.json() as Promise<PredictResult>;
}

// front end function that calls the backend, 
//backend verifies password and creates token
export async function login(username : string, password : string): Promise<LoginResponse> {
  //fetch from backend, wait for response
  const res = await fetch(`${BASE_URL}/api/login`, {
    method: "POST", //sending to backend server
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username: username, password: password }),
    credentials: "include", //  accept and   store the httpOnly cookie the server sets
  });
  if (!res.ok) {
    // FastAPI puts error text in `detail`.
    const err = await res.json().catch(() => ({}));
    throw new Error(err.detail || "Login failed");
  }
  return res.json() as Promise<LoginResponse>;
  
}
 export async function signup(email : string, username : string, password : string): Promise<SignupResponse> {
  //fetch from backend, wait for response
  const res = await fetch(`${BASE_URL}/api/sign_up`, {
    method: "POST", //sending to backend server
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: email, username: username, password: password }),
  });
  if (!res.ok) {
    // FastAPI puts error text in `detail`.
    const err = await res.json().catch(() => ({}));
    throw new Error(err.detail || "Signup failed");
  }
  return res.json() as Promise<SignupResponse>;

}


export async function me(): Promise<MeResponse> {
  const res = await fetch(`${BASE_URL}/api/me`, {
    credentials: "include", // send the cookie so the backend can identify us
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.detail || "Not authenticated");
  }
  return res.json() as Promise<MeResponse>;
}
// Thrown when an action needs a logged-in user. The UI catches this to redirect to login.
export class AuthError extends Error {}
export class PaywallError extends Error {}   // thrown on 402: free predictions used up

// Create or update the current user's pick for a fight. Needs the auth cookie.
export async function makePick(fightId: number, picked: string): Promise<void> {
  const res = await fetch(`${BASE_URL}/api/picks`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "include",
    body: JSON.stringify({ fight_id: fightId, picked }),
  });
  if (res.status === 401) throw new AuthError("Not authenticated");
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.detail || "Could not save pick");
  }
}

// Un-pick: remove the current user's pick for a fight. Needs the auth cookie.
export async function clearPick(fightId: number): Promise<void> {
  const res = await fetch(`${BASE_URL}/api/picks/${fightId}`, {
    method: "DELETE",
    credentials: "include",
  });
  if (res.status === 401) throw new AuthError("Not authenticated");
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.detail || "Could not clear pick");
  }
}

// The current user's picks as { fight_id: picked }. Returns {} when logged out.
export async function getMyPicks(): Promise<Record<number, string>> {
  const res = await fetch(`${BASE_URL}/api/picks/me`, { credentials: "include" });
  if (!res.ok) return {};
  const data: { picks: Record<number, string> } = await res.json();
  return data.picks;
}

// clear the auth cookie server-side
export async function logout(): Promise<void> {
  await fetch(`${BASE_URL}/api/logout`, { method: "POST", credentials: "include" });
}

// One row of the worldwide leaderboard. winrate is null until fights settle.
export type LeaderboardRow = {
  id: number;          // user id — used to send a friend invite from a card
  name: string;
  avatar_url: string | null;   // null → Avatar shows initials fallback
  total_picks: number;
  settled: number;
  correct: number;
  winrate: number | null;
  points: number;      // room score: 10 per correct pick (rooms rank by this)
};

export async function getLeaderboard(): Promise<LeaderboardRow[]> {
  const res = await fetch(`${BASE_URL}/api/leaderboard`);
  if (!res.ok) throw new Error("Could not load leaderboard");
  const data: { leaderboard: LeaderboardRow[] } = await res.json();
  return data.leaderboard;
}


export type Friend = { id: number; username: string };
export type PendingInvite = { invite_id: number; from: string };

// invite by email (Friends page) or by user_id (from a card)
export async function inviteFriend(body: { email?: string; user_id?: number }): Promise<void> {
  const res = await fetch(`${BASE_URL}/api/friends/invite`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "include",
    body: JSON.stringify(body),
  });
  if (res.status === 401) throw new AuthError("Not authenticated");
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.detail || "Could not send invite");
  }
}

export async function acceptInvite(id: number): Promise<void> {
  const res = await fetch(`${BASE_URL}/api/friends/${id}/accept`, {
    method: "POST",
    credentials: "include",
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.detail || "Could not accept invite");
  }
}

export async function declineInvite(id: number): Promise<void> {
  const res = await fetch(`${BASE_URL}/api/friends/${id}/decline`, {
    method: "POST",
    credentials: "include",
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.detail || "Could not decline invite");
  }
}

export async function getFriends(): Promise<Friend[]> {
  const res = await fetch(`${BASE_URL}/api/friends`, { credentials: "include" });
  if (!res.ok) return [];
  const data: { friends: Friend[] } = await res.json();
  return data.friends;
}

export async function getPending(): Promise<PendingInvite[]> {
  const res = await fetch(`${BASE_URL}/api/friends/pending`, { credentials: "include" });
  if (!res.ok) return [];
  const data: { pending: PendingInvite[] } = await res.json();
  return data.pending;
}

export async function getTopCareers(n = 10): Promise<TopCareer[]> {
  const res = await fetch(`${BASE_URL}/api/careers/top?n=${n}`);
  const data = await res.json();
  return data.careers;           // assert the shape via the return type
}

// ── Event comments ────────────────────────────────────────────────────────────

export type CommentAuthor = { id: number; username: string; avatar_url: string | null };

export type Comment = {
  id: number;
  parent_id: number | null;
  body: string | null;        // null when the comment has been deleted
  deleted: boolean;
  created_at: string;
  user: CommentAuthor | null; // null when deleted — the author is stripped too
  likes: number;
  dislikes: number;
  my_vote: number;            // -1 | 0 | 1, this viewer's own vote
  // Only top-level comments carry this. Replies never nest further, so the
  // optional marker is the type telling you the tree is exactly two deep.
  replies?: Comment[];
};

export type CommentPage = {
  comments: Comment[];          // top-level, newest first, replies attached
  has_more: boolean;
  next_before_id: number | null; // pass back as beforeId to load older
};

export type CommentsSince = {
  comments: Comment[];          // FLAT: top-level and replies mixed together
  has_more: boolean;
  latest_id: number;            // echoes sinceId back when nothing is new
};

// One page of comments. Omit beforeId for the newest page; pass the previous
// response's next_before_id to walk backwards. Cursor, not offset — comments
// grow at the head, so an offset page 2 would re-serve rows from page 1.
export async function getComments(eventId: number, beforeId?: number | null): Promise<CommentPage> {
  const cursor = beforeId ? `&before_id=${beforeId}` : "";
  const res = await fetch(`${BASE_URL}/api/events/${eventId}/comments?limit=20${cursor}`, {
    credentials: "include",
  });
  if (res.status === 401) throw new AuthError("Not authenticated");
  if (!res.ok) throw new Error("Could not load comments");
  return res.json() as Promise<CommentPage>;
}

// Poll for anything newer than what we already have.
// IMPORTANT: sinceId must be the highest id across EVERY comment received,
// replies included — not just the top-level ones. Replies have higher ids than
// the parent they hang under, so taking the max of top-level ids alone makes
// every poll re-deliver the same replies forever.
export async function getCommentsSince(eventId: number, sinceId: number): Promise<CommentsSince> {
  const res = await fetch(
    `${BASE_URL}/api/events/${eventId}/comments/since?since_id=${sinceId}`,
    { credentials: "include" },
  );
  if (res.status === 401) throw new AuthError("Not authenticated");
  if (!res.ok) throw new Error("Could not load new comments");
  return res.json() as Promise<CommentsSince>;
}

// Post a comment, or a reply when parentId is given. Replying to a reply is
// allowed — the backend re-points it at the thread root.
export async function postComment(
  eventId: number,
  body: string,
  parentId?: number | null,
): Promise<Comment> {
  const res = await fetch(`${BASE_URL}/api/events/${eventId}/comments`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "include",
    body: JSON.stringify({ body, parent_id: parentId ?? null }),
  });
  if (res.status === 401) throw new AuthError("Not authenticated");
  if (!res.ok) {
    // 429 (rate limited) and 400 (empty body) both carry a useful `detail`.
    const err = await res.json().catch(() => ({}));
    throw new Error(err.detail || "Could not post comment");
  }
  return res.json() as Promise<Comment>;
}

// Soft delete — the row survives so replies keep their parent. Author only.
export async function deleteComment(commentId: number): Promise<void> {
  const res = await fetch(`${BASE_URL}/api/comments/${commentId}`, {
    method: "DELETE",
    credentials: "include",
  });
  if (res.status === 401) throw new AuthError("Not authenticated");
  if (!res.ok) throw new Error("Could not delete comment");
}

// value: 1 like, -1 dislike, 0 clears. Idempotent — the DB allows one vote per
// user per comment, so sending 1 twice still leaves one like.
export async function voteComment(
  commentId: number,
  value: 1 | -1 | 0,
): Promise<{ id: number; likes: number; dislikes: number; my_vote: number }> {
  const res = await fetch(`${BASE_URL}/api/comments/${commentId}/vote`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "include",
    body: JSON.stringify({ value }),
  });
  if (res.status === 401) throw new AuthError("Not authenticated");
  if (!res.ok) throw new Error("Could not vote");
  return res.json();
}


// ── Fighter tags (form / quality badges on the event card) ────────────────────

export type FighterTag = {
  career_score: number;   // CAREER, 0-99, the headline number
  recent_form: number;    // FORM, 0-99: last 3 fights, latest counts most
  overall_opp: number;    // OPP, 0-99: opposition across the career
  strength_iq: number;    // 0-99, opposition over the last 5 (the gauntlet's stat)
  opp_record: string;     // W-L over those same last 5, e.g. "3 - 2"
  total_fights: number;   // a count, not a score — never coloured
  recent_record: string;  // e.g. "4 - 1"
};

// null for anyone absent from the career CSVs — debutants, short-notice
// replacements. Render nothing for them rather than zeros.
export type FighterTags = Record<string, FighterTag | null>;

export async function getFighterTags(eventId: number): Promise<FighterTags> {
  const res = await fetch(`${BASE_URL}/api/events/${eventId}/fighter-tags`);
  if (!res.ok) throw new Error("Could not load fighter tags");
  const data: { tags: FighterTags } = await res.json();
  return data.tags;
}


// ── Fighter bio (LLM-written career rundown) ─────────────────────────────────

export type FighterBio = {
  body: string | null;
  cached?: boolean;
  /** true when generation failed and this is the previous text — a bio one
   *  fight out of date, which still beats an empty section. */
  stale?: boolean;
  fights?: number;
  reason?: string;
};

// Separate from getCareerSummary on purpose: a cache miss takes ~15s to
// generate, and the profile must render its numbers without waiting.
export async function getFighterBio(name: string): Promise<FighterBio> {
  const res = await fetch(`${BASE_URL}/api/fighters/${encodeURIComponent(name)}/bio`);
  if (!res.ok) throw new Error("Could not load bio");
  return res.json() as Promise<FighterBio>;
}

// Bout Brain's record on past fights it never trained on (the temporal
// hold-out). Decided fights only; picks are the latest ones, newest first,
// wins and misses alike.
export type BoutBrainPick = {
  event: string;
  date: string;          // YYYY-MM-DD
  fighter_a: string;
  fighter_b: string;
  pick: string;
  winner: string;
  confidence: number;    // 50-100, how sure it was of its pick
  correct: boolean;
};

export type BoutBrainRecord = {
  accuracy: number;      // % right
  fights: number;
  events: number;
  trained_on: number;    // fights it learned from (all older than these)
  from: string;
  to: string;
  confident: { fights: number; accuracy: number | null };   // picks at 70%+
  // the score's record by band (50-59, 60-69, 70-79, 80+); every decided
  // fight falls in exactly one, so they add up to the whole record
  bands: ScoreBand[];
  picks: BoutBrainPick[];
};

export type ScoreBand = {
  label: string;
  picks: number;
  correct: number;
  accuracy: number | null;   // null for an empty band
};

export async function getBoutBrainRecord(): Promise<BoutBrainRecord> {
  const res = await fetch(`${BASE_URL}/api/bout-brain/record`);
  if (!res.ok) throw new Error("Could not load the model's record");
  return res.json() as Promise<BoutBrainRecord>;
}

// Every past pick in Bout Brain's record, grouped by event, newest first.
export type BoutBrainEvent = {
  event: string;
  date: string;          // YYYY-MM-DD
  correct: number;
  fights: number;
  picks: BoutBrainPick[];
};

export type BoutBrainPicks = Pick<
  BoutBrainRecord, "accuracy" | "fights" | "events" | "trained_on" | "from" | "to" | "confident" | "bands"
> & { by_event: BoutBrainEvent[] };

export async function getBoutBrainPicks(): Promise<BoutBrainPicks> {
  const res = await fetch(`${BASE_URL}/api/bout-brain/picks`);
  if (!res.ok) throw new Error("Could not load Bout Brain's picks");
  return res.json() as Promise<BoutBrainPicks>;
}

// Ask Bout Brain: one question about one matchup, answered from our stats.
export type BoutAskMeta = {
  suggested: string[];
  remaining: number;
  limit: number;
  period: "day" | "week";
  sub_limit: number;
  subscribed: boolean;
};

export type BoutAnswer = {
  question: string;
  answer: string;
  edge: "a" | "b" | "even" | "unknown";
  remaining: number;
  cached: boolean;
};

export async function getBoutAskMeta(): Promise<BoutAskMeta> {
  const res = await fetch(`${BASE_URL}/api/bout/ask`, { credentials: "include" });
  if (res.status === 401) throw new AuthError("Not authenticated");
  if (!res.ok) throw new Error("Could not load questions");
  return res.json();
}

export async function askBout(fighterA: string, fighterB: string, question: string): Promise<BoutAnswer> {
  const res = await fetch(`${BASE_URL}/api/bout/ask`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ fighter_a: fighterA, fighter_b: fighterB, question }),
    credentials: "include",
  });
  if (res.status === 401) throw new AuthError("Not authenticated");
  if (res.status === 402) {
    const err = await res.json().catch(() => ({}));
    throw new PaywallError(err.detail || "Out of free questions this week.");
  }
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(typeof err.detail === "string" ? err.detail : "Bout Brain couldn't answer that.");
  }
  return res.json();
}

// An event's poster, re-served from our own domain so a canvas can draw it
// and still export (the share-picks image).
export function eventPosterUrl(eventId: number): string {
  return `${BASE_URL}/api/events/${eventId}/poster`;
}

/** Bout Brain's confidence across one upcoming card: totals only, never the
 *  picks themselves (those are the paid product). tier is null while the card
 *  has fewer than 5 bouts it can rate. */
export type CardMeter = {
  event_id: number;
  total: number;          // live bouts on the card
  rated: number;          // bouts the model could score (debuts can't be)
  average: number | null; // mean confidence across rated bouts, 50 to 100
  high: number;           // 70+ picks
  mid: number;            // 60 to 69
  low: number;            // under 60
  tier: "high" | "mixed" | "chaos" | null;
  high_record: number | null; // how 70+ picks have done on the record, %
};

// one request shared by every meter on the page
let cardMetersPromise: Promise<Record<number, CardMeter>> | null = null;

export function getCardMeters(): Promise<Record<number, CardMeter>> {
  cardMetersPromise ??= fetch(`${BASE_URL}/api/bout-brain/cards`)
    .then((res) => {
      if (!res.ok) throw new Error("Could not load card confidence");
      return res.json() as Promise<{ cards: CardMeter[] }>;
    })
    .then((d) => Object.fromEntries(d.cards.map((c) => [c.event_id, c])))
    .catch((e) => {
      cardMetersPromise = null; // let the next page try again
      throw e;
    });
  return cardMetersPromise;
}

// ---- Pundits: league table + profile ----
export type PunditSummary = {
  id: number;
  username: string;
  avatar_url: string | null;
  youtube_channel_id: string | null;
  correct: number;
  settled: number;
  winrate: number | null;
  streak: number;                 // +3 = three right in a row, -2 = two wrong
  cards: number;
  last_card: { title: string; correct: number; settled: number } | null;
};

export type PunditPick = {
  fight_id: number;
  fighter_a: string;
  fighter_b: string;
  picked: string;
  winner: string | null;
  settled: boolean;
  correct: boolean | null;
  video_seconds: number | null;   // where in the video they make the call
};

export type PunditCard = {
  event_id: number;
  title: string;
  date: number | null;
  poster: string | null;
  video_id: string | null;
  picks: PunditPick[];
  correct: number;
  settled: number;
};

export type PunditProfile = PunditSummary & { cards_detail: PunditCard[] };

export type PunditVideo = {
  video_id: string;
  pundit_id: number;
  username: string;
  avatar_url: string | null;
  event_title: string;
  date: number | null;
  picks: number;
  settled: number;
  correct: number;
};

export type PunditHub = {
  pundits: PunditSummary[];
  recent_videos: PunditVideo[];
  consensus: {
    pooled_rate: number | null; pooled: number;
    majority_rate: number | null; majority: number;
    unanimous_rate: number | null; unanimous: number;
  };
  /** latest fights where most pundits picked the loser */
  burned: { fight_id: number; event_title: string; date: number | null; winner: string; picked: string; for: number; total: number }[];
  next_card: {
    event_title: string;
    date: number | null;
    fights: { fight_id: number; fighter_a: string; fighter_b: string; a: number; b: number }[];
  } | null;
};

export async function getPundits(): Promise<PunditHub> {
  const res = await fetch(`${BASE_URL}/api/pundits`);
  if (!res.ok) throw new Error("Could not load pundits");
  return res.json();
}

export async function getPundit(id: number): Promise<PunditProfile> {
  const res = await fetch(`${BASE_URL}/api/pundits/${id}`);
  if (!res.ok) throw new Error("Could not load this pundit");
  return res.json();
}

// ---- Pundit applications ----
export type PunditApplication = {
  id: number;
  channel_id: string;
  channel_title: string | null;
  code: string;
  status: "unverified" | "pending" | "approved" | "rejected";
};

async function jsonOrThrow<T>(res: Response, fallback: string): Promise<T> {
  if (res.status === 401) throw new AuthError("Not authenticated");
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.detail || fallback);
  }
  return res.json() as Promise<T>;
}

export async function getMyPunditApplication(): Promise<{ application: PunditApplication | null; is_pundit: boolean }> {
  const res = await fetch(`${BASE_URL}/api/pundit-application`, { credentials: "include" });
  return jsonOrThrow(res, "Could not load your application");
}

export async function applyForPundit(channel: string): Promise<{ application: PunditApplication }> {
  const res = await fetch(`${BASE_URL}/api/pundit-application`, {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ channel }),
  });
  return jsonOrThrow(res, "Could not start your application");
}

export async function verifyPunditApplication(): Promise<{ application: PunditApplication }> {
  const res = await fetch(`${BASE_URL}/api/pundit-application/verify`, { method: "POST", credentials: "include" });
  return jsonOrThrow(res, "Could not check your channel");
}

// admin: the token is the same secret the cron jobs send
export type AdminPunditApplication = PunditApplication & {
  user_id: number;
  username: string;
  avatar: string | null;
  subscribers: number | null;
  videos: number | null;
  claims_pundit: string | null;   // an existing tracked pundit this would take over
};

const adminHeaders = (token: string) => ({ "x-settle-token": token });

export async function adminListPunditApplications(token: string): Promise<AdminPunditApplication[]> {
  const res = await fetch(`${BASE_URL}/api/admin/pundit-applications`, { headers: adminHeaders(token) });
  if (res.status === 401) throw new Error("Wrong admin token");
  return (await jsonOrThrow<{ applications: AdminPunditApplication[] }>(res, "Could not load applications")).applications;
}

export async function adminDecidePunditApplication(token: string, id: number, decision: "approve" | "reject"): Promise<void> {
  const res = await fetch(`${BASE_URL}/api/admin/pundit-applications/${id}/${decision}`, {
    method: "POST",
    headers: adminHeaders(token),
  });
  if (res.status === 401) throw new Error("Wrong admin token");
  await jsonOrThrow(res, `Could not ${decision}`);
}
