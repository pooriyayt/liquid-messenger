(() => {
  "use strict";
  const $ = selector => document.querySelector(selector);
  const root = document.documentElement;
  const shell = $(".chat-container");
  const composer = $(".chat-input-box");
  const feed = $("#message-container");
  if (!shell || !composer || !feed) return;

  const icon = name => '<svg class="icon" aria-hidden="true"><use href="#icon-' + name + '"></use></svg>';
  function button(label, className, html) {
    const el = document.createElement("button");
    el.type = "button";
    el.className = className;
    el.title = label;
    el.setAttribute("aria-label", label);
    el.innerHTML = html;
    return el;
  }
  const read = key => { try { return localStorage.getItem(key); } catch { return null; } };
  const save = (key,value) => { try { localStorage.setItem(key,value); } catch {} };

  // Keep the native controls and their existing handlers, including permission checks.
  const trigger = button("Attachments and scheduling", "btn btn-icon tools-trigger", icon("paperclip"));
  const tray = document.createElement("div");
  tray.id = "composer-tools";
  tray.hidden = true;
  trigger.setAttribute("aria-controls", tray.id);
  trigger.setAttribute("aria-expanded", "false");
  for (const [id,label] of [["attach-btn","Photo or file"],["video-note-btn","Video message"],["schedule-btn","Send later"]]) {
    const control = document.getElementById(id);
    control.append(document.createTextNode(label));
    tray.append(control);
  }
  composer.append(trigger, tray);
  composer.classList.add("ready");
  const toggleTools = open => {
    tray.hidden = !open;
    trigger.setAttribute("aria-expanded", String(open));
  };
  trigger.onclick = () => toggleTools(tray.hidden);
  document.addEventListener("click", e => {
    if (!tray.hidden && !trigger.contains(e.target)) toggleTools(false);
  }, true);
  document.addEventListener("keydown", e => {
    if (!tray.hidden && e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      toggleTools(false);
      trigger.focus();
    }
  }, true);
  composer.addEventListener("focusout", e => {
    if (e.relatedTarget && !composer.contains(e.relatedTarget)) toggleTools(false);
  });
  const height = new ResizeObserver(() => {
    shell.style.setProperty("--compose-height", $("#chat-input-container").offsetHeight + "px");
  });
  height.observe($("#chat-input-container"));

  // A run ends on a sender change, date boundary, gap, or service row.
  function join(a,b) {
    if (!a?.matches(".message:not(.channel-post,.message-video-note)") ||
        !b?.matches(".message:not(.channel-post,.message-video-note)") ||
        !a.dataset.author || a.dataset.author !== b.dataset.author) return false;
    const first = Number(a.dataset.sent), last = Number(b.dataset.sent);
    return first > 0 && last >= first && last-first < 300000 &&
      new Date(first).toDateString() === new Date(last).toDateString();
  }
  const prettyDate = new Intl.DateTimeFormat([], {month:"short",day:"numeric",year:"numeric"});
  function updateRun(row) {
    if (!row?.classList.contains("message")) return;
    const before = row.previousElementSibling;
    const sent = Number(row.dataset.sent);
    const date = new Date(sent);
    if (sent && !before?.matches(".message-date-separator") &&
        date.toDateString() !== new Date(Number(before?.dataset.sent)).toDateString()) {
      row.dataset.day = date.toDateString() === new Date().toDateString() ? "Today" : prettyDate.format(date);
    } else {
      delete row.dataset.day;
    }
    row.classList.toggle("continues",join(before,row));
    row.classList.toggle("has-next",join(row,row.nextElementSibling));
  }
  const runs = new MutationObserver(records => {
    const changed = new Set();
    for (const record of records) {
      for (const row of record.addedNodes) if (row.nodeType === 1) changed.add(row);
      if (record.previousSibling) changed.add(record.previousSibling);
      if (record.nextSibling) changed.add(record.nextSibling);
    }
    for (const row of changed) if (row.parentElement === feed) updateRun(row);
  });
  runs.observe(feed, {childList:true});
  for (const child of feed.children) updateRun(child);

  const archive = button("Archived Chats", "archive-bar", '<span class="archive-symbol" aria-hidden="true"></span><span class="archive-label"></span><span class="archive-total"></span>');
  archive.id = "archive-bar";
  archive.hidden = true;
  $("#conversations-tab").before(archive);
  archive.onclick = () => {
    const app = window.chatApp;
    if (!app) return;
    app.archiveOpen = !app.archiveOpen;
    const search = $("#search-contacts");
    search.value = "";
    app.clearGlobalSearch?.();
    app.renderConversations();
    $("#conversations-tab").scrollTop = 0;
  };
  if (window.chatApp?.conversations?.length) window.chatApp.renderConversations();

  // Desktop divider. Remember width independently of the mobile layout.
  const grip = document.createElement("div");
  grip.className = "column-grip";
  grip.tabIndex = 0;
  grip.setAttribute("role","separator");
  grip.setAttribute("aria-orientation","vertical");
  grip.setAttribute("aria-label","Resize chats");
  shell.append(grip);
  const width = () => $(".chat-sidebar").offsetWidth;
  function resize(w) {
    const max = Math.min(480, Math.floor(innerWidth * .48));
    const collapsed = root.dataset.theme === "telegram-z" && w < 208;
    const next = collapsed ? 80 : Math.min(max, Math.max(320, w));
    shell.classList.toggle("k-collapsed", collapsed);
    shell.style.setProperty("--column", next + "px");
    grip.setAttribute("aria-valuenow",String(next));
  }
  function restore() {
    const stored = Number(read("lc.sidebar"));
    if (innerWidth > 768 && stored) resize(stored);
    else {
      shell.classList.remove("k-collapsed");
      shell.style.removeProperty("--column");
    }
  }
  restore();
  window.addEventListener("resize",restore);
  grip.onpointerdown = e => {
    grip.setPointerCapture(e.pointerId);
    shell.classList.add("resizing");
  };
  grip.onpointermove = e => {
    if (grip.hasPointerCapture(e.pointerId)) resize(e.clientX-shell.getBoundingClientRect().left-(root.dataset.theme === "telegram-z" ? 16 : 0));
  };
  grip.onlostpointercapture = () => {
    shell.classList.remove("resizing");
    save("lc.sidebar", parseInt(shell.style.getPropertyValue("--column")) || width());
  };
  grip.ondblclick = () => {save("lc.sidebar","");restore();};
  grip.onkeydown = e => {
    if (["ArrowRight","ArrowLeft"].includes(e.key)) {
      e.preventDefault();
      const step = e.key === "ArrowRight" ? 16 : -16;
      resize(width() === 80 && step > 0 ? 320 : width() === 320 && step < 0 ? 80 : width() + step);
      save("lc.sidebar", parseInt(shell.style.getPropertyValue("--column")));
    }
  };

  document.querySelector(".chat-sidebar").addEventListener("click", e => {
    if (shell.classList.contains("k-collapsed") && e.target.closest(".tg-hamburger-btn")) {
      save("lc.sidebar",360);
      restore();
    }
  }, true);

  // The header is built by LiquidChat after its session has been restored.
  function bindHeaderActions() {
    const settings = $("#chat-topbar-settings");
    if (!settings || $("#k-more")) return;
    const more = button("More actions", "btn btn-icon", "");
    more.id = "k-more";
    settings.before(more);
    const panel = document.createElement("div");
    panel.id = "k-action-panel";
    panel.hidden = true;
    panel.setAttribute("aria-label","Chat actions");
    document.body.append(panel);
    more.setAttribute("aria-controls",panel.id);
    const close = () => {
      panel.hidden = true;
      more.setAttribute("aria-expanded","false");
    };
    close();
    more.onclick = () => {
      if (!panel.hidden) return close();
      const app = window.chatApp;
      if (!app?.currentChat) return;
      const current = app.getCurrentConversation();
      const source = app.currentChat;
      panel.replaceChildren();
      const add = (glyph,label,fn) => {
        const item = button(label,"k-action",'<i aria-hidden="true"></i>');
        item.firstElementChild.textContent = String.fromCodePoint(glyph);
        item.append(label);
        item.onclick = () => { close(); if (app.currentChat === source) fn(); };
        panel.append(item);
      };
      if (current) {
        add(0xe9b2,"Chat info",()=>app.handleTopbarInfoClick());
        const muted = app.isConversationMuted(current);
        add(muted?0xea52:0xe9de,muted?"Unmute":"Mute",()=>app.handleChatMenuAction("muted",current));
        add(current.is_pinned?0xea53:0xe9f1,current.is_pinned?"Unpin":"Pin",()=>app.handleChatMenuAction(current.is_pinned?"unpin":"pin",current));
        add(current.is_archived?0xea4f:0xe915,current.is_archived?"Unarchive":"Archive",()=>app.handleChatMenuAction("archived",current));
      }
      add(0xea22,"Chat settings",()=>settings.click());
      add(0xe956,"Close chat",()=>app.closeCurrentChat());
      const rect = more.getBoundingClientRect();
      panel.style.right = Math.max(8,innerWidth-rect.right) + "px";
      panel.style.top = rect.bottom+6+"px";
      panel.hidden = false;
      more.setAttribute("aria-expanded","true");
      panel.querySelector("button").focus({preventScroll:true});
    };
    document.addEventListener("pointerdown",e=>{
      if(!panel.hidden && !panel.contains(e.target) && !more.contains(e.target)) close();
    },true);
    document.addEventListener("keydown",e=>{
      if(panel.hidden || e.key!=="Escape") return;
      e.preventDefault();
      e.stopImmediatePropagation();
      close();
      more.focus();
    },true);
    window.addEventListener("resize",close);
    window.addEventListener("liquid-theme-changed",close);
  }
  bindHeaderActions();
  window.addEventListener("DOMContentLoaded",bindHeaderActions,{once:true});

  const picker = document.createElement("dialog");
  picker.id = "appearance";
  picker.setAttribute("aria-labelledby","appearance-title");
  picker.innerHTML = '<header><h2 id="appearance-title">Appearance</h2><form method="dialog"><button aria-label="Close">' + icon("close") + '</button></form></header><div class="looks"></div>';
  document.body.append(picker);
  const openModernWebA = () => {
    try { localStorage.setItem('lc_client','weba'); } catch (_) {}
    location.assign('weba/');
  };
  const webClient = button("Open Modern (Web A)", "weba-client", "Open Modern (Web A)");
  webClient.onclick = openModernWebA;
  picker.querySelector('.looks').before(webClient);
  const headerWebABtn = document.getElementById('open-modern-weba-btn');
  if (headerWebABtn) headerWebABtn.addEventListener('click', openModernWebA);
  const names = ["Liquid Chat Night","Liquid Chat Day","Dark","Midnight","Graphite","Forest Night","Cinder","Light","Ivory","Ocean","Emerald","Sunset"];
  const keys = ["telegram-z",...window.LiquidTheme.themes];
  const paint = '<svg class="icon" viewBox="0 0 24 24"><path d="M12 3a9 9 0 1 0 0 18c2 0 3-1.5 2-3-1-1.6 0-3 2-3h2c6 0 3-12-6-12Z"/><path stroke-width="3" d="M7 12h.01M10 8h.01M15 8h.01"/></svg>';
  keys.forEach((key,i) => {
    const tile = button(names[i], "look", '<span class="sample"><i></i><i></i></span>' + names[i]);
    tile.dataset.look = i === 1 ? "day" : key;
    tile.onclick = () => {
      picker.close();
      if (key === "telegram-z") window.telegramZShell.applyScheme(i ? "light" : "dark");
      if (key !== root.dataset.theme) window.LiquidTheme.apply(key);
    };
    picker.querySelector(".looks").append(tile);
  });
  function showLooks() {
    window.telegramZShell?.closeDrawer();
    const selected = root.dataset.theme === "telegram-z" && root.dataset.telegramScheme === "light" ? "day" : root.dataset.theme;
    for (const tile of picker.querySelectorAll(".look")) tile.setAttribute("aria-pressed",String(tile.dataset.look === selected));
    picker.showModal();
    picker.querySelector('[aria-pressed="true"]')?.focus();
  }
  picker.onclick = e => {if (e.target === picker) picker.close();};
  const quick = button("Appearance", "btn btn-icon appearance-btn", paint);
  quick.onclick = showLooks;
  $(".chat-header .user-menu")?.before(quick);
  function syncTheme() {
    restore();
    const isK = root.dataset.theme === "telegram-z";
    const app = window.chatApp;
    if (isK && app && window.telegramZShell.currentFolder !== "all") app.renderConversations();
    if (!isK && app && $("#search-contacts")?.value) {
      app.filterList($("#conversations-list"), $("#search-contacts").value.trim().toLowerCase());
    }
    const menu = $(".tg-drawer-menu");
    if (menu && !menu.querySelector(".appearance-link")) {
      const link = button("Appearance","tg-drawer-item appearance-link",paint+"<span>Appearance</span>");
      link.onclick = showLooks;
      menu.querySelector('[data-action="open-settings"]')?.after(link);
    }
    toggleTools(false);
  }
  window.addEventListener("liquid-theme-changed",syncTheme);
  syncTheme();
})();
