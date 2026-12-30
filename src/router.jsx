import { useEffect, useState } from "react";

const EVENT = "app:navigate";

function current() {
  return { path: window.location.pathname.replace(/\/+$/, "") || "/", search: window.location.search };
}

export function navigate(to, { replace = false, keepScroll = false } = {}) {
  const before = window.location.pathname;
  window.history[replace ? "replaceState" : "pushState"]({}, "", to);
  window.dispatchEvent(new Event(EVENT));
  if (!keepScroll && new URL(to, window.location.origin).pathname !== before) {
    window.scrollTo({ top: 0, behavior: "instant" in window ? "instant" : "auto" });
  }
}

export function useRoute() {
  const [location, setLocation] = useState(current);
  useEffect(() => {
    const update = () => setLocation(current());
    window.addEventListener("popstate", update);
    window.addEventListener(EVENT, update);
    return () => {
      window.removeEventListener("popstate", update);
      window.removeEventListener(EVENT, update);
    };
  }, []);
  return { ...location, query: new URLSearchParams(location.search) };
}

export function Link({ to, children, onClick, ...props }) {
  return (
    <a
      href={to}
      onClick={(event) => {
        onClick?.(event);
        if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        event.preventDefault();
        navigate(to);
      }}
      {...props}
    >
      {children}
    </a>
  );
}
