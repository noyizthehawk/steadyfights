import { useCallback, useEffect, useState } from "react";
import {
  adminDecidePunditApplication, adminListPunditApplications, type AdminPunditApplication,
} from "../api";
import { Avatar } from "../components/Avatar";

const DISPLAY = { fontFamily: "var(--font-display)" };
const RUNDOWN = { fontFamily: "var(--font-rundown)" };
const TOKEN_KEY = "sf_admin_token";

/** Your review queue for pundit applications. Gated by the same admin secret
 *  the cron jobs use; it's kept in this browser only. */
export default function AdminPunditsPage() {
  const [token, setToken] = useState(() => localStorage.getItem(TOKEN_KEY) ?? "");
  const [draft, setDraft] = useState("");
  const [rows, setRows] = useState<AdminPunditApplication[] | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState<number | null>(null);

  const load = useCallback((t: string) => {
    setError("");
    adminListPunditApplications(t)
      .then(setRows)
      .catch((e) => {
        setError(e.message);
        if (e.message === "Wrong admin token") { localStorage.removeItem(TOKEN_KEY); setToken(""); }
      });
  }, []);

  useEffect(() => { if (token) load(token); }, [token, load]);

  const decide = async (id: number, d: "approve" | "reject") => {
    setBusy(id); setError("");
    try { await adminDecidePunditApplication(token, id, d); setRows((r) => r?.filter((a) => a.id !== id) ?? null); }
    catch (e) { setError(e instanceof Error ? e.message : "Failed"); }
    finally { setBusy(null); }
  };

  if (!token) {
    return (
      <div className="page text-left">
        <h1 className="mb-4 text-2xl text-white" style={DISPLAY}>Pundit applications</h1>
        <form
          onSubmit={(e) => { e.preventDefault(); localStorage.setItem(TOKEN_KEY, draft); setToken(draft); }}
          className="flex gap-2"
        >
          <input
            type="password"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder="Admin token"
            className="flex-1 rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm text-white focus:outline-none"
          />
          <button className="rounded-lg bg-[#d33a2c] px-4 py-2 text-sm font-semibold text-white">Open</button>
        </form>
        {error && <p className="error mt-3">{error}</p>}
      </div>
    );
  }

  return (
    <div className="page text-left">
      <h1 className="mb-1 text-2xl text-white" style={DISPLAY}>Pundit applications</h1>
      <div className="mb-6 text-sm italic text-zinc-400" style={RUNDOWN}>Verified channels waiting for you.</div>
      {error && <p className="error">{error}</p>}
      {rows && rows.length === 0 && <p className="text-zinc-500">Nothing waiting.</p>}
      <ul className="m-0 list-none space-y-3 p-0">
        {(rows ?? []).map((a) => (
          <li key={a.id} className="rounded-xl border border-zinc-800 bg-black p-4">
            <div className="flex items-center gap-3">
              <Avatar url={a.avatar} name={a.channel_title ?? a.username} size={44} />
              <div className="min-w-0 flex-1">
                <a
                  href={`https://www.youtube.com/channel/${a.channel_id}/videos`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="block truncate font-semibold text-white hover:underline"
                >
                  {a.channel_title}
                </a>
                <div className="text-xs italic text-zinc-500" style={RUNDOWN}>
                  {a.subscribers === null ? "subscribers hidden" : `${a.subscribers?.toLocaleString()} subscribers`}
                  {" · "}{a.videos?.toLocaleString()} videos · account {a.username}
                </div>
                {a.claims_pundit && (
                  <div className="mt-1 text-xs text-amber-400">Takes over the tracked pundit {a.claims_pundit} and its record</div>
                )}
              </div>
            </div>
            <div className="mt-3 flex gap-2">
              <button
                onClick={() => decide(a.id, "approve")}
                disabled={busy === a.id}
                className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
              >
                Approve
              </button>
              <button
                onClick={() => decide(a.id, "reject")}
                disabled={busy === a.id}
                className="rounded-lg border border-zinc-700 px-4 py-2 text-sm text-zinc-300 disabled:opacity-50"
              >
                Reject
              </button>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
