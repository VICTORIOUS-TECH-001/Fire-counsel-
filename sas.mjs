// Student Administration Suite, reads and writes exclusively through
// /api/v1/sas. The server decides every permission and every number; this
// module only renders what the server returns. No value is invented here.

const $ = (id) => document.getElementById(id);
const state = { auth: null, section: "overview", overview: null, institutions: [], pages: {}, premTarget: null, premMode: "grant", instEditId: null, geo: null };

// ---- API ------------------------------------------------------------------
async function api(path, { method = "GET", body, raw = false } = {}) {
  const authClient = await import("./firebase/auth-client.mjs");
  const headers = await authClient.getApiAuthorizationHeader();
  const response = await fetch(`/api/v1/sas${path}`, {
    method,
    headers: { ...headers, ...(body ? { "Content-Type": "application/json" } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  if (raw && response.ok) return response;
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(payload.error || `Request failed (${response.status}).`);
    error.code = payload.code;
    error.status = response.status;
    throw error;
  }
  return payload.data;
}

function fmtDate(value) {
  if (!value) return "-";
  return new Date(value).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
}
function fmtDateTime(value) {
  if (!value) return "-";
  return new Date(value).toLocaleString(undefined, { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
}
function esc(value) {
  return String(value ?? "").replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch]));
}
function pill(text, kind = "off") { return `<span class="sas-pill ${kind}">${esc(text)}</span>`; }
function emptyRow(cols, message) { return `<tr><td colspan="${cols}" class="sas-muted" style="text-align:center;padding:22px">${esc(message)}</td></tr>`; }

// ---- SVG charts (rendered only from server-provided numbers) --------------
function barChart(items, { labelKey, valueKey, color = "#FF8C1A" } = {}) {
  if (!items.length) return `<div class="sas-empty">No data yet, this chart fills in as students register.</div>`;
  const width = 520, height = 190, padL = 8, padB = 26, padT = 10;
  const max = Math.max(...items.map((item) => Number(item[valueKey]) || 0), 1);
  const step = (width - padL * 2) / items.length;
  const barW = Math.min(step * 0.62, 34);
  const bars = items.map((item, index) => {
    const value = Number(item[valueKey]) || 0;
    const h = Math.round(((height - padB - padT) * value) / max);
    const x = padL + index * step + (step - barW) / 2;
    const y = height - padB - h;
    return `<rect x="${x}" y="${y}" width="${barW}" height="${Math.max(h, 1)}" rx="4" fill="${color}"><title>${esc(item[labelKey])}: ${value}</title></rect>
      <text x="${x + barW / 2}" y="${height - padB + 14}" text-anchor="middle" font-size="8" fill="#8b8791">${esc(String(item[labelKey]).slice(5) || String(item[labelKey]).slice(0, 6))}</text>`;
  }).join("");
  return `<svg viewBox="0 0 ${width} ${height}" role="img" aria-label="Bar chart">${bars}<line x1="${padL}" y1="${height - padB}" x2="${width - padL}" y2="${height - padB}" stroke="#e7e3eb"/></svg>`;
}

function hBarChart(items, { labelKey, valueKey, color = "#FF8C1A" } = {}) {
  if (!items.length) return `<div class="sas-empty">No data yet.</div>`;
  const top = items.slice(0, 8);
  const width = 520, rowH = 22;
  const max = Math.max(...top.map((item) => Number(item[valueKey]) || 0), 1);
  const rows = top.map((item, index) => {
    const value = Number(item[valueKey]) || 0;
    const w = Math.round(((width - 200) * value) / max);
    return `<text x="0" y="${index * rowH + 13}" font-size="9" fill="#5d5766">${esc(String(item[labelKey]).slice(0, 26))}</text>
      <rect x="190" y="${index * rowH + 4}" width="${Math.max(w, 2)}" height="11" rx="4" fill="${color}"/>
      <text x="${196 + w}" y="${index * rowH + 13}" font-size="9" fill="#8b8791">${value}</text>`;
  }).join("");
  return `<svg viewBox="0 0 ${width} ${top.length * rowH}" role="img" aria-label="Horizontal bar chart">${rows}</svg>`;
}

// ---- Sections -------------------------------------------------------------
async function loadOverview() {
  const data = await api("/overview");
  state.overview = data;
  $("sas-who").textContent = data.scope === "institution"
    ? "Signed in as institutional administrator, your institution only."
    : "Signed in as platform administrator, server-verified.";
  const s = data.students;
  const metrics = [
    ["Total accounts", s.total, "Every student profile"],
    ["Active students", s.active_students, "Signed in within 30 days"],
    ["New today", s.new_today, `This month: ${s.new_this_month}`],
    ["Registration complete", `${s.profile_completion_rate}%`, `${s.completed_profiles} complete · ${s.incomplete_profiles} pending`],
    ["Premium active", data.plans.active_premium, `Expired: ${data.plans.expired_premium} · Free: ${data.plans.free}`],
    ["Institutions", data.institutions.total, `${data.institutions.verified} verified · ${data.institutions.pending} pending`]
  ];
  $("sas-metrics").innerHTML = metrics.map(([label, value, note], index) =>
    `<article class="quota-card"><span class="quota-label">${String(index + 1).padStart(2, "0")} · ${esc(label)}</span><strong>${esc(value)}</strong><small>${esc(note)}</small></article>`).join("");
  $("sas-growth-chart").innerHTML = barChart(data.registration_growth, { labelKey: "month", valueKey: "students" });
  $("sas-plan-chart").innerHTML = barChart(
    [{ plan: "Free", n: data.plans.free }, { plan: "Premium", n: data.plans.active_premium }, { plan: "Expired", n: data.plans.expired_premium }],
    { labelKey: "plan", valueKey: "n", color: "#FF8C1A" });
  $("sas-level-chart").innerHTML = hBarChart(data.by_level, { labelKey: "level", valueKey: "students" });
  $("sas-inst-chart").innerHTML = hBarChart(data.by_institution, { labelKey: "institution", valueKey: "students", color: "#FF8C1A" });
}

const instState = { offset: 0, limit: 25 };
async function loadInstitutions() {
  const params = new URLSearchParams({
    q: $("sas-inst-q").value.trim(), state: $("sas-inst-state").value,
    ownership: $("sas-inst-ownership").value, verification_status: $("sas-inst-verification").value,
    sort: $("sas-inst-sort").value, limit: instState.limit, offset: instState.offset
  });
  const data = await api(`/institutions?${params}`);
  state.institutions = data.institutions;
  const tbody = $("sas-inst-table").querySelector("tbody");
  tbody.innerHTML = data.institutions.length ? data.institutions.map((row) => `
    <tr data-id="${esc(row.id)}">
      <td><strong>${esc(row.name)}</strong>${row.abbreviation ? ` <span class="sas-muted">(${esc(row.abbreviation)})</span>` : ""}</td>
      <td>${esc(row.institution_type)}</td>
      <td>${esc(row.ownership_type)}</td>
      <td>${esc(row.state || "-")}</td>
      <td>${row.law_programme_status === "confirmed" ? pill("Confirmed", "ok") : esc(row.law_programme_status || "unconfirmed")}</td>
      <td>${row.verification_status === "verified" ? pill("Verified", "ok") : row.verification_status === "pending" ? pill("Pending", "warn") : pill("Rejected", "off")}${row.is_active === false ? pill("Inactive", "off") : ""}</td>
      <td>${esc(row.student_count ?? 0)}</td>
      <td><button class="sas-mini" data-open="${esc(row.id)}">Open</button></td>
    </tr>`).join("") : emptyRow(8, "No institutions match these filters.");
  $("sas-inst-count").textContent = `Showing ${data.institutions.length} of ${data.total} institutions`;
  $("sas-inst-prev").disabled = instState.offset === 0;
  $("sas-inst-next").disabled = instState.offset + instState.limit >= data.total;
}

// Bulk enable/disable every institution in one action, the "Enable all
// universities" control. Confirmed because it changes the registration directory
// for every student at once.
function setInstStatus(text, kind = "") {
  const el = $("sas-inst-status");
  if (!el) return;
  el.textContent = text;
  el.dataset.kind = kind;
}

async function bulkInstitutionStatus(active) {
  const count = await api("/institutions?limit=1").then((d) => d.total).catch(() => null);
  const scope = $("sas-inst-verification").value
    ? ` (${$("sas-inst-verification").value} only)`
    : "";
  if (!confirm(`${active ? "Enable" : "Disable"} ALL institutions${scope}?\nThis changes which institutions students can pick when they register${count != null ? `, ${count} institutions are in the directory` : ""}.`)) return;
  setInstStatus(active ? "Enabling all institutions…" : "Disabling all institutions…", "");
  try {
    const data = await api("/institutions/bulk-status", { method: "POST", body: { active, verification_status: $("sas-inst-verification").value || undefined } });
    setInstStatus(`${data.data.updated} institution(s) set to ${active ? "active" : "inactive"}.`, "ok");
    loadInstitutions();
  } catch (error) {
    setInstStatus(error.message || "Could not update institutions.", "error");
  }
}

async function openInstitution(id) {
  const data = await api(`/institutions/${id}`);
  const inst = data.institution;
  const detail = $("sas-inst-detail");
  detail.hidden = false;
  detail.innerHTML = `
    <div class="editor-toolbar"><div><strong>${esc(inst.name)}</strong><small>${esc(inst.common_name || "")} ${inst.abbreviation ? `· ${esc(inst.abbreviation)}` : ""} · ${esc(inst.city || "")} ${inst.state ? `, ${esc(inst.state)}` : ""}</small></div>
      <div class="editor-actions">
        <button class="sas-mini" id="sas-inst-edit">Edit</button>
        ${inst.verification_status !== "verified" ? `<button class="sas-mini" id="sas-inst-approve">Approve</button>` : ""}
        ${inst.verification_status === "pending" ? `<button class="sas-mini danger" id="sas-inst-reject">Reject</button>` : ""}
        <button class="sas-mini ${inst.is_active ? "danger" : ""}" id="sas-inst-toggle">${inst.is_active ? "Mark inactive" : "Reactivate"}</button>
      </div></div>
    <div class="sas-detail-grid">
      <div><span>OWNERSHIP</span><strong>${esc(inst.ownership_type)}</strong></div>
      <div><span>TYPE</span><strong>${esc(inst.institution_type)}</strong></div>
      <div><span>WEBSITE</span><strong>${inst.website ? `<a href="${esc(inst.website)}" target="_blank" rel="noopener">${esc(inst.website)}</a>` : "-"}</strong></div>
      <div><span>LAW PROGRAMME</span><strong>${esc(inst.law_programme_name || "-")} · ${esc(inst.law_programme_status || "unconfirmed")}</strong></div>
      <div><span>VERIFICATION</span><strong>${esc(inst.verification_status)}${inst.verification_source ? ` · <a href="${esc(inst.verification_source)}" target="_blank" rel="noopener">source</a>` : ""}</strong></div>
      <div><span>STUDENTS</span><strong>${esc(inst.student_count ?? 0)}</strong></div>
    </div>
    <strong style="font-size:10px">Recorded sources</strong>
    <div class="sas-table-wrap"><table class="sas-table"><thead><tr><th>Claim</th><th>Source</th><th>Retrieved</th><th>Status</th><th>Notes</th></tr></thead><tbody>
      ${data.sources.length ? data.sources.map((src) => `<tr><td>${esc(src.claim)}</td><td><a href="${esc(src.source_url)}" target="_blank" rel="noopener">${esc(src.source_title || src.source_url)}</a></td><td>${fmtDate(src.retrieved_at)}</td><td>${esc(src.verification_status)}</td><td class="sas-muted">${esc(src.notes || "")}</td></tr>`).join("") : emptyRow(5, "No sources recorded yet, add one before approving.")}
    </tbody></table></div>`;
  const refresh = () => { loadInstitutions(); openInstitution(id); };
  $("sas-inst-edit")?.addEventListener("click", () => openInstitutionDialog(inst));
  $("sas-inst-approve")?.addEventListener("click", async () => {
    await api(`/institutions/${id}/review`, { method: "POST", body: { decision: "verified" } }); refresh();
  });
  $("sas-inst-reject")?.addEventListener("click", async () => {
    await api(`/institutions/${id}/review`, { method: "POST", body: { decision: "rejected" } }); refresh();
  });
  $("sas-inst-toggle")?.addEventListener("click", async () => {
    await api(`/institutions/${id}/status`, { method: "POST", body: { active: !inst.is_active } }); refresh();
  });
}

function openInstitutionDialog(inst = null) {
  state.instEditId = inst?.id || null;
  $("sas-inst-dialog-title").textContent = inst ? "Edit institution" : "Add institution";
  $("sas-inst-name").value = inst?.name || "";
  $("sas-inst-common").value = inst?.common_name || "";
  $("sas-inst-abbr").value = inst?.abbreviation || "";
  $("sas-inst-type").value = inst?.institution_type || "university";
  $("sas-inst-own").value = inst?.ownership_type || "unknown";
  $("sas-inst-statefield").value = inst?.state || "";
  $("sas-inst-city").value = inst?.city || "";
  $("sas-inst-website").value = inst?.website || "";
  $("sas-inst-source").value = "";
  $("sas-inst-lawname").value = inst?.law_programme_name || "";
  $("sas-inst-lawstatus").value = inst?.law_programme_status || "unconfirmed";
  $("sas-inst-dialog-note").textContent = inst
    ? "Verification status is changed through Approve/Reject, not by editing."
    : "New institutions start as Pending. Add the source URL that proves the name, approval is a separate, deliberate step.";
  $("sas-inst-dialog").showModal();
}

const stuState = { offset: 0, limit: 25 };
const studentFilters = () => ({ q: $("sas-stu-q").value.trim(), level: $("sas-stu-level").value, plan: $("sas-stu-plan").value, completed: $("sas-stu-completed").value });

async function loadStudents(target = "students") {
  const filters = target === "premium" ? { q: $("sas-prem-q").value.trim() } : studentFilters();
  const params = new URLSearchParams({ ...filters, limit: stuState.limit, offset: stuState.offset });
  const data = await api(`/students?${params}`);
  const tbody = $("sas-stu-table").querySelector("tbody");
  tbody.innerHTML = data.students.length ? data.students.map((row) => {
    const active = row.premium === true && (!row.premium_until || new Date(row.premium_until) > new Date());
    return `<tr data-uid="${esc(row.firebase_uid)}">
      <td><strong>${esc(row.full_name || "-")}</strong><br><span class="sas-muted">${esc(row.email)}</span></td>
      <td>${esc(row.username || "-")}</td>
      <td>${row.institution_name || row.institution_request ? `${esc(row.institution_name || "")}${row.institution_request ? ` <em>(requested: ${esc(row.institution_request)})</em>` : ""}` : "-"}</td>
      <td>${esc(row.academic_level || "-")}</td>
      <td>${active ? pill("Premium", "hot") : pill("Free", "off")}</td>
      <td>${row.profile_completed ? pill("Complete", "ok") : pill("Pending", "warn")}</td>
      <td class="sas-muted">${fmtDate(row.created_at)}</td>
    </tr>`;
  }).join("") : emptyRow(7, "No students match this search.");
  $("sas-stu-count").textContent = `Showing ${data.students.length} of ${data.total}`;
  $("sas-stu-prev").disabled = stuState.offset === 0;
  $("sas-stu-next").disabled = stuState.offset + stuState.limit >= data.total;
  if (target === "premium") loadPremiumTable(data);
  void target;
}

function loadPremiumTable(data) {
  const tbody = $("sas-prem-table").querySelector("tbody");
  tbody.innerHTML = data.students.length ? data.students.map((row) => {
    const active = row.premium === true && (!row.premium_until || new Date(row.premium_until) > new Date());
    return `<tr>
      <td><strong>${esc(row.full_name || "-")}</strong><br><span class="sas-muted">${esc(row.email)}</span></td>
      <td class="sas-muted">${esc(row.firebase_uid)}</td>
      <td>${active ? pill("Premium", "hot") : row.premium ? pill("Expired", "warn") : pill("Free", "off")}</td>
      <td>${row.premium_until ? fmtDate(row.premium_until) : active ? "No expiry" : "-"}</td>
      <td class="sas-muted">${esc(row.premium_source || "-")}</td>
      <td>
        <button class="sas-mini" data-prem="grant" data-uid="${esc(row.firebase_uid)}" data-name="${esc(row.full_name || row.email)}">Grant</button>
        ${active ? `<button class="sas-mini" data-prem="extend" data-uid="${esc(row.firebase_uid)}" data-name="${esc(row.full_name || row.email)}" data-until="${esc(row.premium_until || "")}">Extend</button>
        <button class="sas-mini danger" data-prem="revoke" data-uid="${esc(row.firebase_uid)}" data-name="${esc(row.full_name || row.email)}">Revoke</button>` : ""}
      </td>
    </tr>`;
  }).join("") : emptyRow(6, "Search for a student by exact name, email, username or UID.");
  $("sas-prem-count").textContent = `Showing ${data.students.length} of ${data.total}`;
}

// The choices of the edit form: every state with its local governments, and the levels.
async function loadGeo() {
  state.geo ||= await api("/geo");
  return state.geo;
}

const LGA_NOT_LISTED = "Other / Not listed";

/** The options of one list; a stored value that the list lacks stays selectable. */
function options(values, chosen, empty) {
  const known = !chosen || values.includes(chosen) ? values : [chosen, ...values];
  return ["", ...known].map((value) =>
    `<option value="${esc(value)}"${value === chosen ? " selected" : ""}>${esc(value || empty)}</option>`).join("");
}
const lgaOptions = (stateName, chosen = "") => options(
  [...(state.geo.states.find((entry) => entry.state === stateName)?.lgas || []), LGA_NOT_LISTED], chosen, ", select LGA - ");

/** Institution administrators may read a record but not change it. */
const mayEditStudents = () => state.overview?.scope !== "institution";

async function openStudent(uid) {
  const [data] = await Promise.all([api(`/students/${encodeURIComponent(uid)}`), mayEditStudents() && loadGeo()]);
  renderStudent(data);
  // The record opens under a list of up to 25 students.
  $("sas-stu-detail").scrollIntoView();
}

function renderStudent({ student: st, browser, memberships: [m] }, message = "") {
  const editable = mayEditStudents();
  const active = st.premium === true && (!st.premium_until || new Date(st.premium_until) > new Date());
  const level = m?.academic_level || "";
  const fact = (label, html) => `<div><span>${label}</span><strong>${html}</strong></div>`;
  const detail = $("sas-stu-detail");
  detail.hidden = false;
  detail.innerHTML = `<form class="sas-edit-form" id="sas-stu-form">
    <div class="editor-toolbar"><div><strong>${esc(st.full_name || "-")}</strong><small>${esc(st.email)}</small></div>
      ${editable ? `<div class="editor-actions">
        <button type="button" class="sas-mini" data-prem="grant" data-uid="${esc(st.firebase_uid)}" data-name="${esc(st.full_name || st.email)}">Grant premium</button>
        ${browser ? `<button type="button" class="sas-mini danger" data-reset-browser="${esc(st.firebase_uid)}" data-name="${esc(st.full_name || st.email)}">Reset browser</button>` : ""}
        <button type="button" class="sas-mini" data-password-reset="${esc(st.firebase_uid)}" data-name="${esc(st.full_name || st.email)}" data-email="${esc(st.email)}">Send password reset</button>
        <button type="button" class="sas-mini danger" data-wipe-student="${esc(st.firebase_uid)}" data-name="${esc(st.full_name || st.email)}" data-email="${esc(st.email)}">Wipe account</button>
        <button type="submit" class="sas-mini" id="sas-stu-save">Save changes</button>
        <button type="button" class="sas-mini" id="sas-stu-refresh">Refresh</button></div>` : ""}</div>
    ${editable ? `<p class="sas-edit-status" id="sas-stu-status" role="status"></p>
    <div class="sas-edit-grid">
      <label>Full name<input name="full_name" value="${esc(st.full_name || "")}" maxlength="120"></label>
      <label>Phone number<input name="phone_number" type="tel" value="${esc(st.phone_number || "")}" placeholder="0803 123 4567"></label>
      <label>State of origin<select name="state_of_origin">${options(state.geo.states.map((entry) => entry.state), st.state_of_origin || "", ", select state - ")}</select></label>
      <label>Local government area<select name="local_government_area">${lgaOptions(st.state_of_origin, st.local_government_area || (st.lga_request ? LGA_NOT_LISTED : ""))}</select></label>
      <label>Name of the LGA that is not listed<input name="lga_request" value="${esc(st.lga_request || "")}" maxlength="200"></label>
      <label>Academic level<select name="level">${options(state.geo.levels, level, ", select level - ")}</select></label>
    </div>` : ""}
    <div class="sas-detail-grid">
      ${fact("USERNAME", esc(st.username || "-"))}
      ${editable ? "" : fact("PHONE", esc(st.phone_number || "-"))
        + fact("STATE · LGA", `${esc(st.state_of_origin || "-")}${st.local_government_area ? ` · ${esc(st.local_government_area)}` : ""}${st.lga_request ? ` · requested: ${esc(st.lga_request)}` : ""}`)
        + fact("LEVEL", esc(level || "-"))}
      ${fact("INSTITUTION", `${esc(m?.institution_name || st.institution_request || "-")}${m?.membership_status === "pending" ? ` ${pill("Not confirmed", "warn")}` : ""}`)}
      ${fact("PLAN", `${active ? pill("Premium", "hot") : pill("Free", "off")} ${st.premium_until ? `· expires ${fmtDate(st.premium_until)}` : ""}`)}
      ${fact("ACCOUNT", esc(st.account_status))}
      ${fact("JOINED", fmtDate(st.created_at))}
      ${fact("REGISTERED BROWSER", `<span id="sas-stu-browser">${browser ? `Since ${fmtDate(browser.bound_at)}` : "None"}</span>`)}
      ${fact("FIRE COUNSEL Ai ID", esc(st.firebase_uid))}
    </div></form>`;
  if (editable) editStudent(st.firebase_uid, $("sas-stu-form"), message);
}

function say(text, kind = "") {
  $("sas-stu-status").textContent = text;
  $("sas-stu-status").className = `sas-edit-status ${kind}`;
}

/** Wires the edit form. Only what changed is sent; the server checks every value. */
function editStudent(uid, form, message) {
  const { state_of_origin: origin, local_government_area: lga, lga_request: request } = form.elements;
  const save = $("sas-stu-save");
  // The free-text name is asked for only when the LGA is not in the list.
  const syncRequest = () => {
    request.required = lga.value === LGA_NOT_LISTED;
    request.closest("label").hidden = !request.required;
    if (!request.required) request.value = "";
  };
  const read = () => Object.fromEntries([...new FormData(form)].map(([name, value]) => [name, value.trim()]));
  syncRequest();
  const original = read();
  if (message) { say(message, "sas-ok"); save.focus(); }

  origin.addEventListener("change", () => { lga.innerHTML = lgaOptions(origin.value); syncRequest(); });
  lga.addEventListener("change", syncRequest);
  form.addEventListener("input", () => say(""));
  $("sas-stu-refresh").addEventListener("click", () => openStudent(uid).catch(showError));
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (save.disabled) return;
    const values = read();
    const changed = Object.keys(values).filter((name) => values[name] !== original[name]);
    if (!changed.length) return say("No changes to save.");
    // The server checks a state and its LGA together, so those three travel together.
    const place = [origin.name, lga.name, request.name];
    if (changed.some((name) => place.includes(name))) changed.push(...place);
    save.disabled = true;
    say("Saving…");
    try {
      const saved = await api(`/students/${encodeURIComponent(uid)}`, {
        method: "PATCH", body: Object.fromEntries(changed.map((name) => [name, values[name]]))
      });
      // Another student may have been opened while this one was being saved.
      if (form.isConnected) renderStudent(saved, "Saved.");
      loadStudents().catch(showError);
    } catch (error) {
      save.disabled = false;
      if (!form.isConnected) return showError(error);
      say(error.message, "sas-err");
    }
  });
}

async function loadRequests() {
  const [rows, memberships] = await Promise.all([api("/registrations/requests"), api("/registrations/memberships")]);
  $("sas-member-table").querySelector("tbody").innerHTML = memberships.length ? memberships.map((row) => {
    const button = (status, label, kind = "") => `<button class="sas-mini ${kind}" type="button" data-member="${status}" data-uid="${esc(row.firebase_uid)}" data-university="${esc(row.university_id)}">${label}</button>`;
    return `<tr><td><strong>${esc(row.full_name || "-")}</strong></td><td class="sas-muted">${esc(row.email)}</td>
    <td>${esc(row.institution_name)}</td><td>${esc(row.academic_level || "-")}</td><td class="sas-muted">${fmtDate(row.joined_at)}</td>
    <td>${state.overview?.scope === "institution" ? "" : `${button("active", "Confirm")} ${button("suspended", "Refuse", "danger")}`}</td></tr>`;
  }).join("") : emptyRow(6, "No memberships are waiting.");
  const tbody = $("sas-req-table").querySelector("tbody");
  tbody.innerHTML = rows.length ? rows.map((row) => `<tr>
    <td><strong>${esc(row.full_name || "-")}</strong></td><td class="sas-muted">${esc(row.email)}</td>
    <td>${esc(row.institution_request || "-")}</td><td>${esc(row.lga_request || "-")}</td>
    <td>${esc(row.state_of_origin || "-")}</td><td class="sas-muted">${fmtDate(row.created_at)}</td></tr>`).join("")
    : emptyRow(6, "No open requests. Unlisted institutions and LGAs students type in appear here.");
}

async function loadPremiumSection() {
  loadStudents("premium");
  const stats = await api("/premium/stats");
  $("sas-plan-cards").innerHTML = [
    ["Total students", stats.total_students, "Every account"],
    ["Free plan", stats.free_students, "The default"],
    ["Premium active", stats.active_premium, "Flag on and unexpired"],
    ["Expired premium", stats.expired_premium, "Flag on but past the expiry"],
    ["Admin-granted", stats.admin_granted, "Granted in this suite"],
    ["Paid", stats.paid, "From a payment provider, not revocable here"]
  ].map(([label, value, note], index) =>
    `<article class="quota-card"><span class="quota-label">${String(index + 1).padStart(2, "0")} · ${esc(label)}</span><strong>${esc(value)}</strong><small>${esc(note)}</small></article>`).join("");
}

function openPremiumDialog(mode, uid, name, currentUntil = "") {
  state.premMode = mode;
  state.premTarget = { uid, name, currentUntil };
  $("sas-premium-title").textContent = mode === "grant" ? "Grant premium" : mode === "extend" ? "Extend premium" : mode === "suspend" ? "Suspend premium" : "Revoke premium";
  $("sas-premium-target").textContent = `${name} · ${uid}`;
  const durationRow = $("sas-premium-days").closest("label");
  durationRow.hidden = mode === "revoke" || mode === "suspend";
  $("sas-premium-note").closest("label").hidden = false;
  updatePremiumPreview();
  $("sas-premium-dialog").showModal();
}

function updatePremiumPreview() {
  const mode = state.premMode;
  const target = state.premTarget || {};
  if (mode === "revoke" || mode === "suspend") {
    $("sas-premium-until").textContent = "premium ends immediately";
    return;
  }
  const days = $("sas-premium-days").value === "custom"
    ? Number($("sas-premium-custom").value || 0)
    : Number($("sas-premium-days").value);
  if (!days) { $("sas-premium-until").textContent = "-"; return; }
  const base = mode === "extend" && target.currentUntil && new Date(target.currentUntil) > new Date()
    ? new Date(target.currentUntil)
    : new Date();
  const until = new Date(base.getTime() + days * 86400e3);
  $("sas-premium-until").textContent = fmtDateTime(until);
}

async function submitPremium() {
  const { uid } = state.premTarget || {};
  if (!uid) return;
  const reason = $("sas-premium-reason").value;
  const note = $("sas-premium-note").value.trim();
  const mode = state.premMode;
  const days = $("sas-premium-days").value === "custom" ? Number($("sas-premium-custom").value) : Number($("sas-premium-days").value);
  await api(`/premium/${mode === "grant" ? "grant" : mode === "extend" ? "extend" : "revoke"}`, {
    method: "POST",
    body: {
      firebase_uid: uid, reason, note: note || undefined,
      ...(mode === "revoke" || mode === "suspend" ? { action: mode } : { duration_days: days })
    }
  });
  loadStudents("premium");
}

async function loadAdmins() {
  const rows = await api("/institution-admins");
  const tbody = $("sas-admin-table").querySelector("tbody");
  tbody.innerHTML = rows.length ? rows.map((row) => `<tr>
    <td><strong>${esc(row.full_name || "-")}</strong></td><td class="sas-muted">${esc(row.email)}</td>
    <td>${esc(row.institution_name || row.university_id)}</td><td class="sas-muted">${fmtDate(row.assigned_at)}</td>
    <td><button class="sas-mini danger" data-remove-admin="${esc(row.id)}">Remove</button></td></tr>`).join("")
    : emptyRow(5, "No institutional administrators assigned yet.");
}

async function loadAnalytics() {
  const days = Number($("sas-trend-days").value || 30);
  $("sas-trend-label").textContent = `Last ${days} days`;
  const trend = await api(`/analytics/trends?days=${days}`);
  $("sas-trend-chart").innerHTML = barChart(trend.map((row) => ({ day: row.day, students: row.students })), { labelKey: "day", valueKey: "students" });
  const overview = state.overview || await api("/overview");
  $("sas-state-chart").innerHTML = hBarChart(overview.institutions.by_state, { labelKey: "state", valueKey: "institutions", color: "#FF8C1A" });
}

const auditState = { offset: 0, limit: 25 };
async function loadAudit() {
  const params = new URLSearchParams({
    actor_uid: $("sas-audit-actor").value.trim(), action: $("sas-audit-action").value,
    limit: auditState.limit, offset: auditState.offset
  });
  const data = await api(`/audit?${params}`);
  const tbody = $("sas-audit-table").querySelector("tbody");
  tbody.innerHTML = data.events.length ? data.events.map((row) => `<tr>
    <td class="sas-muted">${fmtDateTime(row.created_at)}</td><td>${esc(row.actor_email || row.actor_uid)}</td>
    <td>${pill(row.actor_role, row.actor_role === "super_admin" ? "hot" : "off")}</td>
    <td>${esc(row.action)}</td><td class="sas-muted">${esc(row.entity_type || "")} ${esc(row.entity_id || "")}</td>
    <td class="sas-muted">${esc(row.reason || "")}</td></tr>`).join("")
    : emptyRow(6, "No audit events match these filters.");
  $("sas-audit-count").textContent = `Showing ${data.events.length} of ${data.total}`;
  $("sas-audit-prev").disabled = auditState.offset === 0;
  $("sas-audit-next").disabled = auditState.offset + auditState.limit >= data.total;
}

async function loadFaculties() {
  const id = $("sas-fac-inst").value;
  const tbody = $("sas-fac-table").querySelector("tbody");
  if (!id) { tbody.innerHTML = emptyRow(2, "Choose an institution to see its faculties."); return; }
  const data = await api(`/institutions/${id}`);
  const faculties = data.faculties || [];
  tbody.innerHTML = faculties.length ? faculties.map((fac) => `<tr>
    <td><strong>${esc(fac.name)}</strong></td><td class="sas-muted">${(fac.departments || []).map((d) => esc(d.name)).join(", ") || "-"}</td></tr>`).join("")
    : emptyRow(2, "No faculties recorded for this institution yet.");
}

async function loadSettings() {
  const settings = await api("/settings");
  $("sas-set-open").value = settings.registration_open?.value ?? "true";
  $("sas-set-disclaimer").value = settings.directory_disclaimer?.value ?? "";
}

async function saveSettings() {
  const status = $("sas-set-status");
  status.textContent = "Saving…";
  await api("/settings", {
    method: "PUT",
    body: { registration_open: $("sas-set-open").value, directory_disclaimer: $("sas-set-disclaimer").value.trim() }
  });
  status.textContent = "Saved.";
  status.className = "editor-status is-ok";
}

async function downloadCsv(path, filename) {
  const response = await api(path, { raw: true });
  const blob = await response.blob();
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = filename;
  link.click();
  URL.revokeObjectURL(link.href);
}

// ---- Navigation and boot --------------------------------------------------
const LOADERS = {
  overview: loadOverview,
  institutions: loadInstitutions,
  students: () => loadStudents("students"),
  registration: loadRequests,
  premium: loadPremiumSection,
  subscriptions: loadPremiumSection,
  faculties: loadFaculties,
  admins: loadAdmins,
  analytics: loadAnalytics,
  audit: loadAudit,
  settings: loadSettings
};

function showSection(name) {
  state.section = name;
  for (const panel of document.querySelectorAll(".sas-panel")) {
    const active = panel.id === `sas-${name}`;
    panel.hidden = !active;
    panel.classList.toggle("is-visible", active);
  }
  for (const tab of document.querySelectorAll("[data-sas]")) tab.classList.toggle("is-active", tab.dataset.sas === name);
  location.hash = name;
  LOADERS[name]?.().catch(showError);
}

function showError(error) {
  if (error?.status === 401) return showGate("Sign in required", "Sign in with the administrator account to open the Student Administration Suite.", true);
  if (error?.status === 403) return showGate("No access", "This account does not have Student Administration Suite permissions. Super administrators and assigned institutional administrators can sign in here.", true);
  console.error("SAS error:", error);
  const existing = document.querySelector(".sas-toast");
  existing?.remove();
  const toast = document.createElement("div");
  toast.className = "sas-toast";
  toast.style.cssText = "position:fixed;bottom:18px;right:18px;z-index:60;padding:12px 16px;border-radius:11px;background:#292333;color:#fff;font-size:10px;box-shadow:0 16px 40px rgba(0,0,0,.35)";
  toast.textContent = error?.message || "Something went wrong.";
  document.body.append(toast);
  setTimeout(() => toast.remove(), 5000);
}

function showGate(title, message, signIn) {
  $("sas-gate").hidden = false;
  $("sas-app").hidden = true;
  $("sas-gate-title").textContent = title;
  $("sas-gate-message").textContent = message;
  $("sas-gate-link").hidden = !signIn;
}

async function boot() {
  try {
    const authClient = await import("./firebase/auth-client.mjs");
    authClient.onAuthStateChanged(authClient.firebaseAuth, async (user) => {
      if (!user) return showGate("Sign in required", "Sign in with the administrator account to open the Student Administration Suite.", true);
      try {
        await loadOverview();
        $("sas-gate").hidden = true;
        $("sas-app").hidden = false;
        // Shared lookups.
        const states = [...new Set(state.overview.institutions.by_state.map((row) => row.state))].sort();
        for (const select of [$("sas-inst-state"), $("sas-inst-statefield")]) {
          for (const name of states) select.append(new Option(name, name));
        }
        const levels = ["100 Level", "200 Level", "300 Level", "400 Level", "500 Level", "600 Level", "Postgraduate", "Other"];
        for (const level of levels) $("sas-stu-level").append(new Option(level, level));
        const institutions = await api("/institutions?limit=100&sort=name");
        for (const row of institutions.institutions) {
          $("sas-fac-inst").append(new Option(row.name, row.id));
          $("sas-admin-inst").append(new Option(row.name, row.id));
        }
        showSection((location.hash || "#overview").slice(1));
      } catch (error) { showError(error); }
    });
  } catch (error) {
    showGate("Sign in required", "The sign-in module could not load. Reload the page.", true);
  }
}

// ---- Event wiring ---------------------------------------------------------
for (const tab of document.querySelectorAll("[data-sas]")) {
  tab.addEventListener("click", () => showSection(tab.dataset.sas));
}
for (const id of ["sas-inst-q", "sas-inst-state", "sas-inst-ownership", "sas-inst-verification", "sas-inst-sort"]) {
  $(id).addEventListener("change", () => { instState.offset = 0; loadInstitutions().catch(showError); });
}
$("sas-inst-q").addEventListener("input", () => { instState.offset = 0; loadInstitutions().catch(showError); });
$("sas-inst-prev").addEventListener("click", () => { instState.offset = Math.max(0, instState.offset - instState.limit); loadInstitutions().catch(showError); });
$("sas-inst-next").addEventListener("click", () => { instState.offset += instState.limit; loadInstitutions().catch(showError); });
$("sas-inst-new").addEventListener("click", () => openInstitutionDialog());
$("sas-inst-export").addEventListener("click", () => downloadCsv("/institutions/export", "fire-counsel-institutions.csv").catch(showError));
$("sas-inst-enable-all").addEventListener("click", () => bulkInstitutionStatus(true).catch(showError));
$("sas-inst-disable-all").addEventListener("click", () => bulkInstitutionStatus(false).catch(showError));
$("sas-inst-table").addEventListener("click", (event) => {
  const button = event.target.closest("[data-open]");
  const row = event.target.closest("tr[data-id]");
  if (button) openInstitution(button.dataset.open).catch(showError);
  else if (row) openInstitution(row.dataset.id).catch(showError);
});
$("sas-inst-form").addEventListener("submit", async (event) => {
  if (event.submitter?.value !== "confirm") return;
  const body = {
    official_name: $("sas-inst-name").value.trim(),
    common_name: $("sas-inst-common").value.trim() || undefined,
    abbreviation: $("sas-inst-abbr").value.trim() || undefined,
    institution_type: $("sas-inst-type").value,
    ownership: $("sas-inst-own").value,
    state: $("sas-inst-statefield").value || undefined,
    city: $("sas-inst-city").value.trim() || undefined,
    website_url: $("sas-inst-website").value.trim() || undefined,
    law_programme_name: $("sas-inst-lawname").value.trim() || undefined,
    law_programme_status: $("sas-inst-lawstatus").value
  };
  try {
    const created = state.instEditId
      ? await api(`/institutions/${state.instEditId}`, { method: "PATCH", body })
      : await api("/institutions", { method: "POST", body });
    const id = state.instEditId || created.id;
    const source = $("sas-inst-source").value.trim();
    if (source) await api(`/institutions/${id}/sources`, { method: "POST", body: { claim: "name", source_url: source } });
    loadInstitutions().catch(showError);
    if (id) openInstitution(id).catch(showError);
  } catch (error) { showError(error); }
});

for (const id of ["sas-stu-q", "sas-stu-level", "sas-stu-plan", "sas-stu-completed"]) {
  $(id).addEventListener("change", () => { stuState.offset = 0; loadStudents("students").catch(showError); });
}
$("sas-stu-q").addEventListener("input", () => { stuState.offset = 0; loadStudents("students").catch(showError); });
$("sas-stu-prev").addEventListener("click", () => { stuState.offset = Math.max(0, stuState.offset - stuState.limit); loadStudents("students").catch(showError); });
$("sas-stu-next").addEventListener("click", () => { stuState.offset += stuState.limit; loadStudents("students").catch(showError); });
$("sas-stu-export").addEventListener("click", () => downloadCsv(`/students/export?${new URLSearchParams(studentFilters())}`, "fire-counsel-students.csv").catch(showError));
$("sas-stu-table").addEventListener("click", (event) => {
  const row = event.target.closest("tr[data-uid]");
  if (row) openStudent(row.dataset.uid).catch(showError);
});
$("sas-prem-q").addEventListener("input", () => { stuState.offset = 0; loadStudents("premium").catch(showError); });
$("sas-prem-table").addEventListener("click", (event) => {
  const button = event.target.closest("[data-prem]");
  if (button) openPremiumDialog(button.dataset.prem, button.dataset.uid, button.dataset.name, button.dataset.until || "");
});
// The "Grant premium" control rendered inside the student detail panel.
let resetButton = null; // the one that opened the dialog
$("sas-stu-detail").addEventListener("click", (event) => {
  const button = event.target.closest("[data-prem]");
  if (button) openPremiumDialog(button.dataset.prem, button.dataset.uid, button.dataset.name, button.dataset.until || "");
  const reset = event.target.closest("[data-reset-browser]");
  if (reset) {
    resetButton = reset;
    $("sas-browser-target").textContent = reset.dataset.name;
    $("sas-browser-reason").value = "";
    $("sas-browser-dialog").showModal();
  }
  const resetPassword = event.target.closest("[data-password-reset]");
  if (resetPassword) {
    (async () => {
      const reason = prompt(`Send a password-reset email to ${resetPassword.dataset.email}?\nWrite how you confirmed who is asking (5+ characters):`);
      if (!reason || reason.trim().length < 5) return;
      resetPassword.disabled = true;
      try {
        const result = await api(`/students/${encodeURIComponent(resetPassword.dataset.passwordReset)}/password-reset`, { method: "POST", body: { reason: reason.trim() } });
        say(result.delivered
          ? `Password-reset email sent to ${result.email}.`
          : `Mail delivery is not configured on the server, so pass this reset link to the student yourself: ${result.reset_link || "(none returned)"}`, "sas-ok");
      } catch (error) { resetPassword.disabled = false; showError(error); }
    })();
  }
  const wipe = event.target.closest("[data-wipe-student]");
  if (wipe) {
    (async () => {
      const reason = prompt(`WIPE ${wipe.dataset.name} (${wipe.dataset.email}) completely?\nTheir Neon record and Firebase account will be deleted so they can sign up fresh.\nWrite why (5+ characters):`);
      if (!reason || reason.trim().length < 5) return;
      const confirmEmail = prompt(`Type the student's email exactly to confirm the wipe:\n${wipe.dataset.email}`);
      if (!confirmEmail || confirmEmail.trim().toLowerCase() !== String(wipe.dataset.email).trim().toLowerCase()) return;
      wipe.disabled = true;
      try {
        await api(`/students/${encodeURIComponent(wipe.dataset.wipeStudent)}`, { method: "DELETE", body: { reason: reason.trim(), confirm_email: confirmEmail.trim() } });
        $("sas-stu-detail").hidden = true;
        say(`Student account wiped. ${wipe.dataset.email} can now sign up again from the start.`, "sas-ok");
        loadStudents().catch(showError);
      } catch (error) { wipe.disabled = false; showError(error); }
    })();
  }
});
$("sas-browser-cancel").addEventListener("click", () => $("sas-browser-dialog").close());
$("sas-browser-form").addEventListener("submit", async () => {
  const button = resetButton;
  button.disabled = true;
  try {
    await api(`/students/${encodeURIComponent(button.dataset.resetBrowser)}/browser-reset`, { method: "POST", body: { reason: $("sas-browser-reason").value.trim() } });
    // Only this part of the record is updated: the form may hold unsaved changes.
    if (!button.isConnected) return;
    button.remove();
    $("sas-stu-browser").textContent = "None";
    say("Browser reset. The student can now sign in on the new one.", "sas-ok");
  } catch (error) { button.disabled = false; showError(error); }
});
$("sas-premium-days").addEventListener("change", () => {
  $("sas-premium-custom").hidden = $("sas-premium-days").value !== "custom";
  updatePremiumPreview();
});
$("sas-premium-custom").addEventListener("input", updatePremiumPreview);
$("sas-premium-form").addEventListener("submit", (event) => {
  if (event.submitter?.value !== "confirm") return;
  submitPremium().catch(showError);
});

$("sas-member-table").addEventListener("click", async (event) => {
  const button = event.target.closest("[data-member]");
  if (!button) return;
  button.disabled = true;
  try {
    await api(`/students/${encodeURIComponent(button.dataset.uid)}/membership`, { method: "POST", body: { university_id: button.dataset.university, status: button.dataset.member } });
    await loadRequests();
  } catch (error) { button.disabled = false; showError(error); }
});
$("sas-req-refresh").addEventListener("click", () => loadRequests().catch(showError));
$("sas-admin-new").addEventListener("click", () => $("sas-admin-dialog").showModal());
$("sas-admin-form").addEventListener("submit", async (event) => {
  if (event.submitter?.value !== "confirm") return;
  try {
    await api("/institution-admins", { method: "POST", body: { firebase_uid: $("sas-admin-uid").value.trim(), university_id: $("sas-admin-inst").value } });
    $("sas-admin-uid").value = "";
    loadAdmins().catch(showError);
  } catch (error) { showError(error); }
});
$("sas-admin-table").addEventListener("click", async (event) => {
  const button = event.target.closest("[data-remove-admin]");
  if (!button) return;
  if (!confirm("Remove this institutional administrator? They immediately lose access to their institution's students.")) return;
  try {
    await api(`/institution-admins/${button.dataset.removeAdmin}`, { method: "DELETE" });
    loadAdmins().catch(showError);
  } catch (error) { showError(error); }
});
$("sas-fac-inst").addEventListener("change", () => loadFaculties().catch(showError));
$("sas-trend-days").addEventListener("change", () => loadAnalytics().catch(showError));
for (const id of ["sas-audit-actor", "sas-audit-action"]) {
  $(id).addEventListener("change", () => { auditState.offset = 0; loadAudit().catch(showError); });
}
$("sas-audit-actor").addEventListener("input", () => { auditState.offset = 0; loadAudit().catch(showError); });
$("sas-audit-prev").addEventListener("click", () => { auditState.offset = Math.max(0, auditState.offset - auditState.limit); loadAudit().catch(showError); });
$("sas-audit-next").addEventListener("click", () => { auditState.offset += auditState.limit; loadAudit().catch(showError); });
$("sas-set-save").addEventListener("click", () => saveSettings().catch(showError));

boot();
