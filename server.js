const http = require("http");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const vm = require("vm");

const ROOT = __dirname;
const DATA_DIR = path.join(ROOT, "data");
const DATA_FILE = path.join(DATA_DIR, "site.json");
const AUTH_FILE = path.join(DATA_DIR, "auth.json");
const UPLOADS_DIR = path.join(DATA_DIR, "uploads");
const DEFAULT_SOURCE = path.join(ROOT, "assets", "js", "site-data.js");
const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || "127.0.0.1";
const SESSION_MS = 60 * 60 * 1000;
const MAX_ATTEMPTS = 5;
const LOCK_MS = 30 * 60 * 1000;

const allowedFiles = new Set([
  "/", "/index.html", "/about.html", "/services.html", "/packages.html",
  "/testimonials.html", "/contact.html", "/admin.html",
  "/assets/css/style.css", "/assets/js/site-data.js", "/assets/js/site.js", "/assets/js/admin.js",
  "/assets/img/logo.png", "/assets/img/favicon.ico", "/assets/img/favicon-32.png", "/assets/img/apple-touch-icon.png"
]);

const mimeTypes = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon"
};

const imageExtensions = {
  png: ".png",
  jpeg: ".jpg",
  webp: ".webp",
  gif: ".gif"
};

const sessions = new Map();
const attempts = new Map();

function securityHeaders() {
  return {
    "Content-Security-Policy": "default-src 'self'; script-src 'self'; style-src 'self' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' data: https:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'; object-src 'none'",
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "no-referrer",
    "Permissions-Policy": "geolocation=(), microphone=(), camera=()"
  };
}

function send(res, status, body, contentType, extra) {
  const headers = Object.assign({}, securityHeaders(), {
    "Content-Type": contentType,
    "Cache-Control": "no-store"
  }, extra || {});
  res.writeHead(status, headers);
  res.end(body);
}

function sendJson(res, status, object, extra) {
  send(res, status, JSON.stringify(object), "application/json; charset=utf-8", extra);
}

function readJsonFile(file) {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch (error) {
    return null;
  }
}

function defaults() {
  const source = fs.readFileSync(DEFAULT_SOURCE, "utf8");
  const sandbox = { window: {} };
  vm.runInNewContext(source, sandbox, { timeout: 1000 });
  return JSON.parse(JSON.stringify(sandbox.window.SkyLabsData));
}

function hashPassword(password, salt) {
  return crypto.scryptSync(String(password), salt, 64);
}

function saveAuth(record) {
  fs.writeFileSync(AUTH_FILE, JSON.stringify(record), { mode: 0o600 });
  try { fs.chmodSync(AUTH_FILE, 0o600); } catch (error) {}
}

function initAuth() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const existing = readJsonFile(AUTH_FILE);

  if (process.env.ADMIN_PASSWORD) {
    const salt = crypto.randomBytes(16);
    saveAuth({
      salt: salt.toString("base64url"),
      hash: hashPassword(process.env.ADMIN_PASSWORD, salt).toString("base64url"),
      updatedAt: new Date().toISOString()
    });
    console.log("Password admin diperbarui dari variabel ADMIN_PASSWORD.");
    return;
  }

  if (existing && existing.salt && existing.hash) return;

  const generated = crypto.randomBytes(12).toString("base64url");
  const salt = crypto.randomBytes(16);
  saveAuth({
    salt: salt.toString("base64url"),
    hash: hashPassword(generated, salt).toString("base64url"),
    updatedAt: new Date().toISOString()
  });
  console.log("");
  console.log("Password admin dibuat otomatis: " + generated);
  console.log("Simpan password ini. Password tidak akan ditampilkan lagi.");
  console.log("Ganti dengan: ADMIN_PASSWORD=passwordbaru node server.js");
  console.log("");
}

function verifyPassword(password) {
  const record = readJsonFile(AUTH_FILE);
  if (!record || !record.salt || !record.hash) return false;
  try {
    const salt = Buffer.from(record.salt, "base64url");
    const expected = Buffer.from(record.hash, "base64url");
    const actual = hashPassword(password, salt);
    return expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
  } catch (error) {
    return false;
  }
}

function clientIp(req) {
  return req.socket.remoteAddress || "unknown";
}

function rateState(ip) {
  const now = Date.now();
  let state = attempts.get(ip);
  if (!state || state.resetAt < now) {
    state = { failures: 0, lockedUntil: 0, resetAt: now + 15 * 60 * 1000 };
    attempts.set(ip, state);
  }
  return state;
}

function cookies(req) {
  const result = {};
  const header = req.headers.cookie || "";
  header.split(";").forEach(function (part) {
    const index = part.indexOf("=");
    if (index < 0) return;
    const key = part.slice(0, index).trim();
    const value = part.slice(index + 1).trim();
    if (key) result[key] = value;
  });
  return result;
}

function sessionFromRequest(req) {
  const token = cookies(req).skylabs_session;
  if (!token) return null;
  const session = sessions.get(token);
  if (!session) return null;
  if (session.expires < Date.now()) {
    sessions.delete(token);
    return null;
  }
  return { token: token, csrf: session.csrf, expires: session.expires };
}

function cookieValue(name, value, maxAge, req) {
  const secure = process.env.COOKIE_SECURE === "1" || req.headers["x-forwarded-proto"] === "https";
  return name + "=" + value + "; HttpOnly; SameSite=Strict; Path=/; Max-Age=" + maxAge + (secure ? "; Secure" : "");
}

function parseBody(req, maxBytes) {
  const limit = Number(maxBytes) || 65536;
  return new Promise(function (resolve, reject) {
    let size = 0;
    const chunks = [];
    req.on("data", function (chunk) {
      size += chunk.length;
      if (size > limit) {
        reject(new Error("too_large"));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", function () {
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString("utf8")));
      } catch (error) {
        reject(new Error("invalid_json"));
      }
    });
    req.on("error", reject);
  });
}

function clean(value, max) {
  if (typeof value !== "string") return "";
  return value.replace(/[<>]/g, "").replace(/\s+/g, " ").trim().slice(0, max || 200);
}

function slug(value, fallback) {
  const result = clean(value, 60).toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^-+|-+$/g, "");
  return result || fallback;
}

function cleanArray(value, maxItems, mapper) {
  if (!Array.isArray(value)) return [];
  return value.slice(0, maxItems).map(mapper).filter(Boolean);
}

function validUrl(value) {
  const text = clean(value, 300);
  if (!text) return "";
  try {
    const url = new URL(text);
    return (url.protocol === "https:" || url.protocol === "http:") ? url.href : "";
  } catch (error) {
    return "";
  }
}

function validImageUrl(value) {
  const text = clean(value, 400);
  if (!text) return "";
  if (/^\/uploads\/[a-z0-9._-]+\.(png|jpe?g|webp|gif)$/i.test(text)) return text;
  if (/^assets\/[a-z0-9/_-]+\.(png|jpe?g|webp|gif|svg)$/i.test(text)) return text;
  return validUrl(text);
}

function validIcon(value) {
  const text = clean(value, 300);
  if (!text) return "";
  if (/^[a-z0-9._+-]{1,60}$/i.test(text)) return text;
  if (/^assets\/[a-z0-9/_-]+\.(png|jpe?g|webp|gif|svg)$/i.test(text)) return text;
  return validUrl(text);
}

function imageFromDataUrl(value) {
  const text = typeof value === "string" ? value : "";
  const match = text.match(/^data:image\/(png|jpeg|webp|gif);base64,([a-z0-9+/=]+)$/i);
  if (!match) return null;
  const type = match[1].toLowerCase();
  const buffer = Buffer.from(match[2], "base64");
  if (!buffer.length || buffer.length > 3 * 1024 * 1024) return null;
  const png = buffer.length > 8 && buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47;
  const jpeg = buffer.length > 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  const gif = buffer.length > 6 && buffer.slice(0, 3).toString("ascii") === "GIF";
  const webp = buffer.length > 12 && buffer.slice(0, 4).toString("ascii") === "RIFF" && buffer.slice(8, 12).toString("ascii") === "WEBP";
  const valid = (type === "png" && png) || (type === "jpeg" && jpeg) || (type === "gif" && gif) || (type === "webp" && webp);
  if (!valid) return null;
  return { buffer: buffer, ext: imageExtensions[type] };
}

function autoTranslateEn(base, text, max) {
  const input = clean(text, max || 600);
  if (!input) return "";
  const rules = base.auto || { phrases: {}, words: {} };
  const phrases = rules.phrases || {};
  const words = rules.words || {};
  let value = input.toLowerCase();

  Object.keys(phrases)
    .sort(function (a, b) { return b.length - a.length; })
    .forEach(function (key) { value = value.split(key).join(phrases[key]); });

  value = value.replace(/[a-z0-9]+/g, function (token) {
    return words[token] || token;
  });
  value = value.replace(/\s+([,.!?;:])/g, "$1").replace(/\s{2,}/g, " ").trim();
  value = value.charAt(0).toUpperCase() + value.slice(1);
  return value.slice(0, max || 600);
}

function pickText(value, fallback, base, isEn, max) {
  if (isEn) {
    const direct = clean(value, max);
    if (direct) return direct;
    const source = clean(fallback, max);
    return source ? autoTranslateEn(base, source, max) : "";
  }
  const source = value !== undefined && value !== null ? value : fallback;
  return clean(source, max);
}

function pickArray(input, fallback, key, base, isEn, mapper, maxItems) {
  const source = Array.isArray(fallback && fallback[key]) ? fallback[key] : [];
  const submitted = Array.isArray(input && input[key]);
  const values = submitted ? input[key] : source;
  return values.slice(0, maxItems).map(function (item, index) {
    const mapped = submitted ? item : (item && typeof item === "object" ? {} : undefined);
    return mapper(mapped, source[index] || {}, base, isEn, index);
  }).filter(Boolean);
}

function normalizeLocale(input, fallback, base, isEn) {
  const source = fallback && typeof fallback === "object" ? fallback : base.id;
  const data = input && typeof input === "object" ? input : {};
  const profileInput = data.profile && typeof data.profile === "object" ? data.profile : {};
  const profileSource = source.profile && typeof source.profile === "object" ? source.profile : {};

  const profile = {
    brand: "SkyLabs Digital",
    owner: pickText(profileInput.owner, profileSource.owner, base, isEn, 60) || base.id.profile.owner,
    fullName: pickText(profileInput.fullName, profileSource.fullName, base, isEn, 80) || base.id.profile.fullName,
    handle: pickText(profileInput.handle, profileSource.handle, base, false, 40) || base.id.profile.handle,
    photo: validImageUrl(profileInput.photo !== undefined ? profileInput.photo : profileSource.photo),
    role: pickText(profileInput.role, profileSource.role, base, isEn, 100) || base.id.profile.role,
    location: pickText(profileInput.location, profileSource.location, base, isEn, 100) || base.id.profile.location,
    focus: pickText(profileInput.focus, profileSource.focus, base, isEn, 120) || base.id.profile.focus,
    tagline: pickText(profileInput.tagline, profileSource.tagline, base, isEn, 200) || base.id.profile.tagline,
    intro: pickText(profileInput.intro, profileSource.intro, base, isEn, 240) || base.id.profile.intro,
    finePrint: pickText(profileInput.finePrint, profileSource.finePrint, base, isEn, 160) || base.id.profile.finePrint,
    aboutEyebrow: pickText(profileInput.aboutEyebrow, profileSource.aboutEyebrow, base, isEn, 60) || base.id.profile.aboutEyebrow,
    aboutTitle: pickText(profileInput.aboutTitle, profileSource.aboutTitle, base, isEn, 140) || base.id.profile.aboutTitle,
    highlightsEyebrow: pickText(profileInput.highlightsEyebrow, profileSource.highlightsEyebrow, base, isEn, 60) || base.id.profile.highlightsEyebrow,
    highlights: pickArray(profileInput, profileSource, "highlights", base, isEn, function (item, fb, b, en) {
      return {
        icon: pickText(item.icon, fb.icon, b, false, 8) || "◇",
        title: pickText(item.title, fb.title, b, en, 80),
        text: pickText(item.text, fb.text, b, en, 220)
      };
    }, 6),
    skillsEyebrow: pickText(profileInput.skillsEyebrow, profileSource.skillsEyebrow, base, isEn, 60) || base.id.profile.skillsEyebrow,
    skillsTitle: pickText(profileInput.skillsTitle, profileSource.skillsTitle, base, isEn, 140) || base.id.profile.skillsTitle,
    skillsLink: pickText(profileInput.skillsLink, profileSource.skillsLink, base, isEn, 60) || base.id.profile.skillsLink,
    journeyEyebrow: pickText(profileInput.journeyEyebrow, profileSource.journeyEyebrow, base, isEn, 60) || base.id.profile.journeyEyebrow,
    journeyTitle: pickText(profileInput.journeyTitle, profileSource.journeyTitle, base, isEn, 140) || base.id.profile.journeyTitle,
    experienceTitle: pickText(profileInput.experienceTitle, profileSource.experienceTitle, base, isEn, 100) || base.id.profile.experienceTitle,
    educationTitle: pickText(profileInput.educationTitle, profileSource.educationTitle, base, isEn, 100) || base.id.profile.educationTitle,
    projectsEyebrow: pickText(profileInput.projectsEyebrow, profileSource.projectsEyebrow, base, isEn, 60) || base.id.profile.projectsEyebrow,
    projectsTitle: pickText(profileInput.projectsTitle, profileSource.projectsTitle, base, isEn, 140) || base.id.profile.projectsTitle,
    projectsLink: pickText(profileInput.projectsLink, profileSource.projectsLink, base, isEn, 60) || base.id.profile.projectsLink,
    principlesEyebrow: pickText(profileInput.principlesEyebrow, profileSource.principlesEyebrow, base, isEn, 60) || base.id.profile.principlesEyebrow,
    principlesTitle: pickText(profileInput.principlesTitle, profileSource.principlesTitle, base, isEn, 140) || base.id.profile.principlesTitle,
    ctaEyebrow: pickText(profileInput.ctaEyebrow, profileSource.ctaEyebrow, base, isEn, 60) || base.id.profile.ctaEyebrow,
    ctaTitle: pickText(profileInput.ctaTitle, profileSource.ctaTitle, base, isEn, 140) || base.id.profile.ctaTitle,
    ctaText: pickText(profileInput.ctaText, profileSource.ctaText, base, isEn, 260) || base.id.profile.ctaText,
    ctaPrimary: pickText(profileInput.ctaPrimary, profileSource.ctaPrimary, base, isEn, 60) || base.id.profile.ctaPrimary,
    ctaGithub: pickText(profileInput.ctaGithub, profileSource.ctaGithub, base, isEn, 40) || base.id.profile.ctaGithub,
    ctaLinktree: pickText(profileInput.ctaLinktree, profileSource.ctaLinktree, base, isEn, 40) || base.id.profile.ctaLinktree,
    heroEyebrow: pickText(profileInput.heroEyebrow, profileSource.heroEyebrow, base, isEn, 60) || base.id.profile.heroEyebrow,
    heroCta: pickText(profileInput.heroCta, profileSource.heroCta, base, isEn, 60) || base.id.profile.heroCta,
    heroWork: pickText(profileInput.heroWork, profileSource.heroWork, base, isEn, 60) || base.id.profile.heroWork,
    heroCv: pickText(profileInput.heroCv, profileSource.heroCv, base, isEn, 60) || base.id.profile.heroCv,
    metaLocation: pickText(profileInput.metaLocation, profileSource.metaLocation, base, isEn, 40) || base.id.profile.metaLocation,
    metaFocus: pickText(profileInput.metaFocus, profileSource.metaFocus, base, isEn, 40) || base.id.profile.metaFocus,
    about: pickArray(profileInput, profileSource, "about", base, isEn, function (item, fb, b, en) {
      return pickText(item, typeof fb === "string" ? fb : "", b, en, 800);
    }, 10),
    stats: pickArray(profileInput, profileSource, "stats", base, isEn, function (item, fb, b, en) {
      return {
        value: pickText(item.value, fb.value, b, en, 30),
        label: pickText(item.label, fb.label, b, en, 60)
      };
    }, 6),
    principles: pickArray(profileInput, profileSource, "principles", base, isEn, function (item, fb, b, en) {
      return {
        title: pickText(item.title, fb.title, b, en, 80),
        text: pickText(item.text, fb.text, b, en, 260)
      };
    }, 10),
    skills: pickArray(profileInput, profileSource, "skills", base, isEn, function (item, fb, b, en) {
      const itemObject = item && typeof item === "object" ? item : {};
      const fallbackObject = fb && typeof fb === "object" ? fb : {};
      const fallbackName = typeof fb === "string" ? fb : fallbackObject.name;
      const rawName = typeof item === "string" ? item : itemObject.name;
      const name = pickText(rawName, fallbackName, b, en, 50);
      const icon = validIcon(itemObject.icon !== undefined ? itemObject.icon : fallbackObject.icon);
      return name ? { name: name, icon: icon || "" } : "";
    }, 30),
    education: pickArray(profileInput, profileSource, "education", base, isEn, function (item, fb, b, en) {
      return {
        period: pickText(item.period, fb.period, b, false, 40),
        title: pickText(item.title, fb.title, b, en, 100),
        org: pickText(item.org, fb.org, b, en, 100),
        description: pickText(item.description, fb.description, b, en, 300)
      };
    }, 12),
    experience: pickArray(profileInput, profileSource, "experience", base, isEn, function (item, fb, b, en) {
      return {
        period: pickText(item.period, fb.period, b, false, 40),
        title: pickText(item.title, fb.title, b, en, 100),
        org: pickText(item.org, fb.org, b, en, 100),
        description: pickText(item.description, fb.description, b, en, 300)
      };
    }, 12)
  };

  return {
    profile: profile,
    links: {},
    projects: pickArray(data, source, "projects", base, isEn, function (item, fb, b, en) {
      const rawUrl = clean(item.url !== undefined ? item.url : fb.url, 300);
      const safeProjectUrl = validUrl(rawUrl) || (/^[a-z0-9/_-]+\.html$/i.test(rawUrl) ? rawUrl : "");
      return {
        badge: pickText(item.badge, fb.badge, b, en, 40),
        title: pickText(item.title, fb.title, b, en, 80),
        description: pickText(item.description, fb.description, b, en, 320),
        stack: pickArray(item, fb, "stack", b, false, function (tag, old) {
          return clean(tag !== undefined ? tag : old, 30);
        }, 8),
        url: safeProjectUrl
      };
    }, 12),
    services: pickArray(data, source, "services", base, isEn, function (item, fb, b, en) {
      return {
        icon: pickText(item.icon, fb.icon, b, false, 6) || "◇",
        title: pickText(item.title, fb.title, b, en, 80),
        text: pickText(item.text, fb.text, b, en, 200)
      };
    }, 12),
    process: pickArray(data, source, "process", base, isEn, function (item, fb, b, en) {
      return {
        step: pickText(item.step, fb.step, b, false, 6),
        title: pickText(item.title, fb.title, b, en, 80),
        text: pickText(item.text, fb.text, b, en, 220)
      };
    }, 8),
    packages: pickArray(data, source, "packages", base, isEn, function (item, fb, b, en, index) {
      return {
        id: slug(item.id, (isEn ? fb.id : "") || "pkg-" + (index + 1)),
        name: pickText(item.name, fb.name, b, en, 60) || (isEn ? "Package " + (index + 1) : "Paket " + (index + 1)),
        price: pickText(item.price, fb.price, b, en, 60),
        period: pickText(item.period, fb.period, b, en, 40),
        tagline: pickText(item.tagline, fb.tagline, b, en, 160),
        icon: pickText(item.icon, fb.icon, b, false, 6) || "◇",
        featured: Boolean(item.featured !== undefined ? item.featured : fb.featured),
        features: pickArray(item, fb, "features", b, en, function (feature, old, bb, ee) {
          return pickText(feature, typeof old === "string" ? old : "", bb, ee, 120);
        }, 12)
      };
    }, 12),
    testimonials: pickArray(data, source, "testimonials", base, isEn, function (item, fb, b, en, index) {
      return {
        id: slug(item.id, (isEn ? fb.id : "") || "testi-" + (index + 1)),
        name: pickText(item.name, fb.name, b, en, 60) || (isEn ? "Client " + (index + 1) : "Klien " + (index + 1)),
        role: pickText(item.role, fb.role, b, en, 80),
        quote: pickText(item.quote, fb.quote, b, en, 400),
        initials: clean(item.initials !== undefined ? item.initials : fb.initials, 3).toUpperCase() || "SL",
        rating: Math.max(0, Math.min(5, Math.round(Number(item.rating !== undefined ? item.rating : fb.rating) || 0)))
      };
    }, 30)
  };
}

function normalizeUi(input, base) {
  const result = {
    id: Object.assign({}, (base.ui && base.ui.id) || {}),
    en: Object.assign({}, (base.ui && base.ui.en) || {})
  };
  const body = input && typeof input === "object" ? input : {};
  ["id", "en"].forEach(function (lang) {
    const map = body[lang] && typeof body[lang] === "object" ? body[lang] : {};
    Object.keys(map).slice(0, 400).forEach(function (key) {
      const cleanKey = clean(key, 200);
      const cleanValue = clean(map[key], 300);
      if (cleanKey && cleanValue) result[lang][cleanKey] = cleanValue;
    });
  });
  return result;
}

function normalizeData(input) {
  const base = defaults();
  const body = input && typeof input === "object" ? input : {};
  const idInput = body.id && typeof body.id === "object" ? body.id : body;
  const enInput = body.en && typeof body.en === "object" ? body.en : {};
  const linksInput = body.links && typeof body.links === "object" ? body.links : (idInput.links || base.id.links);

  const discord = validUrl(linksInput.discord);
  const linktree = validUrl(linksInput.linktree);
  const github = validUrl(linksInput.github);
  if (linksInput.discord && !discord) throw new Error("invalid_discord");
  if (linksInput.linktree && !linktree) throw new Error("invalid_linktree");
  if (linksInput.github && !github) throw new Error("invalid_github");

  const links = {
    discord: discord || base.id.links.discord,
    linktree: linktree || base.id.links.linktree,
    github: github || base.id.links.github,
    email: clean(linksInput.email, 100) || base.id.links.email
  };

  const id = normalizeLocale(idInput, base.id, base, false);
  const en = normalizeLocale(enInput, id, base, true);
  id.links = Object.assign({}, links);
  en.links = Object.assign({}, links);

  return { auto: base.auto, ui: normalizeUi(body.ui, base), id: id, en: en };
}

function currentData() {
  const stored = readJsonFile(DATA_FILE);
  if (!stored) return defaults();
  try {
    return normalizeData(stored);
  } catch (error) {
    return defaults();
  }
}

function serveUpload(res, filename) {
  if (!/^[a-z0-9._-]+\.(png|jpe?g|webp|gif)$/i.test(filename)) {
    sendJson(res, 404, { error: "not_found" });
    return;
  }
  const file = path.join(UPLOADS_DIR, filename);
  fs.readFile(file, function (error, content) {
    if (error) {
      sendJson(res, 404, { error: "not_found" });
      return;
    }
    send(res, 200, content, mimeTypes[path.extname(file).toLowerCase()] || "application/octet-stream", {
      "Cache-Control": "public, max-age=31536000, immutable"
    });
  });
}

function serveStatic(req, res, pathname) {
  const route = pathname === "/" ? "/index.html" : pathname;
  if (!allowedFiles.has(route)) {
    sendJson(res, 404, { error: "not_found" });
    return;
  }
  const file = path.join(ROOT, route);
  if (!file.startsWith(ROOT + path.sep)) {
    sendJson(res, 403, { error: "forbidden" });
    return;
  }
  fs.readFile(file, function (error, content) {
    if (error) {
      sendJson(res, 404, { error: "not_found" });
      return;
    }
    send(res, 200, content, mimeTypes[path.extname(file)] || "application/octet-stream");
  });
}

const server = http.createServer(async function (req, res) {
  let parsed;
  try {
    parsed = new URL(req.url, "http://" + (req.headers.host || "localhost"));
  } catch (error) {
    sendJson(res, 400, { error: "bad_request" });
    return;
  }

  const pathname = parsed.pathname;

  if (req.method === "GET" && pathname === "/api/data") {
    sendJson(res, 200, currentData());
    return;
  }

  if (req.method === "GET" && pathname === "/api/session") {
    const session = sessionFromRequest(req);
    sendJson(res, 200, { authenticated: Boolean(session), csrf: session ? session.csrf : null });
    return;
  }

  if (req.method === "POST" && pathname === "/api/login") {
    let body;
    try {
      body = await parseBody(req);
    } catch (error) {
      sendJson(res, 400, { error: "invalid_request" });
      return;
    }

    const ip = clientIp(req);
    const state = rateState(ip);
    if (state.lockedUntil > Date.now()) {
      sendJson(res, 429, { error: "locked", retryAfter: Math.ceil((state.lockedUntil - Date.now()) / 1000) });
      return;
    }

    if (!verifyPassword(body && body.password)) {
      state.failures += 1;
      if (state.failures >= MAX_ATTEMPTS) {
        state.lockedUntil = Date.now() + LOCK_MS;
        sendJson(res, 429, { error: "locked", retryAfter: Math.ceil(LOCK_MS / 1000) });
        return;
      }
      sendJson(res, 401, { error: "invalid_password", remaining: MAX_ATTEMPTS - state.failures });
      return;
    }

    state.failures = 0;
    state.lockedUntil = 0;
    const token = crypto.randomBytes(32).toString("base64url");
    const csrf = crypto.randomBytes(24).toString("base64url");
    sessions.set(token, { csrf: csrf, expires: Date.now() + SESSION_MS });
    sendJson(res, 200, { ok: true, csrf: csrf, expiresIn: Math.floor(SESSION_MS / 1000) }, {
      "Set-Cookie": cookieValue("skylabs_session", token, Math.floor(SESSION_MS / 1000), req)
    });
    return;
  }

  if (req.method === "POST" && pathname === "/api/logout") {
    const token = cookies(req).skylabs_session;
    if (token) sessions.delete(token);
    sendJson(res, 200, { ok: true }, {
      "Set-Cookie": cookieValue("skylabs_session", "", 0, req)
    });
    return;
  }

  if (req.method === "POST" && pathname === "/api/upload") {
    const session = sessionFromRequest(req);
    if (!session) {
      sendJson(res, 401, { error: "unauthorized" });
      return;
    }
    if (req.headers["x-csrf-token"] !== session.csrf) {
      sendJson(res, 403, { error: "invalid_csrf" });
      return;
    }

    let body;
    try {
      body = await parseBody(req, 5 * 1024 * 1024);
    } catch (error) {
      sendJson(res, 400, { error: error.message === "too_large" ? "too_large" : "invalid_request" });
      return;
    }

    const image = imageFromDataUrl(body && body.dataUrl);
    if (!image) {
      sendJson(res, 400, { error: "invalid_image" });
      return;
    }

    const filename = "profile-" + crypto.randomBytes(12).toString("hex") + image.ext;
    try {
      fs.mkdirSync(UPLOADS_DIR, { recursive: true });
      fs.writeFileSync(path.join(UPLOADS_DIR, filename), image.buffer, { mode: 0o644 });
    } catch (error) {
      sendJson(res, 500, { error: "upload_failed" });
      return;
    }
    sendJson(res, 200, { ok: true, url: "/uploads/" + filename });
    return;
  }

  if (req.method === "POST" && pathname === "/api/data") {
    const session = sessionFromRequest(req);
    if (!session) {
      sendJson(res, 401, { error: "unauthorized" });
      return;
    }
    if (req.headers["x-csrf-token"] !== session.csrf) {
      sendJson(res, 403, { error: "invalid_csrf" });
      return;
    }

    let body;
    try {
      body = await parseBody(req);
    } catch (error) {
      sendJson(res, 400, { error: "invalid_request" });
      return;
    }

    let normalized;
    try {
      normalized = normalizeData(body);
    } catch (error) {
      sendJson(res, 400, { error: error.message });
      return;
    }

    const temp = DATA_FILE + ".tmp";
    try {
      fs.mkdirSync(DATA_DIR, { recursive: true });
      fs.writeFileSync(temp, JSON.stringify(normalized, null, 2), { mode: 0o600 });
      fs.renameSync(temp, DATA_FILE);
    } catch (error) {
      sendJson(res, 500, { error: "save_failed" });
      return;
    }
    sendJson(res, 200, { ok: true, savedAt: new Date().toISOString() });
    return;
  }

  if ((req.method === "GET" || req.method === "HEAD") && pathname.indexOf("/uploads/") === 0) {
    const filename = pathname.slice("/uploads/".length);
    if (!filename || filename.indexOf("/") !== -1) {
      sendJson(res, 404, { error: "not_found" });
      return;
    }
    serveUpload(res, filename);
    return;
  }

  if (req.method === "GET" || req.method === "HEAD") {
    serveStatic(req, res, pathname);
    return;
  }

  sendJson(res, 405, { error: "method_not_allowed" });
});

initAuth();

server.listen(PORT, HOST, function () {
  console.log("SkyLabs Digital berjalan di http://" + HOST + ":" + PORT);
  console.log("Halaman admin: http://" + HOST + ":" + PORT + "/admin.html");
});
