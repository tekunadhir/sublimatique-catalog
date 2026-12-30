import { useEffect, useMemo, useState } from "react";
import { ChevronDown, Search, SlidersHorizontal, X } from "lucide-react";
import { navigate } from "../router.jsx";
import { whatsappLink } from "../whatsapp.js";
import { CardSkeletons, DesignCard, JerseyOutline, pad } from "../components.jsx";

function buildQuery(next) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(next)) if (value) params.set(key, value);
  const text = params.toString();
  return `/designs${text ? `?${text}` : ""}`;
}

export default function CatalogPage({ catalogue, query }) {
  const { designs, types, categories, loading, error } = catalogue;
  const filters = {
    q: query.get("q") || "",
    type: query.get("type") || "",
    category: query.get("category") || "",
    sort: query.get("sort") || "",
    colour: query.get("colour") || "",
  };
  const [search, setSearch] = useState(filters.q);
  const [filtersOpen, setFiltersOpen] = useState(false);

  useEffect(() => setSearch(filters.q), [filters.q]);

  // Old "?enquire=1" links: just clean up the address.
  useEffect(() => {
    if (query.get("enquire")) {
      navigate(buildQuery(filters), { replace: true, keepScroll: true });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query.get("enquire")]);

  function update(changes) {
    navigate(buildQuery({ ...filters, ...changes }), { replace: true, keepScroll: true });
  }

  useEffect(() => {
    if (search === filters.q) return undefined;
    const timer = setTimeout(() => update({ q: search.trim() }), 250);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search]);

  const results = useMemo(() => {
    const term = filters.q.trim().toLowerCase();
    const list = designs.filter((design) =>
      (!filters.type || String(design.typeId) === filters.type) &&
      (!filters.category || String(design.categoryId) === filters.category) &&
      (!filters.colour || design.colours.some((c) => c.name.toLowerCase() === filters.colour.toLowerCase())) &&
      (!term || [design.name, design.code, design.category, design.type, design.description, ...design.colours.map((c) => c.name)]
        .filter(Boolean).some((value) => value.toLowerCase().includes(term))));
    const sorted = [...list];
    if (filters.sort === "name") sorted.sort((a, b) => a.name.localeCompare(b.name));
    else if (filters.sort === "oldest") sorted.sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt));
    else sorted.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
    return sorted;
  }, [designs, filters.q, filters.type, filters.category, filters.sort, filters.colour]);

  const activeType = types.find((type) => String(type.id) === filters.type);
  const activeCategory = categories.find((category) => String(category.id) === filters.category);
  const hasFilters = Boolean(filters.q || filters.type || filters.category || filters.colour);
  const colourOptions = useMemo(() => {
    const counts = new Map();
    for (const design of designs) {
      for (const colour of new Set(design.colours.map((c) => c.name))) counts.set(colour, (counts.get(colour) || 0) + 1);
    }
    return [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  }, [designs]);

  return (
    <main id="main" className="catalog-page">
      <section className="catalog-intro">
        <span className="eyebrow">THE SUBLIMATIQUE CATALOG</span>
        <h1>{activeType ? activeType.name : "All designs"}<span className="accent-dot">.</span></h1>
        <p>{activeCategory ? `${activeCategory.name} collection. ` : ""}Browse original sublimation designs — tap any jersey to see front, back and colour options.</p>
      </section>

      <div className="type-chips-wrap">
        <div className="type-chips" role="tablist" aria-label="Filter by jersey type">
          <button role="tab" aria-selected={!filters.type} className={!filters.type ? "active" : ""} onClick={() => update({ type: "" })}>
            All <span>{pad(designs.length)}</span>
          </button>
          {types.map((type) => (
            <button
              key={type.id}
              role="tab"
              aria-selected={filters.type === String(type.id)}
              className={filters.type === String(type.id) ? "active" : ""}
              onClick={() => update({ type: filters.type === String(type.id) ? "" : String(type.id) })}
              disabled={!type.publishedCount && filters.type !== String(type.id)}
            >
              {type.name} <span>{pad(type.publishedCount)}</span>
            </button>
          ))}
        </div>
      </div>

      <section className="catalog-body">
        <div className="catalog-toolbar">
          <label className="catalog-search">
            <Search size={17} />
            <input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search name, code, colour…"
              aria-label="Search designs"
              type="search"
            />
            {search && <button aria-label="Clear search" onClick={() => { setSearch(""); update({ q: "" }); }}><X size={15} /></button>}
          </label>
          <button className="filter-toggle" onClick={() => setFiltersOpen((open) => !open)} aria-expanded={filtersOpen}>
            <SlidersHorizontal size={16} /> Filters
          </button>
          <div className={`toolbar-selects ${filtersOpen ? "open" : ""}`}>
            <label className="select-control">
              <span>Collection</span>
              <select value={filters.category} onChange={(event) => update({ category: event.target.value })}>
                <option value="">All collections</option>
                {categories.map((category) => (
                  <option key={category.id} value={category.id}>{category.name} ({category.publishedCount})</option>
                ))}
              </select>
              <ChevronDown size={15} />
            </label>
            <label className="select-control">
              <span>Colour</span>
              <select value={filters.colour} onChange={(event) => update({ colour: event.target.value })}>
                <option value="">All colours</option>
                {colourOptions.map(([name, count]) => <option key={name} value={name}>{name} ({count})</option>)}
              </select>
              <ChevronDown size={15} />
            </label>
            <label className="select-control">
              <span>Sort</span>
              <select value={filters.sort} onChange={(event) => update({ sort: event.target.value })}>
                <option value="">Newest</option>
                <option value="oldest">Oldest</option>
                <option value="name">Name A–Z</option>
              </select>
              <ChevronDown size={15} />
            </label>
          </div>
        </div>

        <div className="catalog-status" aria-live="polite">
          <span><strong>{loading ? "—" : pad(results.length)}</strong> design{results.length === 1 ? "" : "s"}</span>
          {hasFilters && (
            <div className="active-filters">
              {filters.q && <button onClick={() => { setSearch(""); update({ q: "" }); }}>“{filters.q}” <X size={13} /></button>}
              {activeType && <button onClick={() => update({ type: "" })}>{activeType.name} <X size={13} /></button>}
              {activeCategory && <button onClick={() => update({ category: "" })}>{activeCategory.name} <X size={13} /></button>}
              {filters.colour && <button onClick={() => update({ colour: "" })}>{filters.colour} <X size={13} /></button>}
              <button className="clear-all" onClick={() => { setSearch(""); navigate("/designs", { replace: true, keepScroll: true }); }}>Clear all</button>
            </div>
          )}
        </div>

        {error && !designs.length && <div className="notice-error" role="alert">{error}</div>}

        <div className="design-grid catalog-grid">
          {loading ? <CardSkeletons count={8} /> : results.map((design, index) => <DesignCard key={design.id} design={design} index={index} />)}
        </div>

        {!loading && !results.length && (
          <div className="empty-state">
            <JerseyOutline className="empty-jersey" />
            <h3>{designs.length ? "No designs match those filters." : "New designs are on the way."}</h3>
            <p>{designs.length ? "Try another sport, collection or search term." : "Published designs will appear here as soon as they are released."}</p>
            {hasFilters && <button className="button button-outline" onClick={() => { setSearch(""); navigate("/designs", { replace: true }); }}>Clear filters</button>}
            <a className="button button-accent" href={whatsappLink(catalogue.config)} target="_blank" rel="noreferrer">Ask for a custom design</a>
          </div>
        )}
      </section>
    </main>
  );
}
