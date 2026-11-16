const root = document.querySelector("[data-inline-editor-root]");
const POSITION_KEY = "arena-inline-editor-fab";
const PENCIL = '<svg role="presentation" xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 14 14" fill="none"><path d="M1 9.414a1 1 0 0 1 .293-.707l7.469-7.469a1.75 1.75 0 0 1 2.476 0l1.524 1.524a1.75 1.75 0 0 1 0 2.476l-7.469 7.469a1 1 0 0 1-.707.293H2a1 1 0 0 1-1-1zM11.5 6.5l-4-4" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const css = `
.arena-ie-fab{position:fixed;z-index:2147483000;width:44px;height:44px;border:0;border-radius:50%;background:rgba(34,34,34,.88);color:#fff;display:flex;align-items:center;justify-content:center;cursor:grab;box-shadow:0 6px 18px rgba(0,0,0,.28);touch-action:none;padding:0}
.arena-ie-fab:active{cursor:grabbing}.arena-ie-fab[aria-pressed=true]{background:#0a84ff}
.arena-ie-bar{position:fixed;left:16px;right:16px;bottom:16px;box-sizing:border-box;z-index:2147482999;display:flex;align-items:center;justify-content:space-between;gap:16px;padding:7px 7px 7px 18px;border:0;border-radius:15px;background:rgba(34,34,34,.8);-webkit-backdrop-filter:blur(20px);backdrop-filter:blur(20px);color:#fff;font:500 12px/1.4 Inter,Arial,sans-serif;box-shadow:0 8px 24px rgba(0,0,0,.3)}
.arena-ie-bar[hidden]{display:none}.arena-ie-bar span{opacity:.85}.arena-ie-actions{display:flex;gap:8px;flex-wrap:wrap}
.arena-ie-btn{font:600 12px/1 Inter,Arial,sans-serif;border-radius:10px;padding:9px 12px;border:0;background:rgba(255,255,255,.1);color:#fff;text-decoration:none;cursor:pointer;white-space:nowrap}
.arena-ie-btn.primary{background:#0099ff}.arena-ie-btn:hover:not(:disabled){background:rgba(255,255,255,.18)}.arena-ie-btn.primary:hover:not(:disabled){background:#33adff}.arena-ie-btn:disabled{opacity:.45;cursor:default}
.arena-ie-on [data-ie-edit]{cursor:text;border-radius:4px;outline:1px solid transparent;outline-offset:2px;transition:background-color .12s,outline-color .12s}
.arena-ie-on [data-ie-edit]:hover{outline-color:#4aa8ff;background-color:rgba(0,153,255,.16)}
.arena-ie-on [data-ie-edit]:focus{outline:2px solid #0099ff;outline-offset:2px;background-color:rgba(0,153,255,.1)}
.arena-ie-on [data-ie-edit][data-ie-dirty]{outline-color:#34c759;background-color:rgba(52,199,89,.12)}
body.arena-ie-on{padding-bottom:88px}`;
function init() {
  if (!root) return;
  const style = document.createElement("style");
  style.textContent = css;
  document.head.append(style);
  const id = root.dataset.id, csrf = root.dataset.csrf, title = root.dataset.title || "", excerpt = root.dataset.excerpt || "";
  let version = root.dataset.version || "0";
  const blocks = [];
  const add = (el, kind) => {
    if (el instanceof HTMLElement && !blocks.some((b) => b.el === el)) blocks.push({ el, original: el.textContent || "", kind });
  };
  const h1 = [...document.querySelectorAll("h1")].find((el) => (el.textContent || "").trim() === title.trim());
  add(h1, "title");
  const shown = (root.dataset.excerptShown || "").trim(), known = [excerpt.trim(), shown].filter(Boolean);
  add([...document.querySelectorAll("p")].find((el) => !root.contains(el) && known.includes((el.textContent || "").trim())), "excerpt");
  const marker = document.querySelector("[data-inline-body-start]");
  if (marker?.parentElement) {
    const after = (el) => marker.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING;
    const skip = (el) => el.closest("table,.article-share,[data-inline-editor-root],.article-sponsor-disclosure");
    // Text-only blocks and inline runs (bold, italic, link text) are edited in place.
    // Mixed blocks keep their markup: each direct text run is wrapped in a span that is edited on its own.
    for (const el of [...marker.parentElement.querySelectorAll("p,h2,h3,h4,h5,li,figcaption,blockquote,strong,b,em,i,u,a")]) {
      if (!after(el) || skip(el)) continue;
      if (!el.children.length) {
        if ((el.textContent || "").trim()) add(el, "body");
      } else if (!el.matches("strong,b,em,i,u,a")) {
        for (const node of [...el.childNodes]) {
          if (node.nodeType !== Node.TEXT_NODE || !(node.textContent || "").trim()) continue;
          const span = document.createElement("span");
          span.setAttribute("data-ie-text", "");
          node.replaceWith(span);
          span.append(node);
          add(span, "body");
        }
      }
    }
  }
  const fab = document.createElement("button");
  fab.type = "button";
  fab.className = "arena-ie-fab";
  fab.innerHTML = PENCIL;
  fab.setAttribute("aria-label", "D\xFCzenleme modunu a\xE7");
  fab.setAttribute("aria-pressed", "false");
  fab.title = "D\xFCzenleme modu";
  const bar = document.createElement("div");
  bar.className = "arena-ie-bar";
  bar.hidden = true;
  bar.setAttribute("role", "status");
  const msg = document.createElement("span");
  const actions = document.createElement("div");
  actions.className = "arena-ie-actions";
  const adv = document.createElement("a");
  adv.className = "arena-ie-btn";
  adv.href = "/admin/duzenle/" + id;
  adv.textContent = "Geli\u015Fmi\u015F d\xFCzenleyici";
  const cancel = document.createElement("button");
  cancel.type = "button";
  cancel.className = "arena-ie-btn";
  cancel.textContent = "Vazge\xE7";
  const save = document.createElement("button");
  save.type = "button";
  save.className = "arena-ie-btn primary";
  save.textContent = "Kaydet";
  save.disabled = true;
  actions.append(adv, cancel, save);
  bar.append(msg, actions);
  document.body.append(fab, bar);
  let on = false;
  const M = 16, SIZE = 44;
  let corner = "br";
  try {
    const saved = JSON.parse(localStorage.getItem(POSITION_KEY) || "null");
    if (["tl", "tr", "bl", "br"].includes(saved?.corner)) corner = saved.corner;
  } catch {
  }
  const bottomInset = () => M + (on && !bar.hidden ? bar.offsetHeight + 12 : 0);
  const spot = (name) => ({
    x: name[1] === "l" ? M : innerWidth - SIZE - M,
    y: name[0] === "t" ? M : innerHeight - SIZE - bottomInset()
  });
  const place = (x, y) => {
    fab.style.left = Math.min(Math.max(0, x), innerWidth - SIZE) + "px";
    fab.style.top = Math.min(Math.max(0, y), innerHeight - SIZE) + "px";
  };
  // Release snaps the button to the nearest corner with a short ease.
  const snap = (animate = true) => {
    const target = spot(corner);
    fab.style.transition = animate ? "left .22s cubic-bezier(.2,.8,.2,1), top .22s cubic-bezier(.2,.8,.2,1)" : "none";
    place(target.x, target.y);
  };
  const nearestCorner = () => {
    const cx = fab.offsetLeft + SIZE / 2, cy = fab.offsetTop + SIZE / 2;
    return (cy < innerHeight / 2 ? "t" : "b") + (cx < innerWidth / 2 ? "l" : "r");
  };
  snap(false);
  addEventListener("resize", () => snap(false));
  let drag = null;
  fab.addEventListener("pointerdown", (e) => {
    drag = { px: e.clientX, py: e.clientY, x: fab.offsetLeft, y: fab.offsetTop, moved: false };
    fab.style.transition = "none";
    fab.setPointerCapture(e.pointerId);
  });
  fab.addEventListener("pointermove", (e) => {
    if (!drag) return;
    const dx = e.clientX - drag.px, dy = e.clientY - drag.py;
    if (Math.abs(dx) + Math.abs(dy) > 4) drag.moved = true;
    if (drag.moved) place(drag.x + dx, drag.y + dy);
  });
  fab.addEventListener("pointerup", () => {
    if (!drag) return;
    const moved = drag.moved;
    drag = null;
    if (moved) {
      corner = nearestCorner();
      snap(true);
      try {
        localStorage.setItem(POSITION_KEY, JSON.stringify({ corner }));
      } catch {
      }
    } else toggle();
  });
  fab.addEventListener("keydown", (e) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      toggle();
    }
  });
  const text = (b) => (b.el.textContent || "").replace(/\r?\n/g, " ");
  const changed = () => blocks.filter((b) => text(b) !== b.original);
  const refresh = () => {
    for (const b of blocks) {
      if (text(b) !== b.original) b.el.setAttribute("data-ie-dirty", "");
      else b.el.removeAttribute("data-ie-dirty");
    }
    const n = changed().length;
    save.disabled = n === 0;
    msg.textContent = n ? n + " değişiklik kaydedilmedi" : "Düzenlemek için metne tıkla";
    msg.title = "Bağlantı veya biçim içeren paragraflar Gelişmiş düzenleyicide düzenlenir.";
  };
  const onKey = (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      e.target.blur();
    }
  };
  const onPaste = (e) => {
    e.preventDefault();
    const t = e.clipboardData?.getData("text/plain") || "";
    document.execCommand("insertText", false, t.replace(/\s+/g, " "));
  };
  const preventLink = (e) => {
    const a = e.target.closest("a");
    if (a && document.body.classList.contains("arena-ie-on") && !a.closest(".arena-ie-bar")) e.preventDefault();
  };
  const setMode = (next) => {
    on = next;
    document.body.classList.toggle("arena-ie-on", on);
    bar.hidden = !on;
    snap(true);
    fab.setAttribute("aria-pressed", String(on));
    fab.setAttribute("aria-label", on ? "D\xFCzenleme modunu kapat" : "D\xFCzenleme modunu a\xE7");
    for (const b of blocks) {
      if (on) {
        b.el.setAttribute("contenteditable", "true");
        b.el.setAttribute("data-ie-edit", "");
        b.el.spellcheck = true;
        b.el.addEventListener("input", refresh);
        b.el.addEventListener("keydown", onKey);
        b.el.addEventListener("paste", onPaste);
      } else {
        b.el.removeAttribute("contenteditable");
        b.el.removeAttribute("data-ie-edit");
        b.el.removeAttribute("data-ie-dirty");
        b.el.removeEventListener("input", refresh);
        b.el.removeEventListener("keydown", onKey);
        b.el.removeEventListener("paste", onPaste);
      }
    }
    if (on) refresh();
  };
  const toggle = () => {
    if (on && changed().length && !confirm("Kaydedilmemi\u015F de\u011Fi\u015Fiklikler silinsin mi?")) return;
    if (on) for (const b of blocks) b.el.textContent = b.original;
    setMode(!on);
  };
  document.addEventListener("click", preventLink, true);
  cancel.addEventListener("click", () => {
    if (changed().length && !confirm("Kaydedilmemi\u015F de\u011Fi\u015Fiklikler silinsin mi?")) return;
    for (const b of blocks) b.el.textContent = b.original;
    setMode(false);
  });
  addEventListener("beforeunload", (e) => {
    if (on && changed().length) {
      e.preventDefault();
    }
  });
  save.addEventListener("click", async () => {
    const list = changed(), form = new FormData();
    form.set("action", "inline-edit-post");
    form.set("csrf", csrf);
    form.set("id", id);
    form.set("version", version);
    const edits = [];
    for (const b of list) {
      const to = text(b).trim();
      if (b.kind === "title") {
        if (!to) {
          msg.textContent = "Ba\u015Fl\u0131k bo\u015F olamaz.";
          return;
        }
        form.set("title", to);
      } else if (b.kind === "excerpt") form.set("excerpt", to);
      else {
        if (!to) {
          msg.textContent = "Bo\u015F b\u0131rak\u0131lan b\xF6l\xFCm\xFC Geli\u015Fmi\u015F d\xFCzenleyicide silin.";
          return;
        }
        edits.push({ from: b.original, to });
      }
    }
    form.set("edits", JSON.stringify(edits));
    save.disabled = true;
    msg.textContent = "Kaydediliyor...";
    try {
      const res = await fetch("/api/manage", { method: "POST", body: form, headers: { Accept: "application/json" }, credentials: "same-origin" });
      if (res.ok) {
        const data = await res.json();
        version = String(data.version ?? version);
        for (const b of list) b.original = text(b);
        refresh();
        msg.textContent = "Kaydedildi.";
        return;
      }
      const body = await res.text();
      let message = body;
      try {
        message = JSON.parse(body).message || body;
      } catch {
      }
      msg.textContent = res.status === 409 ? message || "Haber ba\u015Fka bir yerde de\u011Fi\u015Fti. Sayfay\u0131 yenileyin." : "Kaydedilemedi: " + (message || res.status);
      save.disabled = false;
    } catch {
      msg.textContent = "Ba\u011Flant\u0131 hatas\u0131. Tekrar deneyin.";
      save.disabled = false;
    }
  });
}
init();
