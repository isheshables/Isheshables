// =====================================================
// SUPABASE CONFIGURATION
// =====================================================

const SUPABASE_URL =
    "https://jkvstpuvdsqhnxlpvcfn.supabase.co";

const SUPABASE_KEY =
    "sb_publishable_TjH3qLis1WWHpt7Eo4_AJA_RF6L44Gz";

// =====================================================
// CHECK CDN
// =====================================================

if (
    typeof window.supabase === "undefined" ||
    typeof window.supabase.createClient !== "function"
) {
    throw new Error(
        "Supabase CDN was not loaded before supabase.js"
    );
}

// =====================================================
// CREATE CLIENT
// =====================================================

const sb =
    window.supabase.createClient(
        SUPABASE_URL,
        SUPABASE_KEY
    );

console.log("✅ Supabase connected");

// =====================================================
// GLOBAL AUTHENTICATION GUARD & ACCESS CONTROL
// Protects all application stations and redirects unauthenticated,
// unregistered, or pending accounts to index.html immediately.
// =====================================================
(function () {
    const rawPath = window.location.pathname || "";
    const cleanPath = (rawPath.split("/").pop() || "").toLowerCase();
    const isLoginPage = cleanPath === "index.html" || cleanPath === "" || rawPath.endsWith("/");

    // 1. If currently on the login page (index.html), no route guard is needed
    if (isLoginPage) {
        return;
    }

    // 2. Read stored authentication session
    const username = (localStorage.getItem("username") || "").trim();
    const role = (localStorage.getItem("role") || "").trim();

    // 3. Block unauthenticated access immediately
    if (!username) {
        try {
            localStorage.clear();
        } catch (e) {}
        alert("🔒 Access Restricted\n\nPlease sign in with your registered account to access the warehouse system.");
        window.location.replace("index.html");
        return;
    }

    // 4. Block accounts with Pending status or unapproved state
    if (role.toLowerCase() === "pending" || !role) {
        alert("⏳ Account Pending Admin Approval\n\nYour account has not yet been approved by the Administrator. Please wait for role assignment.");
        window.location.replace("index.html");
        return;
    }

    // 5. Restrict Administrator-only stations
    const adminPages = [
        "admin-dashboard.html",
        "inventory-admin.html",
        "reboxing-admin.html",
        "admin-resets.html"
    ];
    const isAdminStation = adminPages.some(page => cleanPath === page);

    if (isAdminStation && role.toLowerCase() !== "admin") {
        alert("⛔ Access Denied\n\nAdministrator privileges are required to access this station.");
        window.location.replace("dashboard.html");
        return;
    }

    // 6. Asynchronous live verification with Supabase users table (Anti-tamper protection)
    setTimeout(async () => {
        try {
            if (typeof sb !== "undefined" && sb.from) {
                const { data: userRecord, error } = await sb
                    .from("users")
                    .select("id, username, role, active")
                    .eq("username", username)
                    .maybeSingle();

                if (!error) {
                    if (!userRecord) {
                        // User was deleted from database or unregistered
                        alert("⚠️ Unregistered Account\n\nYour account was not found in the warehouse records. Please sign up or contact Administrator.");
                        localStorage.clear();
                        window.location.replace("index.html");
                    } else if (userRecord.active !== true || (userRecord.role || "").toLowerCase() === "pending") {
                        // Account deactivated or pending approval
                        alert("⏳ Account Inactive or Pending Approval\n\nYour account has been deactivated or is awaiting Administrator approval.");
                        localStorage.clear();
                        window.location.replace("index.html");
                    } else if (isAdminStation && (userRecord.role || "").toLowerCase() !== "admin") {
                        alert("⛔ Access Denied\n\nAdministrator privileges are required.");
                        window.location.replace("dashboard.html");
                    }
                }
            }
        } catch (verifyErr) {
            console.warn("Live session verify note:", verifyErr);
        }
    }, 150);
})();

// =====================================================
// LIVE PRESENCE BROADCASTER (SHEESHABLES PRESENCE)
// =====================================================
try {
    const path = window.location.pathname;
    const isLoginPage = path.endsWith("index.html") || path.endsWith("/");
    const isAdminDashboard = path.includes("admin-dashboard.html");
    const activeUser = localStorage.getItem("userName") || localStorage.getItem("username");
    
    // admin-dashboard.html manages its own presence listener & track cycle
    if (!isLoginPage && !isAdminDashboard && activeUser && sb && typeof sb.channel === "function") {
        const pageName = path.split("/").pop() || "dashboard.html";
        const presenceChannel = sb.channel("sheeshables-presence", {
            config: { presence: { key: activeUser.trim().toLowerCase() } }
        });
        
        presenceChannel.subscribe((status) => {
            if (status === "SUBSCRIBED") {
                presenceChannel.track({
                    user: activeUser,
                    username: localStorage.getItem("username") || activeUser,
                    role: localStorage.getItem("role") || "Staff",
                    page: pageName,
                    online_at: new Date().toISOString()
                });
            }
        });
        window._sheeshablesPresenceChannel = presenceChannel;

        // Clean handling for browser Back-Forward Cache (bfcache)
        window.addEventListener("pagehide", () => {
            try {
                if (window._sheeshablesPresenceChannel) {
                    window._sheeshablesPresenceChannel.unsubscribe();
                }
            } catch (_) {}
        });

        window.addEventListener("pageshow", (event) => {
            if (event.persisted) {
                try {
                    if (window._sheeshablesPresenceChannel && typeof window._sheeshablesPresenceChannel.subscribe === "function") {
                        window._sheeshablesPresenceChannel.subscribe();
                    }
                } catch (_) {}
            }
        });
    }
} catch (err) {
    console.warn("Presence broadcast init warning:", err);
}
