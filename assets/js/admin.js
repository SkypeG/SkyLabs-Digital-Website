(function () {
  const defaults = window.SkyLabsData;
  const urlLang = new URLSearchParams(window.location.search).get("lang");
  let lang = urlLang === "id" || urlLang === "en" ? urlLang : (localStorage.getItem("skylabs_lang") || "id");
  let data = defaults;
  let csrf = null;
  let packageIndex = -1;
  let testimonialIndex = -1;
  let countdown = null;

  function $(selector) { return document.querySelector(selector); }
  function $$(selector) { return Array.prototype.slice.call(document.querySelectorAll(selector)); }
  function locale(name) { return data[name] || defaults[name]; }

  function show(view) {
    $("#loginView").hidden = view !== "login";
    $("#adminApp").hidden = view !== "app";
    $("#lockedView").hidden = view !== "locked";
  }

  function alertBox(selector, message, type) {
    const box = $(selector);
    box.textContent = message || "";
    box.className = "admin-alert" + (type ? " " + type : "");
  }

  async function api(path, options) {
    const response = await fetch(path, Object.assign({ headers: {} }, options || {}));
    let body = null;
    try { body = await response.json(); } catch (error) { body = null; }
    if (!response.ok) {
      const error = new Error((body && body.error) || "request_failed");
      error.detail = body;
      throw error;
    }
    return body;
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

  function normalizeSkill(skill) {
    if (typeof skill === "string") return { name: skill, icon: "" };
    return { name: (skill && skill.name) || "", icon: (skill && skill.icon) || "" };
  }

  function normalizeCvItem(item) {
    return {
      period: (item && item.period) || "",
      title: (item && item.title) || "",
      org: (item && item.org) || "",
      description: (item && item.description) || ""
    };
  }

  function normalizeHighlight(item) {
    return {
      icon: (item && item.icon) || "◇",
      title: (item && item.title) || "",
      text: (item && item.text) || ""
    };
  }

  function normalizePrinciple(item) {
    return {
      title: (item && item.title) || "",
      text: (item && item.text) || ""
    };
  }

  function normalizeStat(item) {
    return { value: (item && item.value) || "", label: (item && item.label) || "" };
  }

  function ensureProfileCollections() {
    ["id", "en"].forEach(function (name) {
      const profile = locale(name).profile;
      profile.skills = (Array.isArray(profile.skills) ? profile.skills : []).map(normalizeSkill);
      ["education", "experience"].forEach(function (kind) {
        profile[kind] = (Array.isArray(profile[kind]) ? profile[kind] : []).map(normalizeCvItem);
      });
      profile.highlights = (Array.isArray(profile.highlights) ? profile.highlights : []).map(normalizeHighlight);
      profile.principles = (Array.isArray(profile.principles) ? profile.principles : []).map(normalizePrinciple);
      profile.stats = (Array.isArray(profile.stats) ? profile.stats : []).map(normalizeStat);
      profile.about = Array.isArray(profile.about) ? profile.about : [];
    });
  }

  function applyAdminTranslations() {
    document.documentElement.lang = lang;
    $("#adminLangActive").textContent = lang === "id" ? "IND" : "ING";
    $("#adminLangOther").textContent = lang === "id" ? "ING" : "IND";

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
      if (!node.closest("[data-no-i18n]")) node.setAttribute("aria-label", lookup(node.getAttribute("aria-label")));
    });
  }

  function button(label, className, title, handler) {
    const node = document.createElement("button");
    node.type = "button";
    node.className = className;
    node.textContent = label;
    node.title = title;
    node.setAttribute("aria-label", title);
    node.addEventListener("click", handler);
    return node;
  }

  function swap(index, delta, kind) {
    const target = index + delta;
    if (target < 0 || target >= locale("id")[kind].length) return;
    ["id", "en"].forEach(function (name) {
      const list = locale(name)[kind];
      const item = list[index];
      list[index] = list[target];
      list[target] = item;
    });
  }

  function renderPackages() {
    const list = $("#packageList");
    list.innerHTML = "";
    const idPackages = locale("id").packages;
    if (!idPackages.length) {
      const empty = document.createElement("div");
      empty.className = "admin-empty";
      empty.textContent = "Belum ada paket. Tambahkan paket pertama Anda.";
      list.appendChild(empty);
      return;
    }

    idPackages.forEach(function (pkg, index) {
      const enPkg = locale("en").packages[index] || {};
      const row = document.createElement("div");
      row.className = "admin-item";
      const main = document.createElement("div");
      main.className = "admin-item-main";
      const title = document.createElement("strong");
      title.textContent = pkg.name + " / " + (enPkg.name || pkg.name) + (pkg.featured ? " · paling dipilih" : "");
      const detail = document.createElement("span");
      detail.textContent = pkg.price + " · " + (pkg.features || []).length + " fitur";
      main.appendChild(title);
      main.appendChild(detail);
      row.appendChild(main);

      const actions = document.createElement("div");
      actions.className = "admin-item-actions";
      actions.appendChild(button("↑", "icon-btn", "Naikkan paket", function () { swap(index, -1, "packages"); renderPackages(); }));
      actions.appendChild(button("↓", "icon-btn", "Turunkan paket", function () { swap(index, 1, "packages"); renderPackages(); }));
      actions.appendChild(button("✎", "icon-btn", "Ubah paket", function () { openPackageEditor(index); }));
      actions.appendChild(button("×", "icon-btn danger", "Hapus paket", function () {
        if (window.confirm("Hapus paket " + pkg.name + "?")) {
          locale("id").packages.splice(index, 1);
          locale("en").packages.splice(index, 1);
          renderPackages();
        }
      }));
      row.appendChild(actions);
      list.appendChild(row);
    });
  }

  function renderTestimonials() {
    const list = $("#testimonialList");
    list.innerHTML = "";
    const idItems = locale("id").testimonials;
    if (!idItems.length) {
      const empty = document.createElement("div");
      empty.className = "admin-empty";
      empty.textContent = "Belum ada testimoni. Tambahkan testimoni pertama Anda.";
      list.appendChild(empty);
      return;
    }

    idItems.forEach(function (item, index) {
      const enItem = locale("en").testimonials[index] || {};
      const row = document.createElement("div");
      row.className = "admin-item";
      const main = document.createElement("div");
      main.className = "admin-item-main";
      const title = document.createElement("strong");
      title.textContent = item.name + " / " + (enItem.name || item.name) + " · " + item.rating + " bintang";
      const detail = document.createElement("span");
      detail.textContent = item.quote;
      main.appendChild(title);
      main.appendChild(detail);
      row.appendChild(main);

      const actions = document.createElement("div");
      actions.className = "admin-item-actions";
      actions.appendChild(button("↑", "icon-btn", "Naikkan testimoni", function () { swap(index, -1, "testimonials"); renderTestimonials(); }));
      actions.appendChild(button("↓", "icon-btn", "Turunkan testimoni", function () { swap(index, 1, "testimonials"); renderTestimonials(); }));
      actions.appendChild(button("✎", "icon-btn", "Ubah testimoni", function () { openTestimonialEditor(index); }));
      actions.appendChild(button("×", "icon-btn danger", "Hapus testimoni", function () {
        if (window.confirm("Hapus testimoni dari " + item.name + "?")) {
          locale("id").testimonials.splice(index, 1);
          locale("en").testimonials.splice(index, 1);
          renderTestimonials();
        }
      }));
      row.appendChild(actions);
      list.appendChild(row);
    });
  }

  function fillProfile() {
    $$("[data-profile-id]").forEach(function (field) { field.value = locale("id").profile[field.dataset.profileId] || ""; });
    $$("[data-profile-en]").forEach(function (field) { field.value = locale("en").profile[field.dataset.profileEn] || ""; });
    $$("[data-profile-list-id]").forEach(function (field) {
      const key = field.dataset.profileListId;
      field.value = (locale("id").profile[key] || []).join("\n");
    });
    $$("[data-profile-list-en]").forEach(function (field) {
      const key = field.dataset.profileListEn;
      field.value = (locale("en").profile[key] || []).join("\n");
    });
    $$("[data-link]").forEach(function (field) { field.value = locale("id").links[field.dataset.link] || ""; });
    const photo = locale("id").profile.photo || "";
    $("#photoUrl").value = photo;
    updatePhotoPreview(photo);
  }

  function collectProfile() {
    $$("[data-profile-id]").forEach(function (field) { locale("id").profile[field.dataset.profileId] = field.value; });
    $$("[data-profile-en]").forEach(function (field) { locale("en").profile[field.dataset.profileEn] = field.value; });
    $$("[data-profile-list-id]").forEach(function (field) {
      const key = field.dataset.profileListId;
      locale("id").profile[key] = field.value.split("\n").map(function (line) { return line.trim(); }).filter(Boolean);
    });
    $$("[data-profile-list-en]").forEach(function (field) {
      const key = field.dataset.profileListEn;
      locale("en").profile[key] = field.value.split("\n").map(function (line) { return line.trim(); }).filter(Boolean);
    });
    $$("[data-link]").forEach(function (field) {
      locale("id").links[field.dataset.link] = field.value;
      locale("en").links[field.dataset.link] = field.value;
    });
    const photo = ($("#photoUrl").value || "").trim();
    locale("id").profile.photo = photo;
    locale("en").profile.photo = photo;
  }

  function updatePhotoPreview(value) {
    const image = $("#photoPreviewImg");
    const initials = $("#photoPreviewInitials");
    if (!image || !initials) return;
    const url = String(value || "").trim();
    if (!url) {
      image.hidden = true;
      image.removeAttribute("src");
      initials.hidden = false;
      return;
    }
    image.onload = function () { image.hidden = false; initials.hidden = true; };
    image.onerror = function () {
      image.hidden = true;
      image.removeAttribute("src");
      initials.hidden = false;
    };
    image.src = url;
  }

  function setSkill(index, key, value) {
    ["id", "en"].forEach(function (name) {
      const list = locale(name).profile.skills;
      if (list[index]) list[index][key] = value;
    });
  }

  function setHighlight(index, field, value) {
    const item = locale("id").profile.highlights[index];
    if (!item) return;
    item[field] = value;
    if (field === "icon" && locale("en").profile.highlights[index]) locale("en").profile.highlights[index].icon = value;
  }

  function renderHighlightList() {
    const list = $("#highlightList");
    if (!list) return;
    list.innerHTML = "";
    const items = locale("id").profile.highlights || [];
    if (!items.length) { list.appendChild(Object.assign(document.createElement("div"), { className: "admin-empty", textContent: "Belum ada item Sekilas." })); return; }
    items.forEach(function (item, index) {
      const row = document.createElement("div");
      row.className = "admin-item cv-edit-row";
      const main = document.createElement("div");
      main.className = "admin-item-main cv-edit-fields";
      [["icon", "Ikon"], ["title", "Judul"]].forEach(function (pair) {
        const input = document.createElement("input");
        input.type = "text";
        input.placeholder = pair[1];
        input.value = item[pair[0]] || "";
        input.addEventListener("input", function () { setHighlight(index, pair[0], pair[0] === "icon" ? input.value.trim() : input.value); });
        main.appendChild(input);
      });
      const textArea = document.createElement("textarea");
      textArea.rows = 2;
      textArea.placeholder = "Deskripsi";
      textArea.value = item.text || "";
      textArea.addEventListener("input", function () { setHighlight(index, "text", textArea.value); });
      main.appendChild(textArea);
      row.appendChild(main);
      const actions = document.createElement("div");
      actions.className = "admin-item-actions";
      actions.appendChild(button("×", "icon-btn danger", "Hapus", function () { ["id", "en"].forEach(function (name) { locale(name).profile.highlights.splice(index, 1); }); renderHighlightList(); }));
      row.appendChild(actions);
      list.appendChild(row);
    });
  }

  function addHighlight() {
    ["id", "en"].forEach(function (name) { locale(name).profile.highlights.push({ icon: "◇", title: "", text: "" }); });
    renderHighlightList();
  }

  function setPrinciple(index, field, value) {
    const item = locale("id").profile.principles[index];
    if (item) item[field] = value;
  }

  function renderPrincipleList() {
    const list = $("#principleList");
    if (!list) return;
    list.innerHTML = "";
    const items = locale("id").profile.principles || [];
    if (!items.length) { list.appendChild(Object.assign(document.createElement("div"), { className: "admin-empty", textContent: "Belum ada prinsip." })); return; }
    items.forEach(function (item, index) {
      const row = document.createElement("div");
      row.className = "admin-item cv-edit-row";
      const main = document.createElement("div");
      main.className = "admin-item-main cv-edit-fields";
      const titleInput = document.createElement("input");
      titleInput.type = "text";
      titleInput.placeholder = "Judul";
      titleInput.value = item.title || "";
      titleInput.addEventListener("input", function () { setPrinciple(index, "title", titleInput.value); });
      const textArea = document.createElement("textarea");
      textArea.rows = 2;
      textArea.placeholder = "Deskripsi";
      textArea.value = item.text || "";
      textArea.addEventListener("input", function () { setPrinciple(index, "text", textArea.value); });
      main.appendChild(titleInput); main.appendChild(textArea);
      row.appendChild(main);
      const actions = document.createElement("div");
      actions.className = "admin-item-actions";
      actions.appendChild(button("×", "icon-btn danger", "Hapus", function () { ["id", "en"].forEach(function (name) { locale(name).profile.principles.splice(index, 1); }); renderPrincipleList(); }));
      row.appendChild(actions);
      list.appendChild(row);
    });
  }

  function addPrinciple() {
    ["id", "en"].forEach(function (name) { locale(name).profile.principles.push({ title: "", text: "" }); });
    renderPrincipleList();
  }

  function setStat(index, field, value) {
    const item = locale("id").profile.stats[index];
    if (item) item[field] = value;
  }

  function renderStatList() {
    const list = $("#statList");
    if (!list) return;
    list.innerHTML = "";
    const items = locale("id").profile.stats || [];
    if (!items.length) { list.appendChild(Object.assign(document.createElement("div"), { className: "admin-empty", textContent: "Belum ada statistik." })); return; }
    items.forEach(function (item, index) {
      const row = document.createElement("div");
      row.className = "admin-item cv-edit-row";
      const main = document.createElement("div");
      main.className = "admin-item-main cv-edit-fields skill-edit-fields";
      const valueInput = document.createElement("input");
      valueInput.type = "text";
      valueInput.placeholder = "Nilai (contoh: 3+)";
      valueInput.value = item.value || "";
      valueInput.addEventListener("input", function () { setStat(index, "value", valueInput.value); });
      const labelInput = document.createElement("input");
      labelInput.type = "text";
      labelInput.placeholder = "Label (contoh: Proyek)";
      labelInput.value = item.label || "";
      labelInput.addEventListener("input", function () { setStat(index, "label", labelInput.value); });
      main.appendChild(valueInput); main.appendChild(labelInput);
      row.appendChild(main);
      const actions = document.createElement("div");
      actions.className = "admin-item-actions";
      actions.appendChild(button("×", "icon-btn danger", "Hapus", function () { ["id", "en"].forEach(function (name) { locale(name).profile.stats.splice(index, 1); }); renderStatList(); }));
      row.appendChild(actions);
      list.appendChild(row);
    });
  }

  function addStat() {
    ["id", "en"].forEach(function (name) { locale(name).profile.stats.push({ value: "", label: "" }); });
    renderStatList();
  }

  function renderSkillList() {
    const list = $("#skillList");
    if (!list) return;
    list.innerHTML = "";
    const skills = locale("id").profile.skills || [];
    if (!skills.length) {
      const empty = document.createElement("div");
      empty.className = "admin-empty";
      empty.textContent = "Belum ada keahlian. Tambahkan keahlian pertama Anda.";
      list.appendChild(empty);
      return;
    }

    skills.forEach(function (skill, index) {
      const row = document.createElement("div");
      row.className = "admin-item skill-edit-row";
      const main = document.createElement("div");
      main.className = "admin-item-main cv-edit-fields skill-edit-fields";

      const nameInput = document.createElement("input");
      nameInput.type = "text";
      nameInput.value = skill.name || "";
      nameInput.placeholder = "Nama keahlian (contoh: Arduino)";
      nameInput.addEventListener("input", function () { setSkill(index, "name", nameInput.value); });

      const iconInput = document.createElement("input");
      iconInput.type = "text";
      iconInput.value = skill.icon || "";
      iconInput.placeholder = "Ikon: arduino / URL logo";
      iconInput.addEventListener("input", function () { setSkill(index, "icon", iconInput.value.trim()); });

      main.appendChild(nameInput);
      main.appendChild(iconInput);
      row.appendChild(main);

      const actions = document.createElement("div");
      actions.className = "admin-item-actions";
      actions.appendChild(button("×", "icon-btn danger", "Hapus keahlian", function () {
        ["id", "en"].forEach(function (name) { locale(name).profile.skills.splice(index, 1); });
        renderSkillList();
      }));
      row.appendChild(actions);
      list.appendChild(row);
    });
  }

  function addSkill() {
    ["id", "en"].forEach(function (name) {
      locale(name).profile.skills.push({ name: "", icon: "" });
    });
    renderSkillList();
  }

  function setCvItem(kind, index, field, value) {
    const list = locale("id").profile[kind];
    if (list[index]) list[index][field] = value;
  }

  function renderCvList(kind) {
    const list = $("#" + kind + "List");
    if (!list) return;
    list.innerHTML = "";
    const items = locale("id").profile[kind] || [];
    if (!items.length) {
      const empty = document.createElement("div");
      empty.className = "admin-empty";
      empty.textContent = kind === "education" ? "Belum ada riwayat pendidikan." : "Belum ada pengalaman atau organisasi.";
      list.appendChild(empty);
      return;
    }

    items.forEach(function (item, index) {
      const row = document.createElement("div");
      row.className = "admin-item cv-edit-row";
      const main = document.createElement("div");
      main.className = "admin-item-main cv-edit-fields";

      [["period", "Periode (2024 — Sekarang)"], ["title", "Jabatan / gelar"], ["org", "Organisasi / sekolah"]].forEach(function (pair) {
        const input = document.createElement("input");
        input.type = "text";
        input.value = item[pair[0]] || "";
        input.placeholder = pair[1];
        input.addEventListener("input", function () { setCvItem(kind, index, pair[0], input.value); });
        main.appendChild(input);
      });

      const description = document.createElement("textarea");
      description.rows = 2;
      description.value = item.description || "";
      description.placeholder = "Deskripsi singkat";
      description.addEventListener("input", function () { setCvItem(kind, index, "description", description.value); });
      main.appendChild(description);

      row.appendChild(main);

      const actions = document.createElement("div");
      actions.className = "admin-item-actions";
      actions.appendChild(button("×", "icon-btn danger", "Hapus", function () {
        ["id", "en"].forEach(function (name) { locale(name).profile[kind].splice(index, 1); });
        renderCvList(kind);
      }));
      row.appendChild(actions);
      list.appendChild(row);
    });
  }

  function addCvItem(kind) {
    ["id", "en"].forEach(function (name) {
      locale(name).profile[kind].push({ period: "", title: "", org: "", description: "" });
    });
    renderCvList(kind);
  }

  function prepareCvTranslations() {
    ["education", "experience"].forEach(function (kind) {
      const idItems = locale("id").profile[kind] || [];
      locale("en").profile[kind] = idItems.map(function () {
        return { period: "", title: "", org: "", description: "" };
      });
    });
    ["highlights", "principles"].forEach(function (kind) {
      const idItems = locale("id").profile[kind] || [];
      locale("en").profile[kind] = idItems.map(function (item) {
        return kind === "highlights" ? { icon: item.icon || "", title: "", text: "" } : { title: "", text: "" };
      });
    });
    locale("en").profile.stats = (locale("id").profile.stats || []).map(function () { return { value: "", label: "" }; });
    const aboutId = locale("id").profile.about || [];
    locale("en").profile.about = aboutId.map(function () { return ""; });
  }

  function readFileDataUrl(file) {
    return new Promise(function (resolve, reject) {
      const reader = new FileReader();
      reader.onload = function () { resolve(reader.result); };
      reader.onerror = function () { reject(new Error("file_read_failed")); };
      reader.readAsDataURL(file);
    });
  }

  async function uploadPhoto(file) {
    const status = $("#saveStatus");
    if (!file) return;
    if (!/^image\/(png|jpeg|webp)$/i.test(file.type)) {
      status.textContent = "Format foto harus PNG, JPG, atau WebP.";
      return;
    }
    if (file.size > 3 * 1024 * 1024) {
      status.textContent = "Ukuran foto maksimal 3 MB.";
      return;
    }
    if (!csrf) {
      status.textContent = "Sesi berakhir. Silakan masuk kembali.";
      return;
    }
    status.textContent = "Mengunggah foto...";
    try {
      const dataUrl = await readFileDataUrl(file);
      const result = await api("/api/upload", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-CSRF-Token": csrf },
        body: JSON.stringify({ dataUrl: dataUrl })
      });
      $("#photoUrl").value = result.url;
      updatePhotoPreview(result.url);
      status.textContent = "Foto berhasil diunggah. Simpan semua perubahan agar tampil di halaman publik.";
    } catch (error) {
      status.textContent = "Gagal mengunggah foto: " + error.message;
    }
  }

  function renderUiList() {
    const list = $("#uiList");
    list.innerHTML = "";
    const filter = ($("#uiSearch").value || "").toLowerCase().trim();
    const keys = Object.keys(defaults.ui.en);
    Object.keys(data.ui.id).forEach(function (key) { if (keys.indexOf(key) === -1) keys.push(key); });
    Object.keys(data.ui.en).forEach(function (key) { if (keys.indexOf(key) === -1) keys.push(key); });
    keys.sort();

    let shown = 0;
    keys.forEach(function (key) {
      const idValue = data.ui.id[key] || "";
      const enValue = data.ui.en[key] || "";
      if (filter && key.toLowerCase().indexOf(filter) === -1 && idValue.toLowerCase().indexOf(filter) === -1 && enValue.toLowerCase().indexOf(filter) === -1) return;
      shown += 1;
      const row = document.createElement("div");
      row.className = "admin-item";
      const main = document.createElement("div");
      main.className = "admin-item-main";
      const title = document.createElement("strong");
      title.textContent = key;
      main.appendChild(title);
      row.appendChild(main);

      const inputs = document.createElement("div");
      inputs.className = "admin-item-actions lang-inputs";
      const idInput = document.createElement("input");
      idInput.type = "text";
      idInput.value = idValue;
      idInput.placeholder = "Bahasa Indonesia";
      idInput.dataset.uiLang = "id";
      idInput.dataset.uiKey = key;
      const enInput = document.createElement("input");
      enInput.type = "text";
      enInput.value = enValue;
      enInput.placeholder = "English";
      enInput.dataset.uiLang = "en";
      enInput.dataset.uiKey = key;
      inputs.appendChild(idInput);
      inputs.appendChild(enInput);
      row.appendChild(inputs);
      list.appendChild(row);
    });

    if (!shown) {
      const empty = document.createElement("div");
      empty.className = "admin-empty";
      empty.textContent = "Tidak ada teks yang cocok.";
      list.appendChild(empty);
    }
  }

  function collectUi() {
    $$("[data-ui-key]").forEach(function (field) {
      const language = field.dataset.uiLang;
      const key = field.dataset.uiKey;
      if (!data.ui[language]) data.ui[language] = {};
      data.ui[language][key] = field.value;
    });
  }

  function autoFill(prefix) {
    const idFields = $$("[data-" + prefix + "-id]");
    idFields.forEach(function (idField) {
      const key = idField.getAttribute("data-" + prefix + "-id");
      const enField = document.querySelector("[data-" + prefix + "-en=\"" + key + "\"]");
      if (!enField) return;
      if (key === "features") {
        enField.value = idField.value.split("\n").map(function (line) { return autoTranslate(line); }).filter(Boolean).join("\n");
      } else {
        enField.value = autoTranslate(idField.value);
      }
    });
    $("#saveStatus").textContent = "Terjemahan otomatis diisi. Periksa kembali hasilnya sebelum menyimpan.";
  }

  function openPackageEditor(index) {
    packageIndex = index;
    const idPkg = index < 0
      ? { name: "", price: "", period: "sekali bayar", icon: "◇", tagline: "", features: [], featured: false }
      : locale("id").packages[index];
    const enPkg = index < 0
      ? { name: "", price: "", period: "", icon: "◇", tagline: "", features: [], featured: false }
      : (locale("en").packages[index] || {});

    $("#packageEditorTitle").textContent = index < 0 ? "Paket baru" : "Ubah paket";
    $$("[data-pkg-id]").forEach(function (field) {
      const key = field.dataset.pkgId;
      field.value = key === "features" ? (idPkg.features || []).join("\n") : (idPkg[key] || "");
    });
    $$("[data-pkg-en]").forEach(function (field) {
      const key = field.dataset.pkgEn;
      field.value = key === "features" ? (enPkg.features || []).join("\n") : (enPkg[key] || "");
    });
    $$("[data-pkg-icon]").forEach(function (field) { field.value = idPkg.icon || "◇"; });
    $$("[data-pkg-flag]").forEach(function (field) { field.checked = Boolean(idPkg.featured); });
    $("#packageEditor").classList.add("open");
    $("#packageEditor").scrollIntoView({ behavior: "smooth", block: "nearest" });
  }

  function savePackage() {
    const build = function (prefix) {
      const values = { features: [] };
      $$("[data-pkg-" + prefix + "]").forEach(function (field) {
        const key = field.dataset["pkg" + prefix.charAt(0).toUpperCase() + prefix.slice(1)];
        if (key === "features") {
          values.features = field.value.split("\n").map(function (line) { return line.trim(); }).filter(Boolean);
        } else {
          values[key] = field.value.trim();
        }
      });
      return values;
    };

    const idPkg = build("id");
    const enPkg = build("en");
    if (!idPkg.name) {
      $("#saveStatus").textContent = "Nama paket wajib diisi.";
      return;
    }
    const idCurrent = packageIndex >= 0 ? locale("id").packages[packageIndex] : null;
    const enCurrent = packageIndex >= 0 ? locale("en").packages[packageIndex] : null;
    const icon = ($("[data-pkg-icon]") || {}).value || "◇";
    const featured = Boolean(($("[data-pkg-flag]") || {}).checked);

    idPkg.id = idCurrent ? idCurrent.id : "pkg-" + Date.now().toString(36);
    enPkg.id = idPkg.id;
    [idPkg, enPkg].forEach(function (pkg) { pkg.icon = icon; pkg.featured = featured; });
    if (!enPkg.name) enPkg.name = autoTranslate(idPkg.name);

    if (packageIndex < 0) {
      locale("id").packages.push(idPkg);
      locale("en").packages.push(enPkg);
    } else {
      locale("id").packages[packageIndex] = idPkg;
      locale("en").packages[packageIndex] = enPkg;
    }

    $("#packageEditor").classList.remove("open");
    $("#saveStatus").textContent = "Paket diperbarui. Jangan lupa simpan semua perubahan.";
    renderPackages();
  }

  function openTestimonialEditor(index) {
    testimonialIndex = index;
    const idItem = index < 0 ? { name: "", role: "", initials: "", quote: "", rating: 5 } : locale("id").testimonials[index];
    const enItem = index < 0 ? { name: "", role: "", initials: "", quote: "", rating: 5 } : (locale("en").testimonials[index] || {});

    $("#testimonialEditorTitle").textContent = index < 0 ? "Testimoni baru" : "Ubah testimoni";
    $$("[data-testi-id]").forEach(function (field) { field.value = idItem[field.dataset.testiId] || ""; });
    $$("[data-testi-en]").forEach(function (field) { field.value = enItem[field.dataset.testiEn] || ""; });
    $$("[data-testi-common]").forEach(function (field) {
      field.value = idItem[field.dataset.testiCommon] !== undefined ? String(idItem[field.dataset.testiCommon]) : "";
    });
    $("#testimonialEditor").classList.add("open");
    $("#testimonialEditor").scrollIntoView({ behavior: "smooth", block: "nearest" });
  }

  function saveTestimonial() {
    const build = function (prefix) {
      const values = {};
      $$("[data-testi-" + prefix + "]").forEach(function (field) {
        const key = field.dataset["testi" + prefix.charAt(0).toUpperCase() + prefix.slice(1)];
        values[key] = field.value.trim();
      });
      return values;
    };

    const idItem = build("id");
    const enItem = build("en");
    if (!idItem.name || !idItem.quote) {
      $("#saveStatus").textContent = "Nama dan isi testimoni wajib diisi.";
      return;
    }
    const common = {};
    $$("[data-testi-common]").forEach(function (field) { common[field.dataset.testiCommon] = field.value.trim(); });
    const idCurrent = testimonialIndex >= 0 ? locale("id").testimonials[testimonialIndex] : null;
    const enCurrent = testimonialIndex >= 0 ? locale("en").testimonials[testimonialIndex] : null;

    [idItem, enItem].forEach(function (item) {
      item.initials = (common.initials || idItem.name.slice(0, 2)).toUpperCase().slice(0, 3);
      item.rating = Number(common.rating) || 5;
    });
    idItem.id = idCurrent ? idCurrent.id : "testi-" + Date.now().toString(36);
    enItem.id = idItem.id;
    if (!enItem.name) enItem.name = autoTranslate(idItem.name);
    if (!enItem.quote) enItem.quote = autoTranslate(idItem.quote);

    if (testimonialIndex < 0) {
      locale("id").testimonials.push(idItem);
      locale("en").testimonials.push(enItem);
    } else {
      locale("id").testimonials[testimonialIndex] = idItem;
      locale("en").testimonials[testimonialIndex] = enItem;
    }

    $("#testimonialEditor").classList.remove("open");
    $("#saveStatus").textContent = "Testimoni diperbarui. Jangan lupa simpan semua perubahan.";
    renderTestimonials();
  }

  async function enterApp() {
    show("app");
    try {
      data = mergeData(await api("/api/data"));
      ensureProfileCollections();
      fillProfile();
      renderPackages();
      renderTestimonials();
      renderSkillList();
      renderCvList("education");
      renderCvList("experience");
      renderHighlightList();
      renderPrincipleList();
      renderStatList();
      renderUiList();
      $("#saveStatus").textContent = "";
    } catch (error) {
      alertBox("#loginAlert", "Gagal memuat data: " + error.message, "error");
      show("login");
    }
  }

  function stopCountdown() {
    if (countdown) {
      window.clearInterval(countdown);
      countdown = null;
    }
  }

  function startCountdown(seconds) {
    stopCountdown();
    let remaining = Math.max(1, Number(seconds) || 1);
    const buttonNode = $("#loginButton");
    function tick() {
      buttonNode.textContent = "Coba lagi dalam " + remaining + " dtk";
      buttonNode.disabled = true;
      remaining -= 1;
      if (remaining < 0) {
        stopCountdown();
        buttonNode.disabled = false;
        buttonNode.textContent = "Masuk";
      }
    }
    tick();
    countdown = window.setInterval(tick, 1000);
  }

  async function onLogin(event) {
    event.preventDefault();
    const buttonNode = $("#loginButton");
    buttonNode.disabled = true;
    buttonNode.textContent = "Memeriksa...";
    alertBox("#loginAlert", "", "");

    try {
      const result = await api("/api/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password: $("#adminPassword").value })
      });
      csrf = result.csrf;
      $("#adminPassword").value = "";
      buttonNode.textContent = "Masuk";
      buttonNode.disabled = false;
      stopCountdown();
      await enterApp();
    } catch (error) {
      buttonNode.textContent = "Masuk";
      buttonNode.disabled = false;
      if (error.detail && error.detail.error === "locked") {
        alertBox("#loginAlert", "Terlalu banyak percobaan gagal. Akses dikunci sementara.", "error");
        startCountdown(error.detail.retryAfter);
      } else if (error.detail && error.detail.error === "invalid_password") {
        alertBox("#loginAlert", "Password salah. Sisa percobaan: " + error.detail.remaining + ".", "error");
      } else {
        alertBox("#loginAlert", "Tidak dapat masuk. Pastikan server admin berjalan.", "error");
      }
    }
  }

  async function saveAll() {
    const status = $("#saveStatus");
    if (!data || !csrf) {
      status.textContent = "Sesi berakhir. Silakan masuk kembali.";
      return;
    }
    collectProfile();
    prepareCvTranslations();
    collectUi();
    status.textContent = "Menyimpan...";
    try {
      await api("/api/data", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-CSRF-Token": csrf },
        body: JSON.stringify(data)
      });
      status.textContent = "Berhasil disimpan. Kedua versi bahasa langsung dipakai halaman publik.";
    } catch (error) {
      status.textContent = "Gagal menyimpan: " + error.message;
    }
  }

  async function logout() {
    try { await api("/api/logout", { method: "POST" }); } catch (error) {}
    csrf = null;
    packageIndex = -1;
    testimonialIndex = -1;
    $("#adminPassword").value = "";
    alertBox("#loginAlert", "", "");
    show("login");
  }

  function bindEvents() {
    $("#adminLangToggle").addEventListener("click", function () {
      localStorage.setItem("skylabs_lang", lang === "id" ? "en" : "id");
      window.location.reload();
    });
    $("#loginForm").addEventListener("submit", onLogin);
    $("#showPassword").addEventListener("change", function () {
      $("#adminPassword").type = this.checked ? "text" : "password";
    });
    $$(".admin-tab").forEach(function (tab) {
      tab.addEventListener("click", function () {
        $$(".admin-tab").forEach(function (item) { item.classList.remove("active"); });
        $$(".admin-panel").forEach(function (panel) { panel.classList.remove("active"); });
        tab.classList.add("active");
        $("#panel-" + tab.dataset.tab).classList.add("active");
      });
    });
    $("#addPackage").addEventListener("click", function () { openPackageEditor(-1); });
    $("#savePackage").addEventListener("click", savePackage);
    $("#autoPackage").addEventListener("click", function () { autoFill("pkg"); });
    $("#cancelPackage").addEventListener("click", function () { $("#packageEditor").classList.remove("open"); });
    $("#addTestimonial").addEventListener("click", function () { openTestimonialEditor(-1); });
    $("#saveTestimonial").addEventListener("click", saveTestimonial);
    $("#autoTestimonial").addEventListener("click", function () { autoFill("testi"); });
    $("#cancelTestimonial").addEventListener("click", function () { $("#testimonialEditor").classList.remove("open"); });
    $("#autoProfile").addEventListener("click", function () { autoFill("profile"); });
    $("#addSkill").addEventListener("click", addSkill);
    $("#addEducation").addEventListener("click", function () { addCvItem("education"); });
    $("#addExperience").addEventListener("click", function () { addCvItem("experience"); });
    const addHighlightBtn = $("#addHighlight"); if (addHighlightBtn) addHighlightBtn.addEventListener("click", addHighlight);
    const addPrincipleBtn = $("#addPrinciple"); if (addPrincipleBtn) addPrincipleBtn.addEventListener("click", addPrinciple);
    const addStatBtn = $("#addStat"); if (addStatBtn) addStatBtn.addEventListener("click", addStat);
    $("#photoFile").addEventListener("change", async function () {
      const file = this.files && this.files[0];
      this.value = "";
      await uploadPhoto(file);
    });
    $("#photoUrl").addEventListener("input", function () { updatePhotoPreview(this.value); });
    $("#clearPhoto").addEventListener("click", function () {
      $("#photoUrl").value = "";
      updatePhotoPreview("");
    });
    $("#autoUi").addEventListener("click", function () {
      $$("[data-ui-lang=\"en\"]").forEach(function (field) {
        if (field.value) return;
        field.value = autoTranslate(field.dataset.uiKey);
      });
      $("#saveStatus").textContent = "Terjemahan otomatis diisi. Periksa kembali hasilnya sebelum menyimpan.";
    });
    $("#uiSearch").addEventListener("input", renderUiList);
    $("#saveAll").addEventListener("click", saveAll);
    $("#logout").addEventListener("click", logout);
  }

  document.addEventListener("DOMContentLoaded", async function () {
    bindEvents();
    applyAdminTranslations();
    try {
      const session = await api("/api/session");
      if (session.authenticated) {
        csrf = session.csrf;
        await enterApp();
      } else {
        show("login");
      }
    } catch (error) {
      show("locked");
    }
  });
})();
