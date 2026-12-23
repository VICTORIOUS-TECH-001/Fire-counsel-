(() => {
  "use strict";
  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
  // These names and version are intentionally unchanged: existing student data must remain reachable.
  const DB_NAME = "lexmaster-ai-stage1";
  const DB_VERSION = 1;
  const SESSION_KEY = "lexmaster-sessions";
  const subjectSeeds = [
    {name:"Contract Law", area:"Private law", symbol:"◇", color:"#a995ff", bg:"#29264b"},
    {name:"Constitutional Law", area:"Public law", symbol:"§", color:"#63d7e7", bg:"#183c4b"},
    {name:"Criminal Law", area:"Public law", symbol:"⚖", color:"#f2bd78", bg:"#473522"},
    {name:"Tort Law", area:"Private law", symbol:"✧", color:"#f18db3", bg:"#47283d"},
    {name:"Land Law", area:"Property law", symbol:"⌂", color:"#79d6a9", bg:"#1d4038"},
    {name:"Legal System & Method", area:"Foundations", symbol:"⌘", color:"#83b7ff", bg:"#203650"}
  ];
  let db;
  let subjects = [];
  let documents = [];
  let cards = [];
  let activeCourse = "";
  // Courses published by the administrator (Neon). They are the same for every
  // student and refresh automatically; personal study areas stay local.
  const OFFICIAL_CACHE_KEY = "fire-counsel-official-courses";
  let officialCourses = [];
  try { const cached = JSON.parse(localStorage.getItem(OFFICIAL_CACHE_KEY) || "[]"); if (Array.isArray(cached)) officialCourses = cached; } catch { officialCourses = []; }
  let currentCardIndex = 0;
  let showingAnswer = false;
  let deferredInstallPrompt = null;
  const THEME_KEY = "fire-counsel-theme-v1";
  let timerInterval = null;
  let timerEndsAt = 0;
  let timerRemaining = 25 * 60;
  let timerRunning = false;
  let toastTimer = null;
  let slideIndex = 0;
  let slideTimer = null;

  function openDatabase() {
    return new Promise((resolve, reject) => {
      if (!("indexedDB" in window)) return reject(new Error("IndexedDB is unavailable in this browser."));
      // Do not bump DB_VERSION, delete stores, or clear records during the visual rebuild.
      const request = indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = () => {
        const database = request.result;
        if (!database.objectStoreNames.contains("documents")) database.createObjectStore("documents", {keyPath:"id"});
        if (!database.objectStoreNames.contains("cards")) database.createObjectStore("cards", {keyPath:"id"});
        if (!database.objectStoreNames.contains("settings")) database.createObjectStore("settings", {keyPath:"key"});
      };
      request.onsuccess = () => {
        request.result.onversionchange = () => request.result.close();
        resolve(request.result);
      };
      request.onerror = () => reject(request.error);
    });
  }
  function storeRequest(store, mode, operation) {
    return new Promise((resolve, reject) => {
      const tx = db.transaction(store, mode);
      const objectStore = tx.objectStore(store);
      const request = operation(objectStore);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
      tx.onabort = () => reject(tx.error || new Error("The local save was interrupted."));
    });
  }
  const getAll = name => storeRequest(name, "readonly", store => store.getAll());
  const put = (name, value) => storeRequest(name, "readwrite", store => store.put(value));
  const remove = (name, key) => storeRequest(name, "readwrite", store => store.delete(key));
  const uid = () => (crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(16).slice(2)}`);
  const escapeHTML = value => String(value).replace(/[&<>"']/g, character => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[character]));
  const formatSize = bytes => bytes < 1024 ? `${bytes} B` : bytes < 1048576 ? `${(bytes/1024).toFixed(1)} KB` : `${(bytes/1048576).toFixed(1)} MB`;

  function toast(message) {
    const element = $("#toast");
    if (!element) return;
    element.textContent = message;
    element.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => element.classList.remove("show"), 2800);
  }
  function closeSidebar() {
    $("#sidebar").classList.remove("open");
    $("#scrim").classList.remove("show");
  }
  function showPage(name, updateHash = true) {
    const studentPages = ["dashboard", "ai-chat", "subjects", "library", "memory", "exams", "planner", "profile"];
    const valid = studentPages.includes(name) ? name : "dashboard";
    $$(".page").forEach(page => page.classList.toggle("active-page", page.id === `${valid}-page`));
    const studentNav = $("#student-nav");
    if (studentNav) studentNav.hidden = false;
    $$("#student-nav .nav-link").forEach(link => link.classList.toggle("active", link.dataset.page === valid));
    $("#workspace-label").textContent = "Student workspace";
    $("#breadcrumb-workspace").textContent = "Student";
    $("#page-breadcrumb").textContent = ({dashboard:"Overview","ai-chat":"Research desk",subjects:"My courses",library:"Study library",memory:"Case flashcards",exams:"Past questions",planner:"Study planner",profile:"My profile"})[valid];
    document.dispatchEvent(new CustomEvent("fire-counsel:page", {detail:{page:valid}}));
    $("#mode-label").textContent = "LOCAL STUDY";
    closeSidebar();
    if (updateHash && location.hash !== `#${valid}`) history.replaceState(null, "", `#${valid}`);
    window.scrollTo({top:0, behavior:"smooth"});
  }
  function subjectCard(subject, index) {
    const seed = subjectSeeds[index % subjectSeeds.length];
    const color = /^#[\da-f]{3,8}$/i.test(subject.color || "") ? subject.color : seed.color;
    const bg = /^#[\da-f]{3,8}$/i.test(subject.bg || "") ? subject.bg : seed.bg;
    return `<button class="subject-card${subject.official ? " official-course" : ""}" type="button" data-subject="${escapeHTML(subject.name)}"${subject.official ? ' data-official="true"' : ""} style="--card-accent:${color};--card-bg:${bg};--card-glow:${color}22"><span class="subject-symbol">${escapeHTML(subject.symbol || "§")}</span><strong>${escapeHTML(subject.name)}</strong><small>${escapeHTML(subject.area || "Law subject")}</small></button>`;
  }
  function officialSubject(course) {
    const title = String(course.title || "").trim();
    const code = String(course.course_code || "").trim();
    return {
      name: code ? `${code} · ${title}` : title,
      title,
      area: ["Official course", course.academic_level, course.semester, course.university].filter(Boolean).join(" · "),
      symbol: "⚖", official: true
    };
  }
  function visibleSubjects() {
    const official = officialCourses.filter(course => course && course.title).map(officialSubject);
    const taken = new Set(official.flatMap(subject => [subject.name.toLowerCase(), subject.title.toLowerCase()]));
    return [...official, ...subjects.filter(subject => !taken.has(String(subject.name).toLowerCase()))];
  }
  async function refreshOfficialCourses() {
    if (location.protocol === "file:") return;
    try {
      const response = await fetch("/api/v1/courses", { cache: "no-store", headers: { Accept: "application/json" } });
      if (!response.ok) return;
      const body = await response.json();
      if (!Array.isArray(body?.data)) return;
      const next = body.data.map(course => ({ id: course.id, course_code: course.course_code, title: course.title, academic_level: course.academic_level, semester: course.semester, university: course.university }));
      if (JSON.stringify(next) === JSON.stringify(officialCourses)) return;
      officialCourses = next;
      try { localStorage.setItem(OFFICIAL_CACHE_KEY, JSON.stringify(next)); } catch { /* storage full: still shown this visit */ }
      renderSubjects();
    } catch { /* offline or a static copy without the API: keep the last list */ }
  }
  function renderSubjects() {
    const subjects = visibleSubjects();
    const dashboard = $("#dashboard-subjects");
    const allSubjects = $("#all-subjects");
    if (dashboard) dashboard.innerHTML = subjects.slice(0, 6).map(subjectCard).join("");
    if (allSubjects) allSubjects.innerHTML = subjects.map(subjectCard).join("");
    const statSubjects = $("#stat-subjects");
    if (statSubjects) statSubjects.textContent = subjects.length;
    const courseCount = $("#course-nav-count");
    if (courseCount) courseCount.textContent = subjects.length;
    const cardSubject = $("#card-subject");
    if (cardSubject) cardSubject.innerHTML = subjects.map(subject => `<option value="${escapeHTML(subject.name)}">${escapeHTML(subject.name)}</option>`).join("");
    const options = subjects.map(subject => `<option value="${escapeHTML(subject.name)}">${escapeHTML(subject.name)}</option>`).join("");
    const courseSelect = $("#active-course-select");
    if (courseSelect) {
      courseSelect.innerHTML = options;
      if (!subjects.some(subject => subject.name === activeCourse)) activeCourse = subjects[0]?.name || "";
      courseSelect.value = activeCourse;
    }
    const chatCourseSelect = $("#chat-course-select");
    if (chatCourseSelect) { chatCourseSelect.innerHTML = options; chatCourseSelect.value = activeCourse; }
  }
  function renderDocuments() {
    $("#stat-materials").textContent = documents.length;
    $("#library-count").textContent = `${documents.length} ${documents.length === 1 ? "file" : "files"}`;
    const list = $("#document-list");
    if (!documents.length) {
      list.innerHTML = `<div class="empty-state"><span>▤</span><strong>Your library is ready</strong><p>Add a PDF, text file or Markdown note to keep a local copy for your own study.</p></div>`;
      return;
    }
    list.innerHTML = documents.sort((a,b) => b.addedAt-a.addedAt).map(document => `<div class="document-item"><span class="file-icon">▤</span><button class="document-meta document-open" type="button" data-open-doc="${escapeHTML(document.id)}" aria-label="Open ${escapeHTML(document.name)}"><strong>${escapeHTML(document.name)}</strong><small>${formatSize(document.size)} · Added ${new Date(document.addedAt).toLocaleDateString()} · on this device · tap to read</small></button><button class="delete-file" type="button" data-delete-doc="${escapeHTML(document.id)}" aria-label="Delete ${escapeHTML(document.name)}" title="Delete">×</button></div>`).join("");
  }
  function renderCards() {
    $("#stat-cards").textContent = cards.length;
    $("#memory-count").textContent = `${cards.length} ${cards.length === 1 ? "card" : "cards"}`;
    if (!cards.length) {
      $("#recall-area").innerHTML = `<div class="empty-state"><span>✧</span><strong>Your memory bank is empty</strong><p>Create a card to begin practising active recall.</p></div>`;
      return;
    }
    currentCardIndex = ((currentCardIndex % cards.length) + cards.length) % cards.length;
    const card = cards[currentCardIndex];
    $("#recall-area").innerHTML = `<article class="flashcard"><div><div class="card-label">${showingAnswer ? "RECALL · ANSWER" : "RECALL · QUESTION"} · ${currentCardIndex+1} OF ${cards.length}</div>${showingAnswer ? `<p>${escapeHTML(card.back).replace(/\n/g,"<br>")}</p>` : `<h3>${escapeHTML(card.front)}</h3>`}</div><div class="flashcard-actions"><button class="button primary" type="button" id="flip-card">${showingAnswer ? "Show question" : "Reveal answer"}</button><button class="button soft" type="button" id="next-card">Next card →</button></div></article>`;
    $("#flip-card").addEventListener("click", () => { showingAnswer = !showingAnswer; renderCards(); });
    $("#next-card").addEventListener("click", () => { currentCardIndex++; showingAnswer = false; renderCards(); });
  }
  function updateStats() {
    try { $("#stat-sessions").textContent = Number(localStorage.getItem(SESSION_KEY) || 0); }
    catch (error) { $("#stat-sessions").textContent = "0"; }
  }
  function renderConnection() {
    const online = navigator.onLine;
    $("#connection-label").textContent = online ? "Ready to study" : "Offline study mode";
    $("#connection-detail").textContent = online ? "This device is connected" : "Your saved tools remain available";
    $("#connection-dot").style.background = online ? "#43b48f" : "#d8a34a";
  }
  function formatTime(seconds) { return `${String(Math.floor(seconds/60)).padStart(2,"0")}:${String(seconds%60).padStart(2,"0")}`; }
  function updateTimer() { $("#timer-display").textContent = formatTime(timerRemaining); }
  function stopTimer() {
    clearInterval(timerInterval); timerInterval = null; timerRunning = false; timerEndsAt = 0;
    $("#timer-pause").disabled = true; $("#timer-pause").textContent = "Pause";
  }
  function startTimer() {
    if (timerRunning) return;
    timerRunning = true;
    timerEndsAt = Date.now() + Math.max(0, timerRemaining) * 1000;
    $("#timer-pause").disabled = false; $("#timer-pause").textContent = "Pause";
    $("#timer-status").textContent = "Focus on one task. You can do this.";
    timerInterval = setInterval(() => {
      timerRemaining = Math.max(0, Math.ceil((timerEndsAt - Date.now()) / 1000));
      updateTimer();
      if (timerRemaining <= 0) {
        stopTimer(); $("#timer-status").textContent = "Session complete. Take a short break.";
        try { localStorage.setItem(SESSION_KEY, String(Number(localStorage.getItem(SESSION_KEY) || 0) + 1)); }
        catch (error) { console.warn("Could not update local session count", error); }
        updateStats(); toast("Focus session complete!");
      }
    }, 500);
  }
  function resetTimer() {
    stopTimer(); timerRemaining = Number($("#timer-duration").value) * 60; updateTimer();
    $("#timer-status").textContent = "Ready when you are.";
  }
  function openModal(title, body, onConfirm, confirmText = "Save") {
    $("#modal-title").textContent = title; $("#modal-body").innerHTML = body;
    $("#modal-confirm").textContent = confirmText; $("#modal-backdrop").hidden = false;
    const close = () => { $("#modal-backdrop").hidden = true; $("#modal-confirm").onclick = null; };
    $("#modal-close").onclick = close; $("#modal-cancel").onclick = close;
    $("#modal-confirm").onclick = async () => {
      try { const result = await onConfirm(); if (result !== false) close(); }
      catch (error) { console.error(error); toast("Could not save that item on this device."); }
    };
  }
  function addSubject() {
    openModal("Add a personal study area", `<p>This subject is saved in the existing local study database on this device. It is not an administrator-managed course.</p><input id="new-subject-name" maxlength="48" placeholder="e.g. Equity and Trusts" aria-label="Subject name">`, async () => {
      const name = $("#new-subject-name").value.trim();
      if (!name) { toast("Enter a subject name first."); return false; }
      if (visibleSubjects().some(subject => subject.name.toLowerCase() === name.toLowerCase() || String(subject.title || "").toLowerCase() === name.toLowerCase())) { toast("That subject already exists."); return false; }
      const seed = subjectSeeds[subjects.length % subjectSeeds.length];
      subjects.push({name, area:"Personal study area", symbol:seed.symbol, color:seed.color, bg:seed.bg});
      if (db) await put("settings", {key:"subjects", value:subjects});
      renderSubjects(); toast("Personal study area saved on this device.");
    });
  }
  async function handleFiles(fileList) {
    const input = $("#file-input");
    if (!db) {
      if (input) input.value = "";
      toast("Local study database is unavailable in this browser.");
      return;
    }
    const allowed = [".pdf", ".txt", ".md"];
    const maxFileBytes = 50 * 1024 * 1024;
    let saved = 0;
    let rejected = 0;
    for (const file of [...fileList]) {
      const dot = file.name.lastIndexOf(".");
      const extension = dot >= 0 ? file.name.slice(dot).toLowerCase() : "";
      if (!allowed.includes(extension)) { rejected += 1; toast(`Unsupported file: ${file.name}`); continue; }
      if (file.size > maxFileBytes) { rejected += 1; toast(`${file.name} is larger than 50 MB.`); continue; }
      try {
        await put("documents", {id:uid(), name:file.name, type:file.type || extension, size:file.size, addedAt:Date.now(), blob:file});
        saved += 1;
      } catch (error) {
        rejected += 1;
        console.error(error); toast("Could not save this file. Check available device storage.");
      }
    }
    if (saved > 0) {
      documents = await getAll("documents");
      renderDocuments();
      toast(rejected ? `Saved ${saved} file${saved === 1 ? "" : "s"} locally (${rejected} skipped). Nothing was uploaded.` : "Library updated on this device. Nothing was uploaded.");
    }
    if (input) input.value = "";
  }
  function showSlide(index) {
    const slides = $$(".hero-slide");
    const dots = $$(".carousel-dot");
    if (!slides.length) return;
    slideIndex = (index + slides.length) % slides.length;
    slides.forEach((slide, i) => slide.classList.toggle("active", i === slideIndex));
    dots.forEach((dot, i) => dot.classList.toggle("active", i === slideIndex));
  }
  function startCarousel() {
    clearInterval(slideTimer);
    if (window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    slideTimer = setInterval(() => showSlide(slideIndex + 1), 7000);
  }
  function setupCarousel() {
    const carousel = $(".hero");
    if (!carousel) return;
    $("#prev-slide")?.addEventListener("click", () => showSlide(slideIndex - 1));
    $("#next-slide")?.addEventListener("click", () => showSlide(slideIndex + 1));
    $$(".carousel-dot").forEach((dot, index) => dot.addEventListener("click", () => showSlide(index)));
    carousel.addEventListener("mouseenter", () => clearInterval(slideTimer));
    carousel.addEventListener("mouseleave", startCarousel);
    carousel.addEventListener("focusin", () => clearInterval(slideTimer));
    carousel.addEventListener("focusout", startCarousel);
    startCarousel();
  }
  async function init() {
    $("#today-label").textContent = new Intl.DateTimeFormat(undefined, {weekday:"long", month:"short", day:"numeric"}).format(new Date());
    subjects = [...subjectSeeds];
    try {
      db = await openDatabase();
      const savedSubjects = await storeRequest("settings", "readonly", store => store.get("subjects"));
      const savedCourse = await storeRequest("settings", "readonly", store => store.get("active-course"));
      if (savedSubjects?.value?.length) subjects = savedSubjects.value;
      if (savedCourse?.value) activeCourse = savedCourse.value;
      documents = await getAll("documents"); cards = await getAll("cards");
    } catch (error) {
      console.error(error); toast("Local database unavailable. Some saving features may not work.");
    }
    renderSubjects(); renderDocuments(); renderCards(); updateStats(); renderConnection();
    refreshOfficialCourses();
    document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") refreshOfficialCourses(); });
    setInterval(() => { if (document.visibilityState === "visible") refreshOfficialCourses(); }, 5 * 60 * 1000);
    setupCarousel();
    const initialPage = location.hash.replace("#", "");
    showPage(initialPage, false);
    if ("serviceWorker" in navigator && location.protocol !== "file:") {
      navigator.serviceWorker.register("./sw.js").then(() => console.info("FIRE COUNSEL Ai service worker registered")).catch(error => console.warn("Service worker registration failed", error));
    }
  }

  document.addEventListener("click", async event => {
    const pageLink = event.target.closest("[data-page]");
    if (pageLink) { event.preventDefault(); showPage(pageLink.dataset.page); return; }
    const go = event.target.closest("[data-go]");
    if (go) { showPage(go.dataset.go); return; }
    const previewAction = event.target.closest("[data-preview-action]");
    if (previewAction) { toast(previewAction.dataset.previewAction); return; }
    const toastButton = event.target.closest("[data-toast]");
    if (toastButton) { toast(toastButton.dataset.toast); return; }
    const subject = event.target.closest("[data-subject]");
    if (subject) {
      if (subject.dataset.official === "true") {
        activeCourse = subject.dataset.subject;
        renderSubjects();
        if (db) put("settings", {key:"active-course", value:activeCourse}).catch(() => {});
        toast(`${subject.dataset.subject} selected. Open the AI studio or the study library to study it.`);
        return;
      }
      toast(`${subject.dataset.subject} selected. Choose it from the course menu to study.`); return;
    }
    const openButton = event.target.closest("[data-open-doc]");
    if (openButton) {
      const item = documents.find(entry => entry.id === openButton.dataset.openDoc);
      if (!item?.blob) { toast("This file's contents are missing on this device. Add it again."); return; }
      try {
        const reader = await import("./pdf-reader.mjs");
        reader.openReader({ name: item.name, type: item.type, blob: item.blob });
      } catch (error) {
        console.error(error);
        const url = URL.createObjectURL(item.blob);
        if (!window.open(url, "_blank", "noopener")) toast("Could not open the reader. Check your connection and try again.");
        setTimeout(() => URL.revokeObjectURL(url), 60_000);
      }
      return;
    }
    const deleteButton = event.target.closest("[data-delete-doc]");
    if (deleteButton && db) {
      try {
        await remove("documents", deleteButton.dataset.deleteDoc);
        documents = await getAll("documents"); renderDocuments(); toast("Document removed from this device.");
      } catch (error) {
        console.error(error); toast("Could not remove that document from this device.");
      }
    }
  });
  try {
    const savedTheme = localStorage.getItem(THEME_KEY);
    if (savedTheme === "dark" || savedTheme === "light") document.body.dataset.theme = savedTheme;
  } catch { /* ignore private-mode storage errors */ }
  $("#theme-toggle").addEventListener("click", () => {
    const dark = document.body.dataset.theme !== "dark";
    const next = dark ? "dark" : "light";
    document.body.dataset.theme = next;
    try { localStorage.setItem(THEME_KEY, next); } catch { /* ignore */ }
    toast(dark ? "Dark theme preview enabled." : "Light purple theme restored.");
  });
  $("#menu-toggle").addEventListener("click", () => { $("#sidebar").classList.add("open"); $("#scrim").classList.add("show"); });
  $("#scrim").addEventListener("click", closeSidebar);
  $("#add-subject-button").addEventListener("click", addSubject);
  $("#file-input").addEventListener("change", event => handleFiles(event.target.files));
  $("#memory-form").addEventListener("submit", async event => {
    event.preventDefault();
    if (!db) return toast("Local study database is unavailable.");
    const card = {id:uid(), front:$("#card-front").value.trim(), back:$("#card-back").value.trim(), subject:$("#card-subject").value, createdAt:Date.now()};
    if (!card.front || !card.back) return;
    await put("cards", card); cards = await getAll("cards"); event.target.reset(); renderCards(); toast("Recall card saved on this device.");
  });
  $("#active-course-select").addEventListener("change", async event => {
    activeCourse = event.target.value;
    const chatCourseSelect = $("#chat-course-select");
    if (chatCourseSelect) chatCourseSelect.value = activeCourse;
    if (db) await put("settings", {key:"active-course", value:activeCourse});
    toast("Course choice saved locally on this device.");
  });
  $("#chat-course-select")?.addEventListener("change", async event => {
    activeCourse = event.target.value;
    $("#active-course-select").value = activeCourse;
    if (db) await put("settings", {key:"active-course", value:activeCourse});
    toast("AI study course saved locally on this device.");
  });
  $("#timer-duration").addEventListener("change", resetTimer);
  $("#timer-start").addEventListener("click", () => { if (timerRemaining <= 0) resetTimer(); startTimer(); });
  $("#timer-pause").addEventListener("click", () => {
    if (timerRunning) { stopTimer(); $("#timer-status").textContent = "Paused. Resume when you are ready."; }
    else startTimer();
  });
  $("#timer-reset").addEventListener("click", resetTimer);
  $("#help-button").addEventListener("click", () => openModal("FIRE COUNSEL Ai · Privacy & setup", `<p><strong>Student data:</strong> personal documents, recall cards, subjects, course choice and focus-session count are stored in this browser only.</p><p><strong>AI &amp; web search:</strong> the Fire Counsel Ai studio sends only the messages and files you choose to the server-configured AI writers (Google Gemini, Groq, Cerebras, DeepSeek, or OpenRouter). Web-search queries go to configured search providers (Tavily, Brave Search, SerpAPI, or Gemini grounding). AI conversations are saved in Neon so you can reopen them. Provider privacy policies and free-tier terms vary, so do not upload confidential or personal details. Daily limits apply to each account. Payments are not connected.</p><p><strong>Website administration:</strong> administrators use <code>admin.html</code> after signing in.</p>`, async () => {}, "Got it"));
  $("#global-search").addEventListener("input", event => {
    const query = event.target.value.toLowerCase().trim();
    const page = $(".page.active-page");
    if (!page) return;
    $$(".subject-card, .quick-card, .document-item, .today-item, .ws-tile", page).forEach(item => {
      item.hidden = Boolean(query) && !item.textContent.toLowerCase().includes(query);
    });
  });
  window.addEventListener("online", renderConnection);
  window.addEventListener("offline", renderConnection);
  window.addEventListener("beforeinstallprompt", event => { event.preventDefault(); deferredInstallPrompt = event; $("#install-button").hidden = false; });
  $("#install-button").addEventListener("click", async () => {
    if (!deferredInstallPrompt) return;
    deferredInstallPrompt.prompt(); await deferredInstallPrompt.userChoice; deferredInstallPrompt = null; $("#install-button").hidden = true;
  });
  window.addEventListener("hashchange", () => {
    const requested = location.hash.slice(1);
    showPage(requested, false);
  });
  window.addEventListener("keydown", event => {
    if (event.key === "Escape") { $("#modal-backdrop").hidden = true; closeSidebar(); }
  });
  init();
})();
