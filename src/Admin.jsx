import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle, ArrowDown, ArrowLeft, ArrowUp, Check, ExternalLink, Eye, ImagePlus, Inbox,
  LayoutGrid, LogOut, Mail, Palette, Pencil, Phone, Plus, Search, Star, Tags, Trash2, Wand2, X,
} from "lucide-react";
import { apiRequest, jsonBody, VIEW_LABELS } from "./api.js";
import { PALETTE, cmykToHex, detectJerseyColours, formatCmyk, hexToCmyk, parseCmyk } from "./palette.js";

const ACCEPTED_TYPES = ["image/jpeg", "image/png", "image/webp"];
let MAX_IMAGE_MB = 50; // updated from /api/config
const MAX_IMAGES = 12;
const pad = (value) => String(value).padStart(2, "0");

const emptyForm = {
  name: "", code: "", categoryId: "", typeId: "", description: "", fabric: "", featured: false, published: false,
};

// ---------------------------------------------------------------------------
// Small UI pieces
// ---------------------------------------------------------------------------

function Toast({ toast, onClose }) {
  useEffect(() => {
    if (!toast) return undefined;
    const timer = setTimeout(onClose, toast.type === "error" ? 7000 : 3500);
    return () => clearTimeout(timer);
  }, [toast, onClose]);
  if (!toast) return null;
  return (
    <div className={`admin-toast ${toast.type}`} role={toast.type === "error" ? "alert" : "status"}>
      {toast.type === "error" ? <AlertTriangle size={17} /> : <Check size={17} />}
      <span>{toast.text}</span>
      <button onClick={onClose} aria-label="Dismiss"><X size={15} /></button>
    </div>
  );
}

function ConfirmDialog({ confirm, onCancel }) {
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!confirm) return undefined;
    setBusy(false);
    const onKey = (event) => event.key === "Escape" && onCancel();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [confirm, onCancel]);
  if (!confirm) return null;
  return (
    <div className="admin-modal-backdrop" role="presentation" onMouseDown={(event) => event.target === event.currentTarget && onCancel()}>
      <div className="admin-modal" role="alertdialog" aria-modal="true" aria-labelledby="confirm-title">
        <h3 id="confirm-title">{confirm.title}</h3>
        <p>{confirm.body}</p>
        <div className="admin-modal-actions">
          <button className="admin-button ghost" onClick={onCancel} autoFocus>Cancel</button>
          <button
            className="admin-button danger"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              await confirm.onConfirm();
              onCancel();
            }}
          >
            {busy ? <span className="spinner" /> : <Trash2 size={15} />} {confirm.action || "Delete"}
          </button>
        </div>
      </div>
    </div>
  );
}

function Switch({ checked, onChange, label, disabled }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      className={`switch ${checked ? "on" : ""}`}
      disabled={disabled}
      onClick={() => onChange(!checked)}
    >
      <i />
    </button>
  );
}

// ---------------------------------------------------------------------------
// Login
// ---------------------------------------------------------------------------

function Login({ onLogin, notice }) {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(event) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const result = await apiRequest("/api/admin/login", jsonBody("POST", { username, password }));
      setPassword("");
      onLogin(result);
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="admin-login-page">
      <a className="admin-back-link" href="/"><ArrowLeft size={16} /> Back to catalog</a>
      <form className="admin-login-card" onSubmit={submit}>
        <img className="admin-login-logo" src="/assets/sublimatique-logo.png" alt="Sublimatique.co" />
        <span className="eyebrow">STUDIO DASHBOARD</span>
        <h1>Sign in<span className="accent-dot">.</span></h1>
        <p>Manage jersey designs, images and enquiries.</p>
        {(error || notice) && <div className="admin-alert error" role="alert">{error || notice}</div>}
        <label>Username<input autoComplete="username" value={username} onChange={(event) => setUsername(event.target.value)} required /></label>
        <label>Password<input type="password" autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} required /></label>
        <button className="button button-accent button-block" disabled={busy}>{busy ? <><span className="spinner" /> Signing in…</> : "Sign in"}</button>
      </form>
      <span className="admin-login-foot">PRIVATE ADMIN ACCESS</span>
    </main>
  );
}

// ---------------------------------------------------------------------------
// Image manager
// ---------------------------------------------------------------------------

let itemKey = 0;
const nextKey = () => `img-${(itemKey += 1)}`;

function defaultView(position) {
  if (position === 0) return "front";
  if (position === 1) return "back";
  return "detail";
}

const MAX_EDGE = 2400;
const formatMb = (bytes) => `${(bytes / 1024 / 1024).toFixed(bytes > 10 * 1024 * 1024 ? 0 : 1)} MB`;

// Resizes to max 2400px on the longest side and re-encodes as WebP (keeps
// transparency). Falls back to PNG/JPEG where the browser can't encode WebP.
// Returns the original file if optimising wouldn't make it smaller.
async function optimiseImage(file) {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, MAX_EDGE / Math.max(bitmap.width, bitmap.height));
  const width = Math.round(bitmap.width * scale);
  const height = Math.round(bitmap.height * scale);
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  context.drawImage(bitmap, 0, 0, width, height);
  bitmap.close?.();
  const toBlob = (type, quality) => new Promise((resolve) => canvas.toBlob(resolve, type, quality));
  let blob = await toBlob("image/webp", 0.9);
  if (!blob || blob.type !== "image/webp") {
    const pixels = context.getImageData(0, 0, width, height).data;
    let transparent = false;
    for (let i = 3; i < pixels.length; i += 16) if (pixels[i] < 250) { transparent = true; break; }
    blob = transparent ? await toBlob("image/png") : await toBlob("image/jpeg", 0.9);
  }
  if (!blob || blob.size >= file.size) return { file, optimised: false };
  const extension = { "image/webp": "webp", "image/png": "png", "image/jpeg": "jpg" }[blob.type];
  const name = `${file.name.replace(/\.[^.]+$/, "")}.${extension}`;
  return { file: new File([blob], name, { type: blob.type }), optimised: true, width, height };
}

function ImageManager({ items, setItems, onError }) {
  const inputRef = useRef(null);
  const [dragging, setDragging] = useState(false);
  const [optimise, setOptimise] = useState(() => {
    try { return localStorage.getItem("smq-optimise") !== "off"; } catch { return true; }
  });
  const [processing, setProcessing] = useState(0);

  async function addFiles(fileList) {
    const files = [...fileList];
    const problems = [];
    const accepted = [];
    if (inputRef.current) inputRef.current.value = "";
    setProcessing(files.length);
    for (const original of files) {
      if (!ACCEPTED_TYPES.includes(original.type)) {
        problems.push(`${original.name}: only JPG, PNG or WebP`);
        continue;
      }
      let file = original;
      let note = "";
      if (optimise) {
        try {
          const result = await optimiseImage(original);
          file = result.file;
          if (result.optimised) note = `Optimised ${formatMb(original.size)} → ${formatMb(file.size)}`;
        } catch {
          note = "Could not optimise; uploading original";
        }
      }
      setProcessing((count) => count - 1);
      if (file.size > MAX_IMAGE_MB * 1024 * 1024) {
        problems.push(`${original.name}: ${formatMb(file.size)} is larger than ${MAX_IMAGE_MB} MB${optimise ? "" : " (turn on “Optimise for web”)"}`);
      } else {
        accepted.push({ file, note });
      }
    }
    setProcessing(0);
    const room = MAX_IMAGES - items.length;
    if (accepted.length > room) problems.push(`Only ${MAX_IMAGES} images per design — ${accepted.length - room} skipped`);
    const added = accepted.slice(0, Math.max(room, 0)).map(({ file, note }, index) => ({
      key: nextKey(),
      kind: "new",
      file,
      note,
      url: URL.createObjectURL(file),
      view: defaultView(items.length + index),
    }));
    if (added.length) setItems((current) => [...current, ...added]);
    if (problems.length) onError(problems.join(". "));
  }

  function update(key, changes) {
    setItems((current) => current.map((item) => (item.key === key ? { ...item, ...changes } : item)));
  }
  function remove(key) {
    setItems((current) => {
      const item = current.find((entry) => entry.key === key);
      if (item?.kind === "new") URL.revokeObjectURL(item.url);
      return current.filter((entry) => entry.key !== key);
    });
  }
  function move(index, direction) {
    setItems((current) => {
      const next = [...current];
      const target = index + direction;
      if (target < 0 || target >= next.length) return current;
      [next[index], next[target]] = [next[target], next[index]];
      return next;
    });
  }

  return (
    <div className="image-manager">
      <div
        className={`dropzone ${dragging ? "dragging" : ""}`}
        onDragOver={(event) => { event.preventDefault(); setDragging(true); }}
        onDragLeave={() => setDragging(false)}
        onDrop={(event) => { event.preventDefault(); setDragging(false); addFiles(event.dataTransfer.files); }}
        onClick={() => inputRef.current?.click()}
        role="button"
        tabIndex={0}
        onKeyDown={(event) => (event.key === "Enter" || event.key === " ") && inputRef.current?.click()}
      >
        <ImagePlus size={26} />
        <strong>Drop jersey images here or click to browse</strong>
        <span>JPG, PNG or WebP · max {MAX_IMAGES} images · {optimise ? "large files are shrunk automatically" : `up to ${MAX_IMAGE_MB} MB each`}</span>
        {processing > 0 && <span className="optimising"><span className="spinner" /> Optimising {processing} image{processing === 1 ? "" : "s"}…</span>}
        <input
          ref={inputRef}
          type="file"
          accept={ACCEPTED_TYPES.join(",")}
          multiple
          hidden
          data-testid="image-input"
          onChange={(event) => addFiles(event.target.files)}
        />
      </div>
      <label className="optimise-toggle">
        <input
          type="checkbox"
          checked={optimise}
          onChange={(event) => {
            setOptimise(event.target.checked);
            try { localStorage.setItem("smq-optimise", event.target.checked ? "on" : "off"); } catch { /* ignore */ }
          }}
        />
        <span><strong>Optimise for web</strong> (recommended): resize to 2400px and convert to WebP. Saves storage and loads fast for customers. Keep your print originals on your computer.</span>
      </label>
      {items.length > 0 && (
        <ol className="image-list">
          {items.map((item, index) => (
            <li key={item.key} className="image-item">
              <div className="image-thumb">
                <img
                  src={item.url}
                  alt={`${VIEW_LABELS[item.view]} view`}
                  onLoad={(event) => {
                    const width = event.currentTarget.naturalWidth;
                    if (item.kind === "new" && width && width < 800 && !item.lowRes) update(item.key, { lowRes: width });
                  }}
                />
                {index === 0 && <span className="cover-badge">Cover</span>}
                {item.kind === "new" && <span className="new-badge">New</span>}
              </div>
              <div className="image-controls">
                <select value={item.view} onChange={(event) => update(item.key, { view: event.target.value })} aria-label="Image view">
                  {Object.entries(VIEW_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                </select>
                {item.lowRes && <span className="lowres-warning" title="Low resolution may look blurry">Low-res ({item.lowRes}px)</span>}
                {item.note && <span className="optimised-note">{item.note}</span>}
                <div className="image-buttons">
                  <button type="button" onClick={() => move(index, -1)} disabled={index === 0} aria-label="Move image earlier"><ArrowUp size={14} /></button>
                  <button type="button" onClick={() => move(index, 1)} disabled={index === items.length - 1} aria-label="Move image later"><ArrowDown size={14} /></button>
                  <button type="button" className="danger" onClick={() => remove(item.key)} aria-label="Remove image"><Trash2 size={14} /></button>
                </div>
              </div>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

function ColourEditor({ colours, setColours, coverUrl, autoDetect }) {
  const [chartOpen, setChartOpen] = useState(false);
  const [detecting, setDetecting] = useState(false);
  const [detectError, setDetectError] = useState("");
  const lastDetected = useRef("");

  const update = (index, changes) => setColours((list) => list.map((item, i) => (i === index ? { ...item, ...changes } : item)));
  const has = (name) => colours.some((colour) => colour.name.toLowerCase() === name.toLowerCase());

  const detect = useCallback(async (replaceAuto = true) => {
    if (!coverUrl) return;
    setDetecting(true);
    setDetectError("");
    try {
      const found = await detectJerseyColours(coverUrl);
      setColours((list) => {
        const kept = replaceAuto ? list.filter((colour) => colour.source !== "auto") : list;
        const names = new Set(kept.map((colour) => colour.name.toLowerCase()));
        const added = found
          .filter((swatch) => !names.has(swatch.name.toLowerCase()))
          .map((swatch) => ({ key: nextKey(), name: swatch.name, hex: swatch.hex, cmyk: swatch.code, source: "auto" }));
        return [...kept, ...added].slice(0, 12);
      });
      if (!found.length) setDetectError("No clear colours found in the cover image.");
    } catch (error) {
      setDetectError(error.message);
    } finally {
      setDetecting(false);
    }
  }, [coverUrl, setColours]);

  // Auto-detect once per new cover image when the design has no colours yet.
  useEffect(() => {
    if (!autoDetect || !coverUrl || lastDetected.current === coverUrl) return;
    if (colours.length) return;
    lastDetected.current = coverUrl;
    detect(false);
  }, [autoDetect, coverUrl, colours.length, detect]);

  const autoCount = colours.filter((colour) => colour.source === "auto").length;

  return (
    <div className="colour-editor">
      <div className="colour-tools">
        <button type="button" className="admin-button small" onClick={() => detect(true)} disabled={!coverUrl || detecting}>
          {detecting ? <span className="spinner" /> : <Wand2 size={14} />} {autoCount ? "Re-detect from cover" : "Auto-detect from cover"}
        </button>
        <button type="button" className="admin-button ghost small" onClick={() => setChartOpen((open) => !open)} aria-expanded={chartOpen}>
          <Palette size={14} /> {chartOpen ? "Hide CMYK chart" : "Choose from CMYK chart"}
        </button>
        {autoCount > 0 && (
          <button type="button" className="admin-button ghost small" onClick={() => setColours((list) => list.filter((colour) => colour.source !== "auto"))}>
            <X size={14} /> Remove auto colours ({autoCount})
          </button>
        )}
      </div>
      {!coverUrl && <p className="panel-help">Add a jersey image to detect its colours automatically.</p>}
      {detectError && <p className="colour-note">{detectError}</p>}

      {chartOpen && (
        <div className="cmyk-chart" role="group" aria-label="CMYK colour chart">
          {PALETTE.map((swatch) => {
            const selected = has(swatch.name);
            return (
              <button
                type="button"
                key={swatch.name}
                className={`chart-swatch ${selected ? "selected" : ""}`}
                aria-pressed={selected}
                title={`${swatch.name} · ${swatch.code}`}
                onClick={() => setColours((list) => (selected
                  ? list.filter((colour) => colour.name.toLowerCase() !== swatch.name.toLowerCase())
                  : list.length >= 12 ? list : [...list, { key: nextKey(), name: swatch.name, hex: swatch.hex, cmyk: swatch.code, source: "manual" }]))}
              >
                <i style={{ background: swatch.hex }}>{selected && <Check size={13} />}</i>
                <strong>{swatch.name}</strong>
                <small>{swatch.code}</small>
              </button>
            );
          })}
        </div>
      )}

      {colours.length > 0 ? (
        <ul className="colour-list">
          {colours.map((colour, index) => (
            <li className="colour-row" key={colour.key}>
              <label className="colour-chip" style={{ background: /^#[0-9a-f]{6}$/i.test(colour.hex) ? colour.hex : "#000" }} title="Pick a custom colour">
                <input
                  type="color"
                  value={/^#[0-9a-f]{6}$/i.test(colour.hex) ? colour.hex : "#000000"}
                  onChange={(event) => update(index, { hex: event.target.value, cmyk: formatCmyk(hexToCmyk(event.target.value)), source: "manual" })}
                  aria-label={`Colour ${index + 1} picker`}
                />
              </label>
              <input
                value={colour.name}
                maxLength={60}
                placeholder="Colour name"
                onChange={(event) => update(index, { name: event.target.value })}
                aria-label={`Colour ${index + 1} name`}
                required
              />
              <input
                className="cmyk-input"
                value={colour.cmyk}
                maxLength={20}
                placeholder="C0 M0 Y0 K0"
                onChange={(event) => {
                  const value = event.target.value.toUpperCase();
                  const parsed = parseCmyk(value);
                  update(index, parsed ? { cmyk: value, hex: cmykToHex(parsed), source: "manual" } : { cmyk: value });
                }}
                aria-label={`Colour ${index + 1} CMYK`}
              />
              {colour.source === "auto" ? <span className="auto-badge" title="Detected from the cover image">Auto</span> : <span />}
              <button type="button" onClick={() => setColours((list) => list.filter((_, i) => i !== index))} aria-label={`Remove ${colour.name || `colour ${index + 1}`}`}><Trash2 size={14} /></button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="colour-note">No colours yet.</p>
      )}
      {colours.length < 12 && (
        <button type="button" className="admin-button ghost small" onClick={() => setColours((list) => [...list, { key: nextKey(), name: "", hex: "#ffffff", cmyk: "C0 M0 Y0 K0", source: "manual" }])}>
          <Plus size={14} /> Add custom colour
        </button>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Design editor
// ---------------------------------------------------------------------------

function DesignEditor({ design, categories, types, onSaved, onCancel, notify, onAuthError }) {
  const [form, setForm] = useState(() => (design ? {
    name: design.name,
    code: design.code,
    categoryId: String(design.categoryId),
    typeId: design.typeId ? String(design.typeId) : "",
    description: design.description,
    fabric: design.fabric,
    featured: design.featured,
    published: design.published,
  } : { ...emptyForm, categoryId: String(categories[0]?.id || ""), typeId: String(types[0]?.id || "") }));
  const [items, setItems] = useState(() => (design?.images || []).map((image) => ({
    key: nextKey(), kind: "existing", id: image.id, url: image.url, view: image.view,
  })));
  const [colours, setColours] = useState(() => (design?.colours || []).map((colour) => ({ ...colour, cmyk: colour.cmyk || formatCmyk(hexToCmyk(colour.hex)), source: colour.source || "manual", key: nextKey() })));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const itemsRef = useRef(items);
  itemsRef.current = items;

  useEffect(() => () => {
    itemsRef.current.forEach((item) => item.kind === "new" && URL.revokeObjectURL(item.url));
  }, []);

  const set = (key) => (event) => setForm((current) => ({ ...current, [key]: event.target.type === "checkbox" ? event.target.checked : event.target.value }));

  async function submit(event) {
    event.preventDefault();
    setError("");
    if (!items.length) {
      setError("Add at least one jersey image.");
      return;
    }
    const badColour = colours.find((colour) => !/^#[0-9a-f]{6}$/i.test(colour.hex) || !colour.name.trim() || !parseCmyk(colour.cmyk) || parseCmyk(colour.cmyk).some((v) => v > 100));
    if (badColour) {
      setError(`Check colour “${badColour.name || "unnamed"}”: it needs a name and a CMYK value like C100 M70 Y0 K0 (each 0–100).`);
      return;
    }
    setBusy(true);
    const data = new FormData();
    Object.entries(form).forEach(([key, value]) => data.set(key, String(value)));
    data.set("colours", JSON.stringify(colours.map(({ name, hex, cmyk, source }) => ({ name: name.trim(), hex, cmyk, source }))));
    const order = [];
    let fileIndex = 0;
    for (const item of items) {
      if (item.kind === "existing") order.push({ kind: "existing", id: item.id, view: item.view });
      else {
        data.append("images", item.file, item.file.name);
        order.push({ kind: "new", index: fileIndex, view: item.view });
        fileIndex += 1;
      }
    }
    data.set("imageOrder", JSON.stringify(order));
    try {
      const saved = await apiRequest(design ? `/api/designs/${design.id}` : "/api/designs", {
        method: design ? "PUT" : "POST",
        body: data,
      });
      notify("success", design ? `“${saved.name}” updated.` : `“${saved.name}” added${saved.published ? " and published" : " as a draft"}.`);
      onSaved(saved);
    } catch (requestError) {
      if (requestError.status === 401) onAuthError();
      setError(requestError.message);
      setBusy(false);
    }
  }

  return (
    <form className="design-editor" onSubmit={submit} noValidate={false}>
      <div className="editor-heading">
        <div>
          <span className="eyebrow">{design ? `EDITING ${design.code}` : "NEW DESIGN"}</span>
          <h1>{design ? design.name : "Upload a jersey design"}<span className="accent-dot">.</span></h1>
        </div>
        <button type="button" className="admin-button ghost" onClick={onCancel}><ArrowLeft size={15} /> Back to designs</button>
      </div>

      {error && <div className="admin-alert error" role="alert">{error}</div>}

      <div className="editor-grid">
        <section className="admin-panel">
          <h2 className="panel-title">Images</h2>
          <p className="panel-help">The first image is the cover. Tag front and back views so customers can flip between them.</p>
          <ImageManager items={items} setItems={setItems} onError={(message) => notify("error", message)} />
        </section>

        <section className="admin-panel">
          <h2 className="panel-title">Product details</h2>
          <label>Design name<input name="name" value={form.name} onChange={set("name")} maxLength={120} required placeholder="e.g. Volt Surge" /></label>
          <div className="admin-form-row">
            <label>Design code<input name="code" value={form.code} onChange={set("code")} maxLength={40} required pattern="[A-Za-z0-9][A-Za-z0-9._\-]*" placeholder="e.g. SMQ-FB-001" /></label>
            <label>Fabric <span className="optional-label">optional</span><input name="fabric" value={form.fabric} onChange={set("fabric")} maxLength={120} placeholder="e.g. Microfiber 160gsm" /></label>
          </div>
          <div className="admin-form-row">
            <label>Jersey type
              <select name="typeId" value={form.typeId} onChange={set("typeId")}>
                <option value="">— None —</option>
                {types.map((type) => <option key={type.id} value={type.id}>{type.name}</option>)}
              </select>
            </label>
            <label>Category
              <select name="categoryId" value={form.categoryId} onChange={set("categoryId")} required>
                {categories.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}
              </select>
            </label>
          </div>
          <label>Description <span className="optional-label">optional</span>
            <textarea name="description" value={form.description} onChange={set("description")} maxLength={2000} rows={5} placeholder="Design story, sublimation details, suggested use…" />
            <small className="char-count">{form.description.length} / 2000</small>
          </label>

          <h2 className="panel-title spaced">Colour variations</h2>
          <p className="panel-help">Colours are detected from the cover image and matched to the CMYK chart. Delete any you don't want, or pick more from the chart.</p>
          <ColourEditor colours={colours} setColours={setColours} coverUrl={items[0]?.url} autoDetect={!design || !design.colours.length} />

          <h2 className="panel-title spaced">Visibility</h2>
          <div className="visibility-options">
            <label className="toggle-row">
              <Switch checked={form.published} onChange={(value) => setForm((current) => ({ ...current, published: value }))} label="Published" />
              <span><strong>Published</strong><small>Visible in the public catalog</small></span>
            </label>
            <label className="toggle-row">
              <Switch checked={form.featured} onChange={(value) => setForm((current) => ({ ...current, featured: value }))} label="Featured" />
              <span><strong>Featured</strong><small>Shown first on the homepage</small></span>
            </label>
          </div>

          <div className="editor-actions">
            <button type="button" className="admin-button ghost" onClick={onCancel}>Cancel</button>
            <button className="button button-accent" disabled={busy}>
              {busy ? <><span className="spinner" /> {items.some((item) => item.kind === "new") ? "Uploading…" : "Saving…"}</> : design ? "Save changes" : "Upload design"}
            </button>
          </div>
        </section>
      </div>
    </form>
  );
}

// ---------------------------------------------------------------------------
// Design list
// ---------------------------------------------------------------------------

function DesignList({ designs, loading, onEdit, onNew, onStatus, onDelete }) {
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("all");
  const filtered = useMemo(() => {
    const term = query.trim().toLowerCase();
    return designs.filter((design) =>
      (status === "all" || (status === "published" ? design.published : status === "draft" ? !design.published : design.featured)) &&
      (!term || [design.name, design.code, design.category, design.type].filter(Boolean).some((value) => value.toLowerCase().includes(term))));
  }, [designs, query, status]);

  const counts = {
    all: designs.length,
    published: designs.filter((design) => design.published).length,
    draft: designs.filter((design) => !design.published).length,
    featured: designs.filter((design) => design.featured).length,
  };

  return (
    <>
      <div className="editor-heading">
        <div>
          <span className="eyebrow">CATALOG MANAGEMENT</span>
          <h1>Designs<span className="accent-dot">.</span></h1>
        </div>
        <button className="button button-accent" onClick={onNew}><Plus size={16} /> New design</button>
      </div>
      <div className="admin-stats-row">
        {[["all", "Total"], ["published", "Published"], ["draft", "Drafts"], ["featured", "Featured"]].map(([key, label]) => (
          <button key={key} className={`stat-card ${status === key ? "active" : ""}`} onClick={() => setStatus(key)}>
            <strong>{pad(counts[key])}</strong><span>{label}</span>
          </button>
        ))}
      </div>
      <div className="admin-list-toolbar">
        <label className="admin-search"><Search size={16} /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search designs" aria-label="Search designs" /></label>
      </div>
      {loading ? (
        <div className="admin-empty"><span className="spinner" /> Loading designs…</div>
      ) : filtered.length ? (
        <div className="admin-design-list">
          {filtered.map((design) => (
            <article className={`admin-design-row ${design.published ? "" : "is-draft"}`} key={design.id}>
              <img src={design.image} alt="" />
              <div className="admin-design-name">
                <strong>{design.name}</strong>
                <span>{design.code} · {design.type || "No type"} · {design.category}</span>
                <span className="row-meta">{design.images.length} image{design.images.length === 1 ? "" : "s"}{design.colours.length ? ` · ${design.colours.length} colour${design.colours.length === 1 ? "" : "s"}` : ""}</span>
              </div>
              <span className={`status-pill ${design.published ? "live" : "draft"}`}>{design.published ? "Published" : "Draft"}</span>
              <div className="admin-design-actions">
                <label className="inline-switch" title={design.published ? "Unpublish" : "Publish"}>
                  <Switch checked={design.published} onChange={(value) => onStatus(design, { published: value })} label={`${design.published ? "Unpublish" : "Publish"} ${design.name}`} />
                </label>
                <button className={`icon-action ${design.featured ? "starred" : ""}`} onClick={() => onStatus(design, { featured: !design.featured })} aria-label={`${design.featured ? "Unfeature" : "Feature"} ${design.name}`} title="Feature on homepage">
                  <Star size={16} />
                </button>
                {design.published && (
                  <a className="icon-action" href={`/designs/${design.id}`} target="_blank" rel="noreferrer" aria-label={`View ${design.name} in catalog`} title="View in catalog"><ExternalLink size={16} /></a>
                )}
                <button className="icon-action" onClick={() => onEdit(design)} aria-label={`Edit ${design.name}`} title="Edit"><Pencil size={16} /></button>
                <button className="icon-action danger" onClick={() => onDelete(design)} aria-label={`Delete ${design.name}`} title="Delete"><Trash2 size={16} /></button>
              </div>
            </article>
          ))}
        </div>
      ) : (
        <div className="admin-empty">
          {designs.length ? "No designs match this filter." : "No designs yet."}
          {!designs.length && <button className="button button-accent" onClick={onNew}><Plus size={16} /> Upload your first design</button>}
        </div>
      )}
    </>
  );
}

// ---------------------------------------------------------------------------
// Categories and jersey types
// ---------------------------------------------------------------------------

function TaxonomyPanel({ title, help, endpoint, items, usage, reload, notify, confirm, onAuthError }) {
  const [name, setName] = useState("");
  const [editing, setEditing] = useState(null);
  const [editName, setEditName] = useState("");
  const [busy, setBusy] = useState(false);

  async function run(work, success) {
    setBusy(true);
    try {
      await work();
      await reload();
      if (success) notify("success", success);
      return true;
    } catch (error) {
      if (error.status === 401) onAuthError();
      notify("error", error.message);
      return false;
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="admin-panel taxonomy-panel">
      <h2 className="panel-title">{title}</h2>
      <p className="panel-help">{help}</p>
      <form className="add-row" onSubmit={async (event) => {
        event.preventDefault();
        if (await run(() => apiRequest(endpoint, jsonBody("POST", { name })), `“${name}” added.`)) setName("");
      }}>
        <input value={name} onChange={(event) => setName(event.target.value)} maxLength={80} placeholder={`New ${title.toLowerCase().replace(/s$/, "")}`} aria-label={`New ${title.toLowerCase()} name`} required />
        <button className="admin-button" disabled={busy}><Plus size={15} /> Add</button>
      </form>
      <ul className="taxonomy-list">
        {items.map((item) => (
          <li key={item.id}>
            {editing === item.id ? (
              <form className="rename-row" onSubmit={async (event) => {
                event.preventDefault();
                if (await run(() => apiRequest(`${endpoint}/${item.id}`, jsonBody("PUT", { name: editName })), "Renamed.")) setEditing(null);
              }}>
                <input value={editName} onChange={(event) => setEditName(event.target.value)} autoFocus maxLength={80} aria-label="New name" required />
                <button className="admin-button small" disabled={busy}>Save</button>
                <button type="button" className="admin-button ghost small" onClick={() => setEditing(null)}>Cancel</button>
              </form>
            ) : (
              <>
                <span className="taxonomy-name">{item.name}</span>
                <span className="taxonomy-count">{usage(item)} design{usage(item) === 1 ? "" : "s"}</span>
                <button className="icon-action" onClick={() => { setEditing(item.id); setEditName(item.name); }} aria-label={`Rename ${item.name}`}><Pencil size={14} /></button>
                <button
                  className="icon-action danger"
                  aria-label={`Delete ${item.name}`}
                  disabled={usage(item) > 0}
                  title={usage(item) > 0 ? "Reassign its designs before deleting" : "Delete"}
                  onClick={() => confirm({
                    title: `Delete “${item.name}”?`,
                    body: "This can't be undone.",
                    onConfirm: () => run(() => apiRequest(`${endpoint}/${item.id}`, { method: "DELETE" }), `“${item.name}” deleted.`),
                  })}
                ><Trash2 size={14} /></button>
              </>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

// ---------------------------------------------------------------------------
// Enquiries
// ---------------------------------------------------------------------------

function Enquiries({ enquiries, loading, onStatus, onDelete }) {
  return (
    <>
      <div className="editor-heading">
        <div>
          <span className="eyebrow">CUSTOMER REQUESTS</span>
          <h1>Enquiries<span className="accent-dot">.</span></h1>
        </div>
      </div>
      {loading ? <div className="admin-empty"><span className="spinner" /> Loading…</div> : enquiries.length ? (
        <div className="enquiry-list">
          {enquiries.map((enquiry) => (
            <article className={`enquiry-card status-${enquiry.status}`} key={enquiry.id}>
              <header>
                <div>
                  <strong>{enquiry.name}</strong>
                  {enquiry.organisation && <span> · {enquiry.organisation}</span>}
                  <time dateTime={enquiry.createdAt}>{new Date(enquiry.createdAt).toLocaleString()}</time>
                </div>
                <select value={enquiry.status} onChange={(event) => onStatus(enquiry, event.target.value)} aria-label="Enquiry status">
                  <option value="new">New</option>
                  <option value="contacted">Contacted</option>
                  <option value="closed">Closed</option>
                </select>
              </header>
              {enquiry.design && (
                <p className="enquiry-design-line">
                  Design: {enquiry.designId ? <a href={`/designs/${enquiry.designId}`} target="_blank" rel="noreferrer">{enquiry.design}</a> : enquiry.design}
                  {enquiry.quantity ? ` · Qty ${enquiry.quantity}` : ""}
                </p>
              )}
              {!enquiry.design && enquiry.quantity && <p className="enquiry-design-line">Qty {enquiry.quantity}</p>}
              <p className="enquiry-message">{enquiry.message}</p>
              <footer>
                {enquiry.email && <a href={`mailto:${enquiry.email}`}><Mail size={14} /> {enquiry.email}</a>}
                {enquiry.phone && <a href={`tel:${enquiry.phone.replace(/[^\d+]/g, "")}`}><Phone size={14} /> {enquiry.phone}</a>}
                <button className="icon-action danger" onClick={() => onDelete(enquiry)} aria-label={`Delete enquiry from ${enquiry.name}`}><Trash2 size={14} /></button>
              </footer>
            </article>
          ))}
        </div>
      ) : <div className="admin-empty"><Inbox size={22} /> No enquiries yet. Quotation requests from the catalog will appear here.</div>}
    </>
  );
}

// ---------------------------------------------------------------------------
// Dashboard shell
// ---------------------------------------------------------------------------

export default function Admin() {
  const [admin, setAdmin] = useState(null);
  const [checking, setChecking] = useState(true);
  const [notice, setNotice] = useState("");
  const [view, setView] = useState({ name: "designs" });
  const [designs, setDesigns] = useState([]);
  const [categories, setCategories] = useState([]);
  const [types, setTypes] = useState([]);
  const [enquiries, setEnquiries] = useState([]);
  const [loading, setLoading] = useState(true);
  const [toast, setToast] = useState(null);
  const [confirm, setConfirm] = useState(null);

  const notify = useCallback((type, text) => setToast({ type, text, at: Date.now() }), []);
  const closeToast = useCallback(() => setToast(null), []);
  const closeConfirm = useCallback(() => setConfirm(null), []);

  const onAuthError = useCallback(() => {
    setAdmin(null);
    setNotice("Your session has expired. Please sign in again.");
  }, []);

  const loadAll = useCallback(async () => {
    try {
      const [nextDesigns, nextCategories, nextTypes, nextEnquiries] = await Promise.all([
        apiRequest("/api/admin/designs"),
        apiRequest("/api/categories"),
        apiRequest("/api/types"),
        apiRequest("/api/admin/enquiries"),
      ]);
      setDesigns(nextDesigns);
      setCategories(nextCategories);
      setTypes(nextTypes);
      setEnquiries(nextEnquiries);
    } catch (error) {
      if (error.status === 401) onAuthError();
      else notify("error", error.message);
    } finally {
      setLoading(false);
    }
  }, [notify, onAuthError]);

  useEffect(() => {
    document.title = "Studio dashboard — Sublimatique";
    apiRequest("/api/config").then((config) => {
      if (config.maxUploadMb) MAX_IMAGE_MB = config.maxUploadMb;
    }).catch(() => {});
    apiRequest("/api/admin/me")
      .then((me) => setAdmin(me))
      .catch(() => {})
      .finally(() => setChecking(false));
  }, []);

  useEffect(() => {
    if (admin) {
      setLoading(true);
      loadAll();
    }
  }, [admin, loadAll]);

  async function signOut() {
    await apiRequest("/api/admin/logout", { method: "POST" }).catch(() => {});
    setAdmin(null);
    setNotice("");
  }

  async function changeStatus(design, changes) {
    // Optimistic update for a snappy toggle.
    setDesigns((list) => list.map((item) => (item.id === design.id ? { ...item, ...changes } : item)));
    try {
      const updated = await apiRequest(`/api/designs/${design.id}/status`, jsonBody("PATCH", changes));
      setDesigns((list) => list.map((item) => (item.id === design.id ? updated : item)));
      if ("published" in changes) notify("success", `“${design.name}” ${changes.published ? "published — now live in the catalog" : "unpublished — hidden from the catalog"}.`);
      else notify("success", `“${design.name}” ${changes.featured ? "featured on the homepage" : "removed from featured"}.`);
    } catch (error) {
      setDesigns((list) => list.map((item) => (item.id === design.id ? design : item)));
      if (error.status === 401) onAuthError();
      notify("error", error.message);
    }
  }

  function deleteDesign(design) {
    setConfirm({
      title: `Delete “${design.name}”?`,
      body: `This permanently removes the design and its ${design.images.length} image${design.images.length === 1 ? "" : "s"} from storage. This can't be undone.`,
      onConfirm: async () => {
        try {
          await apiRequest(`/api/designs/${design.id}`, { method: "DELETE" });
          setDesigns((list) => list.filter((item) => item.id !== design.id));
          notify("success", `“${design.name}” deleted.`);
          apiRequest("/api/categories").then(setCategories).catch(() => {});
          apiRequest("/api/types").then(setTypes).catch(() => {});
        } catch (error) {
          if (error.status === 401) onAuthError();
          notify("error", error.message);
        }
      },
    });
  }

  async function changeEnquiry(enquiry, status) {
    try {
      await apiRequest(`/api/admin/enquiries/${enquiry.id}`, jsonBody("PATCH", { status }));
      setEnquiries((list) => list.map((item) => (item.id === enquiry.id ? { ...item, status } : item)));
      notify("success", `Marked as ${status}.`);
    } catch (error) {
      notify("error", error.message);
    }
  }

  function deleteEnquiry(enquiry) {
    setConfirm({
      title: "Delete this enquiry?",
      body: `The request from ${enquiry.name} will be removed permanently.`,
      onConfirm: async () => {
        try {
          await apiRequest(`/api/admin/enquiries/${enquiry.id}`, { method: "DELETE" });
          setEnquiries((list) => list.filter((item) => item.id !== enquiry.id));
          notify("success", "Enquiry deleted.");
        } catch (error) {
          notify("error", error.message);
        }
      },
    });
  }

  if (checking) return <div className="admin-loading"><span className="spinner" /> Loading studio…</div>;
  if (!admin) return <Login onLogin={(me) => { setNotice(""); setAdmin(me); }} notice={notice} />;

  // Count designs per taxonomy from the full (admin) design list, drafts included.
  const usageBy = (key) => (item) => designs.filter((design) => design[key] === item.id).length;
  const newEnquiries = enquiries.filter((enquiry) => enquiry.status === "new").length;
  const navItems = [
    ["designs", "Designs", LayoutGrid, designs.length],
    ["editor", "Upload design", ImagePlus],
    ["taxonomy", "Types & categories", Tags],
    ["enquiries", "Enquiries", Inbox, newEnquiries],
  ];

  return (
    <div className="admin-app">
      <header className="admin-header">
        <a href="/" className="admin-brand"><img src="/assets/sublimatique-logo.png" alt="Sublimatique.co" /><span>STUDIO</span></a>
        <div className="admin-header-actions">
          <a className="admin-button ghost" href="/designs" target="_blank" rel="noreferrer"><Eye size={15} /> <span>View catalog</span></a>
          <button className="admin-button ghost" onClick={signOut}><LogOut size={15} /> <span>Sign out</span></button>
        </div>
      </header>
      <div className="admin-shell">
        <nav className="admin-sidebar" aria-label="Dashboard">
          {navItems.map(([name, label, Icon, badge]) => (
            <button
              key={name}
              className={(view.name === name && !(name === "editor" && view.design)) ? "active" : ""}
              onClick={() => setView({ name })}
              aria-current={view.name === name ? "page" : undefined}
            >
              <Icon size={17} /> <span>{label}</span>
              {badge > 0 && <em className={name === "enquiries" ? "badge-hot" : ""}>{badge}</em>}
            </button>
          ))}
          <div className="sidebar-foot">
            <span>Signed in as</span>
            <strong>{admin.username}</strong>
          </div>
        </nav>
        <main className="admin-content">
          {view.name === "designs" && (
            <DesignList
              designs={designs}
              loading={loading}
              onNew={() => setView({ name: "editor" })}
              onEdit={(design) => setView({ name: "editor", design })}
              onStatus={changeStatus}
              onDelete={deleteDesign}
            />
          )}
          {view.name === "editor" && (
            categories.length ? (
              <DesignEditor
                key={view.design?.id || "new"}
                design={view.design}
                categories={categories}
                types={types}
                notify={notify}
                onAuthError={onAuthError}
                onCancel={() => setView({ name: "designs" })}
                onSaved={async () => {
                  await loadAll();
                  setView({ name: "designs" });
                }}
              />
            ) : <div className="admin-empty">{loading ? <><span className="spinner" /> Loading…</> : "Create a category first under Types & categories."}</div>
          )}
          {view.name === "taxonomy" && (
            <>
              <div className="editor-heading">
                <div>
                  <span className="eyebrow">ORGANISE THE CATALOG</span>
                  <h1>Types &amp; categories<span className="accent-dot">.</span></h1>
                </div>
              </div>
              <div className="taxonomy-grid">
                <TaxonomyPanel
                  title="Jersey types"
                  help="The sport or use: Football, Futsal, Basketball, Esports…"
                  endpoint="/api/types"
                  items={types}
                  usage={usageBy("typeId")}
                  reload={async () => setTypes(await apiRequest("/api/types"))}
                  notify={notify}
                  confirm={setConfirm}
                  onAuthError={onAuthError}
                />
                <TaxonomyPanel
                  title="Categories"
                  help="Collections customers can browse: Club & Team, School, Corporate…"
                  endpoint="/api/categories"
                  items={categories}
                  usage={usageBy("categoryId")}
                  reload={async () => setCategories(await apiRequest("/api/categories"))}
                  notify={notify}
                  confirm={setConfirm}
                  onAuthError={onAuthError}
                />
              </div>
            </>
          )}
          {view.name === "enquiries" && (
            <Enquiries enquiries={enquiries} loading={loading} onStatus={changeEnquiry} onDelete={deleteEnquiry} />
          )}
        </main>
      </div>
      <Toast toast={toast} onClose={closeToast} />
      <ConfirmDialog confirm={confirm} onCancel={closeConfirm} />
    </div>
  );
}

