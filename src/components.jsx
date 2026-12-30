import { useEffect, useRef, useState } from "react";
import { ArrowUpRight, Menu, MessageCircle, Search, X } from "lucide-react";
import { Link, navigate } from "./router.jsx";
import { whatsappLink } from "./whatsapp.js";

export const pad = (value) => String(value).padStart(2, "0");

// Adds .is-visible when the element scrolls into view (used for entrance animations).
export function Reveal({ as: Tag = "div", className = "", delay = 0, children, ...props }) {
  const ref = useRef(null);
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const node = ref.current;
    if (!node) return undefined;
    if (!("IntersectionObserver" in window)) {
      setVisible(true);
      return undefined;
    }
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) {
        setVisible(true);
        observer.disconnect();
      }
    }, { rootMargin: "0px 0px -8% 0px" });
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  return (
    <Tag ref={ref} className={`reveal ${visible ? "is-visible" : ""} ${className}`} style={{ "--delay": `${delay}ms` }} {...props}>
      {children}
    </Tag>
  );
}

export function Logo({ to = "/" }) {
  return (
    <Link to={to} className="brand" aria-label="Sublimatique home">
      <img src="/assets/sublimatique-logo.png" alt="Sublimatique.co" />
    </Link>
  );
}

const marqueePhrases = [
  "CUSTOM SUBLIMATION JERSEYS",
  "BUILT TO MOVE",
  "DESIGNED TO STAND OUT",
  "FOOTBALL · FUTSAL · BASKETBALL · ESPORTS · RUNNING · CORPORATE",
  "YOUR TEAM. YOUR IDENTITY.",
];

export function Marquee() {
  return (
    <div className="site-marquee" aria-label="Custom sublimation jerseys. Built to move. Designed to stand out.">
      <div className="marquee-track" aria-hidden="true">
        {[0, 1].map((copy) => (
          <div className="marquee-copy" key={copy}>
            {marqueePhrases.map((phrase) => (
              <span className="marquee-unit" key={phrase}>
                <span>{phrase}</span>
                <span className="marquee-star">✦</span>
              </span>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}

export function Header({ path, config }) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 12);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  useEffect(() => {
    setMenuOpen(false);
    setSearchOpen(false);
  }, [path]);

  const isActive = (target) => (target === "/" ? path === "/" : path.startsWith(target));

  return (
    <header className={`site-header ${scrolled ? "is-scrolled" : ""}`}>
      <div className="header-inner">
        <Logo />
        <nav className={`main-nav ${menuOpen ? "nav-open" : ""}`} aria-label="Main">
          <Link to="/" className={`nav-link ${isActive("/") ? "active" : ""}`}>Home</Link>
          <Link to="/designs" className={`nav-link ${isActive("/designs") ? "active" : ""}`}>Catalog</Link>
          <Link to="/#types" className="nav-link" onClick={(event) => {
            event.preventDefault();
            if (path !== "/") navigate("/");
            setTimeout(() => document.getElementById("types")?.scrollIntoView({ behavior: "smooth" }), 60);
            setMenuOpen(false);
          }}>Jersey types</Link>
          <a href={whatsappLink(config)} target="_blank" rel="noreferrer" className="nav-link nav-cta">Get a quote</a>
        </nav>
        <div className="header-actions">
          <button
            className="icon-button"
            aria-label={searchOpen ? "Close search" : "Search designs"}
            aria-expanded={searchOpen}
            onClick={() => setSearchOpen((open) => !open)}
          >
            {searchOpen ? <X size={19} /> : <Search size={19} />}
          </button>
          <button
            className="icon-button mobile-menu-toggle"
            aria-label={menuOpen ? "Close menu" : "Open menu"}
            aria-expanded={menuOpen}
            onClick={() => setMenuOpen((open) => !open)}
          >
            {menuOpen ? <X size={21} /> : <Menu size={21} />}
          </button>
        </div>
      </div>
      {searchOpen && (
        <form
          className="quick-search"
          role="search"
          onSubmit={(event) => {
            event.preventDefault();
            const value = event.currentTarget.elements.search.value.trim();
            navigate(value ? `/designs?q=${encodeURIComponent(value)}` : "/designs");
          }}
        >
          <Search size={18} />
          <input name="search" autoFocus placeholder="Search designs, codes, sports…" aria-label="Search designs" />
          <button className="button button-accent button-small" type="submit">Search</button>
        </form>
      )}
    </header>
  );
}

export function Footer({ types = [], config }) {
  return (
    <footer className="site-footer">
      <div className="footer-main">
        <div className="footer-intro">
          <Logo />
          <p>Original sublimation jerseys for clubs, schools, companies and creators. Designed in-house, printed edge to edge.</p>
        </div>
        <div className="footer-links">
          <div>
            <span className="footer-label">Explore</span>
            <Link to="/">Home</Link>
            <Link to="/designs">All designs</Link>
            <a href={whatsappLink(config)} target="_blank" rel="noreferrer">Request a quote (WhatsApp)</a>
          </div>
          <div>
            <span className="footer-label">Jersey types</span>
            {types.filter((type) => type.publishedCount > 0).slice(0, 5).map((type) => (
              <Link key={type.id} to={`/designs?type=${type.id}`}>{type.name}</Link>
            ))}
            {!types.some((type) => type.publishedCount > 0) && <span className="footer-muted">Coming soon</span>}
          </div>
        </div>
      </div>
      <div className="footer-bottom">
        <span>© {new Date().getFullYear()} Sublimatique Studio</span>
        <span>Full-panel sublimation · Made to order</span>
        <a href="/admin" className="footer-admin-link">Admin</a>
      </div>
    </footer>
  );
}

export function ColourDots({ colours = [], max = 5 }) {
  if (!colours.length) return null;
  return (
    <span className="colour-dots" aria-label={`${colours.length} colour variation${colours.length === 1 ? "" : "s"}`}>
      {colours.slice(0, max).map((colour) => (
        <i key={colour.name + colour.hex} style={{ background: colour.hex }} title={colour.name} />
      ))}
      {colours.length > max && <em>+{colours.length - max}</em>}
    </span>
  );
}

export function DesignCard({ design, index = 0 }) {
  const back = design.images?.find((image) => image.view === "back");
  const front = design.image || design.images?.[0]?.url;
  return (
    <Reveal className="design-card-wrap" delay={(index % 4) * 70}>
      <Link to={`/designs/${design.id}`} className={`design-card ${back ? "has-back" : ""}`} aria-label={`${design.name}, ${design.type || design.category}`}>
        <div className="design-stage">
          <span className="stage-lines" aria-hidden="true" />
          <img className="design-image design-image-front" src={front} alt={`${design.name} jersey front`} loading="lazy" />
          {back && <img className="design-image design-image-back" src={back.url} alt="" loading="lazy" aria-hidden="true" />}
          {design.type && <span className="design-type-chip">{design.type}</span>}
          {back && <span className="design-flip-hint">Front / Back</span>}
          <span className="image-arrow"><ArrowUpRight size={18} /></span>
        </div>
        <div className="design-meta">
          <div>
            <h3>{design.name}</h3>
            <p>{design.category}</p>
          </div>
          <div className="design-meta-side">
            <span className="design-code">{design.code}</span>
            <ColourDots colours={design.colours} max={4} />
          </div>
        </div>
      </Link>
    </Reveal>
  );
}

export function CardSkeletons({ count = 4 }) {
  return Array.from({ length: count }, (_, index) => (
    <div className="design-card-skeleton" key={index} aria-hidden="true">
      <div className="skeleton skeleton-stage" />
      <div className="skeleton skeleton-line" />
      <div className="skeleton skeleton-line short" />
    </div>
  ));
}

export function JerseyOutline({ className = "" }) {
  return (
    <svg className={className} viewBox="0 0 600 700" aria-hidden="true">
      <path d="M228 64 L300 134 L372 64 L452 92 Q502 112 550 190 L488 264 Q464 242 442 228 L448 642 Q300 664 152 642 L158 228 Q136 242 112 264 L50 190 Q98 112 148 92 Z" />
      <path d="M228 64 L300 134 L372 64" />
    </svg>
  );
}

// Floating "chat on WhatsApp" button shown on every public page.
export function WhatsAppFloat({ config }) {
  return (
    <a
      className="whatsapp-float"
      href={whatsappLink(config)}
      target="_blank"
      rel="noreferrer"
      aria-label="Chat with Sublimatique on WhatsApp"
    >
      <MessageCircle size={24} />
      <span>WhatsApp us</span>
    </a>
  );
}
