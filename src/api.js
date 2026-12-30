export async function apiRequest(path, options = {}) {
  let response;
  try {
    response = await fetch(path, { credentials: "include", ...options });
  } catch {
    throw new Error("Can't reach the server. Check your connection and try again.");
  }
  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    const error = new Error(body.error || `Request failed (${response.status}).`);
    error.status = response.status;
    throw error;
  }
  if (response.status === 204) return null;
  return response.json();
}

export const jsonBody = (method, data) => ({
  method,
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(data),
});

export async function fetchPublicCatalogue() {
  const [designs, categories, types, config] = await Promise.all([
    apiRequest("/api/designs"),
    apiRequest("/api/categories"),
    apiRequest("/api/types"),
    apiRequest("/api/config").catch(() => ({})),
  ]);
  return { designs, categories, types, config };
}

export const VIEW_LABELS = {
  front: "Front",
  back: "Back",
  side: "Side",
  detail: "Detail",
  mockup: "Mockup",
  other: "Other",
};
