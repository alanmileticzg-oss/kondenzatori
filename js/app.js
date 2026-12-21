// Praćenje kondenzatora — sučelje (GitHub Pages + Supabase)
(function () {
  "use strict";
  const K = window.KONFIG || {};
  const app = document.getElementById("app");

  // ------------------------------------------------------------------ konstante
  const STATUS = { rezerviran: "Naljepnica ispisana", zaprimljen: "Zaprimljen", u_ispitivanju: "U ispitivanju", zavrsen: "Završen" };
  const DISPOSITION = { teardown: "Teardown", zbrinjavanje: "Zbrinjavanje (otpad)", spremanje: "Spremanje", vraceno: "Vraćeno klijentu" };
  const EVENT_KIND = { dolazak: "Zaprimanje", pokus: "Ispitivanje", napomena: "Napomena", zavrsetak: "Završni korak", izmjena: "Izmjena podataka" };
  const CAP_UNITS = { pF: 1e-6, nF: 1e-3, "µF": 1, mF: 1e3, F: 1e6 };
  const VOLT_UNITS = { V: 1, kV: 1e3 };

  // ------------------------------------------------------------------ pomoćne
  const h = (v) => String(v == null ? "" : v).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const today = () => { const d = new Date(); return new Date(d - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10); };
  // datumi se prikazuju kao dd.mm.yyyy
  const p2 = (n) => String(n).padStart(2, "0");
  const fmtTs = (t) => { if (!t) return ""; const d = new Date(t); return `${p2(d.getDate())}.${p2(d.getMonth() + 1)}.${d.getFullYear()} ${p2(d.getHours())}:${p2(d.getMinutes())}`; };
  const fmtD = (d) => { if (!d) return ""; const [y, m, dd] = String(d).slice(0, 10).split("-"); return `${dd}.${m}.${y}`; };
  // polje za datum u obliku dd.mm.yyyy (tekst + kalendar); pod imenom name šalje se ISO datum
  // prihvaća 9.11.2026, 09.11.2026., 9/11/2026, 9,11,2026, 09112026
  const parseYmd = (v) => {
    v = String(v).trim().replace(/\s+/g, "");
    const m = v.match(/^(\d{1,2})[.,\/\-](\d{1,2})[.,\/\-](\d{4})\.?$/) || v.match(/^(\d{2})(\d{2})(\d{4})$/);
    if (!m) return null;
    const d = +m[1], mo = +m[2], y = +m[3], dt = new Date(y, mo - 1, d);
    return dt.getFullYear() === y && dt.getMonth() === mo - 1 && dt.getDate() === d ? `${y}-${p2(mo)}-${p2(d)}` : null;
  };
  const dateIn = (name, iso, extra = "") => `<span class="dfield"><input type="text" class="dtext" value="${fmtD(iso)}" placeholder="dd.mm.yyyy" inputmode="decimal" autocomplete="off" ${extra}><span class="dpick" aria-hidden="true">📅</span><input type="date" class="dnat" tabindex="-1" aria-label="Kalendar" value="${iso || ""}" ${extra}><input type="hidden" name="${name}" value="${iso || ""}" ${extra}></span>`;
  document.addEventListener("input", (e) => {
    const t = e.target; if (!t.classList || !t.classList.contains("dtext")) return;
    const w = t.closest(".dfield"), v = t.value.trim(), iso = v ? parseYmd(v) : "";
    t.setCustomValidity(iso === null ? "Datum upišite u obliku dd.mm.yyyy, npr. 09.11.2026" : "");
    w.querySelector("input[type=hidden]").value = iso || ""; w.querySelector(".dnat").value = iso || "";
  });
  document.addEventListener("change", (e) => {
    const t = e.target; if (!t.classList || !t.classList.contains("dnat")) return;
    const w = t.closest(".dfield"), x = w.querySelector(".dtext");
    w.querySelector("input[type=hidden]").value = t.value; x.value = fmtD(t.value); x.setCustomValidity("");
  });
  document.addEventListener("click", (e) => {
    const t = e.target; if (!t.classList || !t.classList.contains("dnat")) return;
    try { t.showPicker(); } catch (_) { /* preglednik sam otvara kalendar */ }
  });
  const num = (s) => { s = String(s == null ? "" : s).replace(/\s/g, "").replace(",", "."); if (!s) return null; const n = Number(s); return isFinite(n) ? n : null; };
  const fmtCap = (uF) => { if (uF == null) return ""; for (const [u, f] of [["F", 1e6], ["mF", 1e3], ["µF", 1], ["nF", 1e-3], ["pF", 1e-6]]) if (Math.abs(uF) >= f) return `${+(uF / f).toPrecision(6)} ${u}`; return `${uF} µF`; };
  const fmtVolt = (V) => (V == null ? "" : V >= 1000 ? `${+(V / 1000).toPrecision(6)} kV` : `${+V.toPrecision(6)} V`);
  const pill = (st) => `<span class="pill ${h(st)}">${h(STATUS[st] || st)}</span>`;
  // rezultat ispitivanja PASS / FAIL
  const resPill = (r) => (r === "PASS" ? '<span class="pill pass">✔ PASS</span>' : r === "FAIL" ? '<span class="pill fail">✘ FAIL</span>' : "");
  // popis ispitivanja iz caps_v ("OVT PASS, Udarni napon FAIL") s obojenim rezultatima
  const testsHtml = (t) => h(t).replace(/ (PASS|FAIL)(?=,|$)/g, (m, r) => " " + resPill(r));
  const baseUrl = () => location.origin + location.pathname.replace(/index\.html$/, "");
  const qrUrl = (code) => `${baseUrl()}?k=${encodeURIComponent(code)}`;
  const go = (hash) => { if (location.hash === hash) route(); else location.hash = hash; };
  const flash = (msg, kind = "ok") => sessionStorage.setItem("flash", JSON.stringify([kind, msg]));
  const params = () => new URLSearchParams((location.hash.split("?")[1]) || "");

  // smanjivanje fotografija (max 2000 px, JPEG)
  async function shrink(file, max = 2000, q = 0.85) {
    if (!file.type || !file.type.startsWith("image/")) return file;
    try {
      const bmp = await createImageBitmap(file, { imageOrientation: "from-image" });
      const s = Math.min(1, max / Math.max(bmp.width, bmp.height));
      const c = document.createElement("canvas");
      c.width = Math.round(bmp.width * s); c.height = Math.round(bmp.height * s);
      c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height);
      const blob = await new Promise((r) => c.toBlob(r, "image/jpeg", q));
      return blob || file;
    } catch (e) { return file; }
  }
  const toB64 = (blob) => new Promise((r) => { const fr = new FileReader(); fr.onload = () => r(String(fr.result).split(",")[1]); fr.readAsDataURL(blob); });

  // zajedničko slanje obrasca: gumb "Šaljem…", greška ostaje na stranici
  function onSubmit(form, fn) {
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      const btn = form.querySelector("button[type=submit],button:not([type])");
      const old = btn && btn.textContent;
      if (btn) { btn.disabled = true; btn.textContent = "Šaljem…"; }
      form.classList.add("loading");
      try { await fn(new FormData(form), form); }
      catch (err) { showError(err, form); }
      finally { form.classList.remove("loading"); if (btn) { btn.disabled = false; btn.textContent = old; } }
    });
  }
  function showError(err, where) {
    console.error(err);
    const d = document.createElement("div");
    d.className = "flash err";
    d.textContent = "Greška: " + (err && err.message || err);
    (where || app).prepend(d);
    d.scrollIntoView({ block: "center", behavior: "smooth" });
  }

  // ------------------------------------------------------------------ okvir stranice
  function page(html, narrow) {
    const me = API.me();
    const r = location.hash.split("?")[0];
    const nav = [["#/", "Projekti"], ["#/plan", "Plan"], ...(KM ? [["#/kompenzacija", "Kompenzacija"], ["#/oprema", "Oprema"]] : []), ["#/kondenzatori", "Kondenzatori"], ["#/naljepnice", "Naljepnice"], ["#/skeniraj", "Skeniranje"], ...(API.isAdmin() ? [["#/korisnici", "Korisnici"]] : []), ["#/postavke", "Postavke"]];
    let f = sessionStorage.getItem("flash"); sessionStorage.removeItem("flash");
    f = f ? JSON.parse(f) : null;
    document.body.className = "";
    app.innerHTML = `<header><a class="brand" href="#/">⚡ ${h(K.NAZIV || "Kondenzatori")}</a>
      ${nav.map(([u, t]) => `<a href="${u}" class="${(r || "#/") === u ? "nav-on" : ""}${u === "#/postavke" || u === "#/korisnici" ? " hide-m" : ""}">${t}</a>`).join("")}
      <form class="hsearch" id="hsearch" role="search"><input name="q" type="search" placeholder="🔍 Traži: S/N, kod, proizvođač…" aria-label="Traži kondenzator" value="${r === "#/trazi" ? h(params().get("q") || "") : ""}"></form>
      <a class="who" href="#/postavke">${h(me ? me.name : "")}</a></header>
      <main class="${narrow ? "narrow" : ""}">${f ? `<div class="flash ${h(f[0])}">${h(f[1])}</div>` : ""}${html}</main>`;
    const hs = $("#hsearch");
    if (hs) hs.onsubmit = (e) => { e.preventDefault(); const q = hs.q.value.trim(); if (q) go("#/trazi?q=" + encodeURIComponent(q)); };
    window.scrollTo(0, 0);
  }

  // ------------------------------------------------------------------ prijava
  function viewSetup() {
    document.body.className = "";
    app.innerHTML = `<main class="narrow"><div class="card"><h1>Aplikacija još nije povezana s bazom</h1>
      <p>U datoteku <code>config.js</code> upišite <b>SUPABASE_URL</b> i <b>SUPABASE_KEY</b> (Supabase → Project Settings → API). Vidi README.md.</p></div></main>`;
  }

  function viewLogin() {
    document.body.className = "";
    app.innerHTML = `<div class="center"><form class="card login" id="f"><h1>⚡ Prijava</h1>
      <label>E-mail</label><input name="email" type="email" autocomplete="username" required autofocus>
      <label>Lozinka</label><input name="password" type="password" autocomplete="current-password" required>
      <button class="big">Prijavi se</button>
      <p class="small" style="margin-top:14px"><a href="#" id="forgot">Zaboravljena lozinka?</a></p>
      <p class="muted small">Račun otvara administrator (poziv stiže e-mailom). Prijava se pamti na uređaju.</p></form></div>`;
    onSubmit($("#f"), async (fd) => {
      await API.signIn(fd.get("email").trim(), fd.get("password"));
      const back = sessionStorage.getItem("afterLogin") || "#/";
      sessionStorage.removeItem("afterLogin");
      go(back);
    });
    $("#forgot").onclick = async (e) => {
      e.preventDefault();
      const email = $("#f").email.value.trim();
      if (!email) { showError("Upišite e-mail pa kliknite ponovno.", $("#f")); return; }
      try { await API.resetPassword(email, baseUrl()); alert("Poslan je e-mail s poveznicom za novu lozinku."); }
      catch (err) { showError(err, $("#f")); }
    };
  }

  function viewSetPassword() {
    const me = API.me();
    document.body.className = "";
    app.innerHTML = `<div class="center"><form class="card login" id="f"><h1>Postavite lozinku</h1>
      <p class="muted">${h(me ? me.email : "")}</p>
      <label>Ime i prezime (prikazuje se uz unose)</label><input name="name" value="${h(me && me.name && !me.name.includes("@") ? me.name : "")}" required>
      <label>Nova lozinka (min. 8 znakova)</label><input name="p1" type="password" minlength="8" autocomplete="new-password" required>
      <label>Ponovite lozinku</label><input name="p2" type="password" minlength="8" autocomplete="new-password" required>
      <button class="big">Spremi</button></form></div>`;
    onSubmit($("#f"), async (fd) => {
      if (fd.get("p1") !== fd.get("p2")) throw new Error("Lozinke se ne podudaraju.");
      await API.setPassword(fd.get("p1"), fd.get("name").trim());
      flash("Lozinka spremljena.");
      go("#/");
    });
  }

  // ------------------------------------------------------------------ mobilni: skeniranje
  async function viewScan() {
    const ev = await API.recentEvents(15);
    page(`<div class="card"><h1>Skeniranje</h1>
      <p class="muted">Usmjerite kameru mobitela na QR kod na kondenzatoru — stranica kondenzatora otvara se sama.
      Ako QR kod nije čitljiv ili ga nemate, upišite broj koda, serijski broj, proizvođača, tip ili projekt:</p>
      <form id="f"><div class="row"><input name="q" type="search" placeholder="npr. K00012, 12 ili serijski broj" autocapitalize="characters"><button class="u">Traži</button></div></form></div>
      <div class="card"><h2>Zadnji unosi</h2><ul class="timeline">
      ${ev.map((e) => `<li><a class="code" href="#/k/${h(e.code)}">${h(e.code)}</a> · ${h(EVENT_KIND[e.kind])}${e.test_type ? `: <b>${h(e.test_type)}</b>` : ""} ${resPill(e.result)}
        <div class="t">${fmtTs(e.ts)} · ${h(e.project_name || "")} · ${h(e.user_name || "")}</div></li>`).join("") || `<li class="muted">Još nema unosa.</li>`}
      </ul></div>`, true);
    $("#f").onsubmit = (e) => {
      e.preventDefault();
      const q = e.target.q.value.trim();
      if (q) go("#/trazi?q=" + encodeURIComponent(q));
    };
  }

  // ------------------------------------------------------------------ tražilica (kod, serijski broj, proizvođač, projekt…)
  const asCode = (q) => { const m = q.trim().toUpperCase().match(/^K?(\d{1,5})$/); return m ? "K" + m[1].padStart(5, "0") : null; };
  const mark = (v, words) => {
    const ws = words.filter(Boolean).map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
    const txt = String(v == null ? "" : v);
    if (!ws.length) return h(txt);
    const re = new RegExp(ws.join("|"), "gi");
    let out = "", last = 0, m;
    while ((m = re.exec(txt))) { if (!m[0]) { re.lastIndex++; continue; } out += h(txt.slice(last, m.index)) + "<mark>" + h(m[0]) + "</mark>"; last = m.index + m[0].length; }
    return out + h(txt.slice(last));
  };
  async function viewSearch() {
    const q = (params().get("q") || "").trim();
    const form = `<form class="card" id="fs"><h1>Traži kondenzator</h1>
      <p class="muted small" style="margin-top:0">Upišite serijski broj (ili dio), broj koda, proizvođača, tip, projekt, naručitelja ili lokaciju. Više riječi — moraju se pojaviti sve.</p>
      <div class="row"><input name="q" type="search" value="${h(q)}" placeholder="npr. 2304-118, K00012, ABB…" autofocus><button class="u">Traži</button></div></form>`;
    if (!q) { page(form, true); return wireSearch(); }
    const code = asCode(q), digits = /^\d+$/.test(q);
    // samo brojke: kod se traži točno (12 → K00012), a u ostalim poljima kao dio teksta
    const [exact, caps, projs] = await Promise.all([code ? API.cap(code) : null, API.caps({ q, noCode: digits }), API.searchProjects(q)]);
    const rows = exact ? [exact, ...caps.filter((c) => c.id !== exact.id)] : caps;
    if (rows.length === 1 && !projs.length) { flash(`Pronađen: ${rows[0].code}`); return go("#/k/" + encodeURIComponent(rows[0].code)); }
    const words = q.replace(/[,()%*\\"]/g, " ").split(/\s+/).filter(Boolean);
    const shown = rows.slice(0, 200);
    page(`${form}
      <div class="card"><h2>Kondenzatori <span class="muted small">(${rows.length}${rows.length > shown.length ? `, prikazano ${shown.length}` : ""})</span></h2>
      ${shown.length ? `<ul class="results">${shown.map((c) => `<li><a href="#/k/${h(c.code)}"><span class="code">${mark(c.code, exact && c.id === exact.id ? [c.code] : words)}</span> ${pill(c.status)}${c.has_fail ? " " + resPill("FAIL") : ""}
          ${c.serial_no ? `<span class="sn">S/N: <b>${mark(c.serial_no, words)}</b></span>` : ""}</a>
          <div class="muted small">${mark([c.manufacturer, c.cap_type].filter(Boolean).join(" "), words)}${c.capacitance_uf != null ? " · " + h(fmtCap(c.capacitance_uf)) : ""}${c.voltage_v != null ? " · " + h(fmtVolt(c.voltage_v)) + " " + h(c.volt_kind || "") : ""}
          ${c.project_name ? ` · projekt <a href="#/p/${c.project_id}">${mark(c.project_name, words)}</a>` : ""}${c.location ? " · lokacija: " + mark(c.location, words) : ""}</div></li>`).join("")}</ul>`
        : `<p class="muted">Nijedan kondenzator ne odgovara upitu „${h(q)}”. Provjerite upisano ili upišite samo dio serijskog broja.</p>`}
      ${rows.length > 1 ? `<p class="small" style="margin-bottom:0"><a href="#/kondenzatori?q=${encodeURIComponent(q)}">Otvori u popisu s filtrima (izvoz, grupni završni korak) →</a></p>` : ""}</div>
      ${projs.length ? `<div class="card"><h2>Projekti <span class="muted small">(${projs.length})</span></h2><ul class="results">
        ${projs.map((p) => `<li><a href="#/p/${p.id}"><b>${mark(p.name, words)}</b></a> <span class="muted small">${mark(p.client || "", words)}${p.order_no ? " · " + mark(p.order_no, words) : ""} · ${p.n || 0} kom.</span></li>`).join("")}</ul></div>` : ""}`, true);
    wireSearch();
  }
  function wireSearch() {
    $("#fs").onsubmit = (e) => { e.preventDefault(); const v = e.target.q.value.trim(); go(v ? "#/trazi?q=" + encodeURIComponent(v) : "#/trazi"); };
  }

  // ------------------------------------------------------------------ natpisna pločica (polja)
  // Nazivi polja s pločice: engleski / hrvatski (kao na pločicama)
  const NP = {
    manufacturer: "Manufacturer / Proizvođač", cap_type: "Type / Tip", serial_no: "Serial No. / Serijski broj",
    cap: "Capacitance / Kapacitet", volt: "Rated voltage / Nazivni napon", freq: "Rated frequency / Nazivna frekvencija",
    power: "Rated power / Snaga", energy: "Energy / Energija", phases: "Phases / Broj faza", bil: "AC/BIL / Razina izolacije",
    fuse: "Internal fuse / Unutarnji osigurači", weight: "Weight / Masa", extra: "Other / Ostalo s pločice",
  };
  const fuseTxt = (v) => (v === true ? "Yes / Da" : v === false ? "No / Ne" : "");
  // Snaga (kVAr) samo za AC, energija (J) samo za DC; dok AC/DC nije odabrano, vidljiva su oba polja.
  function syncPowerEnergy(form) {
    const k = form.elements.volt_kind && form.elements.volt_kind.value;
    const pw = form.querySelector(".np-power"), en = form.querySelector(".np-energy");
    if (pw) pw.hidden = k === "DC";
    if (en) en.hidden = k === "AC";
  }
  document.addEventListener("change", (e) => { if (e.target.name === "volt_kind" && e.target.form) syncPowerEnergy(e.target.form); });

  function nameplateFields(c) {
    const cv = c && c.cap_text ? c.cap_text.split(" ") : ["", "µF"];
    const vv = c && c.volt_text ? c.volt_text.split(" ") : ["", "V"];
    const v = (x) => h(x == null ? "" : x);
    const sel = (name, opts, cur) => `<select class="u" name="${name}">${opts.map((o) => `<option ${o === cur ? "selected" : ""}>${h(o)}</option>`).join("")}</select>`;
    const sel2 = (name, opts, cur) => `<select name="${name}">${opts.map(([val, t]) => `<option value="${val}" ${val === cur ? "selected" : ""}>${h(t)}</option>`).join("")}</select>`;
    const kind = (c && c.volt_kind) || "";
    const unit = (u) => `<span class="u" style="align-self:center;color:var(--mut)">${u}</span>`;
    return `<div class="row"><div><label>${NP.manufacturer}</label><input name="manufacturer" value="${v(c && c.manufacturer)}"></div>
      <div><label>${NP.cap_type}</label><input name="cap_type" value="${v(c && c.cap_type)}"></div></div>
      <label>${NP.serial_no}</label><input name="serial_no" value="${v(c && c.serial_no)}">
      <label>${NP.cap}</label><div class="row"><input name="cap_value" inputmode="decimal" value="${h(cv[0])}" placeholder="npr. 100">${sel("cap_unit", Object.keys(CAP_UNITS), cv[1] || "µF")}</div>
      <label>${NP.volt}</label><div class="row"><input name="volt_value" inputmode="decimal" value="${h(vv[0])}" placeholder="npr. 1100">${sel("volt_unit", Object.keys(VOLT_UNITS), vv[1] || "V")}${sel("volt_kind", ["", "AC", "DC"], kind)}</div>
      <label>${NP.freq} [Hz]</label><div class="row"><input name="freq_value" inputmode="decimal" value="${v(c && c.frequency_hz)}" placeholder="npr. 50 (prazno za DC)" list="freqs">${unit("Hz")}</div>
      <datalist id="freqs"><option value="50"><option value="60"><option value="16.7"><option value="400"></datalist>
      <div class="np-power" ${kind === "DC" ? "hidden" : ""}><label>${NP.power} [kVAr] <span class="muted small">(AC)</span></label>
        <div class="row"><input name="power_kvar" inputmode="decimal" value="${v(c && c.power_kvar)}" placeholder="npr. 500">${unit("kVAr")}</div></div>
      <div class="np-energy" ${kind === "AC" ? "hidden" : ""}><label>${NP.energy} [J] <span class="muted small">(DC)</span></label>
        <div class="row"><input name="energy_j" inputmode="decimal" value="${v(c && c.energy_j)}" placeholder="npr. 2485.5">${unit("J")}</div></div>
      <div class="row" style="align-items:flex-end"><div><label>${NP.phases}</label>${sel2("phases", [["", "—"], ["1", "1"], ["3", "3"]], c && c.phases != null ? String(c.phases) : "")}</div>
        <div><label>${NP.fuse}</label>${sel2("int_fuse", [["", "—"], ["da", "Yes / Da"], ["ne", "No / Ne"]], c && c.int_fuse === true ? "da" : c && c.int_fuse === false ? "ne" : "")}</div></div>
      <div class="row" style="align-items:flex-end"><div><label>${NP.bil} [kV]</label><input name="bil_kv" value="${v(c && c.bil_kv)}" placeholder="npr. 50/125"></div>
        <div><label>${NP.weight} [kg]</label><input name="weight_kg" inputmode="decimal" value="${v(c && c.weight_kg)}" placeholder="npr. 108.2"></div></div>
      <label>${NP.extra} <span class="muted small">(tolerancija, temp. kat., norma…)</span></label><input name="extra" value="${v(c && c.extra)}">`;
  }
  function nameplateFromForm(fd) {
    const cv = num(fd.get("cap_value")), vv = num(fd.get("volt_value"));
    const cu = fd.get("cap_unit") || "µF", vu = fd.get("volt_unit") || "V";
    const kind = fd.get("volt_kind") || "", fuse = fd.get("int_fuse") || "", ph = fd.get("phases") || "";
    return {
      manufacturer: (fd.get("manufacturer") || "").trim(), cap_type: (fd.get("cap_type") || "").trim(),
      serial_no: (fd.get("serial_no") || "").trim(), extra: (fd.get("extra") || "").trim(),
      capacitance_uf: cv == null ? null : +(cv * CAP_UNITS[cu]).toPrecision(12), cap_text: cv == null ? "" : `${String(fd.get("cap_value")).trim()} ${cu}`,
      voltage_v: vv == null ? null : +(vv * VOLT_UNITS[vu]).toPrecision(12), volt_text: vv == null ? "" : `${String(fd.get("volt_value")).trim()} ${vu}`,
      volt_kind: kind,
      frequency_hz: num(fd.get("freq_value")),
      power_kvar: kind === "DC" ? null : num(fd.get("power_kvar")),
      energy_j: kind === "AC" ? null : num(fd.get("energy_j")),
      phases: ph ? Number(ph) : null,
      bil_kv: (fd.get("bil_kv") || "").trim().replace(/\s*kV$/i, ""),
      int_fuse: fuse === "da" ? true : fuse === "ne" ? false : null,
      weight_kg: num(fd.get("weight_kg")),
    };
  }
  async function uploadAll(capId, code, eventId, input, kind) {
    for (const f of input ? [...(input._files || input.files)] : []) await API.uploadPhoto(capId, code, eventId, await shrink(f), kind);
  }
  // Odabir fotografija: "Slikaj" (kamera) ili "Iz galerije"; odabrane slike skupljaju se u glavno polje name="photos".
  // Gumbi su <label> oko pravog polja za datoteku — dodir ide izravno na polje (pouzdanije na Androidu/iOS-u od programskog klika).
  // Galerija namjerno bez "multiple": tada Android nudi sve aplikacije (Galerija, Fotografije, Datoteke); više slika = ponovni odabir.
  const photoInput = (id) => `<div class="upl">
    <input ${id ? `id="${id}"` : ""} type="file" name="photos" accept="image/*" multiple class="vh" tabindex="-1" aria-hidden="true">
    <div class="pickrow">
      <label class="btn sec pick">📷 Slikaj<input type="file" accept="image/*" capture="environment" class="vh src"></label>
      <label class="btn sec pick">🖼️ Iz galerije<input type="file" accept="image/*" class="vh src"></label>
    </div>
    <div class="picked"><small></small><a href="#" class="clr" hidden>ukloni</a></div></div>`;
  function wireFileCounters() {
    $$(".upl").forEach((box) => {
      const [main, cam, gal] = box.querySelectorAll("input[type=file]");
      let files = [];
      const sync = () => {
        main._files = files;
        try { const dt = new DataTransfer(); files.forEach((f) => dt.items.add(f)); main.files = dt.files; } catch (e) { /* stari preglednik */ }
        box.querySelector("small").textContent = files.length ? `${files.length} ${files.length === 1 ? "slika odabrana" : files.length < 5 ? "slike odabrane" : "slika odabrano"} — za još jednu ponovno dodirnite gumb` : "";
        box.querySelector(".clr").hidden = !files.length;
        main.dispatchEvent(new Event("change"));
      };
      [cam, gal].forEach((src) => src.addEventListener("change", () => { files = files.concat([...src.files]); src.value = ""; sync(); }));
      box.querySelector(".clr").onclick = (e) => { e.preventDefault(); files = []; sync(); };
    });
  }

  // ------------------------------------------------------------------ kondenzator
  async function viewCap(code) {
    code = code.toUpperCase();
    const cap = await API.cap(code);
    if (!cap || cap.status === "rezerviran") return viewRegister(code, cap);
    const [events, photos, tests] = await Promise.all([API.events(cap.id), API.photos(cap.id), API.testTypes()]);
    const urls = await API.signedUrls(photos.map((p) => p.path));
    const kv = (k, v) => (v ? `<dt>${k}</dt><dd>${v}</dd>` : "");
    const open = cap.status !== "zavrsen";
    page(`<h1><span class="code">${h(cap.code)}</span> ${pill(cap.status)}${cap.has_fail ? " " + resPill("FAIL") : ""}</h1>
      <div class="card"><dl class="kv">
        ${kv("Projekt", `<a href="#/p/${cap.project_id}">${h(cap.project_name)}</a>`)}
        ${kv("Dolazak", fmtD(cap.arrival_date))}
        ${kv(NP.manufacturer, h(cap.manufacturer))}${kv(NP.cap_type, h(cap.cap_type))}
        ${kv(NP.serial_no, h(cap.serial_no))}
        ${kv(NP.cap, h(cap.cap_text))}${kv(NP.volt, h([cap.volt_text, cap.volt_kind].filter(Boolean).join(" ")))}${kv(NP.freq, cap.frequency_hz != null ? h(cap.frequency_hz + " Hz") : "")}
        ${kv(NP.power, cap.power_kvar != null ? h(cap.power_kvar + " kVAr") : "")}${kv(NP.energy, cap.energy_j != null ? h(cap.energy_j + " J") : "")}
        ${kv(NP.phases, cap.phases != null ? h(cap.phases) : "")}${kv(NP.bil, cap.bil_kv ? h(cap.bil_kv + " kV") : "")}
        ${kv(NP.fuse, fuseTxt(cap.int_fuse))}${kv(NP.weight, cap.weight_kg != null ? h(cap.weight_kg + " kg") : "")}
        ${kv(NP.extra, h(cap.extra))}
        ${cap.disposition ? kv("Završni korak", `${h(DISPOSITION[cap.disposition])} (${fmtD(cap.disposition_date)})${cap.location ? " — " + h(cap.location) : ""}`) : ""}
      </dl>
      <p style="margin-top:12px"><a class="btn sec" href="#/k/${h(cap.code)}/uredi">✏️ Uredi podatke</a>${KM ? ` <a class="btn sec" href="#/kompenzacija?k=${encodeURIComponent(cap.code)}">🧮 Kompenzacija</a>` : ""}</p>
      ${photos.length ? `<div class="photos" style="margin-top:12px">${photos.map((p) => `<a href="${h(urls[p.path] || "#")}" target="_blank"><img src="${h(urls[p.path] || "")}" loading="lazy" alt=""></a>`).join("")}</div>` : ""}
      </div>
      ${open ? `
      <form class="card" id="fTest"><h2>Ispitivanje</h2>
        <div class="choice two">${tests.map((t) => `<label><input type="radio" name="test_type" value="${h(t.name)}">${h(t.name)}</label>`).join("")}</div>
        <label>Drugo ispitivanje (upiši)</label><input name="test_other">
        <label>Datum ispitivanja (za naknadni upis promijeni datum)</label>${dateIn("test_date", today())}
        <label>Rezultat / Result</label>
        <div class="choice three resch"><label class="pass"><input type="radio" name="result" value="PASS">✔ PASS</label><label class="fail"><input type="radio" name="result" value="FAIL">✘ FAIL</label><label><input type="radio" name="result" value="" checked>Naknadno</label></div>
        <label>Napomena (parametri, ishod…)</label><textarea name="note"></textarea>
        <label>Fotografije (neobavezno)</label>${photoInput()}
        <button class="big">Upiši ispitivanje</button></form>
      <form class="card" id="fFin"><h2>Završni korak</h2>
        <div class="choice">${Object.entries(DISPOSITION).map(([k, v]) => `<label><input type="radio" name="disposition" value="${k}" required>${v}</label>`).join("")}</div>
        <label>Lokacija (za spremanje — ormar, polica…)</label><input name="location">
        <label>Napomena</label><textarea name="note"></textarea>
        <label>Fotografije (neobavezno)</label>${photoInput()}
        <button class="big">Zaključi</button></form>`
      : `<form class="card" id="fReopen"><button class="sec">Poništi završni korak</button></form>`}
      <form class="card" id="fNote"><h2>Napomena / fotografija</h2><textarea name="note"></textarea>
        <div style="margin-top:8px">${photoInput()}</div><button class="sec big">Dodaj</button></form>
      <div class="card"><h2>Povijest</h2><ul class="timeline">
        ${events.map((e) => `<li><b>${h(EVENT_KIND[e.kind])}</b>${e.test_type ? ": " + h(e.test_type) : ""} ${resPill(e.result)}
          ${e.kind === "pokus" ? `<span class="resbtns" data-ev="${e.id}" data-test="${h(e.test_type || "")}" data-cur="${h(e.result || "")}" title="Rezultat ispitivanja — klik na označeni rezultat ga briše">
            <button type="button" class="rb pass ${e.result === "PASS" ? "on" : ""}" data-r="PASS">PASS</button><button type="button" class="rb fail ${e.result === "FAIL" ? "on" : ""}" data-r="FAIL">FAIL</button></span>
            <span class="resbtns evbtns" data-ev="${e.id}" data-test="${h(e.test_type || "")}" data-ts="${h(e.ts)}" data-res="${h(e.result || "")}">
            <button type="button" class="rb" data-act="date" title="Promijeni datum ispitivanja">📅 Datum</button><button type="button" class="rb del" data-act="del" title="Obriši pogrešno upisano ispitivanje">🗑 Obriši</button></span>` : ""}
          ${e.note ? `<div>${h(e.note)}</div>` : ""}<div class="t">${fmtTs(e.ts)} · ${h(e.user_name || "?")}</div></li>`).join("")}
      </ul></div>
      `, true);
    wireFileCounters();
    const reload = (msg) => { flash(msg); viewCap(code).catch(showError); };
    // naknadno označavanje / promjena rezultata ispitivanja u povijesti
    $$(".resbtns .rb[data-r]").forEach((b) => (b.onclick = async () => {
      const w = b.parentElement, cur = w.dataset.cur || "", nov = cur === b.dataset.r ? "" : b.dataset.r;
      if (!nov && !confirm(`Obrisati rezultat ${cur} za ispitivanje ${w.dataset.test}?`)) return;
      $$("button", w).forEach((x) => (x.disabled = true));
      try {
        await API.setResult(Number(w.dataset.ev), nov);
        await API.addEvent(cap.id, "izmjena", null, `Rezultat ispitivanja ${w.dataset.test}: ${cur || "—"} → ${nov || "—"}`);
        reload(`${w.dataset.test}: ${nov || "rezultat obrisan"}.`);
      } catch (err) { $$("button", w).forEach((x) => (x.disabled = false)); alert(err.message || err); }
    }));

    // ispravak pogrešno upisanog ispitivanja: promjena datuma ili brisanje (trag ostaje u povijesti kao „Izmjena podataka”)
    $$(".evbtns .rb").forEach((b) => (b.onclick = async () => {
      const w = b.parentElement, id = Number(w.dataset.ev), test = w.dataset.test, old = new Date(w.dataset.ts), oldTxt = fmtTs(w.dataset.ts);
      const lock = (v) => $$("button", w.parentElement).forEach((x) => (x.disabled = v));
      try {
        if (b.dataset.act === "date") {
          const inp = prompt(`Novi datum ispitivanja „${test}” (dd.mm.yyyy):`, oldTxt.slice(0, 10));
          if (inp == null) return;
          const iso = parseYmd(inp);
          if (!iso) throw new Error(`„${inp}” nije ispravan datum. Upišite npr. 05.12.2026.`);
          if (iso > today()) throw new Error("Datum ispitivanja ne može biti u budućnosti.");
          const [y, m, d] = iso.split("-").map(Number), nts = new Date(y, m - 1, d, old.getHours(), old.getMinutes());
          if (fmtD(iso) === oldTxt.slice(0, 10)) return;
          lock(true);
          await API.setEventTs(id, nts.toISOString());
          await API.addEvent(cap.id, "izmjena", null, `Datum ispitivanja ${test}: ${oldTxt.slice(0, 10)} → ${fmtD(iso)}`);
          reload(`${test}: datum promijenjen na ${fmtD(iso)}.`);
        } else {
          if (!confirm(`Obrisati ispitivanje „${test}” od ${oldTxt}${w.dataset.res ? " (" + w.dataset.res + ")" : ""}?\nFotografije upisane uz njega ostaju sačuvane.`)) return;
          lock(true);
          await API.deleteEvent(id);
          await API.addEvent(cap.id, "izmjena", null, `Obrisano ispitivanje ${test} (${oldTxt}${w.dataset.res ? ", " + w.dataset.res : ""})`);
          // ako više nema nijednog ispitivanja, kondenzator se vraća u „Zaprimljen”
          if (cap.status === "u_ispitivanju" && !events.some((e) => e.kind === "pokus" && e.id !== id)) await API.updateCap(cap.id, { status: "zaprimljen" });
          reload(`Obrisano ispitivanje: ${test}.`);
        }
      } catch (err) { lock(false); alert(err.message || err); }
    }));

    if (open) {
      onSubmit($("#fTest"), async (fd, f) => {
        const test = (fd.get("test_other") || "").trim() || fd.get("test_type");
        if (!test) throw new Error("Odaberite vrstu ispitivanja.");
        if (!tests.some((t) => t.name === test)) await API.addTestType(test);
        const res = fd.get("result") || null;
        // naknadni upis: vrijeme događaja = odabrani datum (uz trenutni sat), u budućnosti nije dopušteno
        const td = fd.get("test_date") || today();
        if (td > today()) throw new Error("Datum ispitivanja ne može biti u budućnosti.");
        const n = new Date(), ts = td === today() ? null : new Date(`${td}T${p2(n.getHours())}:${p2(n.getMinutes())}:00`).toISOString();
        const ev = await API.addEvent(cap.id, "pokus", test, fd.get("note"), res, ts);
        await uploadAll(cap.id, cap.code, ev, f.querySelector("input[type=file]"), "ostalo");
        if (cap.status === "zaprimljen") await API.updateCap(cap.id, { status: "u_ispitivanju" });
        reload(`Upisano: ${test}${res ? " — " + res : ""}${ts ? ` (${fmtD(td)})` : ""}.`);
      });
      onSubmit($("#fFin"), async (fd, f) => {
        const d = fd.get("disposition");
        if (!confirm(`Zaključiti ${cap.code}: ${DISPOSITION[d]}?`)) return;
        const loc = (fd.get("location") || "").trim(), note = (fd.get("note") || "").trim();
        await API.updateCap(cap.id, { status: "zavrsen", disposition: d, disposition_date: today(), location: loc });
        const ev = await API.addEvent(cap.id, "zavrsetak", null, DISPOSITION[d] + (loc ? ` — lokacija: ${loc}` : "") + (note ? `. ${note}` : ""));
        await uploadAll(cap.id, cap.code, ev, f.querySelector("input[type=file]"), "ostalo");
        reload(`${cap.code}: ${DISPOSITION[d]}.`);
      });
    } else {
      onSubmit($("#fReopen"), async () => {
        if (!confirm("Poništiti završni korak?")) return;
        await API.updateCap(cap.id, { status: "u_ispitivanju", disposition: null, disposition_date: null });
        await API.addEvent(cap.id, "izmjena", null, "Završni korak poništen");
        reload("Završni korak poništen.");
      });
    }
    onSubmit($("#fNote"), async (fd, f) => {
      const inp = f.querySelector("input[type=file]");
      if (!(fd.get("note") || "").trim() && !(inp._files || inp.files).length) throw new Error("Upišite napomenu ili dodajte sliku.");
      const ev = await API.addEvent(cap.id, "napomena", null, fd.get("note"));
      await uploadAll(cap.id, cap.code, ev, inp, "ostalo");
      reload("Dodano.");
    });
  }

  // ------------------------------------------------------------------ uređivanje (ispravak krivog unosa)
  const EDIT_LABELS = { project_id: "Projekt", arrival_date: "Datum dolaska", manufacturer: "Proizvođač", cap_type: "Tip",
    serial_no: "Ser. br.", cap_text: "C", volt_text: "U", volt_kind: "AC/DC", frequency_hz: "f [Hz]",
    power_kvar: "Snaga [kVAr]", energy_j: "Energija [J]", phases: "Broj faza", bil_kv: "AC/BIL [kV]", int_fuse: "Unut. osigurači", weight_kg: "Masa [kg]", extra: "Ostalo",
    location: "Lokacija", disposition: "Završni korak", disposition_date: "Datum završetka" };

  async function viewEdit(code) {
    code = code.toUpperCase();
    const [cap, projects] = await Promise.all([API.cap(code), API.projects()]);
    if (!cap) { page(`<div class="card">Kondenzator ${h(code)} ne postoji.</div>`, true); return; }
    const done = cap.status === "zavrsen";
    page(`<h1><span class="code">${h(cap.code)}</span> — izmjena podataka</h1>
      <form class="card" id="f">
        <p class="muted small">Ispravite krivo upisane podatke. Izmjena se bilježi u povijesti (što je promijenjeno, tko i kada).</p>
        <label>Projekt</label><select name="project_id">${projects.map((p) => `<option value="${p.id}" ${p.id === cap.project_id ? "selected" : ""}>${h(p.name)}</option>`).join("")}</select>
        <label>Datum dolaska</label>${dateIn("arrival_date", cap.arrival_date)}
        <h2 style="margin-top:18px">Natpisna pločica</h2>
        ${nameplateFields(cap)}
        <label>Lokacija</label><input name="location" value="${h(cap.location)}">
        ${done ? `<h2 style="margin-top:18px">Završni korak</h2>
          <div class="row"><div><label>Vrsta</label><select name="disposition">${Object.entries(DISPOSITION).map(([k, v]) => `<option value="${k}" ${k === cap.disposition ? "selected" : ""}>${v}</option>`).join("")}</select></div>
          <div><label>Datum</label>${dateIn("disposition_date", cap.disposition_date)}</div></div>` : ""}
        <label>Razlog izmjene (neobavezno)</label><input name="reason" placeholder="npr. krivo očitan napon">
        <div class="row" style="margin-top:14px"><a class="btn sec" href="#/k/${h(cap.code)}">Odustani</a><button>Spremi izmjene</button></div>
      </form>`, true);
    onSubmit($("#f"), async (fd) => {
      const upd = { project_id: Number(fd.get("project_id")), arrival_date: fd.get("arrival_date") || null,
        location: (fd.get("location") || "").trim(), ...nameplateFromForm(fd) };
      if (done) { upd.disposition = fd.get("disposition"); upd.disposition_date = fd.get("disposition_date") || cap.disposition_date; }
      const pname = (id) => (projects.find((p) => p.id === id) || {}).name || "";
      const show = (k, v) => (k === "project_id" ? pname(v) : k === "disposition" ? DISPOSITION[v] || "" : k === "int_fuse" ? fuseTxt(v) || "—" : v == null || v === "" ? "—" : String(v));
      const changes = Object.keys(EDIT_LABELS).filter((k) => k in upd && String(upd[k] ?? "") !== String(cap[k] ?? ""))
        .map((k) => `${EDIT_LABELS[k]}: ${show(k, cap[k])} → ${show(k, upd[k])}`);
      if (!changes.length) { flash("Nije bilo promjena.", "ok"); return go("#/k/" + cap.code); }
      await API.updateCap(cap.id, upd);
      const reason = (fd.get("reason") || "").trim();
      await API.addEvent(cap.id, "izmjena", null, changes.join("; ") + (reason ? ` (razlog: ${reason})` : ""));
      flash("Izmjene spremljene.");
      go("#/k/" + cap.code);
    });
  }

  // ------------------------------------------------------------------ zaprimanje
  async function viewRegister(code, cap) {
    const projects = await API.projects("otvoreni");
    page(`<h1><span class="code">${h(code)}</span> — zaprimanje</h1>
      <form class="card" id="f">
        <label>Projekt</label><select name="project_id"><option value="">— odaberi —</option>
          ${projects.map((p) => `<option value="${p.id}" ${cap && cap.project_id === p.id ? "selected" : ""}>${h(p.name)}</option>`).join("")}</select>
        <label>…ili novi projekt</label><input name="new_project" placeholder="npr. PROBA1">
        <label>Datum dolaska</label>${dateIn("arrival_date", today())}
        <label>Fotografija natpisne pločice</label>${photoInput("plate")}
        <div id="ocrbox" class="ocrbox" hidden><div id="previews" class="photos"></div><div id="ocrmsg" class="ocrmsg" hidden></div></div>
        <details id="npdet" style="margin-top:14px" open><summary>Podaci s natpisne pločice</summary>${nameplateFields(null)}</details>
        <label class="confirm" id="confirmwrap" hidden><input type="checkbox" id="confirm"> Provjerio/la sam podatke prema pločici</label>
        <label>Napomena</label><textarea name="note" placeholder="stanje pri dolasku, ambalaža…"></textarea>
        <button class="big">Zaprimi kondenzator</button></form>`, true);
    wireFileCounters();
    const form = $("#f"), plate = $("#plate");
    let ocrText = "", ocrFilled = false, run = 0;

    plate.addEventListener("change", async () => {
      const files = [...(plate._files || plate.files)];
      $("#previews").innerHTML = "";
      files.forEach((f) => { const a = document.createElement("a"); a.href = URL.createObjectURL(f); a.target = "_blank"; const im = document.createElement("img"); im.src = a.href; a.appendChild(im); $("#previews").appendChild(a); });
      $("#ocrbox").hidden = !files.length;
      if (!K.OCR || !files.length) return;
      const my = ++run, msg = $("#ocrmsg");
      msg.hidden = false; msg.className = "ocrmsg busy"; msg.textContent = "Čitam natpisnu pločicu…";
      try {
        const images = [];
        for (const f of files.slice(0, 3)) images.push(await toB64(await shrink(f, 1600)));
        const r = await API.ocr(images);
        if (my !== run) return;
        if (!r || !r.ok) throw new Error((r && r.error) || "bez odgovora");
        let n = 0;
        for (const [k, v] of Object.entries(r.fields || {})) {
          const el = form.elements[k];
          if (!el || !v) continue;
          if (el.tagName !== "SELECT" && el.value && !el.classList.contains("ocr")) continue; // ne gazi ručni unos
          if (el.tagName === "SELECT" && ![...el.options].some((o) => o.value === v)) continue;
          el.value = v; el.classList.add("ocr"); n++;
        }
        syncPowerEnergy(form);
        ocrFilled = n > 0; ocrText = r.raw || "";
        $("#confirmwrap").hidden = !ocrFilled;
        msg.className = "ocrmsg " + (ocrFilled ? "ok" : "err");
        msg.innerHTML = ocrFilled ? `<b>Očitano ${n} polja.</b> Usporedite žuta polja sa slikom i ispravite ako treba.`
          : "Na slici nisu prepoznati podaci — upišite ručno ili slikajte ponovno (bliže, bez odsjaja).";
        if (r.notes) { const d = document.createElement("div"); d.className = "small"; d.textContent = "⚠ " + r.notes; msg.appendChild(d); }
      } catch (e) {
        msg.className = "ocrmsg err"; msg.textContent = "Očitavanje nije uspjelo (" + e.message + "). Upišite podatke ručno.";
      }
    });
    form.addEventListener("input", (e) => e.target.classList.remove("ocr"));

    onSubmit(form, async (fd) => {
      if (ocrFilled && !$("#confirm").checked) {
        $("#confirmwrap").scrollIntoView({ block: "center" });
        $("#confirmwrap").classList.add("shake"); setTimeout(() => $("#confirmwrap").classList.remove("shake"), 600);
        return;
      }
      const newName = (fd.get("new_project") || "").trim();
      const pid = newName ? await API.createProject({ name: newName }) : Number(fd.get("project_id")) || null;
      if (!pid) throw new Error("Odaberite ili upišite projekt.");
      const id = await API.saveCap(code, { project_id: pid, status: "zaprimljen", arrival_date: fd.get("arrival_date") || today(),
        ...nameplateFromForm(fd), ocr_text: ocrFilled ? ocrText : null });
      let note = (fd.get("note") || "").trim();
      if (ocrFilled) note = (note ? note + " · " : "") + "Podaci s pločice očitani automatski i provjereni.";
      const ev = await API.addEvent(id, "dolazak", null, note);
      await uploadAll(id, code, ev, plate, "plocica");
      flash(`${code} zaprimljen.`);
      viewCap(code).catch(showError);
    });
  }

  // ------------------------------------------------------------------ projekti
  // boja/stanje projekta: fakturiran > poslani izvještaji > poslan DRAFT > ispitivanja završena > u ispitivanju > nije započet
  // (stupac "closed" u bazi = Poslani DRAFT)
  const PSTATE = { novi: "Nije započet", tijek: "U ispitivanju", gotov: "Ispitivanja završena", draft: "Poslan DRAFT", izvj: "Poslani izvještaji", fakt: "Fakturiran" };
  const PSTEPS = [["tests_done", "tests_done_date", "Ispitivanja završena"], ["closed", "closed_date", "Poslani DRAFT"],
    ["report_sent", "report_sent_date", "Poslani izvještaji"], ["invoiced", "invoice_date", "Fakturiran"]];
  function projState(p) {
    if (p.invoiced) return "fakt";
    if (p.report_sent) return "izvj";
    if (p.closed) return "draft";
    if (p.tests_done || (+p.n > 0 && +p.n_zav === +p.n)) return "gotov";
    if (+p.n_isp > 0 || +p.n_zav > 0) return "tijek";
    return "novi";
  }
  const ppill = (p) => { const st = projState(p); return `<span class="ps ps-${st}">${PSTATE[st]}</span>`; };
  // planirani početak ispitivanja: istaknut stupac; crveno ako je datum prošao, a ispitivanja nisu počela; narančasto ako je unutar 7 dana
  function planCls(p) {
    if (!p.planned_start || projState(p) !== "novi") return "";
    const days = (new Date(p.planned_start) - new Date(today())) / 864e5;
    return days < 0 ? " plan-late" : days <= 7 ? " plan-soon" : "";
  }
  const legend = () => `<div class="legend">${Object.entries(PSTATE).map(([k, v]) => `<span class="ps ps-${k}">${v}</span>`).join("")}</div>`;

  // ------------------------------------------------------------------ plan ispitivanja: oprema, prostor, preklapanja
  const RKIND = { oprema: "Oprema", prostor: "Prostor" };
  // poligoni (Test Bay 1 … 5): prostor s 1 komadom, bira se posebno u planu ispitivanja
  const isBay = (r) => r.kind === "prostor" && /^test\s*bay\s*\d+/i.test(r.name);
  const bayNo = (r) => Number((r.name.match(/\d+/) || [0])[0]);
  const bayShort = (r) => "TB" + bayNo(r);
  const byBay = (a, b) => bayNo(a) - bayNo(b);
  const addDays = (iso, n) => { const d = new Date(iso + "T00:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
  const pEnd = (p) => p.planned_end || p.planned_start;   // bez završetka računa se samo dan početka
  const fmtRange = (a, b) => (!a ? "" : !b || a === b ? fmtD(a) : `${fmtD(a)} – ${fmtD(b)}`);
  const fmtPlan = (p) => fmtRange(p.planned_start, p.planned_end);
  // projekt zauzima opremu dok ispitivanja nisu završena (Nije započet / U ispitivanju) i ima planirani početak
  const planActive = (p) => !!p.planned_start && (projState(p) === "novi" || projState(p) === "tijek");
  // sukobi: dani u kojima aktivni projekti zajedno trebaju više komada nego što ih ima
  // vraća [{res, from, to, total, items: [{p, qty}]}]
  function findConflicts(projects, needs, resources) {
    const act = new Map(projects.filter(planActive).map((p) => [p.id, p]));
    const out = [];
    for (const r of resources) {
      const ns = needs.filter((n) => n.resource_id === r.id && act.has(n.project_id));
      if (!ns.length || ns.reduce((s, n) => s + n.qty, 0) <= r.qty) continue;
      // granice razdoblja: početak i dan nakon završetka svakog projekta
      const pts = [...new Set(ns.flatMap((n) => { const p = act.get(n.project_id); return [p.planned_start, addDays(pEnd(p), 1)]; }))].sort();
      for (let i = 0; i < pts.length - 1; i++) {
        const a = pts[i], b = addDays(pts[i + 1], -1);
        const here = ns.filter((n) => { const p = act.get(n.project_id); return p.planned_start <= a && pEnd(p) >= a; });
        const tot = here.reduce((s, n) => s + n.qty, 0);
        if (tot <= r.qty) continue;
        const key = here.map((n) => n.project_id).sort().join(","), last = out[out.length - 1];
        if (last && last.res === r && last.key === key && addDays(last.to, 1) === a) last.to = b;
        else out.push({ res: r, key, from: a, to: b, total: tot, items: here.map((n) => ({ p: act.get(n.project_id), qty: n.qty })) });
      }
    }
    return out.sort((x, y) => x.from.localeCompare(y.from) || x.res.name.localeCompare(y.res.name, "hr"));
  }
  const overlaps = (p, q) => p.planned_start <= pEnd(q) && q.planned_start <= pEnd(p);
  const conflictTxt = (c, selfId) => `<b>${h(c.res.name)}</b> <span class="muted small">(${RKIND[c.res.kind]}, ima ${c.res.qty} kom.)</span> — ${fmtRange(c.from, c.to)}:
    ${c.items.map((i) => `${i.p.id === selfId ? "<b>ovaj projekt</b>" : `<a href="#/p/${i.p.id}">${h(i.p.name)}</a> <span class="muted small">(${fmtPlan(i.p)})</span>`}${i.qty > 1 || c.res.qty > 1 ? " ×" + i.qty : ""}`).join(" + ")}
    ${c.res.qty > 1 ? ` = <b>${c.total}</b> &gt; ${c.res.qty}` : ""}`;

  // odabir klikom: planirani pokusi i potrebna oprema / prostor (kod opreme s više komada bira se i količina)
  function testPicker(tests, sel) {
    const names = [...tests.filter((t) => t.active).map((t) => t.name), ...sel.filter((s) => !tests.some((t) => t.active && t.name === s))];
    return names.length ? `<div class="chips">${names.map((n) => `<label class="chip"><input type="checkbox" name="ptest" value="${h(n)}" ${sel.includes(n) ? "checked" : ""}>${h(n)}</label>`).join("")}</div>`
      : `<p class="muted small">Nema vrsta ispitivanja — dodajte ih u <a href="#/postavke">Postavkama</a>.</p>`;
  }
  function bayPicker(resources, sel) {
    const bays = resources.filter((r) => isBay(r) && (r.active || sel.has(r.id))).sort(byBay);
    if (!bays.length) return `<p class="muted small">Poligoni Test Bay 1–5 još nisu u popisu — pokrenite <code>supabase/migracija_test_bay.sql</code> ili ih dodajte na stranici <a href="#/oprema">Oprema</a> (skupina Prostor, naziv „Test Bay 1” …).</p>`;
    return `<div class="chips bays">${bays.map((r) => `<label class="chip bay" data-bay="${r.id}" ${r.notes ? `title="${h(r.notes)}"` : ""}><input type="checkbox" name="res" value="${r.id}" ${sel.has(r.id) ? "checked" : ""}>${h(r.name)}<span class="bayocc small"></span></label>`).join("")}</div>
      <p class="muted small" style="margin:4px 0 0">Crveno = poligon je u odabranom razdoblju već zauzet drugim projektom.</p>`;
  }
  function resPicker(resources, sel) {
    const shown = resources.filter((r) => !isBay(r) && ((r.active && r.in_plan !== false) || sel.has(r.id)));
    if (!shown.length) return `<p class="muted small">Popis opreme i prostora je prazan — dodajte ga na stranici <a href="#/oprema">Oprema</a>.</p>`;
    const grp = (r) => (KM ? KM.groupOf(r) : r.kind);
    const titles = KM ? KM.RGROUP : RKIND;
    return Object.entries(titles).map(([k, t]) => {
      const rs = shown.filter((r) => grp(r) === k);
      return rs.length ? `<div class="rgroup"><div class="rgl">${t}</div><div class="chips">${rs.map((r) => `<label class="chip" ${r.notes ? `title="${h(r.notes)}"` : ""}><input type="checkbox" name="res" value="${r.id}" ${sel.has(r.id) ? "checked" : ""}>${h(r.name)}${r.qty > 1
        ? ` <select name="rq_${r.id}" class="rq" title="Koliko komada treba (laboratorij ima ${r.qty})">${Array.from({ length: Math.max(r.qty, sel.get(r.id) || 1) }, (_, i) => `<option ${i + 1 === (sel.get(r.id) || 1) ? "selected" : ""}>${i + 1}</option>`).join("")}</select><span class="muted small">/${r.qty}</span>` : ""}</label>`).join("")}</div></div>` : "";
    }).join("") + `<p class="muted small" style="margin:6px 0 0">Popis se uređuje na stranici <a href="#/oprema">Oprema</a>.</p>`;
  }
  const resFromForm = (form) => $$("input[name=res]:checked", form).map((b) => ({ resource_id: Number(b.value), qty: Number((form.elements["rq_" + b.value] || {}).value || 1) }));
  const planFields = (p) => `<div class="row"><div class="planbox"><label>Planirani početak ispitivanja</label>${dateIn("planned_start", p.planned_start)}</div>
      <div class="planbox"><label>Planirani završetak ispitivanja</label>${dateIn("planned_end", p.planned_end)}</div></div>`;
  function checkPlanDates(fd) {
    const a = fd.get("planned_start") || null, b = fd.get("planned_end") || null;
    if (b && !a) throw new Error("Upišite i planirani početak ispitivanja.");
    if (a && b && b < a) throw new Error("Planirani završetak ne može biti prije početka.");
    return { planned_start: a, planned_end: b };
  }

  // živa provjera preklapanja dok se upisuju datumi i klikće oprema
  function wirePlanCheck(form, base, ctx) {
    const box = $("#planchk", form);
    // količina odabrana na padajućem izborniku sama označava opremu
    $$("select.rq", form).forEach((s) => s.addEventListener("change", () => { s.closest("label").querySelector("input").checked = true; }));
    // poligoni zauzeti drugim aktivnim projektima u odabranom razdoblju
    const markBays = (v) => $$("label.bay", form).forEach((l) => {
      const rid = Number(l.dataset.bay), sp = l.querySelector(".bayocc");
      const ok = v.planned_start && !(v.planned_end && v.planned_end < v.planned_start) && planActive(v);
      const occ = !ok ? [] : ctx.projects.filter((p) => p.id !== v.id && planActive(p) && overlaps(p, v)
        && ctx.needs.some((n) => n.project_id === p.id && n.resource_id === rid));
      l.classList.toggle("busy", occ.length > 0);
      sp.textContent = occ.length ? " · zauzet: " + occ.map((p) => p.name).join(", ") : "";
      l.title = occ.length ? occ.map((p) => `${p.name} (${fmtPlan(p).replace(/<[^>]*>/g, "")})`).join("\n") : "";
    });
    const run = () => {
      const v = { ...base, id: base.id || -1, planned_start: form.elements.planned_start.value || null, planned_end: form.elements.planned_end.value || null };
      for (const [f] of PSTEPS) if (form.elements[f]) v[f] = form.elements[f].checked;
      markBays(v);
      if (v.planned_end && v.planned_start && v.planned_end < v.planned_start) { box.innerHTML = `<div class="pc bad">Završetak je prije početka.</div>`; return; }
      if (!v.planned_start) { box.innerHTML = `<div class="pc">Upišite planirani početak i završetak — tada se provjerava preklapanje opreme i prostora s drugim projektima.</div>`; return; }
      if (!planActive(v)) { box.innerHTML = `<div class="pc">Ispitivanja su završena — projekt više ne zauzima opremu ni prostor.</div>`; return; }
      const others = ctx.projects.filter((p) => p.id !== v.id);
      const mine = resFromForm(form).map((n) => ({ ...n, project_id: v.id }));
      const cs = findConflicts([...others, v], [...ctx.needs.filter((n) => n.project_id !== v.id), ...mine], ctx.resources).filter((c) => c.items.some((i) => i.p.id === v.id));
      const inC = new Set(cs.flatMap((c) => c.items.map((i) => i.p.id)));
      const same = others.filter((p) => planActive(p) && overlaps(p, v) && !inC.has(p.id));
      box.innerHTML = (cs.length ? `<div class="pc bad"><b>⚠ Ne može paralelno — nedostaje opreme ili prostora:</b><ul>${cs.map((c) => `<li>${conflictTxt(c, v.id)}</li>`).join("")}</ul></div>`
        : `<div class="pc good">✔ Nema preklapanja opreme ni prostora s drugim projektima${mine.length ? "" : " (nije odabrana oprema)"}.</div>`)
        + (same.length ? `<div class="pc">U istom razdoblju (bez zajedničke opreme): ${same.map((p) => `<a href="#/p/${p.id}">${h(p.name)}</a> <span class="muted small">(${fmtPlan(p)})</span>`).join(", ")}</div>` : "")
        + (!v.planned_end ? `<div class="pc muted small">Bez planiranog završetka računa se samo dan početka.</div>` : "");
    };
    // nakon zajedničkog rukovatelja datumima (on na razini dokumenta upisuje ISO datum u skriveno polje)
    const later = () => setTimeout(run, 0);
    form.addEventListener("input", later); form.addEventListener("change", later);
    run();
  }

  async function viewDashboard() {
    const show = params().get("show") || "otvoreni";
    const [rows, tot, clients, needs, resources] = await Promise.all([API.projects(show === "svi" ? null : show), API.statusCounts(), API.clients(), API.needs(), API.resources(true)]);
    const yes = (b, t) => `<span class="pill ${b ? "yes" : "no"}">${b ? h(t || "da") : "ne"}</span>`;
    // projekti kojima nedostaje opreme ili prostora zbog preklapanja
    const conf = findConflicts(rows, needs, resources), cby = new Map();
    conf.forEach((c) => c.items.forEach((i) => cby.set(i.p.id, [...(cby.get(i.p.id) || []), c])));
    const bayRes = new Map(resources.filter(isBay).map((r) => [r.id, r]));
    const bays = (pid) => needs.filter((n) => n.project_id === pid && bayRes.has(n.resource_id)).map((n) => bayRes.get(n.resource_id)).sort(byBay);
    const bayTag = (pid) => { const b = bays(pid); return b.length ? ` <span class="baytag" title="${h(b.map((r) => r.name).join(", "))}">${b.map(bayShort).join(", ")}</span>` : ""; };
    const warn = (r) => (cby.has(r.id) ? ` <a class="cfw" href="#/plan?od=${cby.get(r.id)[0].from}" title="Preklapanje: ${h(cby.get(r.id).map((c) => `${c.res.name} (${fmtRange(c.from, c.to)})`).join("; "))}">⚠</a>` : "");
    page(`<div class="stats">${Object.entries(STATUS).map(([k, v]) => `<a class="stat" href="${k === "rezerviran" ? "#/naljepnice" : "#/kondenzatori?status=" + k}"><b>${tot[k]}</b><span>${v}</span></a>`).join("")}</div>
      <div class="tabs">${[["otvoreni", "Otvoreni"], ["nefakturirani", "Za fakturiranje"], ["fakturirani", "Fakturirani"], ["svi", "Svi"]]
        .map(([k, v]) => `<a class="${show === k ? "on" : ""}" href="#/?show=${k}">${v}</a>`).join("")}</div>
      <div class="tablewrap"><table class="compact">
        <tr><th>Projekt</th><th>Stanje</th><th>Naručitelj</th><th class="hide-m">Nalog</th><th class="plan">Plan ispitivanja (od – do)</th><th>Kom.</th><th>Zaprim.</th><th>Ispit.</th><th>Završ.</th><th class="hide-m">Prvi dolazak</th><th class="hide-m">Isp. završena</th><th class="hide-m">DRAFT</th><th class="hide-m">Izvještaji</th><th>Fakturiran</th></tr>
        ${rows.map((r) => `<tr class="pr pr-${projState(r)}"><td><a href="#/p/${r.id}"><b>${h(r.name)}</b></a>${warn(r)}</td><td>${ppill(r)}</td><td>${h(r.client)}</td><td class="hide-m">${h(r.order_no)}</td>
          <td class="plan${planCls(r)}">${fmtPlan(r)}${r.planned_start ? bayTag(r.id) : ""}</td><td class="num">${r.n}${+r.n_rez ? ` <span class="muted small">(+${r.n_rez} nalj.)</span>` : ""}</td><td class="num">${r.n_zap}</td><td class="num">${r.n_isp}</td><td class="num">${r.n_zav}</td>
          <td class="hide-m">${fmtD(r.first_arrival)}</td>${PSTEPS.map(([f, d], i) => `<td${i < 3 ? ' class="hide-m"' : ""}>${yes(r[f], fmtD(r[d]))}</td>`).join("")}</tr>`).join("")
          || `<tr><td colspan="14" class="muted">Nema projekata.</td></tr>`}
      </table></div>${legend()}${conf.length ? `<p class="small"><span class="cfw">⚠</span> projekt kojem zbog preklapanja nedostaje opreme ili prostora — <a href="#/plan">otvori plan</a></p>` : ""}
      <form class="card" id="f" style="margin-top:14px"><h2>Novi projekt</h2>
        <div class="row"><input name="name" placeholder="Naziv (npr. PROBA1)" required><input name="client" placeholder="Naručitelj" list="clients" autocomplete="off">${clientList(clients)}<input name="order_no" placeholder="Broj naloga/ponude"></div>
        <div class="row" style="margin-top:8px;align-items:flex-end"><div><label>Planirani početak ispitivanja</label>${dateIn("planned_start", null)}</div><div><label>Planirani završetak</label>${dateIn("planned_end", null)}</div><button class="u" style="flex:0 0 auto">Dodaj</button></div>
        <p class="muted small" style="margin-bottom:0">Pokuse, opremu i prostor odabirete na stranici projekta, koja se otvara nakon dodavanja.</p></form>`);
    onSubmit($("#f"), async (fd) => {
      const id = await API.createProject({ name: fd.get("name").trim(), client: fd.get("client").trim(), order_no: fd.get("order_no").trim(), ...checkPlanDates(fd) });
      go("#/p/" + id);
    });
  }

  const clientList = (cl) => `<datalist id="clients">${cl.map((c) => `<option value="${h(c)}">`).join("")}</datalist>`;

  async function viewProject(id) {
    const [p, caps, clients, projects, needs, resources, tests] = await Promise.all([API.project(id), API.caps({ project: id }), API.clients(),
      API.projects(), API.needs(), API.resources(true), API.testTypes(true)]);
    if (!p) { page(`<div class="card">Projekt ne postoji.</div>`); return; }
    const urls = await API.signedUrls(caps.map((c) => c.photo));
    const adm = API.isAdmin();
    const dis = adm ? "" : "disabled";
    const myNeeds = new Map(needs.filter((n) => n.project_id === p.id).map((n) => [n.resource_id, n.qty]));
    page(`<h1>${h(p.name)} ${ppill(p)}</h1>
      <form class="card" id="f">
        <div class="row"><div><label>Naziv</label><input name="name" value="${h(p.name)}" required></div>
          <div><label>Naručitelj</label><input name="client" value="${h(p.client)}" list="clients" autocomplete="off">${clientList(clients)}</div>
          <div><label>Broj naloga / ponude</label><input name="order_no" value="${h(p.order_no)}"></div></div>
        <fieldset class="planset"><legend>Plan ispitivanja</legend>
          ${planFields(p)}
          <label>Planirani pokusi</label>${testPicker(tests, p.planned_tests || [])}
          <label>Poligon (Test Bay)</label>${bayPicker(resources, myNeeds)}
          <label>Potrebna oprema i prostor</label>${resPicker(resources, myNeeds)}
          ${KM ? KM.kompLine(p) : ""}
          <div id="planchk"></div>
          <p class="small" style="margin:8px 0 0"><a href="#/plan${p.planned_start ? "?od=" + p.planned_start : ""}">📅 Otvori plan svih projekata →</a></p></fieldset>
        <div class="row">${PSTEPS.map(([f, d, lbl]) => { const x = f === "invoiced" ? dis : "";
          return `<div><label><input type="checkbox" name="${f}" style="width:auto" ${p[f] ? "checked" : ""} ${x}> ${lbl}</label>${dateIn(d, p[d], x)}</div>`; }).join("")}</div>
        ${adm ? "" : `<p class="muted small">Fakturiranje označava administrator.</p>`}
        <label>Bilješke</label><textarea name="notes">${h(p.notes)}</textarea>
        <div style="margin-top:10px;display:flex;gap:6px;flex-wrap:wrap"><button>Spremi projekt</button>
          <a class="btn sec" href="#/kondenzatori?project=${p.id}">Filtriraj / izvoz</a>
          <a class="btn sec" href="#" id="xls">Excel</a>
          <a class="btn sec" href="#/ispis?project=${p.id}">Ponovno ispiši naljepnice</a></div></form>
      ${capTable(caps, urls, false, true)}
      ${!adm ? "" : `<details class="card danger-zone" style="margin-top:14px"><summary>Brisanje projekta</summary>
        <p>Trajno briše projekt <b>${h(p.name)}</b> i <b>sve njegove kondenzatore (${caps.length})</b> s poviješću i fotografijama. Ne može se poništiti.</p>
        <p class="muted small">Prije brisanja po potrebi preuzmite podatke gumbom „Excel” gore.</p>
        <form id="fDel"><label>Za potvrdu upišite naziv projekta</label><div class="row"><input name="confirm" autocomplete="off" placeholder="${h(p.name)}"><button class="danger u" style="flex:0 0 auto">Obriši projekt</button></div></form>
      </details>`}`);
    onSubmit($("#f"), async (fd) => {
      const upd = { name: fd.get("name").trim(), client: fd.get("client").trim(), order_no: fd.get("order_no").trim(), ...checkPlanDates(fd),
        planned_tests: fd.getAll("ptest"), notes: fd.get("notes").trim() };
      for (const [f, d] of PSTEPS) {
        if (f === "invoiced" && !adm) continue;
        const on = !!fd.get(f);
        upd[f] = on; upd[d] = on ? fd.get(d) || p[d] || today() : null;
      }
      await API.updateProject(p.id, upd);
      await API.setProjectResources(p.id, resFromForm($("#f")));
      const bad = $("#planchk .pc.bad");
      flash(bad ? "Projekt spremljen — ali oprema ili prostor se preklapaju s drugim projektom (vidi Plan ispitivanja)." : "Projekt spremljen.", bad ? "warn" : "ok");
      viewProject(id).catch(showError);
    });
    wirePlanCheck($("#f"), p, { projects, needs, resources });
    $("#xls").onclick = (e) => { e.preventDefault(); exportXlsx(caps, `${p.name}_kondenzatori`); };
    wireBulk((msg) => { flash(msg); viewProject(id).catch(showError); });
    if (adm) onSubmit($("#fDel"), async (fd) => {
      if ((fd.get("confirm") || "").trim() !== p.name) throw new Error("Upisani naziv se ne podudara s nazivom projekta.");
      if (!confirm(`Trajno obrisati projekt ${p.name} i ${caps.length} kondenzatora?`)) return;
      await API.deleteProject(p.id);
      flash(`Projekt ${p.name} je obrisan.`);
      go("#/?show=svi");
    });
  }

  // ------------------------------------------------------------------ plan: vremenska crta projekata i zauzeće opreme
  async function viewPlan() {
    const a = params();
    const monday = (iso) => addDays(iso, -((new Date(iso + "T00:00:00Z").getUTCDay() + 6) % 7));
    const from = monday(parseYmd(fmtD(a.get("od") || "")) || today());
    const weeks = [4, 8, 12, 26, 52].includes(Number(a.get("tj"))) ? Number(a.get("tj")) : 8;
    const all = a.get("svi") === "1";
    const to = addDays(from, weeks * 7 - 1), t0 = today();
    const [projects, needs, resources] = await Promise.all([API.projects(), API.needs(), API.resources(true)]);
    const conf = findConflicts(projects, needs, resources);
    const days = Array.from({ length: weeks * 7 }, (_, i) => addDays(from, i));
    const we = (d) => [0, 6].includes(new Date(d + "T00:00:00Z").getUTCDay());
    const dcls = (d) => (we(d) ? " we" : "") + (d === t0 ? " t0" : "") + (d.slice(8) === "01" ? " m1" : "");
    const inWin = (p) => p.planned_start && p.planned_start <= to && pEnd(p) >= from;
    const shownP = projects.filter((p) => inWin(p) && (all || planActive(p)))
      .sort((x, y) => x.planned_start.localeCompare(y.planned_start) || x.name.localeCompare(y.name, "hr"));
    const resById = new Map(resources.map((r) => [r.id, r]));
    const needsOf = (pid) => needs.filter((n) => n.project_id === pid && resById.has(n.resource_id));
    // dani preklapanja po projektu i po opremi
    const cfDay = new Set();
    conf.forEach((c) => { for (let d = c.from; d <= c.to && d <= to; d = addDays(d, 1)) if (d >= from) { cfDay.add("r" + c.res.id + d); c.items.forEach((i) => cfDay.add("p" + i.p.id + d)); } });
    const cfP = new Set(conf.flatMap((c) => c.items.map((i) => i.p.id)));
    const head = `<tr><th class="pn" rowspan="2">${"&nbsp;"}</th>${Array.from({ length: weeks }, (_, w) => `<th colspan="7" class="wk">${fmtD(days[w * 7]).slice(0, 6)}</th>`).join("")}</tr>
      <tr>${days.map((d) => `<th class="dn${dcls(d)}">${+d.slice(8)}</th>`).join("")}</tr>`;
    const tip = (p) => [p.name, fmtPlan(p), PSTATE[projState(p)], (p.planned_tests || []).length ? "Pokusi: " + p.planned_tests.join(", ") : "", p.equipment ? "Oprema: " + p.equipment : ""].filter(Boolean).join("\n");
    const gantt = shownP.map((p) => {
      const st = projState(p), act = planActive(p);
      return `<tr><td class="pn"><a href="#/p/${p.id}" title="${h(tip(p))}"><b>${h(p.name)}</b></a>${cfP.has(p.id) && act ? ' <span class="cfw">⚠</span>' : ""}
        <div class="muted small">${fmtPlan(p)}${needsOf(p.id).filter((n) => isBay(resById.get(n.resource_id))).map((n) => " · " + bayShort(resById.get(n.resource_id))).join("")}${(p.planned_tests || []).length ? " · " + h(p.planned_tests.join(", ")) : ""}</div></td>
        ${days.map((d) => { const on = d >= p.planned_start && d <= pEnd(p);
          return `<td class="g${dcls(d)}${on ? " on g-" + st : ""}${on && act && cfDay.has("p" + p.id + d) ? " cf" : ""}"${on ? ` title="${h(p.name)} · ${fmtD(d)}"` : ""}></td>`; }).join("")}</tr>`;
    }).join("");
    // zauzeće opreme / prostora po danima (računaju se samo projekti koji još nisu završili ispitivanja)
    const actP = projects.filter((p) => planActive(p) && inWin(p));
    const usedRes = resources.filter((r) => (isBay(r) && r.active) || actP.some((p) => needsOf(p.id).some((n) => n.resource_id === r.id)))
      .sort((a, b) => (isBay(b) - isBay(a)) || (isBay(a) ? byBay(a, b) : 0));
    const occ = usedRes.map((r) => {
      const users = actP.map((p) => ({ p, n: needsOf(p.id).find((n) => n.resource_id === r.id) })).filter((x) => x.n);
      return `<tr><td class="pn"><b>${h(r.name)}</b><div class="muted small">${RKIND[r.kind]} · ima ${r.qty} kom.</div></td>
        ${days.map((d) => { const here = users.filter((x) => d >= x.p.planned_start && d <= pEnd(x.p)); const u = here.reduce((s, x) => s + x.n.qty, 0);
          if (!u) return `<td class="g${dcls(d)}"></td>`;
          return `<td class="g${dcls(d)} ${u > r.qty ? "over" : u === r.qty ? "full" : "part"}" title="${h(fmtD(d) + ": " + here.map((x) => x.p.name + (x.n.qty > 1 ? " ×" + x.n.qty : "")).join(", ") + ` — zauzeto ${u} od ${r.qty}`)}">${r.qty > 1 || u > 1 ? u : ""}</td>`; }).join("")}</tr>`;
    }).join("");
    const noPlan = projects.filter((p) => !p.planned_start && (projState(p) === "novi" || projState(p) === "tijek"));
    const q = (o) => { const s = new URLSearchParams({ od: from, tj: weeks, ...(all ? { svi: 1 } : {}), ...o }); return "#/plan?" + s.toString(); };
    page(`<h1>Plan ispitivanja</h1>
      <form class="card planctl" id="f"><div class="row" style="align-items:flex-end;flex-wrap:wrap">
        <div><label>Od tjedna</label>${dateIn("od", from)}</div>
        <div><label>Prikaz</label><select name="tj">${[4, 8, 12, 26, 52].map((n) => `<option value="${n}" ${n === weeks ? "selected" : ""}>${n} tjedana</option>`).join("")}</select></div>
        <div><label class="chk" style="margin-bottom:12px"><input type="checkbox" name="svi" value="1" ${all ? "checked" : ""}> prikaži i projekte sa završenim ispitivanjima</label></div>
        <div style="flex:0 0 auto"><button>Prikaži</button></div></div>
        <p class="small" style="margin:10px 0 0"><a href="${q({ od: addDays(from, -7 * weeks) })}">← ranije</a> · <a href="${q({ od: monday(t0) })}">ovaj tjedan</a> · <a href="${q({ od: addDays(from, 7 * weeks) })}">kasnije →</a></p></form>
      ${conf.length ? `<div class="card cfcard"><h2>⚠ Ne može paralelno (${conf.length})</h2><ul>${conf.map((c) => `<li>${conflictTxt(c)}${c.to < from || c.from > to ? ` <a class="small" href="${q({ od: monday(c.from) })}">prikaži</a>` : ""}</li>`).join("")}</ul>
        <p class="muted small" style="margin-bottom:0">Riješiti pomicanjem datuma u jednom od projekata ili promjenom potrebne opreme.</p></div>`
        : `<div class="card pc good">✔ Nema preklapanja opreme ni prostora među projektima koji još nisu završili ispitivanja.</div>`}
      <div class="card"><h2>Projekti</h2>
        ${shownP.length ? `<div class="tablewrap"><table class="gantt">${head}${gantt}</table></div>` : `<p class="muted">U ovom razdoblju nema planiranih projekata.</p>`}
        ${legend()}<div class="legend"><span class="ps cfl">preklapanje opreme / prostora</span><span class="ps t0l">danas</span></div></div>
      <div class="card"><h2>Zauzeće opreme i prostora</h2>
        ${usedRes.length ? `<div class="tablewrap"><table class="gantt occ">${head}${occ}</table></div>
          <div class="legend"><span class="ps occ-part">djelomično zauzeto</span><span class="ps occ-full">sve zauzeto</span><span class="ps occ-over">premalo — preklapanje</span></div>
          <p class="muted small">Broj u polju = koliko komada je taj dan zauzeto. Prikazana je samo oprema koju trebaju projekti u ovom razdoblju.</p>`
          : `<p class="muted">U ovom razdoblju nijedan projekt nema odabranu opremu ni prostor.</p>`}</div>
      ${noPlan.length ? `<div class="card"><h2>Bez datuma <span class="muted small">(${noPlan.length})</span></h2><p class="muted small" style="margin-top:0">Ovi projekti još nisu završili ispitivanja, a nemaju planirani početak — ne ulaze u provjeru preklapanja.</p>
        <p>${noPlan.map((p) => `<a href="#/p/${p.id}">${h(p.name)}</a>${p.equipment ? ` <span class="muted small">(${h(p.equipment)})</span>` : ""}`).join(" · ")}</p></div>` : ""}`);
    $("#f").onsubmit = (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      go(q({ od: fd.get("od") || t0, tj: fd.get("tj"), svi: fd.get("svi") ? 1 : 0 }).replace(/&svi=0/, ""));
    };
  }

  // kondenzatori kojima se može grupno dati završni korak (zaprimljeni ili u ispitivanju)
  const canFinish = (c) => c.status === "zaprimljen" || c.status === "u_ispitivanju";
  function capTable(rows, urls, withProject, sel = false) {
    sel = sel && rows.some(canFinish);
    return `<div class="tablewrap"><table>
      <tr>${sel ? `<th class="selc"><input type="checkbox" id="selAll" title="Označi sve otvorene"></th>` : ""}${urls ? "<th></th>" : ""}<th>Kod</th>${withProject ? "<th>Projekt</th>" : ""}<th>Status</th><th>Dolazak</th><th>Manufacturer, type /<br>Proizvođač, tip</th><th>S/N /<br>Ser. br.</th><th>C</th><th>U</th><th>f</th><th>Ispitivanja</th><th>Završni korak</th>${withProject ? "<th>Fakt.</th>" : ""}</tr>
      ${rows.map((c) => `<tr${c.has_fail ? ' class="failrow"' : ""}>${sel ? `<td class="selc">${canFinish(c) ? `<input type="checkbox" class="selcap" value="${c.id}">` : ""}</td>` : ""}${urls ? `<td>${c.photo && urls[c.photo] ? `<img class="thumb" src="${h(urls[c.photo])}" loading="lazy">` : ""}</td>` : ""}
        <td><a class="code" href="#/k/${h(c.code)}">${h(c.code)}</a></td>${withProject ? `<td><a href="#/p/${c.project_id}">${h(c.project_name)}</a></td>` : ""}
        <td>${pill(c.status)}</td><td class="nw">${fmtD(c.arrival_date)}</td><td>${h([c.manufacturer, c.cap_type].filter(Boolean).join(" "))}</td><td>${h(c.serial_no)}</td>
        <td class="num">${h(fmtCap(c.capacitance_uf))}</td><td class="num">${h(fmtVolt(c.voltage_v))} ${h(c.volt_kind)}</td><td class="num">${c.frequency_hz != null ? h(c.frequency_hz + " Hz") : ""}</td><td>${testsHtml(c.tests)}</td>
        <td>${c.disposition ? `${h(DISPOSITION[c.disposition])} <span class="muted small">${fmtD(c.disposition_date)}${c.location ? " · " + h(c.location) : ""}</span>` : ""}</td>
        ${withProject ? `<td>${c.project_invoiced ? '<span class="pill yes">da</span>' : ""}</td>` : ""}</tr>`).join("")
        || `<tr><td colspan="12" class="muted">Nema kondenzatora.</td></tr>`}
    </table></div>${sel ? bulkForm() : ""}`;
  }
  const bulkForm = () => `<form class="card bulk" id="fBulk"><h2>Grupni završni korak <span class="muted small" id="bulkN">(označeno: 0)</span></h2>
      <p class="muted small" style="margin-top:0">Označite kondenzatore u tablici (kvačica u zaglavlju označava sve otvorene) i odaberite završni korak.</p>
      <div class="choice">${Object.entries(DISPOSITION).map(([k, v]) => `<label><input type="radio" name="disposition" value="${k}" ${k === "zbrinjavanje" ? "checked" : ""}>${v}</label>`).join("")}</div>
      <div class="row"><div><label>Datum</label>${dateIn("disposition_date", today())}</div><div><label>Lokacija (za spremanje)</label><input name="location"></div></div>
      <label>Napomena</label><input name="note">
      <button class="big" id="bulkBtn" disabled>Zaključi označene</button></form>`;
  function wireBulk(reload) {
    const form = $("#fBulk"); if (!form) return;
    const boxes = () => [...document.querySelectorAll(".selcap")];
    const picked = () => boxes().filter((b) => b.checked).map((b) => Number(b.value));
    const upd = () => {
      const n = picked().length, all = $("#selAll");
      $("#bulkN").textContent = `(označeno: ${n})`;
      $("#bulkBtn").disabled = !n; $("#bulkBtn").textContent = n ? `Zaključi označene (${n})` : "Zaključi označene";
      if (all) { all.checked = n > 0 && n === boxes().length; all.indeterminate = n > 0 && n < boxes().length; }
    };
    $("#selAll").addEventListener("change", (e) => { boxes().forEach((b) => (b.checked = e.target.checked)); upd(); });
    boxes().forEach((b) => b.addEventListener("change", upd));
    onSubmit(form, async (fd) => {
      const ids = picked();
      if (!ids.length) throw new Error("Označite barem jedan kondenzator.");
      const d = fd.get("disposition");
      if (!confirm(`Zaključiti ${ids.length} kondenzator(a): ${DISPOSITION[d]}?`)) return;
      const loc = (fd.get("location") || "").trim(), note = (fd.get("note") || "").trim();
      await API.finishCaps(ids, { status: "zavrsen", disposition: d, disposition_date: fd.get("disposition_date") || today(), location: loc },
        DISPOSITION[d] + (loc ? ` — lokacija: ${loc}` : "") + (note ? `. ${note}` : "") + " (grupno)");
      reload(`${ids.length} kondenzator(a): ${DISPOSITION[d]}.`);
    });
  }

  // ------------------------------------------------------------------ popis s filtrima
  async function viewCaps() {
    const a = Object.fromEntries(params());
    const cu = CAP_UNITS[a.cu || "µF"] || 1;
    const f = { project: a.project, status: a.status, disposition: a.disposition, test: a.test, fail: a.fail, q: a.q,
      cmin: num(a.cmin) == null ? null : num(a.cmin) * cu * (1 - 1e-9), cmax: num(a.cmax) == null ? null : num(a.cmax) * cu * (1 + 1e-9),
      umin: num(a.umin), umax: num(a.umax) };
    const [rows, projects, tests] = await Promise.all([API.caps(f), API.projects(), API.testTypes(true)]);
    const opt = (list, cur) => list.map(([v, t]) => `<option value="${h(v)}" ${String(cur || "") === String(v) ? "selected" : ""}>${h(t)}</option>`).join("");
    page(`<h1>Kondenzatori <span class="muted small">(${rows.length})</span></h1>
      <form class="card" id="f"><div class="filters">
        <div><label>Traži</label><input name="q" value="${h(a.q)}" placeholder="kod, proizvođač, ser. br.…"></div>
        <div><label>Projekt</label><select name="project"><option value="">svi</option>${opt(projects.map((p) => [p.id, p.name]), a.project)}</select></div>
        <div><label>Status</label><select name="status"><option value="">svi</option>${opt(Object.entries(STATUS), a.status)}</select></div>
        <div><label>Završni korak</label><select name="disposition"><option value="">svi</option>${opt(Object.entries(DISPOSITION), a.disposition)}</select></div>
        <div><label>Ispitivanje</label><select name="test"><option value="">sva</option>${opt(tests.map((t) => [t.name, t.name]), a.test)}</select></div>
        <div><label>Rezultat</label><select name="fail"><option value="">svi</option>${opt([["da", "pao na ispitivanju (FAIL)"], ["ne", "bez FAIL"]], a.fail)}</select></div>
        <div><label>C od – do</label><div class="row"><input name="cmin" value="${h(a.cmin)}"><input name="cmax" value="${h(a.cmax)}">
          <select name="cu" style="flex:0 0 70px">${opt(Object.keys(CAP_UNITS).map((u) => [u, u]), a.cu || "µF")}</select></div></div>
        <div><label>U od – do [V]</label><div class="row"><input name="umin" value="${h(a.umin)}"><input name="umax" value="${h(a.umax)}"></div></div>
        <div><button>Filtriraj</button> <a class="btn sec" href="#/kondenzatori">Očisti</a></div></div>
        <div style="margin-top:10px"><a href="#" id="xls">⬇ Excel</a> · <a href="#" id="csv">⬇ CSV</a> ·
          <a href="#/ispis?codes=${rows.map((r) => r.code).join(",")}">🏷 Naljepnice za prikazane</a></div></form>
      ${capTable(rows, null, true, true)}`);
    $("#f").onsubmit = (e) => {
      e.preventDefault();
      const p = new URLSearchParams();
      for (const [k, v] of new FormData(e.target)) if (v && !(k === "cu" && v === "µF")) p.set(k, v);
      go("#/kondenzatori?" + p.toString());
    };
    $("#xls").onclick = (e) => { e.preventDefault(); exportXlsx(rows, "kondenzatori"); };
    $("#csv").onclick = (e) => { e.preventDefault(); exportCsv(rows); };
    wireBulk((msg) => { flash(msg); viewCaps().catch(showError); });
  }

  // ------------------------------------------------------------------ izvoz
  const EXPORT_COLS = [["Kod", "code"], ["Projekt", "project_name"], ["Status", (r) => STATUS[r.status]], ["Datum dolaska", (r) => fmtD(r.arrival_date)],
    [NP.manufacturer, "manufacturer"], [NP.cap_type, "cap_type"], [NP.serial_no, "serial_no"], ["Capacitance / Kapacitet [µF]", "capacitance_uf"], ["Capacitance / Kapacitet (upisano)", "cap_text"],
    ["Rated voltage / Nazivni napon [V]", "voltage_v"], ["Rated voltage / Nazivni napon (upisano)", "volt_text"], ["AC/DC", "volt_kind"], [NP.freq + " [Hz]", "frequency_hz"],
    [NP.power + " [kVAr]", "power_kvar"], [NP.energy + " [J]", "energy_j"], [NP.phases, "phases"], [NP.bil + " [kV]", "bil_kv"],
    [NP.fuse, (r) => fuseTxt(r.int_fuse)], [NP.weight + " [kg]", "weight_kg"], [NP.extra, "extra"], ["Ispitivanja", "tests"], ["FAIL", (r) => (r.has_fail ? "da" : "ne")],
    ["Završni korak", (r) => DISPOSITION[r.disposition] || ""], ["Datum završetka", (r) => fmtD(r.disposition_date)], ["Lokacija", "location"],
    ["Projekt fakturiran", (r) => (r.project_invoiced ? "da" : "ne")]];
  const PROJ_COLS = [["Projekt", "name"], ["Naručitelj", "client"], ["Nalog/ponuda", "order_no"], ["Planirani početak ispitivanja", (r) => fmtD(r.planned_start)], ["Planirani završetak ispitivanja", (r) => fmtD(r.planned_end)],
    ["Planirani pokusi", (r) => (r.planned_tests || []).join(", ")], ["Oprema i prostor", "equipment"], ["Komada", "n"], ["Završeno", "n_zav"],
    ...PSTEPS.flatMap(([f, d, lbl]) => [[lbl, (r) => (r[f] ? "da" : "ne")], [`${lbl} — datum`, (r) => fmtD(r[d])]]), ["Bilješke", "notes"]];
  const EV_COLS = [["Vrijeme", (r) => fmtTs(r.ts)], ["Kod", "code"], ["Projekt", "project_name"], ["Događaj", (r) => EVENT_KIND[r.kind]],
    ["Ispitivanje", "test_type"], ["Rezultat", "result"], ["Napomena", "note"], ["Upisao", "user_name"]];
  const aoa = (cols, rows) => [cols.map((c) => c[0]), ...rows.map((r) => cols.map(([, k]) => { const v = typeof k === "function" ? k(r) : r[k]; return v == null ? "" : v; }))];
  function sheet(wb, name, cols, rows) {
    const ws = XLSX.utils.aoa_to_sheet(aoa(cols, rows));
    ws["!cols"] = cols.map((c, i) => ({ wch: Math.min(45, Math.max(10, ...aoa(cols, rows).map((r) => String(r[i]).length + 2))) }));
    ws["!autofilter"] = { ref: ws["!ref"] };
    XLSX.utils.book_append_sheet(wb, ws, name);
  }
  const stamp = () => new Date().toISOString().slice(0, 16).replace(/[-:T]/g, "");
  function exportXlsx(rows, name) {
    const wb = XLSX.utils.book_new(); sheet(wb, "Kondenzatori", EXPORT_COLS, rows);
    XLSX.writeFile(wb, `${name}_${stamp()}.xlsx`);
  }
  async function exportAll() {
    const [caps, projects, events, res] = await Promise.all([API.caps({}), API.projects(), API.allEvents(), API.resources(true)]);
    const wb = XLSX.utils.book_new();
    sheet(wb, "Kondenzatori", EXPORT_COLS, caps); sheet(wb, "Projekti", PROJ_COLS, projects); sheet(wb, "Povijest", EV_COLS, events);
    sheet(wb, "Oprema i prostor", [["Naziv", "name"], ["Skupina", (r) => (KM ? KM.RGROUP[KM.groupOf(r)] : RKIND[r.kind])], ["Komada", "qty"],
      ["Podaci", (r) => Object.entries(r.specs || {}).filter(([, v]) => v !== "").map(([k, v]) => `${k}=${v}`).join("; ")], ["Napomena", "notes"],
      ["U planu", (r) => (r.in_plan === false ? "ne" : "da")], ["Aktivno", (r) => (r.active ? "da" : "ne")]], res);
    XLSX.writeFile(wb, `kondenzatori_sve_${stamp()}.xlsx`);
  }
  function exportCsv(rows) {
    const esc = (v) => (/[;"\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : v);
    const csv = "﻿" + aoa(EXPORT_COLS, rows).map((r) => r.map(esc).join(";")).join("\r\n");
    const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
    a.download = `kondenzatori_${stamp()}.csv`; a.click();
  }

  // ------------------------------------------------------------------ naljepnice (Avery L4773 / L7159: A4, 3 × 8, 63,5 × 33,9 mm)
  const SHEET = { cols: 3, rows: 8, w: 63.5, h: 33.9, left: 7.25, top: 12.9, pitchX: 66.0, pitchY: 33.9 };
  const PER_SHEET = SHEET.cols * SHEET.rows;
  function calib() {
    try { const c = JSON.parse(localStorage.getItem("kond_kalibracija") || "{}"); return { dx: +c.dx || 0, dy: +c.dy || 0, ex: +c.ex || 0, ey: +c.ey || 0 }; }
    catch (e) { return { dx: 0, dy: 0, ex: 0, ey: 0 }; }
  }
  function saveCalib(c) { try { localStorage.setItem("kond_kalibracija", JSON.stringify(c)); } catch (e) { /* nije važno */ } }

  async function viewLabels() {
    const unused = await API.unusedLabels();
    const c = calib();
    page(`<h1>Naljepnice</h1>
      <form class="card" id="f"><h2>Nove naljepnice</h2>
        <p class="muted">Brojevi se dodjeljuju unaprijed, bez projekta. Projekt se odabire pri zaprimanju, kad skenirate naljepnicu na kondenzatoru.</p>
        <div class="row"><div><label>Broj naljepnica</label><input name="count" type="number" min="1" max="480" value="${PER_SHEET}"></div>
        <div><label>Počni od mjesta na arku (1–${PER_SHEET})</label><input name="start" type="number" min="1" max="${PER_SHEET}" value="1"></div></div>
        <p class="muted small">Arak Avery L4773 / L7159: ${PER_SHEET} naljepnica (3 × 8), 63,5 × 33,9 mm. Mjesta se broje s lijeva na desno, odozgo prema dolje — za djelomično iskorišten arak upišite prvo slobodno mjesto.</p>
        <button class="big">Dodijeli brojeve i ispiši</button></form>

      <div class="card"><h2>Neiskorištene naljepnice <span class="muted small">(${unused.length})</span></h2>
        ${unused.length ? `<p class="small" style="font-family:ui-monospace,Consolas,monospace;line-height:1.7">${unused.map((u) => h(u.code)).join(" · ")}</p>
          <a class="btn sec" href="#/ispis?codes=${unused.map((u) => u.code).join(",")}">Ponovno ispiši neiskorištene</a>`
        : `<p class="muted">Sve ispisane naljepnice su iskorištene.</p>`}</div>

      <form class="card" id="fCal"><h2>Podešavanje pisača</h2>
        <p class="muted small">Ako ispis nije točno na naljepnicama: ispišite probni arak na običan papir, prislonite ga na arak naljepnica prema svjetlu i upišite pomak. Pozitivno = udesno / prema dolje. Pamti se na ovom računalu.</p>
        <div class="row"><div><label>Pomak vodoravno [mm]</label><input name="dx" type="number" step="0.1" value="${c.dx}"></div>
        <div><label>Pomak okomito [mm]</label><input name="dy" type="number" step="0.1" value="${c.dy}"></div></div>
        <p class="muted small" style="margin-top:12px">Ako je prvi red dobar, a ostali sve više odstupaju: upišite koliko je <b>zadnji (8.) red</b> odnosno <b>zadnji (3.) stupac</b> pomaknut od naljepnice. Razlika se raspodijeli na sve razmake. Pozitivno = zadnji red treba ići niže / zadnji stupac više udesno.</p>
        <div class="row"><div><label>Korekcija zadnjeg stupca [mm]</label><input name="ex" type="number" step="0.1" value="${c.ex}"></div>
        <div><label>Korekcija zadnjeg reda [mm]</label><input name="ey" type="number" step="0.1" value="${c.ey}"></div></div>
        <div class="row" style="margin-top:12px"><button class="sec">Spremi podešavanje</button><a class="btn sec" href="#/ispis?probe=1">Probni arak (okviri)</a></div></form>
      <p class="muted small">U prozoru za ispis odaberite <b>A4</b>, mjerilo <b>100 % / Stvarna veličina</b> i margine <b>Nema</b>.</p>`, true);
    onSubmit($("#f"), async (fd) => {
      const n = Math.max(1, Math.min(480, parseInt(fd.get("count"), 10) || 1));
      const st = Math.max(1, Math.min(PER_SHEET, parseInt(fd.get("start"), 10) || 1));
      const codes = await API.reserveCodes(null, n);
      go(`#/ispis?codes=${codes.join(",")}&start=${st}`);
    });
    onSubmit($("#fCal"), async (fd) => { saveCalib({ dx: num(fd.get("dx")) || 0, dy: num(fd.get("dy")) || 0, ex: num(fd.get("ex")) || 0, ey: num(fd.get("ey")) || 0 }); flash("Podešavanje spremljeno."); viewLabels().catch(showError); });
  }

  function qrSvg(text) {
    const q = qrcode(0, "M"); q.addData(text); q.make();
    return q.createSvgTag({ cellSize: 4, margin: 16, scalable: true }); // margin = 4 modula (tiha zona)
  }

  async function viewPrint() {
    const p = params();
    const probe = p.get("probe") === "1";
    let start = Math.max(1, Math.min(PER_SHEET, parseInt(p.get("start"), 10) || 1));
    let items = [];
    if (probe) { items = Array.from({ length: PER_SHEET }, (_, i) => ({ probe: i + 1 })); start = 1; }
    else if (p.get("project")) items = (await API.caps({ project: p.get("project") })).map((c) => ({ code: c.code, project: c.project_name }));
    else {
      const codes = (p.get("codes") || "").split(",").map((s) => s.trim().toUpperCase()).filter(Boolean);
      const known = Object.fromEntries((await API.capsByCodes(codes)).map((c) => [c.code, c.project_name]));
      items = codes.map((c) => ({ code: c, project: known[c] || "" }));
    }
    const slots = Array(start - 1).fill(null).concat(items);
    const pages = [];
    for (let i = 0; i < slots.length; i += PER_SHEET) pages.push(slots.slice(i, i + PER_SHEET));
    const { dx, dy, ex, ey } = calib();
    const pX = SHEET.pitchX + ex / (SHEET.cols - 1), pY = SHEET.pitchY + ey / (SHEET.rows - 1);
    const lab = (it, i) => {
      const col = i % SHEET.cols, row = Math.floor(i / SHEET.cols);
      const pos = `left:${(SHEET.left + col * pX + dx).toFixed(2)}mm;top:${(SHEET.top + row * pY + dy).toFixed(2)}mm;width:${SHEET.w}mm;height:${SHEET.h}mm`;
      if (!it) return `<div class="al empty" style="${pos}"></div>`;
      if (it.probe) return `<div class="al probe" style="${pos}"><div class="t" style="margin:auto;text-align:center"><b>${it.probe}</b><span class="org">PROBNI ISPIS — okvir = rub naljepnice</span></div></div>`;
      return `<div class="al${probe ? " probe" : ""}" style="${pos}">
        <div class="qr">${qrSvg(qrUrl(it.code))}</div>
        <div class="t"><b>${h(it.code)}</b><span class="org">KONČAR INSTITUT · LRS</span>${it.project ? `<span class="prj">${h(it.project)}</span>` : `<span class="line">Projekt:</span>`}</div></div>`;
    };
    document.body.className = "print";
    app.innerHTML = `<style>@page{size:A4;margin:0}</style>
      <div class="pbar">${probe ? "Probni arak" : `${items.length} naljepnica`} · ${pages.length} ${pages.length === 1 ? "arak" : "arka"} · Avery L4773 (3 × 8)
        ${!probe && start > 1 ? ` · od mjesta ${start}` : ""}${dx || dy ? ` · pomak ${dx}/${dy} mm` : ""}${ex || ey ? ` · korekcija ${ex}/${ey} mm` : ""}
        <button id="pr">Ispiši</button><a href="#/naljepnice">← natrag</a>
        <span class="small" style="color:#9fb3d1">A4 · mjerilo 100 % · margine: nema</span></div>
      ${pages.map((pg) => `<div class="a4">${pg.map(lab).join("")}</div>`).join("")}`;
    $("#pr").onclick = () => print();
  }

  // ------------------------------------------------------------------ korisnici (samo administrator)
  function genPassword() {
    const a = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    const r = crypto.getRandomValues(new Uint32Array(10));
    return Array.from(r, (x) => a[x % a.length]).join("");
  }
  async function viewUsers() {
    if (!API.isAdmin()) { page(`<div class="card">Ova stranica je samo za administratore.</div>`, true); return; }
    const users = (await API.users("list")).users.sort((a, b) => (a.name || a.email).localeCompare(b.name || b.email, "hr"));
    const created = sessionStorage.getItem("noviKorisnik"); sessionStorage.removeItem("noviKorisnik");
    const nc = created ? JSON.parse(created) : null;
    page(`<h1>Korisnici <span class="muted small">(${users.length})</span></h1>
      ${nc ? `<div class="card" style="border-color:#22a052"><h2>✅ Račun je otvoren</h2><p>Pošaljite kolegi ove podatke:</p>
        <pre id="cred" style="white-space:pre-wrap;background:#f6f7f9;padding:10px;border-radius:8px">Aplikacija: ${h(baseUrl())}
E-mail: ${h(nc.email)}
Privremena lozinka: ${h(nc.password)}
Nakon prve prijave: Postavke → upisati ime i promijeniti lozinku.</pre>
        <button class="sec" id="copy">Kopiraj</button></div>` : ""}
      <form class="card" id="fNew"><h2>Novi korisnik</h2>
        <div class="row"><div><label>Ime i prezime</label><input name="name" required></div><div><label>E-mail</label><input name="email" type="email" required autocomplete="off"></div></div>
        <label>Privremena lozinka</label><div class="row"><input name="password" value="${genPassword()}" minlength="8" required autocomplete="off"><button type="button" class="sec u" id="gen" style="flex:0 0 auto">Nova</button></div>
        <label style="display:flex;gap:8px;align-items:center;color:var(--ink)"><input type="checkbox" name="admin" style="width:auto"> Administrator (može upravljati korisnicima, brisati projekte i označavati fakturiranje)</label>
        <button class="big">Otvori račun</button></form>
      <div class="tablewrap"><table>
        <tr><th>Ime</th><th>E-mail</th><th>Uloga</th><th>Zadnja prijava</th><th>Status</th><th></th></tr>
        ${users.map((u) => `<tr data-id="${h(u.id)}"><td><b>${h(u.name || "—")}</b>${u.me ? ' <span class="muted small">(vi)</span>' : ""}</td><td>${h(u.email)}</td>
          <td>${u.admin ? '<span class="ps ps-fakt">administrator</span>' : "korisnik"}</td><td class="nw">${u.last_sign_in_at ? fmtTs(u.last_sign_in_at) : '<span class="muted">nikad</span>'}</td>
          <td>${u.blocked ? '<span class="pill" style="background:var(--errbg);color:var(--err)">blokiran</span>' : '<span class="pill yes">aktivan</span>'}</td>
          <td style="white-space:nowrap">${u.me ? "" : `<select class="act" style="width:auto;padding:6px">
            <option value="">Radnja…</option><option value="password">Nova privremena lozinka</option><option value="name">Promijeni ime</option>
            <option value="admin">${u.admin ? "Ukloni administratora" : "Postavi za administratora"}</option>
            <option value="block">${u.blocked ? "Odblokiraj" : "Blokiraj pristup"}</option><option value="delete">Obriši račun</option></select>`}</td></tr>`).join("")}
      </table></div>
      <p class="muted small" style="margin-top:10px">Brisanjem računa unosi tog korisnika ostaju u povijesti s njegovim imenom. Blokiranje je privremeno i može se poništiti.</p>`);
    if (nc) $("#copy").onclick = () => navigator.clipboard.writeText($("#cred").textContent).then(() => { $("#copy").textContent = "Kopirano ✓"; });
    $("#gen").onclick = () => { $("#fNew").password.value = genPassword(); };
    onSubmit($("#fNew"), async (fd) => {
      const body = { name: fd.get("name").trim(), email: fd.get("email").trim(), password: fd.get("password"), admin: !!fd.get("admin") };
      await API.users("create", body);
      sessionStorage.setItem("noviKorisnik", JSON.stringify({ email: body.email, password: body.password }));
      viewUsers().catch(showError);
    });
    $$("select.act").forEach((sel) => sel.onchange = async () => {
      const tr = sel.closest("tr"), u = users.find((x) => x.id === tr.dataset.id), act = sel.value;
      sel.value = "";
      try {
        if (act === "password") {
          const pw = prompt(`Nova privremena lozinka za ${u.email} (min. 8 znakova):`, genPassword());
          if (!pw) return;
          await API.users("password", { id: u.id, password: pw });
          sessionStorage.setItem("noviKorisnik", JSON.stringify({ email: u.email, password: pw }));
        } else if (act === "name") {
          const n = prompt(`Ime i prezime za ${u.email}:`, u.name || ""); if (n == null) return;
          await API.users("name", { id: u.id, name: n });
        } else if (act === "admin") {
          if (!confirm(u.admin ? `Ukloniti administratorska prava korisniku ${u.email}?` : `Dati administratorska prava korisniku ${u.email}?`)) return;
          await API.users("admin", { id: u.id, admin: !u.admin });
        } else if (act === "block") {
          if (!confirm(u.blocked ? `Odblokirati ${u.email}?` : `Blokirati pristup za ${u.email}?`)) return;
          await API.users("block", { id: u.id, blocked: !u.blocked });
        } else if (act === "delete") {
          if (!confirm(`Trajno obrisati račun ${u.email}? Njegovi unosi ostaju u povijesti.`)) return;
          await API.users("delete", { id: u.id });
        } else return;
        if (act !== "password") flash("Spremljeno.");
        viewUsers().catch(showError);
      } catch (e) { showError(e); }
    });
  }

  // ------------------------------------------------------------------ postavke
  async function viewSettings() {
    const tests = await API.testTypes(true);
    const me = API.me();
    page(`<h1>Postavke</h1>
      <div class="card"><h2>Moj račun</h2><p class="muted small">${h(me.email)}${API.isAdmin() ? ` · <span class="pill yes">administrator</span> · <a href="#/korisnici">Korisnici</a>` : ""}</p>
        <form id="fName"><label>Ime koje se prikazuje uz unose</label><div class="row"><input name="name" value="${h(me.name)}" required><button class="u">Spremi</button></div></form>
        <p style="margin-top:12px"><a class="btn sec" href="#/lozinka">Promijeni lozinku</a> <button class="sec" id="out">Odjava</button></p></div>
      <div class="card"><h2>Vrste ispitivanja</h2><p class="muted small">Nude se kao izbor kod upisa ispitivanja.
        <b>Sakrij</b> — vrsta se više ne nudi, ali ostaje u filtru popisa. <b>Obriši</b> — vrsta nestaje s popisa.
        Ni jedno ni drugo ne mijenja povijest kondenzatora: već upisana ispitivanja ostaju zapisana.
        <b>Uredi</b> — promjena naziva (po želji i u dosadašnjim upisima) i faktora napona za kalkulator kompenzacije (ispitni napon = faktor × U<sub>n</sub>).</p>
        <table class="ttypes">${tests.map((t) => `<tr class="${t.active ? "" : "off"}"><td>${h(t.name)}${t.voltage_factor != null ? ` <span class="muted small">· ${String(t.voltage_factor).replace(".", ",")} × Un</span>` : ""}${t.active ? "" : ' <span class="pill no">skriveno</span>'}</td>
          <td class="nw" style="width:1%"><button class="sec" data-ed="${t.id}" data-n="${h(t.name)}" data-vf="${t.voltage_factor == null ? "" : String(t.voltage_factor).replace(".", ",")}">✏️ Uredi</button><button class="sec" data-t="${t.id}" data-a="${t.active ? 0 : 1}">${t.active ? "Sakrij" : "Ponovno prikaži"}</button>
          <button class="danger" data-del="${t.id}" data-n="${h(t.name)}" title="Obriši">🗑 Obriši</button></td></tr>`).join("") || `<tr><td class="muted">Nema vrsta ispitivanja.</td></tr>`}</table>
        <form id="fAdd" style="margin-top:10px"><div class="row"><input name="name" placeholder="Nova vrsta ispitivanja" required><button class="u">Dodaj</button></div></form></div>
      <div class="card"><h2>Oprema i prostor</h2><p class="muted small" style="margin-top:0">Izvori, prigušnice, transformatori, kondenzatori za dotjerivanje, prostor i ostala oprema — za plan ispitivanja i kalkulator kompenzacije.</p>
        <a class="btn sec" href="#/oprema">Otvori popis opreme →</a></div>
      <div class="card"><h2>Sigurnosna kopija</h2><p class="muted small">Preuzmite sve podatke (kondenzatori, projekti, povijest) u Excel i spremite u OneDrive mapu — preporuka jednom tjedno.</p>
        <button id="all">⬇ Preuzmi sve u Excel</button></div>
      <div class="card"><h2>QR kodovi</h2><p class="small">Naljepnice vode na: <code>${h(qrUrl("K00001"))}</code></p>
        <div style="width:160px">${qrSvg(qrUrl("TEST"))}</div><p class="muted small">Testni kod — skeniran mobitelom treba otvoriti aplikaciju.</p></div>`, true);
    onSubmit($("#fName"), async (fd) => { await API.setName(fd.get("name").trim()); flash("Ime spremljeno."); viewSettings().catch(showError); });
    onSubmit($("#fAdd"), async (fd) => { await API.addTestType(fd.get("name").trim()); viewSettings().catch(showError); });
    $$("button[data-t]").forEach((b) => (b.onclick = async () => { await API.setTestType(Number(b.dataset.t), b.dataset.a === "1"); viewSettings().catch(showError); }));
    $$("button[data-ed]").forEach((b) => (b.onclick = async () => {
      try {
        const id = Number(b.dataset.ed), name = b.dataset.n, vf = b.dataset.vf, n = await API.testUsage(name);
        const tr = b.closest("tr");
        tr.innerHTML = `<td colspan="2"><form class="ttedit"><label>Naziv ispitivanja</label><input name="name" value="${h(name)}" required maxlength="100">
          <label>Faktor napona za kalkulator kompenzacije (× U<sub>n</sub>, prazno = nije upisan)</label><input name="vf" value="${h(vf)}" inputmode="decimal" placeholder="npr. 1,1" style="max-width:10em">
          ${n ? `<label class="chk"><input type="checkbox" name="hist" checked> Promijeni naziv i u dosadašnjim upisima u povijesti kondenzatora (${n})</label>` : ""}
          <div class="row" style="margin-top:8px"><button type="button" class="sec" data-cancel>Odustani</button><button>Spremi</button></div></form></td>`;
        const f = $("form", tr), inp = $("input[name=name]", f);
        inp.focus(); inp.select();
        $("[data-cancel]", f).onclick = () => viewSettings().catch(showError);
        onSubmit(f, async (fd) => {
          const nn = fd.get("name").trim().replace(/\s+/g, " ");
          if (!nn) throw new Error("Upišite naziv.");
          const vfs = String(fd.get("vf") || "").trim(), nvf = vfs === "" ? null : num(vfs);
          if (vfs !== "" && !(nvf > 0)) throw new Error("Faktor napona mora biti broj veći od 0 (npr. 1,1) ili prazno.");
          if (vfs !== vf) await API.setTestFactor(id, nvf);
          if (nn === name) { flash("Spremljeno."); return viewSettings().catch(showError); }
          if (tests.some((t) => t.id !== id && t.name.toLowerCase() === nn.toLowerCase())) throw new Error(`Vrsta „${nn}” već postoji.`);
          await API.renameTestType(id, name, nn, !!fd.get("hist"));
          flash(`Preimenovano: ${name} → ${nn}${fd.get("hist") ? ` (i u ${n} upisa u povijesti)` : ""}.`);
          viewSettings().catch(showError);
        });
      } catch (err) { showError(err); }
    }));
    $$("button[data-del]").forEach((b) => (b.onclick = async () => {
      try {
        const name = b.dataset.n, n = await API.testUsage(name);
        const msg = `Obrisati vrstu ispitivanja „${name}”?` + (n ? `\n\nUpisana je ${n} put(a) u povijesti kondenzatora — ti zapisi ostaju, samo se vrsta više neće nuditi.` : "");
        if (!confirm(msg)) return;
        await API.deleteTestType(Number(b.dataset.del));
        flash(`Obrisano: ${name}.`); viewSettings().catch(showError);
      } catch (err) { showError(err); }
    }));
    $("#out").onclick = async () => { await API.signOut(); go("#/login"); };
    $("#all").onclick = () => exportAll().catch(showError);
  }

  // ------------------------------------------------------------------ usmjeravanje
  // modul opreme i kalkulatora kompenzacije (js/komp.js); bez njega aplikacija radi kao prije
  const KM = window.KompModul ? window.KompModul({ h, $, $$, page, flash, showError, go, params, fmtD, today, API }) : null;

  async function route() {
    const path = (location.hash.replace(/^#/, "").split("?")[0]) || "/";
    if (!API.configured) return viewSetup();
    if (path === "/login") return viewLogin();
    if (!API.me()) { sessionStorage.setItem("afterLogin", location.hash || "#/"); return viewLogin(); }
    let m;
    try {
      if (path === "/") await viewDashboard();
      else if ((m = path.match(/^\/k\/([^/]+)\/uredi$/))) await viewEdit(decodeURIComponent(m[1]));
      else if ((m = path.match(/^\/k\/(.+)$/))) {
        if (decodeURIComponent(m[1]).toUpperCase() === "TEST") { flash("QR kod radi — mobitel je otvorio aplikaciju."); return go("#/skeniraj"); }
        await viewCap(decodeURIComponent(m[1]));
      }
      else if ((m = path.match(/^\/p\/(\d+)$/))) await viewProject(Number(m[1]));
      else if (path === "/plan") await viewPlan();
      else if (path === "/oprema" && KM) await KM.viewOprema();
      else if (path === "/kompenzacija" && KM) await KM.viewKomp();
      else if (path === "/kondenzatori") await viewCaps();
      else if (path === "/naljepnice") await viewLabels();
      else if (path === "/ispis") await viewPrint();
      else if (path === "/skeniraj") await viewScan();
      else if (path === "/trazi") await viewSearch();
      else if (path === "/postavke") await viewSettings();
      else if (path === "/korisnici") await viewUsers();
      else if (path === "/lozinka") viewSetPassword();
      else go("#/");
    } catch (err) {
      page(`<div class="card"><h2>Nešto nije u redu</h2><p>${h(err.message || err)}</p>
        <p class="muted small">Ako se ovo ponavlja: provjerite internetsku vezu. Na besplatnom Supabase planu projekt se uspava nakon 7 dana neaktivnosti — administrator ga budi u Supabase sučelju (Restore).</p>
        <button onclick="location.reload()">Pokušaj ponovno</button></div>`, true);
      console.error(err);
    }
  }

  async function start() {
    // poveznice iz e-maila (poziv / nova lozinka) nose ?type=… ili #…type=…
    const hashType = new URLSearchParams(location.hash.replace(/^#/, "")).get("type");
    const qs = new URLSearchParams(location.search);
    const code = qs.get("k");
    if (!API.configured) return viewSetup();
    try { await API.session(); } catch (e) { console.error(e); }
    if (code) { history.replaceState(null, "", location.pathname + "#/k/" + encodeURIComponent(code.toUpperCase())); }
    else if ((hashType === "invite" || hashType === "recovery") && API.me()) { history.replaceState(null, "", location.pathname + "#/lozinka"); }
    else if (/access_token=/.test(location.hash)) { history.replaceState(null, "", location.pathname + "#/"); }
    window.addEventListener("hashchange", route);
    route();
  }
  start();
})();
