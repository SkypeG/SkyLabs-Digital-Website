(function () {
  const navItems = [
    { href: "index.html", label: "Beranda", key: "home" },
    { href: "about.html", label: "Tentang Saya", key: "about" },
    { href: "services.html", label: "Layanan", key: "services" },
    { href: "packages.html", label: "Paket Harga", key: "packages" },
    { href: "testimonials.html", label: "Testimoni", key: "testimonials" },
    { href: "contact.html", label: "Kontak", key: "contact" }
  ];

  const defaults = window.SkyLabsData;
  const page = document.body.dataset.page || "";
  const urlLang = new URLSearchParams(window.location.search).get("lang");
  let lang = urlLang === "id" || urlLang === "en" ? urlLang : (localStorage.getItem("skylabs_lang") || "id");
  let data = defaults;
  let content = defaults[lang] || defaults.id;

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function logoImage() {
    const image = el("img", "brand-logo");
    image.src = "assets/img/logo.png";
    image.alt = "";
    image.setAttribute("aria-hidden", "true");
    return image;
  }

  function safeUrl(value) {
    if (typeof value !== "string") return "#";
    try {
      const url = new URL(value, window.location.href);
      return (url.protocol === "https:" || url.protocol === "http:") ? url.href : "#";
    } catch (error) {
      return "#";
    }
  }

  function safeMailto(value) {
    if (typeof value !== "string") return "#";
    const cleaned = value.trim();
    if (!cleaned || /\s/.test(cleaned) || cleaned.indexOf("@") < 1) return "#";
    return "mailto:" + cleaned;
  }

  const skillIconAliases = {
    "html & css": "html5",
    "html": "html5",
    "css": "css3",
    "tailwind css": "tailwindcss",
    "javascript": "javascript",
    "node.js": "nodedotjs",
    "express.js": "express",
    "sqlite": "sqlite",
    "python & flask": "python",
    "python": "python",
    "flask": "flask",
    "gemini ai api": "googlegemini",
    "arduino": "arduino",
    "esp32": "espressif",
    "ui/ux & pwa": "pwa",
    "git & security": "git"
  };

  function skillIconUrl(icon, name) {
    const value = String(icon || "").trim();
    if (value) {
      if (/^https?:\/\//i.test(value)) return value;
      if (value.charAt(0) === "/" || /^assets\//i.test(value)) return value;
      if (/^[a-z0-9._+-]+$/i.test(value)) return "https://cdn.simpleicons.org/" + encodeURIComponent(value) + "/355872";
    }
    const alias = skillIconAliases[String(name || "").toLowerCase()];
    return alias ? "https://cdn.simpleicons.org/" + alias + "/355872" : "";
  }

  function skillName(skill) {
    return typeof skill === "string" ? skill : (skill && skill.name) || "";
  }

  function mergeData(remote) {
    if (!remote || !remote.id || !remote.en) return defaults;
    const merged = Object.assign({}, defaults, remote);
    merged.ui = Object.assign({}, defaults.ui, remote.ui || {});
    merged.ui.id = Object.assign({}, defaults.ui.id, (remote.ui && remote.ui.id) || {});
    merged.ui.en = Object.assign({}, defaults.ui.en, (remote.ui && remote.ui.en) || {});
    ["id", "en"].forEach(function (name) {
      const base = defaults[name] || {};
      const incoming = remote[name] || {};
      merged[name] = Object.assign({}, base, incoming);
      merged[name].profile = Object.assign({}, base.profile, incoming.profile || {});
      merged[name].links = Object.assign({}, base.links, incoming.links || {});
    });
    return merged;
  }

  function autoTranslate(text) {
    const input = String(text || "").trim();
    if (!input) return "";
    const rules = data.auto || defaults.auto || { phrases: {}, words: {} };
    const phrases = rules.phrases || {};
    const words = rules.words || {};
    let value = input.toLowerCase();
    Object.keys(phrases)
      .sort(function (a, b) { return b.length - a.length; })
      .forEach(function (key) { value = value.split(key).join(phrases[key]); });
    value = value.replace(/[a-z0-9]+/g, function (token) { return words[token] || token; });
    value = value.replace(/\s+([,.!?;:])/g, "$1").replace(/\s{2,}/g, " ").trim();
    return value.charAt(0).toUpperCase() + value.slice(1);
  }

  function lookup(text) {
    const key = String(text || "").trim();
    if (!key) return String(text || "");
    const stored = data.ui && data.ui[lang] ? data.ui[lang][key] : "";
    const builtin = defaults.ui && defaults.ui[lang] ? defaults.ui[lang][key] : "";
    if (stored || builtin) return stored || builtin;
    return lang === "id" ? key : autoTranslate(key);
  }

  function applyUiTranslations() {
    if (lang === "id") {
      const idMap = data.ui && data.ui.id ? data.ui.id : {};
      Object.keys(idMap).forEach(function (key) {
        document.querySelectorAll("[data-i18n-key]").forEach(function (node) {
          if (node.dataset.i18nKey === key && idMap[key]) node.textContent = idMap[key];
        });
      });
    }

    function walk(node) {
      if (!node || node.nodeType === 3) {
        if (!node || !node.nodeValue || !node.nodeValue.trim()) return;
        const original = node.nodeValue;
        const key = original.trim();
        if (node.parentElement && node.parentElement.closest("[data-no-i18n]")) return;
        const replacement = lookup(key);
        if (replacement && replacement !== key) {
          const leading = original.match(/^\s*/)[0];
          const trailing = original.match(/\s*$/)[0];
          node.nodeValue = leading + replacement + trailing;
        }
        return;
      }
      if (!node.children) return;
      if (node.tagName === "SCRIPT" || node.tagName === "STYLE") return;
      for (let i = 0; i < node.childNodes.length; i += 1) walk(node.childNodes[i]);
    }

    walk(document.body);
    document.title = lookup(document.title);
    document.querySelectorAll("[aria-label]").forEach(function (node) {
      node.setAttribute("aria-label", lookup(node.getAttribute("aria-label")));
    });
  }

  function clear(id) {
    const node = document.getElementById(id);
    if (node) node.innerHTML = "";
    return node;
  }

  function fill(id, text) {
    const node = document.getElementById(id);
    if (node) node.textContent = text || "";
  }

  function renderHeader() {
    const inner = document.getElementById("headerInner");
    if (!inner) return;

    const brand = el("a", "brand");
    brand.href = "index.html";
    brand.setAttribute("aria-label", "SkyLabs Digital beranda");
    brand.appendChild(logoImage());
    const brandText = el("span", "brand-text");
    brandText.appendChild(document.createTextNode("SkyLabs "));
    brandText.appendChild(el("span", "", "Digital"));
    brand.appendChild(brandText);
    inner.appendChild(brand);

    const toggle = el("button", "menu-toggle");
    toggle.type = "button";
    toggle.id = "menuToggle";
    toggle.setAttribute("aria-label", "Buka menu");
    toggle.setAttribute("aria-expanded", "false");
    toggle.appendChild(el("span"));
    toggle.appendChild(el("span"));
    toggle.appendChild(el("span"));
    inner.appendChild(toggle);

    const nav = el("nav", "site-nav");
    nav.id = "siteNav";
    nav.setAttribute("aria-label", "Navigasi utama");
    navItems.forEach(function (item) {
      const link = el("a", page === item.key ? "active" : "", item.label);
      link.href = item.href;
      nav.appendChild(link);
    });
    const cta = el("a", "btn btn-primary btn-header", "Mulai Proyek");
    cta.href = "contact.html";
    nav.appendChild(cta);
    inner.appendChild(nav);

    const langButton = el("button", "lang-toggle");
    langButton.type = "button";
    langButton.id = "langToggle";
    langButton.setAttribute("aria-label", "Ganti bahasa");
    langButton.setAttribute("data-no-i18n", "");
    langButton.appendChild(el("span", "lang-active", lang === "id" ? "IND" : "ING"));
    langButton.appendChild(el("span", "lang-divider", "/"));
    langButton.appendChild(el("span", "", lang === "id" ? "ING" : "IND"));
    langButton.addEventListener("click", function () {
      localStorage.setItem("skylabs_lang", lang === "id" ? "en" : "id");
      window.location.reload();
    });
    inner.appendChild(langButton);

    toggle.addEventListener("click", function () {
      const open = nav.classList.toggle("open");
      toggle.setAttribute("aria-expanded", String(open));
      toggle.setAttribute("aria-label", open ? "Tutup menu" : "Buka menu");
    });
    nav.querySelectorAll("a").forEach(function (link) {
      link.addEventListener("click", function () {
        nav.classList.remove("open");
        toggle.setAttribute("aria-expanded", "false");
      });
    });
  }

  function renderFooter() {
    const inner = document.getElementById("footerInner");
    const bottom = document.getElementById("footerBottom");
    if (!inner) return;

    const about = el("div", "footer-brand");
    const brand = el("a", "brand");
    brand.href = "index.html";
    brand.appendChild(logoImage());
    const brandText = el("span", "brand-text");
    brandText.appendChild(document.createTextNode("SkyLabs "));
    brandText.appendChild(el("span", "", "Digital"));
    brand.appendChild(brandText);
    about.appendChild(brand);
    about.appendChild(el("p", "", "Membangun website cepat, aplikasi web full-stack, dan otomasi AI oleh Muhammad Rizky Akbar."));
    inner.appendChild(about);

    const links = el("div", "footer-links");
    const menu = el("div");
    menu.appendChild(el("h4", "", "Navigasi"));
    navItems.forEach(function (item) {
      const link = el("a", "", item.label);
      link.href = item.href;
      menu.appendChild(link);
    });
    links.appendChild(menu);

    const social = el("div");
    social.appendChild(el("h4", "", "Tautan"));
    const github = el("a", "", "GitHub");
    github.href = safeUrl((content.links && content.links.github) || "https://github.com/SkypeG");
    github.target = "_blank";
    github.rel = "noopener noreferrer";
    social.appendChild(github);
    const discord = el("a", "", "Discord");
    discord.href = safeUrl(content.links && content.links.discord);
    discord.target = "_blank";
    discord.rel = "noopener noreferrer";
    social.appendChild(discord);
    const tree = el("a", "", "Linktree");
    tree.href = safeUrl(content.links && content.links.linktree);
    tree.target = "_blank";
    tree.rel = "noopener noreferrer";
    social.appendChild(tree);
    const admin = el("a", "", "Admin");
    admin.href = "admin.html";
    social.appendChild(admin);
    links.appendChild(social);
    inner.appendChild(links);

    if (bottom) {
      bottom.appendChild(el("p", "", "© " + new Date().getFullYear() + " SkyLabs Digital · Dibangun oleh Muhammad Rizky Akbar (@SkypeG)."));
      bottom.appendChild(el("p", "", "Dibuat dengan perhatian pada kecepatan, kode rapi, dan privasi."));
    }
  }

  function renderStats(targetId, stats) {
    const target = clear(targetId);
    if (!target || !Array.isArray(stats)) return;
    stats.forEach(function (stat) {
      const item = el("div", "stat-item");
      item.appendChild(el("strong", "", stat.value));
      item.appendChild(el("span", "", stat.label));
      target.appendChild(item);
    });
  }

  function renderServices(targetId, services) {
    const target = clear(targetId);
    if (!target || !Array.isArray(services)) return;
    services.forEach(function (service, index) {
      const card = el("div", "service-card reveal");
      card.appendChild(el("span", "service-icon", service.icon || "◇"));
      card.appendChild(el("h3", "", service.title));
      card.appendChild(el("p", "", service.text));
      card.appendChild(el("span", "service-number", String(index + 1).padStart(2, "0")));
      target.appendChild(card);
    });
  }

  function renderProjects(targetId, projects) {
    const target = clear(targetId);
    const items = Array.isArray(projects) && projects.length ? projects : (defaults[lang] && defaults[lang].projects) || [];
    if (!target || !items.length) return;
    items.forEach(function (project) {
      const card = el("article", "project-card reveal");
      if (project.badge) card.appendChild(el("span", "project-badge", project.badge));
      card.appendChild(el("h3", "", project.title));
      card.appendChild(el("p", "", project.description));

      if (Array.isArray(project.stack) && project.stack.length) {
        const tags = el("div", "project-tags");
        project.stack.forEach(function (tech) {
          tags.appendChild(el("span", "project-tag", tech));
        });
        card.appendChild(tags);
      }

      if (project.url) {
        const isExternal = /^https?:/i.test(project.url);
        const link = el("a", "text-link project-link", lookup(isExternal ? "Lihat Repositori" : "Beranda") + " ");
        link.appendChild(el("span", "", "→"));
        link.href = safeUrl(project.url);
        if (isExternal) {
          link.target = "_blank";
          link.rel = "noopener noreferrer";
        }
        card.appendChild(link);
      }
      target.appendChild(card);
    });
  }

  function renderProcess(targetId, steps) {
    const target = clear(targetId);
    if (!target || !Array.isArray(steps)) return;
    steps.forEach(function (step) {
      const item = el("div", "process-item reveal");
      item.appendChild(el("span", "process-step", step.step));
      const body = el("div");
      body.appendChild(el("h3", "", step.title));
      body.appendChild(el("p", "", step.text));
      item.appendChild(body);
      target.appendChild(item);
    });
  }

  function packageCard(pkg) {
    const card = el("article", "package-card reveal" + (pkg.featured ? " featured" : ""));
    if (pkg.featured) card.appendChild(el("span", "package-badge", lookup("Paling dipilih")));
    card.appendChild(el("span", "package-icon", pkg.icon || "◇"));
    card.appendChild(el("h3", "", pkg.name));
    card.appendChild(el("p", "package-tagline", pkg.tagline));

    const price = el("div", "package-price");
    price.appendChild(el("strong", "", pkg.price));
    price.appendChild(el("span", "", pkg.period));
    card.appendChild(price);

    const features = el("ul", "package-features");
    if (Array.isArray(pkg.features)) {
      pkg.features.forEach(function (feature) {
        const li = el("li");
        li.appendChild(el("span", "check", "✓"));
        li.appendChild(document.createTextNode(feature));
        features.appendChild(li);
      });
    }
    card.appendChild(features);
    const cta = el("a", "btn " + (pkg.featured ? "btn-primary" : "btn-outline") + " btn-block", lookup("Konsultasi Paket"));
    cta.href = "contact.html";
    card.appendChild(cta);
    return card;
  }

  function renderPackages(targetId, packages) {
    const target = clear(targetId);
    if (!target || !Array.isArray(packages)) return;
    packages.forEach(function (pkg) { target.appendChild(packageCard(pkg)); });
  }

  function testimonialCard(item) {
    const card = el("article", "testimonial-card reveal");
    const stars = el("div", "stars");
    const rating = Math.max(0, Math.min(5, Number(item.rating) || 0));
    for (let i = 0; i < 5; i += 1) stars.appendChild(el("span", i < rating ? "on" : "", "★"));
    card.appendChild(stars);
    card.appendChild(el("p", "quote", "“" + (item.quote || "") + "”"));

    const author = el("div", "testimonial-author");
    author.appendChild(el("span", "avatar", item.initials || "RA"));
    const who = el("div");
    who.appendChild(el("strong", "", item.name));
    who.appendChild(el("span", "", item.role));
    author.appendChild(who);
    card.appendChild(author);
    return card;
  }

  function renderTestimonials(targetId, items) {
    const target = clear(targetId);
    if (!target || !Array.isArray(items)) return;
    items.forEach(function (item) { target.appendChild(testimonialCard(item)); });
  }

  function renderTimeline(targetId, items) {
    const target = clear(targetId);
    if (!target || !Array.isArray(items)) return;
    items.forEach(function (item) {
      const row = el("div", "timeline-item");
      if (item.period) row.appendChild(el("span", "timeline-period", item.period));
      if (item.title) row.appendChild(el("h3", "", item.title));
      if (item.org) row.appendChild(el("p", "timeline-org", item.org));
      if (item.description) row.appendChild(el("p", "timeline-text", item.description));
      target.appendChild(row);
    });
  }

  function renderHighlights() {
    const list = clear("highlightList");
    if (!list || !Array.isArray(content.profile.highlights)) return;
    content.profile.highlights.forEach(function (item) {
      const li = document.createElement("li");
      li.appendChild(el("span", "highlight-icon", item.icon || "◇"));
      const body = document.createElement("div");
      body.appendChild(el("strong", "", item.title || ""));
      body.appendChild(el("p", "", item.text || ""));
      li.appendChild(body);
      list.appendChild(li);
    });
  }

  function renderAbout() {
    const p = content.profile || {};
    fill("aboutEyebrow", p.aboutEyebrow);
    fill("aboutTitle", p.aboutTitle);
    fill("highlightsEyebrow", p.highlightsEyebrow);
    fill("skillsEyebrow", p.skillsEyebrow);
    fill("skillsTitle", p.skillsTitle);
    fill("journeyEyebrow", p.journeyEyebrow);
    fill("journeyTitle", p.journeyTitle);
    fill("experienceTitle", p.experienceTitle);
    fill("educationTitle", p.educationTitle);
    fill("projectsEyebrow", p.projectsEyebrow);
    fill("projectsTitle", p.projectsTitle);
    fill("principlesEyebrow", p.principlesEyebrow);
    fill("principlesTitle", p.principlesTitle);
    fill("ctaEyebrow", p.ctaEyebrow);
    fill("ctaTitle", p.ctaTitle);
    fill("ctaText", p.ctaText);
    fill("ctaPrimary", p.ctaPrimary);
    fill("ctaGithub", p.ctaGithub);
    fill("ctaLinktree", p.ctaLinktree);
    const skillsLink = document.getElementById("skillsLink");
    if (skillsLink) {
      skillsLink.textContent = "";
      skillsLink.append(document.createTextNode(p.skillsLink || "Lihat layanan"));
      skillsLink.append(document.createTextNode(" "));
      const arrow = el("span", "", "→");
      arrow.setAttribute("aria-hidden", "true");
      skillsLink.appendChild(arrow);
    }
    const aboutGithub = document.getElementById("aboutGithub");
    if (aboutGithub) {
      aboutGithub.textContent = "";
      aboutGithub.append(document.createTextNode(p.projectsLink || "Lihat GitHub"));
      aboutGithub.append(document.createTextNode(" "));
      const arrow = el("span", "", "→");
      arrow.setAttribute("aria-hidden", "true");
      aboutGithub.appendChild(arrow);
    }
    const paragraphs = clear("aboutParagraphs");
    if (paragraphs && Array.isArray(p.about)) {
      p.about.forEach(function (text) { paragraphs.appendChild(el("p", "", text)); });
    }
    renderHighlights();
    const skills = clear("aboutSkills");
    if (skills && Array.isArray(p.skills)) {
      p.skills.forEach(function (skill) {
        const name = skillName(skill);
        if (!name) return;
        const chip = el("span", "skill-chip");
        const logoUrl = skillIconUrl(skill && skill.icon, name);
        if (logoUrl) {
          const logo = el("img", "skill-logo");
          logo.src = logoUrl;
          logo.alt = "";
          logo.loading = "lazy";
          logo.setAttribute("aria-hidden", "true");
          logo.addEventListener("error", function () { logo.remove(); });
          chip.appendChild(logo);
        }
        chip.appendChild(el("span", "skill-name", name));
        skills.appendChild(chip);
      });
    }
    renderTimeline("aboutExperience", p.experience);
    renderTimeline("aboutEducation", p.education);
    const principles = clear("aboutPrinciples");
    if (principles && Array.isArray(p.principles)) {
      p.principles.forEach(function (item, index) {
        const card = el("div", "principle-card reveal");
        card.appendChild(el("span", "principle-number", String(index + 1).padStart(2, "0")));
        card.appendChild(el("h3", "", item.title));
        card.appendChild(el("p", "", item.text));
        principles.appendChild(card);
      });
    }
    renderStats("aboutStats", p.stats);
  }

  function renderContact() {
    const githubUrl = safeUrl((content.links && content.links.github) || "https://github.com/SkypeG");
    const emailValue = (content.links && content.links.email) || "rizkyakbarrajin.belajarjaya@gmail.com";

    const discord = document.getElementById("discordBtn");
    if (discord) {
      discord.href = safeUrl(content.links && content.links.discord);
      discord.target = "_blank";
      discord.rel = "noopener noreferrer";
    }
    const tree = document.getElementById("linktreeBtn");
    if (tree) {
      tree.href = safeUrl(content.links && content.links.linktree);
      tree.target = "_blank";
      tree.rel = "noopener noreferrer";
    }
    const github = document.getElementById("githubBtn");
    if (github) {
      github.href = githubUrl;
      github.target = "_blank";
      github.rel = "noopener noreferrer";
    }
    const emailBtn = document.getElementById("emailBtn");
    if (emailBtn) emailBtn.href = safeMailto(emailValue);
    fill("contactEmailLabel", emailValue);

    const aboutGithub = document.getElementById("aboutGithub");
    if (aboutGithub) aboutGithub.href = githubUrl;
    const homeGithubLink = document.getElementById("homeGithubLink");
    if (homeGithubLink) homeGithubLink.href = githubUrl;

    const socialMap = {
      github: githubUrl,
      discord: safeUrl(content.links && content.links.discord),
      linktree: safeUrl(content.links && content.links.linktree),
      email: safeMailto(emailValue)
    };
    document.querySelectorAll("[data-social]").forEach(function (node) {
      const key = node.getAttribute("data-social");
      const href = socialMap[key];
      if (!href || href === "#") {
        node.setAttribute("aria-disabled", "true");
        return;
      }
      node.href = href;
      if (key === "email") {
        node.removeAttribute("target");
        node.removeAttribute("rel");
      } else {
        node.target = "_blank";
        node.rel = "noopener noreferrer";
      }
    });
  }

  function renderIdentitas() {
    const p = content.profile || {};
    const displayFullName = (p.fullName || p.owner) || "Muhammad Rizky Akbar";
    const displayOwner = p.owner || "Rizky Akbar";
    fill("profileOwner", displayFullName);
    fill("profileRole", p.role);
    fill("profileLocation", p.location);
    fill("profileFinePrint", p.finePrint);
    fill("portfolioName", displayFullName);
    fill("portfolioHandle", p.handle || "@SkypeG");
    fill("portfolioRole", p.role);
    fill("portfolioTagline", p.tagline);
    fill("portfolioLocation", p.location);
    fill("portfolioFocus", p.focus);
    fill("heroEyebrow", p.heroEyebrow);
    fill("metaLocationLabel", p.metaLocation);
    fill("metaFocusLabel", p.metaFocus);
    const heroCta = document.getElementById("heroCta");
    if (heroCta) { heroCta.textContent = ""; heroCta.append(document.createTextNode(p.heroCta || "Hubungi Saya")); heroCta.append(document.createTextNode(" ")); const a = el("span", "", "→"); a.setAttribute("aria-hidden", "true"); heroCta.appendChild(a); }
    fill("heroWork", p.heroWork);
    fill("printCv", p.heroCv);
    fill("profileCta", p.heroCta);
    const photo = document.getElementById("profilePhoto");
    const initials = document.getElementById("profileInitials");
    if (photo && initials) {
      const photoUrl = p.photo ? safeUrl(p.photo) : "";
      if (photoUrl && photoUrl !== "#") {
        photo.addEventListener("load", function () {
          photo.hidden = false;
          initials.hidden = true;
        });
        photo.addEventListener("error", function () {
          photo.hidden = true;
          photo.removeAttribute("src");
          initials.hidden = false;
        });
        photo.src = photoUrl;
        photo.alt = displayFullName;
      } else {
        photo.hidden = true;
        photo.removeAttribute("src");
        initials.hidden = false;
      }
    }
    fill("heroTagline", content.profile.tagline);
    fill("heroIntro", content.profile.intro);
    fill("ownerName", displayOwner);
    fill("packageNoteOwner", displayOwner);
    fill("contactOwner", displayOwner);
  }

  function renderEverything() {
    renderHeader();
    renderFooter();
    applyUiTranslations();
    renderIdentitas();
    renderStats("heroStats", content.profile && content.profile.stats);
    renderServices("homeServices", content.services);
    renderServices("servicesGrid", content.services);
    renderProjects("homeProjects", content.projects);
    renderProjects("aboutProjects", content.projects);
    renderProcess("homeProcess", content.process);
    renderProcess("processSteps", content.process);
    renderPackages("homePackages", (content.packages || []).slice(0, 3));
    renderPackages("packageGrid", content.packages);
    renderTestimonials("homeTestimonials", (content.testimonials || []).slice(0, 3));
    renderTestimonials("testimonialGrid", content.testimonials);
    renderAbout();
    renderContact();
    observeReveals();
  }

  let observer = null;

  function observeReveals() {
    const items = document.querySelectorAll(".reveal:not(.observed)");
    if (!items.length) return;
    if (!("IntersectionObserver" in window)) {
      items.forEach(function (item) { item.classList.add("visible"); });
      return;
    }
    if (!observer) {
      observer = new IntersectionObserver(function (entries) {
        entries.forEach(function (entry) {
          if (entry.isIntersecting) {
            entry.target.classList.add("visible");
            observer.unobserve(entry.target);
          }
        });
      }, { threshold: 0.1 });
    }
    items.forEach(function (item) {
      const siblings = item.parentElement ? Array.prototype.filter.call(item.parentElement.children, function (node) {
        return node.classList && node.classList.contains("reveal");
      }) : [];
      const position = siblings.indexOf(item);
      item.style.setProperty("--reveal-delay", Math.min(Math.max(position, 0), 5) * 70 + "ms");
      item.classList.add("observed");
      observer.observe(item);
    });

    window.setTimeout(function () {
      if (!document.querySelector(".reveal.visible")) {
        document.querySelectorAll(".reveal").forEach(function (item) {
          item.classList.add("visible");
        });
      }
    }, 2200);
  }

  function initScroll() {
    const header = document.getElementById("siteHeader");
    const toTop = document.getElementById("toTop");
    const progress = document.createElement("div");
    progress.className = "scroll-progress";
    progress.setAttribute("aria-hidden", "true");
    document.body.appendChild(progress);

    function onScroll() {
      const scrolled = window.scrollY > 12;
      if (header) header.classList.toggle("scrolled", scrolled);
      if (toTop) toTop.classList.toggle("visible", window.scrollY > 400);
      const max = document.documentElement.scrollHeight - window.innerHeight;
      const ratio = max > 0 ? window.scrollY / max : 0;
      progress.style.transform = "scaleX(" + Math.min(1, Math.max(0, ratio)) + ")";
    }
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    onScroll();
    if (toTop) {
      toTop.addEventListener("click", function () {
        window.scrollTo({ top: 0, behavior: "smooth" });
      });
    }
  }

  async function loadData() {
    try {
      const response = await fetch("/api/data", { headers: { Accept: "application/json" } });
      if (response.ok) {
        const remote = await response.json();
        if (remote && remote.id && remote.en) {
          data = mergeData(remote);
          content = data[lang] || data.id;
        }
      }
    } catch (error) {
      data = defaults;
      content = defaults[lang] || defaults.id;
    }
  }

  document.addEventListener("DOMContentLoaded", async function () {
    document.documentElement.lang = lang;
    await loadData();
    renderEverything();
    initScroll();
    const printButton = document.getElementById("printCv");
    if (printButton) {
      printButton.addEventListener("click", function () { window.print(); });
    }
  });
})();
