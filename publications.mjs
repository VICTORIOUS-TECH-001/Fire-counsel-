// Public Publications enhancement: native sharing, share panel, copy link,
// and engagement recording. Server-rendered pages already work without this.
(() => {
  "use strict";
  // Header hamburger: open/close the Publications menu.
  document.querySelectorAll("[data-menu-toggle]").forEach((button) => {
    button.addEventListener("click", () => {
      const menu = document.getElementById("pub-menu");
      if (!menu) return;
      menu.hidden = !menu.hidden;
      button.setAttribute("aria-expanded", String(!menu.hidden));
    });
  });
  // Filter / More: reveal the extra category chips.
  document.querySelectorAll("[data-cats-toggle]").forEach((button) => {
    button.addEventListener("click", () => {
      const cats = document.querySelector(".pub-cats");
      if (!cats) return;
      cats.classList.toggle("is-expanded");
      const open = cats.classList.contains("is-expanded");
      button.setAttribute("aria-expanded", String(open));
      const more = document.querySelector(".pub-more");
      if (more) more.textContent = open ? "Less ▴" : "More ▾";
    });
  });
  const record = (slug, platform) => {
    try {
      fetch(`/api/v1/publications/${encodeURIComponent(slug)}/share`, {
        method: "POST", keepalive: true,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ platform })
      }).catch(() => {});
    } catch { /* sharing still opens the platform link */ }
  };

  document.querySelectorAll("[data-share]").forEach((button) => {
    button.addEventListener("click", async () => {
      const panel = document.querySelector("[data-share-panel]");
      const url = location.href;
      const title = document.querySelector("h1")?.textContent || "Fire Counsel AI article";
      if (navigator.share) {
        try {
          await navigator.share({ title, text: `${title} — Fire Counsel AI`, url });
          record(button.dataset.slug, "native");
          return;
        } catch { /* user cancelled or unavailable: show the panel */ }
      }
      if (panel) panel.hidden = !panel.hidden;
    });
  });

  document.querySelectorAll("[data-share-panel] a, [data-share-panel] button[data-platform]").forEach((link) => {
    link.addEventListener("click", () => record(link.dataset.slug || document.querySelector("[data-share]")?.dataset.slug || "", link.dataset.platform || "link"));
  });

  document.querySelectorAll("[data-copy]").forEach((button) => {
    button.addEventListener("click", async () => {
      const url = button.dataset.url || location.href;
      try {
        await navigator.clipboard.writeText(url);
        button.textContent = "Copied ✓";
      } catch {
        const input = document.createElement("input");
        input.value = url; document.body.appendChild(input); input.select();
        try { document.execCommand("copy"); button.textContent = "Copied ✓"; } catch { button.textContent = url; }
        input.remove();
      }
      record(button.dataset.slug, "copy");
      setTimeout(() => { button.textContent = "Copy Link"; }, 2000);
    });
  });

  const instagram = document.querySelector("[data-instagram]");
  if (instagram) instagram.addEventListener("click", () => {
    const copy = document.querySelector("[data-copy]");
    if (copy) copy.click();
    window.open("https://www.instagram.com/", "_blank", "noopener");
  });
})();
