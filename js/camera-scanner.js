/* =========================================================
   SHEESHABLES WMS — MOBILE CAMERA BARCODE SCANNER (JS)
   Enterprise Camera Scanner Module for ISBN & 1D Barcodes
   ========================================================= */

(function () {
    "use strict";

    let html5QrScanner = null;
    let isScannerRunning = false;
    let lastScannedCode = "";
    let lastScannedTime = 0;
    let torchActive = false;
    let currentCameraId = null;

    // Throttle duplicate scans: 2.2 seconds before the exact same barcode can be rescanned
    const SCAN_THROTTLE_MS = 2200;

    /* =====================================================
       DOM INJECTION
       ===================================================== */
    function injectCameraModal() {
        if (document.getElementById("cameraScanModal")) return;

        const modal = document.createElement("div");
        modal.id = "cameraScanModal";
        modal.className = "camera-modal-overlay";
        modal.onclick = function (e) {
            if (e.target === modal) closeCameraScanner();
        };

        modal.innerHTML = `
            <div class="camera-modal-card" onclick="event.stopPropagation()">
                <!-- Modal Header -->
                <div class="camera-modal-header">
                    <div class="camera-header-title">
                        <span style="font-size:18px;">📷</span>
                        <span>Camera Barcode Scanner</span>
                        <span class="camera-header-badge">Mobile Ready</span>
                    </div>
                    <button type="button" class="camera-close-btn" onclick="closeCameraScanner()" title="Close Scanner (✕)">✕</button>
                </div>

                <!-- Live Camera Viewfinder -->
                <div class="camera-viewfinder-wrap">
                    <div id="cameraPreviewContainer"></div>

                    <!-- Targeting Reticle & Laser Sweep -->
                    <div class="camera-target-reticle">
                        <div class="camera-reticle-bottom"></div>
                    </div>
                    <div class="camera-laser-sweep"></div>
                    <div id="cameraScanFlash" class="camera-scan-success-flash" style="display:none;"></div>
                </div>

                <!-- Footer & Controls -->
                <div class="camera-modal-footer">
                    <!-- Status / Guidance Pill -->
                    <div id="cameraStatusPill" class="camera-status-pill">
                        <span>🎯</span>
                        <span id="cameraStatusText">Align book ISBN barcode inside the green box</span>
                    </div>

                    <div class="camera-actions-row">
                        <!-- Camera Switcher -->
                        <select id="cameraDeviceSelect" class="camera-select-dropdown" onchange="changeCameraDevice()">
                            <option value="">Detecting cameras...</option>
                        </select>

                        <!-- Torch Button (Flashlight) -->
                        <button type="button" id="cameraTorchBtn" class="camera-torch-btn" onclick="toggleCameraTorch()" title="Toggle Flashlight / Torch" style="display:none;">
                            <span>🔦</span> Flash
                        </button>

                        <!-- Done / Close Button -->
                        <button type="button" onclick="closeCameraScanner()" class="camera-torch-btn" style="background:#334155;">
                            Done
                        </button>
                    </div>
                </div>
            </div>
        `;

        document.body.appendChild(modal);
    }

    /* =====================================================
       OPEN & START SCANNER
       ===================================================== */
    async function openCameraScanner() {
        injectCameraModal();

        const modal = document.getElementById("cameraScanModal");
        if (modal) modal.classList.add("show");

        setCameraStatus("Starting camera feed...", "normal");

        if (typeof Html5Qrcode === "undefined") {
            setCameraStatus("Camera library not loaded. Please verify internet connection.", "error");
            alert("⚠️ Camera scanner library is loading or blocked. Please ensure https://unpkg.com/html5-qrcode is reachable.");
            return;
        }

        try {
            if (!html5QrScanner) {
                html5QrScanner = new Html5Qrcode("cameraPreviewContainer");
            }

            // Get available camera devices
            const devices = await Html5Qrcode.getCameras();
            const selectEl = document.getElementById("cameraDeviceSelect");

            if (selectEl && devices && devices.length > 0) {
                selectEl.innerHTML = "";
                // Find back/environment camera first
                let preferredId = devices[0].id;
                devices.forEach((dev, idx) => {
                    const label = dev.label || `Camera ${idx + 1}`;
                    const opt = new Option(label, dev.id);
                    selectEl.add(opt);

                    const lower = label.toLowerCase();
                    if (lower.includes("back") || lower.includes("rear") || lower.includes("environment")) {
                        preferredId = dev.id;
                    }
                });

                selectEl.value = preferredId;
                currentCameraId = preferredId;
            }

            startCameraFeed(currentCameraId);

        } catch (err) {
            console.error("Camera access error:", err);
            setCameraStatus("Camera permission denied or camera not found.", "error");
            alert("📷 Camera Permission Needed\n\nPlease allow browser camera permissions in your settings to scan barcodes directly.");
        }
    }

    /* =====================================================
       START CAMERA FEED
       ===================================================== */
    function startCameraFeed(cameraId) {
        if (!html5QrScanner) return;

        // If already running, stop first
        if (isScannerRunning) {
            html5QrScanner.stop().then(() => {
                isScannerRunning = false;
                startCameraFeed(cameraId);
            }).catch(console.warn);
            return;
        }

        // Camera config tailored for 1D Book Barcodes (ISBN / EAN-13 / Code 128)
        const config = {
            fps: 15,
            qrbox: { width: 280, height: 160 },
            aspectRatio: 1.333333,
            formatsToSupport: [
                Html5QrcodeSupportedFormats.EAN_13,
                Html5QrcodeSupportedFormats.EAN_8,
                Html5QrcodeSupportedFormats.CODE_128,
                Html5QrcodeSupportedFormats.CODE_39,
                Html5QrcodeSupportedFormats.UPC_A,
                Html5QrcodeSupportedFormats.UPC_E,
                Html5QrcodeSupportedFormats.QR_CODE
            ]
        };

        const cameraSource = cameraId ? cameraId : { facingMode: "environment" };

        html5QrScanner.start(
            cameraSource,
            config,
            onBarcodeDetected,
            (errorMessage) => {
                // Ignore frame-by-frame parse misses
            }
        ).then(() => {
            isScannerRunning = true;
            setCameraStatus("Camera Active. Point at book ISBN barcode.", "normal");

            // Check if torch is supported
            checkTorchSupport();
        }).catch((err) => {
            console.error("Unable to start camera stream:", err);
            setCameraStatus("Unable to access camera: " + (err.message || err), "error");
        });
    }

    /* =====================================================
       BARCODE DETECTED CALLBACK
       ===================================================== */
    function onBarcodeDetected(decodedText, decodedResult) {
        const rawCode = String(decodedText || "").trim();
        if (!rawCode) return;

        const now = Date.now();
        // Throttle identical barcode within throttle window
        if (rawCode === lastScannedCode && (now - lastScannedTime) < SCAN_THROTTLE_MS) {
            return;
        }

        lastScannedCode = rawCode;
        lastScannedTime = now;

        // Visual flash
        triggerScanFlash();

        // Audio Beep
        if (typeof playScanBeep === "function") {
            playScanBeep(true);
        } else if (typeof playInventoryBeep === "function") {
            playInventoryBeep(true);
        }

        setCameraStatus(`✅ Barcode Scanned: ${rawCode}`, "success");

        // Forward barcode to active page input
        const isbnInput = document.getElementById("isbnInput") || document.getElementById("isbn");
        if (isbnInput) {
            isbnInput.value = rawCode;
        }

        // Trigger page-specific submission
        if (typeof window.scanISBN === "function") {
            // Reboxing uses scanISBN(isbn)
            window.scanISBN(rawCode);
        } else if (typeof window.triggerInventoryScan === "function") {
            window.triggerInventoryScan(rawCode);
        } else {
            // Fallback: click scan button or dispatch Enter key
            const scanBtn = document.getElementById("scanBtn");
            if (scanBtn && !scanBtn.disabled) {
                scanBtn.click();
            } else if (isbnInput) {
                const enterEvent = new KeyboardEvent("keydown", { key: "Enter", keyCode: 13, bubbles: true });
                isbnInput.dispatchEvent(enterEvent);
            }
        }
    }

    /* =====================================================
       SWITCH CAMERA
       ===================================================== */
    function changeCameraDevice() {
        const selectEl = document.getElementById("cameraDeviceSelect");
        if (selectEl && selectEl.value) {
            currentCameraId = selectEl.value;
            startCameraFeed(currentCameraId);
        }
    }

    /* =====================================================
       TORCH / FLASHLIGHT
       ===================================================== */
    function checkTorchSupport() {
        const torchBtn = document.getElementById("cameraTorchBtn");
        if (!torchBtn || !html5QrScanner) return;

        try {
            const capabilities = html5QrScanner.getRunningTrackCapabilities();
            if (capabilities && capabilities.torch) {
                torchBtn.style.display = "inline-flex";
            } else {
                torchBtn.style.display = "none";
            }
        } catch (e) {
            torchBtn.style.display = "none";
        }
    }

    async function toggleCameraTorch() {
        if (!html5QrScanner || !isScannerRunning) return;
        const torchBtn = document.getElementById("cameraTorchBtn");

        try {
            torchActive = !torchActive;
            await html5QrScanner.applyVideoConstraints({
                advanced: [{ torch: torchActive }]
            });

            if (torchBtn) {
                if (torchActive) {
                    torchBtn.classList.add("active");
                    torchBtn.innerHTML = `<span>🔦</span> Torch: ON`;
                } else {
                    torchBtn.classList.remove("active");
                    torchBtn.innerHTML = `<span>🔦</span> Flash`;
                }
            }
        } catch (err) {
            console.warn("Torch toggle not supported:", err);
            torchActive = false;
        }
    }

    /* =====================================================
       CLOSE SCANNER
       ===================================================== */
    function closeCameraScanner() {
        const modal = document.getElementById("cameraScanModal");
        if (modal) modal.classList.remove("show");

        if (html5QrScanner && isScannerRunning) {
            html5QrScanner.stop().then(() => {
                isScannerRunning = false;
                torchActive = false;
            }).catch((err) => {
                console.warn("Camera stop error:", err);
                isScannerRunning = false;
            });
        }

        // Return focus to barcode input
        const isbnInput = document.getElementById("isbnInput");
        if (isbnInput) {
            setTimeout(() => isbnInput.focus(), 150);
        }
    }

    /* =====================================================
       HELPERS
       ===================================================== */
    function setCameraStatus(text, type = "normal") {
        const pill = document.getElementById("cameraStatusPill");
        const textEl = document.getElementById("cameraStatusText");
        if (!pill || !textEl) return;

        textEl.textContent = text;
        pill.className = "camera-status-pill";
        if (type === "success") pill.classList.add("success");
        if (type === "error") pill.classList.add("error");
    }

    function triggerScanFlash() {
        const flash = document.getElementById("cameraScanFlash");
        if (!flash) return;
        flash.style.display = "block";
        setTimeout(() => {
            flash.style.display = "none";
        }, 350);
    }

    // Expose global window hooks
    window.openCameraScanner = openCameraScanner;
    window.closeCameraScanner = closeCameraScanner;
    window.toggleCameraTorch = toggleCameraTorch;
    window.changeCameraDevice = changeCameraDevice;

})();

