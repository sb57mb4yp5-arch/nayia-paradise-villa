// Guest Guide: copy Wi-Fi password; open a section when its link is followed; open all for printing.
(() => {
  const msg = document.querySelector(".copied");
  document.querySelectorAll("[data-copy]").forEach(b => b.addEventListener("click", async () => {
    const text = document.getElementById(b.dataset.copy).textContent.trim();
    let ok = false;
    try { await navigator.clipboard.writeText(text); ok = true; } catch (_) {
      const r = document.createRange(); r.selectNodeContents(document.getElementById(b.dataset.copy));
      const s = getSelection(); s.removeAllRanges(); s.addRange(r);
      try { ok = document.execCommand("copy"); } catch (_) {}
    }
    msg.textContent = ok ? "Password copied." : "Select the password above and copy it.";
  }));
  const openHash = () => { const el = location.hash && document.querySelector(location.hash); if (el && el.tagName === "DETAILS") el.open = true; };
  addEventListener("hashchange", openHash); openHash();
  document.querySelectorAll('.g-toc a').forEach(a => a.addEventListener("click", () => {
    const el = document.querySelector(a.getAttribute("href")); if (el && el.tagName === "DETAILS") el.open = true;
  }));
  document.querySelectorAll("[data-print]").forEach(b => b.addEventListener("click", () => print()));
  addEventListener("beforeprint", () => document.querySelectorAll("details").forEach(d => d.open = true));
})();
