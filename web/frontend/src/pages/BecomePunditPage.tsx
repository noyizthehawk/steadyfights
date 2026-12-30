import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  AuthError, applyForPundit, getMyPunditApplication, verifyPunditApplication,
  type PunditApplication,
} from "../api";
import { DotLink } from "../components/DotLink";

const DISPLAY = { fontFamily: "var(--font-display)" };
const RUNDOWN = { fontFamily: "var(--font-rundown)" };
const BUTTON =
  "rounded-lg bg-[#d33a2c] px-5 py-2.5 text-sm font-semibold text-white transition-opacity hover:opacity-90 disabled:opacity-50";

/** A YouTuber asks for a pundit page: name the channel, prove it's theirs
 *  with a code in the channel description, then wait for approval. */
export default function BecomePunditPage() {
  const navigate = useNavigate();
  const [app, setApp] = useState<PunditApplication | null>(null);
  const [isPundit, setIsPundit] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [channel, setChannel] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    getMyPunditApplication()
      .then((r) => { setApp(r.application); setIsPundit(r.is_pundit); setLoaded(true); })
      .catch((e) => {
        if (e instanceof AuthError) navigate("/login");
        else { setError(e.message); setLoaded(true); }
      });
  }, [navigate]);

  const run = async (fn: () => Promise<{ application: PunditApplication }>) => {
    setBusy(true); setError("");
    try { setApp((await fn()).application); }
    catch (e) { setError(e instanceof Error ? e.message : "Something went wrong"); }
    finally { setBusy(false); }
  };

  const copy = () => {
    if (!app) return;
    navigator.clipboard.writeText(app.code).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500); });
  };

  if (!loaded) return null;

  const step = isPundit || app?.status === "approved" ? "live"
    : app?.status === "pending" ? "pending"
    : app?.status === "unverified" ? "verify"
    : "channel";

  return (
    <div className="page text-left">
      <DotLink to="/pundits" label="All pundits" />
      <h1 className="mb-1 mt-4 text-2xl text-white" style={DISPLAY}>Get your pundit page</h1>
      <div className="mb-6 text-sm italic text-zinc-400" style={RUNDOWN}>
        Post prediction videos on YouTube? We read every pick from them and grade it after the fights,
        so your record builds itself and sits on the pundit table next to the big channels.
      </div>

      {app?.status === "rejected" && step === "channel" && (
        <p className="mb-4 text-sm text-zinc-400">
          Your last application wasn't approved. Pundit pages need full card prediction videos with clear picks and captions.
        </p>
      )}

      {step === "channel" && (
        <form
          onSubmit={(e) => { e.preventDefault(); if (channel.trim()) run(() => applyForPundit(channel.trim())); }}
          className="rounded-xl border border-zinc-800 bg-black p-4"
        >
          <Step n={1} title="Your channel" />
          <input
            value={channel}
            onChange={(e) => setChannel(e.target.value)}
            placeholder="youtube.com/@yourchannel"
            className="mb-3 w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2.5 text-sm text-white placeholder:text-zinc-600 focus:border-zinc-600 focus:outline-none"
          />
          <button type="submit" disabled={busy || !channel.trim()} className={BUTTON}>
            {busy ? "Finding it" : "Continue"}
          </button>
          <Checklist />
        </form>
      )}

      {step === "verify" && app && (
        <div className="rounded-xl border border-zinc-800 bg-black p-4">
          <Step n={2} title={`Prove ${app.channel_title ?? "the channel"} is yours`} />
          <div className="mb-3 text-sm text-zinc-300">
            Add this code anywhere in your channel description, save, then check. You can remove it once you're verified.
          </div>
          <div className="mb-3 flex items-center gap-4">
            <code className="rounded-lg border border-zinc-800 bg-zinc-950 px-4 py-2 font-mono text-lg tracking-wider text-white">
              {app.code}
            </code>
            <DotLink label={copied ? "Copied" : "Copy"} active={copied} onClick={copy} />
          </div>
          <div className="mb-4 text-xs italic text-zinc-500" style={RUNDOWN}>
            YouTube Studio, Customisation, Basic info, Description.
          </div>
          <div className="flex items-center gap-6">
            <button onClick={() => run(verifyPunditApplication)} disabled={busy} className={BUTTON}>
              {busy ? "Checking" : "Check my channel"}
            </button>
            <DotLink label="Wrong channel" onClick={() => setApp(null)} />
          </div>
        </div>
      )}

      {step === "pending" && app && (
        <div className="rounded-xl border border-zinc-800 bg-black p-4">
          <Step n={3} title="Verified, waiting for review" />
          <div className="text-sm text-zinc-300">
            {app.channel_title} is verified. We'll look at your videos and email you when your page is live.
            You can take the code out of your description now.
          </div>
        </div>
      )}

      {step === "live" && (
        <div className="rounded-xl border border-zinc-800 bg-black p-4">
          <div className="mb-2 text-sm text-white" style={DISPLAY}>You're a pundit</div>
          <div className="mb-4 text-sm text-zinc-300">Your page is live and your next prediction video will be graded automatically.</div>
          <DotLink to="/pundits" label="See the table" />
        </div>
      )}

      {error && <p className="error mt-4">{error}</p>}
    </div>
  );
}

function Step({ n, title }: { n: number; title: string }) {
  return (
    <div className="mb-3 flex items-center gap-2">
      <span className="flex h-5 w-5 items-center justify-center rounded-full bg-[#d33a2c] text-[10px] font-bold text-white">{n}</span>
      <span className="text-[11px] uppercase text-white" style={DISPLAY}>{title}</span>
    </div>
  );
}

function Checklist() {
  return (
    <div className="mt-4 border-t border-zinc-900 pt-3 text-xs text-zinc-500">
      <div className="mb-1 text-zinc-400">What we look for</div>
      <div>· Full card prediction videos with clear picks</div>
      <div>· Captions on (YouTube's automatic ones are fine)</div>
      <div>· Posting most fight weeks</div>
    </div>
  );
}
