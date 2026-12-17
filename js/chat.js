/* =========================================================
   SHEESHABLES WMS — FACEBOOK-STYLE TEAM CHAT (JS)
   Features:
   - Docked floating Facebook Messenger chat tab
   - Broadcast to all online members & offline persistent history
   - Instant real-time messaging with ZERO delay / cooldown
   - Real-time online member count and active user indicators
   ========================================================= */

(function () {
    "use strict";

    const STORAGE_KEY_COOLDOWN = "sheeshables_chat_cooldown_until";
    const STORAGE_KEY_HISTORY = "sheeshables_team_chat_history";
    const STORAGE_KEY_OPEN = "sheeshables_chat_is_open";
    const STORAGE_KEY_CLEARED_AT = "sheeshables_chat_cleared_at";

    let chatChannel = null;
    let presenceChannel = null;
    let unreadCount = 0;
    let messagesList = [];
    let isChatOpen = false;
    let onlineUsersMap = new Map();
    let activeReplyTarget = null;

    // Facebook Messenger Reactions Set
    const AVAILABLE_REACTIONS = [
        { emoji: "👍", label: "Like" },
        { emoji: "❤️", label: "Love" },
        { emoji: "😂", label: "Haha" },
        { emoji: "😮", label: "Wow" },
        { emoji: "😢", label: "Sad" },
        { emoji: "😡", label: "Angry" },
        { emoji: "🔥", label: "Fire" }
    ];

    // Helper utilities
    function getChatClearedTimestamp() {
        try {
            const stored = localStorage.getItem(STORAGE_KEY_CLEARED_AT);
            if (!stored) return 0;
            const t = new Date(stored).getTime();
            return isNaN(t) ? 0 : t;
        } catch (e) {
            return 0;
        }
    }

    function setChatClearedTimestamp(isoString) {
        if (!isoString) return;
        try {
            const current = getChatClearedTimestamp();
            const incoming = new Date(isoString).getTime();
            if (!isNaN(incoming) && incoming >= current) {
                localStorage.setItem(STORAGE_KEY_CLEARED_AT, new Date(incoming).toISOString());
            }
        } catch (e) {}
    }

    const n = v => String(v ?? "").trim();
    const esc = str => String(str ?? "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#039;");

    function getCurrentUser() {
        const name = localStorage.getItem("userName") || localStorage.getItem("username") || "Staff";
        const role = localStorage.getItem("role") || "Staff";
        const username = localStorage.getItem("username") || name;
        const avatar = localStorage.getItem("userAvatar") || localStorage.getItem("avatar_" + username.toLowerCase()) || "";
        return {
            name: n(name) || "Staff",
            role: n(role) || "Staff",
            username: n(username) || "staff",
            avatar: avatar
        };
    }

    function getCachedAvatar(userName) {
        if (!userName) return "";
        const me = getCurrentUser();
        const key = n(userName).toLowerCase();
        if (key === me.name.toLowerCase() || key === me.username.toLowerCase()) {
            return me.avatar;
        }
        try {
            const map = JSON.parse(localStorage.getItem("sheeshables_user_avatars") || "{}");
            return map[key] || "";
        } catch (e) {
            return "";
        }
    }

    function cacheUserAvatar(userName, avatarUrl) {
        if (!userName || !avatarUrl) return;
        try {
            const key = n(userName).toLowerCase();
            const map = JSON.parse(localStorage.getItem("sheeshables_user_avatars") || "{}");
            map[key] = avatarUrl;
            localStorage.setItem("sheeshables_user_avatars", JSON.stringify(map));
        } catch (e) {}
    }

    function renderAvatarHtml(avatarUrl, userName) {
        const safeUrl = avatarUrl || getCachedAvatar(userName);
        if (safeUrl && (safeUrl.startsWith("data:image") || safeUrl.startsWith("http") || safeUrl.startsWith("/"))) {
            return `<img src="${esc(safeUrl)}" alt="${esc(userName)}" class="fb-chat-avatar-img">`;
        }
        const initial = (userName || "S").charAt(0).toUpperCase();
        return `<span class="fb-chat-avatar-txt">${esc(initial)}</span>`;
    }

    function isMe(senderName) {
        const me = getCurrentUser();
        return n(senderName).toLowerCase() === me.name.toLowerCase() ||
               n(senderName).toLowerCase() === me.username.toLowerCase();
    }

    function formatTime(isoStr) {
        if (!isoStr) return "";
        try {
            const d = new Date(isoStr);
            if (isNaN(d.getTime())) return "";
            return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
        } catch (e) {
            return "";
        }
    }

    function formatDate(isoStr) {
        if (!isoStr) return "";
        try {
            const d = new Date(isoStr);
            if (isNaN(d.getTime())) return "";
            const today = new Date();
            if (d.toDateString() === today.toDateString()) return "Today";
            const yesterday = new Date(today);
            yesterday.setDate(yesterday.getDate() - 1);
            if (d.toDateString() === yesterday.toDateString()) return "Yesterday";
            return d.toLocaleDateString([], { month: "short", day: "numeric" });
        } catch (e) {
            return "";
        }
    }

    // =====================================================
    // UI BUILDER & INJECTION
    // =====================================================

    function injectChatUI() {
        // Ensure chat CSS is present
        if (!document.querySelector('link[href*="chat.css"]')) {
            const link = document.createElement("link");
            link.rel = "stylesheet";
            link.href = "css/chat.css?v=20261126-reactions";
            document.head.appendChild(link);
        }

        // Auto-dismiss or permanently remove Netlify edge-injected badge/drawer overlay
        try {
            const hideNetlifyOverlays = () => {
                const selectors = [
                    'iframe#netlify-drawer',
                    'iframe[src*="netlify"]',
                    'iframe[id*="netlify"]',
                    '.netlify-badge',
                    '#netlify-badge',
                    'netlify-badge',
                    'a[href*="netlify.com"]',
                    '[data-netlify-drawer]',
                    '[data-netlify-feedback]',
                    '[class*="netlify-badge"]',
                    '[id*="netlify-badge"]',
                    '[class*="netlify-drawer"]',
                    '[data-testid*="netlify"]'
                ];
                selectors.forEach(sel => {
                    document.querySelectorAll(sel).forEach(el => {
                        if (!el.closest("#fbChatDock")) {
                            el.style.setProperty("display", "none", "important");
                            el.style.setProperty("visibility", "hidden", "important");
                            el.style.setProperty("pointer-events", "none", "important");
                            try { el.remove(); } catch (err) {}
                        }
                    });
                });

                // Also check text content for "Powered by Netlify"
                document.querySelectorAll("a, div, span, button, p").forEach(el => {
                    if (el.closest("#fbChatDock")) return;
                    const txt = (el.innerText || el.textContent || "").trim().toLowerCase();
                    if (txt === "powered by netlify" || txt.includes("powered by netlify")) {
                        el.style.setProperty("display", "none", "important");
                        el.style.setProperty("visibility", "hidden", "important");
                        el.style.setProperty("pointer-events", "none", "important");
                        try { el.remove(); } catch (err) {}
                    }
                });
            };
            hideNetlifyOverlays();
            const observer = new MutationObserver(hideNetlifyOverlays);
            observer.observe(document.body || document.documentElement, { childList: true, subtree: true });
        } catch (e) {}

        if (document.getElementById("fbChatDock")) return;

        const dock = document.createElement("div");
        dock.id = "fbChatDock";
        dock.className = "fb-chat-dock";

        dock.innerHTML = `
            <!-- Expanded Floating Chat Window -->
            <div id="fbChatWindow" class="fb-chat-window" style="display:none;">
                <div class="fb-chat-header">
                    <div class="fb-chat-header-info">
                        <span style="font-size:18px;">💬</span>
                        <div>
                            <h4 class="fb-chat-header-title">Team Chat</h4>
                            <div class="fb-chat-header-subtitle" id="fbChatHeaderSubtitle" title="Click to view all active members">
                                <span class="fb-chat-pulse-dot"></span>
                                <span id="fbChatHeaderOnlineText">1 Online</span>
                                <span style="font-size:9.5px;opacity:0.85;margin-left:2px;">▾</span>
                            </div>
                        </div>
                    </div>
                    <div class="fb-chat-header-actions">
                        <button type="button" class="fb-chat-header-btn fb-chat-clear-btn" id="fbChatClearBtn" title="Clear All Chats (Admin Only)" style="display:none;">🧹</button>
                        <button type="button" class="fb-chat-header-btn" id="fbChatMinimizeBtn" title="Minimize Chat (—)">—</button>
                        <button type="button" class="fb-chat-header-btn" id="fbChatCloseBtn" title="Close Chat (✕)">✕</button>
                    </div>
                </div>

                <!-- Active Members Overlay Panel -->
                <div class="fb-chat-active-panel" id="fbChatActivePanel" style="display:none;">
                    <div class="fb-chat-active-panel-header">
                        <div class="fb-chat-active-panel-title">
                            <span class="fb-chat-pulse-dot"></span>
                            <span>Active Team Members (<strong id="fbChatActivePanelCount">1</strong>)</span>
                        </div>
                        <button type="button" class="fb-chat-active-panel-close" id="fbChatActivePanelClose" title="Close active members list">✕</button>
                    </div>
                    <div class="fb-chat-active-panel-list" id="fbChatActivePanelList">
                        <!-- Populated dynamically -->
                    </div>
                </div>

                <!-- Message History Box -->
                <div class="fb-chat-messages" id="fbChatMessages">
                    <div class="fb-chat-empty-state" id="fbChatLoadingNotice">Loading team messages...</div>
                </div>

                <!-- Input Footer -->
                <div class="fb-chat-footer">
                    <!-- Reply Context Preview Banner -->
                    <div class="fb-chat-reply-banner" id="fbChatReplyBanner" style="display:none;">
                        <div class="fb-chat-reply-banner-body">
                            <span class="fb-chat-reply-banner-icon">↩️</span>
                            <div class="fb-chat-reply-banner-content">
                                <span class="fb-chat-reply-banner-user" id="fbChatReplyBannerUser">Replying to User</span>
                                <span class="fb-chat-reply-banner-snippet" id="fbChatReplyBannerSnippet">Quoted text...</span>
                            </div>
                        </div>
                        <button type="button" class="fb-chat-reply-cancel-btn" id="fbChatReplyCancelBtn" title="Cancel reply">✕</button>
                    </div>

                    <div class="fb-chat-input-row">
                        <input type="text" id="fbChatInput" class="fb-chat-input" placeholder="Type a message to team..." maxlength="500" autocomplete="off">
                        <button type="button" id="fbChatSendBtn" class="fb-chat-send-btn">
                            <span>Send</span> <span>🚀</span>
                        </button>
                    </div>
                    <div class="fb-chat-footer-hint">
                        <span>Press Enter to send</span>
                        <span id="fbChatCooldownHint">⚡ Instant delivery</span>
                    </div>
                </div>
            </div>

            <!-- Minimized Docked Tab Button (Facebook style) -->
            <button type="button" id="fbChatTabBtn" class="fb-chat-tab-btn" title="Open Team Chat">
                <span class="fb-chat-tab-icon">💬</span>
                <span class="fb-chat-tab-title">Team Chat</span>
                <span class="fb-chat-online-pill">
                    <span class="fb-chat-pulse-dot"></span>
                    <span id="fbChatTabOnlineCount">1</span>
                </span>
                <span id="fbChatUnreadBadge" class="fb-chat-unread-badge">0</span>
            </button>
        `;

        document.body.appendChild(dock);

        // Event listeners
        const tabBtn = document.getElementById("fbChatTabBtn");
        const minimizeBtn = document.getElementById("fbChatMinimizeBtn");
        const closeBtn = document.getElementById("fbChatCloseBtn");
        const clearBtn = document.getElementById("fbChatClearBtn");
        const replyCancelBtn = document.getElementById("fbChatReplyCancelBtn");
        const sendBtn = document.getElementById("fbChatSendBtn");
        const input = document.getElementById("fbChatInput");
        const headerSubtitle = document.getElementById("fbChatHeaderSubtitle");
        const activePanelClose = document.getElementById("fbChatActivePanelClose");

        tabBtn?.addEventListener("click", () => toggleChatWindow(true));
        minimizeBtn?.addEventListener("click", () => toggleChatWindow(false));
        closeBtn?.addEventListener("click", () => toggleChatWindow(false));
        clearBtn?.addEventListener("click", confirmClearAllChats);
        replyCancelBtn?.addEventListener("click", cancelReply);
        sendBtn?.addEventListener("click", sendChatMessage);

        headerSubtitle?.addEventListener("click", () => toggleActivePanel());
        activePanelClose?.addEventListener("click", () => toggleActivePanel(false));

        input?.addEventListener("keydown", (e) => {
            if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                sendChatMessage();
            } else if (e.key === "Escape") {
                cancelReply();
                toggleActivePanel(false);
            }
        });

        // Show Admin Clear Chat button if user is Admin
        if ((getCurrentUser().role || "").toLowerCase() === "admin") {
            if (clearBtn) clearBtn.style.display = "inline-flex";
        }

        // Restore open/closed state
        const savedOpen = sessionStorage.getItem(STORAGE_KEY_OPEN) === "true";
        if (savedOpen) {
            toggleChatWindow(true);
        }
    }

    function toggleChatWindow(open) {
        isChatOpen = Boolean(open);
        const win = document.getElementById("fbChatWindow");
        const tabBtn = document.getElementById("fbChatTabBtn");
        const input = document.getElementById("fbChatInput");
        const badge = document.getElementById("fbChatUnreadBadge");

        if (isChatOpen) {
            if (win) win.style.display = "flex";
            if (tabBtn) tabBtn.style.display = "none";
            const clearBtn = document.getElementById("fbChatClearBtn");
            if (clearBtn) {
                clearBtn.style.display = (getCurrentUser().role || "").toLowerCase() === "admin" ? "inline-flex" : "none";
            }
            sessionStorage.setItem(STORAGE_KEY_OPEN, "true");
            unreadCount = 0;
            if (badge) {
                badge.style.display = "none";
                badge.textContent = "0";
            }
            scrollMessagesToBottom();
            setTimeout(() => input?.focus(), 150);
        } else {
            if (win) win.style.display = "none";
            if (tabBtn) tabBtn.style.display = "flex";
            toggleActivePanel(false);
            sessionStorage.setItem(STORAGE_KEY_OPEN, "false");
        }
    }

    // =====================================================
    // REPLY & MESSAGE PAYLOAD PARSING
    // =====================================================

    function cleanMessageBody(rawText) {
        if (typeof rawText !== "string") return "";
        let text = rawText;
        while (text.startsWith("__REPLY__")) {
            const splitIdx = text.indexOf("__MSG__");
            if (splitIdx !== -1) {
                text = text.substring(splitIdx + 7);
            } else {
                break;
            }
        }
        return text;
    }

    function formatMessageWithReply(text, reply) {
        if (!reply) return text;
        const cleanReplySnippet = cleanMessageBody(reply.message || "");
        const meta = {
            id: reply.id,
            user: reply.user_name,
            text: cleanReplySnippet.slice(0, 140)
        };
        const cleanText = cleanMessageBody(text);
        return `__REPLY__${JSON.stringify(meta)}__MSG__${cleanText}`;
    }

    function parseMessagePayload(rawText, existingReplyTo) {
        let extractedReply = existingReplyTo || null;
        let cleanText = typeof rawText === "string" ? rawText : "";

        if (typeof rawText === "string" && rawText.startsWith("__REPLY__")) {
            const splitIdx = rawText.indexOf("__MSG__");
            if (splitIdx !== -1) {
                try {
                    const meta = JSON.parse(rawText.substring(9, splitIdx));
                    if (!extractedReply) {
                        extractedReply = {
                            id: meta.id,
                            user_name: meta.user || "Staff",
                            message: cleanMessageBody(meta.text || "")
                        };
                    }
                } catch (e) {}
                cleanText = rawText.substring(splitIdx + 7);
            }
        }

        // Guarantee all nested or repeated protocol tags are completely stripped
        cleanText = cleanMessageBody(cleanText);

        if (extractedReply && extractedReply.message) {
            extractedReply = {
                ...extractedReply,
                message: cleanMessageBody(extractedReply.message)
            };
        }

        return {
            text: cleanText,
            reply_to: extractedReply
        };
    }

    function setReplyTarget(msgId) {
        const target = messagesList.find(m => String(m.id) === String(msgId));
        if (!target) return;

        const parsed = parseMessagePayload(target.message, target.reply_to);
        const cleanSnippet = parsed.text.length > 80 ? parsed.text.substring(0, 80) + "..." : parsed.text;

        activeReplyTarget = {
            id: target.id,
            user_name: target.user_name,
            message: cleanSnippet
        };

        const banner = document.getElementById("fbChatReplyBanner");
        const userEl = document.getElementById("fbChatReplyBannerUser");
        const snippetEl = document.getElementById("fbChatReplyBannerSnippet");
        const input = document.getElementById("fbChatInput");

        if (userEl) userEl.textContent = `Replying to ${target.user_name}`;
        if (snippetEl) snippetEl.textContent = `"${cleanSnippet}"`;
        if (banner) banner.style.display = "flex";

        if (input) {
            input.placeholder = `Reply to ${target.user_name}...`;
            input.focus();
        }
    }

    function cancelReply() {
        activeReplyTarget = null;
        const banner = document.getElementById("fbChatReplyBanner");
        const input = document.getElementById("fbChatInput");
        if (banner) banner.style.display = "none";
        if (input) input.placeholder = "Type a message to team...";
    }

    // =====================================================
    // REACTION HELPERS & CONTROLLERS
    // =====================================================

    function hasUserReactedEmoji(reactions, emoji) {
        if (!reactions || typeof reactions !== "object") return false;
        const users = reactions[emoji];
        if (!Array.isArray(users)) return false;
        return users.some(u => isMe(u));
    }

    function renderReactionsHtml(reactions, msgId, outgoing) {
        if (!reactions || typeof reactions !== "object") return "";
        const activeEntries = Object.entries(reactions).filter(([_, users]) => Array.isArray(users) && users.length > 0);
        if (activeEntries.length === 0) return "";

        const pillsHtml = activeEntries.map(([emoji, users]) => {
            const userReacted = users.some(u => isMe(u));
            const userNames = users.join(", ");
            const tooltip = `${userNames} reacted with ${emoji}`;
            return `
                <button type="button" class="fb-chat-reaction-pill ${userReacted ? 'is-me' : ''}" title="${esc(tooltip)}" onclick="window.onSelectChatMessageReaction('${esc(String(msgId))}', '${esc(emoji)}', event)">
                    <span class="fb-chat-reaction-symbol">${emoji}</span>
                    <span class="fb-chat-reaction-count">${users.length}</span>
                </button>
            `;
        }).join("");

        return `<div class="fb-chat-reactions-wrap ${outgoing ? 'outgoing' : 'incoming'}">${pillsHtml}</div>`;
    }

    function renderReactionsOnly(msgId, reactions) {
        const row = document.querySelector(`.fb-chat-row[data-id="${msgId}"]`);
        if (!row) return;
        const bubble = row.querySelector(".fb-chat-bubble");
        if (!bubble) return;

        const isOutgoing = row.classList.contains("outgoing");
        let wrap = bubble.querySelector(".fb-chat-reactions-wrap");
        const reactionsHtml = renderReactionsHtml(reactions, msgId, isOutgoing);

        if (wrap) {
            if (reactionsHtml) {
                wrap.outerHTML = reactionsHtml;
                bubble.classList.add("has-reactions");
            } else {
                wrap.remove();
                bubble.classList.remove("has-reactions");
            }
        } else if (reactionsHtml) {
            bubble.insertAdjacentHTML("beforeend", reactionsHtml);
            bubble.classList.add("has-reactions");
        }

        const palette = row.querySelector(".fb-chat-reaction-palette");
        if (palette) {
            palette.querySelectorAll(".fb-chat-palette-btn").forEach(btn => {
                const em = btn.getAttribute("data-emoji");
                if (hasUserReactedEmoji(reactions, em)) {
                    btn.classList.add("is-reacted");
                } else {
                    btn.classList.remove("is-reacted");
                }
            });
        }
    }

    async function toggleMessageReaction(msgId, targetEmoji) {
        const msg = messagesList.find(m => String(m.id) === String(msgId));
        if (!msg) return;

        if (!msg.reactions || typeof msg.reactions !== "object") {
            msg.reactions = {};
        }

        const me = getCurrentUser().name;
        let alreadyReactedWithThis = false;

        // Facebook Messenger single active reaction behavior:
        // Clicking same emoji toggles it off; clicking a different emoji switches the reaction
        Object.keys(msg.reactions).forEach(emojiKey => {
            if (Array.isArray(msg.reactions[emojiKey])) {
                if (emojiKey === targetEmoji && msg.reactions[emojiKey].some(u => isMe(u))) {
                    alreadyReactedWithThis = true;
                }
                msg.reactions[emojiKey] = msg.reactions[emojiKey].filter(u => !isMe(u));
                if (msg.reactions[emojiKey].length === 0) {
                    delete msg.reactions[emojiKey];
                }
            }
        });

        if (!alreadyReactedWithThis) {
            if (!Array.isArray(msg.reactions[targetEmoji])) {
                msg.reactions[targetEmoji] = [];
            }
            msg.reactions[targetEmoji].push(me);
        }

        // 1. Update in local storage
        saveToLocalStorage(messagesList);

        // 2. Render locally immediately
        renderReactionsOnly(msgId, msg.reactions);

        // 3. Broadcast live over Realtime channel
        if (chatChannel && typeof chatChannel.send === "function") {
            try {
                chatChannel.send({
                    type: "broadcast",
                    event: "message_reaction",
                    payload: {
                        id: msgId,
                        reactions: msg.reactions,
                        user_name: me,
                        emoji: targetEmoji
                    }
                });
            } catch (bErr) {
                console.warn("Reaction broadcast error:", bErr);
            }
        }

        // 4. Persist to Supabase chat_messages table
        if (typeof sb !== "undefined" && sb.from && !String(msgId).startsWith("local_")) {
            try {
                await sb.from("chat_messages").update({ reactions: msg.reactions }).eq("id", msgId);
            } catch (dbErr) {
                console.warn("Notice updating reactions in database:", dbErr);
            }
        }
    }

    function toggleReactionPalette(msgId, event) {
        if (event) {
            event.stopPropagation();
            event.preventDefault();
        }
        const palette = document.getElementById(`fbReactionPalette_${msgId}`);
        if (!palette) return;
        const isOpen = palette.classList.contains("show");
        document.querySelectorAll(".fb-chat-reaction-palette.show").forEach(p => p.classList.remove("show"));
        if (!isOpen) {
            palette.classList.add("show");
        }
    }

    function onSelectChatMessageReaction(msgId, emoji, event) {
        if (event) {
            event.stopPropagation();
            event.preventDefault();
        }
        document.querySelectorAll(".fb-chat-reaction-palette.show").forEach(p => p.classList.remove("show"));
        toggleMessageReaction(msgId, emoji);
    }

    // =====================================================
    // MESSAGE RENDERING
    // =====================================================

    function renderMessages() {
        const container = document.getElementById("fbChatMessages");
        if (!container) return;

        if (messagesList.length === 0) {
            container.innerHTML = `
                <div class="fb-chat-empty-state">
                    <div style="font-size:32px;margin-bottom:6px;">💬</div>
                    <strong style="display:block;color:#334155;margin-bottom:4px;">No messages yet</strong>
                    <span>Send a message to chat with all online & offline team members.</span>
                </div>
            `;
            return;
        }

        let html = "";
        let lastDateStr = "";

        messagesList.forEach((m) => {
            const timeStr = formatTime(m.created_at);
            const dateStr = formatDate(m.created_at);

            if (dateStr && dateStr !== lastDateStr) {
                html += `<div class="fb-chat-date-divider">${esc(dateStr)}</div>`;
                lastDateStr = dateStr;
            }

            const outgoing = isMe(m.user_name);
            const meRole = (getCurrentUser().role || "").toLowerCase();
            const isAdmin = meRole === "admin";
            const canUnsend = outgoing || isAdmin;
            const roleBadgeClass = (m.user_role || "").toLowerCase() === "admin" ? "admin" : "";

            // Parse message text & reply target cleanly
            const parsed = parseMessagePayload(m.message, m.reply_to);
            const displayBody = parsed.text;

            // Quoted reply HTML if message was replying to someone
            let replyQuoteHtml = "";
            if (parsed.reply_to && parsed.reply_to.user_name) {
                replyQuoteHtml = `
                    <div class="fb-chat-quoted-reply" title="In reply to ${esc(parsed.reply_to.user_name)}">
                        <div class="fb-chat-quoted-author">↩️ ${esc(parsed.reply_to.user_name)}</div>
                        <div class="fb-chat-quoted-text">${esc(cleanMessageBody(parsed.reply_to.message))}</div>
                    </div>
                `;
            }

            // Action toolbar (Reaction 😊 + Reply ↩️ + Unsend 🗑️)
            const actionsHtml = `
                <div class="fb-chat-actions">
                    <div class="fb-chat-react-wrap">
                        <button type="button" class="fb-chat-action-btn fb-chat-react-trigger" title="React with emoji" onclick="window.toggleReactionPalette('${esc(String(m.id))}', event)">
                            😊
                        </button>
                        <div class="fb-chat-reaction-palette" id="fbReactionPalette_${esc(String(m.id))}">
                            ${AVAILABLE_REACTIONS.map(r => `
                                <button type="button" class="fb-chat-palette-btn ${hasUserReactedEmoji(m.reactions, r.emoji) ? 'is-reacted' : ''}" data-emoji="${esc(r.emoji)}" title="${esc(r.label)}" onclick="window.onSelectChatMessageReaction('${esc(String(m.id))}', '${esc(r.emoji)}', event)">
                                    <span class="fb-chat-palette-emoji">${r.emoji}</span>
                                    <span class="fb-chat-palette-label">${esc(r.label)}</span>
                                </button>
                            `).join("")}
                        </div>
                    </div>
                    <button type="button" class="fb-chat-action-btn" title="Reply to this message" onclick="window.replyToChatMessage('${esc(String(m.id))}')">
                        ↩️
                    </button>
                    ${canUnsend ? `
                        <button type="button" class="fb-chat-action-btn unsend" title="Unsend message" onclick="window.unsendChatMessage('${esc(String(m.id))}')">
                            🗑️
                        </button>
                    ` : ""}
                </div>
            `;

            const hasReactions = m.reactions && typeof m.reactions === "object" && Object.values(m.reactions).some(u => Array.isArray(u) && u.length > 0);
            const reactionsHtml = renderReactionsHtml(m.reactions, m.id, outgoing);

            if (outgoing) {
                html += `
                    <div class="fb-chat-row outgoing" data-id="${esc(String(m.id))}">
                        ${actionsHtml}
                        <div class="fb-chat-body">
                            <div class="fb-chat-bubble ${hasReactions ? 'has-reactions' : ''}">
                                ${replyQuoteHtml}
                                <div class="fb-chat-text">${esc(displayBody)}</div>
                                ${reactionsHtml}
                            </div>
                            <span class="fb-chat-time">${esc(timeStr)}</span>
                        </div>
                        <div class="fb-chat-avatar outgoing" title="You (${esc(m.user_role || "Staff")})">
                            ${renderAvatarHtml(m.user_avatar || getCurrentUser().avatar, m.user_name || getCurrentUser().name)}
                        </div>
                    </div>
                `;
            } else {
                html += `
                    <div class="fb-chat-row incoming" data-id="${esc(String(m.id))}">
                        <div class="fb-chat-avatar ${roleBadgeClass}" title="${esc(m.user_name)} (${esc(m.user_role || "Staff")})">
                            ${renderAvatarHtml(m.user_avatar, m.user_name)}
                        </div>
                        <div class="fb-chat-body">
                            <div class="fb-chat-meta">
                                <strong>${esc(m.user_name)}</strong>
                                <span class="fb-chat-role-tag ${roleBadgeClass}">${esc(m.user_role || "Staff")}</span>
                            </div>
                            <div class="fb-chat-bubble ${hasReactions ? 'has-reactions' : ''}">
                                ${replyQuoteHtml}
                                <div class="fb-chat-text">${esc(displayBody)}</div>
                                ${reactionsHtml}
                            </div>
                            <span class="fb-chat-time">${esc(timeStr)}</span>
                        </div>
                        ${actionsHtml}
                    </div>
                `;
            }
        });

        container.innerHTML = html;
        scrollMessagesToBottom();
    }

    function scrollMessagesToBottom() {
        const container = document.getElementById("fbChatMessages");
        if (container) {
            container.scrollTop = container.scrollHeight;
        }
    }

    function notifyIncomingMessage(msg) {
        if (!isChatOpen) {
            unreadCount++;
            const badge = document.getElementById("fbChatUnreadBadge");
            if (badge) {
                badge.style.display = "inline-block";
                badge.textContent = unreadCount > 99 ? "99+" : unreadCount.toString();
            }
        }
    }

    // =====================================================
    // STORAGE & SYNC (PERSISTENCE)
    // =====================================================

    function saveToLocalStorage(list) {
        try {
            const safeList = Array.isArray(list) ? list.slice(-100) : [];
            localStorage.setItem(STORAGE_KEY_HISTORY, JSON.stringify(safeList));
        } catch (e) {
            console.warn("Unable to save chat to localStorage:", e);
        }
    }

    function loadFromLocalStorage() {
        try {
            const raw = localStorage.getItem(STORAGE_KEY_HISTORY);
            const clearedTime = getChatClearedTimestamp();
            if (raw) {
                const parsed = JSON.parse(raw);
                if (Array.isArray(parsed)) {
                    return parsed.filter(m => {
                        if (!m || !m.message) return false;
                        if (typeof m.message === "string" && (m.message.startsWith("__CHAT_CLEARED__") || m.message === "__MESSAGE_UNSENT__")) return false;
                        if (m.user_role === "SYSTEM" || m.user_name === "SYSTEM_ACTION") return false;
                        if (clearedTime > 0) {
                            const msgTime = new Date(m.created_at).getTime();
                            if (!isNaN(msgTime) && msgTime <= clearedTime) return false;
                        }
                        return true;
                    });
                }
            }
        } catch (e) {
            console.warn("Unable to parse cached chat:", e);
        }
        return [];
    }

    async function loadChatHistory() {
        // First load cached messages instantly
        const cached = loadFromLocalStorage();
        if (cached.length > 0) {
            messagesList = cached;
            renderMessages();
        } else {
            messagesList = [];
            renderMessages();
        }

        // Then fetch latest from Supabase chat_messages table
        if (typeof sb === "undefined" || !sb.from) return;

        try {
            const { data, error } = await sb
                .from("chat_messages")
                .select("*")
                .order("created_at", { ascending: false })
                .limit(100);

            if (!error && Array.isArray(data)) {
                // Check if any clear markers exist in the fetched records
                data.forEach(m => {
                    if (m && typeof m.message === "string" && m.message.startsWith("__CHAT_CLEARED__:")) {
                        const markerIso = m.message.replace("__CHAT_CLEARED__:", "").trim();
                        setChatClearedTimestamp(markerIso || m.created_at);
                    }
                });

                const clearedTime = getChatClearedTimestamp();

                // Filter out clear markers, unsent messages, and anything created before or at clearedTime
                const validMessages = data.filter(m => {
                    if (!m || !m.message) return false;
                    if (typeof m.message === "string" && (m.message.startsWith("__CHAT_CLEARED__") || m.message === "__MESSAGE_UNSENT__")) return false;
                    if (m.user_role === "SYSTEM" || m.user_name === "SYSTEM_ACTION") return false;
                    if (clearedTime > 0) {
                        const msgTime = new Date(m.created_at).getTime();
                        if (!isNaN(msgTime) && msgTime <= clearedTime) return false;
                    }
                    return true;
                });

                // Reverse to chronological order (oldest first)
                const fetched = validMessages.slice().reverse();
                messagesList = fetched;
                saveToLocalStorage(fetched);
                renderMessages();
            } else if (error) {
                console.warn("chat_messages note:", error?.message);
            }
        } catch (err) {
            console.warn("Error fetching chat messages:", err);
        }
    }

    // =====================================================
    // SEND MESSAGE
    // =====================================================

    async function sendChatMessage() {
        const input = document.getElementById("fbChatInput");
        if (!input) return;

        const text = n(input.value);
        if (!text) {
            input.focus();
            return;
        }

        const user = getCurrentUser();
        const nowIso = new Date().toISOString();
        const replyInfo = activeReplyTarget;
        const payloadText = formatMessageWithReply(text, replyInfo);

        const newMsg = {
            id: "local_" + Date.now() + "_" + Math.random().toString(36).substring(2, 7),
            user_name: user.name,
            user_role: user.role,
            user_avatar: user.avatar,
            message: payloadText,
            reply_to: replyInfo ? {
                id: replyInfo.id,
                user_name: replyInfo.user_name,
                message: replyInfo.message
            } : null,
            created_at: nowIso
        };

        if (user.avatar) {
            cacheUserAvatar(user.name, user.avatar);
            cacheUserAvatar(user.username, user.avatar);
        }

        // Clear input and cancel reply state immediately
        input.value = "";
        cancelReply();

        // Optimistically add to UI & cache
        messagesList.push(newMsg);
        saveToLocalStorage(messagesList);
        renderMessages();

        // 1. Broadcast live via Supabase Realtime channel
        if (chatChannel && typeof chatChannel.send === "function") {
            try {
                chatChannel.send({
                    type: "broadcast",
                    event: "new_message",
                    payload: newMsg
                });
            } catch (bErr) {
                console.warn("Chat broadcast error:", bErr);
            }
        }

        // 2. Persist to Supabase chat_messages table (for offline readers)
        if (typeof sb !== "undefined" && sb.from) {
            try {
                const insertRow = {
                    user_name: user.name,
                    user_role: user.role,
                    message: payloadText,
                    created_at: nowIso
                };

                const { data, error } = await sb
                    .from("chat_messages")
                    .insert([insertRow])
                    .select("id, created_at")
                    .single();

                if (!error && data) {
                    newMsg.id = data.id;
                    if (data.created_at) newMsg.created_at = data.created_at;
                    saveToLocalStorage(messagesList);
                }
            } catch (insErr) {
                console.warn("Notice persisting chat message:", insErr?.message || insErr);
            }
        }
    }

    // =====================================================
    // UNSEND MESSAGE & CLEAR CHAT
    // =====================================================

    async function unsendChatMessage(msgId) {
        const msg = messagesList.find(m => String(m.id) === String(msgId));
        if (!msg) return;

        const isMine = isMe(msg.user_name);
        const isAdmin = (getCurrentUser().role || "").toLowerCase() === "admin";

        if (!isMine && !isAdmin) {
            alert("You can only unsend your own messages.");
            return;
        }

        const confirmText = isMine 
            ? "Unsend this message for everyone?" 
            : `Unsend message from ${msg.user_name} for everyone?`;

        if (!confirm(confirmText)) {
            return;
        }

        // 1. Remove from local list & cache immediately
        messagesList = messagesList.filter(m => String(m.id) !== String(msgId));
        saveToLocalStorage(messagesList);

        if (activeReplyTarget && String(activeReplyTarget.id) === String(msgId)) {
            cancelReply();
        }

        renderMessages();

        // 2. Broadcast unsend event over Realtime
        if (chatChannel && typeof chatChannel.send === "function") {
            try {
                chatChannel.send({
                    type: "broadcast",
                    event: "unsend_message",
                    payload: { id: msgId }
                });
            } catch (err) {
                console.warn("Unsend broadcast error:", err);
            }
        }

        // 3. Delete from Supabase chat_messages table (with fallback overwrite if RLS prevents delete)
        if (typeof sb !== "undefined" && sb.from) {
            try {
                if (!String(msgId).startsWith("local_")) {
                    const { error: delErr } = await sb.from("chat_messages").delete().eq("id", msgId);
                    if (delErr) {
                        // Fallback: overwrite message text if RLS blocks hard DELETE
                        await sb.from("chat_messages").update({ message: "__MESSAGE_UNSENT__" }).eq("id", msgId);
                    }
                } else {
                    const { error: delErr2 } = await sb.from("chat_messages").delete()
                        .eq("user_name", msg.user_name)
                        .eq("created_at", msg.created_at);
                    if (delErr2) {
                        await sb.from("chat_messages").update({ message: "__MESSAGE_UNSENT__" })
                            .eq("user_name", msg.user_name)
                            .eq("created_at", msg.created_at);
                    }
                }
            } catch (err) {
                try {
                    await sb.from("chat_messages").update({ message: "__MESSAGE_UNSENT__" }).eq("id", msgId);
                } catch (e2) {}
            }
        }
    }

    async function confirmClearAllChats() {
        const role = (getCurrentUser().role || "").toLowerCase();
        if (role !== "admin") {
            alert("Only Administrators can clear team chat history.");
            return;
        }

        if (!confirm("⚠️ Admin Action: Clear all team chat history?\n\nAre you sure you want to permanently delete all messages for everyone? This action cannot be undone.")) {
            return;
        }

        const me = getCurrentUser();
        const nowIso = new Date().toISOString();

        // 1. Immediately stamp cleared timestamp and wipe local state
        setChatClearedTimestamp(nowIso);
        messagesList = [];
        saveToLocalStorage(messagesList);
        cancelReply();
        renderMessages();

        // 2. Broadcast clear event over Realtime channel so all active clients clear immediately
        if (chatChannel && typeof chatChannel.send === "function") {
            try {
                chatChannel.send({
                    type: "broadcast",
                    event: "clear_chat",
                    payload: { 
                        cleared_by: me.name,
                        cleared_at: nowIso
                    }
                });
            } catch (err) {
                console.warn("Clear chat broadcast error:", err);
            }
        }

        // 3. Database synchronization & deletion strategies
        if (typeof sb !== "undefined" && sb.from) {
            try {
                // Step A: Insert persistent marker into chat_messages
                // This guarantees that all clients and subsequent page reloads honor the clear cutoff,
                // even if Postgres Row-Level Security blocks DELETE requests for anon clients.
                try {
                    await sb.from("chat_messages").insert([{
                        user_name: "SYSTEM_ACTION",
                        user_role: "SYSTEM",
                        message: "__CHAT_CLEARED__:" + nowIso,
                        created_at: nowIso
                    }]);
                } catch (markerErr) {
                    console.warn("Clear marker insert warning:", markerErr);
                }

                // Step B: Strategy 1 - Query all IDs and batch delete them
                try {
                    const { data: rows } = await sb.from("chat_messages").select("id");
                    if (rows && rows.length > 0) {
                        const ids = rows.map(r => r.id).filter(id => id !== undefined && id !== null);
                        if (ids.length > 0) {
                            for (let i = 0; i < ids.length; i += 50) {
                                const chunk = ids.slice(i, i + 50);
                                await sb.from("chat_messages").delete().in("id", chunk);
                            }
                        }
                    }
                } catch (delErr1) {
                    console.warn("Batch ID delete warning:", delErr1);
                }

                // Step C: Strategy 2 - Direct delete by created_at range
                try {
                    await sb.from("chat_messages").delete().lte("created_at", nowIso);
                } catch (delErr2) {}

                // Step D: Strategy 3 - Direct delete with neq filter
                try {
                    await sb.from("chat_messages").delete().neq("user_name", "__SYSTEM_NEVER__");
                } catch (delErr3) {}

                // Step E: Strategy 4 - Fallback overwrite if RLS allows UPDATE but blocks DELETE
                try {
                    await sb.from("chat_messages")
                        .update({ message: "__MESSAGE_UNSENT__" })
                        .lte("created_at", nowIso);
                } catch (updErr) {}

            } catch (dbErr) {
                console.warn("Clear chat database error:", dbErr);
            }
        }
    }

    // =====================================================
    // REALTIME & PRESENCE CONNECTION
    // =====================================================

    function initRealtimeChat() {
        if (typeof sb === "undefined" || !sb.channel) return;

        try {
            // Dedicated Broadcast channel for chat
            chatChannel = sb.channel("sheeshables-chat-room");
            chatChannel
                .on("broadcast", { event: "new_message" }, ({ payload }) => {
                    if (!payload) return;
                    if (typeof payload.message === "string" && (payload.message.startsWith("__CHAT_CLEARED__") || payload.message === "__MESSAGE_UNSENT__")) {
                        return;
                    }
                    if (payload.user_role === "SYSTEM" || payload.user_name === "SYSTEM_ACTION") {
                        return;
                    }
                    const clearedTime = getChatClearedTimestamp();
                    if (clearedTime > 0) {
                        const msgTime = new Date(payload.created_at).getTime();
                        if (!isNaN(msgTime) && msgTime <= clearedTime) return;
                    }

                    if (isMe(payload.user_name)) return;
                    if (payload.user_avatar) {
                        cacheUserAvatar(payload.user_name, payload.user_avatar);
                    }
                    // Check if already in list
                    const exists = messagesList.some(m => String(m.id) === String(payload.id) && m.created_at === payload.created_at);
                    if (!exists) {
                        messagesList.push(payload);
                        saveToLocalStorage(messagesList);
                        renderMessages();
                        notifyIncomingMessage(payload);
                    }
                })
                .on("broadcast", { event: "unsend_message" }, ({ payload }) => {
                    if (!payload || !payload.id) return;
                    messagesList = messagesList.filter(m => String(m.id) !== String(payload.id));
                    if (activeReplyTarget && String(activeReplyTarget.id) === String(payload.id)) {
                        cancelReply();
                    }
                    saveToLocalStorage(messagesList);
                    renderMessages();
                })
                .on("broadcast", { event: "clear_chat" }, ({ payload }) => {
                    const clearIso = payload?.cleared_at || new Date().toISOString();
                    setChatClearedTimestamp(clearIso);
                    messagesList = [];
                    saveToLocalStorage(messagesList);
                    cancelReply();
                    renderMessages();
                })
                .on("broadcast", { event: "message_reaction" }, ({ payload }) => {
                    if (!payload || !payload.id) return;
                    const target = messagesList.find(m => String(m.id) === String(payload.id));
                    if (target) {
                        target.reactions = payload.reactions || {};
                        saveToLocalStorage(messagesList);
                        renderReactionsOnly(payload.id, target.reactions);
                    }
                })
                .subscribe();

            // Presence Listener to track online members
            const myUser = getCurrentUser().name;
            presenceChannel = sb.channel("sheeshables-chat-presence", {
                config: { presence: { key: myUser.toLowerCase().replace(/\s+/g, "_") } }
            });

            presenceChannel
                .on("presence", { event: "sync" }, () => {
                    try {
                        const state = presenceChannel.presenceState();
                        onlineUsersMap.clear();
                        Object.keys(state).forEach(k => {
                            const entries = state[k];
                            if (entries && entries.length > 0) {
                                const entry = entries[0];
                                onlineUsersMap.set(k, entry);
                                if (entry.avatar) {
                                    cacheUserAvatar(entry.user, entry.avatar);
                                    if (entry.username) cacheUserAvatar(entry.username, entry.avatar);
                                }
                            }
                        });
                        updateOnlineUI();
                    } catch (e) {
                        console.warn("Presence sync error:", e);
                    }
                })
                .subscribe((status) => {
                    if (status === "SUBSCRIBED") {
                        try {
                            const u = getCurrentUser();
                            presenceChannel.track({
                                user: u.name,
                                username: u.username,
                                role: u.role,
                                avatar: u.avatar,
                                online_at: new Date().toISOString()
                            });
                        } catch (e) {}
                    }
                });

        } catch (err) {
            console.warn("Realtime chat init warning:", err);
        }
    }

    function updateOnlineUI() {
        const count = Math.max(1, onlineUsersMap.size);
        const tabCountEl = document.getElementById("fbChatTabOnlineCount");
        const headerTextEl = document.getElementById("fbChatHeaderOnlineText");

        if (tabCountEl) tabCountEl.textContent = count.toString();
        if (headerTextEl) headerTextEl.textContent = `${count} Online`;

        // Keep active members panel synced if open
        const panel = document.getElementById("fbChatActivePanel");
        if (panel && panel.style.display !== "none") {
            renderActiveMembersPanel();
        }
    }

    // =====================================================
    // ACTIVE MEMBERS PANEL
    // =====================================================

    function renderActiveMembersPanel() {
        const listEl = document.getElementById("fbChatActivePanelList");
        const countEl = document.getElementById("fbChatActivePanelCount");
        if (!listEl) return;

        const rawList = Array.from(onlineUsersMap.values());
        if (rawList.length === 0) {
            const me = getCurrentUser();
            rawList.push({
                user: me.name,
                username: me.username,
                role: me.role,
                avatar: me.avatar
            });
        }

        // De-duplicate by username or user name
        const seen = new Set();
        const uniqueList = [];
        rawList.forEach(u => {
            const key = (u.username || u.user || "").toLowerCase();
            if (!seen.has(key)) {
                seen.add(key);
                uniqueList.push(u);
            }
        });

        if (countEl) countEl.textContent = uniqueList.length.toString();

        listEl.innerHTML = uniqueList.map(u => {
            const isCurrent = isMe(u.user);
            const av = u.avatar || getCachedAvatar(u.user);
            const avHtml = renderAvatarHtml(av, u.user);
            const role = u.role || "Staff";
            const roleClass = role.toLowerCase() === "admin" ? "admin" : "";

            return `
                <div class="fb-chat-active-card ${isCurrent ? 'is-me' : ''}">
                    <div class="fb-chat-active-avatar-wrap">
                        ${avHtml}
                        <span class="fb-chat-active-status-dot" title="Online now"></span>
                    </div>
                    <div class="fb-chat-active-details">
                        <div class="fb-chat-active-name-row">
                            <strong class="fb-chat-active-name">${esc(u.user)}</strong>
                            ${isCurrent ? '<span class="fb-chat-active-me-pill">You</span>' : ''}
                        </div>
                        <div class="fb-chat-active-meta-row">
                            <span class="fb-chat-role-tag ${roleClass}">${esc(role)}</span>
                            <span class="fb-chat-active-live-label">● Active now</span>
                        </div>
                    </div>
                </div>
            `;
        }).join("");
    }

    function toggleActivePanel(forceState) {
        const panel = document.getElementById("fbChatActivePanel");
        if (!panel) return;

        const shouldOpen = typeof forceState === "boolean" ? forceState : panel.style.display === "none";
        if (shouldOpen) {
            renderActiveMembersPanel();
            panel.style.display = "flex";
        } else {
            panel.style.display = "none";
        }
    }

    async function syncTeamAvatarsFromDb() {
        if (typeof sb === "undefined" || !sb.from) return;
        try {
            const { data, error } = await sb.from("users").select("*");
            if (!error && Array.isArray(data)) {
                data.forEach(u => {
                    if (u.avatar) {
                        if (u.username) cacheUserAvatar(u.username, u.avatar);
                        if (u.fullname) cacheUserAvatar(u.fullname, u.avatar);
                    }
                });
                renderMessages();
            }
        } catch (e) {}
    }

    // =====================================================
    // INITIALIZATION
    // =====================================================

    function init() {
        injectChatUI();
        loadChatHistory();
        initRealtimeChat();
        syncTeamAvatarsFromDb();

        // Listen for live avatar updates from Dashboard profile card
        window.addEventListener("sheeshables_avatar_updated", (e) => {
            const newAvatar = e?.detail?.avatar || "";
            const me = getCurrentUser();
            cacheUserAvatar(me.name, newAvatar);
            cacheUserAvatar(me.username, newAvatar);
            renderMessages();
            if (presenceChannel && typeof presenceChannel.track === "function") {
                try {
                    presenceChannel.track({
                        user: me.name,
                        username: me.username,
                        role: me.role,
                        avatar: newAvatar,
                        online_at: new Date().toISOString()
                    });
                } catch (err) {}
            }
        });

        // Clear any leftover cooldown from previous sessions to ensure zero delay
        sessionStorage.removeItem(STORAGE_KEY_COOLDOWN);

        // Auto-reconnect when restored from browser Back-Forward Cache (bfcache)
        window.addEventListener("pageshow", (e) => {
            if (e.persisted) {
                console.log("Restoring connection from bfcache...");
                try {
                    initRealtimeChat();
                    loadChatHistory();
                } catch (err) {}
            }
        });
    }

    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", init);
    } else {
        init();
    }

    // Close reaction palette when clicking outside
    document.addEventListener("click", (e) => {
        if (!e.target.closest(".fb-chat-react-wrap")) {
            document.querySelectorAll(".fb-chat-reaction-palette.show").forEach(p => p.classList.remove("show"));
        }
    });

    // Expose helpers globally
    window.toggleTeamChat = toggleChatWindow;
    window.sendTeamChatMessage = sendChatMessage;
    window.replyToChatMessage = setReplyTarget;
    window.unsendChatMessage = unsendChatMessage;
    window.clearAllTeamChats = confirmClearAllChats;
    window.toggleActiveMembersPanel = toggleActivePanel;
    window.toggleReactionPalette = toggleReactionPalette;
    window.onSelectChatMessageReaction = onSelectChatMessageReaction;
    window.reactToChatMessage = toggleMessageReaction;

})();

