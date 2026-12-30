import { lazy, Suspense, useCallback, useEffect, useState } from "react";
import { fetchPublicCatalogue } from "./api.js";
import { useRoute } from "./router.jsx";
import { Footer, Header, Marquee } from "./components.jsx";
import EnquiryDrawer from "./EnquiryForm.jsx";
import HomePage from "./pages/Home.jsx";
import CatalogPage from "./pages/Catalog.jsx";
import DesignDetailPage from "./pages/DesignDetail.jsx";

const Admin = lazy(() => import("./Admin.jsx"));

const emptyCatalogue = { designs: [], categories: [], types: [], config: {}, loading: true, error: "" };

// Loads the published catalog and refreshes it when the tab regains focus,
// so newly published or unpublished designs show up without a manual reload.
function useCatalogue(enabled) {
  const [catalogue, setCatalogue] = useState(emptyCatalogue);
  const load = useCallback(async () => {
    try {
      const data = await fetchPublicCatalogue();
      setCatalogue({ ...data, loading: false, error: "" });
    } catch (error) {
      setCatalogue((current) => ({ ...current, loading: false, error: `Couldn't load the catalog. ${error.message}` }));
    }
  }, []);

  useEffect(() => {
    if (!enabled) return undefined;
    load();
    const onVisible = () => document.visibilityState === "visible" && load();
    const timer = setInterval(load, 60_000);
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", onVisible);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", onVisible);
    };
  }, [enabled, load]);

  return [catalogue, load];
}

export default function App() {
  const route = useRoute();
  const isAdmin = route.path === "/admin" || route.path.startsWith("/admin/");
  const [catalogue, reload] = useCatalogue(!isAdmin);
  const [enquiry, setEnquiry] = useState(null);

  // Refresh on every public page change too.
  useEffect(() => {
    if (!isAdmin) reload();
  }, [route.path, isAdmin, reload]);

  const openEnquiry = useCallback((design = null, colour = null) => setEnquiry({ design, colour }), []);
  const closeEnquiry = useCallback(() => setEnquiry(null), []);

  if (isAdmin) {
    return (
      <Suspense fallback={<div className="admin-loading"><span className="spinner" /> Loading studio…</div>}>
        <Admin />
      </Suspense>
    );
  }

  const detailMatch = route.path.match(/^\/designs\/([^/]+)$/);
  let page;
  if (route.path === "/") page = <HomePage catalogue={catalogue} onEnquire={openEnquiry} />;
  else if (route.path === "/designs") page = <CatalogPage catalogue={catalogue} query={route.query} onEnquire={openEnquiry} />;
  else if (detailMatch) page = <DesignDetailPage id={decodeURIComponent(detailMatch[1])} catalogue={catalogue} onEnquire={openEnquiry} />;
  else {
    page = (
      <main id="main" className="detail-page">
        <div className="empty-state detail-missing">
          <h3>Page not found.</h3>
          <p>The page you're looking for doesn't exist.</p>
          <a className="button button-accent" href="/designs">Browse the catalog</a>
        </div>
      </main>
    );
  }

  return (
    <>
      <a className="skip-link" href="#main">Skip to content</a>
      <Header path={route.path} />
      <Marquee />
      <div className="page-transition" key={route.path}>{page}</div>
      <Footer types={catalogue.types} />
      <EnquiryDrawer
        open={Boolean(enquiry)}
        design={enquiry?.design}
        colour={enquiry?.colour}
        config={catalogue.config}
        onClose={closeEnquiry}
      />
    </>
  );
}
