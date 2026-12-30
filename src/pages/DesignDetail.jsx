import { useEffect, useState } from "react";
import { ArrowLeft, ArrowRight, ArrowUpRight, Expand, MessageCircle, X } from "lucide-react";
import { apiRequest, VIEW_LABELS } from "../api.js";
import { Link } from "../router.jsx";
import { DesignCard, JerseyOutline, pad } from "../components.jsx";

function Lightbox({ images, index, onClose, onStep, name }) {
  useEffect(() => {
    const onKey = (event) => {
      if (event.key === "Escape") onClose();
      if (event.key === "ArrowLeft") onStep(-1);
      if (event.key === "ArrowRight") onStep(1);
    };
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    document.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = previous;
      document.removeEventListener("keydown", onKey);
    };
  }, [onClose, onStep]);
  const image = images[index];
  return (
    <div className="lightbox" role="dialog" aria-modal="true" aria-label={`${name} — ${VIEW_LABELS[image.view]} view`} onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <button className="icon-button lightbox-close" onClick={onClose} aria-label="Close full-screen view"><X size={22} /></button>
      <img src={image.url} alt={`${name} ${VIEW_LABELS[image.view]} view`} />
      {images.length > 1 && (
        <>
          <button className="lightbox-nav prev" onClick={() => onStep(-1)} aria-label="Previous image"><ArrowLeft size={22} /></button>
          <button className="lightbox-nav next" onClick={() => onStep(1)} aria-label="Next image"><ArrowRight size={22} /></button>
        </>
      )}
      <span className="lightbox-caption">{VIEW_LABELS[image.view]} · {pad(index + 1)} / {pad(images.length)}</span>
    </div>
  );
}

export default function DesignDetailPage({ id, catalogue, onEnquire }) {
  const [design, setDesign] = useState(null);
  const [status, setStatus] = useState("loading");
  const [active, setActive] = useState(0);
  const [colourIndex, setColourIndex] = useState(-1);
  const [zoomed, setZoomed] = useState(false);

  useEffect(() => {
    let alive = true;
    setStatus("loading");
    setActive(0);
    setColourIndex(-1);
    apiRequest(`/api/designs/${encodeURIComponent(id)}`)
      .then((data) => {
        if (!alive) return;
        setDesign(data);
        setStatus("ready");
        document.title = `${data.name} — Sublimatique jersey catalog`;
      })
      .catch((error) => {
        if (!alive) return;
        setStatus(error.status === 404 || error.status === 400 ? "missing" : "error");
      });
    return () => {
      alive = false;
      document.title = "Sublimatique — Custom sublimation jerseys";
    };
  }, [id]);

  if (status === "loading") {
    return (
      <main id="main" className="detail-page" aria-busy="true">
        <div className="detail-layout">
          <div className="skeleton detail-skeleton-stage" />
          <div className="detail-info">
            <div className="skeleton skeleton-line" />
            <div className="skeleton skeleton-title" />
            <div className="skeleton skeleton-line short" />
          </div>
        </div>
      </main>
    );
  }

  if (status !== "ready") {
    return (
      <main id="main" className="detail-page">
        <div className="empty-state detail-missing">
          <JerseyOutline className="empty-jersey" />
          <h3>{status === "missing" ? "This design isn't available." : "We couldn't load this design."}</h3>
          <p>{status === "missing" ? "It may have been unpublished or removed." : "Please check your connection and try again."}</p>
          <Link to="/designs" className="button button-accent">Back to the catalog</Link>
        </div>
      </main>
    );
  }

  const images = design.images.length ? design.images : [{ id: 0, url: design.image, view: "front" }];
  const image = images[Math.min(active, images.length - 1)];
  const step = (direction) => setActive((index) => (index + direction + images.length) % images.length);
  const colour = colourIndex >= 0 ? design.colours[colourIndex] : null;
  const related = catalogue.designs
    .filter((item) => item.id !== design.id && (item.typeId === design.typeId || item.categoryId === design.categoryId))
    .slice(0, 4);
  const viewTabs = [...new Set(images.map((item) => item.view))];

  return (
    <main id="main" className="detail-page">
      <nav className="breadcrumbs" aria-label="Breadcrumb">
        <Link to="/designs"><ArrowLeft size={15} /> Catalog</Link>
        {design.type && <><span>/</span><Link to={`/designs?type=${design.typeId}`}>{design.type}</Link></>}
        <span>/</span><span aria-current="page">{design.code}</span>
      </nav>

      <div className="detail-layout">
        <section className="gallery" aria-label="Design images">
          {viewTabs.length > 1 && (
            <div className="view-tabs" role="tablist" aria-label="Jersey views">
              {viewTabs.map((view) => (
                <button
                  key={view}
                  role="tab"
                  aria-selected={image.view === view}
                  className={image.view === view ? "active" : ""}
                  onClick={() => setActive(images.findIndex((item) => item.view === view))}
                >
                  {VIEW_LABELS[view]}
                </button>
              ))}
            </div>
          )}
          <div className="gallery-stage" style={colour ? { "--stage-tint": colour.hex } : undefined}>
            <span className="stage-lines" aria-hidden="true" />
            <img key={image.url} src={image.url} alt={`${design.name} — ${VIEW_LABELS[image.view]} view`} className="gallery-main" />
            <button className="gallery-zoom" onClick={() => setZoomed(true)} aria-label="View full screen"><Expand size={18} /></button>
            <span className="gallery-label">{VIEW_LABELS[image.view].toUpperCase()} / {design.code}</span>
            {images.length > 1 && (
              <>
                <button className="gallery-nav prev" onClick={() => step(-1)} aria-label="Previous image"><ArrowLeft size={19} /></button>
                <button className="gallery-nav next" onClick={() => step(1)} aria-label="Next image"><ArrowRight size={19} /></button>
              </>
            )}
          </div>
          {images.length > 1 && (
            <div className="gallery-thumbs">
              {images.map((item, index) => (
                <button
                  key={item.id || item.url}
                  className={index === active ? "active" : ""}
                  onClick={() => setActive(index)}
                  aria-label={`Show ${VIEW_LABELS[item.view]} view`}
                  aria-pressed={index === active}
                >
                  <img src={item.url} alt="" loading="lazy" />
                  <span>{VIEW_LABELS[item.view]}</span>
                </button>
              ))}
            </div>
          )}
        </section>

        <section className="detail-info">
          <span className="eyebrow">{[design.type, design.category].filter(Boolean).join(" / ").toUpperCase()}</span>
          <h1>{design.name}<span className="accent-dot">.</span></h1>
          <dl className="spec-list">
            <div><dt>Design code</dt><dd>{design.code}</dd></div>
            {design.type && <div><dt>Jersey type</dt><dd>{design.type}</dd></div>}
            <div><dt>Collection</dt><dd>{design.category}</dd></div>
            {design.fabric && <div><dt>Fabric</dt><dd>{design.fabric}</dd></div>}
            <div><dt>Print</dt><dd>Full-panel sublimation</dd></div>
          </dl>

          {design.colours.length > 0 && (
            <div className="colour-picker">
              <span className="field-label">Colour variations {colour && <em>— {colour.name} · {colour.cmyk}</em>}</span>
              <div className="swatches">
                {design.colours.map((item, index) => (
                  <button
                    key={item.name + item.hex}
                    className={`swatch ${index === colourIndex ? "active" : ""}`}
                    style={{ "--swatch": item.hex }}
                    onClick={() => setColourIndex(index === colourIndex ? -1 : index)}
                    aria-pressed={index === colourIndex}
                    title={`${item.name} · ${item.cmyk}`}
                  >
                    <i />
                    <span>{item.name}<small>{item.cmyk}</small></span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {design.description && <p className="detail-description">{design.description}</p>}

          <div className="detail-actions">
            <button className="button button-accent button-block" onClick={() => onEnquire(design, colour)}>
              Request a quotation <ArrowRight size={17} />
            </button>
            {catalogue.config?.whatsapp && (
              <a
                className="button button-outline button-block"
                href={`https://wa.me/${catalogue.config.whatsapp}?text=${encodeURIComponent(`Hi Sublimatique, I'm interested in ${design.name} (${design.code})${colour ? ` in ${colour.name}` : ""}.`)}`}
                target="_blank"
                rel="noreferrer"
              >
                <MessageCircle size={17} /> Ask on WhatsApp
              </a>
            )}
          </div>
          <ul className="detail-perks">
            <li>Custom names, numbers &amp; logos</li>
            <li>Colours adjustable to your team palette</li>
            <li>Fade-proof, crack-proof sublimation</li>
          </ul>
        </section>
      </div>

      {related.length > 0 && (
        <section className="section related-section">
          <div className="section-heading">
            <div>
              <span className="eyebrow">KEEP EXPLORING</span>
              <h2>You might also like<span className="accent-dot">.</span></h2>
            </div>
            <Link to={design.typeId ? `/designs?type=${design.typeId}` : "/designs"} className="text-link">
              More {design.type || "designs"} <ArrowUpRight size={17} />
            </Link>
          </div>
          <div className="design-grid">
            {related.map((item, index) => <DesignCard key={item.id} design={item} index={index} />)}
          </div>
        </section>
      )}

      {zoomed && <Lightbox images={images} index={active} name={design.name} onClose={() => setZoomed(false)} onStep={step} />}
    </main>
  );
}
