// All quotation requests go straight to WhatsApp.
// The number can be overridden with PUBLIC_WHATSAPP on the server (/api/config).
export const DEFAULT_WHATSAPP = "601161023603"; // 011-6102 3603

export function whatsappLink(config, design = null, colour = null) {
  const number = String(config?.whatsapp || DEFAULT_WHATSAPP).replace(/\D/g, "");
  let text = "Hi Sublimatique, I'd like a quotation for custom sublimation jerseys.";
  if (design) {
    const page = typeof window !== "undefined" ? `${window.location.origin}/designs/${design.id}` : "";
    text = `Hi Sublimatique, I'd like a quotation for ${design.name} (${design.code})${colour ? ` in ${colour.name}` : ""}.${page ? `\n${page}` : ""}`;
  }
  return `https://wa.me/${number}?text=${encodeURIComponent(text)}`;
}
