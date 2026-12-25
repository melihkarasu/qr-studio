/* Standalone Runtime Shim (qr-studio) — zero-backend, zero-login, localStorage-only via VibeRuntime */
window.__VIBE_STANDALONE__ = true;
window.__VIBE_APP_ID__ = "qr-studio";
if (typeof window.isLoggedIn !== 'function') window.isLoggedIn = function () { return false; };
if (typeof window.getCurrentUser !== 'function') window.getCurrentUser = function () { return null; };
if (typeof window.syncAppUserData !== 'function') window.syncAppUserData = async function () { return null; };
if (typeof window.saveAppUserData !== 'function') window.saveAppUserData = async function (aid, k, v) {
  return window.VibeRuntime ? window.VibeRuntime.storage.set(aid, k, v) : false;
};

let currentTab = 'url';
let currentLogo = null;
let activePresetKey = null;
let qrCodeInstance = null;
let qrToastTimer = null;
let qrInitialized = false;

const QR_DB_APP_ID = 'qr-studio';
const QR_DB_KEY = 'saved_qrs';
const STANDALONE_STORAGE_KEY = 'vibe_sa:' + QR_DB_APP_ID + ':' + QR_DB_KEY;
const LEGACY_STORAGE_KEY = 'vibe_saved_qrs';
const MAX_LOGO_SVG_BYTES = 64 * 1024;
const MAX_LOGO_DIMENSION = 256;
let savedQrsCache = [];

const CRYPTO_PLACEHOLDERS = {
  bitcoin: 'bc1q... (Bitcoin cüzdan adresiniz)',
  ethereum: '0x... (Ethereum cüzdan adresiniz)',
  solana: 'Solana cüzdan adresiniz'
};

function makePresetSvgDataUrl(pathMarkup, fillColor) {
  const svg =
    '<svg xmlns="http://www.w3.org/2000/svg" width="128" height="128" viewBox="0 0 128 128">' +
    '<rect x="4" y="4" width="120" height="120" rx="28" fill="#ffffff"/>' +
    `<g transform="translate(24 24) scale(3.3333)" fill="${fillColor}">${pathMarkup}</g>` +
    '</svg>';
  return 'data:image/svg+xml;base64,' + toBase64Utf8(svg);
}

// Preset Logo SVG data URIs (explicit 128x128 dimensions + base64 for cross-browser Canvas/SVG QR rendering)
const presetLogos = {
  github: makePresetSvgDataUrl('<path d="M12 0C5.37 0 0 5.37 0 12c0 5.31 3.435 9.795 8.205 11.385.6.105.825-.255.825-.57 0-.285-.015-1.23-.015-2.235-3.015.555-3.795-.735-4.035-1.41-.135-.345-.72-1.41-1.23-1.695-.42-.225-1.02-.78-.015-.795.945-.015 1.62.87 1.845 1.23 1.08 1.815 2.805 1.305 3.495.99.105-.78.42-1.305.765-1.605-2.67-.3-5.46-1.335-5.46-5.925 0-1.305.465-2.385 1.23-3.225-.12-.3-.54-1.53.12-3.18 0 0 1.005-.315 3.3 1.23.96-.27 1.98-.405 3-.405s2.04.135 3 .405c2.295-1.56 3.3-1.23 3.3-1.23.66 1.65.24 2.88.12 3.18.765.84 1.23 1.905 1.23 3.225 0 4.605-2.805 5.625-5.475 5.925.435.375.81 1.095.81 2.22 0 1.605-.015 2.895-.015 3.3 0 .315.225.69.825.57A12.02 12.02 0 0024 12c0-6.63-5.37-12-12-12z"/>', '#0f172a'),
  wifi: makePresetSvgDataUrl('<path d="M12 3c-4.97 0-9.47 2.01-12.73 5.27l1.41 1.41C3.41 6.95 7.47 5 12 5s8.59 1.95 11.32 4.68l1.41-1.41C21.47 5.01 16.97 3 12 3zm0 4c-3.87 0-7.37 1.57-9.9 4.1l1.41 1.41C5.64 10.38 8.64 9 12 9s6.36 1.38 8.49 3.51l1.41-1.41C19.37 8.57 15.87 7 12 7zm0 4c-2.76 0-5.26 1.12-7.07 2.93l1.41 1.41C7.75 13.93 9.75 13 12 13s4.25.93 5.66 2.34l1.41-1.41C17.26 12.12 14.76 11 12 11zm0 4c-1.66 0-3.16.67-4.24 1.76l4.24 4.24 4.24-4.24C15.16 15.67 13.66 15 12 15z"/>', '#0f172a'),
  link: makePresetSvgDataUrl('<path d="M3.9 12c0-1.71 1.39-3.1 3.1-3.1h4V7H7c-2.76 0-5 2.24-5 5s2.24 5 5 5h4v-1.9H7c-1.71 0-3.1-1.39-3.1-3.1zM8 13h8v-2H8v2zm9-6h-4v1.9h4c1.71 0 3.1 1.39 3.1 3.1s-1.39 3.1-3.1 3.1h-4V17h4c2.76 0 5-2.24 5-5s-2.24-5-5-5z"/>', '#0f172a'),
  star: makePresetSvgDataUrl('<path d="M12 17.27L18.18 21l-1.64-7.03L22 9.24l-7.19-.61L12 2 9.19 8.63 2 9.24l5.46 4.73L5.82 21z"/>', '#eab308'),
  bolt: makePresetSvgDataUrl('<path d="M11 21h-1l1-7H7.5c-.88 0-.33-.75-.31-.78C8.48 10.94 10.42 7.54 13.01 3h1l-1 7h3.5c.49 0 .56.33.47.51l-.07.15C12.97 17.55 11 21 11 21z"/>', '#f59e0b')
};

// -------------------------------------------------------------
// Escaping & Encoding Helpers
// -------------------------------------------------------------
function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function toBase64Utf8(str) {
  const bytes = new TextEncoder().encode(String(str ?? ''));
  let bin = '';
  for (let i = 0; i < bytes.length; i += 1) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin);
}

// ZXing Wi-Fi QR spec: escape \, ;, ,, ", : with a leading backslash (do not escape ')
function escapeWifiField(str) {
  return String(str ?? '').replace(/([\\;,"':])/g, (ch) => (ch === "'" ? ch : '\\' + ch));
}

function unescapeWifiField(str) {
  return String(str ?? '').replace(/\\([\\;,":])/g, '$1');
}

function splitWifiFields(str) {
  const fields = [];
  let cur = '';
  let escaped = false;
  const input = String(str ?? '');
  for (let i = 0; i < input.length; i += 1) {
    const ch = input[i];
    if (escaped) {
      cur += '\\' + ch;
      escaped = false;
    } else if (ch === '\\') {
      escaped = true;
    } else if (ch === ';') {
      fields.push(cur);
      cur = '';
    } else {
      cur += ch;
    }
  }
  if (escaped) cur += '\\';
  if (cur) fields.push(cur);
  return fields;
}

// RFC 2426 vCard value escaping
function escapeVCardValue(str) {
  return String(str ?? '')
    .replace(/\\/g, '\\\\')
    .replace(/\r?\n/g, '\\n')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,');
}

function unescapeVCardValue(str) {
  return String(str ?? '')
    .replace(/\\n/g, '\n')
    .replace(/\\([;,\\])/g, '$1');
}

function getEl(id) {
  return document.getElementById(id);
}

function parseLogoMargin(rawValue) {
  const parsed = Number.parseInt(rawValue, 10);
  return Number.isNaN(parsed) ? 5 : parsed;
}

// -------------------------------------------------------------
// Mode & Subtitle
// -------------------------------------------------------------
function isStandaloneMode() {
  return Boolean((window.VibeRuntime && window.VibeRuntime.isStandalone) || window.__VIBE_STANDALONE__ === true);
}

function updateCollectionSubtitle() {
  const el = getEl('qr-collection-subtitle');
  if (!el) return;
  el.textContent = isStandaloneMode()
    ? 'Bu tarayıcıda (LocalStorage) saklanan özel tasarım QR kodlarınız.'
    : 'Tekil kimlik doğrulama (SSO) ile hesabınıza kaydedilen özel tasarım QR kodlarınız.';
}

function updateCryptoPlaceholder() {
  const typeEl = getEl('crypto-type');
  const addrEl = getEl('crypto-address');
  if (!typeEl || !addrEl) return;
  addrEl.placeholder = CRYPTO_PLACEHOLDERS[typeEl.value] || 'Cüzdan adresiniz';
}

// -------------------------------------------------------------
// Tabs & Safe Payload Builder
// -------------------------------------------------------------
function setTab(tab) {
  currentTab = tab;
  document.querySelectorAll('.tab-btn').forEach((b) => {
    b.className = 'tab-btn py-2 px-3 rounded-xl text-xs font-medium border border-mistral-hairline bg-white hover:bg-mistral-cream text-mistral-slate transition flex flex-col items-center gap-1';
  });
  const activeBtn = getEl('tab-' + tab);
  if (activeBtn) {
    activeBtn.className = 'tab-btn py-2 px-3 rounded-xl text-xs font-medium border border-teal-500 bg-teal-500/20 text-teal-700 transition flex flex-col items-center gap-1';
  }
  document.querySelectorAll('.tab-pane').forEach((p) => p.classList.add('hidden'));
  const activePane = getEl('pane-' + tab);
  if (activePane) activePane.classList.remove('hidden');
  updateQR();
}

function getPayloadState() {
  switch (currentTab) {
    case 'url': {
      const urlVal = (getEl('input-url')?.value || '').trim();
      if (!urlVal) {
        return { valid: false, data: null, reason: 'QR kod oluşturmak için bir URL adresi girin.' };
      }
      return { valid: true, data: urlVal };
    }
    case 'wifi': {
      const ssid = (getEl('wifi-ssid')?.value || '').trim();
      if (!ssid) {
        return { valid: false, data: null, reason: 'Wi-Fi QR kodu için ağ adını (SSID) girin.' };
      }
      const pass = getEl('wifi-pass')?.value || '';
      const type = getEl('wifi-type')?.value || 'WPA';
      const hidden = Boolean(getEl('wifi-hidden')?.checked);
      const escSsid = escapeWifiField(ssid);
      const escPass = type === 'nopass' ? '' : escapeWifiField(pass);
      return { valid: true, data: `WIFI:S:${escSsid};T:${type};P:${escPass};H:${hidden};;` };
    }
    case 'vcard': {
      const fn = (getEl('vc-first')?.value || '').trim();
      const ln = (getEl('vc-last')?.value || '').trim();
      const ph = (getEl('vc-phone')?.value || '').trim();
      const em = (getEl('vc-email')?.value || '').trim();
      const org = (getEl('vc-org')?.value || '').trim();
      const ti = (getEl('vc-title')?.value || '').trim();
      const vu = (getEl('vc-url')?.value || '').trim();
      const va = (getEl('vc-addr')?.value || '').trim();
      if (!fn && !ln && !ph && !em && !org && !ti && !vu && !va) {
        return { valid: false, data: null, reason: 'vCard için en az bir kişi bilgisi girin.' };
      }
      const lines = ['BEGIN:VCARD', 'VERSION:3.0'];
      if (fn || ln) {
        lines.push(`N:${escapeVCardValue(ln)};${escapeVCardValue(fn)};;;`);
        lines.push(`FN:${escapeVCardValue([fn, ln].filter(Boolean).join(' '))}`);
      }
      if (org) lines.push(`ORG:${escapeVCardValue(org)}`);
      if (ti) lines.push(`TITLE:${escapeVCardValue(ti)}`);
      if (ph) lines.push(`TEL:${escapeVCardValue(ph)}`);
      if (em) lines.push(`EMAIL:${escapeVCardValue(em)}`);
      if (vu) lines.push(`URL:${escapeVCardValue(vu)}`);
      if (va) lines.push(`ADR:;;${escapeVCardValue(va)};;;;`);
      lines.push('END:VCARD');
      return { valid: true, data: lines.join('\n') };
    }
    case 'text': {
      const textVal = (getEl('input-text')?.value || '').trim();
      if (!textVal) {
        return { valid: false, data: null, reason: 'QR koda dönüştürmek istediğiniz metni girin.' };
      }
      return { valid: true, data: textVal };
    }
    case 'email': {
      const to = (getEl('mail-to')?.value || '').trim();
      const sub = (getEl('mail-subject')?.value || '').trim();
      const bod = (getEl('mail-body')?.value || '').trim();
      if (!to && !sub && !bod) {
        return { valid: false, data: null, reason: 'Alıcı e-posta adresi girin.' };
      }
      const params = [];
      if (sub) params.push('subject=' + encodeURIComponent(sub));
      if (bod) params.push('body=' + encodeURIComponent(bod));
      return { valid: true, data: params.length ? `mailto:${to}?${params.join('&')}` : `mailto:${to}` };
    }
    case 'crypto': {
      const ctype = getEl('crypto-type')?.value || 'bitcoin';
      const addr = (getEl('crypto-address')?.value || '').trim();
      if (!addr) {
        return { valid: false, data: null, reason: 'Cüzdan adresi girmeden ödeme QR kodu oluşturulmaz.' };
      }
      if (/\s/.test(addr)) {
        return { valid: false, data: null, reason: 'Cüzdan adresi boşluk içeremez.' };
      }
      const amt = (getEl('crypto-amount')?.value || '').trim();
      if (amt && (!/^\d+(?:\.\d+)?$/.test(amt) || Number(amt) <= 0)) {
        return { valid: false, data: null, reason: 'Miktar geçerli bir pozitif sayı olmalıdır (örn. 0.05).' };
      }
      return { valid: true, data: amt ? `${ctype}:${addr}?amount=${encodeURIComponent(amt)}` : `${ctype}:${addr}` };
    }
    default:
      return { valid: false, data: null, reason: 'Geçersiz içerik türü.' };
  }
}

function getPayloadData() {
  return getPayloadState().data;
}

// -------------------------------------------------------------
// Styling, Presets & Logo Controls
// -------------------------------------------------------------
function toggleGradientMode() {
  const isGrad = Boolean(getEl('check-gradient')?.checked);
  const col2 = getEl('col-color-2');
  if (!col2) return;
  if (isGrad) col2.classList.remove('hidden');
  else col2.classList.add('hidden');
}

function syncColorInput(idx) {
  const txtEl = getEl(`color-${idx}-text`);
  const colorEl = getEl(`color-${idx}`);
  if (!txtEl || !colorEl) return;
  const txt = txtEl.value.trim();
  if (/^#[0-9A-F]{6}$/i.test(txt)) {
    colorEl.value = txt;
    updateQR();
  }
}

function applyPreset(c1, c2, bg = '#ffffff') {
  getEl('color-1').value = c1;
  getEl('color-1-text').value = c1;
  getEl('color-2').value = c2;
  getEl('color-2-text').value = c2;
  getEl('check-gradient').checked = true;
  getEl('col-color-2').classList.remove('hidden');
  getEl('bg-mode').value = bg;
  handleBgChange();
  updateQR();
}

function handleBgChange() {
  const bgVal = getEl('bg-mode')?.value || '#ffffff';
  const box = getEl('qr-box-wrapper');
  if (!box) return;
  if (bgVal === 'transparent') {
    box.className = 'p-6 rounded-2xl checkerboard border border-mistral-hairline flex items-center justify-center transition shadow-inner';
  } else if (bgVal === '#0f172a' || bgVal === '#000000') {
    box.className = 'p-6 rounded-2xl bg-mistral-canvas border border-mistral-hairline flex items-center justify-center transition shadow-inner';
  } else {
    box.className = 'p-6 rounded-2xl bg-white border border-mistral-hairline flex items-center justify-center transition shadow-inner';
  }
}

function updatePresetLogoButtons() {
  if (typeof document.querySelectorAll !== 'function') return;
  document.querySelectorAll('button[data-preset-logo]').forEach((btn) => {
    const key = btn.getAttribute('data-preset-logo');
    if (key && key === activePresetKey) {
      btn.className = 'px-3 py-1.5 rounded-xl bg-teal-500/15 border border-teal-500 text-teal-700 font-semibold text-xs flex items-center gap-1.5 transition';
    } else {
      btn.className = 'px-3 py-1.5 rounded-xl bg-white border border-mistral-hairline hover:border-mistral-hairline text-xs flex items-center gap-1.5 transition';
    }
  });
}

function normalizeSvgDataUrl(dataUrl) {
  const raw = String(dataUrl || '');
  if (!/^data:image\/svg\+xml/i.test(raw)) return raw;
  const commaIdx = raw.indexOf(',');
  if (commaIdx === -1) return raw;
  const header = raw.slice(0, commaIdx);
  const body = raw.slice(commaIdx + 1);
  let svgText = '';
  try {
    if (/;base64/i.test(header)) {
      const bin = atob(body);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
      svgText = new TextDecoder('utf-8').decode(bytes);
    } else {
      svgText = decodeURIComponent(body);
    }
  } catch (_) {
    return raw;
  }
  const patched = svgText.replace(/<svg\b([^>]*)>/i, (match, attrs) => {
    let nextAttrs = attrs;
    if (!/\bwidth\s*=/i.test(nextAttrs)) nextAttrs += ' width="128"';
    if (!/\bheight\s*=/i.test(nextAttrs)) nextAttrs += ' height="128"';
    return `<svg${nextAttrs}>`;
  });
  return 'data:image/svg+xml;base64,' + toBase64Utf8(patched);
}

function setPresetLogo(key) {
  currentLogo = presetLogos[key] || null;
  activePresetKey = currentLogo ? key : null;
  updatePresetLogoButtons();
  if (currentLogo) {
    getEl('btn-remove-logo')?.classList.remove('hidden');
    getEl('logo-sliders')?.classList.remove('hidden');
  }
  updateQR();
}

function downscaleLogoDataUrl(dataUrl, callback) {
  if (typeof Image === 'undefined' || typeof document.createElement !== 'function') {
    callback(dataUrl);
    return;
  }
  const img = new Image();
  img.onload = function () {
    const w = img.naturalWidth || img.width;
    const h = img.naturalHeight || img.height;
    if (!w || !h || (w <= MAX_LOGO_DIMENSION && h <= MAX_LOGO_DIMENSION)) {
      callback(dataUrl);
      return;
    }
    const scale = Math.min(MAX_LOGO_DIMENSION / w, MAX_LOGO_DIMENSION / h);
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(w * scale));
    canvas.height = Math.max(1, Math.round(h * scale));
    const ctx = canvas.getContext && canvas.getContext('2d');
    if (!ctx) {
      callback(dataUrl);
      return;
    }
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    try {
      callback(canvas.toDataURL('image/png'));
    } catch (_) {
      callback(dataUrl);
    }
  };
  img.onerror = function () {
    showQrToast('Görsel dosyası okunamadı.', true);
  };
  img.src = dataUrl;
}

function handleFileUpload(event) {
  const file = event && event.target && event.target.files ? event.target.files[0] : null;
  if (!file) return;
  if (!file.type || !file.type.startsWith('image/')) {
    event.target.value = '';
    showQrToast('Lütfen yalnızca geçerli bir görsel dosyası (PNG, JPG, SVG, WebP) seçin.', true);
    return;
  }
  const isSvg = file.type === 'image/svg+xml' || /\.svg$/i.test(file.name || '');
  if (isSvg && file.size > MAX_LOGO_SVG_BYTES) {
    event.target.value = '';
    showQrToast('SVG logo dosyası en fazla 64 KB olabilir.', true);
    return;
  }
  const reader = new FileReader();
  reader.onerror = function () {
    showQrToast('Logo dosyası okunamadı.', true);
  };
  reader.onload = function (e) {
    const result = e.target.result;
    const apply = (finalUrl) => {
      currentLogo = finalUrl;
      activePresetKey = null;
      updatePresetLogoButtons();
      getEl('btn-remove-logo')?.classList.remove('hidden');
      getEl('logo-sliders')?.classList.remove('hidden');
      updateQR();
    };
    if (isSvg) apply(normalizeSvgDataUrl(result));
    else downscaleLogoDataUrl(result, apply);
  };
  reader.readAsDataURL(file);
}

function removeLogo() {
  currentLogo = null;
  activePresetKey = null;
  updatePresetLogoButtons();
  const fileEl = getEl('file-logo');
  if (fileEl) fileEl.value = '';
  getEl('btn-remove-logo')?.classList.add('hidden');
  getEl('logo-sliders')?.classList.add('hidden');
  updateQR();
}

function setActionButtonsDisabled(disabled) {
  ['btn-dl-png', 'btn-dl-svg', 'btn-copy', 'btn-save-qr'].forEach((id) => {
    const btn = getEl(id);
    if (!btn) return;
    btn.disabled = disabled;
    if (disabled) btn.classList.add('qr-btn-disabled');
    else btn.classList.remove('qr-btn-disabled');
  });
}

function buildQROptions(customSize = 280, dataOverride = null, renderType = 'canvas') {
  const data = dataOverride !== null ? dataOverride : getPayloadData();
  const dotsType = getEl('opt-dots-type')?.value || 'rounded';
  const csType = getEl('opt-corners-square-type')?.value || 'extra-rounded';
  const cdType = getEl('opt-corners-dot-type')?.value || 'dot';
  const ecLevel = document.querySelector('input[name="ec-level"]:checked')?.value || 'Q';

  const isGrad = Boolean(getEl('check-gradient')?.checked);
  const c1 = getEl('color-1')?.value || '#14b8a6';
  const c2 = getEl('color-2')?.value || '#6366f1';
  const bg = getEl('bg-mode')?.value || '#ffffff';

  const c1Text = getEl('color-1-text');
  const c2Text = getEl('color-2-text');
  if (c1Text) c1Text.value = c1;
  if (c2Text) c2Text.value = c2;

  const dotsOptions = { type: dotsType };
  if (isGrad) {
    dotsOptions.gradient = {
      type: 'linear',
      rotation: 45,
      colorStops: [
        { offset: 0, color: c1 },
        { offset: 1, color: c2 }
      ]
    };
  } else {
    dotsOptions.color = c1;
  }

  const cornersSquareOptions = { type: csType, color: c1 };
  const cornersDotOptions = { type: cdType, color: isGrad ? c2 : c1 };

  const lSizeParsed = Number.parseFloat(getEl('logo-size')?.value);
  const lSize = Number.isNaN(lSizeParsed) ? 0.35 : lSizeParsed;
  const lMargin = parseLogoMargin(getEl('logo-margin')?.value);

  const imageOptions = {
    hideBackgroundDots: true,
    margin: lMargin,
    imageSize: lSize
  };
  if (currentLogo && !/^data:|^blob:/i.test(currentLogo)) {
    imageOptions.crossOrigin = 'anonymous';
  }

  return {
    width: customSize,
    height: customSize,
    type: renderType,
    data: data,
    image: currentLogo || undefined,
    dotsOptions: dotsOptions,
    cornersSquareOptions: cornersSquareOptions,
    cornersDotOptions: cornersDotOptions,
    backgroundOptions: {
      color: bg === 'transparent' ? 'transparent' : bg
    },
    imageOptions: imageOptions,
    qrOptions: {
      errorCorrectionLevel: ecLevel
    }
  };
}

function showPreviewMessage(msg, badgeText) {
  const container = getEl('qr-canvas-container');
  const emptyEl = getEl('qr-empty-state');
  const badgeEl = getEl('qr-byte-badge');
  if (container) container.replaceChildren();
  qrCodeInstance = null;
  if (emptyEl) {
    emptyEl.textContent = msg;
    emptyEl.classList.remove('hidden');
  }
  if (badgeEl) badgeEl.textContent = badgeText;
}

function updateQR() {
  const container = getEl('qr-canvas-container');
  const emptyEl = getEl('qr-empty-state');
  const badgeEl = getEl('qr-byte-badge');
  if (!container) return;

  const c1 = getEl('color-1')?.value || '#14b8a6';
  const c2 = getEl('color-2')?.value || '#6366f1';
  const c1Text = getEl('color-1-text');
  const c2Text = getEl('color-2-text');
  if (c1Text) c1Text.value = c1;
  if (c2Text) c2Text.value = c2;

  const state = getPayloadState();
  setActionButtonsDisabled(!state.valid);

  if (!state.valid) {
    showPreviewMessage(state.reason || 'Geçerli bir içerik girin.', currentTab === 'crypto' ? 'Adres Gerekli' : 'Veri Gerekli');
    return;
  }

  if (typeof QRCodeStyling === 'undefined') {
    showPreviewMessage('QR çizim kütüphanesi yüklenemedi. İnternet bağlantınızı kontrol edip sayfayı yenileyin.', 'Hata');
    return;
  }

  if (emptyEl) emptyEl.classList.add('hidden');
  const options = buildQROptions(260, state.data, 'canvas');

  // Recreate instance so removing a logo or disabling gradient never leaves stale renderer state
  qrCodeInstance = new QRCodeStyling(options);
  container.replaceChildren();
  qrCodeInstance.append(container);

  const byteCount = new TextEncoder().encode(state.data).length;
  if (badgeEl) badgeEl.textContent = byteCount + ' Bayt';
}

function downloadQR(format) {
  const state = getPayloadState();
  if (!state.valid) {
    showQrToast(state.reason || 'İndirmek için geçerli bir içerik girin.', true);
    return;
  }
  if (typeof QRCodeStyling === 'undefined') {
    showQrToast('QR çizim kütüphanesi yüklenemedi.', true);
    return;
  }
  const size = Number.parseInt(getEl('export-size')?.value, 10) || 1000;
  const highResOptions = buildQROptions(size, state.data, format === 'svg' ? 'svg' : 'canvas');
  const downloader = new QRCodeStyling(highResOptions);
  showQrToast('QR Kod ' + String(format).toUpperCase() + ' olarak indiriliyor...');
  downloader.download({
    name: 'qr-studio-' + currentTab + '-' + Date.now(),
    extension: format
  });
}

function copyQrToClipboard() {
  const state = getPayloadState();
  if (!state.valid) {
    showQrToast(state.reason || 'Kopyalamak için geçerli bir içerik girin.', true);
    return;
  }
  if (typeof QRCodeStyling === 'undefined') {
    showQrToast('QR çizim kütüphanesi yüklenemedi.', true);
    return;
  }
  if (!(navigator.clipboard && window.ClipboardItem)) {
    showQrToast('Bu tarayıcı veya bağlantı görsel pano kopyalamayı desteklemiyor. PNG indirebilirsiniz.', true);
    return;
  }
  const options = buildQROptions(600, state.data, 'canvas');
  const cCode = new QRCodeStyling(options);
  cCode.getRawData('png').then((blob) => {
    if (!blob) {
      showQrToast('QR görseli oluşturulamadı.', true);
      return;
    }
    return navigator.clipboard.write([
      new ClipboardItem({ 'image/png': blob })
    ]).then(() => {
      showQrToast('QR Kod panoya kopyalandı!');
    });
  }).catch(() => {
    showQrToast('Panoya kopyalama başarısız oldu.', true);
  });
}

// -------------------------------------------------------------
// Toast & Native <dialog> Helpers (Modern Web Guidance)
// -------------------------------------------------------------
function showQrToast(msg, isError = false) {
  const toast = getEl('status-toast');
  if (!toast) return;
  toast.textContent = String(msg ?? '');
  toast.classList.remove('hidden', 'qr-toast-success', 'qr-toast-error');
  toast.classList.add(isError ? 'qr-toast-error' : 'qr-toast-success');
  if (qrToastTimer) clearTimeout(qrToastTimer);
  qrToastTimer = setTimeout(() => {
    toast.classList.add('hidden');
    qrToastTimer = null;
  }, 3500);
}

function showToast(msg, isError = false) {
  showQrToast(msg, isError);
}

function bindDialogLightDismissFallback(dialog) {
  if (!dialog || dialog._qrLightDismissBound) return;
  if (typeof HTMLDialogElement !== 'undefined' && 'closedBy' in HTMLDialogElement.prototype) return;
  dialog._qrLightDismissBound = true;
  const outside = (e) => {
    const r = dialog.getBoundingClientRect();
    return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
  };
  let pressedOutside = false;
  dialog.addEventListener('pointerdown', (e) => { pressedOutside = outside(e); });
  dialog.addEventListener('pointerup', (e) => { if (pressedOutside && outside(e)) dialog.close(); });
}

function openSaveTitleDialog(defaultTitle) {
  const dialog = getEl('qr-save-dialog');
  const input = getEl('qr-save-title-input');
  if (!dialog || !input || typeof dialog.showModal !== 'function') {
    const fallback = typeof window.prompt === 'function'
      ? window.prompt('Bu QR kodu için bir başlık girin:', defaultTitle)
      : defaultTitle;
    if (fallback === null) return Promise.resolve(null);
    const trimmed = String(fallback).trim();
    return Promise.resolve(trimmed || null);
  }
  bindDialogLightDismissFallback(dialog);
  input.value = defaultTitle;
  dialog.returnValue = '';
  return new Promise((resolve) => {
    const onClose = () => {
      const rv = dialog.returnValue;
      dialog.returnValue = '';
      if (rv === 'save') {
        const trimmed = input.value.trim();
        resolve(trimmed || null);
      } else {
        resolve(null);
      }
    };
    dialog.addEventListener('close', onClose, { once: true });
    dialog.showModal();
  });
}

function openConfirmDialog(title, message, confirmLabel = 'Sil') {
  const dialog = getEl('qr-confirm-dialog');
  const titleEl = getEl('qr-confirm-dialog-title');
  const msgEl = getEl('qr-confirm-dialog-message');
  const submitEl = getEl('qr-confirm-dialog-submit');
  if (!dialog || !msgEl || typeof dialog.showModal !== 'function') {
    return Promise.resolve(typeof window.confirm === 'function' ? window.confirm(message) : true);
  }
  bindDialogLightDismissFallback(dialog);
  if (titleEl) titleEl.textContent = title;
  msgEl.textContent = message;
  if (submitEl) submitEl.textContent = confirmLabel;
  dialog.returnValue = '';
  return new Promise((resolve) => {
    const onClose = () => {
      const rv = dialog.returnValue;
      dialog.returnValue = '';
      resolve(rv === 'confirm');
    };
    dialog.addEventListener('close', onClose, { once: true });
    dialog.showModal();
  });
}

// -------------------------------------------------------------
// Dual-Mode Storage: Standalone LocalStorage <-> Monorepo DB API
// -------------------------------------------------------------
function getAuthHeader() {
  try {
    const t = (typeof localStorage !== 'undefined' && localStorage.getItem('vibe_token')) || '';
    return t ? { Authorization: 'Bearer ' + t } : {};
  } catch (_) {
    return {};
  }
}

function readStandaloneStorage() {
  try {
    if (window.VibeRuntime && window.VibeRuntime.storage && typeof window.VibeRuntime.storage.get === 'function') {
      const val = window.VibeRuntime.storage.get(QR_DB_APP_ID, QR_DB_KEY, null);
      if (Array.isArray(val)) return val;
    } else if (typeof localStorage !== 'undefined') {
      const raw = localStorage.getItem(STANDALONE_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return parsed;
      }
    }
  } catch (_) {}
  return null;
}

async function writeStandaloneStorage(list) {
  try {
    if (window.VibeRuntime && window.VibeRuntime.storage && typeof window.VibeRuntime.storage.set === 'function') {
      const ok = await window.VibeRuntime.storage.set(QR_DB_APP_ID, QR_DB_KEY, list);
      if (!ok) {
        return { ok: false, error: 'Tarayıcı depolama alanı (LocalStorage) dolu veya yazılamıyor. Özel logoyu küçültün veya eski kayıtları temizleyin.' };
      }
      return { ok: true };
    }
    localStorage.setItem(STANDALONE_STORAGE_KEY, JSON.stringify(list));
    return { ok: true };
  } catch (_) {
    return { ok: false, error: 'Tarayıcı depolama alanı (LocalStorage) dolu veya yazılamıyor. Özel logoyu küçültün veya eski kayıtları temizleyin.' };
  }
}

async function migrateLegacyQrs() {
  try {
    if (typeof localStorage === 'undefined') return;
    const legacyRaw = localStorage.getItem(LEGACY_STORAGE_KEY);
    if (!legacyRaw) return;
    let legacy;
    try {
      legacy = JSON.parse(legacyRaw);
    } catch (_) {
      localStorage.removeItem(LEGACY_STORAGE_KEY);
      return;
    }
    if (Array.isArray(legacy) && legacy.length > 0 && savedQrsCache.length === 0) {
      const res = await persistSavedQrs(legacy);
      if (res.ok) {
        savedQrsCache = legacy;
        localStorage.removeItem(LEGACY_STORAGE_KEY);
      }
    } else {
      localStorage.removeItem(LEGACY_STORAGE_KEY);
    }
  } catch (_) {}
}

async function loadSavedQrs() {
  updateCollectionSubtitle();
  if (isStandaloneMode()) {
    const stored = readStandaloneStorage();
    savedQrsCache = Array.isArray(stored) ? stored : [];
    await migrateLegacyQrs();
    renderSavedQrs();
    return savedQrsCache;
  }

  try {
    const res = await fetch('/api/user-data/' + QR_DB_APP_ID, { headers: getAuthHeader(), credentials: 'include' });
    if (res.ok) {
      const json = await res.json();
      if (json && json.success && json.data && Array.isArray(json.data[QR_DB_KEY])) {
        savedQrsCache = json.data[QR_DB_KEY];
      }
    }
    await migrateLegacyQrs();
  } catch (e) {
    console.warn('[QR Studio] Koleksiyon veritabanından alınamadı:', e && e.message);
  }
  renderSavedQrs();
  return savedQrsCache;
}

async function persistSavedQrs(nextList) {
  if (isStandaloneMode()) {
    return writeStandaloneStorage(nextList);
  }
  try {
    const res = await fetch('/api/user-data/' + QR_DB_APP_ID, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...getAuthHeader() },
      credentials: 'include',
      body: JSON.stringify({ key: QR_DB_KEY, value: nextList })
    });
    if (res.status === 401) {
      return { ok: false, error: 'Koleksiyonunuzun kaydedilmesi için giriş yapmanız gerekiyor.' };
    }
    if (res.status === 413) {
      return { ok: false, error: 'Koleksiyon boyutu sunucu sınırını (16 KB) aşıyor. Özel logoyu kaldırın veya eski kayıtları temizleyin.' };
    }
    if (!res.ok) {
      return { ok: false, error: 'Sunucuya kaydedilemedi (HTTP ' + res.status + ').' };
    }
    return { ok: true };
  } catch (e) {
    console.error('[QR Studio] Veritabanına kaydedilemedi:', e && e.message);
    return { ok: false, error: 'Sunucuya ulaşılamadı. Bağlantınızı kontrol edip tekrar deneyin.' };
  }
}

async function clearPersistedQrs() {
  if (isStandaloneMode()) {
    try {
      if (window.VibeRuntime && window.VibeRuntime.storage && typeof window.VibeRuntime.storage.remove === 'function') {
        await window.VibeRuntime.storage.remove(QR_DB_APP_ID, QR_DB_KEY);
      } else if (typeof localStorage !== 'undefined') {
        localStorage.removeItem(STANDALONE_STORAGE_KEY);
      }
      if (typeof localStorage !== 'undefined') {
        localStorage.removeItem(LEGACY_STORAGE_KEY);
      }
      return { ok: true };
    } catch (_) {
      return { ok: false, error: 'Tarayıcı depolama alanı temizlenemedi.' };
    }
  }
  try {
    const res = await fetch('/api/user-data/' + QR_DB_APP_ID + '/' + QR_DB_KEY, {
      method: 'DELETE',
      headers: getAuthHeader(),
      credentials: 'include'
    });
    if (res.status === 401) {
      return { ok: false, error: 'Koleksiyonu temizlemek için giriş yapmanız gerekiyor.' };
    }
    if (!res.ok) {
      return { ok: false, error: 'Koleksiyon sunucuda temizlenemedi (HTTP ' + res.status + ').' };
    }
    return { ok: true };
  } catch (_) {
    return { ok: false, error: 'Sunucuya ulaşılamadı. Koleksiyon temizlenemedi.' };
  }
}

function getSavedQrs() {
  return savedQrsCache;
}

async function saveCurrentQR() {
  const state = getPayloadState();
  if (!state.valid) {
    showQrToast(state.reason || 'Kaydetmek için geçerli bir içerik girin.', true);
    return false;
  }

  const defaultTitle = currentTab.toUpperCase() + ' QR ' + new Date().toLocaleDateString('tr-TR');
  const title = await openSaveTitleDialog(defaultTitle);
  if (!title) return false;

  const item = {
    id: 'qr_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
    title: title,
    tab: currentTab,
    data: state.data,
    formData: {
      url: getEl('input-url')?.value || '',
      wifi: {
        ssid: getEl('wifi-ssid')?.value || '',
        pass: getEl('wifi-pass')?.value || '',
        type: getEl('wifi-type')?.value || 'WPA',
        hidden: Boolean(getEl('wifi-hidden')?.checked)
      },
      vcard: {
        first: getEl('vc-first')?.value || '',
        last: getEl('vc-last')?.value || '',
        phone: getEl('vc-phone')?.value || '',
        email: getEl('vc-email')?.value || '',
        org: getEl('vc-org')?.value || '',
        title: getEl('vc-title')?.value || '',
        url: getEl('vc-url')?.value || '',
        addr: getEl('vc-addr')?.value || ''
      },
      text: getEl('input-text')?.value || '',
      email: {
        to: getEl('mail-to')?.value || '',
        sub: getEl('mail-subject')?.value || '',
        body: getEl('mail-body')?.value || ''
      },
      crypto: {
        type: getEl('crypto-type')?.value || 'bitcoin',
        address: getEl('crypto-address')?.value || '',
        amount: getEl('crypto-amount')?.value || ''
      }
    },
    color1: getEl('color-1')?.value || '#14b8a6',
    color2: getEl('color-2')?.value || '#6366f1',
    isGrad: Boolean(getEl('check-gradient')?.checked),
    bg: getEl('bg-mode')?.value || '#ffffff',
    dotsType: getEl('opt-dots-type')?.value || 'rounded',
    cornersSquareType: getEl('opt-corners-square-type')?.value || 'extra-rounded',
    cornersDotType: getEl('opt-corners-dot-type')?.value || 'dot',
    ecLevel: document.querySelector('input[name="ec-level"]:checked')?.value || 'Q',
    logo: activePresetKey ? ('preset:' + activePresetKey) : (currentLogo || null),
    logoSize: getEl('logo-size')?.value ?? '0.35',
    logoMargin: getEl('logo-margin')?.value ?? '5',
    date: new Date().toLocaleString('tr-TR')
  };

  const nextList = [item, ...savedQrsCache];
  const result = await persistSavedQrs(nextList);
  if (!result.ok) {
    showQrToast(result.error || 'Kayıt başarısız oldu.', true);
    return false;
  }

  savedQrsCache = nextList;
  renderSavedQrs();
  showQrToast('"' + title + '" tüm bilgileriyle koleksiyonunuza kaydedildi!');
  return true;
}

function renderSavedQrs() {
  const grid = getEl('saved-qrs-grid');
  const empty = getEl('saved-qrs-empty');
  if (!grid || !empty) return;
  const qrs = getSavedQrs();

  if (qrs.length === 0) {
    grid.replaceChildren();
    empty.classList.remove('hidden');
    return;
  }

  empty.classList.add('hidden');
  const html = qrs.map((qr) => {
    const encodedId = toBase64Utf8(qr.id);
    const safeTab = escapeHtml(qr.tab);
    const safeDate = escapeHtml(qr.date);
    const safeTitle = escapeHtml(qr.title);
    const safeData = escapeHtml(qr.data);
    return `
      <div class="p-4 rounded-xl bg-white border border-mistral-hairline hover:border-teal-500/50 transition flex flex-col justify-between">
        <div>
          <div class="flex items-center justify-between mb-2">
            <span class="px-2 py-0.5 rounded text-[10px] font-semibold bg-teal-500/20 text-teal-700 uppercase">${safeTab}</span>
            <span class="text-[10px] text-mistral-stone">${safeDate}</span>
          </div>
          <h4 class="font-semibold text-sm text-mistral-ink mb-1 truncate">${safeTitle}</h4>
          <p class="text-xs text-mistral-slate font-mono truncate mb-4">${safeData}</p>
        </div>
        <div class="flex items-center justify-between gap-2 pt-3 border-t border-mistral-hairline">
          <button type="button" data-vibe-onclick="restoreSavedQR|s:${encodedId}" class="text-xs px-2.5 py-1.5 rounded-lg bg-teal-600/30 hover:bg-teal-600/50 text-teal-700 font-medium transition">
            Yükle &amp; Düzenle
          </button>
          <button type="button" data-vibe-onclick="deleteSavedQR|s:${encodedId}" class="text-xs text-mistral-stone hover:text-rose-400 transition">
            Sil
          </button>
        </div>
      </div>
    `;
  }).join('');

  if (typeof window.vibeSetHTML === 'function') {
    window.vibeSetHTML(grid, html);
  } else {
    grid.innerHTML = html;
  }
}

function restoreLegacyFields(qr) {
  const data = String(qr.data || '');
  if (qr.tab === 'url') {
    getEl('input-url').value = data;
  } else if (qr.tab === 'text') {
    getEl('input-text').value = data;
  } else if (qr.tab === 'wifi') {
    const parts = splitWifiFields(data);
    parts.forEach((p) => {
      if (p.startsWith('WIFI:S:') || p.startsWith('S:')) {
        getEl('wifi-ssid').value = unescapeWifiField(p.replace(/^WIFI:S:|^S:/, ''));
      } else if (p.startsWith('T:')) {
        getEl('wifi-type').value = p.substring(2);
      } else if (p.startsWith('P:')) {
        getEl('wifi-pass').value = unescapeWifiField(p.substring(2));
      } else if (p.startsWith('H:')) {
        getEl('wifi-hidden').checked = p.substring(2) === 'true';
      }
    });
  } else if (qr.tab === 'email') {
    if (/^mailto:/i.test(data)) {
      const stripped = data.replace(/^mailto:/i, '');
      const qIdx = stripped.indexOf('?');
      const toPart = qIdx === -1 ? stripped : stripped.slice(0, qIdx);
      const params = qIdx === -1 ? new URLSearchParams() : new URLSearchParams(stripped.slice(qIdx + 1));
      getEl('mail-to').value = toPart;
      getEl('mail-subject').value = params.get('subject') || '';
      getEl('mail-body').value = params.get('body') || '';
    } else {
      data.split(';').forEach((p) => {
        if (p.startsWith('MATMSG:TO:') || p.startsWith('TO:')) {
          getEl('mail-to').value = p.replace(/^MATMSG:TO:|^TO:/, '');
        } else if (p.startsWith('SUB:')) {
          getEl('mail-subject').value = p.substring(4);
        } else if (p.startsWith('BODY:')) {
          getEl('mail-body').value = p.substring(5);
        }
      });
    }
  } else if (qr.tab === 'crypto') {
    const colonIdx = data.indexOf(':');
    if (colonIdx > 0) {
      const cType = data.slice(0, colonIdx);
      const rest = data.slice(colonIdx + 1);
      const qIdx = rest.indexOf('?');
      const addrPart = qIdx === -1 ? rest : rest.slice(0, qIdx);
      const params = qIdx === -1 ? new URLSearchParams() : new URLSearchParams(rest.slice(qIdx + 1));
      getEl('crypto-type').value = cType;
      getEl('crypto-address').value = addrPart;
      getEl('crypto-amount').value = params.get('amount') || '';
    }
  } else if (qr.tab === 'vcard') {
    const lines = data.split(/\r?\n|\\n/);
    lines.forEach((rawLine) => {
      const line = rawLine.trim();
      if (line.startsWith('FN:')) {
        const nameParts = unescapeVCardValue(line.substring(3).trim()).split(/\s+/);
        getEl('vc-first').value = nameParts[0] || '';
        getEl('vc-last').value = nameParts.slice(1).join(' ') || '';
      } else if (line.startsWith('TEL')) {
        getEl('vc-phone').value = unescapeVCardValue(line.split(':').slice(1).join(':').trim());
      } else if (line.startsWith('EMAIL')) {
        getEl('vc-email').value = unescapeVCardValue(line.split(':').slice(1).join(':').trim());
      } else if (line.startsWith('ORG:')) {
        getEl('vc-org').value = unescapeVCardValue(line.substring(4).trim());
      } else if (line.startsWith('TITLE:')) {
        getEl('vc-title').value = unescapeVCardValue(line.substring(6).trim());
      } else if (line.startsWith('URL:')) {
        getEl('vc-url').value = unescapeVCardValue(line.substring(4).trim());
      } else if (line.startsWith('ADR')) {
        const adrParts = line.split(':;;');
        if (adrParts.length > 1) {
          getEl('vc-addr').value = unescapeVCardValue(adrParts[1].replace(/;+$/, '').trim());
        }
      }
    });
  }
}

function restoreSavedQR(id) {
  const qrs = getSavedQrs();
  const qr = qrs.find((q) => q.id === id);
  if (!qr) return false;

  setTab(qr.tab);

  if (qr.formData) {
    if (qr.tab === 'url') {
      getEl('input-url').value = qr.formData.url || qr.data || '';
    } else if (qr.tab === 'wifi') {
      getEl('wifi-ssid').value = qr.formData.wifi?.ssid || '';
      getEl('wifi-pass').value = qr.formData.wifi?.pass || '';
      getEl('wifi-type').value = qr.formData.wifi?.type || 'WPA';
      getEl('wifi-hidden').checked = Boolean(qr.formData.wifi?.hidden);
    } else if (qr.tab === 'vcard') {
      getEl('vc-first').value = qr.formData.vcard?.first || '';
      getEl('vc-last').value = qr.formData.vcard?.last || '';
      getEl('vc-phone').value = qr.formData.vcard?.phone || '';
      getEl('vc-email').value = qr.formData.vcard?.email || '';
      getEl('vc-org').value = qr.formData.vcard?.org || '';
      getEl('vc-title').value = qr.formData.vcard?.title || '';
      getEl('vc-url').value = qr.formData.vcard?.url || '';
      getEl('vc-addr').value = qr.formData.vcard?.addr || '';
    } else if (qr.tab === 'text') {
      getEl('input-text').value = qr.formData.text || qr.data || '';
    } else if (qr.tab === 'email') {
      getEl('mail-to').value = qr.formData.email?.to || '';
      getEl('mail-subject').value = qr.formData.email?.sub || '';
      getEl('mail-body').value = qr.formData.email?.body || '';
    } else if (qr.tab === 'crypto') {
      getEl('crypto-type').value = qr.formData.crypto?.type || 'bitcoin';
      getEl('crypto-address').value = qr.formData.crypto?.address || '';
      getEl('crypto-amount').value = qr.formData.crypto?.amount || '';
    }
  } else if (qr.data) {
    restoreLegacyFields(qr);
  }

  if (qr.color1) {
    getEl('color-1').value = qr.color1;
    getEl('color-1-text').value = qr.color1;
  }
  if (qr.color2) {
    getEl('color-2').value = qr.color2;
    getEl('color-2-text').value = qr.color2;
  }
  if (qr.isGrad !== undefined) getEl('check-gradient').checked = Boolean(qr.isGrad);
  if (qr.bg) getEl('bg-mode').value = qr.bg;

  if (qr.dotsType) getEl('opt-dots-type').value = qr.dotsType;
  if (qr.cornersSquareType) getEl('opt-corners-square-type').value = qr.cornersSquareType;
  if (qr.cornersDotType) getEl('opt-corners-dot-type').value = qr.cornersDotType;

  if (qr.ecLevel) {
    const ecRadio = document.querySelector('input[name="ec-level"][value="' + qr.ecLevel + '"]');
    if (ecRadio) ecRadio.checked = true;
  }

  let resolvedLogo = null;
  let resolvedPreset = null;
  if (typeof qr.logo === 'string' && qr.logo.startsWith('preset:')) {
    const key = qr.logo.slice(7);
    if (presetLogos[key]) {
      resolvedPreset = key;
      resolvedLogo = presetLogos[key];
    }
  } else if (qr.logo) {
    resolvedLogo = qr.logo;
    resolvedPreset = Object.keys(presetLogos).find((k) => presetLogos[k] === qr.logo) || null;
  }

  if (resolvedLogo) {
    currentLogo = resolvedLogo;
    activePresetKey = resolvedPreset;
    updatePresetLogoButtons();
    getEl('btn-remove-logo')?.classList.remove('hidden');
    getEl('logo-sliders')?.classList.remove('hidden');
    if (qr.logoSize !== undefined && qr.logoSize !== null) {
      const sizeStr = String(qr.logoSize);
      getEl('logo-size').value = sizeStr;
      getEl('lbl-logo-size').textContent = sizeStr;
    }
    if (qr.logoMargin !== undefined && qr.logoMargin !== null) {
      const marginStr = String(qr.logoMargin);
      getEl('logo-margin').value = marginStr;
      getEl('lbl-logo-margin').textContent = marginStr;
    }
  } else {
    removeLogo();
  }

  updateCryptoPlaceholder();
  handleBgChange();
  toggleGradientMode();
  updateQR();
  if (typeof window.scrollTo === 'function') {
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }
  showQrToast('"' + qr.title + '" tüm alanlarıyla yüklendi!');
  return true;
}

async function deleteSavedQR(id) {
  const target = savedQrsCache.find((q) => q.id === id);
  if (!target) return false;
  const confirmed = await openConfirmDialog(
    'QR Kodunu Sil',
    '"' + target.title + '" kaydını koleksiyonunuzdan silmek istediğinize emin misiniz?',
    'Sil'
  );
  if (!confirmed) return false;

  const nextList = savedQrsCache.filter((q) => q.id !== id);
  const result = await persistSavedQrs(nextList);
  if (!result.ok) {
    showQrToast(result.error || 'Kayıt silinemedi.', true);
    return false;
  }

  savedQrsCache = nextList;
  renderSavedQrs();
  showQrToast('"' + target.title + '" koleksiyondan silindi.');
  return true;
}

async function clearAllSavedQrs() {
  if (savedQrsCache.length === 0) return false;
  const confirmed = await openConfirmDialog(
    'Koleksiyonu Temizle',
    'Tüm kayıtlı QR kodlarını silmek istediğinize emin misiniz? Bu işlem geri alınamaz.',
    'Tümünü Sil'
  );
  if (!confirmed) return false;

  const result = await clearPersistedQrs();
  if (!result.ok) {
    showQrToast(result.error || 'Koleksiyon temizlenemedi.', true);
    return false;
  }

  savedQrsCache = [];
  renderSavedQrs();
  showQrToast('Tüm kayıtlı QR kodları temizlendi.');
  return true;
}

function loadUserSavedQrs(user) {
  if (isStandaloneMode() || !user) return;
  const badge = getEl('qr-user-badge');
  const nameEl = getEl('qr-user-name');
  if (badge && nameEl) {
    badge.classList.remove('hidden');
    badge.classList.add('flex');
    const name = user.user_metadata?.full_name || user.email || 'Kullanıcı';
    nameEl.textContent = name + ' Koleksiyonu';
  }
}

function initQRStudio() {
  if (qrInitialized) return;
  qrInitialized = true;
  updateCollectionSubtitle();
  updateCryptoPlaceholder();
  handleBgChange();
  updateQR();
  loadSavedQrs();
}

// Explicit exports for VibeDelegate (strict CSP) and automated tests
window.setTab = setTab;
window.updateQR = updateQR;
window.toggleGradientMode = toggleGradientMode;
window.syncColorInput = syncColorInput;
window.applyPreset = applyPreset;
window.handleBgChange = handleBgChange;
window.setPresetLogo = setPresetLogo;
window.handleFileUpload = handleFileUpload;
window.removeLogo = removeLogo;
window.downloadQR = downloadQR;
window.copyQrToClipboard = copyQrToClipboard;
window.saveCurrentQR = saveCurrentQR;
window.restoreSavedQR = restoreSavedQR;
window.deleteSavedQR = deleteSavedQR;
window.clearAllSavedQrs = clearAllSavedQrs;
window.updateCryptoPlaceholder = updateCryptoPlaceholder;
window.loadUserSavedQrs = loadUserSavedQrs;
window.__QR_STUDIO_API__ = {
  escapeHtml,
  escapeWifiField,
  unescapeWifiField,
  splitWifiFields,
  escapeVCardValue,
  unescapeVCardValue,
  getPayloadState,
  getPayloadData,
  getSavedQrs,
  loadSavedQrs,
  isStandaloneMode,
  toBase64Utf8,
  presetLogos,
  normalizeSvgDataUrl,
  initQRStudio
};

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initQRStudio, { once: true });
} else {
  initQRStudio();
}
