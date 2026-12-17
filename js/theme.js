/* =========================================================
   SHEESHABLES WMS — UNIVERSAL THEME CONTROLLER
   File: js/theme.js
   Shared Dark / Light Mode across All Stations & Portals
   ========================================================= */

(function () {
    "use strict";

    // 1. Read stored user preference or system default
    function getStoredTheme() {
        try {
            const saved = localStorage.getItem("wmsTheme") || localStorage.getItem("adminTheme");
            if (saved === "dark" || saved === "light") return saved;
            if (window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches) {
                return "dark";
            }
        } catch (e) {}
        return "light";
    }

    // 2. Early synchronous DOM setup
    const initialTheme = getStoredTheme();
    if (initialTheme === "dark") {
        document.documentElement.classList.add("dark-theme");
        if (document.body) document.body.classList.add("dark-theme");
    } else {
        document.documentElement.classList.remove("dark-theme");
        if (document.body) document.body.classList.remove("dark-theme");
    }

    // 3. Global application function
    function applyTheme(theme, save = true) {
        const isDark = theme === "dark";
        if (isDark) {
            document.documentElement.classList.add("dark-theme");
            document.body?.classList.add("dark-theme");
        } else {
            document.documentElement.classList.remove("dark-theme");
            document.body?.classList.remove("dark-theme");
        }

        if (save) {
            try {
                localStorage.setItem("wmsTheme", isDark ? "dark" : "light");
                localStorage.setItem("adminTheme", isDark ? "dark" : "light");
            } catch (e) {}
        }

        // Update all theme toggle controls across the page
        updateAllThemeControls(isDark);

        // Notify custom callbacks if defined
        if (typeof window.onThemeChanged === "function") {
            try { window.onThemeChanged(isDark); } catch (e) {}
        }
    }

    function toggleTheme() {
        const isCurrentlyDark = document.documentElement.classList.contains("dark-theme") || 
                                document.body?.classList.contains("dark-theme");
        applyTheme(isCurrentlyDark ? "light" : "dark", true);
    }

    function updateAllThemeControls(isDark) {
        // A. Header toggle button(s)
        const toggleBtns = document.querySelectorAll("#themeToggleBtn, .theme-toggle-btn");
        toggleBtns.forEach(btn => {
            const iconSpan = btn.querySelector("#themeToggleIcon") || btn.querySelector(".theme-icon");
            const textSpan = btn.querySelector("#themeToggleText") || btn.querySelector(".theme-text");

            if (iconSpan) iconSpan.textContent = isDark ? "☀️" : "🌙";
            if (textSpan) textSpan.textContent = isDark ? "Light Mode" : "Dark Mode";
            if (!iconSpan && !textSpan) {
                btn.innerHTML = isDark 
                    ? `<span>☀️</span> <span class="hidden sm:inline">Light Mode</span>` 
                    : `<span>🌙</span> <span class="hidden sm:inline">Dark Mode</span>`;
            }
            btn.title = isDark ? "Switch to Light Mode" : "Switch to Dark Mode";
            if (isDark) {
                btn.classList.add("active-dark");
            } else {
                btn.classList.remove("active-dark");
            }
        });

        // B. Sidebar toggle switch in Dashboard, Admin & Universal Admin Nav Drawer
        document.querySelectorAll("#sidebarThemeToggle, #universalAdminThemeToggle").forEach(el => {
            el.checked = isDark;
        });
        const sidebarStatus = document.getElementById("sidebarThemeStatus");
        if (sidebarStatus) sidebarStatus.textContent = isDark ? "On (Dark theme)" : "Off (Light theme)";
        const sidebarIcon = document.getElementById("sidebarThemeIcon");
        if (sidebarIcon) sidebarIcon.textContent = isDark ? "☀️" : "🌙";
        const uStatus = document.getElementById("universalAdminThemeStatus");
        if (uStatus) uStatus.textContent = isDark ? "Dark Mode ON" : "Light Mode";
        const uIcon = document.getElementById("universalAdminThemeIcon");
        if (uIcon) uIcon.textContent = isDark ? "☀️" : "🌙";

        // C. Settings tab controls (Admin)
        const settingsToggle = document.getElementById("settingsThemeToggle");
        if (settingsToggle) settingsToggle.checked = isDark;
        const settingsBadge = document.getElementById("settingsThemeBadge");
        if (settingsBadge) {
            settingsBadge.textContent = isDark ? "🌙 Dark Theme Active" : "☀️ Light Theme Active";
            settingsBadge.style.background = isDark ? "#1e3a5f" : "#f1f5f9";
            settingsBadge.style.color = isDark ? "#60a5fa" : "#475569";
            settingsBadge.style.borderColor = isDark ? "#2563eb" : "#cbd5e1";
        }
        const cardLight = document.getElementById("themeCardLight");
        const cardDark = document.getElementById("themeCardDark");
        if (cardLight && cardDark) {
            if (isDark) {
                cardDark.classList.add("selected-theme-card");
                cardLight.classList.remove("selected-theme-card");
            } else {
                cardLight.classList.add("selected-theme-card");
                cardDark.classList.remove("selected-theme-card");
            }
        }
    }

    // 4. DOM Ready listener
    document.addEventListener("DOMContentLoaded", function () {
        const current = getStoredTheme();
        applyTheme(current, false);
        hideHeaderSettings();
        initUniversalAdminToggleNav();
    });

    // 5. Cross-tab synchronization
    window.addEventListener("storage", function (e) {
        if (e.key === "wmsTheme" || e.key === "adminTheme") {
            if (e.newValue === "dark" || e.newValue === "light") {
                applyTheme(e.newValue, false);
            }
        }
    });

    // 6. Header Station Settings Dropdown
    function showHeaderSettings() {
        const dropdown = document.getElementById("headerSettingsDropdown");
        const btn = document.getElementById("headerSettingsBtn");
        if (!dropdown) return;
        dropdown.classList.remove("hidden");
        dropdown.removeAttribute("hidden");
        dropdown.style.display = "block";
        btn?.classList.add("active");
    }

    function hideHeaderSettings() {
        const dropdown = document.getElementById("headerSettingsDropdown");
        const btn = document.getElementById("headerSettingsBtn");
        if (!dropdown) return;
        dropdown.classList.add("hidden");
        dropdown.setAttribute("hidden", "");
        dropdown.style.display = "none";
        btn?.classList.remove("active");
    }

    function toggleHeaderSettings(event) {
        if (event) {
            event.preventDefault();
            event.stopPropagation();
        }
        const dropdown = document.getElementById("headerSettingsDropdown");
        if (!dropdown) return;
        const isHidden = dropdown.classList.contains("hidden") || 
                         dropdown.hasAttribute("hidden") || 
                         dropdown.style.display === "none" ||
                         window.getComputedStyle(dropdown).display === "none";
        if (isHidden) {
            showHeaderSettings();
        } else {
            hideHeaderSettings();
        }
    }

    document.addEventListener("click", function (event) {
        const dropdown = document.getElementById("headerSettingsDropdown");
        const wrapper = document.getElementById("headerSettingsWrapper");
        if (dropdown) {
            if (!wrapper || !wrapper.contains(event.target)) {
                hideHeaderSettings();
            }
        }
    });

    document.addEventListener("keydown", function (event) {
        if (event.key === "Escape") {
            hideHeaderSettings();
            toggleAdminNavDrawer(false);
        }
    });

    // 6b. Universal Admin Toggle Navigation Drawer (always available for Admin accounts on ALL pages)
    function isAdminAccount() {
        try {
            return String(localStorage.getItem("role") || "").trim().toLowerCase() === "admin";
        } catch (e) {
            return false;
        }
    }

    function toggleAdminNavDrawer(forceOpen = null) {
        const drawer = document.getElementById("universalAdminNavDrawer");
        const backdrop = document.getElementById("universalAdminNavBackdrop");
        if (!drawer) return;
        const currentlyOpen = drawer.classList.contains("open");
        const shouldOpen = forceOpen === true ? true : (forceOpen === false ? false : !currentlyOpen);
        if (shouldOpen) {
            drawer.classList.add("open");
            if (backdrop) backdrop.classList.add("open");
        } else {
            drawer.classList.remove("open");
            if (backdrop) backdrop.classList.remove("open");
        }
    }

    function universalAdminLogout() {
        if (typeof window.logoutAdmin === "function") return window.logoutAdmin();
        if (typeof window.logout === "function") return window.logout();
        try {
            ["userName", "username", "role", "inventoryProject", "inventoryLot", "inventoryBox"].forEach(k => localStorage.removeItem(k));
            sessionStorage.removeItem("rebox_session_id");
        } catch (e) {}
        window.location.href = "index.html";
    }

    function initUniversalAdminToggleNav() {
        if (!isAdminAccount()) return;
        // Skip on login page (index.html) or if already initialized, or if page already has #sidebarDrawer (dashboard.html)
        const pathName = (window.location.pathname || "").toLowerCase();
        if (pathName.endsWith("/index.html") || pathName.endsWith("/")) return;
        if (document.getElementById("sidebarDrawer")) return;
        if (document.getElementById("universalAdminNavDrawer")) return;

        // Inject self-contained styles (works on both Tailwind and custom-CSS pages like admin-dashboard.html)
        if (!document.getElementById("universalAdminNavStyles")) {
            const st = document.createElement("style");
            st.id = "universalAdminNavStyles";
            st.textContent = `
                .uan-toggle-btn {
                    width: 38px;
                    height: 38px;
                    border-radius: 11px;
                    border: 1px solid rgba(255,255,255,0.28);
                    background: rgba(255,255,255,0.16);
                    color: #ffffff;
                    font-size: 18px;
                    font-weight: 900;
                    cursor: pointer;
                    display: inline-flex;
                    align-items: center;
                    justify-content: center;
                    flex-shrink: 0;
                    transition: all 0.15s ease;
                    margin-right: 8px;
                }
                .uan-toggle-btn:hover {
                    background: rgba(255,255,255,0.28);
                    transform: scale(1.04);
                }
                .uan-backdrop {
                    position: fixed;
                    inset: 0;
                    background: rgba(15,23,42,0.58);
                    backdrop-filter: blur(2px);
                    z-index: 9998;
                    opacity: 0;
                    pointer-events: none;
                    transition: opacity 0.2s ease;
                }
                .uan-backdrop.open {
                    opacity: 1;
                    pointer-events: auto;
                }
                .uan-drawer {
                    position: fixed;
                    top: 0;
                    left: 0;
                    bottom: 0;
                    width: 315px;
                    max-width: 88vw;
                    background: #ffffff;
                    color: #0f172a;
                    border-right: 1px solid #e2e8f0;
                    box-shadow: 0 25px 50px rgba(0,0,0,0.3);
                    z-index: 9999;
                    transform: translateX(-105%);
                    transition: transform 0.22s cubic-bezier(0.22, 1, 0.36, 1);
                    display: flex;
                    flex-direction: column;
                    font-family: 'Plus Jakarta Sans', system-ui, sans-serif;
                }
                .uan-drawer.open {
                    transform: translateX(0);
                }
                body.dark-theme .uan-drawer {
                    background: #0f172a;
                    color: #f8fafc;
                    border-right-color: #1e293b;
                }
                .uan-header {
                    padding: 16px 18px;
                    border-bottom: 1px solid #e2e8f0;
                    display: flex;
                    align-items: center;
                    justify-content: space-between;
                    background: linear-gradient(135deg, #0f172a 0%, #1e3a8a 100%);
                    color: #ffffff;
                }
                .uan-close {
                    width: 32px;
                    height: 32px;
                    border-radius: 9px;
                    border: 1px solid rgba(255,255,255,0.25);
                    background: rgba(255,255,255,0.14);
                    color: #ffffff;
                    font-weight: 900;
                    cursor: pointer;
                }
                .uan-close:hover { background: rgba(255,255,255,0.28); }
                .uan-body {
                    flex: 1;
                    overflow-y: auto;
                    padding: 14px;
                }
                .uan-sec-title {
                    font-size: 10px;
                    font-weight: 900;
                    text-transform: uppercase;
                    letter-spacing: 0.7px;
                    color: #64748b;
                    padding: 8px 8px 5px;
                }
                .uan-link {
                    width: 100%;
                    display: flex;
                    align-items: center;
                    justify-content: space-between;
                    gap: 8px;
                    padding: 9px 11px;
                    margin-bottom: 4px;
                    border-radius: 11px;
                    border: 1px solid transparent;
                    background: transparent;
                    color: #1e293b;
                    text-decoration: none;
                    font-size: 13px;
                    font-weight: 700;
                    cursor: pointer;
                    transition: all 0.14s ease;
                    box-sizing: border-box;
                }
                .uan-link:hover {
                    background: #f1f5f9;
                    border-color: #cbd5e1;
                }
                .uan-link.active {
                    background: #eff6ff;
                    border-color: #93c5fd;
                    color: #1d4ed8;
                    font-weight: 900;
                }
                .uan-link.admin-hl {
                    background: #fef3c7;
                    border-color: #fcd34d;
                    color: #92400e;
                    font-weight: 900;
                }
                .uan-link.admin-hl:hover { background: #fde68a; }
                body.dark-theme .uan-link { color: #e2e8f0; }
                body.dark-theme .uan-link:hover { background: #1e293b; border-color: #334155; }
                body.dark-theme .uan-link.active { background: #1e3a5f; border-color: #3b82f6; color: #93c5fd; }
                body.dark-theme .uan-link.admin-hl { background: #451a03; border-color: #92400e; color: #fde68a; }
                .uan-pill {
                    font-size: 10px;
                    font-weight: 800;
                    padding: 2px 7px;
                    border-radius: 6px;
                    background: #e2e8f0;
                    color: #475569;
                    white-space: nowrap;
                }
                body.dark-theme .uan-pill { background: #1e293b; color: #94a3b8; }
                .uan-footer {
                    padding: 12px 14px;
                    border-top: 1px solid #e2e8f0;
                    display: flex;
                    flex-direction: column;
                    gap: 8px;
                }
                body.dark-theme .uan-footer { border-top-color: #1e293b; }
                @media print {
                    .uan-toggle-btn, .uan-backdrop, .uan-drawer { display: none !important; }
                }
            `;
            document.head.appendChild(st);
        }

        // Inject ☰ button into .wms-global-header (or floating top-left fallback)
        const header = document.querySelector(".wms-global-header");
        const toggleBtn = document.createElement("button");
        toggleBtn.type = "button";
        toggleBtn.id = "universalAdminNavToggleBtn";
        toggleBtn.className = "uan-toggle-btn no-print";
        toggleBtn.title = "Toggle Admin Navigation Menu";
        toggleBtn.textContent = "☰";
        toggleBtn.onclick = function (e) {
            e.stopPropagation();
            toggleAdminNavDrawer();
        };

        if (header) {
            const leftBrand = header.querySelector(".wms-header-brand-wrap");
            if (leftBrand && leftBrand.parentNode === header) {
                const wrap = document.createElement("div");
                wrap.style.cssText = "display:flex;align-items:center;gap:4px;flex-shrink:0;";
                header.insertBefore(wrap, leftBrand);
                wrap.appendChild(toggleBtn);
                wrap.appendChild(leftBrand);
            } else {
                header.insertBefore(toggleBtn, header.firstChild);
            }
        } else {
            toggleBtn.style.cssText = "position:fixed;top:12px;left:12px;z-index:9990;background:#1e3a8a;box-shadow:0 4px 12px rgba(0,0,0,0.25);";
            document.body.appendChild(toggleBtn);
        }

        const currentHref = (window.location.pathname.split("/").pop() || "") + (window.location.search || "");
        const currentFile = (window.location.pathname.split("/").pop() || "").toLowerCase();
        const adminName = String(localStorage.getItem("userName") || localStorage.getItem("username") || "Admin").trim();

        const makeItem = (href, icon, label, pill, isAdminHl = false) => {
            const targetFile = href.split("?")[0].toLowerCase();
            const isActive = href.includes("?")
                ? currentHref.toLowerCase().includes(href.toLowerCase())
                : currentFile === targetFile;
            const cls = `uan-link${isActive ? " active" : ""}${isAdminHl ? " admin-hl" : ""}`;
            return `<a href="${href}" class="${cls}"><span>${icon} ${label}</span><span class="uan-pill">${pill}</span></a>`;
        };

        const backdrop = document.createElement("div");
        backdrop.id = "universalAdminNavBackdrop";
        backdrop.className = "uan-backdrop no-print";
        backdrop.onclick = () => toggleAdminNavDrawer(false);

        const drawer = document.createElement("aside");
        drawer.id = "universalAdminNavDrawer";
        drawer.className = "uan-drawer no-print";
        drawer.setAttribute("aria-label", "Admin Universal Navigation");

        const isDark = document.documentElement.classList.contains("dark-theme") || document.body?.classList.contains("dark-theme");
        drawer.innerHTML = `
            <div class="uan-header">
                <div style="display:flex;align-items:center;gap:10px;min-width:0;">
                    <span style="font-size:22px;">🛡️</span>
                    <div style="min-width:0;">
                        <div style="font-weight:900;font-size:14px;line-height:1.2;">Admin Navigation</div>
                        <div style="font-size:11px;color:#fde047;font-weight:700;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${adminName.replace(/</g, "&lt;")}</div>
                    </div>
                </div>
                <button type="button" class="uan-close" onclick="toggleAdminNavDrawer(false)" title="Close (Esc)">✕</button>
            </div>
            <div class="uan-body">
                <div class="uan-sec-title">Admin Controls</div>
                ${makeItem("admin-dashboard.html", "🛡️", "Admin Dashboard", "Console", true)}
                ${makeItem("upload-admin.html", "📤", "Upload Packing Lists", "Upload")}
                ${makeItem("admin-resets.html", "🔄", "System Resets & Cartons", "Resets")}

                <div class="uan-sec-title" style="margin-top:6px;">Operational Stations</div>
                ${makeItem("dashboard.html", "🏠", "Operations Dashboard", "Hub")}
                ${makeItem("inventory.html", "📦", "Book Inventory", "Books")}
                ${makeItem("journal-inventory.html", "📰", "Journal Inventory", "O–S")}
                ${makeItem("reboxing.html", "📚", "Book Reboxing", "RB Box")}
                ${makeItem("journal-reboxing.html", "🔄", "Journal Reboxing", "O–S")}
                ${makeItem("journal-qa.html", "✅", "Journal QA Station", "QA O–U")}
                ${makeItem("tracking.html", "🔎", "Live Item Tracking", "Locator")}
                ${makeItem("print-station.html", "🖨️", "Printing Station", "Slips")}
                ${makeItem("others-checking.html?type=book", "📖", "Others Book Checking", "Physical")}
                ${makeItem("others-checking.html?type=journal", "📑", "Others Journal Checking", "Physical")}
            </div>
            <div class="uan-footer">
                <div style="display:flex;align-items:center;justify-content:space-between;padding:4px 6px;font-size:12px;font-weight:800;">
                    <span><span id="universalAdminThemeIcon">${isDark ? "☀️" : "🌙"}</span> <span id="universalAdminThemeStatus">${isDark ? "Dark Mode ON" : "Light Mode"}</span></span>
                    <input type="checkbox" id="universalAdminThemeToggle" ${isDark ? "checked" : ""} onchange="toggleTheme()" style="width:18px;height:18px;cursor:pointer;">
                </div>
                <button type="button" onclick="universalAdminLogout()" style="width:100%;padding:9px 12px;border-radius:10px;border:1px solid #fecdd3;background:#fff1f2;color:#be123c;font-weight:900;font-size:12.5px;cursor:pointer;text-align:left;">
                    🚪 Logout Session
                </button>
            </div>
        `;

        document.body.appendChild(backdrop);
        document.body.appendChild(drawer);
    }

    // 7. Global exports
    window.toggleTheme = toggleTheme;
    window.applyTheme = applyTheme;
    window.toggleAdminTheme = toggleTheme;
    window.applyAdminTheme = applyTheme;
    window.getCurrentTheme = () => (document.documentElement.classList.contains("dark-theme") ? "dark" : "light");
    window.toggleHeaderSettings = toggleHeaderSettings;
    window.showHeaderSettings = showHeaderSettings;
    window.hideHeaderSettings = hideHeaderSettings;
    window.toggleAdminNavDrawer = toggleAdminNavDrawer;
    window.universalAdminLogout = universalAdminLogout;
})();
