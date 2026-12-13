/**
 * Browser GUI Application Controller (js/app.js)
 */

import { decodePNG, encodePNG } from './png-codec.js';
import {
    censorImage,
    uncensorImage,
    applyMethodsOnly,
    upscaleImage,
    inspect,
    getMaxRegions,
    MIN_IMAGE_WIDTH
} from './core.js';

const MIN_ZOOM = 0.1;
const MAX_ZOOM = 32;

const state = {
    mode: 'censor',
    tool: 'select',
    spacePressed: false,
    fileName: 'image',
    width: 0,
    height: 0,
    originalData: null,
    uncensorResult: null,
    regions: [],
    selectedRegionIdx: -1,
    maxRegions: 0,
    fitToViewport: true,
    viewportWidth: 0,
    viewportHeight: 0,
    zoom: 1,
    panX: 0,
    panY: 0,
    interaction: null,
    touchPointers: new Map(),
    touchGesture: null,
    offscreenCanvas: document.createElement('canvas'),
    previewDirty: true
};

const els = {
    brandBadge: document.getElementById('brand-badge'),
    dropOverlay: document.getElementById('drop-overlay'),
    fileInput: document.getElementById('file-input'),
    btnDemo: document.getElementById('btn-demo'),
    btnEmptyDemo: document.getElementById('btn-empty-demo'),
    emptyState: document.getElementById('empty-state'),

    toolSelect: document.getElementById('tool-select'),
    toolPan: document.getElementById('tool-pan'),
    chkLivePreview: document.getElementById('chk-live-preview'),
    chkShowBoxes: document.getElementById('chk-show-boxes'),

    btnZoomOut: document.getElementById('btn-zoom-out'),
    btnZoomIn: document.getElementById('btn-zoom-in'),
    btnZoomFit: document.getElementById('btn-zoom-fit'),
    btnZoom100: document.getElementById('btn-zoom-100'),
    zoomLabel: document.getElementById('zoom-label'),
    zoomControls: document.querySelector('.zoom-controls'),
    previewControls: document.getElementById('preview-controls'),

    canvasContainer: document.getElementById('canvas-container'),
    canvas: document.getElementById('editor-canvas'),

    statusDimensions: document.getElementById('status-dimensions'),
    statusCapacity: document.getElementById('status-capacity'),
    statusCursor: document.getElementById('status-cursor'),
    statusMessage: document.getElementById('status-message'),

    tabCensor: document.getElementById('tab-censor'),
    tabUncensor: document.getElementById('tab-uncensor'),
    detectBanner: document.getElementById('detect-banner'),
    panelCensor: document.getElementById('panel-censor'),
    panelUncensor: document.getElementById('panel-uncensor'),

    workspace: document.querySelector('.app-workspace'),
    sidebar: document.getElementById('editor-sidebar'),
    modeTabs: document.getElementById('mode-tabs'),
    mobileModeSlot: document.getElementById('mobile-mode-slot'),
    mobileSettingsSlot: document.getElementById('mobile-settings-slot'),
    mobileViewControls: document.getElementById('mobile-view-controls'),
    settingsSheet: document.getElementById('mobile-settings'),
    settingsTitle: document.getElementById('mobile-settings-title'),
    btnMobileSettings: document.getElementById('btn-mobile-settings'),
    btnMobileSave: document.getElementById('btn-mobile-save'),
    btnCloseSettings: document.getElementById('btn-close-settings'),

    methodMixing: document.getElementById('method-mixing'),
    methodSubtracting: document.getElementById('method-subtracting'),
    methodNoising: document.getElementById('method-noising'),

    regionsCapacity: document.getElementById('regions-capacity'),
    btnAddRegion: document.getElementById('btn-add-region'),
    btnClearRegions: document.getElementById('btn-clear-regions'),
    regionsList: document.getElementById('regions-list'),

    bulkCoordsText: document.getElementById('bulk-coords-text'),
    btnApplyBulk: document.getElementById('btn-apply-bulk'),
    btnCopyBulk: document.getElementById('btn-copy-bulk'),

    selectUpscale: document.getElementById('select-upscale'),
    upscaleValue: document.getElementById('upscale-value'),
    btnDownloadCensored: document.getElementById('btn-download-censored'),
    btnLoadCensoredIntoEditor: document.getElementById('btn-load-censored-into-editor'),

    metaStatus: document.getElementById('meta-status'),
    metaScale: document.getElementById('meta-scale'),
    metaMethods: document.getElementById('meta-methods'),
    metaRegionsCount: document.getElementById('meta-regions-count'),
    btnDownloadUncensored: document.getElementById('btn-download-uncensored'),
    btnEditRestored: document.getElementById('btn-edit-restored')
};

const ctx = els.canvas.getContext('2d');
const mobileLayout = window.matchMedia('(max-width: 900px)');

function setStatus(msg, isError = false) {
    els.statusMessage.textContent = msg;
    els.statusMessage.style.color = isError ? '#ef4444' : '#f1f5f9';
    els.statusMessage.dataset.error = String(isError);
}

function getSelectedMethods() {
    return {
        mixing: els.methodMixing.checked,
        subtracting: els.methodSubtracting.checked,
        noising: els.methodNoising.checked
    };
}

function switchMode(mode) {
    cancelCanvasInput();
    state.mode = mode;
    document.body.dataset.mode = mode;
    els.tabCensor.classList.toggle('active', mode === 'censor');
    els.tabUncensor.classList.toggle('active', mode === 'uncensor');
    els.tabCensor.setAttribute('aria-pressed', String(mode === 'censor'));
    els.tabUncensor.setAttribute('aria-pressed', String(mode === 'uncensor'));
    els.panelCensor.classList.toggle('hidden', mode !== 'censor');
    els.panelUncensor.classList.toggle('hidden', mode !== 'uncensor');
    updateTools();
    updateMobileSave();
    state.previewDirty = true;
    if (state.fitToViewport && state.originalData) fitImageToViewport();
    else render();
}

function updateTools() {
    const pan = state.tool === 'pan' || (mobileLayout.matches && state.mode === 'uncensor');
    els.toolPan.classList.toggle('active', pan);
    els.toolPan.setAttribute('aria-pressed', String(pan));
    els.toolSelect.classList.toggle('active', !pan);
    els.toolSelect.setAttribute('aria-pressed', String(!pan));
}

function updateMobileSave() {
    const restoring = state.mode === 'uncensor';
    els.btnMobileSave.textContent = restoring ? 'Save Restored PNG' : 'Save Censored PNG';
    els.btnMobileSave.disabled = restoring ? els.btnDownloadUncensored.disabled : els.btnDownloadCensored.disabled;
    if (restoring) els.btnMobileSave.removeAttribute('aria-haspopup');
    else els.btnMobileSave.setAttribute('aria-haspopup', 'dialog');
}

function applyResponsiveLayout() {
    cancelCanvasInput();
    if (mobileLayout.matches) {
        els.mobileModeSlot.append(els.modeTabs);
        els.mobileSettingsSlot.append(els.sidebar);
        els.mobileViewControls.append(els.previewControls, els.btnZoom100);
    } else if (els.sidebar.parentElement !== els.workspace) {
        els.settingsSheet.close();
        els.workspace.append(els.sidebar);
        els.sidebar.prepend(els.modeTabs);
        els.zoomControls.before(els.previewControls);
        els.zoomControls.append(els.btnZoom100);
    }
    updateTools();
}

function openSettings(view) {
    if (!mobileLayout.matches || !state.originalData) return;
    cancelCanvasInput();
    els.settingsSheet.dataset.view = view;
    els.settingsTitle.textContent = view === 'export' ? 'Export PNG' : 'Settings';
    els.settingsSheet.showModal();
    els.settingsSheet.querySelector('.settings-sheet-body').scrollTop = 0;
}

function loadDecodedImage(width, height, rgbaData, fileName = 'image.png') {
    cancelCanvasInput();
    els.settingsSheet.close();
    state.fileName = fileName.replace(/\.png$/i, '');
    state.width = width;
    state.height = height;
    state.originalData = new Uint8Array(rgbaData);
    state.maxRegions = getMaxRegions(width, 1);
    state.fitToViewport = true;
    document.body.classList.add('has-image');
    els.emptyState.classList.add('hidden');
    els.statusDimensions.textContent = `${width} × ${height} px`;
    els.statusCapacity.textContent = ` (Max regions: ${state.maxRegions})`;

    const inspection = inspect(rgbaData, width, height);
    els.detectBanner.classList.remove('hidden', 'detected-censored', 'detected-normal');

    if (inspection.valid) {
        try {
            const restored = uncensorImage(rgbaData, width, height);
            state.uncensorResult = restored;

            const activeMethodNames = Object.entries(restored.methods)
                .filter(([, v]) => v)
                .map(([k]) => k.charAt(0).toUpperCase() + k.slice(1))
                .join(', ');

            els.detectBanner.classList.add('detected-censored');
            els.detectBanner.innerHTML = `<strong>🔓 Censored Image Detected!</strong><br>Automatically restored ${restored.regions.length} region(s) at ${restored.scale}x scale (${activeMethodNames}).`;

            els.metaStatus.textContent = 'Restored Successfully';
            els.metaStatus.style.color = '#10b981';
            els.metaScale.textContent = `${restored.scale}x (${restored.width}×${restored.height} px)`;
            els.metaMethods.textContent = activeMethodNames;
            els.metaRegionsCount.textContent = `${restored.regions.length}`;
            els.btnDownloadUncensored.disabled = false;
            els.btnEditRestored.disabled = false;

            switchMode('uncensor');
            setStatus(`Restored ${restored.regions.length} region(s) from "${fileName}".`);
            return;
        } catch (err) {
            console.warn('Uncensor attempt failed:', err);
        }
    }

    state.uncensorResult = null;
    els.metaStatus.textContent = 'Not a censored image';
    els.metaStatus.style.color = '#94a3b8';
    els.metaScale.textContent = '—';
    els.metaMethods.textContent = '—';
    els.metaRegionsCount.textContent = '—';
    els.btnDownloadUncensored.disabled = true;
    els.btnEditRestored.disabled = true;

    if (width < MIN_IMAGE_WIDTH) {
        els.detectBanner.classList.add('detected-normal');
        els.detectBanner.innerHTML = `⚠️ Image width (${width}px) is smaller than the minimum ${MIN_IMAGE_WIDTH}px required for censoring.`;
    } else {
        els.detectBanner.classList.add('detected-normal');
        els.detectBanner.innerHTML = `<strong>🔒 Ready to Censor:</strong> Draw rectangles on the image to conceal regions (${state.maxRegions} regions available).`;
    }

    state.regions = [];
    state.selectedRegionIdx = -1;
    switchMode('censor');
    syncRegionsUI();
    if (width < MIN_IMAGE_WIDTH) setStatus(`Censoring requires a PNG at least ${MIN_IMAGE_WIDTH}px wide.`, true);
    else setStatus(`Loaded "${fileName}" (${width}×${height} px).`);
}

async function handleFileBuffer(arrayBuffer, fileName) {
    try {
        setStatus(`Decoding "${fileName}"...`);
        const decoded = await decodePNG(arrayBuffer);
        loadDecodedImage(decoded.width, decoded.height, decoded.data, fileName);
    } catch (err) {
        setStatus(`Error: ${err.message}`, true);
        alert(`Failed to load PNG:\n${err.message}`);
    }
}

function loadDemoImage() {
    const W = 240;
    const H = 180;
    const data = new Uint8Array(W * H * 4);

    for (let y = 0; y < H; y++) {
        for (let x = 0; x < W; x++) {
            const idx = (y * W + x) * 4;
            // Gradient background + pixel-art sun & character shapes
            let r = 35 + Math.floor((y / H) * 70);
            let g = 28 + Math.floor((x / W) * 60);
            let b = 75 + Math.floor(((W - x) / W) * 90);

            const dx1 = x - 85, dy1 = y - 90;
            if (dx1 * dx1 + dy1 * dy1 < 42 * 42) {
                r = 245; g = 185; b = 150;
                if ((Math.abs(dx1 - 12) < 5 || Math.abs(dx1 + 12) < 5) && Math.abs(dy1 + 6) < 7) {
                    r = 40; g = 45; b = 85;
                }
                if (Math.abs(dx1) < 12 && Math.abs(dy1 - 15) < 4) {
                    r = 225; g = 90; b = 110;
                }
            }

            const dx2 = x - 165, dy2 = y - 95;
            if (Math.abs(dx2) < 28 && Math.abs(dy2) < 32) {
                r = 90 + ((x * 7) % 110);
                g = 210 - ((y * 5) % 90);
                b = 160;
            }

            if (((x >> 3) + (y >> 3)) % 2 === 0 && y > 148) {
                r = 60; g = 165; b = 130;
            }

            data[idx] = r;
            data[idx + 1] = g;
            data[idx + 2] = b;
            data[idx + 3] = 255;
        }
    }

    loadDecodedImage(W, H, data, 'demo-pixelart.png');
    state.regions = [
        { x: 52, y: 65, w: 66, h: 52 },
        { x: 140, y: 66, w: 50, h: 50 } // Perfect square to demonstrate improved Mixing!
    ];
    state.selectedRegionIdx = 0;
    syncRegionsUI();
    state.previewDirty = true;
    render();
    setStatus('Demo loaded. 2 regions.');
}

function clampRegion(r) {
    if (!state.width || !state.height) return r;
    const x = Math.max(0, Math.min(state.width - 1, Math.round(r.x)));
    const y = Math.max(0, Math.min(state.height - 1, Math.round(r.y)));
    const w = Math.max(1, Math.min(state.width - x, Math.round(r.w)));
    const h = Math.max(1, Math.min(state.height - y, Math.round(r.h)));
    return { x, y, w, h };
}

function syncRegionsUI() {
    els.regionsCapacity.textContent = `${state.regions.length} / ${state.maxRegions} max`;
    els.regionsList.innerHTML = '';

    state.regions.forEach((reg, idx) => {
        const row = document.createElement('div');
        row.className = `region-item${idx === state.selectedRegionIdx ? ' selected' : ''}`;
        const selectRegion = () => {
            if (state.selectedRegionIdx !== idx) {
                state.selectedRegionIdx = idx;
                for (let i = 0; i < els.regionsList.children.length; i++) {
                    els.regionsList.children[i].classList.toggle('selected', i === idx);
                }
                render();
            }
        };
        row.addEventListener('click', selectRegion);
        row.addEventListener('focusin', selectRegion);

        const idxSpan = document.createElement('span');
        idxSpan.className = 'region-index';
        idxSpan.textContent = `#${idx + 1}`;
        row.appendChild(idxSpan);

        const fields = [
            { key: 'x', label: 'X' },
            { key: 'y', label: 'Y' },
            { key: 'w', label: 'W' },
            { key: 'h', label: 'H' }
        ];

        const inputs = {};
        fields.forEach(({ key, label }) => {
            const wrap = document.createElement('label');
            wrap.className = 'region-field';
            const lbl = document.createElement('span');
            lbl.textContent = label;
            const inp = document.createElement('input');
            inp.type = 'number';
            inp.inputMode = 'numeric';
            inp.min = key === 'w' || key === 'h' ? '1' : '0';
            inp.value = reg[key];
            inputs[key] = inp;
            inp.addEventListener('change', () => {
                reg[key] = parseInt(inp.value, 10) || 0;
                Object.assign(reg, clampRegion(reg));
                for (const { key } of fields) inputs[key].value = reg[key];
                syncRegionOutput();
                state.previewDirty = true;
                render();
            });
            wrap.appendChild(lbl);
            wrap.appendChild(inp);
            row.appendChild(wrap);
        });

        const delBtn = document.createElement('button');
        delBtn.className = 'region-del-btn';
        delBtn.title = 'Delete region';
        delBtn.setAttribute('aria-label', `Delete region ${idx + 1}`);
        delBtn.textContent = '✕';
        delBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            state.regions.splice(idx, 1);
            if (state.selectedRegionIdx >= state.regions.length) {
                state.selectedRegionIdx = state.regions.length - 1;
            }
            syncRegionsUI();
            state.previewDirty = true;
            render();
        });
        row.appendChild(delBtn);

        els.regionsList.appendChild(row);
    });
    syncRegionOutput();
}

function syncRegionOutput() {
    els.bulkCoordsText.value = state.regions
        .map((r) => `${r.x} ${r.y} ${r.w} ${r.h}`)
        .join('\n');

    const methods = getSelectedMethods();
    const hasMethod = methods.mixing || methods.subtracting || methods.noising;
    const canCensor = Boolean(
        state.originalData &&
        state.maxRegions > 0 &&
        state.regions.length > 0 &&
        state.regions.length <= state.maxRegions &&
        hasMethod
    );

    els.btnDownloadCensored.disabled = !canCensor;
    els.btnLoadCensoredIntoEditor.disabled = !canCensor;
    updateMobileSave();
}

function updateOffscreenPreview() {
    if (!state.originalData) return;

    let displayData = state.originalData;
    let displayW = state.width;
    let displayH = state.height;

    if (state.mode === 'uncensor' && state.uncensorResult) {
        displayData = state.uncensorResult.data;
        displayW = state.uncensorResult.width;
        displayH = state.uncensorResult.height;
    } else if (state.mode === 'censor' && els.chkLivePreview.checked && state.regions.length > 0) {
        const methods = getSelectedMethods();
        if (methods.mixing || methods.subtracting || methods.noising) {
            const validRegs = state.regions.map(clampRegion);
            displayData = applyMethodsOnly(state.originalData, state.width, state.height, validRegs, methods);
        }
    }

    state.offscreenCanvas.width = displayW;
    state.offscreenCanvas.height = displayH;
    const offCtx = state.offscreenCanvas.getContext('2d');
    const imgData = new ImageData(
        new Uint8ClampedArray(displayData.buffer, displayData.byteOffset, displayData.byteLength),
        displayW,
        displayH
    );
    offCtx.putImageData(imgData, 0, 0);
    state.previewDirty = false;
}

function getActiveDisplaySize() {
    if (state.mode === 'uncensor' && state.uncensorResult) {
        return { w: state.uncensorResult.width, h: state.uncensorResult.height };
    }
    return { w: state.width, h: state.height };
}

function fitImageToViewport() {
    const { w, h } = getActiveDisplaySize();
    if (!w || !h) return;
    const rect = els.canvasContainer.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const pad = mobileLayout.matches ? 24 : 48;
    const availW = Math.max(rect.width / 2, rect.width - pad);
    const availH = Math.max(rect.height / 2, rect.height - pad);
    state.fitToViewport = true;
    state.zoom = Math.min(availW / w, availH / h, 8);
    state.panX = Math.round((rect.width - w * state.zoom) / 2);
    state.panY = Math.round((rect.height - h * state.zoom) / 2);
    els.zoomLabel.textContent = `${Math.round(state.zoom * 100)}%`;
    render();
    if (state.touchGesture) beginTouchGesture(state.touchGesture.pointerIds);
}

function setZoom(newZoom, anchorScreenX, anchorScreenY) {
    const { w, h } = getActiveDisplaySize();
    if (!w || !h) return;
    const clampedZoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, newZoom));
    const rect = els.canvas.getBoundingClientRect();
    const cx = anchorScreenX ?? rect.width / 2;
    const cy = anchorScreenY ?? rect.height / 2;

    const imgX = (cx - state.panX) / state.zoom;
    const imgY = (cy - state.panY) / state.zoom;

    updateViewportZoom(clampedZoom, cx, cy, imgX, imgY);
    if (state.touchGesture) beginTouchGesture(state.touchGesture.pointerIds);
}

function updateViewportZoom(zoom, screenX, screenY, imageX, imageY) {
    state.fitToViewport = false;
    state.zoom = zoom;
    state.panX = screenX - imageX * zoom;
    state.panY = screenY - imageY * zoom;
    els.zoomLabel.textContent = `${Math.round(state.zoom * 100)}%`;
    render();
}

function resizeViewport() {
    const { width, height } = els.canvasContainer.getBoundingClientRect();
    const oldWidth = state.viewportWidth;
    const oldHeight = state.viewportHeight;
    if (width === oldWidth && height === oldHeight) return;
    state.viewportWidth = width;
    state.viewportHeight = height;
    if (state.originalData && state.fitToViewport) {
        fitImageToViewport();
        return;
    }
    if (oldWidth && oldHeight) {
        state.panX += (width - oldWidth) / 2;
        state.panY += (height - oldHeight) / 2;
    }
    render();
    if (state.touchGesture) beginTouchGesture(state.touchGesture.pointerIds);
}

function render() {
    const rect = els.canvasContainer.getBoundingClientRect();
    const width = Math.round(rect.width);
    const height = Math.round(rect.height);
    if (els.canvas.width !== width || els.canvas.height !== height) {
        els.canvas.width = width;
        els.canvas.height = height;
    }

    ctx.clearRect(0, 0, els.canvas.width, els.canvas.height);
    if (!state.originalData || !width || !height) return;

    if (state.previewDirty) {
        updateOffscreenPreview();
    }

    const { w, h } = getActiveDisplaySize();
    ctx.save();
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(
        state.offscreenCanvas,
        state.panX,
        state.panY,
        w * state.zoom,
        h * state.zoom
    );

    // Draw subtle image border
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.2)';
    ctx.lineWidth = 1;
    ctx.strokeRect(state.panX - 0.5, state.panY - 0.5, w * state.zoom + 1, h * state.zoom + 1);

    // Draw region bounding boxes
    if (els.chkShowBoxes.checked) {
        const boxesToDraw = state.mode === 'censor'
            ? state.regions
            : (state.uncensorResult ? state.uncensorResult.regions.map((r) => ({
                x: r.x * state.uncensorResult.scale,
                y: r.y * state.uncensorResult.scale,
                w: r.w * state.uncensorResult.scale,
                h: r.h * state.uncensorResult.scale
            })) : []);

        boxesToDraw.forEach((reg, idx) => {
            const sx = state.panX + reg.x * state.zoom;
            const sy = state.panY + reg.y * state.zoom;
            const sw = reg.w * state.zoom;
            const sh = reg.h * state.zoom;

            const isSelected = state.mode === 'censor' && idx === state.selectedRegionIdx;
            ctx.strokeStyle = isSelected ? '#6366f1' : '#10b981';
            ctx.lineWidth = isSelected ? 2 : 1.5;
            ctx.setLineDash(state.mode === 'uncensor' ? [5, 4] : []);
            ctx.strokeRect(sx, sy, sw, sh);
            ctx.setLineDash([]);

            // Region badge
            ctx.fillStyle = isSelected ? '#6366f1' : 'rgba(16, 185, 129, 0.85)';
            const label = `#${idx + 1} (${reg.w}×${reg.h})`;
            ctx.font = '600 11px JetBrains Mono, monospace';
            const textW = ctx.measureText(label).width + 8;
            const badgeY = sy >= 18 ? sy - 18 : sy;
            ctx.fillRect(sx, badgeY, textW, 18);
            ctx.fillStyle = '#ffffff';
            ctx.fillText(label, sx + 4, badgeY + 13);

            // Resize handles for selected region in censor mode
            if (isSelected) {
                const handles = getRegionHandlesScreen(reg);
                ctx.fillStyle = '#ffffff';
                ctx.strokeStyle = '#6366f1';
                ctx.lineWidth = 1.5;
                const handleSize = mobileLayout.matches ? 12 : 8;
                for (const hPos of Object.values(handles)) {
                    const left = hPos.x - handleSize / 2;
                    const top = hPos.y - handleSize / 2;
                    ctx.fillRect(left, top, handleSize, handleSize);
                    ctx.strokeRect(left, top, handleSize, handleSize);
                }
            }
        });
    }

    ctx.restore();
}

function getRegionHandlesScreen(reg) {
    const sx = state.panX + reg.x * state.zoom;
    const sy = state.panY + reg.y * state.zoom;
    const sw = reg.w * state.zoom;
    const sh = reg.h * state.zoom;
    return {
        nw: { x: sx, y: sy },
        n: { x: sx + sw / 2, y: sy },
        ne: { x: sx + sw, y: sy },
        e: { x: sx + sw, y: sy + sh / 2 },
        se: { x: sx + sw, y: sy + sh },
        s: { x: sx + sw / 2, y: sy + sh },
        sw: { x: sx, y: sy + sh },
        w: { x: sx, y: sy + sh / 2 }
    };
}

function screenToImageCoords(screenX, screenY) {
    return {
        x: Math.floor((screenX - state.panX) / state.zoom),
        y: Math.floor((screenY - state.panY) / state.zoom)
    };
}

function hitTestHandles(screenX, screenY, pointerType) {
    if (state.mode !== 'censor' || !els.chkShowBoxes.checked || state.selectedRegionIdx < 0) return null;
    const reg = state.regions[state.selectedRegionIdx];
    if (!reg) return null;
    const handles = getRegionHandlesScreen(reg);
    const touch = pointerType === 'touch';
    const radius = touch ? 22 : 6;
    if (touch) {
        // Leave the center available for moving a region even when its handles overlap.
        const { nw, se } = handles;
        const insetX = Math.min(radius, (se.x - nw.x) / 3);
        const insetY = Math.min(radius, (se.y - nw.y) / 3);
        if (screenX > nw.x + insetX && screenX < se.x - insetX &&
            screenY > nw.y + insetY && screenY < se.y - insetY) return null;
    }
    let nearest = null;
    let nearestDistance = Infinity;
    for (const [dir, pos] of Object.entries(handles)) {
        const dx = screenX - pos.x;
        const dy = screenY - pos.y;
        const distance = dx * dx + dy * dy;
        if (Math.abs(dx) <= radius && Math.abs(dy) <= radius && distance < nearestDistance) {
            nearest = { dir, dx, dy };
            nearestDistance = distance;
        }
    }
    return nearest;
}

function hitTestRegion(imgX, imgY) {
    if (state.mode !== 'censor') return -1;
    for (let i = state.regions.length - 1; i >= 0; i--) {
        const r = state.regions[i];
        if (imgX >= r.x && imgX < r.x + r.w && imgY >= r.y && imgY < r.y + r.h) {
            return i;
        }
    }
    return -1;
}

function beginInteraction(event, startSX, startSY, details) {
    state.interaction = {
        pointerId: event.pointerId,
        pointerType: event.pointerType,
        previousSelection: state.selectedRegionIdx,
        startSX,
        startSY,
        ...details
    };
    if (event.pointerType !== 'touch') els.canvas.setPointerCapture(event.pointerId);
    return state.interaction;
}

function startDrawing(inter) {
    if (state.regions.length >= state.maxRegions) {
        setStatus(`Maximum region capacity (${state.maxRegions}) reached for this image width.`, true);
        finishInteraction();
        return false;
    }
    state.regions.push({ x: inter.anchorX, y: inter.anchorY, w: 1, h: 1 });
    inter.regionIdx = state.regions.length - 1;
    state.selectedRegionIdx = inter.regionIdx;
    return true;
}

function getTouchGeometry([firstId, secondId]) {
    const first = state.touchPointers.get(firstId);
    const second = state.touchPointers.get(secondId);
    const rect = els.canvas.getBoundingClientRect();
    return {
        x: (first.x + second.x) / 2 - rect.left,
        y: (first.y + second.y) / 2 - rect.top,
        distance: Math.max(1, Math.hypot(second.x - first.x, second.y - first.y))
    };
}

function beginTouchGesture(pointerIds = [...state.touchPointers.keys()].slice(0, 2)) {
    if (pointerIds.length < 2) return;
    const { x, y, distance } = getTouchGeometry(pointerIds);
    state.touchGesture = {
        pointerIds,
        distance,
        zoom: state.zoom,
        imageX: (x - state.panX) / state.zoom,
        imageY: (y - state.panY) / state.zoom
    };
}

function updateTouchGesture(gesture) {
    const { x, y, distance } = getTouchGeometry(gesture.pointerIds);
    // Fit can start below the normal zoom floor on large images.
    const minZoom = Math.min(MIN_ZOOM, gesture.zoom);
    const zoom = Math.max(minZoom, Math.min(MAX_ZOOM, gesture.zoom * distance / gesture.distance));
    updateViewportZoom(zoom, x, y, gesture.imageX, gesture.imageY);
}

els.canvas.addEventListener('pointerdown', (e) => {
    if (!state.originalData || (e.button !== 0 && e.button !== 1)) return;
    const touch = e.pointerType === 'touch';
    if (touch) {
        if (state.interaction && state.interaction.pointerType !== 'touch') return;
        state.touchPointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
        els.canvas.setPointerCapture(e.pointerId);
        if (state.touchPointers.size > 1) {
            if (!state.touchGesture) {
                if (state.interaction) finishInteraction(state.interaction.type !== 'pan');
                beginTouchGesture();
            }
            return;
        }
    } else if (state.touchPointers.size) {
        return;
    }
    if (!e.isPrimary || state.interaction) return;
    const rect = els.canvas.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;

    if (e.button === 1 || state.tool === 'pan' || state.spacePressed || state.mode === 'uncensor') {
        if (e.button === 1) e.preventDefault();
        beginInteraction(e, sx, sy, {
            type: 'pan',
            startPanX: state.panX,
            startPanY: state.panY,
            wasFit: state.fitToViewport
        });
        els.canvas.style.cursor = 'grabbing';
        return;
    }

    const handle = hitTestHandles(sx, sy, e.pointerType);
    if (handle) {
        const reg = state.regions[state.selectedRegionIdx];
        beginInteraction(e, sx, sy, {
            type: 'resize',
            dir: handle.dir,
            regionIdx: state.selectedRegionIdx,
            origReg: { ...reg },
            offsetX: e.pointerType === 'touch' ? handle.dx : 0,
            offsetY: e.pointerType === 'touch' ? handle.dy : 0
        });
        return;
    }

    const pt = screenToImageCoords(sx, sy);
    const hitIdx = hitTestRegion(pt.x, pt.y);
    if (hitIdx >= 0) {
        const reg = state.regions[hitIdx];
        beginInteraction(e, sx, sy, {
            type: 'move',
            regionIdx: hitIdx,
            startImgX: pt.x,
            startImgY: pt.y,
            origReg: { ...reg }
        });
        state.selectedRegionIdx = hitIdx;
        syncRegionsUI();
        render();
        return;
    }

    if (touch && (pt.x < 0 || pt.y < 0 || pt.x >= state.width || pt.y >= state.height)) return;

    const startX = Math.max(0, Math.min(state.width - 1, pt.x));
    const startY = Math.max(0, Math.min(state.height - 1, pt.y));
    const inter = beginInteraction(e, sx, sy, {
        type: 'draw',
        regionIdx: null,
        anchorX: startX,
        anchorY: startY
    });
    if (!touch && startDrawing(inter)) {
        syncRegionsUI();
        state.previewDirty = true;
        render();
    }
});

els.canvas.addEventListener('pointermove', (e) => {
    if (!state.originalData) return;
    if (e.pointerType === 'touch') {
        const pointer = state.touchPointers.get(e.pointerId);
        if (!pointer) return;
        pointer.x = e.clientX;
        pointer.y = e.clientY;
        const gesture = state.touchGesture;
        if (gesture) {
            if (gesture.pointerIds.includes(e.pointerId)) updateTouchGesture(gesture);
            return;
        }
    }
    if (!e.isPrimary) return;
    const inter = state.interaction;
    if (inter && inter.pointerId !== e.pointerId) return;
    const rect = els.canvas.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;
    const pt = screenToImageCoords(sx, sy);

    const { w, h } = getActiveDisplaySize();
    if (pt.x >= 0 && pt.x < w && pt.y >= 0 && pt.y < h) {
        els.statusCursor.textContent = `X: ${pt.x}, Y: ${pt.y}`;
    } else {
        els.statusCursor.textContent = 'X: —, Y: —';
    }

    if (!inter) {
        if (e.pointerType === 'touch') return;
        if (state.tool === 'pan' || state.spacePressed || state.mode === 'uncensor') {
            els.canvas.style.cursor = 'grab';
        } else if (hitTestHandles(sx, sy)) {
            els.canvas.style.cursor = 'nwse-resize';
        } else if (hitTestRegion(pt.x, pt.y) >= 0) {
            els.canvas.style.cursor = 'move';
        } else {
            els.canvas.style.cursor = 'crosshair';
        }
        return;
    }

    if (inter.pointerType === 'touch' && !inter.moved && Math.hypot(sx - inter.startSX, sy - inter.startSY) < 4) return;
    inter.moved = true;
    if (inter.type === 'pan') {
        state.fitToViewport = false;
        state.panX = inter.startPanX + (sx - inter.startSX);
        state.panY = inter.startPanY + (sy - inter.startSY);
        render();
        return;
    }

    if (inter.type === 'draw') {
        if (inter.regionIdx === null && !startDrawing(inter)) return;
        const curX = Math.max(0, Math.min(state.width - 1, pt.x));
        const curY = Math.max(0, Math.min(state.height - 1, pt.y));
        const reg = state.regions[inter.regionIdx];
        reg.x = Math.min(inter.anchorX, curX);
        reg.y = Math.min(inter.anchorY, curY);
        reg.w = Math.max(1, Math.abs(curX - inter.anchorX) + 1);
        reg.h = Math.max(1, Math.abs(curY - inter.anchorY) + 1);
        state.previewDirty = true;
        render();
        return;
    }

    if (inter.type === 'move') {
        const dx = pt.x - inter.startImgX;
        const dy = pt.y - inter.startImgY;
        const reg = state.regions[inter.regionIdx];
        reg.x = Math.max(0, Math.min(state.width - reg.w, inter.origReg.x + dx));
        reg.y = Math.max(0, Math.min(state.height - reg.h, inter.origReg.y + dy));
        state.previewDirty = true;
        render();
        return;
    }

    if (inter.type === 'resize') {
        const reg = state.regions[inter.regionIdx];
        const o = inter.origReg;
        let left = o.x;
        let top = o.y;
        let right = o.x + o.w;
        let bottom = o.y + o.h;

        const resizePoint = screenToImageCoords(sx - inter.offsetX, sy - inter.offsetY);
        const cx = Math.max(0, Math.min(state.width, resizePoint.x));
        const cy = Math.max(0, Math.min(state.height, resizePoint.y));

        if (inter.dir.includes('w')) left = Math.min(right - 1, cx);
        if (inter.dir.includes('e')) right = Math.max(left + 1, cx);
        if (inter.dir.includes('n')) top = Math.min(bottom - 1, cy);
        if (inter.dir.includes('s')) bottom = Math.max(top + 1, cy);

        reg.x = left;
        reg.y = top;
        reg.w = right - left;
        reg.h = bottom - top;
        state.previewDirty = true;
        render();
    }
});

function finishInteraction(cancelled = false) {
    const inter = state.interaction;
    if (!inter) return;
    state.interaction = null;
    // Keep touch capture active when a region edit turns into a two-finger gesture.
    if (inter.pointerType !== 'touch' && els.canvas.hasPointerCapture(inter.pointerId)) {
        els.canvas.releasePointerCapture(inter.pointerId);
    }
    if (inter.type === 'pan') {
        els.canvas.style.cursor = 'grab';
        if (cancelled) {
            state.panX = inter.startPanX;
            state.panY = inter.startPanY;
            state.fitToViewport = inter.wasFit;
            render();
        }
        return;
    }
    if (inter.regionIdx === null) return;
    if (cancelled) {
        if (inter.type === 'draw') state.regions.splice(inter.regionIdx, 1);
        else Object.assign(state.regions[inter.regionIdx], inter.origReg);
        state.selectedRegionIdx = inter.previousSelection;
    }
    syncRegionsUI();
    state.previewDirty = true;
    render();
}

function endPointer(pointerId, cancelled) {
    if (state.interaction?.pointerId === pointerId) finishInteraction(cancelled);
    if (state.touchPointers.delete(pointerId) && state.touchGesture?.pointerIds.includes(pointerId)) {
        state.touchGesture = null;
        beginTouchGesture();
    }
}

function cancelCanvasInput() {
    finishInteraction(true);
    state.touchGesture = null;
    for (const id of state.touchPointers.keys()) {
        if (els.canvas.hasPointerCapture(id)) els.canvas.releasePointerCapture(id);
    }
    state.touchPointers.clear();
}

els.canvas.addEventListener('pointerup', (e) => endPointer(e.pointerId, false));
els.canvas.addEventListener('pointercancel', (e) => endPointer(e.pointerId, true));
els.canvas.addEventListener('lostpointercapture', (e) => endPointer(e.pointerId, true));

els.canvas.addEventListener('pointerleave', () => {
    els.statusCursor.textContent = 'X: —, Y: —';
});

els.canvas.addEventListener('wheel', (e) => {
    if (!state.originalData) return;
    e.preventDefault();
    const rect = els.canvas.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;
    const factor = e.deltaY < 0 ? 1.2 : 1 / 1.2;
    setZoom(state.zoom * factor, sx, sy);
}, { passive: false });

async function triggerPNGDownload(rgbaData, width, height, filename) {
    setStatus(`Encoding lossless PNG "${filename}"...`);
    const pngBytes = await encodePNG(width, height, rgbaData);
    const blob = new Blob([pngBytes], { type: 'image/png' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
    setStatus(`Saved "${filename}" (${width}×${height} px).`);
}

function buildCensoredOutput() {
    const methods = getSelectedMethods();
    const validRegs = state.regions.map(clampRegion);
    const censored = censorImage(state.originalData, state.width, state.height, validRegs, methods);
    const scale = parseInt(els.selectUpscale.value, 10) || 1;
    if (scale > 1) {
        return upscaleImage(censored.data, censored.width, censored.height, scale);
    }
    return censored;
}

els.fileInput.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const buf = await file.arrayBuffer();
    await handleFileBuffer(buf, file.name);
    els.fileInput.value = '';
});

els.btnDemo.addEventListener('click', loadDemoImage);
els.btnEmptyDemo.addEventListener('click', loadDemoImage);

els.toolSelect.addEventListener('click', () => {
    state.tool = 'select';
    updateTools();
});

els.toolPan.addEventListener('click', () => {
    state.tool = 'pan';
    updateTools();
});

els.chkLivePreview.addEventListener('change', () => {
    state.previewDirty = true;
    render();
});

els.chkShowBoxes.addEventListener('change', render);

els.btnZoomIn.addEventListener('click', () => setZoom(state.zoom * 1.25));
els.btnZoomOut.addEventListener('click', () => setZoom(state.zoom / 1.25));
els.btnZoomFit.addEventListener('click', fitImageToViewport);
els.btnZoom100.addEventListener('click', () => setZoom(1));

els.tabCensor.addEventListener('click', () => switchMode('censor'));
els.tabUncensor.addEventListener('click', () => switchMode('uncensor'));

els.btnMobileSettings.addEventListener('click', () => openSettings('settings'));
els.btnCloseSettings.addEventListener('click', () => els.settingsSheet.close());
els.btnMobileSave.addEventListener('click', () => {
    if (state.mode === 'uncensor') els.btnDownloadUncensored.click();
    else openSettings('export');
});

els.settingsSheet.addEventListener('click', (e) => {
    if (e.target !== els.settingsSheet) return;
    const { top, left, right } = els.settingsSheet.getBoundingClientRect();
    if (e.clientY < top || e.clientX < left || e.clientX > right) els.settingsSheet.close();
});

for (const button of document.querySelectorAll('.settings-section-toggle')) {
    button.addEventListener('click', () => {
        const expanded = button.getAttribute('aria-expanded') === 'true';
        button.setAttribute('aria-expanded', String(!expanded));
    });
}

[els.methodMixing, els.methodSubtracting, els.methodNoising].forEach((chk) => {
    chk.addEventListener('change', () => {
        syncRegionsUI();
        state.previewDirty = true;
        render();
    });
});

els.btnAddRegion.addEventListener('click', () => {
    if (!state.originalData) return;
    if (state.regions.length >= state.maxRegions) {
        setStatus(`Maximum region capacity (${state.maxRegions}) reached.`, true);
        return;
    }
    const w = Math.max(8, Math.min(64, Math.floor(state.width / 4)));
    const h = Math.max(8, Math.min(64, Math.floor(state.height / 4)));
    const x = Math.floor((state.width - w) / 2);
    const y = Math.floor((state.height - h) / 2);
    state.regions.push({ x, y, w, h });
    state.selectedRegionIdx = state.regions.length - 1;
    syncRegionsUI();
    state.previewDirty = true;
    render();
});

els.btnClearRegions.addEventListener('click', () => {
    state.regions = [];
    state.selectedRegionIdx = -1;
    syncRegionsUI();
    state.previewDirty = true;
    render();
});

els.btnApplyBulk.addEventListener('click', () => {
    if (!state.originalData) return;
    const lines = els.bulkCoordsText.value.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    const parsed = [];
    for (const line of lines) {
        if (parsed.length >= state.maxRegions) break;
        const nums = line.split(/[\s,]+/).map(Number);
        if (nums.length >= 4 && nums.every(Number.isFinite)) {
            parsed.push(clampRegion({ x: nums[0], y: nums[1], w: nums[2], h: nums[3] }));
        }
    }
    state.regions = parsed;
    state.selectedRegionIdx = parsed.length - 1;
    syncRegionsUI();
    state.previewDirty = true;
    render();
    setStatus(`Applied ${parsed.length} region(s) from text.`);
});

els.btnCopyBulk.addEventListener('click', () => {
    navigator.clipboard?.writeText(els.bulkCoordsText.value);
    setStatus('Copied region coordinates to clipboard.');
});

els.selectUpscale.addEventListener('input', () => {
    const scale = parseInt(els.selectUpscale.value, 10) || 1;
    if (els.upscaleValue) {
        els.upscaleValue.textContent = `x${scale}`;
    }
});

els.btnDownloadCensored.addEventListener('click', async () => {
    try {
        const result = buildCensoredOutput();
        els.settingsSheet.close();
        await triggerPNGDownload(result.data, result.width, result.height, `${state.fileName}_censored.png`);
    } catch (err) {
        setStatus(`Error: ${err.message}`, true);
        alert(err.message);
    }
});

els.btnLoadCensoredIntoEditor.addEventListener('click', () => {
    try {
        const result = buildCensoredOutput();
        loadDecodedImage(result.width, result.height, result.data, `${state.fileName}_censored.png`);
    } catch (err) {
        setStatus(`Error: ${err.message}`, true);
    }
});

els.btnDownloadUncensored.addEventListener('click', async () => {
    if (!state.uncensorResult) return;
    const r = state.uncensorResult;
    const cleanName = state.fileName.replace(/_censored$/i, '');
    try {
        await triggerPNGDownload(r.data, r.width, r.height, `${cleanName}_uncensored.png`);
    } catch (err) {
        setStatus(`Error: ${err.message}`, true);
        alert(err.message);
    }
});

els.btnEditRestored.addEventListener('click', () => {
    if (!state.uncensorResult) return;
    const r = state.uncensorResult;
    const scale = r.scale || 1;
    const savedRegions = r.regions.map((reg) => ({
        x: reg.x * scale,
        y: reg.y * scale,
        w: reg.w * scale,
        h: reg.h * scale
    }));
    const savedMethods = { ...r.methods };

    loadDecodedImage(r.width, r.height, r.data, `${state.fileName}_restored.png`);
    state.regions = savedRegions;
    state.selectedRegionIdx = savedRegions.length > 0 ? 0 : -1;
    els.methodMixing.checked = savedMethods.mixing;
    els.methodSubtracting.checked = savedMethods.subtracting;
    els.methodNoising.checked = savedMethods.noising;
    syncRegionsUI();
    state.previewDirty = true;
    render();
});

window.addEventListener('dragover', (e) => {
    e.preventDefault();
    els.dropOverlay.classList.remove('hidden');
});

window.addEventListener('dragleave', (e) => {
    if (e.target === els.dropOverlay || e.relatedTarget === null) {
        els.dropOverlay.classList.add('hidden');
    }
});

window.addEventListener('drop', async (e) => {
    e.preventDefault();
    els.dropOverlay.classList.add('hidden');
    const file = e.dataTransfer?.files?.[0];
    if (file) {
        const buf = await file.arrayBuffer();
        await handleFileBuffer(buf, file.name);
    }
});

window.addEventListener('paste', async (e) => {
    const items = e.clipboardData?.items;
    if (!items) return;
    for (const item of items) {
        if (item.type === 'image/png') {
            const file = item.getAsFile();
            if (file) {
                const buf = await file.arrayBuffer();
                await handleFileBuffer(buf, 'pasted.png');
                break;
            }
        }
    }
});

window.addEventListener('keydown', (e) => {
    if (els.settingsSheet.open || e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return;
    if (e.code === 'Space') {
        state.spacePressed = true;
        e.preventDefault();
    } else if ((e.code === 'Delete' || e.code === 'Backspace') && state.mode === 'censor' && state.selectedRegionIdx >= 0) {
        finishInteraction();
        state.regions.splice(state.selectedRegionIdx, 1);
        state.selectedRegionIdx = Math.min(state.selectedRegionIdx, state.regions.length - 1);
        syncRegionsUI();
        state.previewDirty = true;
        render();
    }
});

window.addEventListener('keyup', (e) => {
    if (e.code === 'Space') {
        state.spacePressed = false;
    }
});

window.addEventListener('blur', () => {
    state.spacePressed = false;
    cancelCanvasInput();
});

mobileLayout.addEventListener('change', applyResponsiveLayout);
applyResponsiveLayout();
resizeViewport();
new ResizeObserver(resizeViewport).observe(els.canvasContainer);

async function loadVersionBadge() {
    if (!els.brandBadge) return;
    try {
        const res = await fetch('./VERSION', { cache: 'no-cache' });
        if (!res.ok) return;
        const text = (await res.text()).trim();
        if (text) {
            els.brandBadge.textContent = text;
        }
    } catch (err) {
        console.warn('Failed to load version badge:', err);
    }
}

loadVersionBadge();
