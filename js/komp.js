// Oprema laboratorija i kalkulator kompenzacije (prenesen iz samostalne stranice „Kompenzacija kondenzatora”).
// Aplikacija ga učitava kao modul: window.KompModul(U) → { viewOprema, viewKomp, kompLine, RGROUP, groupOf }.
// Bez ove datoteke aplikacija radi i dalje (bez stranica Oprema i Kompenzacija).
window.KompModul = function (U) {
  "use strict";
  const { h, $, $$, page, flash, showError, go, params, fmtD, today, API } = U;
  const esc = h;
  const num = (v) => { const x = parseFloat(String(v == null ? "" : v).replace(",", ".")); return isFinite(x) ? x : 0; };
  const nf = (x, d = 2) => (isFinite(x) ? x.toLocaleString("hr-HR", { maximumFractionDigits: d }) : "—");

  // ------------------------------------------------------------------ skupine opreme
  const CHAR = [["oboje", "induktivno i kapacitivno"], ["ind", "samo induktivno"], ["kap", "samo kapacitivno"]];
  const SER = [["par", "samo paralelno"], ["ser", "smiju i sekundari u seriji"]];
  const GROUPS = [
    { key: "prostor", title: "Prostor", kind: "prostor", calc: null, cols: [],
      hint: "Kavezi, ispitna polja i sl. Koriste se samo u planu ispitivanja (provjera preklapanja). Obično 1 komad." },
    { key: "source", title: "Izvori", kind: "oprema", calc: "source",
      cols: [["Umax", "U max [V]"], ["Imax", "I max [A]"], ["Smax", "S max [kVA]"], ["fmin", "f min [Hz]"], ["fmax", "f max [Hz]"], ["char", "Opterećenje izvora", CHAR]],
      hint: "Više komada istog izvora računa se kao paralelni spoj: zbrajaju se najveća struja i snaga, napon ostaje isti. Kalkulator uzima najmanji broj izvora koji je dovoljan." },
    { key: "reactor", title: "Prigušnice", kind: "oprema", calc: "reactor",
      cols: [["L", "Inductance / Induktivitet [mH]"], ["taps", "Taps / Odcjepi [mH]", "t"], ["I", "Current / Struja [A]"], ["U", "Voltage / Napon [kV]"], ["Q", "Q-factor / Faktor dobrote"]],
      hint: "Odcjepi: raspon „100-1200/100” (od–do/korak) ili popis „300; 600; 1200”, u mH. Prazno = bez odcjepa. Induktivitet je puni (najveći); nazivna struja vrijedi za sve odcjepe, a dopušteni napon na odcjepu je U × L<sub>odcjep</sub>/L. Faktor dobrote Q = ωL/R (gubici P = Q<sub>L</sub>/Q); prazno = 100." },
    { key: "transformer", title: "Međutransformatori (step-up)", kind: "oprema", calc: "transformer",
      cols: [["U1", "U1 [V]"], ["I1", "I1 [A]"], ["U2", "U2 / odcjepi [V]", "t"], ["I2", "I2 [A]"], ["ser", "Više komada", SER]],
      hint: "Spajaju se između izvora i kruga. U2: jedan napon ili odcjepi „800; 1200; 1600”. I2 prazno = računa se iz snage U1 × I1 / U2. Više komada: primari paralelno; sekundari paralelno ili, ako je dopušteno, u seriji. Pretpostavka: idealni transformator." },
    { key: "cap", title: "Kondenzatori za dotjerivanje", kind: "oprema", calc: "cap", inPlan: false,
      cols: [["C", "Capacitance / Kapacitet [µF]"], ["U", "Voltage / Napon [kV]"], ["I", "Current / Struja [A]"]],
      hint: "Kalkulator ih dodaje uz uzorak kad to smanji opterećenje izvora. „U planu” je isključeno da ne zatrpaju odabir opreme u projektu — kalkulator ih ipak upisuje u projekt kad su dio odabrane varijante." },
    { key: "ostalo", title: "Ostala oprema", kind: "oprema", calc: null, cols: [],
      hint: "Oprema koja ne ulazi u proračun kompenzacije (mjerni uređaji, osciloskopi, analizatori…), samo u plan ispitivanja." },
  ];
  const groupOf = (r) => (r.kind === "prostor" ? "prostor" : r.calc || "ostalo");
  const RGROUP = Object.fromEntries(GROUPS.map((g) => [g.key, g.title]));
  const BKEY = "kondenzatori.komp.zauzeto";
  const addDays = (iso, n) => { const d = new Date(iso + "T00:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
  // polje za datum dd.mm.yyyy — isti oblik kao u aplikaciji (app.js obrađuje upis i kalendar), ISO datum u skrivenom polju name
  const dateIn = (name, iso) => `<span class="dfield"><input type="text" class="dtext" value="${fmtD(iso)}" placeholder="dd.mm.yyyy" inputmode="decimal" autocomplete="off"><span class="dpick" aria-hidden="true">📅</span><input type="date" class="dnat" tabindex="-1" aria-label="Kalendar" value="${iso || ""}"><input type="hidden" name="${name}" value="${iso || ""}"></span>`;

  // ------------------------------------------------------------------ stranica Oprema
  const pick = (r) => ({ name: r.name, kind: r.kind, calc: r.calc || null, specs: r.specs || {}, qty: Number(r.qty) || 1, notes: r.notes || "", active: r.active !== false, in_plan: r.in_plan !== false });
  let dirtyEq = false;
  window.addEventListener("beforeunload", (e) => { if (dirtyEq && location.hash.startsWith("#/oprema")) e.preventDefault(); });
  window.addEventListener("hashchange", () => { if (!location.hash.startsWith("#/oprema")) dirtyEq = false; });

  async function viewOprema() {
    const [res, needs] = await Promise.all([API.resources(true), API.needs()]);
    const use = new Map(); needs.forEach((n) => use.set(n.resource_id, (use.get(n.resource_id) || 0) + 1));
    const orig = new Map(res.map((r) => [r.id, JSON.stringify(pick(r))]));
    let seq = 0;
    const rows = res.map((r) => ({ ...pick(r), id: r.id, _k: ++seq, specs: { ...(r.specs || {}) } }));
    const removed = [];
    dirtyEq = false;
    const focusG = params().get("g");
    page(`<h1>Oprema i prostor</h1>
      <div class="card eqtop"><p class="muted small" style="margin-top:0">Jedan popis za plan ispitivanja i kalkulator kompenzacije.
        <b>Kom</b> — koliko ih laboratorij ima (u planu: koliko projekata ih može istodobno koristiti; u kalkulatoru: koliko se komada smije spojiti).
        <b>U planu</b> — nudi se kod odabira opreme u projektu. <b>Aktivno</b> — isključeno = privremeno nedostupno (ne nudi se ni u planu ni u kalkulatoru).</p>
        <div class="bar"><button id="eqsave">Spremi izmjene</button><span class="status" id="eqst">Sve izmjene su spremljene.</span>
          <a class="btn sec" href="#/kompenzacija">🧮 Kalkulator kompenzacije</a></div></div>
      <div id="eqwrap"></div>`);
    const wrap = $("#eqwrap"), st = $("#eqst");
    const mark = () => { dirtyEq = true; st.textContent = "Ima nespremljenih izmjena — kliknite „Spremi izmjene”."; st.classList.add("bad"); };
    const cell = (r, [k, , ty]) => Array.isArray(ty)
      ? `<td><select data-k="${r._k}" data-s="${k}">${ty.map(([v, l]) => `<option value="${v}" ${(r.specs[k] || ty[0][0]) === v ? "selected" : ""}>${l}</option>`).join("")}</select></td>`
      : `<td><input data-k="${r._k}" data-s="${k}" value="${esc(r.specs[k] == null ? "" : r.specs[k])}" ${ty ? 'style="width:9em"' : 'inputmode="decimal" class="numin"'}></td>`;
    const render = () => {
      wrap.innerHTML = GROUPS.map((g) => {
        const rs = rows.filter((r) => groupOf(r) === g.key);
        return `<section class="card eqg" id="g-${g.key}"><h2>${g.title} <span class="muted small">(${rs.length})</span></h2><p class="hint">${g.hint}</p>
          <div class="tablewrap"><table class="eq"><thead><tr><th>Name / Naziv</th>${g.cols.map((c) => `<th>${c[1]}</th>`).join("")}<th>Kom</th><th>Napomena</th><th title="Nudi se u planu ispitivanja projekta">U planu</th><th title="Isključeno = privremeno nedostupno">Aktivno</th><th></th></tr></thead>
          <tbody>${rs.map((r) => `<tr class="${r.active ? "" : "off"}"><td><input data-k="${r._k}" data-f="name" value="${esc(r.name)}" style="min-width:19em"></td>${g.cols.map((c) => cell(r, c)).join("")}
            <td><input data-k="${r._k}" data-f="qty" value="${r.qty}" inputmode="numeric" class="numin" style="width:4.2em"></td>
            <td><input data-k="${r._k}" data-f="notes" value="${esc(r.notes)}" style="min-width:10em"></td>
            <td class="c"><input type="checkbox" data-k="${r._k}" data-f="in_plan" ${r.in_plan ? "checked" : ""}></td>
            <td class="c"><input type="checkbox" data-k="${r._k}" data-f="active" ${r.active ? "checked" : ""}></td>
            <td><button type="button" class="x" data-del="${r._k}" title="Obriši s popisa">✕</button></td></tr>`).join("") || `<tr><td colspan="${g.cols.length + 6}" class="muted">Prazno.</td></tr>`}</tbody></table></div>
          <button type="button" class="x add" data-add="${g.key}">+ Dodaj (${g.title.toLowerCase()})</button></section>`;
      }).join("");
    };
    render();
    if (focusG && $("#g-" + focusG)) $("#g-" + focusG).scrollIntoView();
    const rowOf = (k) => rows.find((r) => r._k === Number(k));
    wrap.addEventListener("input", (e) => {
      const d = e.target.dataset, r = d.k && rowOf(d.k); if (!r) return;
      if (d.s) r.specs[d.s] = e.target.value;
      else if (d.f === "qty") r.qty = e.target.value;
      else if (d.f === "in_plan" || d.f === "active") { r[d.f] = e.target.checked; if (d.f === "active") e.target.closest("tr").classList.toggle("off", !r.active); }
      else r[d.f] = e.target.value;
      mark();
    });
    wrap.addEventListener("click", (e) => {
      const a = e.target.closest("[data-add]"), d = e.target.closest("[data-del]");
      if (a) {
        const g = GROUPS.find((x) => x.key === a.dataset.add);
        const specs = Object.fromEntries(g.cols.map(([k, , ty]) => [k, Array.isArray(ty) ? ty[0][0] : ""]));
        rows.push({ id: null, _k: ++seq, name: "", kind: g.kind, calc: g.calc, specs, qty: 1, notes: "", active: true, in_plan: g.inPlan !== false });
        render(); mark();
        const ins = $$(`#g-${g.key} input[data-f=name]`); if (ins.length) ins[ins.length - 1].focus();
      } else if (d) {
        const r = rowOf(d.dataset.del), n = r.id ? use.get(r.id) || 0 : 0;
        if (n && !confirm(`„${r.name}” je odabrano u ${n} projekt(a) — brisanjem nestaje i iz njih.\n\nAko je samo privremeno nedostupno, radije isključite „Aktivno”.\n\nObrisati?`)) return;
        rows.splice(rows.indexOf(r), 1); if (r.id) removed.push(r);
        render(); mark();
      }
    });
    $("#eqsave").onclick = async () => {
      const btn = $("#eqsave");
      try {
        const names = new Set();
        for (const r of rows) {
          r.name = String(r.name).trim().replace(/\s+/g, " ");
          if (!r.name) throw new Error(`U skupini „${RGROUP[groupOf(r)]}” jedan redak nema naziv.`);
          const q = Math.round(num(r.qty));
          if (!(q >= 1)) throw new Error(`„${r.name}”: broj komada mora biti barem 1.`);
          r.qty = q;
          const key = r.name.toLowerCase();
          if (names.has(key)) throw new Error(`Naziv „${r.name}” se ponavlja — nazivi moraju biti različiti.`);
          names.add(key);
        }
        btn.disabled = true; st.textContent = "Spremam…";
        for (const r of removed) await API.deleteResource(r.id);
        let ch = 0;
        for (const r of rows) {
          const f = pick(r);
          if (!r.id) { await API.saveResource(null, f); ch++; }
          else if (JSON.stringify(f) !== orig.get(r.id)) { await API.saveResource(r.id, f); ch++; }
        }
        dirtyEq = false;
        flash(ch || removed.length ? `Spremljeno (${ch} izmijenjeno/dodano${removed.length ? `, ${removed.length} obrisano` : ""}).` : "Nije bilo izmjena.");
        viewOprema().catch(showError);
      } catch (err) { btn.disabled = false; st.textContent = err.message || String(err); st.classList.add("bad"); }
    };
  }

  // ------------------------------------------------------------------ proračun (iz kalkulatora, nepromijenjena logika)
  function taps(x) {
    const L = num(x.L), t = String(x.taps || "").trim(); if (!t) return [L]; const v = [];
    for (const p of t.split(/[;\s]+/).filter(Boolean)) {
      const m = p.match(/^([\d.,]+)-([\d.,]+)\/([\d.,]+)$/);
      if (m) { const a = num(m[1]), b = num(m[2]), st = num(m[3]); if (st > 0) for (let y = a; y <= b + st * 1e-6 && v.length < 100; y += st) v.push(Math.round(y * 1e6) / 1e6); }
      else if (num(p) > 0) v.push(num(p));
    }
    const u = [...new Set(v.filter((y) => y > 0 && (!L || y <= L * 1.000001)))].sort((a, b) => a - b); return u.length ? u : [L];
  }
  function variants(x, isL) {
    if (!isL) return [x]; const L = num(x.L), T = taps(x);
    if (T.length === 1 && T[0] === L) return [x];
    return T.map((t) => ({ ...x, L: t, U: L ? num(x.U) * t / L : num(x.U), tap: t, name: `${x.name} (odcjep ${String(t).replace(".", ",")} mH)` }));
  }
  function opts(list, Ut, isL) {
    return list.filter((x) => num(x.qty) >= 1 && num(isL ? x.L : x.C) > 0 && num(x.U) > 0).map((x0) => {
      const q = Math.floor(num(x0.qty)), o = [{ x: x0, n: 0, m: 0 }];
      for (const x of variants(x0, isL)) {
        const n0 = Math.max(1, Math.ceil(Ut / (num(x.U) * 1e3) - 1e-9));
        for (let n = n0; n <= q; n++) for (let m = 1; m * n <= q; m++) o.push({ x, n, m });
      }
      return o;
    });
  }
  function combos(per, lim) {
    let res = [[]], cut = false;
    for (const o of per) {
      const nx = [];
      outer: for (const r of res) for (const a of o) { if (nx.length >= lim) { cut = true; break outer; } nx.push(a.m ? [...r, a] : r); }
      res = nx;
    }
    return { res, cut };
  }
  const pcs = (c) => c.reduce((s, a) => s + a.n * a.m, 0);
  function ev(rc, kc, mode, c) {
    const w = c.w, Ut = c.Ut, Ca = kc.reduce((s, a) => s + a.m * num(a.x.C) / a.n, 0) * 1e-6, Ct = c.Cd + Ca;
    const B = rc.reduce((s, a) => s + a.m / (a.n * w * num(a.x.L) * 1e-3), 0);
    if (mode === "ser" && !B) return null;
    const I = Ut * w * Ct, Ub = mode === "par" ? Ut : I / B; let P = 0; const loads = [];
    for (const a of rc) {
      const Ib = Ub / (a.n * w * num(a.x.L) * 1e-3); P += a.m * Ub * Ib / (num(a.x.Q) || 100);
      loads.push({ a, k: "L", Uu: Ub / a.n, Iu: Ib, rU: Ub / a.n / (num(a.x.U) * 1e3), rI: num(a.x.I) ? Ib / num(a.x.I) : 0 });
    }
    for (const a of kc) {
      const Iu = Ut * w * num(a.x.C) * 1e-6 / a.n;
      loads.push({ a, k: "C", Uu: Ut / a.n, Iu, rU: Ut / a.n / (num(a.x.U) * 1e3), rI: num(a.x.I) ? Iu / num(a.x.I) : 0 });
    }
    let Us, Is, net;
    if (mode === "par") { net = Ut * Ut * (w * Ct - B); Us = Ut; Is = Math.hypot(net, P) / Ut; }
    else { const dU = Ub - Ut; Is = I; Us = Math.hypot(dU, P / I); net = -dU * I; }
    return { mode, rc, kc, Ca, Ct, B, Ub, Us, Is, S: Us * Is, P, net, I, loads, lw: Math.max(0, ...loads.map((l) => Math.max(l.rU, l.rI))), pieces: pcs(rc) + pcs(kc) };
  }
  function tcList(S, sel) {
    const L = sel === "auto" || sel === "none" ? [null] : []; if (sel === "none") return L;
    S.transformers.forEach((t, i) => {
      if (sel !== "auto" && +sel !== i) return;
      const U1 = num(t.U1), I1 = num(t.I1), q = Math.floor(num(t.qty)); if (!(U1 > 0) || q < 1) return;   // q = slobodnih komada
      for (const U2 of String(t.U2 || "").split(/[;\s]+/).map(num).filter((x) => x > 0)) {
        const I2 = num(t.I2) || (I1 ? U1 * I1 / U2 : 0);
        for (let k = 1; k <= q; k++) { L.push({ t, U1, I1, U2, I2, k, ser: false }); if (k > 1 && t.ser === "ser") L.push({ t, U1, I1, U2, I2, k, ser: true }); }
      }
    });
    return L;
  }
  function fin(b, tc, c) {
    let Up = b.Us, Ip = b.Is, tl = null;
    if (tc) {
      const U2r = tc.U2 * (tc.ser ? tc.k : 1), a = U2r / tc.U1, I2r = tc.I2 * (tc.ser ? 1 : tc.k), I1r = tc.I1 * tc.k; Up = b.Us / a; Ip = b.Is * a;
      tl = { k: "T", tc, Uu: b.Us, Iu: b.Is, rU: b.Us / U2r, rI: Math.max(I2r ? b.Is / I2r : 0, I1r ? Ip / I1r : 0) };
    }
    const Sv = b.S, s = c.src, mg = c.mg, lr = (x, l) => (l > 0 ? x / l / mg : 0);
    const Qs = Math.max(1, Math.floor(num(s.qty)) || 1), Im = num(s.Imax), Sm = num(s.Smax) * 1e3;
    const units = Math.min(Qs, Math.max(1, Im ? Math.ceil(Ip / (Im * mg) - 1e-9) : 1, Sm ? Math.ceil(Sv / (Sm * mg) - 1e-9) : 1));
    const sr = [["U izvora", Up, num(s.Umax), "V", 1], ["I izvora", Ip, Im * units, "A", 1], ["S izvora", Sv, Sm * units, "kVA", 1e3]].map(([n, v, l, u, d]) => ({ n, v, l, u, d, r: lr(v, l) }));
    const charBad = (s.char === "ind" && b.net > 0.02 * Sv) || (s.char === "kap" && b.net < -0.02 * Sv);
    const worst = Math.max(b.lw, tl ? Math.max(tl.rU, tl.rI) : 0, ...sr.map((x) => x.r));
    return Object.assign({}, b, { tc, Up, Ip, sr, units, charBad, worst, ok: worst <= 1 && !charBad, loads: tl ? [tl, ...b.loads] : b.loads, pieces: b.pieces + (tc ? tc.k : 0) });
  }
  const SC = { Sref: 1 };
  const sc = (r) => (r.ok ? r.S / SC.Sref + 0.03 * r.pieces + 0.05 * (r.units - 1) : 1e12 * (1 + r.worst + (r.charBad ? 1 : 0)));
  function best(b, TC, c) { let o = null, v = Infinity; for (const tc of TC) { const r = fin(b, tc, c), x = sc(r); if (x < v) { v = x; o = r; } } return o; }
  // dodatni kondenzatori: za svaki ukupni kapacitet (razlučivost 0,25 %) kombinacija s najmanje komada, samo unutar nazivnog U i I
  function capList(S, Ut, w) {
    let M = new Map([["z", { C: 0, p: 0, prev: null, a: null }]]);
    for (const x of S.caps) {
      const q = Math.floor(num(x.qty)), C = num(x.C), Un = num(x.U) * 1e3, I = num(x.I); if (!(q >= 1 && C > 0 && Un > 0)) continue;
      const op = [], n0 = Math.max(1, Math.ceil(Ut / Un - 1e-9));
      for (let n = n0; n <= q; n++) { if (I && Ut * w * C * 1e-6 / n > I) continue; for (let m = 1; m * n <= q; m++) op.push({ x, n, m }); }
      if (!op.length) continue; const N = new Map(M);
      for (const e of M.values()) for (const a of op) {
        const Cn = e.C + a.m * C / a.n, p = e.p + a.m * a.n, key = Math.round(Math.log(Cn) * 400), o = N.get(key);
        if (!o || p < o.p) N.set(key, { C: Cn, p, prev: e, a });
      }
      M = N;
    }
    return [...M.values()].sort((a, b) => a.C - b.C);
  }
  function kOf(e) { if (!e.k) { const k = []; for (let t = e; t && t.a; t = t.prev) k.unshift(t.a); e.k = k; } return e.k; }
  const tcName = (tc) => (tc ? `${tc.t.name}, ${nf(tc.U1, 0)}/${nf(tc.U2 * (tc.ser ? tc.k : 1), 0)} V${tc.k > 1 ? (tc.ser ? `, ${tc.k} kom (sekundari u seriji)` : `, ${tc.k} kom paralelno`) : ""}` : "");
  function solve(S, I) {
    const Cd = num(I.c) * 1e-6, Un = num(I.un), f = num(I.fr), k = num(I.k);
    const Ut = (num(I.ut) || k * Un) * 1e3, src = S.sources[I.src];
    if (!(Cd > 0 && Ut > 0 && f > 0)) return { err: "Upišite kapacitet, napon i frekvenciju." };
    const TC = tcList(S, I.trf), tSel = S.transformers[I.trf];
    if (I.trf !== "auto" && I.trf !== "none" && !TC.length) return { err: tSel && num(tSel.qty) < 1 ? `Svi komadi transformatora „${tSel.name}” označeni su kao zauzeti.` : "Odabrani transformator nema ispravno upisan U1 i U2." };
    if (!src) return { err: "Na popisu opreme nema aktivnog izvora — dodajte ga na stranici Oprema." };
    if (num(src.qty) < 1) return { err: `Svi komadi izvora „${src.name}” označeni su kao zauzeti — odaberite drugi izvor ili oslobodite komad u „Zauzeta oprema”.` };
    const w = 2 * Math.PI * f, c = { Cd, Ut, w, src, mg: 1 - num(I.mg) / 100 };
    if (c.mg <= 0) c.mg = 1;
    const R = combos(opts(S.reactors, Ut, 1), 80000), KK = capList(S, Ut, w);
    SC.Sref = num(src.Smax) * 1e3 || Ut * Ut * w * Cd;
    const modes = I.mode === "obje" ? ["par", "ser"] : [I.mode], out = [];
    for (const rc of R.res) {
      const B = rc.reduce((s, a) => s + a.m / (a.n * w * num(a.x.L) * 1e-3), 0), tg = (B / w - Cd) * 1e6;
      let lo = 0, hi = KK.length - 1; while (lo < hi) { const m = (lo + hi) >> 1; if (KK[m].C < tg) lo = m + 1; else hi = m; }
      const js = new Set([0, lo, Math.max(0, lo - 1), Math.min(KK.length - 1, lo + 1)]);
      for (const mode of modes) {
        const b0 = ev(rc, [], mode, c); if (!b0) continue; const r0 = best(b0, TC, c); out.push(r0);
        for (const j of js) {
          if (!KK[j].a) continue; const b = ev(rc, kOf(KK[j]), mode, c); if (!b) continue; const r = best(b, TC, c);
          if ((r.ok && !r0.ok) || (r.ok && r0.ok && r.S < 0.95 * r0.S) || (!r.ok && !r0.ok && r.worst < 0.95 * r0.worst)) out.push(r);
        }
      }
    }
    out.sort((a, b) => sc(a) - sc(b));
    const seen = new Set(), top = [];
    for (const r of out) {
      const key = tcName(r.tc) + r.mode + "|" + r.rc.map((a) => a.x.name + a.n + "x" + a.m).join() + "|" + r.kc.map((a) => a.x.name + a.n + "x" + a.m).join();
      if (!seen.has(key)) { seen.add(key); top.push(r); }
      if (top.length >= 8) break;
    }
    const fOk = !(num(src.fmin) && f < num(src.fmin)) && !(num(src.fmax) && f > num(src.fmax));
    return { c, Ut, Un, f, top, fOk, n: out.length, cut: R.cut, Qd: Ut * Ut * w * Cd, Id: Ut * w * Cd, src };
  }

  // ------------------------------------------------------------------ prikaz rezultata i shema
  const conn = (a) => `${a.n > 1 ? a.n + " u seriji" : "1"}${a.m > 1 ? " × " + a.m + " grane" : ""}`;
  const list = (c) => (c.length ? c.map((a) => `${a.x.L ? dot(a.x) : ""}${esc(a.x.name)}: ${conn(a)}`).join("; ") : "—");
  const pct = (r) => nf(r * 100, 0) + " %";
  const SW = 'fill="none" stroke="currentColor" stroke-width="2"';
  // boje prigušnica po tipu: kineske plavo, ostale redom iz palete
  const RCOLS = ["#d97706", "#15803d", "#7c3aed", "#be185d", "#0e7490"], KIN = "#1d4ed8";
  let RCOL = new Map();
  const setRcol = (list) => { let i = 0; RCOL = new Map(list.map((x) => [x.id, /kine|kina|china|chinese/i.test(x.name) ? KIN : RCOLS[i++ % RCOLS.length]])); };
  const rcol = (x) => RCOL.get(x.id) || "currentColor";
  const dot = (x) => `<i class="rdot" style="background:${rcol(x)}"></i>`;
  const symV = (x, y, t, red, col) => (t === "L" ? `<path d="M${x} ${y - 28}v4${"a6 6 0 0 1 0 12".repeat(4)}v4" fill="none" stroke="${col || "currentColor"}" stroke-width="2.5"/>` : `<path d="M${x} ${y - 28}v23M${x - 12} ${y - 5}h24M${x - 12} ${y + 5}h24M${x} ${y + 5}v23" fill="none" stroke="${red ? "#e4002b" : "currentColor"}" stroke-width="${red ? 3 : 2}"/>`);
  const symH = (x, y, t, col) => (t === "L" ? `<path d="M${x - 28} ${y}h4${"a6 6 0 0 1 12 0".repeat(4)}h4" fill="none" stroke="${col || "currentColor"}" stroke-width="2.5"/>` : `<path d="M${x - 28} ${y}h23M${x - 5} ${y - 12}v24M${x + 5} ${y - 12}v24M${x + 5} ${y}h23" ${SW}/>`);
  const cfg = (a) => [a.n > 1 ? a.n + " u seriji" : "", a.m > 1 ? a.m + " paralelno" : ""].filter(Boolean).join(" × ") || "1 kom";
  function gInfo(a, t) {
    const nm = String(a.x.name), mt = t === "L" ? nm.match(/^(.*) \(odcjep ([^)]+)\)$/) : null;
    const val = t === "L" ? (mt ? mt[2] : nf(num(a.x.L), 4) + " mH") : nf(num(a.x.C), 4) + " µF";
    return { t, n: a.n, m: a.m, l: [mt ? mt[1] : nm, val + " / kom", cfg(a)], no: pieceNos(a), col: t === "L" ? rcol(a.x) : "" };
  }
  // brojevi komada u grupi (prvi slobodni komadi tog tipa); redoslijed: grana po grana, u grani odozgo / slijeva
  const pieceNos = (a) => (a.x.free || []).slice(0, a.n * a.m);
  // struja kroz jednu prigušnicu grupe a (sve prigušnice jedne grane vode istu struju)
  const ipc = (a, r, w) => r.Ub / (a.n * w * num(a.x.L) * 1e-3);
  const tw = (s) => String(s).length * 6.9;
  function schem(r, R) {
    const Us = 56, P = 56, yT = 40;
    const vg = [{ t: "C", n: 1, m: 1, red: 1, l: ["Uzorak", nf(R.c.Cd * 1e6, 4) + " µF", ""] }, ...r.kc.map((a) => gInfo(a, "C")), ...(r.mode === "par" ? r.rc.map((a) => gInfo(a, "L")) : [])];
    vg.forEach((b, i) => { if (b.t === "L") b.I = ipc(r.rc[i - 1 - r.kc.length], r, R.c.w); });
    const bg = r.mode === "ser" ? r.rc.map((a) => Object.assign(gInfo(a, "L"), { I: ipc(a, r, R.c.w) })) : [];
    const rows = bg.reduce((s, b) => s + b.m, 0), maxNb = Math.max(0, ...bg.map((b) => b.n));
    const TL = r.tc ? [r.tc.t.name, `${nf(r.tc.U1, 0)}/${nf(r.tc.U2 * (r.tc.ser ? r.tc.k : 1), 0)} V`, r.tc.k > 1 ? (r.tc.ser ? r.tc.k + " kom, sek. u seriji" : r.tc.k + " paralelno") : "1 kom"] : [];
    const tcx = r.tc ? Math.max(135, 50 + 45 + Math.max(...TL.map(tw)) / 2) : 0, O = r.tc ? tcx + 15 - 40 : 0, xb = 100 + O, xR = xb + 40 + maxNb * Us, bankBot = yT + Math.max(0, rows - 1) * 36;
    const bankTxt = bg.map((b) => `${b.l[0]}, ${b.l[1]}: ${b.l[2]}`);
    const x0 = r.mode === "ser" ? Math.max(xR + 50, xb + Math.max(0, ...bankTxt.map(tw)) + 30) : 130 + O;
    const maxN = Math.max(...vg.map((b) => b.n));
    const yB = Math.max(yT + maxN * Us + 40, 180, r.mode === "ser" ? bankBot + 38 + bankTxt.length * 16 + 20 : 0), yM = (yT + yB) / 2;
    let g = "", x = x0; const bx = [];
    const T11 = 'font-size="11" fill="currentColor"';
    for (const b of vg) {
      // uz svaku prigušnicu desno: broj komada i struja
      const isL = b.t === "L", Pb = isL ? 104 : P, lab = isL ? 62 : 0;
      const w = Math.max((b.m - 1) * Pb + 30 + lab, ...b.l.map(tw)) + 10, s0 = x + (w - (b.m - 1) * Pb - lab) / 2;
      for (let j = 0; j < b.m; j++) {
        const bxj = s0 + j * Pb, ys = yM - b.n * Us / 2; bx.push(bxj);
        g += `<path d="M${bxj} ${yT}V${ys}M${bxj} ${ys + b.n * Us}V${yB}" ${SW}/><circle cx="${bxj}" cy="${yT}" r="3.5" fill="currentColor"/><circle cx="${bxj}" cy="${yB}" r="3.5" fill="currentColor"/>`;
        for (let k = 0; k < b.n; k++) {
          const yc = ys + Us / 2 + k * Us; g += symV(bxj, yc, b.t, b.red, b.col);
          if (isL) { const no = b.no[j * b.n + k]; g += `<g fill="${b.col}"><text x="${bxj + 12}" y="${yc - 3}" font-size="11" font-weight="700">${no ? "#" + no : ""}</text><text x="${bxj + 12}" y="${yc + 11}" font-size="11">${nf(b.I, 2)} A</text></g>`; }
        }
      }
      const cx = x + w / 2; b.l.forEach((t, i) => { if (t) g += `<text x="${cx}" y="${yB + 22 + i * 16}" text-anchor="middle" font-size="${i ? 12 : 13}" font-weight="${i ? 400 : 700}" fill="${b.col || "currentColor"}"${i ? ' opacity=".8"' : ""}>${esc(t)}</text>`; });
      x += w + 24;
    }
    const xL = Math.max(...bx), W = x + 10, H = yB + 74;
    g += `<circle cx="50" cy="${yM}" r="24" ${SW}/><path d="M36 ${yM}q7-12 14 0t14 0" ${SW}/><text x="50" y="${yB + 22}" text-anchor="middle" font-size="13" font-weight="700" fill="currentColor">Izvor</text>`;
    if (r.tc) {
      const xp = tcx - 15, xq = tcx + 15;
      g += `<path d="M50 ${yM - 24}V${yT}H${xp}V${yM - 28}M50 ${yM + 24}V${yB}H${xp}V${yM + 28}" ${SW}/><path d="M${xp} ${yM - 28}${"a6 7 0 0 1 0 14".repeat(4)}M${xq} ${yM - 28}${"a6 7 0 0 0 0 14".repeat(4)}M${xp + 12} ${yM - 32}v64M${xq - 12} ${yM - 32}v64" ${SW}/>`;
      g += `<path d="M${xq} ${yM - 28}V${yT}H${r.mode === "ser" ? xb : xL}M${xq} ${yM + 28}V${yB}H${xL}" ${SW}/>`;
      TL.forEach((t, i) => (g += `<text x="${(xp + xq) / 2}" y="${yB + 22 + i * 16}" text-anchor="middle" font-size="${i ? 12 : 13}" font-weight="${i ? 400 : 700}" fill="currentColor"${i ? ' opacity=".75"' : ""}>${esc(t)}</text>`));
    } else g += `<path d="M50 ${yM - 24}V${yT}H${r.mode === "ser" ? xb : xL}M50 ${yM + 24}V${yB}H${xL}" ${SW}/>`;
    if (r.mode === "ser") {
      g += `<path d="M${xR} ${yT}H${xL}M${xb} ${yT}V${bankBot}M${xR} ${yT}V${bankBot}" ${SW}/>`; let ri = 0;
      for (const b of bg) for (let j = 0; j < b.m; j++, ri++) {
        const y = yT + ri * 36, s0 = xb + 20; g += `<path d="M${xb} ${y}H${s0}M${s0 + b.n * Us} ${y}H${xR}" ${SW}/>`;
        for (let k = 0; k < b.n; k++) { const xc = s0 + Us / 2 + k * Us, no = b.no[j * b.n + k]; g += symH(xc, y, "L", b.col) + (no ? `<text x="${xc}" y="${y - 10}" text-anchor="middle" font-size="10" font-weight="700" fill="${b.col}">#${no}</text>` : ""); }
        g += `<text x="${s0}" y="${y + 15}" font-size="11" fill="${b.col}">${nf(b.I, 2)} A</text>`;
      }
      bankTxt.forEach((t, i) => (g += `<text x="${xb}" y="${bankBot + 38 + i * 16}" font-size="12" font-weight="600" fill="${bg[i].col}">${esc(t)}</text>`));
    }
    return `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="Shema spoja">${g}</svg>`;
  }
  // brojevi korištenih komada (samo za opremu s više komada)
  const pnTxt = (a, pre) => { const p = pieceNos(a); return p.length && a.x.qtyAll > 1 ? `${pre}kom. ${p.join(", ")}` : ""; };
  // struja i napon svake pojedine prigušnice
  function reactorTable(r, R) {
    if (!r.rc.length) return "";
    const rows = []; let n = 0, Isum = 0, Qsum = 0;
    for (const a of r.rc) {
      const I = ipc(a, r, R.c.w), Uu = r.Ub / a.n, no = pieceNos(a), mt = String(a.x.name).match(/^(.*) \(odcjep ([^)]+)\)$/);
      const rU = Uu / (num(a.x.U) * 1e3), rI = num(a.x.I) ? I / num(a.x.I) : 0;
      Isum += a.m * I;
      for (let j = 0; j < a.m; j++) for (let k = 0; k < a.n; k++) {
        const pos = [a.m > 1 ? `grana ${j + 1}` : "", a.n > 1 ? `${k + 1}. u seriji` : ""].filter(Boolean).join(", ") || "—";
        Qsum += Uu * I;
        rows.push(`<tr><td class="n">${++n}</td><td>${dot(a.x)}${esc(mt ? mt[1] : a.x.name)}</td><td class="n">${no[j * a.n + k] ? "#" + no[j * a.n + k] : "—"}</td><td>${mt ? esc(mt[2]) : nf(num(a.x.L), 4) + " mH"}</td><td>${pos}</td>
          <td class="n">${nf(Uu / 1e3, 2)} kV <span class="${rU > 1 ? "bad" : ""}">(${pct(rU)})</span></td><td class="n"><b>${nf(I, 2)} A</b> <span class="${rI > 1 ? "bad" : ""}">(${rI ? pct(rI) : "—"})</span></td><td class="n">${nf(Uu * I / 1e3, 1)}</td></tr>`);
      }
    }
    return `<h3 class="kph">Struja kroz svaku prigušnicu</h3>
      <div class="tablewrap"><table><thead><tr><th>#</th><th>Prigušnica</th><th>Komad</th><th>Induktivitet</th><th>Položaj</th><th>U (od nazivnog)</th><th>I (od nazivne)</th><th>Q<sub>L</sub> [kvar]</th></tr></thead>
      <tbody>${rows.join("")}<tr class="tot"><td></td><td colspan="5">Ukupno ${n} kom — ${r.mode === "par" ? "struja svih prigušnica (zbroj grana)" : "struja kroz krug"}</td><td class="n"><b>${nf(Isum, 2)} A</b></td><td class="n">${nf(Qsum / 1e3, 1)}</td></tr></tbody></table></div>
      <p class="hint">Sve prigušnice u istoj grani vode istu struju. „Komad” = redni broj komada tog tipa (prvi slobodni, bez onih označenih kao zauzeti).</p>`;
  }
  // kratki opis varijante (za projekt i potvrdu)
  const varText = (r, R) => [
    r.mode === "par" ? "paralelna kompenzacija" : "serijska rezonancija",
    `${R.src.name}${r.units > 1 ? " ×" + r.units : ""}`,
    r.tc ? "trafo " + tcName(r.tc) : "",
    r.rc.length ? r.rc.map((a) => `${a.x.name}: ${conn(a)}${pnTxt(a, " — ")}, ${nf(ipc(a, r, R.c.w), 2)} A/kom`).join("; ") : "bez prigušnica",
    r.kc.length ? "dodatno: " + r.kc.map((a) => `${a.x.name}: ${conn(a)}${pnTxt(a, " — ")}`).join("; ") : "",
    `S izvora ${nf(r.S / 1e3, 1)} kVA`,
  ].filter(Boolean).join(" · ");

  // ------------------------------------------------------------------ stranica Kompenzacija
  async function viewKomp() {
    const a = params();
    const [res, tests] = await Promise.all([API.resources(true), API.testTypes(false)]);
    let cap = a.get("k") ? await API.cap(a.get("k")) : null;
    const pid = Number(a.get("p")) || (cap && cap.project_id) || null;
    let proj = null, caps = [];
    if (pid) { [proj, caps] = await Promise.all([API.project(pid), API.caps({ project: pid })]); caps = caps.filter((c) => c.status !== "rezerviran"); }
    const act = res.filter((r) => r.active && r.calc);
    const S = {}, base = {};
    for (const [k, c] of [["reactors", "reactor"], ["caps", "cap"], ["sources", "source"], ["transformers", "transformer"]])
      base[k] = act.filter((r) => r.calc === c).map((r) => ({ ...(r.specs || {}), id: r.id, name: r.name, qty: r.qty }));
    S.tests = tests.map((t) => ({ name: t.name, k: t.voltage_factor == null ? "" : String(t.voltage_factor).replace(".", ",") }));
    // zauzeta oprema: označeni komadi (brojevi 1…Kom) ne ulaze u proračun; pamti se u ovom pregledniku
    let busy = {};
    try { busy = JSON.parse(localStorage.getItem(BKEY) || "{}") || {}; } catch (_) { busy = {}; }
    const allEq = () => [...base.sources, ...base.reactors, ...base.transformers, ...base.caps];
    const qOf = (x) => Math.max(0, Math.floor(num(x.qty)));
    const busyOf = (x) => (busy[x.id] || []).filter((i) => i <= qOf(x));
    const saveBusy = () => {
      const ids = new Set(allEq().map((x) => String(x.id)));
      for (const k of Object.keys(busy)) if (!ids.has(k) || !busy[k].length) delete busy[k];
      try { localStorage.setItem(BKEY, JSON.stringify(busy)); } catch (_) { /* bez spremanja */ }
    };
    const applyBusy = () => {
      for (const k of ["reactors", "caps", "sources", "transformers"]) S[k] = base[k].map((x) => {
        const b = new Set(busyOf(x)), q = qOf(x), free = [];
        for (let i = 1; i <= q; i++) if (!b.has(i)) free.push(i);
        return { ...x, qty: free.length, qtyAll: q, free };
      });
    };
    applyBusy();
    setRcol(base.reactors);
    const saved = proj && proj.komp && proj.komp.inp && !a.get("k") ? proj.komp : null;
    if (!cap && saved && saved.cap) cap = caps.find((c) => c.code === saved.cap) || null;
    if (!cap && caps.length) cap = caps.find((c) => c.capacitance_uf > 0 || c.power_kvar) || caps[0];
    const capOpt = (c) => `${c.code}${c.cap_type ? " · " + c.cap_type : c.manufacturer ? " · " + c.manufacturer : ""}${c.capacitance_uf > 0 ? " · " + nf(c.capacitance_uf, 4) + " µF" : ""}${c.voltage_v ? " · " + nf(c.voltage_v / 1e3, 3) + " kV" : ""}`;
    page(`<h1>Kompenzacija pri ispitivanju</h1>
      ${proj ? `<p class="small" style="margin-top:-6px">Projekt <a href="#/p/${proj.id}"><b>${h(proj.name)}</b></a>${proj.planned_start ? ` · plan ${fmtD(proj.planned_start)}${proj.planned_end ? " – " + fmtD(proj.planned_end) : ""}` : ""}</p>` : ""}
      <div class="komp">
      <form id="kpf" class="card" autocomplete="off">
        ${caps.length ? `<label>Uzorak iz projekta</label><select id="kpcap"><option value="">— ručni unos —</option>${caps.map((c) => `<option value="${h(c.code)}" ${cap && c.code === cap.code ? "selected" : ""}>${h(capOpt(c))}</option>`).join("")}</select>`
          : cap ? `<p class="small" style="margin:0 0 6px">Uzorak <a href="#/k/${h(cap.code)}"><b>${h(cap.code)}</b></a> ${h(capOpt(cap).slice(cap.code.length))}</p>` : ""}
        <p class="hint" id="kpcaph"></p>
        <div class="row2"><div><label>Capacitance / Kapacitet [µF]</label><input id="kp_c" inputmode="decimal" value="3"></div>
          <div><label>Rated voltage / Nazivni napon [kV]</label><input id="kp_un" inputmode="decimal" value="6,35"></div></div>
        <details><summary>Kapacitet iz nazivne snage</summary>
          <div class="row2"><div><label>Q<sub>n</sub> [kvar]</label><input id="kp_qn" inputmode="decimal"></div><div><label>f<sub>n</sub> [Hz]</label><input id="kp_fn" inputmode="decimal" value="50"></div></div>
          <p class="hint">C = Q<sub>n</sub> / (2πf·U<sub>n</sub>²). Za trofazni uzorak upišite kapacitet koji izvor vidi između ispitnih priključaka.</p>
          <button type="button" class="sec" id="kp_qc">Preračunaj u C</button></details>
        <label>Test / Ispitivanje <a href="#/postavke" class="small">(faktori napona u Postavkama)</a></label><select id="kp_test"><option value="">— vlastiti napon —</option>${S.tests.map((t, i) => `<option value="${i}">${h(t.name)}${t.k ? ` · ${h(t.k)} × Un` : " · faktor nije upisan"}</option>`).join("")}</select>
        <div class="row2"><div><label>Faktor napona (× U<sub>n</sub>)</label><input id="kp_k" inputmode="decimal" value="1"></div>
          <div><label>Test voltage / Ispitni napon [kV]</label><input id="kp_ut" inputmode="decimal" placeholder="k × Un"></div></div>
        <p class="hint" id="kp_uth"></p>
        <div class="row2"><div><label>Frequency / Frekvencija [Hz]</label><input id="kp_fr" inputmode="decimal" value="50"></div>
          <div><label>Rezerva izvora [%]</label><input id="kp_mg" inputmode="decimal" value="10"></div></div>
        <label>Source / Izvor</label><select id="kp_src">${S.sources.map((s, i) => `<option value="${i}">${h(s.name)}</option>`).join("") || '<option value="">— nema izvora —</option>'}</select>
        <label>Transformer / Međutransformator</label><select id="kp_trf"><option value="auto">Automatski — po potrebi</option><option value="none">Bez transformatora</option>${S.transformers.map((t, i) => `<option value="${i}">${h(t.name)}</option>`).join("")}</select>
        <label>Spoj kompenzacije</label><select id="kp_mode"><option value="obje">Obje varijante — predloži bolju</option><option value="par">Paralelna (prigušnice uz uzorak)</option><option value="ser">Serijska rezonancija</option></select>
        <details id="kpbz" class="kbz"${Object.keys(busy).length ? " open" : ""}><summary>Zauzeta oprema <span id="kpbzn" class="muted"></span></summary>
          <p class="hint">Kliknite komade koji su zauzeti ili nedostupni — kalkulator ih ne koristi, a u rezultatu se navode brojevi slobodnih komada. Oznake se pamte u ovom pregledniku.</p>
          <div class="row2"><div><label>Od</label>${dateIn("bz_od", proj && proj.planned_start)}</div><div><label>Do</label>${dateIn("bz_do", proj && (proj.planned_end || proj.planned_start))}</div></div>
          <div class="bar" style="margin-top:8px"><button type="button" class="sec" id="kpbzplan">📅 Označi prema planu</button><button type="button" class="x" id="kpbzclr">Očisti sve</button></div>
          <p class="hint" id="kpbzp"></p>
          <div id="kpbzl"></div></details>
        <p class="small" style="margin:14px 0 0"><a href="#/oprema">⚙ Uredi opremu (prigušnice, izvori, trafoi, kondenzatori)</a></p>
      </form>
      <div class="card" id="kpres" aria-live="polite"></div></div>
      <div class="card"><h2>Ostale varijante</h2>
        <div class="tablewrap"><table class="alt"><thead><tr><th>#</th><th>Spoj</th><th>Prigušnice</th><th>Dodatni C</th><th>Transformator</th><th>U izvora</th><th>I izvora</th><th>S izvora</th><th>Izvora</th><th>Najveće opterećenje</th></tr></thead><tbody id="kpalt"></tbody></table></div>
        <p class="hint" id="kpcnt"></p></div>
      <p class="muted small">Pretpostavke: sinusni napon, idealni kondenzatori, gubici prigušnica iz faktora dobrote Q (P = Q<sub>L</sub>/Q). Grana = n jednakih elemenata u seriji; više grana paralelno. U serijskoj rezonanciji napon izvora ovisi o razdešenju i gubicima, pa ga podižite postupno i pratite napon na uzorku. Faktore U/U<sub>n</sub> provjerite prema normi (IEC 60871, IEC 60831).</p>`);
    const V = (id) => $("#kp_" + id);
    const IDS = ["c", "un", "test", "k", "ut", "fr", "mg", "src", "trf", "mode"];
    const inp = () => Object.fromEntries(IDS.map((i) => [i, V(i).value]));
    const setV = (id, v) => { if (v != null && v !== "" && V(id)) V(id).value = String(v).replace(".", ","); };
    const fx = (x, d = 4) => String(+(+x).toPrecision(d)).replace(".", ",");
    function fromCap(c) {
      const hint = [];
      if (!c) { $("#kpcaph").textContent = ""; return; }
      if (c.voltage_v) setV("un", fx(c.voltage_v / 1e3, 6));
      if (c.frequency_hz) { setV("fn", fx(c.frequency_hz)); setV("fr", fx(c.frequency_hz)); }
      if (c.power_kvar) setV("qn", fx(c.power_kvar, 6));
      if (c.capacitance_uf > 0) setV("c", fx(c.capacitance_uf, 6));
      else if (c.power_kvar && c.voltage_v) {
        const f = c.frequency_hz || 50; setV("c", fx(c.power_kvar * 1e3 / (2 * Math.PI * f * c.voltage_v ** 2) * 1e6, 5));
        hint.push(`Kapacitet nije upisan — izračunat iz ${nf(c.power_kvar, 1)} kvar, ${nf(c.voltage_v / 1e3, 3)} kV, ${nf(f, 0)} Hz.`);
      } else hint.push("Kapacitet nije upisan na kondenzatoru — upišite ga ručno.");
      if (c.phases === 3) hint.push("Trofazni uzorak: upišite kapacitet koji izvor vidi između ispitnih priključaka.");
      if (c.volt_kind === "DC") hint.push("DC kondenzator — proračun vrijedi za AC ispitivanje.");
      $("#kpcaph").textContent = hint.join(" ");
    }
    if (saved) {
      for (const i of IDS) if (saved.inp[i] != null && V(i)) { if (i === "src" && !S.sources[saved.inp[i]]) continue; if (i === "test" && saved.inp[i] && !S.tests[saved.inp[i]]) continue; if (i === "trf" && !["auto", "none"].includes(saved.inp[i]) && !S.transformers[saved.inp[i]]) continue; V(i).value = saved.inp[i]; }
      $("#kpcaph").textContent = `Učitan izračun upisan u projekt ${fmtD(saved.date)}${saved.user ? " (" + saved.user + ")" : ""}.`;
    } else fromCap(cap);
    const uth = () => { const u = num(V("k").value) * num(V("un").value); $("#kp_uth").textContent = num(V("ut").value) ? "Upisani napon ima prednost pred k × Un." : u ? `k × Un = ${nf(u, 3)} kV` : ""; };
    let last = null, pick = 0, tm;
    const show = () => {
      const R = last, box = $("#kpres");
      if (R.err) { box.innerHTML = `<p class="verdict">${h(R.err)}</p>`; $("#kpalt").innerHTML = ""; $("#kpcnt").textContent = ""; return; }
      const r = R.top[pick], nb = nBusy();
      const head = `<div class="big"><div><b>${nf(R.Ut / 1e3, 2)} kV</b><span>ispitni napon (${nf(R.Ut / 1e3 / R.Un, 2)}×Un)</span></div><div><b>${nf(R.Id, 2)} A</b><span>struja uzorka</span></div><div><b>${nf(R.Qd / 1e3, 1)} kvar</b><span>jalova snaga uzorka</span></div></div>`;
      if (!r) { box.innerHTML = head + '<p class="verdict bad">Nema nijedne kombinacije.</p>'; $("#kpalt").innerHTML = ""; return; }
      const uq = (r.tc ? ` Preko transformatora ${esc(tcName(r.tc))}.` : "") + (r.units > 1 ? ` Potrebno ${r.units} izvora paralelno.` : "");
      const v = r.ok ? (r.mode === "par" ? "Paralelna kompenzacija — izvor u granicama." : "Serijska rezonancija — izvor u granicama.") + uq : "Nijedna kombinacija ne stane u ograničenja. Prikazana je najbliža." + uq;
      const meters = r.sr.map((s) => `<div class="meter"><span>${s.n}</span><i><em class="${s.r > 1 ? "r" : ""}" style="width:${Math.min(100, s.r * 100)}%"></em></i><s class="${s.r > 1 ? "bad" : ""}">${nf(s.v / s.d, s.u === "V" ? 0 : 2)} ${s.u}</s></div>`).join("");
      const rows = r.loads.map((l) => (l.k === "T"
        ? `<tr><td>${/transformator/i.test(l.tc.t.name) ? "" : "Transformator "}${esc(l.tc.t.name)}</td><td>${l.tc.k > 1 ? (l.tc.ser ? l.tc.k + " kom, sekundari u seriji" : l.tc.k + " paralelno") : "1"} · ${nf(l.tc.U1, 0)}/${nf(l.tc.U2, 0)} V</td><td class="n">${l.tc.k}</td><td class="n">${nf(l.Uu, 0)} V <span class="${l.rU > 1 ? "bad" : ""}">(${pct(l.rU)})</span></td><td class="n">${nf(l.Iu, 2)} A <span class="${l.rI > 1 ? "bad" : ""}">(${pct(l.rI)})</span></td></tr>`
        : `<tr><td>${l.k === "L" ? dot(l.a.x) : ""}${l.k === "L" ? (/prigušnic/i.test(l.a.x.name) ? "" : "Prigušnica ") : /kondenzator/i.test(l.a.x.name) ? "" : "Kondenzator "}${esc(l.a.x.name)}</td><td>${conn(l.a)}${pnTxt(l.a, " · ")}</td><td class="n">${l.a.n * l.a.m}</td><td class="n">${nf(l.Uu / 1e3, 2)} kV <span class="${l.rU > 1 ? "bad" : ""}">(${pct(l.rU)})</span></td><td class="n">${nf(l.Iu, 2)} A <span class="${l.rI > 1 ? "bad" : ""}">(${l.rI ? pct(l.rI) : "—"})</span></td></tr>`)).join("");
      const ch = Math.abs(r.net) < 0.02 * r.S ? "praktički potpuno kompenzirano" : r.net > 0 ? "izvor vidi kapacitivno opterećenje" : "izvor vidi induktivno opterećenje";
      const extra = (r.tc ? `<p class="hint">Na sekundaru transformatora ${nf(r.Us, 0)} V i ${nf(r.Is, 2)} A; izvor daje ${nf(r.Up, 0)} V i ${nf(r.Ip, 2)} A.</p>` : "")
        + (r.mode === "ser" ? `<p class="hint">Napon na prigušnicama ${nf(r.Ub / 1e3, 2)} kV, struja kroz krug ${nf(r.I, 2)} A. Rezonantna frekvencija ${nf(1 / (2 * Math.PI * Math.sqrt(r.Ct / (r.B * R.c.w))), 2)} Hz.</p>` : "");
      box.innerHTML = head + `<p class="verdict${r.ok ? "" : " bad"}" style="margin-top:18px">${v}${r.charBad ? " Karakter opterećenja nije dopušten za ovaj izvor." : ""}${R.fOk ? "" : " Frekvencija je izvan raspona izvora."}</p>
        <div class="tablewrap fig">${schem(r, R)}</div>${meters}
        <p class="hint">Rezerva ${nf(num(V("mg").value), 0)} % je uračunata u postotke. Gubici prigušnica ≈ ${nf(r.P / 1e3, 2)} kW; ${ch}. Dodatni kapacitet ${nf(r.Ca * 1e6, 3)} µF.</p>${extra}
        <div class="tablewrap"><table style="margin-top:12px"><thead><tr><th>Element</th><th>Spoj</th><th>Kom</th><th>U po komadu (od nazivnog)</th><th>I po komadu (od nazivne)</th></tr></thead><tbody>${rows || '<tr><td colspan="5">Bez kompenzacije</td></tr>'}</tbody></table></div>
        ${reactorTable(r, R)}
        ${nb ? `<p class="hint">Zauzeto i izostavljeno iz proračuna: ${nb} kom (vidi „Zauzeta oprema”).</p>` : ""}
        ${proj ? `<div class="kpup"><button type="button" id="kpup">➕ Upiši ovu varijantu u opremu projekta ${h(proj.name)}</button>
          <p class="hint">Oprema iz kalkulatora (izvori, prigušnice, trafoi, kondenzatori) u projektu se zamjenjuje ovom varijantom; prostor i ostala oprema ostaju. Izračun se sprema uz projekt.</p></div>`
          : `<p class="hint" style="margin-top:12px">Za upis u plan otvorite kalkulator sa stranice projekta ili kondenzatora.</p>`}`;
      $("#kpalt").innerHTML = R.top.map((t, i) => `<tr data-p="${i}" class="${i === pick ? "sel" : ""}" tabindex="0"><td>${i + 1}</td><td>${t.mode === "par" ? "paralelno" : "serijski"}</td><td>${list(t.rc)}</td><td>${list(t.kc)}</td><td>${t.tc ? esc(tcName(t.tc)) : "—"}</td><td class="n">${nf(t.Up, 0)} V</td><td class="n">${nf(t.Ip, 2)} A</td><td class="n">${nf(t.S / 1e3, 1)} kVA</td><td class="n">${t.units}</td><td class="n ${t.ok ? "" : "bad"}">${pct(t.worst)}</td></tr>`).join("");
      $("#kpcnt").textContent = `Provjereno ${R.n.toLocaleString("hr-HR")} kombinacija${R.cut ? " (popis je skraćen zbog veličine)" : ""}. Kliknite red za prikaz.`;
      const up = $("#kpup"); if (up) up.onclick = () => upisi(r, R).catch(showError);
    };
    const run = () => { applyBusy(); last = solve(S, inp()); };
    const sched = () => { clearTimeout(tm); tm = setTimeout(() => { pick = 0; run(); show(); }, 250); };

    // ---- zauzeta oprema: klik na komad
    const BG = [["sources", "Izvori"], ["reactors", "Prigušnice"], ["transformers", "Međutransformatori"], ["caps", "Kondenzatori za dotjerivanje"]];
    const nBusy = () => allEq().reduce((s, x) => s + busyOf(x).length, 0);
    function renderBusy() {
      const capsOpen = !!($("#kpbzl details") || {}).open;
      const item = (x) => {
        const b = new Set(busyOf(x)), q = qOf(x); let bt = "";
        for (let i = 1; i <= q; i++) bt += `<button type="button" class="kb${b.has(i) ? " on" : ""}" data-r="${x.id}" data-i="${i}" aria-pressed="${b.has(i)}" title="${h(x.name)} — komad ${i}: ${b.has(i) ? "zauzet" : "slobodan"}">${i}</button>`;
        return `<div class="kbi"><div class="kbn">${base.reactors.includes(x) ? dot(x) : ""}${h(x.name)} <span class="muted small">· slobodno ${q - b.size}/${q}</span></div><div class="kbs">${bt}</div></div>`;
      };
      $("#kpbzl").innerHTML = BG.map(([k, t]) => {
        const L = base[k]; if (!L.length) return "";
        const n = L.reduce((s, x) => s + busyOf(x).length, 0), inner = L.map(item).join("");
        return k === "caps" ? `<details${capsOpen || n ? " open" : ""}><summary class="kbh">${t} (${L.length})${n ? ` · zauzeto ${n}` : ""}</summary>${inner}</details>` : `<div class="kbh">${t}${n ? ` <span class="muted small">· zauzeto ${n}</span>` : ""}</div>${inner}`;
      }).join("") || '<p class="hint">Na popisu nema opreme za kompenzaciju.</p>';
      const n = nBusy(); $("#kpbzn").textContent = n ? `· zauzeto ${n} kom` : "· sve slobodno";
      // u izborniku izvora i transformatora označi zauzete
      const lab = (x) => { const q = qOf(x), f = q - busyOf(x).length; return x.name + (f === 0 ? " — zauzet" : f < q ? ` — slobodno ${f}/${q}` : ""); };
      base.sources.forEach((x, i) => { const o = V("src").options[i]; if (o) o.textContent = lab(x); });
      base.transformers.forEach((x, i) => { const o = V("trf").options[i + 2]; if (o) o.textContent = lab(x); });
    }
    $("#kpbzl").addEventListener("click", (e) => {
      const b = e.target.closest("button.kb"); if (!b) return;
      const id = b.dataset.r, i = +b.dataset.i, s = new Set(busy[id] || []);
      if (s.has(i)) s.delete(i); else s.add(i);
      busy[id] = [...s].sort((p, q) => p - q);
      saveBusy(); $("#kpbzp").textContent = ""; renderBusy(); sched();
    });
    $("#kpbzclr").onclick = () => { busy = {}; saveBusy(); $("#kpbzp").textContent = ""; renderBusy(); sched(); };
    // prema planu: komadi koje drugi aktivni projekti (Nije započet / U ispitivanju) trebaju u odabranom razdoblju
    $("#kpbzplan").onclick = async () => {
      const f = $("#kpf").elements, a = f.bz_od.value, b = f.bz_do.value || a, msg = $("#kpbzp");
      if (!a) { msg.textContent = "Upišite razdoblje ispitivanja (barem datum od)."; return; }
      if (b < a) { msg.textContent = "Datum do je prije datuma od."; return; }
      const btn = $("#kpbzplan"); btn.disabled = true;
      try {
        const [projects, needs] = await Promise.all([API.projects(), API.needs()]);
        const pE = (p) => p.planned_end || p.planned_start;
        const live = (p) => p.planned_start && !p.invoiced && !p.report_sent && !p.closed && !p.tests_done && !(+p.n > 0 && +p.n_zav === +p.n);
        const others = projects.filter((p) => (!proj || p.id !== proj.id) && live(p) && p.planned_start <= b && pE(p) >= a);
        const days = []; for (let d = a; d <= b && days.length < 400; d = addDays(d, 1)) days.push(d);
        const nb = {}, txt = [];
        for (const x of allEq()) {
          const us = needs.filter((n) => n.resource_id === x.id).map((n) => ({ qty: n.qty, p: others.find((p) => p.id === n.project_id) })).filter((o) => o.p);
          if (!us.length) continue;
          let mx = 0;
          for (const d of days) mx = Math.max(mx, us.filter((o) => o.p.planned_start <= d && pE(o.p) >= d).reduce((s, o) => s + o.qty, 0));
          if (!mx) continue;
          const q = qOf(x); nb[x.id] = Array.from({ length: Math.min(mx, q) }, (_, i) => i + 1);
          txt.push(`${x.name}: ${Math.min(mx, q)}/${q}${mx > q ? ` (traži se ${mx} — preklapanje)` : ""} — ${[...new Set(us.map((o) => o.p.name))].join(", ")}`);
        }
        busy = nb; saveBusy(); renderBusy(); sched();
        msg.innerHTML = `Prema planu ${h(fmtD(a))}${b !== a ? " – " + h(fmtD(b)) : ""}: ` + (txt.length ? `${txt.map(h).join("; ")}. Ručne oznake su zamijenjene; dodatno zauzete komade kliknite.` : "nijedan drugi projekt u tom razdoblju ne treba opremu za kompenzaciju. Ručne oznake su obrisane.");
        $("#kpbz").open = true;
      } catch (err) { msg.textContent = err.message || String(err); }
      btn.disabled = false;
    };
    renderBusy();
    $("#kpalt").addEventListener("click", (e) => { const tr = e.target.closest("tr[data-p]"); if (tr) { pick = +tr.dataset.p; show(); } });
    $("#kpalt").addEventListener("keydown", (e) => { if (e.key === "Enter") { const tr = e.target.closest("tr[data-p]"); if (tr) { pick = +tr.dataset.p; show(); } } });
    $("#kpf").addEventListener("submit", (e) => e.preventDefault());
    $("#kpf").addEventListener("input", (e) => {
      if (e.target.id === "kpcap") { fromCap(caps.find((c) => c.code === e.target.value) || null); }
      if (e.target.id === "kp_test") { const t = S.tests[e.target.value]; if (t && t.k) { V("k").value = t.k; V("ut").value = ""; } }
      uth(); sched();
    });
    $("#kp_qc").addEventListener("click", () => { const q = num(V("qn").value), u = num(V("un").value), f = num(V("fn").value); if (q && u && f) { V("c").value = nf(q * 1e3 / (2 * Math.PI * f * (u * 1e3) ** 2) * 1e6, 4); sched(); } });
    uth(); run(); show();

    // upis odabrane varijante u opremu projekta
    async function upisi(r, R) {
      const need = new Map(), add = (id, q) => need.set(id, (need.get(id) || 0) + q);
      add(R.src.id, r.units);
      r.rc.forEach((x) => add(x.x.id, x.n * x.m)); r.kc.forEach((x) => add(x.x.id, x.n * x.m));
      if (r.tc) add(r.tc.t.id, r.tc.k);
      const byId = new Map(res.map((x) => [x.id, x]));
      const txt = [...need].map(([id, q]) => `• ${byId.get(id).name}${q > 1 ? " ×" + q : ""}`).join("\n");
      if (!confirm(`U opremu projekta ${proj.name} upisati:\n\n${txt}\n\n${r.ok ? "" : "PAZITE: ova varijanta ne stane u ograničenja opreme.\n\n"}Dosadašnja oprema iz kalkulatora u projektu se zamjenjuje; prostor i ostala oprema ostaju.`)) return;
      const cur = (await API.needs()).filter((n) => n.project_id === proj.id);
      const keep = cur.filter((n) => { const x = byId.get(n.resource_id); return x && !x.calc; }).map((n) => ({ resource_id: n.resource_id, qty: n.qty }));
      await API.setProjectResources(proj.id, [...keep, ...[...need].map(([id, q]) => ({ resource_id: id, qty: q }))]);
      const sel = $("#kpcap"), I = inp();
      await API.updateProject(proj.id, { komp: {
        date: today(), user: (API.me() || {}).name || "", cap: sel ? sel.value : cap ? cap.code : "",
        C_uF: num(I.c), Un_kV: num(I.un), Ut_kV: R.Ut / 1e3, f: R.f, test: S.tests[I.test] ? S.tests[I.test].name : "",
        ok: r.ok, text: varText(r, R), inp: I } });
      flash("Oprema iz kalkulatora upisana u projekt — provjerite preklapanja u planu ispitivanja.");
      go("#/p/" + proj.id);
    }
  }

  // redak za stranicu projekta: zadnji izračun kompenzacije
  const kompLine = (p) => `<div class="komprow">🧮 ${p.komp
    ? `<b>Kompenzacija</b> <span class="muted small">(${fmtD(p.komp.date)}${p.komp.cap ? ", " + h(p.komp.cap) : ""}, ${nf(p.komp.Ut_kV, 2)} kV${p.komp.test ? ", " + h(p.komp.test) : ""})</span>${p.komp.ok === false ? ' <span class="pill fail">izvan granica</span>' : ""}<div class="small">${h(p.komp.text)}</div>
       <a class="small" href="#/kompenzacija?p=${p.id}">Otvori izračun →</a>`
    : `<a href="#/kompenzacija?p=${p.id}">Izračunaj kompenzaciju i upiši potrebnu opremu →</a>`}</div>`;

  return { viewOprema, viewKomp, kompLine, RGROUP, groupOf };
};
