const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

export function stripHostPort(rawHost) {
  if (typeof rawHost !== "string") return "";
  const s = rawHost.trim().toLowerCase();
  if (!s) return "";
  if (s.startsWith("[")) {
    const end = s.indexOf("]");
    return end >= 0 ? s.slice(0, end + 1) : s;
  }
  const colon = s.indexOf(":");
  return colon >= 0 ? s.slice(0, colon) : s;
}

export function isValidHostHeader(rawHost) {
  if (typeof rawHost !== "string") return false;
  const s = rawHost.trim();
  if (!s || /[\s/\\@]/.test(s)) return false;
  return /^(?:\[[0-9a-f:.]+\]|[a-z0-9.-]+)(?::\d{1,5})?$/i.test(s);
}

export function parseAllowedHosts(raw = process.env.INSPECTOR_ALLOWED_HOSTS) {
  if (Array.isArray(raw)) {
    return raw.map((x) => stripHostPort(String(x))).filter(Boolean);
  }
  if (typeof raw !== "string" || !raw.trim()) return [];
  return raw
    .split(",")
    .map((part) => {
      const t = part.trim();
      if (t === "*") return "*";
      if (/^https?:\/\//i.test(t)) {
        try {
          return stripHostPort(new URL(t).host);
        } catch {
          return "";
        }
      }
      return stripHostPort(t);
    })
    .filter(Boolean);
}

export function isAllowedHost(rawHost, allowedHosts = parseAllowedHosts()) {
  if (!isValidHostHeader(rawHost)) return false;
  if (allowedHosts.includes("*")) return true;
  const hostName = stripHostPort(rawHost);
  if (LOCAL_HOSTS.has(hostName)) return true;
  return allowedHosts.includes(hostName);
}

export function effectiveProto(req) {
  const xf = req?.headers?.["x-forwarded-proto"];
  if (typeof xf === "string" && xf.trim()) {
    const first = xf.split(",")[0].trim().toLowerCase();
    if (first === "https" || first === "http") return first;
  }
  return req?.socket?.encrypted ? "https" : "http";
}

export function isAllowedOrigin(req, rawHost, { required = false } = {}) {
  const origin = req?.headers?.origin;
  if (!origin) return !required;
  if (!isValidHostHeader(rawHost)) return false;
  const hostLower = rawHost.trim().toLowerCase();
  const oLower = String(origin).trim().toLowerCase();
  return oLower === `http://${hostLower}` || oLower === `https://${hostLower}`;
}
