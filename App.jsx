import { useState, useEffect } from "react";

const PILLAR_KEYS = ["ops", "people", "pos", "spatial", "software"];
const PILLAR_LABELS = { ops: "Ops Baseline", people: "People Map", pos: "POS & Money", spatial: "Spatial & Zones", software: "Software" };
const STATUS = { CONFIRMED: "confirmed", AI: "ai-guessed", MISSING: "missing" };
const STORAGE_KEY = "grf_venue_platform_v3";

const DEFAULT_VENUE = (name = "", type = "", location = "") => ({
  id: Date.now().toString(),
  name, type, location,
  createdAt: new Date().toISOString(),
  interactionLog: [],
  pillars: {
    ops: { fields: [] }, people: { fields: [] }, pos: { fields: [] },
    spatial: { zones: [], loops: [], floorPlanRef: "" }, software: { fields: [] }
  }
});

async function loadVenues() {
  try { const r = await window.storage.get(STORAGE_KEY); if (r) return JSON.parse(r.value); } catch (e) { }
  return [];
}
async function saveVenues(venues) {
  try { await window.storage.set(STORAGE_KEY, JSON.stringify(venues)); } catch (e) { }
}

function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2); }
function statusColor(s) { return s === STATUS.CONFIRMED ? "#22c55e" : s === STATUS.AI ? "#f59e0b" : "#ef4444"; }

function venueProgress(venue) {
  const { pillars } = venue;
  let total = 12, filled = 0;
  ["ops", "people", "pos", "software"].forEach(k => { filled += Math.min(pillars[k]?.fields?.length || 0, 3); });
  filled += Math.min(pillars.spatial?.zones?.length || 0, 3);
  return Math.round((filled / total) * 100);
}

// ── PRIMITIVES ──────────────────────────────────────────────

function Badge({ status }) {
  const c = statusColor(status);
  const l = status === STATUS.CONFIRMED ? "Confirmed" : status === STATUS.AI ? "AI" : "Missing";
  return <span style={{ fontSize: 10, fontWeight: 700, padding: "2px 6px", borderRadius: 3, background: c + "20", color: c, border: `1px solid ${c}40` }}>{l}</span>;
}

function Bar({ pct }) {
  const c = pct >= 70 ? "#22c55e" : pct >= 40 ? "#f59e0b" : "#ef4444";
  return <div style={{ height: 3, background: "#2a2a3e", borderRadius: 2 }}><div style={{ height: "100%", width: `${pct}%`, background: c, transition: "width 0.3s", borderRadius: 2 }} /></div>;
}

function Btn({ children, onClick, variant = "primary", small, full, disabled }) {
  const s = {
    primary: { background: disabled ? "#333" : "#E63946", color: "#fff", border: "none" },
    ghost: { background: "#ffffff10", color: "#8888aa", border: "1px solid #ffffff20" },
    outline: { background: "#E6394615", color: "#E63946", border: "1px solid #E6394640" },
  }[variant];
  return <button onClick={onClick} disabled={disabled} style={{ ...s, padding: small ? "5px 10px" : "10px 16px", borderRadius: 8, fontSize: small ? 12 : 14, fontWeight: 600, cursor: disabled ? "not-allowed" : "pointer", width: full ? "100%" : "auto", fontFamily: "inherit" }}>{children}</button>;
}

function Input({ value, onChange, placeholder, multiline, rows = 4 }) {
  const s = { width: "100%", background: "#0d0d1a", border: "1px solid #ffffff15", borderRadius: 8, padding: "10px 12px", color: "#e0e0f0", fontSize: 13, fontFamily: "inherit", boxSizing: "border-box" };
  return multiline
    ? <textarea value={value} onChange={e => onChange(e.target.value)} placeholder={placeholder} rows={rows} style={{ ...s, resize: "vertical" }} />
    : <input value={value} onChange={e => onChange(e.target.value)} placeholder={placeholder} style={s} />;
}

// ── FIELD CARD ───────────────────────────────────────────────

function FieldCard({ field, onConfirm, onEdit, onDelete }) {
  const [editing, setEditing] = useState(false);
  const [val, setVal] = useState(field.value);
  return (
    <div style={{ background: "#1a1a2e", border: `1px solid ${field.status === STATUS.AI ? "#f59e0b25" : "#ffffff0a"}`, borderRadius: 8, padding: "10px 12px", marginBottom: 8 }}>
      <div style={{ display: "flex", gap: 8, alignItems: "flex-start" }}>
        <div style={{ flex: 1 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 6, marginBottom: 4 }}>
            <span style={{ fontSize: 10, color: "#666", textTransform: "uppercase", letterSpacing: 0.5 }}>{field.label}</span>
            <Badge status={field.status} />
          </div>
          {editing
            ? <textarea value={val} onChange={e => setVal(e.target.value)} style={{ width: "100%", background: "#0d0d1a", border: "1px solid #E63946", borderRadius: 4, padding: "6px 8px", color: "#fff", fontSize: 13, resize: "vertical", minHeight: 50, fontFamily: "inherit", boxSizing: "border-box" }} />
            : <div style={{ fontSize: 13, color: "#d0d0e8", lineHeight: 1.5 }}>{field.value}</div>}
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
          {field.status === STATUS.AI && !editing && <button onClick={() => onConfirm(field.id)} style={{ fontSize: 11, padding: "3px 8px", borderRadius: 4, background: "#22c55e20", border: "1px solid #22c55e50", color: "#22c55e", cursor: "pointer" }}>✓</button>}
          {editing
            ? <button onClick={() => { onEdit(field.id, val); setEditing(false); }} style={{ fontSize: 11, padding: "3px 8px", borderRadius: 4, background: "#E6394620", border: "1px solid #E6394640", color: "#E63946", cursor: "pointer" }}>Save</button>
            : <button onClick={() => { setVal(field.value); setEditing(true); }} style={{ fontSize: 11, padding: "3px 8px", borderRadius: 4, background: "#ffffff08", border: "1px solid #ffffff15", color: "#666", cursor: "pointer" }}>✎</button>}
          <button onClick={() => onDelete(field.id)} style={{ fontSize: 11, padding: "3px 8px", borderRadius: 4, background: "none", border: "1px solid #ffffff08", color: "#444", cursor: "pointer" }}>×</button>
        </div>
      </div>
    </div>
  );
}

// ── ZONE CARD ────────────────────────────────────────────────

function ZoneCard({ zone, onConfirm, onDelete }) {
  const [open, setOpen] = useState(false);
  return (
    <div style={{ background: "#1a1a2e", border: `1px solid ${zone.status === STATUS.AI ? "#f59e0b25" : "#ffffff0a"}`, borderRadius: 8, marginBottom: 8 }}>
      <div style={{ padding: "10px 12px", display: "flex", justifyContent: "space-between", alignItems: "center", cursor: "pointer" }} onClick={() => setOpen(!open)}>
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <span style={{ fontSize: 13, fontWeight: 600, color: "#e0e0f0" }}>{zone.name || "Unnamed Zone"}</span>
          <Badge status={zone.status} />
          {zone.zone_class && <span style={{ fontSize: 10, color: "#8888aa", background: "#ffffff0d", padding: "1px 5px", borderRadius: 3 }}>{zone.zone_class}</span>}
        </div>
        <span style={{ color: "#555", fontSize: 11 }}>{open ? "▲" : "▼"}</span>
      </div>
      {open && (
        <div style={{ padding: "0 12px 12px", borderTop: "1px solid #ffffff08" }}>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 6, marginTop: 10 }}>
            {[["Zone Class", "zone_class"], ["Service Mode", "service_mode"], ["Boundary", "boundary"], ["Spend Profile", "spend_profile"], ["Camera ID", "camera_id"], ["POS Terminal", "pos_terminal"]].map(([l, k]) => (
              <div key={k} style={{ background: "#0d0d1a", borderRadius: 6, padding: "6px 8px" }}>
                <div style={{ fontSize: 10, color: "#555", marginBottom: 2 }}>{l}</div>
                <div style={{ fontSize: 12, color: zone[k] ? "#e0e0f0" : "#333", fontStyle: zone[k] ? "normal" : "italic" }}>{zone[k] || "—"}</div>
              </div>
            ))}
          </div>
          <div style={{ display: "flex", gap: 8, marginTop: 10 }}>
            {zone.status === STATUS.AI && <Btn small variant="outline" onClick={() => onConfirm(zone.id)}>✓ Confirm</Btn>}
            <Btn small variant="ghost" onClick={() => onDelete(zone.id)}>Remove</Btn>
          </div>
        </div>
      )}
    </div>
  );
}

// ── ADD FIELD MODAL ──────────────────────────────────────────

function AddFieldModal({ onAdd, onClose }) {
  const [label, setLabel] = useState("");
  const [value, setValue] = useState("");
  return (
    <div style={{ position: "fixed", inset: 0, background: "#000000cc", zIndex: 300, display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}>
      <div style={{ background: "#1a1a2e", borderRadius: 12, padding: 20, width: "100%", maxWidth: 400 }}>
        <div style={{ fontWeight: 700, color: "#fff", marginBottom: 16 }}>Add Field Manually</div>
        <div style={{ marginBottom: 10 }}>
          <div style={{ fontSize: 11, color: "#8888aa", marginBottom: 5 }}>Label</div>
          <Input value={label} onChange={setLabel} placeholder="e.g. Ownership Structure" />
        </div>
        <div style={{ marginBottom: 16 }}>
          <div style={{ fontSize: 11, color: "#8888aa", marginBottom: 5 }}>Value</div>
          <Input value={value} onChange={setValue} placeholder="e.g. PT Bali Sunset Group" multiline rows={3} />
        </div>
        <div style={{ display: "flex", gap: 8 }}>
          <Btn full onClick={() => { if (label.trim() && value.trim()) { onAdd(label.trim(), value.trim()); onClose(); } }}>Add</Btn>
          <Btn full variant="ghost" onClick={onClose}>Cancel</Btn>
        </div>
      </div>
    </div>
  );
}

// ── INGEST MODAL ─────────────────────────────────────────────

async function extractFromInputs(apiInputs, existingPillars) {
  const systemPrompt = `You are helping onboard hospitality venues for GRF Venue Intelligence Platform.
Extract structured data and map to 5 pillars. Only extract what is explicitly stated.

PILLARS:
1. ops: venue name, type, location, ownership structure
2. people: who owns POS data, who retrieves CCTV, who runs EOD — name + contact channel only
3. pos: POS system name, terminal labels mapped to zones, sale types, EOD routine, where outputs live
4. spatial: zones with Morphim enums (zone_class: SEATING/BAR/ENTRY/STORAGE/CIRCULATION/ANCHOR/STAFF/PAYMENT; service_mode: TABLE_SERVICE/COUNTER_SERVICE/NONE; boundary: OPEN/SEMI_PRIVATE/CLOSED; spend_profile: HIGH/MEDIUM/LOW/NONE), camera_ids, operational loops as hardware-agnostic trigger→channel→actor
5. software: all systems (POS, booking, inventory, comms, security)

RULES: confirmed=explicitly stated, ai-guessed=inferred. Merge with existing, never overwrite confirmed. Custom fields=suggest separately.

Respond ONLY valid JSON:
{
  "extracted": {
    "ops": [{"label":"...","value":"...","status":"confirmed|ai-guessed"}],
    "people": [{"label":"...","value":"...","status":"confirmed|ai-guessed"}],
    "pos": [{"label":"...","value":"...","status":"confirmed|ai-guessed"}],
    "spatial": {
      "zones": [{"name":"...","zone_class":"...","service_mode":"...","boundary":"...","spend_profile":"...","camera_id":"...","pos_terminal":"...","status":"confirmed|ai-guessed"}],
      "loops": [{"trigger":"...","channel":"...","actor":"..."}]
    },
    "software": [{"label":"...","value":"...","status":"confirmed|ai-guessed"}],
    "custom": [{"label":"...","value":"...","pillar":"ops|people|pos|software","status":"ai-guessed"}]
  },
  "autoNote": "1-2 sentence summary",
  "missingFields": ["list of important gaps"]
}`;

  const resp = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      model: "claude-sonnet-4-20250514", max_tokens: 3000,
      system: systemPrompt,
      messages: [{
        role: "user", content: [
          { type: "text", text: `Existing data:\n${JSON.stringify(existingPillars, null, 2)}\n\nNEW INPUTS:` },
          ...apiInputs
        ]
      }]
    })
  });
  const data = await resp.json();
  const text = data.content.map(b => b.text || "").join("");
  return JSON.parse(text.replace(/```json|```/g, "").trim());
}

function IngestModal({ venue, onClose, onExtracted }) {
  const [inputs, setInputs] = useState([{ id: uid(), mode: "text", content: "", label: "Input 1", mediaType: "" }]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const addInput = () => setInputs(p => [...p, { id: uid(), mode: "text", content: "", label: `Input ${p.length + 1}`, mediaType: "" }]);
  const update = (id, field, val) => setInputs(p => p.map(i => i.id === id ? { ...i, [field]: val } : i));
  const handleFile = (id, file) => {
    const reader = new FileReader();
    if (file.type.startsWith("image/")) {
      reader.readAsDataURL(file);
      reader.onload = () => setInputs(p => p.map(i => i.id === id ? { ...i, mode: "image", content: reader.result.split(",")[1], mediaType: file.type, label: file.name } : i));
    } else {
      reader.readAsText(file);
      reader.onload = () => setInputs(p => p.map(i => i.id === id ? { ...i, content: reader.result, label: file.name } : i));
    }
  };

  const run = async () => {
    const valid = inputs.filter(i => i.content.trim());
    if (!valid.length) { setError("Add at least one input."); return; }
    setLoading(true); setError("");
    try {
      const apiInputs = valid.map(inp => inp.mode === "image"
        ? { type: "image", source: { type: "base64", media_type: inp.mediaType, data: inp.content } }
        : { type: "text", text: `[${inp.label}]:\n${inp.content}` });
      const result = await extractFromInputs(apiInputs, venue.pillars);
      onExtracted(result);
    } catch (e) { setError("Extraction failed. Check input and retry."); }
    setLoading(false);
  };

  return (
    <div style={{ position: "fixed", inset: 0, background: "#000000cc", zIndex: 100, display: "flex", alignItems: "flex-end", justifyContent: "center" }}>
      <div style={{ background: "#0d0d1a", border: "1px solid #E6394630", borderRadius: "16px 16px 0 0", width: "100%", maxWidth: 640, maxHeight: "88vh", overflow: "auto", padding: 20 }}>
        <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 12 }}>
          <span style={{ color: "#fff", fontWeight: 700, fontSize: 16 }}>Import & Extract</span>
          <button onClick={onClose} style={{ background: "none", border: "none", color: "#8888aa", cursor: "pointer", fontSize: 22 }}>×</button>
        </div>
        <div style={{ fontSize: 12, color: "#8888aa", marginBottom: 14 }}>Paste transcripts, notes, or upload files/images. Multiple inputs combined in one extraction.</div>

        {inputs.map(inp => (
          <div key={inp.id} style={{ background: "#1a1a2e", borderRadius: 8, padding: 12, marginBottom: 10 }}>
            <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 8 }}>
              <span style={{ fontSize: 11, color: "#8888aa" }}>{inp.label}</span>
              {inputs.length > 1 && <button onClick={() => setInputs(p => p.filter(i => i.id !== inp.id))} style={{ background: "none", border: "none", color: "#555", cursor: "pointer" }}>×</button>}
            </div>
            <div style={{ display: "flex", gap: 6, marginBottom: 8 }}>
              {["text", "file"].map(m => (
                <button key={m} onClick={() => update(inp.id, "mode", m)} style={{ fontSize: 11, padding: "4px 10px", borderRadius: 4, cursor: "pointer", background: (inp.mode === m || (m === "file" && inp.mode === "image")) ? "#E63946" : "#ffffff10", border: "none", color: "#fff" }}>
                  {m === "text" ? "Text / Paste" : "File / Image"}
                </button>
              ))}
            </div>
            {inp.mode === "text" || inp.mode === "text"
              ? inp.mode !== "image" && <textarea placeholder="Paste transcript, notes, PDF text..." value={inp.content} onChange={e => update(inp.id, "content", e.target.value)} style={{ width: "100%", height: 100, background: "#0d0d1a", border: "1px solid #ffffff15", borderRadius: 6, padding: 10, color: "#e0e0f0", fontSize: 12, resize: "vertical", fontFamily: "inherit", boxSizing: "border-box" }} />
              : null}
            {(inp.mode === "file" || inp.mode === "image") && (
              <div>
                <input type="file" accept=".txt,.pdf,.md,.csv,.docx,image/*" onChange={e => e.target.files[0] && handleFile(inp.id, e.target.files[0])} style={{ color: "#8888aa", fontSize: 12 }} />
                {inp.content && <div style={{ marginTop: 6, fontSize: 11, color: "#22c55e" }}>✓ {inp.label} ready</div>}
              </div>
            )}
          </div>
        ))}

        <button onClick={addInput} style={{ width: "100%", padding: 10, background: "none", border: "1px dashed #ffffff15", borderRadius: 8, color: "#8888aa", cursor: "pointer", fontSize: 13, marginBottom: 12 }}>+ Add another input</button>
        {error && <div style={{ color: "#ef4444", fontSize: 12, marginBottom: 10 }}>{error}</div>}
        <Btn full onClick={run} disabled={loading}>{loading ? "Extracting..." : "Extract & Review"}</Btn>
      </div>
    </div>
  );
}

// ── REVIEW MODAL ─────────────────────────────────────────────

function ReviewModal({ result, onApprove, onClose }) {
  const pillars = ["ops", "people", "pos", "software"];
  const allFields = pillars.flatMap(k => (result.extracted[k] || []).map((f, i) => ({ ...f, pillar: k, _rid: `${k}-${i}` })));
  const zones = (result.extracted.spatial?.zones || []).map((z, i) => ({ ...z, _rid: `z-${i}` }));
  const loops = result.extracted.spatial?.loops || [];
  const custom = (result.extracted.custom || []).map((f, i) => ({ ...f, _rid: `c-${i}` }));
  const [sel, setSel] = useState(() => Object.fromEntries([...allFields, ...zones].map(x => [x._rid, true])));
  const [csel, setCsel] = useState({});

  return (
    <div style={{ position: "fixed", inset: 0, background: "#000000cc", zIndex: 200, overflow: "auto" }}>
      <div style={{ background: "#0d0d1a", minHeight: "100%", padding: 20, maxWidth: 640, margin: "0 auto" }}>
        <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 16 }}>
          <span style={{ color: "#fff", fontWeight: 700, fontSize: 16 }}>Review Extraction</span>
          <button onClick={onClose} style={{ background: "none", border: "none", color: "#8888aa", cursor: "pointer", fontSize: 22 }}>×</button>
        </div>

        {result.autoNote && (
          <div style={{ background: "#1a1a2e", borderRadius: 8, padding: 12, marginBottom: 14, borderLeft: "3px solid #E63946" }}>
            <div style={{ fontSize: 10, color: "#E63946", marginBottom: 4, textTransform: "uppercase", letterSpacing: 0.5 }}>AI Summary</div>
            <div style={{ fontSize: 13, color: "#e0e0f0" }}>{result.autoNote}</div>
          </div>
        )}

        {allFields.length > 0 && (
          <div style={{ marginBottom: 14 }}>
            <div style={{ fontSize: 11, color: "#8888aa", marginBottom: 8, textTransform: "uppercase", letterSpacing: 0.5 }}>Fields — deselect to reject</div>
            {allFields.map(f => (
              <label key={f._rid} style={{ display: "flex", gap: 10, alignItems: "flex-start", background: sel[f._rid] ? "#1a1a2e" : "#0d0d1a", border: `1px solid ${sel[f._rid] ? "#ffffff10" : "#ffffff05"}`, borderRadius: 8, padding: "10px 12px", marginBottom: 6, cursor: "pointer" }}>
                <input type="checkbox" checked={!!sel[f._rid]} onChange={() => setSel(p => ({ ...p, [f._rid]: !p[f._rid] }))} style={{ marginTop: 2, accentColor: "#E63946" }} />
                <div style={{ flex: 1 }}>
                  <div style={{ display: "flex", gap: 6, marginBottom: 2 }}>
                    <span style={{ fontSize: 10, color: "#555", textTransform: "uppercase" }}>{PILLAR_LABELS[f.pillar]}</span>
                    <Badge status={f.status} />
                  </div>
                  <div style={{ fontSize: 11, color: "#8888aa" }}>{f.label}</div>
                  <div style={{ fontSize: 13, color: "#d0d0e8" }}>{f.value}</div>
                </div>
              </label>
            ))}
          </div>
        )}

        {zones.length > 0 && (
          <div style={{ marginBottom: 14 }}>
            <div style={{ fontSize: 11, color: "#8888aa", marginBottom: 8, textTransform: "uppercase", letterSpacing: 0.5 }}>Zones</div>
            {zones.map(z => (
              <label key={z._rid} style={{ display: "flex", gap: 10, alignItems: "flex-start", background: sel[z._rid] ? "#1a1a2e" : "#0d0d1a", border: `1px solid ${sel[z._rid] ? "#ffffff10" : "#ffffff05"}`, borderRadius: 8, padding: "10px 12px", marginBottom: 6, cursor: "pointer" }}>
                <input type="checkbox" checked={!!sel[z._rid]} onChange={() => setSel(p => ({ ...p, [z._rid]: !p[z._rid] }))} style={{ marginTop: 2, accentColor: "#E63946" }} />
                <div>
                  <div style={{ fontSize: 13, fontWeight: 600, color: "#e0e0f0" }}>{z.name}</div>
                  <div style={{ fontSize: 11, color: "#8888aa" }}>{[z.zone_class, z.boundary, z.spend_profile].filter(Boolean).join(" · ")}</div>
                  {z.camera_id && <div style={{ fontSize: 11, color: "#8888aa" }}>Camera: {z.camera_id}</div>}
                </div>
              </label>
            ))}
          </div>
        )}

        {custom.length > 0 && (
          <div style={{ marginBottom: 14 }}>
            <div style={{ fontSize: 11, color: "#f59e0b", marginBottom: 8, textTransform: "uppercase", letterSpacing: 0.5 }}>Custom Fields (AI Suggested — opt in)</div>
            {custom.map(f => (
              <label key={f._rid} style={{ display: "flex", gap: 10, background: csel[f._rid] ? "#1a1a0e" : "#0d0d1a", border: `1px solid ${csel[f._rid] ? "#f59e0b30" : "#ffffff05"}`, borderRadius: 8, padding: "10px 12px", marginBottom: 6, cursor: "pointer" }}>
                <input type="checkbox" checked={!!csel[f._rid]} onChange={() => setCsel(p => ({ ...p, [f._rid]: !p[f._rid] }))} style={{ marginTop: 2, accentColor: "#f59e0b" }} />
                <div>
                  <div style={{ fontSize: 10, color: "#f59e0b", marginBottom: 2 }}>→ {PILLAR_LABELS[f.pillar] || f.pillar}</div>
                  <div style={{ fontSize: 11, color: "#8888aa" }}>{f.label}</div>
                  <div style={{ fontSize: 13, color: "#d0d0e8" }}>{f.value}</div>
                </div>
              </label>
            ))}
          </div>
        )}

        {result.missingFields?.length > 0 && (
          <div style={{ background: "#1a1a2e", borderRadius: 8, padding: 12, marginBottom: 16, borderLeft: "3px solid #f59e0b" }}>
            <div style={{ fontSize: 10, color: "#f59e0b", marginBottom: 6, textTransform: "uppercase", letterSpacing: 0.5 }}>Still Missing</div>
            {result.missingFields.map((f, i) => <div key={i} style={{ fontSize: 12, color: "#8888aa", marginBottom: 3 }}>· {f}</div>)}
          </div>
        )}

        <Btn full onClick={() => {
          onApprove({
            fields: allFields.filter(f => sel[f._rid]),
            zones: zones.filter(z => sel[z._rid]),
            loops,
            custom: custom.filter(f => csel[f._rid]),
            autoNote: result.autoNote
          });
        }}>Add Approved Items to Venue</Btn>
      </div>
    </div>
  );
}

// ── OUTPUT ───────────────────────────────────────────────────

function OutputView({ venue }) {
  const [copied, setCopied] = useState(false);
  const json = {
    venue_id: venue.id, venue_name: venue.name, venue_type: venue.type, location: venue.location,
    generated_at: new Date().toISOString(),
    zones: (venue.pillars.spatial.zones || []).map(z => ({ name: z.name, morphim: { zone_class: z.zone_class, service_mode: z.service_mode, boundary: z.boundary, spend_profile: z.spend_profile }, camera_id: z.camera_id || null, pos_terminal: z.pos_terminal || null, confidence: z.status })),
    operational_loops: (venue.pillars.spatial.loops || []).map(l => ({ trigger: l.trigger, channel: l.channel, actor: l.actor })),
    access_map: (venue.pillars.people.fields || []).map(f => ({ role: f.label, owner: f.value, confidence: f.status })),
    pos: { system: venue.pillars.pos.fields?.find(f => f.label.toLowerCase().includes("system"))?.value || null },
    software_inventory: (venue.pillars.software.fields || []).map(f => ({ name: f.label, detail: f.value })),
    readiness: { completion_pct: venueProgress(venue), zones_total: (venue.pillars.spatial.zones || []).length, zones_confirmed: (venue.pillars.spatial.zones || []).filter(z => z.status === STATUS.CONFIRMED).length }
  };
  const str = JSON.stringify(json, null, 2);
  const copy = () => { navigator.clipboard.writeText(str); setCopied(true); setTimeout(() => setCopied(false), 2000); };
  const stats = [[json.readiness.zones_confirmed + "/" + json.readiness.zones_total, "Zones confirmed"], [json.access_map.length + " owners", "Access map"], [json.pos.system || "—", "POS System"], [json.readiness.completion_pct + "%", "Readiness"]];
  return (
    <div>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8, marginBottom: 14 }}>
        {stats.map(([v, l]) => (
          <div key={l} style={{ background: "#1a1a2e", borderRadius: 8, padding: "10px 12px", textAlign: "center" }}>
            <div style={{ color: "#E63946", fontWeight: 700, fontSize: 18, marginBottom: 2 }}>{v}</div>
            <div style={{ color: "#8888aa", fontSize: 10 }}>{l}</div>
          </div>
        ))}
      </div>
      <Btn full onClick={copy}>{copied ? "✓ Copied!" : "Copy fisheye_config.json"}</Btn>
      <div style={{ marginTop: 12, background: "#080810", borderRadius: 8, padding: 14, fontFamily: "monospace", fontSize: 11, color: "#7fff7f", overflow: "auto", maxHeight: 380, border: "1px solid #ffffff08", whiteSpace: "pre" }}>{str}</div>
    </div>
  );
}

// ── VENUE PAGE ───────────────────────────────────────────────

function VenuePage({ venue, onUpdate, onBack }) {
  const [tab, setTab] = useState("ops");
  const [showIngest, setShowIngest] = useState(false);
  const [reviewData, setReviewData] = useState(null);
  const [showAddField, setShowAddField] = useState(false);
  const [logText, setLogText] = useState("");

  const updateP = (key, data) => onUpdate({ ...venue, pillars: { ...venue.pillars, [key]: data } });

  const addField = (key, label, value) => {
    const fields = [...(venue.pillars[key].fields || []), { id: uid(), label, value, status: STATUS.CONFIRMED }];
    updateP(key, { ...venue.pillars[key], fields });
  };
  const confirmField = (key, id) => updateP(key, { ...venue.pillars[key], fields: venue.pillars[key].fields.map(f => f.id === id ? { ...f, status: STATUS.CONFIRMED } : f) });
  const editField = (key, id, value) => updateP(key, { ...venue.pillars[key], fields: venue.pillars[key].fields.map(f => f.id === id ? { ...f, value, status: STATUS.CONFIRMED } : f) });
  const deleteField = (key, id) => updateP(key, { ...venue.pillars[key], fields: venue.pillars[key].fields.filter(f => f.id !== id) });
  const confirmZone = (id) => updateP("spatial", { ...venue.pillars.spatial, zones: venue.pillars.spatial.zones.map(z => z.id === id ? { ...z, status: STATUS.CONFIRMED } : z) });
  const deleteZone = (id) => updateP("spatial", { ...venue.pillars.spatial, zones: venue.pillars.spatial.zones.filter(z => z.id !== id) });

  const handleApprove = ({ fields, zones, loops, custom, autoNote }) => {
    const up = { ...venue.pillars };
    ["ops", "people", "pos", "software"].forEach(k => {
      const nf = fields.filter(f => f.pillar === k).map(f => ({ ...f, id: uid() }));
      up[k] = { ...up[k], fields: [...(up[k].fields || []), ...nf] };
    });
    custom.forEach(f => {
      const k = f.pillar || "ops";
      if (up[k]) up[k] = { ...up[k], fields: [...(up[k].fields || []), { ...f, id: uid() }] };
    });
    up.spatial = { ...up.spatial, zones: [...(up.spatial.zones || []), ...zones.map(z => ({ ...z, id: uid() }))], loops: [...(up.spatial.loops || []), ...loops] };
    const entry = { id: uid(), date: new Date().toLocaleDateString("en-GB"), note: autoNote || "Data imported.", auto: true };
    onUpdate({ ...venue, pillars: up, interactionLog: [...(venue.interactionLog || []), entry] });
    setReviewData(null);
  };

  const addLog = () => {
    if (!logText.trim()) return;
    onUpdate({ ...venue, interactionLog: [...(venue.interactionLog || []), { id: uid(), date: new Date().toLocaleDateString("en-GB"), note: logText, auto: false }] });
    setLogText("");
  };

  const pct = venueProgress(venue);
  const tabs = [...PILLAR_KEYS, "log", "output"];
  const tabLabels = { ...PILLAR_LABELS, log: "Log", output: "Output" };
  const isFieldTab = ["ops", "people", "pos", "software"].includes(tab);

  return (
    <div style={{ minHeight: "100vh", background: "#0d0d1a", color: "#e0e0f0" }}>
      {showIngest && <IngestModal venue={venue} onClose={() => setShowIngest(false)} onExtracted={r => { setShowIngest(false); setReviewData(r); }} />}
      {reviewData && <ReviewModal result={reviewData} onApprove={handleApprove} onClose={() => setReviewData(null)} />}
      {showAddField && isFieldTab && <AddFieldModal onAdd={(l, v) => addField(tab, l, v)} onClose={() => setShowAddField(false)} />}

      <div style={{ background: "#1a1a2e", padding: "14px 16px", borderBottom: "1px solid #ffffff0a" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 10 }}>
          <button onClick={onBack} style={{ background: "none", border: "none", color: "#E63946", cursor: "pointer", fontSize: 20, padding: 0 }}>←</button>
          <div style={{ flex: 1 }}>
            <div style={{ fontWeight: 700, fontSize: 17 }}>{venue.name}</div>
            <div style={{ fontSize: 11, color: "#8888aa" }}>{[venue.type, venue.location].filter(Boolean).join(" · ")}</div>
          </div>
          <div style={{ textAlign: "right" }}>
            <div style={{ fontSize: 18, fontWeight: 700, color: pct >= 70 ? "#22c55e" : pct >= 40 ? "#f59e0b" : "#ef4444" }}>{pct}%</div>
            <div style={{ fontSize: 10, color: "#555" }}>ready</div>
          </div>
        </div>
        <Bar pct={pct} />
      </div>

      <div style={{ padding: "12px 16px", borderBottom: "1px solid #ffffff08" }}>
        <Btn full onClick={() => setShowIngest(true)}>⬆ Import & Extract Data</Btn>
      </div>

      <div style={{ display: "flex", overflowX: "auto", borderBottom: "1px solid #ffffff0a", background: "#111120" }}>
        {tabs.map(t => (
          <button key={t} onClick={() => setTab(t)} style={{ padding: "10px 14px", background: "none", border: "none", borderBottom: tab === t ? "2px solid #E63946" : "2px solid transparent", color: tab === t ? "#E63946" : "#8888aa", cursor: "pointer", fontSize: 12, fontWeight: tab === t ? 700 : 400, whiteSpace: "nowrap", fontFamily: "inherit" }}>{tabLabels[t]}</button>
        ))}
      </div>

      <div style={{ padding: 16 }}>
        {isFieldTab && (
          <div>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
              <span style={{ fontSize: 12, color: "#8888aa" }}>{venue.pillars[tab].fields?.length || 0} fields</span>
              <Btn small variant="outline" onClick={() => setShowAddField(true)}>+ Add manually</Btn>
            </div>
            {!venue.pillars[tab].fields?.length && <div style={{ textAlign: "center", color: "#444", fontSize: 13, padding: "30px 0" }}>No data yet. Import or add manually.</div>}
            {(venue.pillars[tab].fields || []).map(f => (
              <FieldCard key={f.id} field={f} onConfirm={id => confirmField(tab, id)} onEdit={(id, v) => editField(tab, id, v)} onDelete={id => deleteField(tab, id)} />
            ))}
          </div>
        )}

        {tab === "spatial" && (
          <div>
            <div style={{ marginBottom: 12, fontSize: 12, color: "#8888aa" }}>{venue.pillars.spatial.zones?.length || 0} zones</div>
            {!venue.pillars.spatial.zones?.length && <div style={{ textAlign: "center", color: "#444", fontSize: 13, padding: "30px 0" }}>No zones yet. Import a transcript or floor plan image.</div>}
            {(venue.pillars.spatial.zones || []).map(z => <ZoneCard key={z.id} zone={z} onConfirm={confirmZone} onDelete={deleteZone} />)}
            {(venue.pillars.spatial.loops || []).length > 0 && (
              <div style={{ marginTop: 16 }}>
                <div style={{ fontSize: 11, color: "#8888aa", marginBottom: 8, textTransform: "uppercase", letterSpacing: 0.5 }}>Operational Loops</div>
                {venue.pillars.spatial.loops.map((l, i) => (
                  <div key={i} style={{ background: "#1a1a2e", borderRadius: 8, padding: "10px 12px", marginBottom: 8 }}>
                    {[["Trigger", l.trigger], ["Channel", l.channel], ["Actor", l.actor]].map(([k, v]) => (
                      <div key={k} style={{ fontSize: 12, color: "#d0d0e8", marginBottom: 2 }}><span style={{ color: "#555", marginRight: 6 }}>{k}:</span>{v}</div>
                    ))}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {tab === "log" && (
          <div>
            <div style={{ display: "flex", gap: 8, marginBottom: 16 }}>
              <input placeholder="Add note..." value={logText} onChange={e => setLogText(e.target.value)}
                onKeyDown={e => e.key === "Enter" && addLog()}
                style={{ flex: 1, background: "#1a1a2e", border: "1px solid #ffffff15", borderRadius: 8, padding: "10px 12px", color: "#e0e0f0", fontSize: 13, fontFamily: "inherit" }} />
              <Btn onClick={addLog}>Add</Btn>
            </div>
            {!(venue.interactionLog || []).length && <div style={{ textAlign: "center", color: "#444", fontSize: 13, padding: "30px 0" }}>No entries yet.</div>}
            {[...(venue.interactionLog || [])].reverse().map(e => (
              <div key={e.id} style={{ background: "#1a1a2e", borderRadius: 8, padding: "10px 12px", marginBottom: 8 }}>
                <div style={{ display: "flex", gap: 8, marginBottom: 4, alignItems: "center" }}>
                  <span style={{ fontSize: 11, color: "#8888aa" }}>{e.date}</span>
                  {e.auto && <span style={{ fontSize: 10, color: "#E63946", background: "#E6394615", padding: "1px 5px", borderRadius: 3 }}>AI</span>}
                </div>
                <div style={{ fontSize: 13, color: "#d0d0e8" }}>{e.note}</div>
              </div>
            ))}
          </div>
        )}

        {tab === "output" && <OutputView venue={venue} />}
      </div>
    </div>
  );
}

// ── HOME PAGE ────────────────────────────────────────────────

function AddVenueForm({ onAdd, onClose }) {
  const [name, setName] = useState("");
  const [type, setType] = useState("");
  const [location, setLocation] = useState("");
  const types = ["Nightclub", "Beach Club", "Restaurant", "Bar", "Rooftop", "Hotel", "Other"];
  return (
    <div style={{ position: "fixed", inset: 0, background: "#000000cc", zIndex: 300, display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}>
      <div style={{ background: "#1a1a2e", borderRadius: 12, padding: 20, width: "100%", maxWidth: 400 }}>
        <div style={{ fontWeight: 700, color: "#fff", marginBottom: 16, fontSize: 16 }}>Add Venue</div>
        <div style={{ marginBottom: 10 }}>
          <div style={{ fontSize: 11, color: "#8888aa", marginBottom: 5 }}>Venue name *</div>
          <Input value={name} onChange={setName} placeholder="e.g. Miss Fish" />
        </div>
        <div style={{ marginBottom: 10 }}>
          <div style={{ fontSize: 11, color: "#8888aa", marginBottom: 5 }}>Type</div>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
            {types.map(t => (
              <button key={t} onClick={() => setType(t)} style={{ padding: "5px 10px", borderRadius: 6, fontSize: 12, cursor: "pointer", background: type === t ? "#E63946" : "#0d0d1a", border: `1px solid ${type === t ? "#E63946" : "#ffffff15"}`, color: "#fff", fontFamily: "inherit" }}>{t}</button>
            ))}
          </div>
        </div>
        <div style={{ marginBottom: 20 }}>
          <div style={{ fontSize: 11, color: "#8888aa", marginBottom: 5 }}>Location</div>
          <Input value={location} onChange={setLocation} placeholder="e.g. Seminyak, Bali" />
        </div>
        <div style={{ display: "flex", gap: 8 }}>
          <Btn full onClick={() => { if (name.trim()) onAdd(name.trim(), type, location); }} disabled={!name.trim()}>Create Venue</Btn>
          <Btn full variant="ghost" onClick={onClose}>Cancel</Btn>
        </div>
      </div>
    </div>
  );
}

function HomePage({ venues, onSelect, onAdd, onExport, onImport }) {
  const [showAdd, setShowAdd] = useState(false);
  const recent = venues.flatMap(v => (v.interactionLog || []).map(e => ({ ...e, venueName: v.name, venueId: v.id }))).sort((a, b) => b.id.localeCompare(a.id)).slice(0, 5);
  return (
    <div style={{ minHeight: "100vh", background: "#0d0d1a", color: "#e0e0f0" }}>
      {showAdd && <AddVenueForm onAdd={(n, t, l) => { onAdd(n, t, l); setShowAdd(false); }} onClose={() => setShowAdd(false)} />}
      <div style={{ background: "#1a1a2e", padding: "20px 16px", borderBottom: "1px solid #ffffff0a" }}>
        <div style={{ fontSize: 10, color: "#E63946", letterSpacing: 3, textTransform: "uppercase", marginBottom: 4 }}>GRF</div>
        <div style={{ fontSize: 22, fontWeight: 800, letterSpacing: -0.5 }}>Venue Intelligence</div>
        <div style={{ fontSize: 12, color: "#8888aa", marginTop: 3 }}>{venues.length} venue{venues.length !== 1 ? "s" : ""} · Field Onboarding Platform</div>
      </div>
      <div style={{ padding: 16 }}>
        <button onClick={() => setShowAdd(true)} style={{ width: "100%", padding: 14, background: "none", border: "2px dashed #E6394635", borderRadius: 10, color: "#E63946", fontSize: 14, cursor: "pointer", marginBottom: 20, fontFamily: "inherit", fontWeight: 600 }}>
          + Add Venue
        </button>
        {!venues.length && <div style={{ textAlign: "center", color: "#444", fontSize: 14, padding: "40px 0" }}>No venues yet. Add your first to begin.</div>}
        {venues.map(v => {
          const pct = venueProgress(v);
          const last = v.interactionLog?.[v.interactionLog.length - 1];
          return (
            <div key={v.id} onClick={() => onSelect(v.id)} style={{ background: "#1a1a2e", borderRadius: 10, padding: "14px 16px", marginBottom: 10, cursor: "pointer", border: "1px solid #ffffff08" }}>
              <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 8 }}>
                <div>
                  <div style={{ fontWeight: 700, fontSize: 15 }}>{v.name}</div>
                  <div style={{ fontSize: 11, color: "#8888aa" }}>{[v.type, v.location].filter(Boolean).join(" · ") || "No type set"}</div>
                </div>
                <div style={{ textAlign: "right" }}>
                  <div style={{ fontSize: 18, fontWeight: 700, color: pct >= 70 ? "#22c55e" : pct >= 40 ? "#f59e0b" : "#ef4444" }}>{pct}%</div>
                  <div style={{ fontSize: 10, color: "#555" }}>ready</div>
                </div>
              </div>
              <Bar pct={pct} />
              {last && <div style={{ marginTop: 8, fontSize: 11, color: "#444" }}>{last.date} — {last.note.slice(0, 65)}{last.note.length > 65 ? "..." : ""}</div>}
            </div>
          );
        })}

        {recent.length > 0 && (
          <div style={{ marginTop: 16 }}>
            <div style={{ fontSize: 11, color: "#8888aa", marginBottom: 10, textTransform: "uppercase", letterSpacing: 0.5 }}>Recent Activity</div>
            {recent.map(e => (
              <div key={e.id} onClick={() => onSelect(e.venueId)} style={{ borderLeft: "2px solid #E6394625", paddingLeft: 12, marginBottom: 12, cursor: "pointer" }}>
                <div style={{ fontSize: 11, color: "#555" }}>{e.date} · {e.venueName}</div>
                <div style={{ fontSize: 12, color: "#8888aa" }}>{e.note.slice(0, 80)}{e.note.length > 80 ? "..." : ""}</div>
              </div>
            ))}
          </div>
        )}

        <div style={{ marginTop: 20, borderTop: "1px solid #ffffff08", paddingTop: 16, display: "flex", gap: 10 }}>
          <button onClick={onExport} style={{ flex: 1, padding: 10, background: "#ffffff08", border: "1px solid #ffffff15", borderRadius: 8, color: "#8888aa", fontSize: 12, cursor: "pointer", fontFamily: "inherit" }}>⬇ Export workspace</button>
          <label style={{ flex: 1, padding: 10, background: "#ffffff08", border: "1px solid #ffffff15", borderRadius: 8, color: "#8888aa", fontSize: 12, cursor: "pointer", textAlign: "center" }}>
            ⬆ Import workspace<input type="file" accept=".json" onChange={onImport} style={{ display: "none" }} />
          </label>
        </div>
      </div>
    </div>
  );
}

import { createRoot } from "react-dom/client";

function App() {
  const [venues, setVenues] = useState([]);
  const [selectedId, setSelectedId] = useState(null);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => { loadVenues().then(v => { setVenues(v); setLoaded(true); }); }, []);
  useEffect(() => { if (loaded) saveVenues(venues); }, [venues, loaded]);

  const updateVenue = (v) => setVenues(p => p.map(x => x.id === v.id ? v : x));
  const addVenue = (name, type, location) => {
    const v = DEFAULT_VENUE(name, type, location);
    setVenues(p => [...p, v]);
    setSelectedId(v.id);
  };
  const exportWS = () => {
    const blob = new Blob([JSON.stringify({ venues, exportedAt: new Date().toISOString() }, null, 2)], { type: "application/json" });
    const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = "grf_workspace.json"; a.click();
  };
  const importWS = (e) => {
    const file = e.target.files[0]; if (!file) return;
    const reader = new FileReader();
    reader.onload = () => { try { const d = JSON.parse(reader.result); if (d.venues) setVenues(d.venues); } catch { alert("Invalid file."); } };
    reader.readAsText(file);
  };

  if (!loaded) return <div style={{ background: "#0d0d1a", minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center" }}><div style={{ color: "#E63946" }}>Loading...</div></div>;

  if (selected) return <VenuePage venue={selected} onUpdate={updateVenue} onBack={() => setSelectedId(null)} />;
  return <HomePage venues={venues} onSelect={setSelectedId} onAdd={addVenue} onExport={exportWS} onImport={importWS} />;
}

const root = createRoot(document.getElementById("root"));
root.render(<App />);
