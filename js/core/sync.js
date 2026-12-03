/* =========================================================================
   sync.js · Sincronización opcional entre dispositivos con Firebase
   -------------------------------------------------------------------------
   Cómo funciona (simple y sin backend propio):

   - Cada dispositivo elige el MISMO "código de sincronización" (una especie
     de contraseña). Los datos se guardan en Firebase Realtime Database bajo
     la ruta  mis-gastos/<código> .
   - Cuando cambiás algo localmente, se combina con la nube en una transacción
     (con un pequeño retraso/debounce).
   - Cuando otro dispositivo cambia algo, este se entera en vivo y lo aplica.
   - Resolución de conflictos: merge por ítem usando el `updatedAt` de cada
     entidad y los tombstones de borrado. Dos altas distintas se conservan;
     solo si se edita el mismo registro gana la versión más nueva.

   El SDK de Firebase NO se carga hasta que la sincronización está activada,
   así la app sigue siendo liviana y funciona sin internet.

   Si `window.FIREBASE_CONFIG.databaseURL` está vacío, todo esto queda inerte.
   ========================================================================= */
window.App = window.App || {};

(function (App) {
  'use strict';

  var Utils = App.Utils;
  var UI = App.UI;
  var Store = App.Store;

  var SETTINGS_KEY = 'gastos-estudiante:sync';
  var WELCOME_KEY = 'gastos-estudiante:welcome';
  var LAST_SYNC_KEY = 'gastos-estudiante:last-sync';
  var SDK_VERSION = '10.12.2';
  var SDK_BASE = 'https://www.gstatic.com/firebasejs/' + SDK_VERSION + '/';

  var settings = { enabled: false, code: '' };
  var status = 'off'; // off | connecting | syncing | synced | error
  var ref = null;     // referencia de Realtime Database
  var sdkPromise = null;
  var inFlight = false; // hay una transacción en curso
  var queued = false;   // llegó otro cambio mientras sincronizábamos
  var lastSyncAt = 0;   // última sincronización exitosa

  /* --- Estado interno ---------------------------------------------------- */

  function loadSettings() {
    try {
      var raw = JSON.parse(localStorage.getItem(SETTINGS_KEY));
      if (raw && typeof raw === 'object') {
        settings.enabled = !!raw.enabled;
        settings.code = String(raw.code || '');
      }
    } catch (e) { /* sin datos guardados */ }
  }

  function saveSettings() {
    try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings)); } catch (e) { /* modo privado */ }
  }

  /** ¿Hay configuración de Firebase cargada? */
  function isConfigured() {
    return !!(window.FIREBASE_CONFIG && window.FIREBASE_CONFIG.databaseURL);
  }

  /** Normaliza el código: sin acentos ni caracteres prohibidos en claves. */
  function sanitizeCode(value) {
    return String(value || '')
      .normalize('NFD').replace(/[\u0300-\u036f]/g, '') // quita acentos
      .trim()
      .toLowerCase()
      .replace(/[.#$\[\]/\s]+/g, '-')
      .replace(/-+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 64);
  }

  /* --- Códigos: el "usuario" de cada persona ------------------------------ */

  // Palabras sin acentos para que el código siempre pase las reglas de Firebase.
  var CODE_WORDS = ['lupa', 'mate', 'torre', 'luna', 'viento', 'sol', 'rio', 'cafe',
    'bici', 'tango', 'cielo', 'pan', 'sur', 'lago', 'fuego', 'nube', 'playa',
    'tren', 'libro', 'gato', 'futbol', 'voley', 'mesa', 'silla', 'hoja', 'mar'];

  function randomInt(max) {
    if (window.crypto && window.crypto.getRandomValues) {
      var numbers = new Uint32Array(1);
      window.crypto.getRandomValues(numbers);
      return numbers[0] % max;
    }
    return Math.floor(Math.random() * max);
  }

  /** Token aleatorio largo (sin caracteres confundibles) para el código. */
  function randomToken(length) {
    var chars = 'abcdefghjkmnpqrstuvwxyz23456789';
    var token = '';
    for (var i = 0; i < length; i += 1) token += chars[randomInt(chars.length)];
    return token;
  }

  /** Genera un código tipo "gastos-luna-k7p2m9qz", válido para Firebase. */
  function generateCode() {
    return 'gastos-' + CODE_WORDS[randomInt(CODE_WORDS.length)] + '-' + randomToken(8);
  }

  function copyFallback(code, done, fail) {
    var input = document.createElement('textarea');
    input.value = code;
    input.setAttribute('readonly', '');
    input.style.position = 'fixed';
    input.style.opacity = '0';
    document.body.appendChild(input);
    input.select();
    var ok = false;
    try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
    input.remove();
    if (ok) done(); else fail();
  }

  function copyCode(code) {
    if (!code) return;
    var done = function () { UI.toast('Código copiado: ' + code, 'success'); };
    var fail = function () { UI.toast('No se pudo copiar. Seleccioná y copiá el texto a mano.', 'error'); };

    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(code).then(done, function () {
        copyFallback(code, done, fail);
      });
    } else {
      copyFallback(code, done, fail);
    }
  }

  function welcomeSeen() {
    try { return localStorage.getItem(WELCOME_KEY) === '1'; } catch (e) { return true; }
  }

  function markWelcomeSeen() {
    try { localStorage.setItem(WELCOME_KEY, '1'); } catch (e) { /* modo privado */ }
  }

  /* --- Indicador visual en la cabecera ----------------------------------- */

  var STATUS_META = {
    off:        { icon: '☁️', label: 'Sincronización desactivada' },
    connecting: { icon: '⏳', label: 'Conectando con la nube…' },
    syncing:    { icon: '🔄', label: 'Subiendo cambios…' },
    synced:     { icon: '✅', label: 'Sincronizado' },
    error:      { icon: '⚠️', label: 'Error de sincronización' }
  };

  function setStatus(next) {
    status = next;
    var meta = STATUS_META[next] || STATUS_META.off;
    var icon = Utils.$('sync-icon');
    if (icon) icon.textContent = meta.icon;
    var btn = Utils.$('btn-sync');
    if (btn) {
      var title = settings.enabled
        ? meta.label + ' · código: ' + settings.code
        : meta.label;
      if (settings.enabled && lastSyncAt) {
        title += ' · última: ' + new Date(lastSyncAt).toLocaleString('es-AR');
      }
      btn.setAttribute('title', title);
      btn.setAttribute('aria-label', title);
    }
    renderLastSync();
  }

  function statusText() {
    return (STATUS_META[status] || STATUS_META.off).label;
  }

  /* --- Última sincronización visible ------------------------------------- */

  function loadLastSync() {
    try { lastSyncAt = Number(localStorage.getItem(LAST_SYNC_KEY)) || 0; } catch (e) { lastSyncAt = 0; }
  }

  function markSynced() {
    lastSyncAt = Date.now();
    try { localStorage.setItem(LAST_SYNC_KEY, String(lastSyncAt)); } catch (e) { /* ignorar */ }
    renderLastSync();
  }

  function timeAgo(timestamp) {
    var diff = Date.now() - timestamp;
    if (diff < 60 * 1000) return 'recién';
    var minutes = Math.floor(diff / (60 * 1000));
    if (minutes < 60) return 'hace ' + minutes + ' min';
    var hours = Math.floor(minutes / 60);
    if (hours < 24) return 'hace ' + hours + ' h';
    var days = Math.floor(hours / 24);
    if (days < 7) return 'hace ' + days + ' d';
    return new Date(timestamp).toLocaleDateString('es-AR');
  }

  function renderLastSync() {
    var el = Utils.$('sync-last');
    if (!el) return;
    if (!settings.enabled) { el.textContent = ''; return; }
    el.textContent = lastSyncAt ? timeAgo(lastSyncAt) : 'sin sync';
  }

  /* --- Carga diferida del SDK de Firebase -------------------------------- */

  function loadScript(src) {
    return new Promise(function (resolve, reject) {
      var existing = document.querySelector('script[data-sync-sdk="' + src + '"]');
      if (existing) {
        if (existing.dataset.loaded === '1') resolve();
        else existing.addEventListener('load', resolve);
        return;
      }
      var script = document.createElement('script');
      script.src = src;
      script.async = true;
      script.dataset.syncSdk = src;
      script.addEventListener('load', function () { script.dataset.loaded = '1'; resolve(); });
      script.addEventListener('error', function () { reject(new Error('No se pudo cargar ' + src)); });
      document.head.appendChild(script);
    });
  }

  function loadSdk() {
    if (sdkPromise) return sdkPromise;
    sdkPromise = loadScript(SDK_BASE + 'firebase-app-compat.js')
      .then(function () { return loadScript(SDK_BASE + 'firebase-database-compat.js'); });
    return sdkPromise;
  }

  /* --- Subida / bajada de datos ------------------------------------------ */

  /**
   * Sincroniza con una transacción de Firebase: en vez de pisar todo el nodo,
   * combina el estado local con el que está en la nube (por ítem, con
   * `updatedAt` y tombstones). Así dos dispositivos pueden cargar cosas
   * distintas casi al mismo tiempo sin borrarse entre sí.
   */
  function syncNow() {
    if (!settings.enabled || !isConfigured()) { setStatus('off'); return Promise.resolve(); }
    if (!ref) { connect(); return Promise.resolve(); }

    if (inFlight) { queued = true; return Promise.resolve(); }

    inFlight = true;
    setStatus('syncing');

    var localSnapshot = JSON.parse(JSON.stringify(Store.getState()));

    return ref.transaction(function (current) {
      var remote = current && typeof current === 'object' ? current : {};
      return Store.mergeStates(localSnapshot, remote);
    }, function (error, committed, snapshot) {
      inFlight = false;

      if (error) {
        console.error('[Sync] error al combinar:', error);
        setStatus('error');
        UI.toast('No se pudieron sincronizar los cambios.', 'error');
        return;
      }

      var server = snapshot ? snapshot.val() : null;
      var local = Store.getState();

      if (server) {
        // Aplicamos también lo que llegó de la nube (merge, no reemplazo).
        var merged = Store.mergeStates(local, server);
        if (!Store.stateEquals(merged, local)) {
          Store.applySnapshot(merged, { silent: true });
        }

        if (!Store.stateEquals(merged, server)) {
          // Cambió algo local mientras la transacción estaba en curso.
          scheduleSync();
          return;
        }
      }

      setStatus('synced');
      markSynced();

      if (queued) {
        queued = false;
        scheduleSync();
      }
    }, false);
  }

  var scheduleSync = Utils.debounce(syncNow, 700);

  /** Se llama desde Store.commit() en cada cambio local. */
  function onLocalChange(fromRemote) {
    if (fromRemote || !settings.enabled || !ref) return;
    setStatus('syncing');
    scheduleSync();
  }

  /** Llega un cambio desde la nube (también el primero al conectar). */
  function onRemote(snapshot) {
    if (!settings.enabled || !ref) return;

    var remote = snapshot.val();
    var local = Store.getState();

    if (!remote) {
      // Nodo vacío: subimos lo que tenemos localmente con una transacción.
      scheduleSync();
      return;
    }

    if (Store.stateEquals(remote, local)) {
      setStatus('synced');
      markSynced();
      return;
    }

    // Hay diferencias: combinamos en vez de dejar que gane el último entero.
    scheduleSync();
  }

  /* --- Conexión ---------------------------------------------------------- */

  function connect() {
    if (!settings.enabled || !isConfigured()) { setStatus('off'); return; }
    setStatus('connecting');

    loadSdk().then(function () {
      if (!window.firebase.apps.length) window.firebase.initializeApp(window.FIREBASE_CONFIG);
      var db = window.firebase.database();
      ref = db.ref('mis-gastos/' + settings.code);

      ref.on('value', onRemote, function (err) {
        console.error('[Sync] error de lectura:', err);
        setStatus('error');
      });
    }).catch(function (err) {
      console.error('[Sync] no se pudo cargar el SDK:', err);
      setStatus('error');
      UI.toast('No se pudo conectar con Firebase. Revisá tu conexión.', 'error');
    });
  }

  function enable(code) {
    settings.enabled = true;
    settings.code = code;
    saveSettings();
    connect();
    UI.toast('Sincronización activada. Código: ' + code, 'success');
  }

  function disable() {
    if (ref) { try { ref.off(); } catch (e) { /* ignorar */ } ref = null; }
    settings.enabled = false;
    saveSettings();
    setStatus('off');
    UI.toast('Sincronización desactivada.', 'info');
  }

  /* --- Interfaz (botón de la cabecera) ----------------------------------- */

  function askCode(current) {
    return UI.form({
      title: current ? 'Cambiar código' : 'Tu código de Mis Gastos',
      message: current
        ? 'Cualquier dispositivo con este código ve los mismos datos. Conservalo para no perderlos.'
        : 'Elegimos un código para vos. Funciona como tu usuario: usá el MISMO en todos tus ' +
          'dispositivos y no se lo pases a nadie si querés que tus datos sean privados.',
      submitLabel: current ? 'Guardar código' : 'Empezar a sincronizar',
      fields: [{
        name: 'syncCode',
        label: 'Código de sincronización',
        value: current || generateCode(),
        placeholder: 'ej: gastos-luna-k7p2m9qz',
        required: true,
        help: 'Largo y difícil de adivinar. Solo minúsculas, números y guiones.',
        actions: [
          {
            label: '🎲 Generar otro',
            onClick: function (input) { input.value = generateCode(); input.focus(); }
          },
          {
            label: '📋 Copiar código',
            onClick: function (input) { copyCode(input.value.trim()); }
          }
        ]
      }]
    }).then(function (values) {
      if (!values) return;
      var code = sanitizeCode(values.syncCode);
      if (code.length < 6) {
        UI.toast('Usá un código de al menos 6 caracteres (mejor si es largo y aleatorio).', 'error');
        return;
      }
      enable(code);
    });
  }

  function openPanel() {
    if (!isConfigured()) {
      return UI.confirm({
        title: 'Sincronización en la nube',
        message: 'Falta configurar Firebase. Abrí js/core/firebase-config.js y pegá los datos ' +
          'de tu proyecto (mirá el README, sección "Sincronización entre PC y celular"). ' +
          'Después volvé a tocar este botón.',
        confirmLabel: 'Entendido',
        cancelLabel: 'Cerrar'
      });
    }

    if (!settings.enabled) return askCode('');

    return UI.choose({
      title: 'Sincronización activa',
      message: 'Código: ' + settings.code + ' · Estado: ' + statusText() +
        (lastSyncAt ? ' · Última: ' + new Date(lastSyncAt).toLocaleString('es-AR') : ' · Todavía no sincronizaste') + '.',
      options: [
        { label: '☁️ Sincronizar ahora', value: 'now' },
        { label: '📋 Copiar código', value: 'copy', variant: 'ghost' },
        { label: '✏️ Cambiar código', value: 'change', variant: 'ghost' },
        { label: '🚫 Desconectar', value: 'off', variant: 'danger' }
      ]
    }).then(function (choice) {
      if (choice === 'now') { syncNow(); UI.toast('Sincronizando…', 'info'); }
      else if (choice === 'copy') copyCode(settings.code);
      else if (choice === 'change') return askCode(settings.code);
      else if (choice === 'off') disable();
    });
  }

  /** Se muestra una sola vez, cuando alguien abre la app por primera vez. */
  function showWelcome() {
    return UI.choose({
      title: 'Bienvenido a Mis Gastos 👋',
      message: 'Tus datos se guardan en este dispositivo. Tocá el botón ☁️ para activar la ' +
        'sincronización y elegir tu código: con él podés usar la app también desde el celular. ' +
        'Cada persona debe tener su propio código para ver solo sus datos.',
      options: [
        { label: '☁️ Activar sincronización', value: 'sync' },
        { label: '👍 Entendido', value: 'ok', variant: 'ghost' }
      ],
      cancelLabel: 'Ahora no'
    }).then(function (choice) {
      if (choice === 'sync') return openPanel();
    });
  }

  /* --- Arranque ---------------------------------------------------------- */

  function init() {
    loadSettings();
    loadLastSync();
    setStatus(settings.enabled ? 'connecting' : 'off');

    if (!settings.enabled && !welcomeSeen()) {
      markWelcomeSeen();
      showWelcome();
    }

    var btn = Utils.$('btn-sync');
    if (btn) btn.addEventListener('click', openPanel);

    // Al volver la conexión, empujamos lo que haya pendiente.
    window.addEventListener('online', function () { if (settings.enabled) scheduleSync(); });

    // Refresca el "hace X min" de la cabecera sin recargar.
    setInterval(renderLastSync, 60 * 1000);

    if (settings.enabled) connect();
  }

  App.Sync = {
    init: init,
    onLocalChange: onLocalChange,
    openPanel: openPanel,
    enable: enable,
    disable: disable,
    pushNow: syncNow,
    isConfigured: isConfigured,
    sanitizeCode: sanitizeCode,
    generateCode: generateCode,
    status: function () { return status; },
    settings: function () { return { enabled: settings.enabled, code: settings.code }; }
  };
})(window.App);
