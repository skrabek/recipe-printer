// Which addresses the Worker may visit, and how visitors are counted.

const PRIVATE_NAMES = /(^|\.)(localhost|local|localdomain|internal|intranet|lan|home|corp|private|test|invalid|example|onion|arpa)$/;

/** The link as a URL if it could be a public web page, or null. */
export function checkLink(link) {
  if (typeof link !== "string" || link.length > 2048 || !URL.canParse(link)) return null;
  const url = new URL(link);
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;
  if (url.port || url.username || url.password) return null; // URL drops :80 and :443 by itself
  url.hostname = url.hostname.replace(/\.$/, "");
  const host = url.hostname;
  // No bare numbers, in any spelling: URL has already turned 2130706433 and 0x7f.1 into 127.0.0.1.
  if (host.startsWith("[") || /^[\d.]+$/.test(host)) return null;
  if (!host.includes(".") || PRIVATE_NAMES.test(host)) return null;
  if (/(^|\.)workers\.dev$/.test(host)) return null; // never itself
  url.hash = "";
  return url;
}

/** One key per visitor. An IPv6 home has billions of addresses, so its first half counts as one visitor. */
export function visitorKey(ip) {
  if (!ip) return "unknown";
  if (!ip.includes(":")) return ip;
  const [start, end] = ip.split("::");
  const left = start ? start.split(":") : [];
  const right = end ? end.split(":") : [];
  const full = end === undefined ? left : [...left, ...Array(Math.max(0, 8 - left.length - right.length)).fill("0"), ...right];
  return full.slice(0, 4).map((part) => part.replace(/^0+(?=.)/, "")).join(":");
}
