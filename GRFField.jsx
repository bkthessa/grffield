import { useState, useRef, useCallback, useEffect } from "react";
import { createRoot } from "react-dom/client";

const t = {
  bg: "#0a0a0f", card: "#111116", card2: "#1a1a22", card3: "#22222e",
  border: "#2a2a35", green: "#22c55e", greenDim: "#22c55e18",
  blue: "#6366f1", blueDim: "#6366f118", purple: "#a855f7",
  amber: "#f59e0b", red: "#ef4444", muted: "#6b7280",
  text: "#f1f5f9", textSub: "#94a3b8",
};

const PILLAR_ICONS = { ops: "🏢", people: "👥", pos: "💳", spatial: "📍", software: "⚙️" };
const PILLAR_LABELS = {
  ops: "Ops — Venue Baseline", people: "People — Access Owners",
  pos: "POS — Money Movement", spatial: "Spatial — Zones & Cameras",
  software: "Software — Systems Inventory",
};

const SYSTEM_PROMPT = `You are GRF Field, a venue intelligence extraction system. Extract structured venue configuration data from raw field observations, meeting transcripts, or walkthrough notes.

Return ONLY valid JSON with this exact structure:
{
  "summary": "2-3 sentence overview of what was captured",
  "pillars": {
    "ops": {
      "venue_name": string|null,
      "venue_type": "NIGHTCLUB"|"RESTAURANT"|"BAR"|"BEACH_CLUB"|"HOTEL_F&B"|null,
      "timezone": string|null,
      "operating_hours": {"open": string, "close": string}|null,
      "ownership_structure": string|null,
      "confidence": "verified"|"unverified"
    },
    "people": {
      "operations_lead": {"role": string, "contact_channel": string}|null,
      "pos_owner": {"role": string, "contact_channel": string, "can_export": boolean, "can_grant_access": boolean}|null,
      "settlement_owner": {"role": string, "contact_channel": string, "runs_eod": boolean}|null,
      "inventory_owner": {"role": string, "contact_channel": string}|null,
      "cctv_owner": {"role": string, "contact_channel": string, "can_pull_clips": boolean}|null,
      "fallback_contacts": [],
      "confidence": "verified"|"unverified"
    },
    "pos": {
      "system_name": string|null,
      "terminal_count": number|null,
      "terminals": [{"label": string, "zone": string}],
      "export_capabilities": {"timestamp": boolean, "staff_id": boolean, "item_qty": boolean, "discount": boolean, "comp": boolean, "refund_void": boolean, "payment_type": boolean}|null,
      "confidence": "verified"|"unverified"
    },
    "spatial": {
      "total_cameras": number|null,
      "camera_system": string|null,
      "timestamp_sync_confirmed": boolean|null,
      "operational_loops": [{"trigger": string, "channel": string, "actor": string, "confidence": "verified"|"unverified"}],
      "confidence": "verified"|"unverified"
    },
    "software": {
      "systems": [{"name": string, "purpose": string, "access_owner": string, "can_export": boolean}],
      "accounting_system": string|null,
      "confidence": "verified"|"unverified"
    }
  },
  "zones": [
    {
      "id": string,
      "name": string,
      "morphim_name": string,
      "zone_class": "SEATING"|"BAR"|"ENTRY"|"STORAGE"|"CIRCULATION"|"ANCHOR"|"STAFF"|"PAYMENT",
      "service_mode": "TABLE_SERVICE"|"COUNTER_SERVICE"|"NONE",
      "boundary": "OPEN"|"SEMI_PRIVATE"|"CLOSED",
      "spend_profile": "HIGH"|"MEDIUM"|"LOW"|"NONE",
      "camera_id": string|null,
      "pos_terminal": string|null,
      "confidence": "verified"|"unverified"
    }
  ],
  "missing_fields": ["list of required fields not found in input"]
}
Rules: confidence="verified" if explicitly stated, "unverified" if inferred. morphim_name must be SCREAMING_SNAKE_CASE. Do not invent data.`;

const APP_PASSWORD = "GRF2026";

const MODELS = {
  openai: { label: "OpenAI — gpt-4o", id: "gpt-4o" },
  claude: { label: "Claude — sonnet-4-6", id: "claude-sonnet-4-6" },
  gemini: { label: "Gemini — 2.0 Flash", id: "gemini-2.0-flash" },
};
const KEYS_KEY = "grf_api_keys";
function loadKeys() { try { return JSON.parse(localStorage.getItem(KEYS_KEY) || "{}"); } catch { return {}; } }
function saveKeys(k) { localStorage.setItem(KEYS_KEY, JSON.stringify(k)); }
function getKey(model) { return loadKeys()[model] || ""; }

async function runExtraction(modelKey, prompt) {
  const m = MODELS[modelKey];
  const apiKey = getKey(modelKey);
  if (!apiKey) throw new Error(`No API key set for ${m.label}. Open Settings (⚙) to add it.`);
  if (modelKey === "claude") {
    const res = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-api-key": apiKey, "anthropic-version": "2023-06-01" },
      body: JSON.stringify({ model: m.id, max_tokens: 8000, system: SYSTEM_PROMPT, messages: [{ role: "user", content: prompt }] }),
    });
    const data = await res.json();
    if (data.error) throw new Error(`Anthropic: ${data.error.message}`);
    return data.content?.map(b => b.text || "").join("") || "";
  } else if (modelKey === "gemini") {
    const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${m.id}:generateContent?key=${apiKey}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        system_instruction: { parts: [{ text: SYSTEM_PROMPT }] },
        contents: [{ role: "user", parts: [{ text: prompt }] }],
        generationConfig: { responseMimeType: "application/json", maxOutputTokens: 8000 },
      }),
    });
    const data = await res.json();
    if (data.error) throw new Error(`Gemini: ${data.error.message}`);
    return data.candidates?.[0]?.content?.parts?.[0]?.text || "";
  } else {
    const res = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: { "Content-Type": "application/json", "Authorization": `Bearer ${apiKey}` },
      body: JSON.stringify({
        model: m.id, max_tokens: 8000,
        response_format: { type: "json_object" },
        messages: [
          { role: "system", content: SYSTEM_PROMPT + "\n\nYou MUST return only valid JSON. No markdown, no backticks, no explanation." },
          { role: "user", content: prompt }
        ]
      }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(`OpenAI ${res.status}: ${data.error?.message || JSON.stringify(data)}`);
    const content = data.choices?.[0]?.message?.content;
    if (!content) throw new Error(`OpenAI returned empty content. Full response: ${JSON.stringify(data)}`);
    return content;
  }
}

const STORAGE_INDEX_KEY = "grf_venues_index";
const storage = {
  async getIndex() { try { const r = localStorage.getItem(STORAGE_INDEX_KEY); return r ? JSON.parse(r) : []; } catch { return []; } },
  async saveIndex(ids) { try { localStorage.setItem(STORAGE_INDEX_KEY, JSON.stringify(ids)); } catch { } },
  async getVenue(id) { try { const r = localStorage.getItem(`grf_venue_${id}`); return r ? JSON.parse(r) : null; } catch { return null; } },
  async saveVenue(venue) {
    try {
      localStorage.setItem(`grf_venue_${venue.id}`, JSON.stringify(venue));
      const idx = await storage.getIndex();
      if (!idx.includes(venue.id)) await storage.saveIndex([...idx, venue.id]);
    } catch { }
  },
  async deleteVenue(id) {
    try {
      localStorage.removeItem(`grf_venue_${id}`);
      const idx = await storage.getIndex();
      await storage.saveIndex(idx.filter(x => x !== id));
    } catch { }
  },
};

function calcScore(manifest) {
  if (!manifest) return 0;
  const zones = manifest.zones || [];
  const people = manifest.people || {};
  const spatial = manifest.spatial || {};
  const zonesTotal = zones.length;
  const zonesWithCam = zones.filter(z => z.camera_id).length;
  const zonesWithPOS = zones.filter(z => z.pos_terminal).length;
  const tsSync = spatial.timestamp_sync_confirmed === true;
  const tsSyncKnown = spatial.timestamp_sync_confirmed != null;
  const ownerKeys = ["pos_owner", "cctv_owner", "settlement_owner", "operations_lead", "inventory_owner"];
  const ownersCaptured = ownerKeys.filter(k => people[k] != null).length;
  const camCov = zonesTotal > 0 ? zonesWithCam / zonesTotal : 0;
  const posCov = zonesTotal > 0 ? zonesWithPOS / zonesTotal : 0;
  return Math.round((zonesTotal > 0 ? 1 : 0) * 15 + camCov * 25 + posCov * 25 + (tsSyncKnown ? (tsSync ? 1 : 0) : 0) * 20 + (ownersCaptured / 5) * 15);
}

const Pill = ({ label, color = "green", size = "sm" }) => {
  const cols = { green: [t.greenDim, t.green], blue: [t.blueDim, t.blue], red: ["#ef444418", t.red], amber: ["#f59e0b18", t.amber], purple: ["#a855f718", t.purple] };
  const [bg, fg] = cols[color] || cols.green;
  return <span style={{ fontSize: size === "xs" ? 9 : 10, fontWeight: 700, letterSpacing: "0.08em", padding: size === "xs" ? "1px 6px" : "2px 8px", borderRadius: 99, textTransform: "uppercase", background: bg, color: fg, border: `1px solid ${fg}44`, whiteSpace: "nowrap" }}>{label}</span>;
};
const ConfBadge = ({ v }) => <Pill label={v} color={v === "verified" ? "green" : "blue"} />;

const CheckRow = ({ label, sub, confidence, checked, onChange, indent }) => (
  <label style={{ display: "flex", alignItems: "flex-start", gap: 10, padding: "8px 12px", borderRadius: 8, cursor: "pointer", marginLeft: indent ? 16 : 0, background: checked ? t.greenDim : "transparent", border: `1px solid ${checked ? t.green + "33" : "transparent"}`, transition: "all 0.15s" }}>
    <div style={{ width: 18, height: 18, minWidth: 18, borderRadius: 5, marginTop: 1, border: `2px solid ${checked ? t.green : t.border}`, background: checked ? t.green : "transparent", display: "flex", alignItems: "center", justifyContent: "center", transition: "all 0.15s" }}>
      {checked && <svg width="10" height="8" viewBox="0 0 10 8" fill="none"><path d="M1 4l3 3 5-6" stroke="#0a0a0f" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg>}
    </div>
    <input type="checkbox" checked={checked} onChange={onChange} style={{ display: "none" }} />
    <div style={{ flex: 1 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
        <span style={{ fontSize: 13, color: t.text, fontWeight: 500 }}>{label}</span>
        {confidence && <ConfBadge v={confidence} />}
      </div>
      {sub && <div style={{ fontSize: 11, color: t.muted, marginTop: 2 }}>{sub}</div>}
    </div>
  </label>
);

const zoneClassColor = cls => ({ BAR: "amber", SEATING: "blue", ENTRY: "green", STORAGE: "purple", CIRCULATION: "purple", ANCHOR: "blue", STAFF: "purple", PAYMENT: "amber" }[cls] || "blue");
const spendColor = s => ({ HIGH: "green", MEDIUM: "blue", LOW: "purple", NONE: "red" }[s] || "blue");

function SettingsModal({ onClose }) {
  const [keys, setKeys] = useState(loadKeys);
  const [saved, setSaved] = useState(false);
  const save = () => { saveKeys(keys); setSaved(true); setTimeout(() => setSaved(false), 1800); };
  const inp = (k) => ({
    value: keys[k] || "",
    onChange: e => setKeys(p => ({ ...p, [k]: e.target.value })),
    placeholder: k === "gemini" ? "AIzaSy..." : k === "claude" ? "sk-ant-api..." : "sk-...",
    type: "password",
    style: { width: "100%", background: t.card, border: `1px solid ${t.border}`, borderRadius: 9, padding: "10px 13px", color: t.text, fontSize: 13, outline: "none", fontFamily: "monospace", boxSizing: "border-box" }
  });
  return (
    <div style={{ position: "fixed", inset: 0, background: "#00000099", backdropFilter: "blur(6px)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 300, padding: 24 }} onClick={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div style={{ background: t.card, borderRadius: 16, border: `1px solid ${t.border}`, width: "100%", maxWidth: 460 }} onClick={e => e.stopPropagation()}>
        <div style={{ padding: "18px 24px", borderBottom: `1px solid ${t.border}`, display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <div>
            <div style={{ fontSize: 15, fontWeight: 700 }}>API Keys</div>
            <div style={{ fontSize: 11, color: t.muted, marginTop: 2 }}>Stored locally in your browser — never sent anywhere except the AI provider.</div>
          </div>
          <button onClick={onClose} style={{ background: t.card2, border: `1px solid ${t.border}`, color: t.muted, borderRadius: 8, width: 32, height: 32, cursor: "pointer", fontSize: 16 }}>✕</button>
        </div>
        <div style={{ padding: "20px 24px", display: "flex", flexDirection: "column", gap: 16 }}>
          {Object.entries(MODELS).map(([k, m]) => (
            <div key={k}>
              <label style={{ fontSize: 11, fontWeight: 700, color: keys[k] ? t.green : t.muted, textTransform: "uppercase", letterSpacing: "0.06em", display: "flex", alignItems: "center", gap: 6, marginBottom: 6 }}>
                {keys[k] ? "✓" : "○"} {m.label}
              </label>
              <input {...inp(k)} />
            </div>
          ))}
        </div>
        <div style={{ padding: "16px 24px", borderTop: `1px solid ${t.border}`, display: "flex", justifyContent: "flex-end", gap: 10 }}>
          <button onClick={onClose} style={{ padding: "9px 20px", borderRadius: 8, background: t.card2, border: `1px solid ${t.border}`, color: t.muted, fontSize: 13, cursor: "pointer" }}>Cancel</button>
          <button onClick={save} style={{ padding: "9px 20px", borderRadius: 8, background: saved ? t.greenDim : `linear-gradient(135deg,${t.green},#16a34a)`, border: saved ? `1px solid ${t.green}` : "none", color: saved ? t.green : "#0a0a0f", fontSize: 13, fontWeight: 700, cursor: "pointer" }}>{saved ? "✓ Saved" : "Save Keys"}</button>
        </div>
      </div>
    </div>
  );
}

function Header({ venue, activeTab, setActiveTab, onHome, manifest, onSettings }) {
  return (
    <div style={{ borderBottom: `1px solid ${t.border}`, padding: "0 24px", display: "flex", alignItems: "center", justifyContent: "space-between", height: 56, background: t.card, position: "sticky", top: 0, zIndex: 50 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
        <button onClick={onHome} style={{ background: "none", border: "none", cursor: "pointer", display: "flex", alignItems: "center", gap: 10, padding: 0 }}>
          <div style={{ width: 28, height: 28, borderRadius: 7, background: `linear-gradient(135deg, ${t.green}, #16a34a)`, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 14, fontWeight: 800, color: "#0a0a0f" }}>G</div>
          <span style={{ fontSize: 14, fontWeight: 700, letterSpacing: "0.04em", color: t.text }}>GRF Field</span>
        </button>
        {venue && <><span style={{ color: t.border, fontSize: 18 }}>›</span><span style={{ fontSize: 13, color: t.textSub, maxWidth: 180, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{venue.name || "Untitled Venue"}</span></>}
      </div>
      {venue && (
        <div style={{ display: "flex", gap: 4 }}>
          {["Ingest", "Schema", "Proof"].map((tab, i) => {
            const active = activeTab === i, hasBadge = i > 0 && manifest;
            return <button key={tab} onClick={() => setActiveTab(i)} style={{ padding: "5px 16px", borderRadius: 7, fontSize: 12, fontWeight: 600, background: active ? t.greenDim : "transparent", color: active ? t.green : t.muted, border: `1px solid ${active ? t.green + "55" : "transparent"}`, cursor: "pointer", display: "flex", alignItems: "center", gap: 6 }}>{tab}{hasBadge && !active && <span style={{ width: 6, height: 6, borderRadius: "50%", background: t.green, display: "inline-block" }} />}</button>;
          })}
        </div>
      )}
      {!venue && (
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <span style={{ fontSize: 11, color: t.muted }}>Venue Intelligence Platform</span>
          <button onClick={onSettings} style={{ background: t.card2, border: `1px solid ${t.border}`, color: t.muted, borderRadius: 7, width: 30, height: 30, cursor: "pointer", fontSize: 15, display: "flex", alignItems: "center", justifyContent: "center" }} title="API Keys">⚙</button>
        </div>
      )}
    </div>
  );
}

function PasswordGate({ onUnlock }) {
  const [val, setVal] = useState(""), [error, setError] = useState(false);
  const check = () => { if (val === APP_PASSWORD) onUnlock(); else { setError(true); setVal(""); setTimeout(() => setError(false), 2000); } };
  return (
    <div style={{ background: t.bg, minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center", fontFamily: "'Inter',system-ui,sans-serif" }}>
      <div style={{ width: "100%", maxWidth: 360, padding: 24 }}>
        <div style={{ textAlign: "center", marginBottom: 32 }}>
          <div style={{ width: 44, height: 44, borderRadius: 12, background: `linear-gradient(135deg,${t.green},#16a34a)`, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 22, fontWeight: 800, color: "#0a0a0f", margin: "0 auto 16px" }}>G</div>
          <div style={{ fontSize: 18, fontWeight: 700, color: t.text }}>GRF Field</div>
          <div style={{ fontSize: 12, color: t.muted, marginTop: 4 }}>Venue Intelligence Platform</div>
        </div>
        <div style={{ background: t.card, borderRadius: 14, border: `1px solid ${error ? t.red + "66" : t.border}`, padding: 24 }}>
          <label style={{ fontSize: 12, fontWeight: 600, color: t.textSub, textTransform: "uppercase", letterSpacing: "0.06em", display: "block", marginBottom: 8 }}>Password</label>
          <input type="password" value={val} autoFocus onChange={e => setVal(e.target.value)} onKeyDown={e => e.key === "Enter" && check()} placeholder="Enter password"
            style={{ width: "100%", background: t.card2, border: `1px solid ${error ? t.red + "66" : t.border}`, borderRadius: 9, padding: "11px 14px", color: t.text, fontSize: 14, outline: "none", fontFamily: "inherit", boxSizing: "border-box", marginBottom: 12 }} />
          {error && <div style={{ fontSize: 12, color: t.red, marginBottom: 10 }}>Incorrect password. Try again.</div>}
          <button onClick={check} style={{ width: "100%", padding: "11px", borderRadius: 9, background: `linear-gradient(135deg,${t.green},#16a34a)`, color: "#0a0a0f", border: "none", fontSize: 14, fontWeight: 700, cursor: "pointer" }}>Unlock →</button>
        </div>
      </div>
    </div>
  );
}

function HomeScreen({ venues, onOpen, onAdd, onDelete }) {
  const scoreColor = s => s >= 80 ? t.green : s >= 50 ? t.amber : s > 0 ? t.red : t.muted;
  const typeColors = { NIGHTCLUB: "purple", RESTAURANT: "blue", BAR: "amber", BEACH_CLUB: "green", "HOTEL_F&B": "blue" };
  const formatDate = iso => {
    if (!iso) return "—";
    const d = new Date(iso), now = new Date(), diff = Math.floor((now - d) / 1000);
    if (diff < 60) return "just now"; if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
    if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`;
    return d.toLocaleDateString("en-GB", { day: "numeric", month: "short" });
  };
  return (
    <div style={{ maxWidth: 780, margin: "0 auto", padding: "48px 24px" }}>
      <div style={{ display: "flex", alignItems: "flex-end", justifyContent: "space-between", marginBottom: 36 }}>
        <div>
          <h1 style={{ fontSize: 24, fontWeight: 700, margin: "0 0 6px" }}>Venues</h1>
          <p style={{ fontSize: 13, color: t.muted, margin: 0 }}>{venues.length === 0 ? "No venues onboarded yet." : `${venues.length} venue${venues.length !== 1 ? "s" : ""} in Field.`}</p>
        </div>
        <button onClick={onAdd} style={{ display: "flex", alignItems: "center", gap: 8, padding: "10px 20px", borderRadius: 10, background: `linear-gradient(135deg,${t.green},#16a34a)`, color: "#0a0a0f", border: "none", fontSize: 13, fontWeight: 700, cursor: "pointer" }}>
          <span style={{ fontSize: 17, lineHeight: 1 }}>+</span> Add Venue
        </button>
      </div>
      {venues.length === 0 && (
        <div style={{ textAlign: "center", padding: "60px 0", border: `1.5px dashed ${t.border}`, borderRadius: 16, background: t.card }}>
          <div style={{ fontSize: 36, marginBottom: 12 }}>🏢</div>
          <div style={{ fontSize: 15, fontWeight: 600, color: t.text, marginBottom: 6 }}>No venues yet</div>
          <div style={{ fontSize: 13, color: t.muted, marginBottom: 24 }}>Add your first venue to start collecting field intelligence.</div>
          <button onClick={onAdd} style={{ padding: "10px 24px", borderRadius: 9, fontSize: 13, fontWeight: 700, background: t.greenDim, border: `1px solid ${t.green}55`, color: t.green, cursor: "pointer" }}>+ Add Venue</button>
        </div>
      )}
      <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        {venues.map(v => {
          const score = v.score ?? 0, sc = scoreColor(score);
          return (
            <div key={v.id} onClick={() => onOpen(v.id)}
              style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "18px 20px", borderRadius: 12, cursor: "pointer", background: t.card2, border: `1px solid ${t.border}`, transition: "all 0.15s", gap: 16 }}
              onMouseEnter={e => { e.currentTarget.style.borderColor = t.green + "55"; e.currentTarget.style.background = t.card3; }}
              onMouseLeave={e => { e.currentTarget.style.borderColor = t.border; e.currentTarget.style.background = t.card2; }}>
              <div style={{ display: "flex", alignItems: "center", gap: 14, flex: 1, minWidth: 0 }}>
                <div style={{ width: 40, height: 40, minWidth: 40, borderRadius: 10, background: t.card, border: `1px solid ${t.border}`, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 18 }}>🏢</div>
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: 14, fontWeight: 600, color: t.text, marginBottom: 4, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{v.name || "Untitled Venue"}</div>
                  <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                    {v.type && <Pill label={v.type.replace(/_/g, " ")} color={typeColors[v.type] || "blue"} size="xs" />}
                    <span style={{ fontSize: 11, color: t.muted }}>{formatDate(v.updatedAt)}</span>
                  </div>
                </div>
              </div>
              <div style={{ display: "flex", alignItems: "center", gap: 16, flexShrink: 0 }}>
                <div style={{ textAlign: "center" }}>
                  <div style={{ fontSize: 20, fontWeight: 800, color: sc, lineHeight: 1 }}>{score}</div>
                  <div style={{ fontSize: 10, color: t.muted, marginTop: 2 }}>readiness</div>
                </div>
                <div style={{ width: 4, height: 36, borderRadius: 2, background: t.border, overflow: "hidden" }}>
                  <div style={{ width: "100%", height: `${score}%`, background: sc, borderRadius: 2, marginTop: `${100 - score}%` }} />
                </div>
                <button onClick={e => { e.stopPropagation(); onDelete(v.id); }}
                  style={{ background: "none", border: "none", color: t.muted, cursor: "pointer", padding: "4px 6px", borderRadius: 6, fontSize: 14 }}
                  onMouseEnter={e => e.currentTarget.style.color = t.red} onMouseLeave={e => e.currentTarget.style.color = t.muted}>✕</button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function mergeManifests(existing, incoming) {
  const mergePeople = (a, b) => { if (!a && !b) return null; if (!a) return b; if (!b) return a; const m = { ...a }; Object.keys(b).forEach(k => { if (k === "confidence" || k === "fallback_contacts") return; if (!a[k] && b[k]) m[k] = b[k]; }); return m; };
  const existingZones = existing.zones || [], incomingZones = incoming.zones || [], conflicts = [], merged = [...existingZones];
  incomingZones.forEach(inZ => {
    const idx = merged.findIndex(exZ => exZ.name.toLowerCase() === inZ.name.toLowerCase());
    if (idx === -1) { merged.push({ ...inZ, _status: "new" }); }
    else {
      const exZ = merged[idx], conflictFields = [];
      ["zone_class", "service_mode", "boundary", "spend_profile", "camera_id", "pos_terminal", "morphim_name"].forEach(f => {
        if (exZ[f] && inZ[f] && exZ[f] !== inZ[f] && exZ.confidence === "verified" && inZ.confidence === "verified") conflictFields.push({ field: f, existing: exZ[f], incoming: inZ[f] });
      });
      if (conflictFields.length > 0) { conflicts.push({ name: inZ.name, existingZone: exZ, incomingZone: inZ, conflictFields }); }
      else {
        const auto = { ...exZ };
        ["zone_class", "service_mode", "boundary", "spend_profile", "camera_id", "pos_terminal", "morphim_name"].forEach(f => {
          if (!exZ[f] && inZ[f]) auto[f] = inZ[f];
          if (exZ[f] && inZ[f] && exZ.confidence === "unverified" && inZ.confidence === "verified") auto[f] = inZ[f];
        });
        if (inZ.confidence === "verified") auto.confidence = "verified";
        auto._status = "updated"; merged[idx] = auto;
      }
    }
  });
  const ep = existing.people || {}, ip = incoming.people || {}, es = existing.spatial || {}, is_ = incoming.spatial || {}, epos = existing.pos || {}, ipos = incoming.pos || {};
  return { mergedManifest: { ...existing, zones: merged, people: { operations_lead: mergePeople(ep.operations_lead, ip.operations_lead), pos_owner: mergePeople(ep.pos_owner, ip.pos_owner), settlement_owner: mergePeople(ep.settlement_owner, ip.settlement_owner), inventory_owner: mergePeople(ep.inventory_owner, ip.inventory_owner), cctv_owner: mergePeople(ep.cctv_owner, ip.cctv_owner), fallback_contacts: [...(ep.fallback_contacts || []), ...(ip.fallback_contacts || [])] }, spatial: { total_cameras: is_.total_cameras ?? es.total_cameras, camera_system: is_.camera_system || es.camera_system, timestamp_sync_confirmed: is_.timestamp_sync_confirmed ?? es.timestamp_sync_confirmed, operational_loops: [...(es.operational_loops || []), ...(is_.operational_loops || []).filter(il => !(es.operational_loops || []).some(el => el.trigger === il.trigger))] }, pos: { system_name: ipos.system_name || epos.system_name, terminals: ipos.terminals?.length ? ipos.terminals : epos.terminals || [], export_capabilities: ipos.export_capabilities || epos.export_capabilities }, readiness: incoming.readiness, generated_at: new Date().toISOString() }, conflicts };
}

function IngestTab({ onManifestReady, existingManifest }) {
  const [rawInput, setRawInput] = useState(""), [images, setImages] = useState([]), [loading, setLoading] = useState(false), [error, setError] = useState(null), [result, setResult] = useState(null), [modalOpen, setModalOpen] = useState(false), [selectedModel, setSelectedModel] = useState("openai"), [zoneChecks, setZoneChecks] = useState({}), [fieldChecks, setFieldChecks] = useState({}), [activeSection, setActiveSection] = useState("summary"), [mergeModal, setMergeModal] = useState(null);
  const fileRef = useRef();
  const handleFiles = files => Array.from(files).filter(f => f.type.startsWith("image/")).forEach(f => { const r = new FileReader(); r.onload = e => setImages(p => [...p, { name: f.name, data: e.target.result }]); r.readAsDataURL(f); });
  const onDrop = useCallback(e => { e.preventDefault(); handleFiles(e.dataTransfer.files); }, []);

  const extract = async () => {
    if (!rawInput.trim()) return;
    setLoading(true); setError(null);
    try {
      const text = await runExtraction(selectedModel, rawInput);
      let clean = text.replace(/```json\n?|```/g, "").trim();
      const repairJSON = s => { let depth = 0, inStr = false, escape = false; for (const ch of s) { if (escape) { escape = false; continue; } if (ch === "\\" && inStr) { escape = true; continue; } if (ch === '"') { inStr = !inStr; continue; } if (!inStr) { if (ch === "{" || ch === "[") depth++; else if (ch === "}" || ch === "]") depth--; } } if (inStr) s += '"'; s = s.replace(/,\s*$/, ""); while (depth > 0) { s += depth % 2 === 0 ? "]" : "}"; depth--; } return s; };
      let parsed; try { parsed = JSON.parse(clean); } catch { parsed = JSON.parse(repairJSON(clean)); }
      setResult(parsed);
      const zc = {}, fc = {};
      parsed.zones?.forEach((_, i) => { zc[i] = true; });
      Object.entries(parsed.pillars || {}).forEach(([p, obj]) => Object.keys(obj).forEach(k => { const v = obj[k]; if (k !== "confidence" && v !== null && v !== undefined && !(Array.isArray(v) && v.length === 0)) fc[`${p}.${k}`] = true; }));
      setZoneChecks(zc); setFieldChecks(fc); setModalOpen(true); setActiveSection("summary");
    } catch (e) { setError("Extraction failed: " + e.message); }
    finally { setLoading(false); }
  };

  const totalChecked = Object.values(zoneChecks).filter(Boolean).length + Object.values(fieldChecks).filter(Boolean).length;
  const totalItems = Object.keys(zoneChecks).length + Object.keys(fieldChecks).length;
  const pct = totalItems ? Math.round((totalChecked / totalItems) * 100) : 0;

  const buildManifest = () => {
    if (!result) return null;
    const p = result.pillars || {};
    return { venue_id: `venue_${Date.now()}`, venue_name: p.ops?.venue_name || null, venue_type: p.ops?.venue_type || null, location: { timezone: p.ops?.timezone || null }, generated_at: new Date().toISOString(), zones: (result.zones || []).filter((_, i) => zoneChecks[i]), operational_loops: p.spatial?.operational_loops || [], access_map: [p.people?.pos_owner ? { role: "pos_owner", owner: p.people.pos_owner.role, contact: p.people.pos_owner.contact_channel, confidence: p.people.confidence } : null, p.people?.cctv_owner ? { role: "cctv_owner", owner: p.people.cctv_owner.role, contact: p.people.cctv_owner.contact_channel, confidence: p.people.confidence } : null, p.people?.settlement_owner ? { role: "settlement_owner", owner: p.people.settlement_owner.role, contact: p.people.settlement_owner.contact_channel, confidence: p.people.confidence } : null, p.people?.operations_lead ? { role: "operations_lead", owner: p.people.operations_lead.role, contact: p.people.operations_lead.contact_channel, confidence: p.people.confidence } : null, p.people?.inventory_owner ? { role: "inventory_owner", owner: p.people.inventory_owner.role, contact: p.people.inventory_owner.contact_channel, confidence: p.people.confidence } : null].filter(Boolean), pos: { system_name: p.pos?.system_name || null, terminals: p.pos?.terminals || [], export_capabilities: p.pos?.export_capabilities || null }, software_inventory: p.software?.systems || [], people: p.people || {}, spatial: { total_cameras: p.spatial?.total_cameras || null, camera_system: p.spatial?.camera_system || null, timestamp_sync_confirmed: p.spatial?.timestamp_sync_confirmed || null }, readiness: { zones_verified: (result.zones || []).filter((z, i) => zoneChecks[i] && z.confidence === "verified").length, zones_confirmed: Object.values(zoneChecks).filter(Boolean).length, zones_total: result.zones?.length || 0, completion_pct: pct, missing_fields: result.missing_fields || [], summary: result.summary || "" } };
  };

  const renderPillarFields = (pillar, obj) => Object.entries(obj).filter(([k]) => k !== "confidence").map(([k, v]) => { const key = `${pillar}.${k}`, isNull = v === null || v === undefined || (Array.isArray(v) && v.length === 0); if (isNull) return null; let sub = typeof v === "object" ? JSON.stringify(v).slice(0, 90) : String(v); if (sub.length > 90) sub = sub.slice(0, 90) + "…"; return <CheckRow key={key} label={k.replace(/_/g, " ")} sub={sub} confidence={obj.confidence} checked={!!fieldChecks[key]} onChange={() => setFieldChecks(p => ({ ...p, [key]: !p[key] }))} indent />; }).filter(Boolean);

  const sections = ["summary", "zones", "fields", "missing"];
  const sectionLabels = { summary: "Summary", zones: `Zones (${result?.zones?.length || 0})`, fields: "Fields", missing: `Missing (${result?.missing_fields?.length || 0})` };

  return (
    <div style={{ maxWidth: 820, margin: "0 auto", padding: "32px 24px" }}>
      <div style={{ marginBottom: 28 }}>
        <h1 style={{ fontSize: 22, fontWeight: 700, margin: 0 }}>Field Ingestion</h1>
        <p style={{ fontSize: 13, color: t.muted, margin: "6px 0 0" }}>Paste transcripts, walkthrough notes, or observations. Field extracts structured venue configuration.</p>
      </div>
      <div style={{ marginBottom: 16 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
          <label style={{ fontSize: 12, fontWeight: 600, color: t.textSub, letterSpacing: "0.06em", textTransform: "uppercase" }}>Raw Input</label>
          <span style={{ fontSize: 11, color: rawInput.length > 50 ? t.green : t.muted }}>{rawInput.length.toLocaleString()} chars</span>
        </div>
        <textarea value={rawInput} onChange={e => setRawInput(e.target.value)} placeholder="Paste meeting transcript, walkthrough notes, or venue observations here…"
          style={{ width: "100%", minHeight: 240, resize: "vertical", background: t.card2, border: `1px solid ${t.border}`, borderRadius: 12, padding: 16, color: t.text, fontSize: 13, lineHeight: 1.6, outline: "none", boxSizing: "border-box", fontFamily: "inherit" }}
          onFocus={e => e.target.style.borderColor = t.green + "88"} onBlur={e => e.target.style.borderColor = t.border} />
      </div>
      <div onDrop={onDrop} onDragOver={e => e.preventDefault()} onClick={() => fileRef.current.click()}
        style={{ border: `1.5px dashed ${t.border}`, borderRadius: 10, padding: 20, textAlign: "center", cursor: "pointer", marginBottom: 20, background: t.card, transition: "all 0.2s" }}
        onMouseEnter={e => { e.currentTarget.style.borderColor = t.green + "66"; e.currentTarget.style.background = t.greenDim; }}
        onMouseLeave={e => { e.currentTarget.style.borderColor = t.border; e.currentTarget.style.background = t.card; }}>
        <input ref={fileRef} type="file" accept="image/*" multiple style={{ display: "none" }} onChange={e => handleFiles(e.target.files)} />
        <div style={{ fontSize: 20, marginBottom: 6 }}>📷</div>
        <div style={{ fontSize: 12, color: t.muted }}>Drop floor plan images or photos — or <span style={{ color: t.green }}>click to upload</span></div>
      </div>
      {images.length > 0 && (
        <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginBottom: 20 }}>
          {images.map((img, i) => (
            <div key={i} style={{ position: "relative", borderRadius: 8, overflow: "hidden", border: `1px solid ${t.border}`, width: 80, height: 80 }}>
              <img src={img.data} alt={img.name} style={{ width: "100%", height: "100%", objectFit: "cover" }} />
              <button onClick={() => setImages(p => p.filter((_, j) => j !== i))} style={{ position: "absolute", top: 3, right: 3, background: "#00000099", border: "none", color: "white", borderRadius: 4, width: 18, height: 18, cursor: "pointer", fontSize: 10 }}>✕</button>
            </div>
          ))}
        </div>
      )}
      {error && <div style={{ background: "#ef444411", border: `1px solid ${t.red}44`, borderRadius: 10, padding: "12px 16px", marginBottom: 16, fontSize: 13, color: t.red }}>{error}</div>}
      <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 12 }}>
        <span style={{ fontSize: 12, fontWeight: 600, color: t.textSub, textTransform: "uppercase", letterSpacing: "0.06em", whiteSpace: "nowrap" }}>Model</span>
        <div style={{ display: "flex", background: t.card2, borderRadius: 8, border: `1px solid ${t.border}`, overflow: "hidden" }}>
          {Object.entries(MODELS).map(([key, m]) => (
            <button key={key} onClick={() => setSelectedModel(key)} style={{ padding: "7px 16px", fontSize: 12, fontWeight: 600, background: selectedModel === key ? t.greenDim : "transparent", color: selectedModel === key ? t.green : t.muted, border: "none", cursor: "pointer", borderRight: key === "openai" ? `1px solid ${t.border}` : "none", transition: "all 0.15s" }}>{m.label}</button>
          ))}
        </div>
      </div>
      <button onClick={extract} disabled={loading || !rawInput.trim()}
        style={{ width: "100%", padding: 14, borderRadius: 10, background: loading || !rawInput.trim() ? t.border : `linear-gradient(135deg,${t.green},#16a34a)`, color: loading || !rawInput.trim() ? t.muted : "#0a0a0f", border: "none", fontSize: 14, fontWeight: 700, cursor: loading || !rawInput.trim() ? "not-allowed" : "pointer" }}>
        {loading ? "⟳ Extracting venue data…" : "⚡ Extract"}
      </button>
      <p style={{ fontSize: 11, color: t.muted, textAlign: "center", marginTop: 10 }}>AI extraction maps input to five pillars: ops · people · pos · spatial · software</p>

      {modalOpen && result && (
        <div style={{ position: "fixed", inset: 0, background: "#00000099", backdropFilter: "blur(6px)", display: "flex", alignItems: "flex-start", justifyContent: "center", padding: "24px 16px", overflowY: "auto", zIndex: 100 }} onClick={e => { if (e.target === e.currentTarget) setModalOpen(false); }}>
          <div style={{ background: t.card, borderRadius: 16, border: `1px solid ${t.border}`, width: "100%", maxWidth: 740 }} onClick={e => e.stopPropagation()}>
            <div style={{ padding: "18px 24px", borderBottom: `1px solid ${t.border}`, display: "flex", alignItems: "center", justifyContent: "space-between" }}>
              <div><div style={{ fontSize: 15, fontWeight: 700 }}>Extraction Review</div><div style={{ fontSize: 11, color: t.muted, marginTop: 2 }}>Confirm extracted data before export</div></div>
              <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                <div style={{ textAlign: "right" }}><div style={{ fontSize: 18, fontWeight: 800, color: pct > 60 ? t.green : pct > 30 ? t.amber : t.red }}>{pct}%</div><div style={{ fontSize: 10, color: t.muted }}>confirmed</div></div>
                <button onClick={() => setModalOpen(false)} style={{ background: t.card2, border: `1px solid ${t.border}`, color: t.muted, borderRadius: 8, width: 32, height: 32, cursor: "pointer", fontSize: 16 }}>✕</button>
              </div>
            </div>
            <div style={{ height: 3, background: t.border }}><div style={{ height: "100%", borderRadius: 2, width: `${pct}%`, background: pct > 60 ? t.green : pct > 30 ? t.amber : t.red, transition: "width 0.3s" }} /></div>
            <div style={{ display: "flex", borderBottom: `1px solid ${t.border}`, overflowX: "auto" }}>
              {sections.map(s => { const active = activeSection === s; return <button key={s} onClick={() => setActiveSection(s)} style={{ padding: "12px 18px", fontSize: 12, fontWeight: 600, border: "none", cursor: "pointer", whiteSpace: "nowrap", background: "transparent", color: active ? t.green : t.muted, borderBottom: active ? `2px solid ${t.green}` : "2px solid transparent" }}>{sectionLabels[s]}</button>; })}
            </div>
            <div style={{ padding: "20px 24px", maxHeight: "55vh", overflowY: "auto" }}>
              {activeSection === "summary" && (
                <div>
                  <div style={{ background: t.card2, borderRadius: 10, padding: 16, fontSize: 13, color: t.textSub, lineHeight: 1.7, marginBottom: 20, border: `1px solid ${t.border}` }}>{result.summary}</div>
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(130px, 1fr))", gap: 10 }}>
                    {Object.entries(result.pillars || {}).map(([pillar, obj]) => { const entries = Object.entries(obj).filter(([k]) => k !== "confidence"), filled = entries.filter(([, v]) => v !== null && v !== undefined && !(Array.isArray(v) && v.length === 0)).length; return (<div key={pillar} style={{ background: t.card2, borderRadius: 10, padding: 12, border: `1px solid ${obj.confidence === "verified" ? t.green + "33" : t.border}`, textAlign: "center" }}><div style={{ fontSize: 18, marginBottom: 4 }}>{PILLAR_ICONS[pillar]}</div><div style={{ fontSize: 11, fontWeight: 700, color: t.text, marginBottom: 4, textTransform: "uppercase", letterSpacing: "0.06em" }}>{pillar}</div><div style={{ fontSize: 11, color: t.muted, marginBottom: 6 }}>{filled}/{entries.length} fields</div><ConfBadge v={obj.confidence} /></div>); })}
                  </div>
                </div>
              )}
              {activeSection === "zones" && (
                <div>
                  {!result.zones?.length ? <div style={{ textAlign: "center", color: t.muted, padding: "32px 0", fontSize: 13 }}>No zones extracted from this input.</div> : result.zones.map((z, i) => <div key={i} style={{ marginBottom: 8 }}><CheckRow label={z.name} sub={`${z.morphim_name} · ${z.zone_class} · ${z.service_mode} · ${z.boundary} · spend: ${z.spend_profile}${z.camera_id ? ` · cam: ${z.camera_id}` : ""}${z.pos_terminal ? ` · pos: ${z.pos_terminal}` : ""}`} confidence={z.confidence} checked={!!zoneChecks[i]} onChange={() => setZoneChecks(p => ({ ...p, [i]: !p[i] }))} /></div>)}
                  {result.zones?.length > 0 && <div style={{ display: "flex", gap: 8, marginTop: 12 }}><button onClick={() => { const a = {}; result.zones.forEach((_, i) => a[i] = true); setZoneChecks(a); }} style={{ fontSize: 11, padding: "6px 14px", borderRadius: 6, background: t.greenDim, border: `1px solid ${t.green}44`, color: t.green, cursor: "pointer" }}>Select all</button><button onClick={() => setZoneChecks({})} style={{ fontSize: 11, padding: "6px 14px", borderRadius: 6, background: t.card2, border: `1px solid ${t.border}`, color: t.muted, cursor: "pointer" }}>Clear all</button></div>}
                </div>
              )}
              {activeSection === "fields" && (
                <div>{Object.entries(result.pillars || {}).map(([pillar, obj]) => { const rows = renderPillarFields(pillar, obj); if (!rows.length) return null; return (<div key={pillar} style={{ marginBottom: 20 }}><div style={{ fontSize: 11, fontWeight: 700, color: t.muted, letterSpacing: "0.08em", textTransform: "uppercase", padding: "4px 8px", marginBottom: 6, display: "flex", alignItems: "center", gap: 8 }}>{PILLAR_ICONS[pillar]} {PILLAR_LABELS[pillar]} <ConfBadge v={obj.confidence} /></div>{rows}</div>); })}</div>
              )}
              {activeSection === "missing" && (
                <div>
                  {!result.missing_fields?.length ? <div style={{ textAlign: "center", padding: "32px 0", color: t.green, fontSize: 13 }}>✓ No missing required fields detected</div> : <>
                    <div style={{ fontSize: 12, color: t.muted, marginBottom: 14 }}>These required fields were not found in the input.</div>
                    {result.missing_fields.map((f, i) => <div key={i} style={{ display: "flex", alignItems: "center", gap: 10, padding: "8px 12px", borderRadius: 8, marginBottom: 6, background: "#ef444408", border: `1px solid ${t.red}22` }}><span style={{ color: t.red, fontSize: 14 }}>○</span><span style={{ fontSize: 13, color: t.textSub }}>{f.replace(/_/g, " ")}</span><Pill label="missing" color="red" /></div>)}
                  </>}
                </div>
              )}
            </div>
            <div style={{ padding: "16px 24px", borderTop: `1px solid ${t.border}`, display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <div style={{ fontSize: 12, color: t.muted }}>{Object.values(zoneChecks).filter(Boolean).length} zones · {Object.values(fieldChecks).filter(Boolean).length} fields confirmed</div>
              <div style={{ display: "flex", gap: 10 }}>
                <button onClick={() => setModalOpen(false)} style={{ padding: "9px 20px", borderRadius: 8, background: t.card2, border: `1px solid ${t.border}`, color: t.muted, fontSize: 13, cursor: "pointer" }}>Close</button>
                <button onClick={() => { const incoming = buildManifest(); if (existingManifest) { const { mergedManifest, conflicts } = mergeManifests(existingManifest, incoming); const resolutions = {}; conflicts.forEach(c => { resolutions[c.name] = {}; c.conflictFields.forEach(f => { resolutions[c.name][f.field] = "existing"; }); }); setMergeModal({ mergedManifest, conflicts, resolutions, incoming }); setModalOpen(false); } else { onManifestReady(incoming); setModalOpen(false); } }}
                  style={{ padding: "9px 20px", borderRadius: 8, background: `linear-gradient(135deg,${t.green},#16a34a)`, color: "#0a0a0f", fontSize: 13, fontWeight: 700, border: "none", cursor: "pointer" }}>
                  {existingManifest ? "Merge with Existing →" : "Send to Schema →"}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {mergeModal && (
        <div style={{ position: "fixed", inset: 0, background: "#00000099", backdropFilter: "blur(6px)", display: "flex", alignItems: "flex-start", justifyContent: "center", padding: "24px 16px", overflowY: "auto", zIndex: 200 }} onClick={e => { if (e.target === e.currentTarget) setMergeModal(null); }}>
          <div style={{ background: t.card, borderRadius: 16, border: `1px solid ${t.border}`, width: "100%", maxWidth: 660 }} onClick={e => e.stopPropagation()}>
            <div style={{ padding: "18px 24px", borderBottom: `1px solid ${t.border}` }}>
              <div style={{ fontSize: 15, fontWeight: 700 }}>Merge Extractions</div>
              <div style={{ fontSize: 12, color: t.muted, marginTop: 3 }}>New data merges with existing. Review conflicts and confirm.</div>
            </div>
            <div style={{ padding: "20px 24px", maxHeight: "60vh", overflowY: "auto" }}>
              {(() => { const nz = mergeModal.mergedManifest.zones.filter(z => z._status === "new"), uz = mergeModal.mergedManifest.zones.filter(z => z._status === "updated"); return (<div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 10, marginBottom: 20 }}>{[{ icon: "✦", label: "New zones added", val: nz.length, color: t.green }, { icon: "↑", label: "Zones updated", val: uz.length, color: t.blue }, { icon: "⚡", label: "Conflicts require choice", val: mergeModal.conflicts.length, color: mergeModal.conflicts.length > 0 ? t.amber : t.muted }].map(item => <div key={item.label} style={{ background: t.card2, borderRadius: 10, padding: "12px 14px", border: `1px solid ${t.border}` }}><div style={{ fontSize: 20, fontWeight: 800, color: item.color }}>{item.val}</div><div style={{ fontSize: 11, color: t.muted, marginTop: 3 }}>{item.label}</div></div>)}</div>); })()}
              {mergeModal.conflicts.length > 0 && (
                <div>
                  <div style={{ fontSize: 11, fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.08em", color: t.amber, marginBottom: 10 }}>⚡ Conflicts — choose which version applies</div>
                  {mergeModal.conflicts.map(conflict => (
                    <div key={conflict.name} style={{ background: t.card2, borderRadius: 12, border: `1px solid ${t.amber}44`, padding: "14px 16px", marginBottom: 12 }}>
                      <div style={{ fontSize: 13, fontWeight: 700, color: t.text, marginBottom: 10 }}>{conflict.name}</div>
                      {conflict.conflictFields.map(cf => {
                        const res = mergeModal.resolutions[conflict.name]?.[cf.field] || "existing"; return (
                          <div key={cf.field} style={{ marginBottom: 10 }}>
                            <div style={{ fontSize: 11, color: t.muted, marginBottom: 6, textTransform: "uppercase", letterSpacing: "0.06em" }}>{cf.field.replace(/_/g, " ")}</div>
                            <div style={{ display: "flex", gap: 8 }}>
                              {["existing", "incoming"].map(side => {
                                const val = side === "existing" ? cf.existing : cf.incoming, active = res === side; return (
                                  <button key={side} onClick={() => setMergeModal(p => ({ ...p, resolutions: { ...p.resolutions, [conflict.name]: { ...p.resolutions[conflict.name], [cf.field]: side } } }))}
                                    style={{ flex: 1, padding: "8px 12px", borderRadius: 8, cursor: "pointer", textAlign: "left", background: active ? (side === "existing" ? t.blueDim : t.greenDim) : t.card, border: `1px solid ${active ? (side === "existing" ? t.blue + "66" : t.green + "66") : t.border}`, color: active ? (side === "existing" ? t.blue : t.green) : t.muted, transition: "all 0.15s" }}>
                                    <div style={{ fontSize: 10, fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.06em", marginBottom: 3, opacity: 0.7 }}>{side === "existing" ? "Existing" : "Incoming"}</div>
                                    <div style={{ fontSize: 13, fontWeight: 600 }}>{val}</div>
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  ))}
                </div>
              )}
              {mergeModal.mergedManifest.zones.filter(z => z._status === "new").length > 0 && (
                <div>
                  <div style={{ fontSize: 11, fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.08em", color: t.green, marginBottom: 8 }}>✦ New zones being added</div>
                  {mergeModal.mergedManifest.zones.filter(z => z._status === "new").map((z, i) => <div key={i} style={{ display: "flex", alignItems: "center", gap: 10, padding: "8px 12px", borderRadius: 8, marginBottom: 6, background: t.greenDim, border: `1px solid ${t.green}33` }}><span style={{ fontSize: 13, fontWeight: 600, color: t.text }}>{z.name}</span><Pill label={z.morphim_name} color="green" size="xs" /><ConfBadge v={z.confidence} /></div>)}
                </div>
              )}
            </div>
            <div style={{ padding: "16px 24px", borderTop: `1px solid ${t.border}`, display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <button onClick={() => { onManifestReady(mergeModal.incoming); setMergeModal(null); }} style={{ fontSize: 12, color: t.muted, background: "none", border: "none", cursor: "pointer", textDecoration: "underline" }}>Replace instead of merge</button>
              <div style={{ display: "flex", gap: 10 }}>
                <button onClick={() => setMergeModal(null)} style={{ padding: "9px 20px", borderRadius: 8, background: t.card2, border: `1px solid ${t.border}`, color: t.muted, fontSize: 13, cursor: "pointer" }}>Cancel</button>
                <button onClick={() => { const fz = mergeModal.mergedManifest.zones.map(z => { const c = mergeModal.conflicts.find(x => x.name === z.name); if (!c) return z; const r = { ...z }; c.conflictFields.forEach(cf => { const ch = mergeModal.resolutions[z.name]?.[cf.field] || "existing"; r[cf.field] = ch === "existing" ? cf.existing : cf.incoming; }); return r; }); const cz = fz.map(({ _status, ...rest }) => rest); onManifestReady({ ...mergeModal.mergedManifest, zones: cz }); setMergeModal(null); }}
                  style={{ padding: "9px 20px", borderRadius: 8, background: `linear-gradient(135deg,${t.green},#16a34a)`, color: "#0a0a0f", fontSize: 13, fontWeight: 700, border: "none", cursor: "pointer" }}>Confirm merge →</button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function SchemaTab({ manifest }) {
  const [view, setView] = useState("human");
  if (!manifest) return <div style={{ maxWidth: 820, margin: "0 auto", padding: "80px 24px", textAlign: "center" }}><div style={{ fontSize: 40, marginBottom: 16 }}>📋</div><div style={{ fontSize: 16, fontWeight: 600, color: t.text, marginBottom: 8 }}>No manifest yet</div><div style={{ fontSize: 13, color: t.muted, maxWidth: 360, margin: "0 auto" }}>Complete extraction in Ingest and click "Send to Schema →".</div></div>;
  const r = manifest.readiness || {}, pct = r.completion_pct || 0, pctColor = pct > 60 ? t.green : pct > 30 ? t.amber : t.red;
  const people = manifest.people || {};
  const accessRows = [{ role: "POS Export Owner", icon: "💳", person: people.pos_owner, extra: people.pos_owner?.can_export ? "Can export data" : null }, { role: "Clip Retrieval Owner", icon: "🎥", person: people.cctv_owner, extra: people.cctv_owner?.can_pull_clips ? "Can pull clips" : null }, { role: "EOD Settlement Owner", icon: "🔒", person: people.settlement_owner, extra: people.settlement_owner?.runs_eod ? "Runs nightly close" : null }, { role: "Operations Lead", icon: "🏢", person: people.operations_lead, extra: null }, { role: "Inventory Owner", icon: "📦", person: people.inventory_owner, extra: null }];
  const SectionCard = ({ title, icon, children, action }) => <div style={{ background: t.card2, borderRadius: 12, border: `1px solid ${t.border}`, marginBottom: 16, overflow: "hidden" }}><div style={{ padding: "14px 18px", borderBottom: `1px solid ${t.border}`, display: "flex", alignItems: "center", justifyContent: "space-between" }}><div style={{ display: "flex", alignItems: "center", gap: 8 }}><span style={{ fontSize: 15 }}>{icon}</span><span style={{ fontSize: 13, fontWeight: 700, color: t.text }}>{title}</span></div>{action}</div><div style={{ padding: "16px 18px" }}>{children}</div></div>;
  const KV = ({ label, value, color }) => <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "6px 0", borderBottom: `1px solid ${t.border}22` }}><span style={{ fontSize: 12, color: t.muted }}>{label}</span><span style={{ fontSize: 12, fontWeight: 600, color: color || t.text }}>{value ?? <span style={{ color: t.muted, fontStyle: "italic" }}>—</span>}</span></div>;
  const exportJSON = () => { const b = new Blob([JSON.stringify(manifest, null, 2)], { type: "application/json" }), u = URL.createObjectURL(b), a = document.createElement("a"); a.href = u; a.download = "grf_field_manifest.json"; a.click(); };
  const JsonHighlight = ({ data }) => { const co = { key: "#93c5fd", str: "#86efac", num: "#f9a8d4", bool: "#fbbf24", null: "#94a3b8", brace: "#6b7280" }; const rv = (v, ind) => { if (v === null) return <span style={{ color: co.null }}>null</span>; if (typeof v === "boolean") return <span style={{ color: co.bool }}>{String(v)}</span>; if (typeof v === "number") return <span style={{ color: co.num }}>{v}</span>; if (typeof v === "string") return <span style={{ color: co.str }}>"{v}"</span>; if (Array.isArray(v)) { if (!v.length) return <span style={{ color: co.brace }}>[]</span>; return <span><span style={{ color: co.brace }}>{"[\n"}</span>{v.map((item, i) => <span key={i}>{"  ".repeat(ind + 1)}{rv(item, ind + 1)}{i < v.length - 1 && <span style={{ color: co.brace }}>,</span>}{"\n"}</span>)}{"  ".repeat(ind)}<span style={{ color: co.brace }}>{"]"}</span></span>; } if (typeof v === "object") { const entries = Object.entries(v); if (!entries.length) return <span style={{ color: co.brace }}>{"{}"}</span>; return <span><span style={{ color: co.brace }}>{"{\n"}</span>{entries.map(([k, val], i) => <span key={k}>{"  ".repeat(ind + 1)}<span style={{ color: co.key }}>"{k}"</span><span style={{ color: co.brace }}>: </span>{rv(val, ind + 1)}{i < entries.length - 1 && <span style={{ color: co.brace }}>,</span>}{"\n"}</span>)}{"  ".repeat(ind)}<span style={{ color: co.brace }}>{"}"}</span></span>; } return <span>{String(v)}</span>; }; return <pre style={{ margin: 0, whiteSpace: "pre-wrap", wordBreak: "break-word" }}>{rv(data, 0)}</pre>; };
  return (
    <div style={{ maxWidth: 900, margin: "0 auto", padding: "32px 24px" }}>
      <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", marginBottom: 28, flexWrap: "wrap", gap: 12 }}>
        <div><h1 style={{ fontSize: 22, fontWeight: 700, margin: 0 }}>Deployment Manifest</h1><p style={{ fontSize: 13, color: t.muted, margin: "6px 0 0" }}>{manifest.venue_name || "Unnamed venue"} · generated {new Date(manifest.generated_at).toLocaleString()}</p></div>
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <div style={{ display: "flex", background: t.card2, borderRadius: 8, border: `1px solid ${t.border}`, overflow: "hidden" }}>
            {["human", "machine"].map(v => <button key={v} onClick={() => setView(v)} style={{ padding: "8px 16px", fontSize: 12, fontWeight: 600, background: view === v ? t.green + "22" : "transparent", color: view === v ? t.green : t.muted, border: "none", cursor: "pointer", borderRight: v === "human" ? `1px solid ${t.border}` : "none" }}>{v === "human" ? "👁 Human" : "{ } Machine"}</button>)}
          </div>
          <button onClick={exportJSON} style={{ padding: "8px 16px", borderRadius: 8, fontSize: 12, fontWeight: 700, background: `linear-gradient(135deg,${t.green},#16a34a)`, color: "#0a0a0f", border: "none", cursor: "pointer" }}>⬇ Export JSON</button>
        </div>
      </div>
      {view === "human" && (
        <div>
          <div style={{ background: t.card2, borderRadius: 12, border: `1px solid ${t.border}`, padding: "18px 22px", marginBottom: 20, display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(100px, 1fr))", gap: 16 }}>
            {[{ val: `${pct}%`, label: "Completion", color: pctColor }, { val: `${r.zones_confirmed || 0}/${r.zones_total || 0}`, label: "Zones confirmed", color: t.text }, { val: manifest.pos?.system_name ? "✓" : "—", label: "POS linked", color: manifest.pos?.system_name ? t.green : t.amber }, { val: manifest.spatial?.total_cameras ?? "—", label: "Cameras", color: manifest.spatial?.total_cameras ? t.green : t.amber }, { val: manifest.spatial?.timestamp_sync_confirmed ? "Synced" : "Unknown", label: "TS Sync", color: manifest.spatial?.timestamp_sync_confirmed ? t.green : t.amber }].map((item, i) => <div key={i}><div style={{ fontSize: 22, fontWeight: 800, color: item.color }}>{item.val}</div><div style={{ fontSize: 11, color: t.muted, marginTop: 2 }}>{item.label}</div></div>)}
          </div>
          <div style={{ height: 4, background: t.border, borderRadius: 2, marginBottom: 24, overflow: "hidden" }}><div style={{ height: "100%", width: `${pct}%`, background: `linear-gradient(90deg,${pctColor},${pctColor}aa)`, borderRadius: 2 }} /></div>
          <SectionCard title="Venue Identity" icon="🏢"><KV label="Name" value={manifest.venue_name} /><KV label="Type" value={manifest.venue_type} /><KV label="Timezone" value={manifest.location?.timezone} /><KV label="Venue ID" value={manifest.venue_id} color={t.muted} /></SectionCard>
          <SectionCard title={`Zones (${manifest.zones?.length || 0} confirmed)`} icon="📍" action={<Pill label={`${r.zones_confirmed || 0} of ${r.zones_total || 0}`} color={r.zones_confirmed > 0 ? "green" : "amber"} />}>
            {!manifest.zones?.length ? <div style={{ fontSize: 13, color: t.muted, textAlign: "center", padding: "16px 0" }}>No zones confirmed</div> : manifest.zones.map((z, i) => (
              <div key={i} style={{ background: t.card, borderRadius: 10, border: `1px solid ${z.confidence === "verified" ? t.green + "33" : t.border}`, padding: "12px 14px", marginBottom: 10 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", marginBottom: 8 }}><span style={{ fontSize: 14, fontWeight: 700, color: t.text }}>{z.name}</span><ConfBadge v={z.confidence} /><Pill label={z.zone_class} color={zoneClassColor(z.zone_class)} /><Pill label={`spend: ${z.spend_profile}`} color={spendColor(z.spend_profile)} /></div>
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: "4px 16px" }}><KV label="Morphim" value={z.morphim_name} /><KV label="Service" value={z.service_mode} /><KV label="Boundary" value={z.boundary} /><KV label="Camera" value={z.camera_id} color={z.camera_id ? t.green : t.muted} /><KV label="POS Terminal" value={z.pos_terminal} color={z.pos_terminal ? t.green : t.muted} /></div>
              </div>
            ))}
          </SectionCard>
          <SectionCard title="Access & Retrieval Map" icon="🔑">
            <div style={{ fontSize: 11, color: t.muted, marginBottom: 12, fontStyle: "italic" }}>Five owners that unlock everything — POS export, clip retrieval, and EOD close</div>
            {accessRows.map(({ role, icon, person, extra }) => (
              <div key={role} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "10px 12px", borderRadius: 8, marginBottom: 6, background: t.card, border: `1px solid ${person ? t.green + "33" : t.border}` }}>
                <div style={{ display: "flex", alignItems: "center", gap: 10 }}><span style={{ fontSize: 18 }}>{icon}</span><div><div style={{ fontSize: 12, fontWeight: 600, color: t.text }}>{role}</div>{extra && <div style={{ fontSize: 11, color: t.green, marginTop: 1 }}>{extra}</div>}</div></div>
                <div style={{ textAlign: "right" }}>{person ? (<><div style={{ fontSize: 12, fontWeight: 600, color: t.text }}>{person.role}</div><div style={{ fontSize: 11, color: t.blue }}>{person.contact_channel}</div></>) : <Pill label="not captured" color="red" />}</div>
              </div>
            ))}
          </SectionCard>
          {manifest.operational_loops?.length > 0 && (
            <SectionCard title={`Operational Loops (${manifest.operational_loops.length})`} icon="🔄">
              {manifest.operational_loops.map((loop, i) => <div key={i} style={{ display: "flex", alignItems: "center", gap: 6, padding: "8px 10px", borderRadius: 8, marginBottom: 6, background: t.card, border: `1px solid ${t.border}`, flexWrap: "wrap" }}><span style={{ fontSize: 12, color: t.text, fontWeight: 500 }}>{loop.trigger}</span><span style={{ fontSize: 12, color: t.muted }}>→</span><span style={{ fontSize: 12, color: t.blue }}>{loop.channel}</span><span style={{ fontSize: 12, color: t.muted }}>→</span><span style={{ fontSize: 12, color: t.green }}>{loop.actor}</span><ConfBadge v={loop.confidence} /></div>)}
            </SectionCard>
          )}
        </div>
      )}
      {view === "machine" && (
        <div style={{ position: "relative" }}>
          <div style={{ background: "#0d0d14", borderRadius: 12, border: `1px solid ${t.border}`, padding: 20, overflow: "auto", maxHeight: "72vh", fontFamily: "'JetBrains Mono','Fira Code','Courier New',monospace", fontSize: 12, lineHeight: 1.7 }}><JsonHighlight data={manifest} /></div>
          <button onClick={exportJSON} style={{ position: "absolute", top: 12, right: 12, padding: "6px 14px", borderRadius: 6, fontSize: 11, fontWeight: 700, background: t.greenDim, border: `1px solid ${t.green}44`, color: t.green, cursor: "pointer" }}>⬇ Download</button>
        </div>
      )}
    </div>
  );
}

function ProofTab({ manifest }) {
  if (!manifest) return <div style={{ maxWidth: 820, margin: "0 auto", padding: "80px 24px", textAlign: "center" }}><div style={{ fontSize: 40, marginBottom: 16 }}>🔍</div><div style={{ fontSize: 16, fontWeight: 600, color: t.text, marginBottom: 8 }}>No manifest to validate</div><div style={{ fontSize: 13, color: t.muted, maxWidth: 360, margin: "0 auto" }}>Complete extraction in Ingest and send to Schema before running proof validation.</div></div>;
  const zones = manifest.zones || [], people = manifest.people || {}, pos = manifest.pos || {}, spatial = manifest.spatial || {};
  const zonesTotal = zones.length, zonesWithCam = zones.filter(z => z.camera_id).length, zonesWithPOS = zones.filter(z => z.pos_terminal).length;
  const tsSync = spatial.timestamp_sync_confirmed === true, tsSyncKnown = spatial.timestamp_sync_confirmed != null;
  const ownerKeys = ["pos_owner", "cctv_owner", "settlement_owner", "operations_lead", "inventory_owner"];
  const ownerLabels = { pos_owner: "POS Export", cctv_owner: "Clip Retrieval", settlement_owner: "EOD Close", operations_lead: "Operations Lead", inventory_owner: "Inventory Owner" };
  const ownersCaptured = ownerKeys.filter(k => people[k] != null).length, posLinked = !!pos.system_name;
  const camCoverage = zonesTotal > 0 ? zonesWithCam / zonesTotal : 0, posCoverage = zonesTotal > 0 ? zonesWithPOS / zonesTotal : 0;
  const weights = [{ value: zonesTotal > 0 ? 1 : 0, weight: 15, label: "Zones confirmed" }, { value: camCoverage, weight: 25, label: "Camera coverage" }, { value: posCoverage, weight: 25, label: "POS coverage" }, { value: tsSyncKnown ? (tsSync ? 1 : 0) : 0, weight: 20, label: "Timestamp sync" }, { value: ownersCaptured / 5, weight: 15, label: "Access owners" }];
  const score = Math.round(weights.reduce((s, w) => s + w.value * w.weight, 0));
  const isReady = score >= 80 && zonesWithCam > 0 && zonesWithPOS > 0 && tsSync && ownersCaptured >= 3;
  const scoreColor = score >= 80 ? t.green : score >= 50 ? t.amber : t.red;
  const actions = [];
  if (zonesTotal === 0) actions.push({ severity: "critical", msg: "No zones confirmed — complete extraction and confirm zones in Ingest" });
  if (zonesWithCam < zonesTotal) actions.push({ severity: zonesWithCam === 0 ? "critical" : "warn", msg: `${zonesTotal - zonesWithCam} zone${zonesTotal - zonesWithCam > 1 ? "s" : ""} missing camera mapping — FishEye cannot correlate video without camera_id` });
  if (zonesWithPOS < zonesTotal) actions.push({ severity: zonesWithPOS === 0 ? "critical" : "warn", msg: `${zonesTotal - zonesWithPOS} zone${zonesTotal - zonesWithPOS > 1 ? "s" : ""} missing POS terminal — transaction correlation will be incomplete` });
  if (!tsSyncKnown) actions.push({ severity: "warn", msg: "Timestamp sync status unknown — confirm camera and POS clocks are aligned" });
  if (tsSyncKnown && !tsSync) actions.push({ severity: "critical", msg: "Timestamp sync not confirmed — clip-to-transaction matching will fail" });
  if (ownersCaptured < 5) actions.push({ severity: ownersCaptured < 3 ? "critical" : "warn", msg: `${5 - ownersCaptured} access owner${5 - ownersCaptured > 1 ? "s" : ""} missing — GRF cannot retrieve evidence without complete ownership map` });
  if (!posLinked) actions.push({ severity: "warn", msg: "POS system not identified — export workflow cannot be documented" });
  const CheckItem = ({ label, status, detail, sub }) => { const cols = { pass: t.green, warn: t.amber, fail: t.red, info: t.blue }, icns = { pass: "✓", warn: "⚠", fail: "✕", info: "○" }, c = cols[status] || t.muted; return (<div style={{ display: "flex", alignItems: "flex-start", gap: 14, padding: "14px 16px", borderRadius: 10, marginBottom: 10, background: status === "pass" ? t.greenDim : status === "fail" ? "#ef444410" : status === "warn" ? "#f59e0b10" : t.card2, border: `1px solid ${status === "pass" ? t.green + "33" : status === "fail" ? t.red + "33" : status === "warn" ? t.amber + "33" : t.border}` }}><div style={{ width: 28, height: 28, minWidth: 28, borderRadius: 8, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 14, fontWeight: 800, background: `${c}22`, color: c, border: `1px solid ${c}44` }}>{icns[status]}</div><div style={{ flex: 1 }}><div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 6 }}><span style={{ fontSize: 13, fontWeight: 600, color: t.text }}>{label}</span><span style={{ fontSize: 12, fontWeight: 700, color: c }}>{detail}</span></div>{sub && <div style={{ fontSize: 11, color: t.muted, marginTop: 3 }}>{sub}</div>}</div></div>); };
  return (
    <div style={{ maxWidth: 820, margin: "0 auto", padding: "32px 24px" }}>
      <div style={{ marginBottom: 28 }}><h1 style={{ fontSize: 22, fontWeight: 700, margin: 0 }}>Proof Readiness</h1><p style={{ fontSize: 13, color: t.muted, margin: "6px 0 0" }}>Validates that the deployment manifest contains sufficient linkage for FishEye to produce proof packs.</p></div>
      <div style={{ borderRadius: 14, padding: "24px 28px", marginBottom: 24, background: isReady ? t.greenDim : score >= 50 ? "#f59e0b10" : "#ef444410", border: `2px solid ${isReady ? t.green + "55" : score >= 50 ? t.amber + "55" : t.red + "55"}`, display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 20 }}>
        <div>
          <div style={{ fontSize: 12, fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.08em", color: scoreColor, marginBottom: 6 }}>{isReady ? "✓ Ready for FishEye" : "⚠ Action Required"}</div>
          <div style={{ fontSize: 22, fontWeight: 800, color: t.text, marginBottom: 4 }}>{isReady ? "Deployment manifest is complete." : `${actions.length} issue${actions.length !== 1 ? "s" : ""} blocking FishEye activation.`}</div>
          <div style={{ fontSize: 13, color: t.muted }}>{manifest.venue_name || "Unnamed venue"} · {zonesTotal} zones · {manifest.pos?.system_name || "POS unknown"}</div>
        </div>
        <div style={{ textAlign: "center" }}>
          <div style={{ fontSize: 52, fontWeight: 900, color: scoreColor, lineHeight: 1 }}>{score}</div>
          <div style={{ fontSize: 11, color: t.muted, marginTop: 4 }}>Readiness score</div>
          <svg width="60" height="4" style={{ marginTop: 8 }}><rect width="60" height="4" rx="2" fill={t.border} /><rect width={Math.round(60 * score / 100)} height="4" rx="2" fill={scoreColor} /></svg>
        </div>
      </div>
      {actions.length > 0 && <div style={{ marginBottom: 24 }}><div style={{ fontSize: 11, fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.08em", color: t.muted, marginBottom: 10 }}>Blocking Issues</div>{actions.map((a, i) => <div key={i} style={{ display: "flex", gap: 10, alignItems: "flex-start", padding: "10px 14px", borderRadius: 8, marginBottom: 6, background: a.severity === "critical" ? "#ef444410" : "#f59e0b10", border: `1px solid ${a.severity === "critical" ? t.red + "33" : t.amber + "33"}` }}><span style={{ fontSize: 13, color: a.severity === "critical" ? t.red : t.amber, marginTop: 1 }}>{a.severity === "critical" ? "✕" : "⚠"}</span><span style={{ fontSize: 12, color: t.textSub, lineHeight: 1.5 }}>{a.msg}</span><Pill label={a.severity} color={a.severity === "critical" ? "red" : "amber"} size="xs" /></div>)}</div>}
      <div style={{ fontSize: 11, fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.08em", color: t.muted, marginBottom: 10 }}>Linkage Checklist</div>
      <CheckItem label="Zones confirmed" status={zonesTotal > 0 ? "pass" : "fail"} detail={zonesTotal > 0 ? `${zonesTotal} zone${zonesTotal !== 1 ? "s" : ""}` : "None"} sub="FishEye requires at least one confirmed zone with Morphim classification to initialise" />
      <CheckItem label="Camera mapping" status={zonesWithCam === zonesTotal && zonesTotal > 0 ? "pass" : zonesWithCam > 0 ? "warn" : "fail"} detail={`${zonesWithCam} of ${zonesTotal} zones`} sub="Zones without camera_id cannot produce video clips — FishEye evidence pipeline is blocked for those zones" />
      <CheckItem label="POS terminal mapping" status={zonesWithPOS === zonesTotal && zonesTotal > 0 ? "pass" : zonesWithPOS > 0 ? "warn" : "fail"} detail={`${zonesWithPOS} of ${zonesTotal} zones`} sub="Zones without POS terminal cannot correlate transactions — vision-to-money path is incomplete" />
      <CheckItem label="Timestamp synchronisation" status={!tsSyncKnown ? "warn" : tsSync ? "pass" : "fail"} detail={!tsSyncKnown ? "Unknown" : tsSync ? "Confirmed" : "Not confirmed"} sub="Camera and POS clocks must be aligned — even a few minutes of drift breaks clip-to-transaction matching" />
      <CheckItem label="Access owners" status={ownersCaptured === 5 ? "pass" : ownersCaptured >= 3 ? "warn" : "fail"} detail={`${ownersCaptured} of 5`} sub="POS export, clip retrieval, and EOD close owners are required before GRF can request evidence" />
      <CheckItem label="POS system identified" status={posLinked ? "pass" : "warn"} detail={pos.system_name || "Not captured"} sub="System name required to document export workflow and export capability checklist" />
      <CheckItem label="Operational loops" status={manifest.operational_loops?.length > 0 ? "pass" : "warn"} detail={`${manifest.operational_loops?.length || 0} loop${manifest.operational_loops?.length !== 1 ? "s" : ""}`} sub="Trigger-channel-actor loops document how the venue responds to high-value events" />
      <div style={{ marginTop: 24, marginBottom: 10, fontSize: 11, fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.08em", color: t.muted }}>Access Owner Map</div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: 8, marginBottom: 24 }}>
        {ownerKeys.map(k => { const p = people[k]; return (<div key={k} style={{ padding: "12px 14px", borderRadius: 10, background: p ? t.greenDim : "#ef444410", border: `1px solid ${p ? t.green + "33" : t.red + "33"}` }}><div style={{ fontSize: 10, fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.06em", color: p ? t.green : t.red, marginBottom: 4 }}>{ownerLabels[k]}</div>{p ? (<><div style={{ fontSize: 12, fontWeight: 600, color: t.text }}>{p.role}</div><div style={{ fontSize: 11, color: t.blue, marginTop: 2 }}>{p.contact_channel}</div></>) : <div style={{ fontSize: 12, color: t.muted, fontStyle: "italic" }}>Not captured</div>}</div>); })}
      </div>
      <div style={{ background: t.card2, borderRadius: 12, border: `1px solid ${t.border}`, overflow: "hidden", marginBottom: 24 }}>
        <div style={{ padding: "12px 16px", borderBottom: `1px solid ${t.border}`, fontSize: 12, fontWeight: 700, color: t.muted, textTransform: "uppercase", letterSpacing: "0.06em" }}>Zone Linkage Detail</div>
        <div style={{ overflowX: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12 }}>
            <thead><tr style={{ background: "#ffffff06" }}>{["Zone", "Morphim", "Camera", "POS Terminal", "Confidence"].map(h => <th key={h} style={{ padding: "9px 14px", textAlign: "left", color: t.muted, fontWeight: 600, borderBottom: `1px solid ${t.border}`, whiteSpace: "nowrap" }}>{h}</th>)}</tr></thead>
            <tbody>{!zones.length ? <tr><td colSpan={5} style={{ padding: "20px 14px", textAlign: "center", color: t.muted }}>No zones confirmed</td></tr> : zones.map((z, i) => <tr key={i} style={{ borderBottom: `1px solid ${t.border}22` }}><td style={{ padding: "9px 14px", color: t.text, fontWeight: 500 }}>{z.name}</td><td style={{ padding: "9px 14px", color: t.blue, fontFamily: "monospace", fontSize: 11 }}>{z.morphim_name}</td><td style={{ padding: "9px 14px" }}>{z.camera_id ? <span style={{ color: t.green, fontWeight: 600 }}>{z.camera_id}</span> : <span style={{ color: t.red, opacity: 0.7 }}>—</span>}</td><td style={{ padding: "9px 14px" }}>{z.pos_terminal ? <span style={{ color: t.green, fontWeight: 600 }}>{z.pos_terminal}</span> : <span style={{ color: t.red, opacity: 0.7 }}>—</span>}</td><td style={{ padding: "9px 14px" }}><ConfBadge v={z.confidence} /></td></tr>)}</tbody>
          </table>
        </div>
      </div>
      <div style={{ background: t.card2, borderRadius: 12, border: `1px solid ${t.border}`, padding: "16px 18px" }}>
        <div style={{ fontSize: 11, fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.08em", color: t.muted, marginBottom: 12 }}>Score Breakdown</div>
        {weights.map(w => { const pts = Math.round(w.value * w.weight); return (<div key={w.label} style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 8 }}><div style={{ width: 130, fontSize: 11, color: t.textSub, flexShrink: 0 }}>{w.label}</div><div style={{ flex: 1, height: 6, background: t.border, borderRadius: 3, overflow: "hidden" }}><div style={{ height: "100%", width: `${w.value * 100}%`, background: w.value === 1 ? t.green : w.value > 0.5 ? t.amber : t.red, borderRadius: 3 }} /></div><div style={{ fontSize: 11, fontWeight: 700, color: t.text, width: 48, textAlign: "right", flexShrink: 0 }}>{pts}/{w.weight}</div></div>); })}
        <div style={{ borderTop: `1px solid ${t.border}`, marginTop: 10, paddingTop: 10, display: "flex", justifyContent: "flex-end", gap: 6, alignItems: "center" }}><span style={{ fontSize: 11, color: t.muted }}>Total</span><span style={{ fontSize: 16, fontWeight: 800, color: scoreColor }}>{score}/100</span></div>
      </div>
    </div>
  );
}

function GRFField() {
  const [unlocked, setUnlocked] = useState(false), [page, setPage] = useState("home"), [venues, setVenues] = useState([]), [currentId, setCurrentId] = useState(null), [manifests, setManifests] = useState({}), [activeTab, setActiveTab] = useState(0), [loading, setLoading] = useState(true), [showSettings, setShowSettings] = useState(false);

  useEffect(() => { (async () => { const idx = await storage.getIndex(), loaded = await Promise.all(idx.map(id => storage.getVenue(id))), valid = loaded.filter(Boolean); const vl = valid.map(v => ({ id: v.id, name: v.name, type: v.type, score: v.score, updatedAt: v.updatedAt })), mm = {}; valid.forEach(v => { if (v.manifest) mm[v.id] = v.manifest; }); setVenues(vl); setManifests(mm); setLoading(false); })(); }, []);

  const saveVenue = async (id, updates) => { const ex = await storage.getVenue(id) || { id }; await storage.saveVenue({ ...ex, ...updates }); };
  const [addModal, setAddModal] = useState(false), [newName, setNewName] = useState(""), [newType, setNewType] = useState("");
  const handleAdd = () => { setNewName(""); setNewType(""); setAddModal(true); };
  const confirmAdd = async () => { const name = newName.trim() || "Untitled Venue", id = `v_${Date.now()}`, nv = { id, name, type: newType || null, score: 0, updatedAt: new Date().toISOString() }; await storage.saveVenue(nv); setVenues(p => [...p, { id, name, type: newType || null, score: 0, updatedAt: nv.updatedAt }]); setCurrentId(id); setActiveTab(0); setAddModal(false); setPage("venue"); };
  const handleOpen = id => { setCurrentId(id); setActiveTab(0); setPage("venue"); };
  const handleDelete = async id => { await storage.deleteVenue(id); setVenues(p => p.filter(v => v.id !== id)); setManifests(p => { const n = { ...p }; delete n[id]; return n; }); };
  const handleManifestReady = async manifest => { if (!currentId) return; const score = calcScore(manifest), name = manifest.venue_name || "Untitled Venue", type = manifest.venue_type || null, updatedAt = new Date().toISOString(); setManifests(p => ({ ...p, [currentId]: manifest })); setVenues(p => p.map(v => v.id === currentId ? { ...v, name, type, score, updatedAt } : v)); await saveVenue(currentId, { name, type, score, updatedAt, manifest }); setActiveTab(1); };
  const currentVenue = venues.find(v => v.id === currentId), currentManifest = currentId ? manifests[currentId] || null : null;

  if (!unlocked) return <PasswordGate onUnlock={() => setUnlocked(true)} />;
  if (loading) return <div style={{ background: t.bg, minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center" }}><div style={{ fontSize: 13, color: t.muted }}>Loading venues…</div></div>;

  return (
    <div style={{ background: t.bg, minHeight: "100vh", fontFamily: "'Inter',system-ui,sans-serif", color: t.text }}>
      {showSettings && <SettingsModal onClose={() => setShowSettings(false)} />}
      <Header venue={page === "venue" ? currentVenue : null} activeTab={activeTab} setActiveTab={setActiveTab} onHome={() => setPage("home")} manifest={currentManifest} onSettings={() => setShowSettings(true)} />
      {page === "home" && <HomeScreen venues={venues} onOpen={handleOpen} onAdd={handleAdd} onDelete={handleDelete} />}
      {addModal && (
        <div style={{ position: "fixed", inset: 0, background: "#00000099", backdropFilter: "blur(6px)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 200, padding: 24 }} onClick={e => { if (e.target === e.currentTarget) setAddModal(false); }}>
          <div style={{ background: t.card, borderRadius: 16, border: `1px solid ${t.border}`, width: "100%", maxWidth: 420 }} onClick={e => e.stopPropagation()}>
            <div style={{ padding: "20px 24px", borderBottom: `1px solid ${t.border}` }}><div style={{ fontSize: 16, fontWeight: 700 }}>New Venue</div><div style={{ fontSize: 12, color: t.muted, marginTop: 4 }}>Basic details — you can paste transcripts and extract more data next.</div></div>
            <div style={{ padding: "20px 24px", display: "flex", flexDirection: "column", gap: 16 }}>
              <div><label style={{ fontSize: 12, fontWeight: 600, color: t.textSub, textTransform: "uppercase", letterSpacing: "0.06em", display: "block", marginBottom: 8 }}>Venue Name</label><input autoFocus value={newName} onChange={e => setNewName(e.target.value)} onKeyDown={e => e.key === "Enter" && confirmAdd()} placeholder="e.g. Miss Fish Bali" style={{ width: "100%", background: t.card2, border: `1px solid ${t.border}`, borderRadius: 9, padding: "11px 14px", color: t.text, fontSize: 14, outline: "none", fontFamily: "inherit" }} onFocus={e => e.target.style.borderColor = t.green + "88"} onBlur={e => e.target.style.borderColor = t.border} /></div>
              <div><label style={{ fontSize: 12, fontWeight: 600, color: t.textSub, textTransform: "uppercase", letterSpacing: "0.06em", display: "block", marginBottom: 8 }}>Venue Type</label><div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>{["NIGHTCLUB", "RESTAURANT", "BAR", "BEACH_CLUB", "HOTEL_F&B"].map(vt => <button key={vt} onClick={() => setNewType(p => p === vt ? "" : vt)} style={{ padding: "9px 12px", borderRadius: 8, fontSize: 12, fontWeight: 600, cursor: "pointer", textAlign: "left", background: newType === vt ? t.greenDim : t.card2, border: `1px solid ${newType === vt ? t.green + "66" : t.border}`, color: newType === vt ? t.green : t.textSub, transition: "all 0.15s" }}>{vt.replace(/_/g, " ")}</button>)}</div></div>
            </div>
            <div style={{ padding: "16px 24px", borderTop: `1px solid ${t.border}`, display: "flex", justifyContent: "flex-end", gap: 10 }}>
              <button onClick={() => setAddModal(false)} style={{ padding: "9px 20px", borderRadius: 8, background: t.card2, border: `1px solid ${t.border}`, color: t.muted, fontSize: 13, cursor: "pointer" }}>Cancel</button>
              <button onClick={confirmAdd} style={{ padding: "9px 20px", borderRadius: 8, background: `linear-gradient(135deg,${t.green},#16a34a)`, color: "#0a0a0f", fontSize: 13, fontWeight: 700, border: "none", cursor: "pointer" }}>Create Venue →</button>
            </div>
          </div>
        </div>
      )}
      {page === "venue" && activeTab === 0 && <IngestTab onManifestReady={handleManifestReady} existingManifest={currentManifest} />}
      {page === "venue" && activeTab === 1 && <SchemaTab manifest={currentManifest} />}
      {page === "venue" && activeTab === 2 && <ProofTab manifest={currentManifest} />}
      <style>{`* { box-sizing: border-box; } ::-webkit-scrollbar { width: 6px; height: 6px; } ::-webkit-scrollbar-track { background: transparent; } ::-webkit-scrollbar-thumb { background: #2a2a35; border-radius: 3px; }`}</style>
    </div>
  );
}
const root = createRoot(document.getElementById("root"));
root.render(<GRFField />);
