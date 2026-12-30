import { useEffect, useState } from "react";
import { ArrowRight, ArrowUpRight } from "lucide-react";
import { Link } from "../router.jsx";
import { whatsappLink } from "../whatsapp.js";
import { CardSkeletons, DesignCard, JerseyOutline, Reveal, pad } from "../components.jsx";

function HeroShowcase({ designs }) {
  const [active, setActive] = useState(0);
  useEffect(() => {
    if (designs.length < 2) return undefined;
    const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    if (reduce) return undefined;
    const timer = setInterval(() => setActive((index) => (index + 1) % designs.length), 4200);
    return () => clearInterval(timer);
  }, [designs.length]);

  const current = designs[active];
  return (
    <div className="hero-stage">
      <span className="hero-ring" aria-hidden="true" />
      <span className="hero-ring hero-ring-inner" aria-hidden="true" />
      <span className="hero-spot" aria-hidden="true" />
      {designs.length ? (
        designs.map((design, index) => (
          <img
            key={design.id}
            src={design.image}
            alt={index === active ? `${design.name} jersey` : ""}
            aria-hidden={index !== active}
            className={`hero-jersey ${index === active ? "is-active" : ""}`}
          />
        ))
      ) : (
        <JerseyOutline className="hero-jersey-outline" />
      )}
      {current && (
        <Link to={`/designs/${current.id}`} className="hero-tag" key={current.id}>
          <span>{pad(active + 1)} / {pad(designs.length)}</span>
          <strong>{current.name}</strong>
          <em>{current.type || current.category} · {current.code}</em>
          <ArrowUpRight size={16} />
        </Link>
      )}
      {designs.length > 1 && (
        <div className="hero-dots" role="tablist" aria-label="Featured designs">
          {designs.map((design, index) => (
            <button
              key={design.id}
              role="tab"
              aria-selected={index === active}
              aria-label={`Show ${design.name}`}
              className={index === active ? "active" : ""}
              onClick={() => setActive(index)}
            />
          ))}
        </div>
      )}
    </div>
  );
}

const steps = [
  ["Brief", "Tell us your sport, team colours and quantity."],
  ["Design", "Our studio builds a full-panel concept with front and back mockups."],
  ["Sublimate", "Ink is fused into performance fabric — it never cracks or peels."],
  ["Deliver", "Names, numbers and sizes finished and packed per player."],
];

export default function HomePage({ catalogue }) {
  const { designs, types, categories, loading } = catalogue;
  const featured = [...designs].sort((a, b) => Number(b.featured) - Number(a.featured)).slice(0, 8);
  const heroDesigns = featured.filter((design) => design.featured).slice(0, 5);
  const showcase = heroDesigns.length ? heroDesigns : featured.slice(0, 3);

  return (
    <main id="main">
      <section className="hero">
        <div className="hero-bg" aria-hidden="true">
          <svg className="pitch-lines" viewBox="0 0 1200 700" preserveAspectRatio="xMidYMid slice">
            <rect x="40" y="40" width="1120" height="620" />
            <line x1="600" y1="40" x2="600" y2="660" />
            <circle cx="600" cy="350" r="110" />
            <rect x="40" y="200" width="150" height="300" />
            <rect x="1010" y="200" width="150" height="300" />
          </svg>
          <span className="speed-lines" />
          <span className="hero-grain" />
        </div>
        <div className="hero-inner">
          <div className="hero-copy">
            <span className="eyebrow hero-eyebrow"><i /> SUBLIMATION DESIGN STUDIO</span>
            <h1>
              <span className="line">Built to</span>
              <span className="line outline">move.</span>
              <span className="line accent">Made to win.</span>
            </h1>
            <p>Original, full-panel sublimated jerseys for football, futsal, basketball, esports, running and corporate teams.</p>
            <div className="hero-actions">
              <Link to="/designs" className="button button-accent">Explore the catalog <ArrowRight size={17} /></Link>
              <a className="button button-outline" href={whatsappLink(catalogue.config)} target="_blank" rel="noreferrer">Request a quote</a>
            </div>
            <dl className="hero-stats">
              <div><dt>{loading ? "—" : pad(designs.length)}</dt><dd>Designs</dd></div>
              <div><dt>{pad(types.length)}</dt><dd>Jersey types</dd></div>
              <div><dt>100%</dt><dd>Sublimated</dd></div>
            </dl>
          </div>
          <HeroShowcase designs={showcase} />
        </div>
      </section>

      <section className="section types-section" id="types">
        <Reveal className="section-heading">
          <div>
            <span className="eyebrow">CHOOSE YOUR GAME</span>
            <h2>Jersey types<span className="accent-dot">.</span></h2>
          </div>
          <Link to="/designs" className="text-link">Browse everything <ArrowUpRight size={17} /></Link>
        </Reveal>
        <div className="type-grid">
          {types.map((type, index) => (
            <Reveal key={type.id} delay={index * 45}>
              <Link to={`/designs?type=${type.id}`} className={`type-tile ${type.publishedCount ? "" : "is-empty"}`}>
                <span className="type-index">{pad(index + 1)}</span>
                <span className="type-name">{type.name}</span>
                <span className="type-count">{type.publishedCount ? `${pad(type.publishedCount)} design${type.publishedCount === 1 ? "" : "s"}` : "Coming soon"}</span>
                <ArrowUpRight className="type-arrow" size={20} />
              </Link>
            </Reveal>
          ))}
        </div>
      </section>

      <section className="section featured-section">
        <Reveal className="section-heading">
          <div>
            <span className="eyebrow">THE COLLECTION</span>
            <h2>Featured designs<span className="accent-dot">.</span></h2>
          </div>
          <Link to="/designs" className="text-link">All designs <ArrowUpRight size={17} /></Link>
        </Reveal>
        <div className="design-grid">
          {loading ? <CardSkeletons count={4} /> : featured.map((design, index) => <DesignCard key={design.id} design={design} index={index} />)}
        </div>
        {!loading && !featured.length && (
          <div className="empty-state">
            <JerseyOutline className="empty-jersey" />
            <h3>New designs are on the way.</h3>
            <p>Published designs will appear here as soon as the studio releases them.</p>
          </div>
        )}
      </section>

      {categories.some((category) => category.publishedCount > 0) && (
        <section className="section collections-section">
          <Reveal className="section-heading">
            <div>
              <span className="eyebrow">COLLECTIONS</span>
              <h2>Find your collection<span className="accent-dot">.</span></h2>
            </div>
          </Reveal>
          <div className="collection-list">
            {categories.filter((category) => category.publishedCount > 0).map((category, index) => (
              <Reveal key={category.id} delay={index * 50}>
                <Link to={`/designs?category=${category.id}`} className="collection-row">
                  <span className="collection-index">{pad(index + 1)}</span>
                  <span className="collection-name">{category.name}</span>
                  <span className="collection-count">{pad(category.publishedCount)}</span>
                  <ArrowUpRight size={22} />
                </Link>
              </Reveal>
            ))}
          </div>
        </section>
      )}

      <section className="process-section">
        <div className="process-inner">
          <Reveal className="section-heading">
            <div>
              <span className="eyebrow">HOW WE WORK</span>
              <h2>From sketch to<br />match day<span className="accent-dot">.</span></h2>
            </div>
          </Reveal>
          <ol className="process-steps">
            {steps.map(([title, copy], index) => (
              <Reveal as="li" key={title} delay={index * 90}>
                <span className="step-number">{pad(index + 1)}</span>
                <h3>{title}</h3>
                <p>{copy}</p>
              </Reveal>
            ))}
          </ol>
        </div>
      </section>

      <section className="cta-section">
        <span className="cta-stripes" aria-hidden="true" />
        <Reveal className="cta-inner">
          <span className="eyebrow">READY WHEN YOU ARE</span>
          <h2>Your team.<br /><em>Your identity.</em></h2>
          <p>WhatsApp us a design you like, your quantity and deadline — we'll come back with a quotation.</p>
          <a className="button button-dark" href={whatsappLink(catalogue.config)} target="_blank" rel="noreferrer">Request a quotation <ArrowRight size={17} /></a>
        </Reveal>
      </section>
    </main>
  );
}
