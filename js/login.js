/* =========================================================
   SHEESHABLES WMS — AUTHENTICATION LOGIC (LOGIN & SIGN UP)
   ========================================================= */

const $ = id => document.getElementById(id);
const n = v => String(v ?? "").trim();

/* =========================================================
   TAB SWITCHER (SIGN IN <-> SIGN UP <-> FORGOT PASSWORD)
========================================================= */
function switchAuthMode(mode) {
    const loginForm = $("loginForm");
    const registerForm = $("registerForm");
    const forgotForm = $("forgotForm");
    const tabLogin = $("tabLoginBtn");
    const tabRegister = $("tabRegisterBtn");
    const loginAlert = $("loginAlert");
    const regAlert = $("regAlert");
    const forgotAlert = $("forgotAlert");

    // Clear alert boxes
    if (loginAlert) { loginAlert.className = "auth-alert"; loginAlert.textContent = ""; }
    if (regAlert) { regAlert.className = "auth-alert"; regAlert.textContent = ""; }
    if (forgotAlert) { forgotAlert.className = "auth-alert"; forgotAlert.textContent = ""; }

    if (mode === "register") {
        if (loginForm) loginForm.style.display = "none";
        if (registerForm) registerForm.style.display = "flex";
        if (forgotForm) forgotForm.style.display = "none";
        tabLogin?.classList.remove("active");
        tabRegister?.classList.add("active");
        setTimeout(() => $("regFullname")?.focus(), 100);
    } else if (mode === "forgot") {
        if (loginForm) loginForm.style.display = "none";
        if (registerForm) registerForm.style.display = "none";
        if (forgotForm) forgotForm.style.display = "flex";
        tabLogin?.classList.remove("active");
        tabRegister?.classList.remove("active");

        // Pre-fill username from login form if already typed
        const enteredUsername = n($("username")?.value);
        if (enteredUsername && $("forgotUsername")) {
            $("forgotUsername").value = enteredUsername;
            setTimeout(() => $("forgotFullname")?.focus(), 100);
        } else {
            setTimeout(() => $("forgotUsername")?.focus(), 100);
        }
    } else {
        if (loginForm) loginForm.style.display = "flex";
        if (registerForm) registerForm.style.display = "none";
        if (forgotForm) forgotForm.style.display = "none";
        tabLogin?.classList.add("active");
        tabRegister?.classList.remove("active");
        setTimeout(() => $("username")?.focus(), 100);
    }
}

/* =========================================================
   ALERT HELPERS
========================================================= */
function showLoginAlert(message, type = "error") {
    const alertBox = $("loginAlert");
    if (!alertBox) return;
    alertBox.textContent = message;
    alertBox.className = `auth-alert show ${type}`;
}

function showRegisterAlert(message, type = "error") {
    const alertBox = $("regAlert");
    if (!alertBox) return;
    alertBox.textContent = message;
    alertBox.className = `auth-alert show ${type}`;
}

function showForgotAlert(message, type = "error") {
    const alertBox = $("forgotAlert");
    if (!alertBox) return;
    alertBox.textContent = message;
    alertBox.className = `auth-alert show ${type}`;
}

/* =========================================================
   LOGIN
========================================================= */
async function login() {
    const usernameInput = $("username");
    const passwordInput = $("password");
    const loginBtn = $("loginBtn");

    const username = n(usernameInput?.value);
    const password = n(passwordInput?.value);

    if (!username || !password) {
        showLoginAlert("Please enter both username and password.", "error");
        return;
    }

    if (loginBtn) {
        loginBtn.disabled = true;
        loginBtn.innerHTML = `<span>⏳</span> Authenticating...`;
    }

    try {
        // Query user record
        const { data: user, error } = await sb
            .from("users")
            .select("*")
            .eq("username", username)
            .eq("password", password)
            .maybeSingle();

        if (error) {
            console.error("Login query error:", error);
            showLoginAlert("Unable to connect to database. Please try again.", "error");
            return;
        }

        if (!user) {
            showLoginAlert("❌ Invalid username or password. Please try again.", "error");
            return;
        }

        // Check Admin Approval & Active State
        const isApproved = user.active === true;
        const role = n(user.role);
        const isPendingRole = role.toLowerCase() === "pending" || !role;

        if (!isApproved || isPendingRole) {
            showLoginAlert(
                "⏳ Account Pending Admin Approval\n\nYour registration has been submitted and is waiting for Administrator approval and role assignment. Please contact your system Administrator.",
                "warn"
            );
            return;
        }

        // Store user session in localStorage
        localStorage.setItem("userName", user.fullname || user.username || "Staff");
        localStorage.setItem("username", user.username);
        localStorage.setItem("role", user.role || "Staff");

        showLoginAlert("✅ Login successful! Redirecting...", "success");

        setTimeout(() => {
            if (role.toLowerCase() === "admin") {
                window.location.href = "admin-dashboard.html";
            } else {
                window.location.href = "dashboard.html";
            }
        }, 350);

    } catch (err) {
        console.error("Login error:", err);
        showLoginAlert("An unexpected error occurred during login.", "error");
    } finally {
        if (loginBtn) {
            loginBtn.disabled = false;
            loginBtn.innerHTML = `<span>Sign In</span> <span>➜</span>`;
        }
    }
}

/* =========================================================
   SIGN UP / REGISTRATION
========================================================= */
async function registerUser() {
    const fullname = n($("regFullname")?.value);
    const username = n($("regUsername")?.value);
    const password = n($("regPassword")?.value);
    const confirmPassword = n($("regConfirmPassword")?.value);
    const desiredRole = n($("regDesiredRole")?.value) || "Staff";
    const regBtn = $("regSubmitBtn");

    // Form validation
    if (!fullname) {
        showRegisterAlert("Please enter your Full Name.", "error");
        $("regFullname")?.focus();
        return;
    }

    if (!username) {
        showRegisterAlert("Please enter a Username.", "error");
        $("regUsername")?.focus();
        return;
    }

    if (username.length < 3) {
        showRegisterAlert("Username must be at least 3 characters long.", "error");
        $("regUsername")?.focus();
        return;
    }

    if (/\s/.test(username)) {
        showRegisterAlert("Username cannot contain spaces.", "error");
        $("regUsername")?.focus();
        return;
    }

    if (!password) {
        showRegisterAlert("Please create a Password.", "error");
        $("regPassword")?.focus();
        return;
    }

    if (password.length < 4) {
        showRegisterAlert("Password must be at least 4 characters long.", "error");
        $("regPassword")?.focus();
        return;
    }

    if (password !== confirmPassword) {
        showRegisterAlert("Passwords do not match. Please re-enter carefully.", "error");
        $("regConfirmPassword")?.focus();
        return;
    }

    if (regBtn) {
        regBtn.disabled = true;
        regBtn.innerHTML = `<span>⏳</span> Submitting Registration...`;
    }

    try {
        // 1. Check if username is already taken
        const { data: existingUser, error: checkErr } = await sb
            .from("users")
            .select("id, username")
            .ilike("username", username)
            .maybeSingle();

        if (existingUser) {
            showRegisterAlert(`⚠️ Username "${username}" is already registered. Please choose another username.`, "error");
            $("regUsername")?.focus();
            return;
        }

        // 2. Prepare new user payload with Pending status and inactive state
        const newRecord = {
            fullname: fullname,
            username: username,
            password: password,
            role: "Pending", // Awaiting Admin approval and role assignment
            active: false    // Cannot log in until approved
        };

        // 3. Insert record into Supabase users table
        const { data: inserted, error: insertErr } = await sb
            .from("users")
            .insert([newRecord])
            .select();

        if (insertErr) {
            console.error("Registration insert error:", insertErr);
            showRegisterAlert("Failed to register account: " + insertErr.message, "error");
            return;
        }

        // 4. Success feedback
        showRegisterAlert(
            `🎉 Registration Successful!\n\nYour account has been submitted for Administrator review. Once the Admin approves your account and assigns your role, you will be able to log in.`,
            "success"
        );

        // Pre-fill username on login form and clear password
        if ($("username")) $("username").value = username;
        if ($("password")) $("password").value = "";

        // Reset register form fields
        $("regFullname").value = "";
        $("regUsername").value = "";
        $("regPassword").value = "";
        $("regConfirmPassword").value = "";

        // Switch to login tab after 2.5 seconds
        setTimeout(() => {
            switchAuthMode("login");
            showLoginAlert(
                `👋 Welcome ${fullname}! Your account is pending Admin approval.`,
                "warn"
            );
        }, 2200);

    } catch (err) {
        console.error("Registration exception:", err);
        showRegisterAlert("An unexpected error occurred during registration.", "error");
    } finally {
        if (regBtn) {
            regBtn.disabled = false;
            regBtn.innerHTML = `<span>Submit for Admin Approval</span> <span>🚀</span>`;
        }
    }
}

/* =========================================================
   FORGOT PASSWORD / ACCOUNT RECOVERY
========================================================= */
async function resetUserPassword() {
    const username = n($("forgotUsername")?.value);
    const fullname = n($("forgotFullname")?.value);
    const newPassword = n($("forgotNewPassword")?.value);
    const confirmPassword = n($("forgotConfirmPassword")?.value);
    const submitBtn = $("forgotSubmitBtn");

    if (!username) {
        showForgotAlert("Please enter your account Username.", "error");
        $("forgotUsername")?.focus();
        return;
    }

    if (!fullname) {
        showForgotAlert("Please enter your registered Full Name.", "error");
        $("forgotFullname")?.focus();
        return;
    }

    if (!newPassword) {
        showForgotAlert("Please enter your New Password.", "error");
        $("forgotNewPassword")?.focus();
        return;
    }

    if (newPassword.length < 4) {
        showForgotAlert("New password must be at least 4 characters long.", "error");
        $("forgotNewPassword")?.focus();
        return;
    }

    if (newPassword !== confirmPassword) {
        showForgotAlert("Passwords do not match. Please re-enter carefully.", "error");
        $("forgotConfirmPassword")?.focus();
        return;
    }

    if (submitBtn) {
        submitBtn.disabled = true;
        submitBtn.innerHTML = `<span>⏳</span> Verifying & Resetting...`;
    }

    try {
        // 1. Fetch user by username
        const { data: user, error: fetchErr } = await sb
            .from("users")
            .select("id, username, fullname, password, active, role")
            .ilike("username", username)
            .maybeSingle();

        if (fetchErr) {
            console.error("Forgot password query error:", fetchErr);
            showForgotAlert("Database connection error: " + fetchErr.message, "error");
            return;
        }

        if (!user) {
            showForgotAlert(`❌ Username "${username}" not found. Please verify your username or ask an Admin.`, "error");
            $("forgotUsername")?.focus();
            return;
        }

        // 2. Identity Verification: Compare Full Name
        const registeredName = n(user.fullname).toLowerCase().replace(/\s+/g, " ");
        const enteredName = fullname.toLowerCase().replace(/\s+/g, " ");

        if (registeredName !== enteredName) {
            showForgotAlert(
                `❌ The Full Name entered does not match the registered name on this account.\n\nIf you forgot your registered name, please ask your Administrator to reset your password.`,
                "error"
            );
            $("forgotFullname")?.focus();
            return;
        }

        // 3. Update password in Supabase
        const { error: updateErr } = await sb
            .from("users")
            .update({ password: newPassword })
            .eq("id", user.id);

        if (updateErr) {
            console.error("Password update error:", updateErr);
            showForgotAlert("Failed to update password: " + updateErr.message, "error");
            return;
        }

        // 4. Success feedback
        showForgotAlert(
            `🎉 Password Reset Successful!\n\nYour password has been updated. Redirecting you to Sign In...`,
            "success"
        );

        // Pre-fill username and password in login form
        if ($("username")) $("username").value = user.username;
        if ($("password")) $("password").value = newPassword;

        // Clear forgot form fields
        if ($("forgotUsername")) $("forgotUsername").value = "";
        if ($("forgotFullname")) $("forgotFullname").value = "";
        if ($("forgotNewPassword")) $("forgotNewPassword").value = "";
        if ($("forgotConfirmPassword")) $("forgotConfirmPassword").value = "";

        setTimeout(() => {
            switchAuthMode("login");
            showLoginAlert("✅ Password updated! Click 'Sign In' or press Enter to continue.", "success");
            $("password")?.focus();
        }, 1800);

    } catch (err) {
        console.error("Forgot password exception:", err);
        showForgotAlert("An unexpected error occurred while resetting password.", "error");
    } finally {
        if (submitBtn) {
            submitBtn.disabled = false;
            submitBtn.innerHTML = `<span>Reset Password & Sign In</span> <span>🔄</span>`;
        }
    }
}

/* =========================================================
   KEYBOARD ENTER SHORTCUTS
========================================================= */
document.addEventListener("DOMContentLoaded", () => {
    $("username")?.addEventListener("keydown", (e) => {
        if (e.key === "Enter") $("password")?.focus();
    });

    $("password")?.addEventListener("keydown", (e) => {
        if (e.key === "Enter") login();
    });

    $("regFullname")?.addEventListener("keydown", (e) => {
        if (e.key === "Enter") $("regUsername")?.focus();
    });

    $("regUsername")?.addEventListener("keydown", (e) => {
        if (e.key === "Enter") $("regPassword")?.focus();
    });

    $("regPassword")?.addEventListener("keydown", (e) => {
        if (e.key === "Enter") $("regConfirmPassword")?.focus();
    });

    $("regConfirmPassword")?.addEventListener("keydown", (e) => {
        if (e.key === "Enter") registerUser();
    });

    $("forgotUsername")?.addEventListener("keydown", (e) => {
        if (e.key === "Enter") $("forgotFullname")?.focus();
    });

    $("forgotFullname")?.addEventListener("keydown", (e) => {
        if (e.key === "Enter") $("forgotNewPassword")?.focus();
    });

    $("forgotNewPassword")?.addEventListener("keydown", (e) => {
        if (e.key === "Enter") $("forgotConfirmPassword")?.focus();
    });

    $("forgotConfirmPassword")?.addEventListener("keydown", (e) => {
        if (e.key === "Enter") resetUserPassword();
    });
});

// Password visibility toggle helper
function togglePasswordVisibility(inputId, btn) {
    const input = $(inputId);
    if (!input) return;
    if (input.type === "password") {
        input.type = "text";
        if (btn) btn.textContent = "🙈";
    } else {
        input.type = "password";
        if (btn) btn.textContent = "👁️";
    }
}

// Global window exposures
window.login = login;
window.registerUser = registerUser;
window.resetUserPassword = resetUserPassword;
window.switchAuthMode = switchAuthMode;
window.togglePasswordVisibility = togglePasswordVisibility;