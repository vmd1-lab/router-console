const rpc = new RouterRPC();
let routerAddress = "";

function $(id) { return document.getElementById(id); }
function el(tag, props, children) {
  const e = document.createElement(tag);
  if (props) for (const k in props) {
    if (k === "text") e.textContent = props[k];
    else if (k === "html") e.innerHTML = props[k];
    else if (k.startsWith("on")) e.addEventListener(k.slice(2), props[k]);
    else e.setAttribute(k, props[k]);
  }
  (children || []).forEach((c) => c && e.appendChild(c));
  return e;
}
function escapeHtml(s) { return String(s).replace(/[&<>]/g, (c) => ({"&":"&amp;","<":"&lt;",">":"&gt;"}[c])); }

// ======================================================= uci helpers =====
function ucall(method, data) { return rpc.call("/uci", method, data); }

// `uci commit` only writes the on-disk config -- it does NOT make the
// already-running daemon (firewall/dnsmasq/odhcpd/network) pick up the
// change. Confirmed live: a new firewall forwarding rule saved fine but
// never actually took effect until firewall was reloaded; same story for
// DHCP pools on a freshly-addressed interface. Rather than reload silently
// (which could drop connections you didn't expect), a persistent banner
// tracks which configs have unapplied changes and reloads only when you
// click it -- see markPendingReload() / the #reloadBanner below.
const RELOAD_ACTIONS = {
  firewall: { label: "firewall", run: () => rpc.call("/juci/system.service", "reload", { name: "firewall" }) },
  network: { label: "network", run: () => rpc.call("/juci/network_status", "restart", {}) },
  // Restarting networking also re-triggers the dnsmasq/odhcpd hotplug reload,
  // so DHCP pool changes are covered by the same "network" action.
  dhcp: { label: "network", run: () => rpc.call("/juci/network_status", "restart", {}) },
};
// The router's own provisioning watcher reacts to servicevlans/serviceports
// changes automatically (verified live: creating a VLAN auto-created its
// interface, DHCP pool and firewall zone with no manual reload needed), so
// those two configs are deliberately left out of RELOAD_ACTIONS below.
const NO_RELOAD_NEEDED = new Set(["servicevlans", "serviceports"]);

function needsReload(config) { return !NO_RELOAD_NEEDED.has(config); }

async function ucGet(config, section) {
  const args = { config };
  if (section) args.section = section;
  const r = await ucall("get", args);
  return r && r.values;
}
async function ucSet(config, section, values) {
  await ucall("set", { config, section, values });
  await ucall("commits", { configs: [{ config }] });
  if (needsReload(config)) markPendingReload(config);
}
async function ucAdd(config, type, sectionName, values) {
  const r = await ucall("add", { config, type, name: sectionName || "", values });
  await ucall("commits", { configs: [{ config }] });
  if (needsReload(config)) markPendingReload(config);
  return r;
}
async function ucDelete(config, section) {
  await ucall("delete", { config, section });
  await ucall("commits", { configs: [{ config }] });
  if (needsReload(config)) markPendingReload(config);
}

// ==================================================== pending-reload banner
// Persistent (no auto-dismiss, no timeout) corner banner: appears the moment
// a change is saved that needs a reload to actually take effect, names every
// config waiting (deduplicated across multiple changes), and only goes away
// once you click Reload -- never reloads anything on its own.
const pendingReloadConfigs = new Set();
function markPendingReload(config) {
  pendingReloadConfigs.add(config);
  renderReloadBanner();
}
function renderReloadBanner() {
  let bar = $("reloadBanner");
  if (pendingReloadConfigs.size === 0) { if (bar) bar.remove(); return; }
  if (!bar) {
    bar = el("div", { id: "reloadBanner" });
    document.body.appendChild(bar);
  }
  bar.innerHTML = "";
  const actionLabels = [...new Set([...pendingReloadConfigs].map((c) => (RELOAD_ACTIONS[c] || { label: c }).label))];
  bar.appendChild(el("span", { text: "Unapplied changes (" + actionLabels.join(", ") + ") -- the router hasn't picked these up yet." }));
  const btn = el("button", { class: "primary", text: "Reload now" });
  btn.addEventListener("click", async () => {
    btn.disabled = true; btn.textContent = "Reloading...";
    const configs = [...pendingReloadConfigs];
    const actions = [...new Set(configs.map((c) => RELOAD_ACTIONS[c] || RELOAD_ACTIONS.network))];
    try {
      for (const a of actions) await a.run();
      pendingReloadConfigs.clear();
      renderReloadBanner();
      toast("Reloaded");
    } catch (e) {
      toast("Reload failed: " + (e.message || JSON.stringify(e)), true);
      btn.disabled = false; btn.textContent = "Reload now";
    }
  });
  bar.appendChild(btn);
}

// ============================================================ toast ======
function toast(msg, isError) {
  const box = $("toastBox");
  const t = el("div", { class: "toast" + (isError ? " err" : ""), text: msg });
  box.appendChild(t);
  setTimeout(() => t.classList.add("show"), 10);
  setTimeout(() => { t.classList.remove("show"); setTimeout(() => t.remove(), 300); }, isError ? 6000 : 3000);
}

// ======================================================= confirm modal ===
let pendingConfirm = null;
function confirmDanger(label, fn) {
  pendingConfirm = fn;
  $("confirmTarget").textContent = label;
  $("confirmInput").value = "";
  $("confirmGo").disabled = true;
  $("confirmWord").textContent = "DELETE";
  $("confirmOverlay").classList.add("active");
  $("confirmInput").focus();
}
$("confirmInput").addEventListener("input", (e) => {
  $("confirmGo").disabled = e.target.value.trim().toUpperCase() !== "DELETE";
});
$("confirmCancel").addEventListener("click", () => $("confirmOverlay").classList.remove("active"));
$("confirmGo").addEventListener("click", async () => {
  $("confirmOverlay").classList.remove("active");
  if (pendingConfirm) { try { await pendingConfirm(); } catch (e) { toast(String(e.message || e), true); } }
});

// ======================================================= field widget ====
function buildField(f, value) {
  const wrap = el("div", { class: "field" + (f.advanced ? " advField" : "") });
  const lab = el("label", { text: f.label });
  wrap.appendChild(lab);
  if (f.note) wrap.appendChild(el("div", { class: "fnote", text: f.note }));

  let input;
  if (f.type === "readonly") {
    input = el("div", { class: "roval", text: value != null && value !== "" ? String(value) : "—" });
  } else if (f.type === "bool") {
    input = el("select");
    (f.options || [["1","Yes"],["0","No"]]).forEach(([v,l]) => input.appendChild(el("option",{value:v,text:l})));
    input.value = (value === true || value === "1") ? "1" : "0";
  } else if (f.type === "select") {
    input = el("select");
    f.options.forEach(([v,l]) => input.appendChild(el("option",{value:v,text:l})));
    if (value != null) input.value = value;
  } else if (f.type === "list") {
    input = el("textarea");
    input.value = Array.isArray(value) ? value.join(", ") : (value || "");
    if (f.placeholder) input.placeholder = f.placeholder;
  } else if (f.type === "password") {
    input = el("input", { type: "password" });
    input.value = value || "";
    if (f.placeholder) input.placeholder = f.placeholder;
  } else {
    input = el("input", { type: f.type === "number" ? "number" : "text" });
    input.value = value != null ? value : "";
    if (f.placeholder) input.placeholder = f.placeholder;
  }
  if (f.type !== "readonly") {
    // Readonly renders never get a data-key -- this is also how a field that's
    // normally editable but locked for *this* render (e.g. a name you can only
    // set when creating a row) avoids being read back as a bogus `undefined`.
    input.dataset.key = f.key;
    input.dataset.type = f.type;
  }
  wrap.appendChild(input);
  return wrap;
}

function readFieldValues(container, fields) {
  const out = {};
  fields.forEach((f) => {
    if (f.type === "readonly") return;
    const input = container.querySelector(`[data-key="${CSS.escape(f.key)}"]`);
    if (!input) return;
    if (f.type === "list") {
      out[f.key] = input.value.split(",").map((s) => s.trim()).filter(Boolean);
    } else {
      out[f.key] = input.value;
    }
  });
  return out;
}

// ======================================================= card renderers ==
function card(title, note) {
  const c = el("article", { class: "card" });
  if (title) c.appendChild(el("div", { class: "cardTitle", text: title }));
  if (note) c.appendChild(el("div", { class: "cardNote", text: note }));
  return c;
}

async function renderFixedCard(mount, def) {
  const c = card(def.title, def.note);
  mount.appendChild(c);
  const body = el("div");
  c.appendChild(body);

  async function load() {
    body.innerHTML = "";
    let values;
    try { values = await ucGet(def.config, def.section) || {}; }
    catch (e) { body.appendChild(el("div", { class: "err", text: "Couldn't load: " + e.message })); return; }

    const form = el("form");
    const basic = el("div", { class: "fields" });
    const advanced = el("div", { class: "fields advancedWrap" });
    let hasAdv = false;
    def.fields.forEach((f) => {
      const fieldEl = buildField(f, values[f.key]);
      if (f.advanced) { hasAdv = true; advanced.appendChild(fieldEl); }
      else basic.appendChild(fieldEl);
    });
    form.appendChild(basic);
    if (hasAdv) {
      const toggle = el("button", { type: "button", class: "advToggle", text: "Show advanced fields" });
      toggle.addEventListener("click", () => {
        const open = advanced.classList.toggle("open");
        toggle.textContent = open ? "Hide advanced fields" : "Show advanced fields";
      });
      form.appendChild(toggle);
      form.appendChild(advanced);
    }
    const saveBtn = el("button", { type: "submit", class: "primary", text: "Save" });
    form.appendChild(saveBtn);
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      saveBtn.disabled = true;
      try {
        const newVals = readFieldValues(form, def.fields);
        const danger = DANGER_PATTERNS.some((re) => re.test(def.config + "." + def.section));
        const go = async () => {
          await ucSet(def.config, def.section, newVals);
          toast("Saved " + def.title);
          await load(); // re-fetch -- show what the router actually now has, not just what was typed
        };
        if (danger) confirmDanger(def.config + "." + def.section, go); else await go();
      } catch (e) { toast("Save failed: " + (e.message || JSON.stringify(e)), true); }
      saveBtn.disabled = false;
    });
    body.appendChild(form);
  }
  await load();
}

// Some UCI sections are anonymous -- the router assigns them an opaque name
// like "cfg018054" rather than something predictable. Addressing a fixed
// card by that literal name is fragile (it could change under a firmware
// update or factory reset); this card instead finds the section by its
// `.type`, which is stable, exactly the way `renderListCard` already does
// for multi-instance lists.
async function renderFixedByTypeCard(mount, def) {
  const c = card(def.title, def.note);
  mount.appendChild(c);
  const body = el("div");
  c.appendChild(body);

  async function load() {
    body.innerHTML = "";
    let all, row;
    try {
      all = await ucGet(def.config) || {};
      row = Object.values(all).find((v) => v[".type"] === def.sectionType);
    } catch (e) { body.appendChild(el("div", { class: "err", text: "Couldn't load: " + e.message })); return; }
    if (!row) { body.appendChild(el("div", { class: "muted", text: "Not present on this router." })); return; }

    const form = el("form");
    const basic = el("div", { class: "fields" });
    const advanced = el("div", { class: "fields advancedWrap" });
    let hasAdv = false;
    def.fields.forEach((f) => {
      const fieldEl = buildField(f, row[f.key]);
      if (f.advanced) { hasAdv = true; advanced.appendChild(fieldEl); }
      else basic.appendChild(fieldEl);
    });
    form.appendChild(basic);
    if (hasAdv) {
      const toggle = el("button", { type: "button", class: "advToggle", text: "Show advanced fields" });
      toggle.addEventListener("click", () => {
        const open = advanced.classList.toggle("open");
        toggle.textContent = open ? "Hide advanced fields" : "Show advanced fields";
      });
      form.appendChild(toggle);
      form.appendChild(advanced);
    }
    const saveBtn = el("button", { type: "submit", class: "primary", text: "Save" });
    form.appendChild(saveBtn);
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      saveBtn.disabled = true;
      try {
        const newVals = readFieldValues(form, def.fields);
        const go = async () => { await ucSet(def.config, row[".name"], newVals); toast("Saved " + def.title); await load(); };
        const danger = DANGER_PATTERNS.some((re) => re.test(def.config + "." + def.sectionType));
        if (danger) confirmDanger(def.config + " (" + def.sectionType + ")", go); else await go();
      } catch (e) { toast("Save failed: " + (e.message || JSON.stringify(e)), true); }
      saveBtn.disabled = false;
    });
    body.appendChild(form);
  }
  await load();
}

async function renderListCard(mount, def) {
  const c = card(def.title, def.note);
  mount.appendChild(c);
  const body = el("div");
  c.appendChild(body);

  async function load() {
    body.innerHTML = "";
    let all;
    try { all = await ucGet(def.config) || {}; }
    catch (e) { body.appendChild(el("div", { class: "err", text: "Couldn't load: " + e.message })); return; }

    const rows = Object.values(all).filter((v) => v[".type"] === def.sectionType);
    const table = el("table", { class: "listTbl" });
    const thead = el("tr");
    def.columns.forEach((col) => thead.appendChild(el("th", { text: fieldLabel(def, col) })));
    thead.appendChild(el("th", { text: "" }));
    table.appendChild(el("thead", {}, [thead]));
    const tbody = el("tbody");
    table.appendChild(tbody);
    body.appendChild(table);

    const editWrap = el("div", { class: "editWrap" });
    body.appendChild(editWrap);

    function closeEdit() { editWrap.innerHTML = ""; }

    function openEdit(section, values) {
      closeEdit();
      const form = el("form", { class: "editForm" });
      const fieldsWrap = el("div", { class: "fields" });
      def.fields.forEach((f) => {
        // The field that names the section (def.nameField) is only typeable
        // when creating a new row -- UCI section identifiers can't be
        // renamed by `set`, only chosen at `add` time -- so it's locked
        // read-only once a row already exists.
        const locked = section && def.nameField === f.key;
        fieldsWrap.appendChild(buildField(locked ? { ...f, type: "readonly" } : f, values ? values[f.key] : undefined));
      });
      form.appendChild(fieldsWrap);
      const actions = el("div", { class: "rowActions" });
      const saveBtn = el("button", { type: "submit", class: "primary", text: section ? "Save" : "Add" });
      const cancelBtn = el("button", { type: "button", class: "secondary", text: "Cancel" });
      cancelBtn.addEventListener("click", closeEdit);
      actions.appendChild(saveBtn); actions.appendChild(cancelBtn);
      form.appendChild(actions);
      form.addEventListener("submit", async (e) => {
        e.preventDefault();
        saveBtn.disabled = true;
        try {
          const vals = readFieldValues(form, def.fields);
          if (section) {
            await ucSet(def.config, section, vals);
            toast("Saved");
          } else {
            let sectionName = "";
            if (def.nameField) {
              sectionName = (vals[def.nameField] || "").trim();
              if (!sectionName) { toast("Name is required", true); saveBtn.disabled = false; return; }
              if (def.nameField === ".name") delete vals[def.nameField]; // not a real UCI option -- only the section id
            }
            const addResult = await ucAdd(def.config, def.sectionType, sectionName, vals);
            if (addResult && addResult.ret !== undefined && addResult.ret !== 0) {
              throw new Error(addResult.output || ("router returned error code " + addResult.ret));
            }
            toast("Added");
          }
          closeEdit();
          await load(); // re-fetch from the router -- confirms the write actually landed, not just that the call didn't throw
        } catch (e) { toast("Save failed: " + (e.message || JSON.stringify(e)), true); }
        saveBtn.disabled = false;
      });
      editWrap.appendChild(form);
    }

    rows.forEach((row) => {
      const tr = el("tr");
      def.columns.forEach((col) => {
        let v = row[col];
        if (Array.isArray(v)) v = v.join(", ");
        if (v === "1" && /enabled|disabled/i.test(col)) v = col === "disabled" ? "Yes" : "Enabled";
        tr.appendChild(el("td", { text: v != null ? String(v) : "" }));
      });
      const actionsTd = el("td", { class: "rowBtns" });
      const editBtn = el("button", { type: "button", class: "tiny", text: "Edit" });
      editBtn.addEventListener("click", () => openEdit(row[".name"], row));
      actionsTd.appendChild(editBtn);
      if (def.deletable) {
        const delBtn = el("button", { type: "button", class: "tiny danger", text: "Delete" });
        delBtn.addEventListener("click", () => confirmDanger(def.config + "." + row[".name"], async () => {
          await ucDelete(def.config, row[".name"]);
          toast("Deleted");
          await load();
        }));
        actionsTd.appendChild(delBtn);
      }
      if (def.extraRowAction) {
        const actionBtn = el("button", { type: "button", class: "tiny", text: def.extraRowAction.label });
        actionBtn.addEventListener("click", async () => {
          actionBtn.disabled = true;
          try { await def.extraRowAction.run(row); toast(def.extraRowAction.label + " done"); }
          catch (e) { toast(def.extraRowAction.label + " failed: " + (e.message || JSON.stringify(e)), true); }
          actionBtn.disabled = false;
        });
        actionsTd.appendChild(actionBtn);
      }
      tr.appendChild(actionsTd);
      tbody.appendChild(tr);
    });

    if (!rows.length) {
      tbody.appendChild(el("tr", {}, [el("td", { colspan: def.columns.length + 1, class: "muted", text: "Nothing here yet." })]));
    }
    if (def.addable) {
      const addBtn = el("button", { type: "button", class: "secondary", text: "+ Add" });
      addBtn.addEventListener("click", () => openEdit(null, null));
      body.appendChild(addBtn);
    }
  }
  await load();
}

function fieldLabel(def, key) {
  const f = def.fields.find((x) => x.key === key);
  return f ? f.label : key;
}

// ===================================================== custom renderers ==
async function renderOverview(mount) {
  const c = card("Device");
  mount.appendChild(c);
  try {
    const board = await rpc.call("/system", "board", {});
    const grid = el("div", { class: "statGrid" });
    const stats = [
      ["Model", board.model], ["Hostname", board.hostname],
      ["Firmware", board.release && board.release.description],
      ["Built", board.release && board.release.builddate],
      ["Kernel", board.kernel], ["System", board.system],
    ];
    stats.forEach(([l,v]) => grid.appendChild(el("div", { class: "stat" }, [
      el("div", { class: "statLabel", text: l }), el("div", { class: "statVal", text: v || "—" }) ])));
    c.appendChild(grid);
  } catch (e) { c.appendChild(el("div", { class: "err", text: "Couldn't read board info" })); }

  const wanCard = card("WAN status (live)");
  mount.appendChild(wanCard);
  try {
    const dump = await rpc.call("/network.interface", "dump", {});
    const ifs = (dump.interface || []).filter((i) => ["wan","wwan","wan6"].includes(i.interface));
    const table = el("table", { class: "listTbl" });
    table.appendChild(el("thead", {}, [el("tr", {}, [["Interface","Up","Address","Uptime"].map((h)=>el("th",{text:h}))].flat())]));
    const tbody = el("tbody");
    ifs.forEach((i) => {
      const addr = (i["ipv4-address"] && i["ipv4-address"][0] && i["ipv4-address"][0].address) || "—";
      tbody.appendChild(el("tr", {}, [
        el("td", { text: i.interface }), el("td", { text: i.up ? "Up" : "Down" }),
        el("td", { text: addr }), el("td", { text: i.uptime ? Math.round(i.uptime/60) + "m" : "—" }),
      ]));
    });
    table.appendChild(tbody);
    wanCard.appendChild(table);
  } catch (e) { wanCard.appendChild(el("div", { class: "err", text: "Couldn't read live interface status" })); }
}

function renderSystemActions(mount) {
  const c = card("Power & reset");
  mount.appendChild(c);
  const row = el("div", { class: "rowActions" });

  const reboot = el("button", { class: "danger", text: "Reboot router" });
  reboot.addEventListener("click", () => confirmDanger("system.reboot", async () => {
    await rpc.call("/juci/system", "reboot", {});
    toast("Reboot sent");
  }));

  const factory = el("button", { class: "danger", text: "Factory reset" });
  factory.addEventListener("click", () => confirmDanger("system.defaultreset", async () => {
    await rpc.call("/juci/system", "defaultreset", {});
    toast("Factory reset sent");
  }));

  row.appendChild(reboot); row.appendChild(factory);
  c.appendChild(row);
  c.appendChild(el("div", { class: "fnote", text: "Both require typing DELETE to confirm, and factory reset erases all configuration on the router." }));
}

// -------- Advanced: full raw ubus browser (fallback for everything else) --
async function renderAdvanced(mount) {
  let ubusList;
  try { ubusList = await rpc.list(); }
  catch (e) { mount.appendChild(el("div", { class: "err", text: "Couldn't list objects" })); return; }

  const wrap = el("div", { class: "advWrap" });
  const side = el("div", { class: "advSide" });
  const filter = el("input", { placeholder: "Filter objects / methods..." });
  side.appendChild(filter);
  const list = el("div", { class: "advList" });
  side.appendChild(list);
  const main = el("div", { class: "advMain" });
  wrap.appendChild(side); wrap.appendChild(main);
  mount.appendChild(wrap);

  const names = Object.keys(ubusList).sort();
  const groups = {};
  names.forEach((obj) => {
    const methods = Object.keys(ubusList[obj]).sort();
    const g = el("div", { class: "advGroup" });
    const head = el("div", { class: "advObjName", text: obj });
    head.addEventListener("click", () => g.classList.toggle("open"));
    g.appendChild(head);
    const mw = el("div", { class: "advMethods" });
    methods.forEach((m) => {
      const known = !!(SCHEMA[obj] && SCHEMA[obj][m]);
      const danger = isDangerous(obj, m);
      const btn = el("button", { class: "advMethodBtn", type: "button" });
      btn.innerHTML = escapeHtml(m) + (known ? ' <span class="tag known">form</span>' : "") + (danger ? ' <span class="tag danger">danger</span>' : "");
      btn.addEventListener("click", () => selectAdvCall(main, obj, m));
      mw.appendChild(btn);
    });
    g.appendChild(mw);
    groups[obj] = g;
    list.appendChild(g);
  });
  filter.addEventListener("input", () => {
    const q = filter.value.trim().toLowerCase();
    names.forEach((obj) => {
      const g = groups[obj];
      let any = obj.toLowerCase().includes(q);
      g.querySelectorAll(".advMethodBtn").forEach((btn) => {
        const t = btn.textContent.toLowerCase();
        const m = !q || t.includes(q) || obj.toLowerCase().includes(q);
        btn.style.display = m ? "" : "none";
        if (m) any = true;
      });
      g.style.display = any || !q ? "" : "none";
      if (q && any) g.classList.add("open");
    });
  });
  main.appendChild(el("div", { class: "muted", text: "Pick an object and method on the left." }));
}

function selectAdvCall(main, obj, method) {
  main.innerHTML = "";
  const def = SCHEMA[obj] && SCHEMA[obj][method];
  const danger = isDangerous(obj, method);
  main.appendChild(el("h3", { text: obj + "." + method + "()" }));
  if (danger) main.appendChild(el("span", { class: "tag danger", text: "danger" }));
  if (def && def.note) main.appendChild(el("div", { class: "fnote", text: def.note }));

  let getArgs;
  if (def && def.fields) {
    const fieldsWrap = el("div", { class: "fields" });
    def.fields.forEach((f) => fieldsWrap.appendChild(buildField({ key: f.name, label: f.name + (f.optional?" (optional)":"") + (f.note?" -- "+f.note:""), type: f.type === "json" ? "list" : (f.type || "text") }, "")));
    main.appendChild(fieldsWrap);
    getArgs = () => {
      const args = {};
      def.fields.forEach((f) => {
        const input = fieldsWrap.querySelector(`[data-key="${CSS.escape(f.name)}"]`);
        const v = input.value;
        if (!v && f.optional) return;
        if (f.type === "number") args[f.name] = Number(v);
        else if (f.type === "bool") args[f.name] = v === "true" || v === "1";
        else if (f.type === "json") { try { args[f.name] = JSON.parse(v); } catch (e) { args[f.name] = v; } }
        else args[f.name] = v;
      });
      return args;
    };
  } else {
    const ta = el("textarea", { placeholder: "{}" }); ta.value = "{}";
    main.appendChild(el("div", { class: "fnote", text: "No known schema -- raw JSON args." }));
    main.appendChild(ta);
    getArgs = () => JSON.parse(ta.value || "{}");
  }

  const callBtn = el("button", { class: "primary", text: "Call" });
  const resultBox = el("div", { class: "resultBox" });
  callBtn.addEventListener("click", async () => {
    let args;
    try { args = getArgs(); } catch (e) { resultBox.innerHTML = `<pre class="err">${escapeHtml(e.message)}</pre>`; return; }
    const run = async () => {
      try {
        const res = await rpc.call(obj, method, args);
        resultBox.innerHTML = `<pre>${escapeHtml(JSON.stringify(res, null, 2))}</pre>`;
      } catch (err) {
        resultBox.innerHTML = `<pre class="err">${escapeHtml(String(err && (err.str || err.message) || JSON.stringify(err)))}</pre>`;
      }
    };
    if (danger) confirmDanger(obj + "." + method, run); else await run();
  });
  main.appendChild(callBtn);
  main.appendChild(resultBox);
}

// ============================================================= nav ======
let currentPageId = null;
function buildNav() {
  const nav = $("nav");
  nav.innerHTML = "";
  PAGES.forEach((p) => {
    const btn = el("button", { class: "navBtn", type: "button" });
    btn.innerHTML = `<span class="navIcon">${p.icon}</span><span>${p.title}</span>`;
    btn.addEventListener("click", () => selectPage(p.id));
    btn.dataset.id = p.id;
    nav.appendChild(btn);
  });
}

async function selectPage(id) {
  currentPageId = id;
  document.querySelectorAll(".navBtn").forEach((b) => b.classList.toggle("active", b.dataset.id === id));
  const page = PAGES.find((p) => p.id === id);
  const main = $("mainContent");
  main.innerHTML = "";
  main.appendChild(el("h2", { class: "pageTitle", text: page.title }));
  for (const sec of page.sections) {
    if (sec.kind === "fixed") await renderFixedCard(main, sec);
    else if (sec.kind === "fixedByType") await renderFixedByTypeCard(main, sec);
    else if (sec.kind === "list") await renderListCard(main, sec);
    else if (sec.kind === "custom") await sec.render(main);
  }
}

// ============================================================ login ======
// Only the router's own session token (sid) is cached -- a short-lived,
// server-revocable handle, not a secret. The password itself is never
// stored; your browser's own password manager can offer to remember the
// login field normally, which is a safer place for that than anything
// built here.
const SESSION_KEY = "routerConsole.session";
function saveSession(data) { try { localStorage.setItem(SESSION_KEY, JSON.stringify(data)); } catch (e) {} }
function loadSession() { try { return JSON.parse(localStorage.getItem(SESSION_KEY) || "null"); } catch (e) { return null; } }
function clearSession() { try { localStorage.removeItem(SESSION_KEY); } catch (e) {} }

function enterApp(address, user) {
  routerAddress = address;
  rpc.onDisconnected = onDisconnected;
  $("whoUser").textContent = user;
  $("whoHost").textContent = address;
  $("login").style.display = "none";
  $("app").classList.add("active");
  buildNav();
  selectPage(PAGES[0].id);
  updateConnStatus();
}

async function doLogin(address, port, proto, user, pass) {
  await rpc.connect(`${proto}://${address}:${port}/websocket/`);
  $("loginStatus").textContent = "Logging in...";
  await rpc.login(user, pass);
  saveSession({ address, port, proto, user, sid: rpc.sid });
  enterApp(address, user);
}

$("btnLogin").addEventListener("click", async () => {
  const address = $("f_address").value.trim();
  const port = $("f_port").value.trim() || "80";
  const proto = $("f_proto").value;
  const user = $("f_user").value.trim();
  const pass = $("f_pass").value;
  $("loginError").textContent = "";
  $("loginStatus").textContent = "Connecting...";
  $("btnLogin").disabled = true;
  try {
    await doLogin(address, port, proto, user, pass);
  } catch (e) {
    $("loginError").textContent = "Failed: " + (e && e.message ? e.message : JSON.stringify(e));
    $("loginStatus").textContent = "";
  } finally { $("btnLogin").disabled = false; }
});
$("btnLogout").addEventListener("click", async () => {
  clearSession();
  try { await rpc.logout(); } catch (e) {}
  rpc.disconnect();
  location.reload();
});

// Try to silently resume a cached session before showing the login form at
// all. If the sid has expired (idle timeout, router reboot, you logged out
// elsewhere) this just falls back to the ordinary login screen, pre-filled
// with the saved address/username so you only have to retype the password.
(async function tryResumeSession() {
  const saved = loadSession();
  if (!saved) return;
  $("f_address").value = saved.address;
  $("f_port").value = saved.port;
  $("f_proto").value = saved.proto;
  $("f_user").value = saved.user;
  $("loginStatus").textContent = "Resuming saved session...";
  try {
    await rpc.connect(`${saved.proto}://${saved.address}:${saved.port}/websocket/`);
    rpc.sid = saved.sid;
    await rpc.call("/system", "board", {}); // cheap, read-only call just to prove the sid still works
    enterApp(saved.address, saved.user);
  } catch (e) {
    rpc.disconnect();
    clearSession();
    $("loginStatus").textContent = "";
    // sid didn't work -- ordinary login screen stays up, already pre-filled above
  }
})();

function updateConnStatus() {
  $("connStatus").textContent = rpc.connected ? "● live" : "● disconnected";
  $("connStatus").className = rpc.connected ? "ok" : "bad";
}
setInterval(updateConnStatus, 3000);

let disconnectShown = false;
function onDisconnected() {
  if (disconnectShown) return;
  disconnectShown = true;
  updateConnStatus();
  const bar = el("div", { id: "disconnectBar" });
  bar.appendChild(el("span", { text: "Connection to the router was lost (idle timeout or it dropped off the network)." }));
  const btn = el("button", { class: "primary", text: "Reconnect" });
  btn.addEventListener("click", () => location.reload());
  bar.appendChild(btn);
  document.body.appendChild(bar);
}
