// Mobile navigation toggle
const menuButton = document.querySelector(".menu-toggle");
const nav = document.querySelector(".nav-links");

menuButton?.addEventListener("click", () => {
  const open = menuButton.getAttribute("aria-expanded") === "true";
  menuButton.setAttribute("aria-expanded", String(!open));
  nav?.classList.toggle("open", !open);
});

nav?.querySelectorAll("a").forEach((link) => {
  link.addEventListener("click", () => {
    menuButton?.setAttribute("aria-expanded", "false");
    nav.classList.remove("open");
  });
});

// Accessible tab switcher (shared by Vault desktop showcase and IDE showcase)
document.querySelectorAll('[role="tablist"]').forEach((tablist) => {
  const tabs = Array.from(tablist.querySelectorAll('[role="tab"]'));
  const panels = tabs
    .map((tab) => document.getElementById(tab.getAttribute("aria-controls") || ""))
    .filter(Boolean);

  function activate(target) {
    tabs.forEach((tab) => {
      const selected = tab === target;
      tab.setAttribute("aria-selected", String(selected));
      tab.tabIndex = selected ? 0 : -1;
    });
    const targetId = target.getAttribute("aria-controls");
    panels.forEach((panel) => {
      panel.hidden = panel.id !== targetId;
    });
  }

  tabs.forEach((tab, index) => {
    tab.addEventListener("click", () => activate(tab));
    tab.addEventListener("keydown", (event) => {
      if (event.key === "ArrowRight") {
        event.preventDefault();
        const next = tabs[(index + 1) % tabs.length];
        activate(next);
        next.focus();
      } else if (event.key === "ArrowLeft") {
        event.preventDefault();
        const prev = tabs[(index - 1 + tabs.length) % tabs.length];
        activate(prev);
        prev.focus();
      }
    });
  });
});

// One-click clipboard copy for CLI snippets
document.querySelectorAll(".copy-btn").forEach((button) => {
  button.addEventListener("click", async () => {
    const targetId = button.getAttribute("data-copy-target");
    const target = targetId ? document.getElementById(targetId) : null;
    if (!target) return;
    try {
      await navigator.clipboard.writeText(target.textContent || "");
      const prev = button.textContent;
      button.textContent = "Copied";
      setTimeout(() => {
        button.textContent = prev;
      }, 1800);
    } catch {
      button.textContent = "Select & copy";
    }
  });
});
