import { useEffect, useRef, useState } from "react";
import { Check, Mail, MessageCircle, Send, X } from "lucide-react";
import { apiRequest, jsonBody } from "./api.js";

export default function EnquiryDrawer({ open, onClose, design, colour, config = {} }) {
  const [status, setStatus] = useState("idle"); // idle | sending | sent
  const [error, setError] = useState("");
  const firstField = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    setStatus("idle");
    setError("");
    const onKey = (event) => event.key === "Escape" && onClose();
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    document.addEventListener("keydown", onKey);
    setTimeout(() => firstField.current?.focus(), 60);
    return () => {
      document.body.style.overflow = previous;
      document.removeEventListener("keydown", onKey);
    };
  }, [open, onClose]);

  if (!open) return null;

  const subject = design ? `${design.name} (${design.code})${colour ? ` in ${colour.name}` : ""}` : "";
  const defaultMessage = design
    ? `Hi Sublimatique, I'd like a quotation for the ${subject} jersey.`
    : "Hi Sublimatique, I'd like a quotation for custom sublimation jerseys.";
  const whatsappLink = config.whatsapp
    ? `https://wa.me/${config.whatsapp}?text=${encodeURIComponent(defaultMessage)}`
    : "";

  async function submit(event) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const payload = Object.fromEntries(form.entries());
    if (!payload.email && !payload.phone) {
      setError("Add an email address or phone number so we can reply.");
      return;
    }
    setStatus("sending");
    setError("");
    try {
      await apiRequest("/api/enquiries", jsonBody("POST", { ...payload, designId: design?.id }));
      setStatus("sent");
    } catch (requestError) {
      setError(requestError.message);
      setStatus("idle");
    }
  }

  return (
    <div className="drawer-backdrop" role="presentation" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <aside className="enquiry-drawer" role="dialog" aria-modal="true" aria-labelledby="enquiry-title">
        <button className="icon-button drawer-close" onClick={onClose} aria-label="Close enquiry form"><X size={20} /></button>
        {status === "sent" ? (
          <div className="enquiry-success">
            <span className="success-badge"><Check size={28} /></span>
            <span className="eyebrow">ENQUIRY RECEIVED</span>
            <h2 id="enquiry-title">Thanks — we're on it.</h2>
            <p>Our design team will reply with pricing, sizing and lead times shortly.</p>
            {whatsappLink && (
              <a className="button button-outline" href={whatsappLink} target="_blank" rel="noreferrer">
                <MessageCircle size={17} /> Continue on WhatsApp
              </a>
            )}
            <button className="button button-accent" onClick={onClose}>Back to designs</button>
          </div>
        ) : (
          <form className="enquiry-form" onSubmit={submit} noValidate={false}>
            <span className="eyebrow">REQUEST A QUOTATION</span>
            <h2 id="enquiry-title">{design ? design.name : "Start your kit"}<span className="accent-dot">.</span></h2>
            {design && (
              <div className="enquiry-design">
                <img src={design.image} alt="" />
                <div>
                  <strong>{design.code}</strong>
                  <span>{[design.type, design.category, colour?.name].filter(Boolean).join(" · ")}</span>
                </div>
              </div>
            )}
            {error && <div className="form-alert" role="alert">{error}</div>}
            <label>Your name<input ref={firstField} name="name" required maxLength={120} autoComplete="name" /></label>
            <div className="form-row">
              <label>Email<input name="email" type="email" maxLength={160} autoComplete="email" /></label>
              <label>Phone / WhatsApp<input name="phone" type="tel" maxLength={40} autoComplete="tel" /></label>
            </div>
            <div className="form-row">
              <label>Team or organisation<input name="organisation" maxLength={160} /></label>
              <label>Quantity<input name="quantity" type="number" min="1" max="100000" inputMode="numeric" placeholder="e.g. 20" /></label>
            </div>
            <label>Message<textarea name="message" rows={4} required maxLength={2000} defaultValue={defaultMessage} /></label>
            <label className="honeypot" aria-hidden="true">Website<input name="website" tabIndex={-1} autoComplete="off" /></label>
            <button className="button button-accent button-block" disabled={status === "sending"}>
              {status === "sending" ? <><span className="spinner" /> Sending…</> : <>Send enquiry <Send size={16} /></>}
            </button>
            <div className="enquiry-alt">
              {whatsappLink && <a href={whatsappLink} target="_blank" rel="noreferrer"><MessageCircle size={15} /> WhatsApp us</a>}
              {config.email && <a href={`mailto:${config.email}?subject=${encodeURIComponent(`Quotation: ${subject || "custom jerseys"}`)}`}><Mail size={15} /> {config.email}</a>}
            </div>
          </form>
        )}
      </aside>
    </div>
  );
}
