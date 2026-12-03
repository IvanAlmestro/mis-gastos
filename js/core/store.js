/* =========================================================================
   store.js · Estado central + persistencia en localStorage
   -------------------------------------------------------------------------
   Modelo de datos:
   {
     version: 2,
     updatedAt: 0,
     categories: [{ id, name, icon, color, parentId, custom, updatedAt }],
     incomes:    [{ id, date, amount, concept, note, updatedAt }],
     expenses:   [{ id, date, amount, description, categoryId, method, billId, updatedAt }],
     bills:      [{ id, name, amount, dueDate, status, paidAt, expenseId,
                    categoryId, method, templateId, updatedAt }],
     budgets:    [{ id, month, groupId, amount, updatedAt }],
     recurring:  [{ id, name, amount, categoryId, method, day, active,
                    generatedMonths: [], updatedAt }],
     tombstones: { expenses: { id: timestamp }, ... }
   }
   Las categorías son de dos niveles: `parentId` apunta a un grupo (definido
   en DEFAULT_GROUPS); las categorías propias no tienen grupo. Los gastos
   guardan siempre la subcategoría (hoja) en `categoryId`.

   La sincronización combina los estados por ítem (ver mergeStates) y usa los
   "tombstones" para que un borrado no resucite en el otro dispositivo.

   Todas las mutaciones pasan por `commit()`, que guarda y notifica a la UI.
   ========================================================================= */
window.App = window.App || {};

(function (App) {
  'use strict';

  var Utils = App.Utils;
  var STORAGE_KEY = 'gastos-estudiante:v1';
  var SNAPSHOTS_KEY = 'gastos-estudiante:snapshots:v1';
  var LAST_EXPORT_KEY = 'gastos-estudiante:last-export';
  var SNAPSHOT_LIMIT = 8;
  var SNAPSHOT_MIN_GAP = 10 * 60 * 1000; // una copia automática cada 10 min como máximo
  var TOMBSTONE_TTL = 180 * 24 * 60 * 60 * 1000; // 180 días
  var TOMBSTONE_LIMIT = 500;

  var FALLBACK_CATEGORY_ID = 'otros-general';
  var DEFAULT_CATEGORY_ID = 'comida-supermercado';
  var BILLS_CATEGORY_ID = 'fijos-otro';
  var DEFAULT_PAYMENT_METHOD = 'Débito / Transferencia';
  var PAYMENT_METHODS = ['Efectivo', DEFAULT_PAYMENT_METHOD];
  var TOMBSTONE_COLLECTIONS = ['categories', 'incomes', 'expenses', 'bills', 'budgets', 'recurring'];

  /* --- Grupos (categorías de primer nivel) ------------------------------ */
  var DEFAULT_GROUPS = [
    { id: 'comida',          name: 'Comida',           icon: '🍽️', color: '#10b981' },
    { id: 'social',          name: 'Social',           icon: '🎉', color: '#ec4899' },
    { id: 'fijos',           name: 'Fijos',            icon: '🏠', color: '#3b82f6' },
    { id: 'transporte',      name: 'Transporte',       icon: '🚌', color: '#f59e0b' },
    { id: 'actividad-fisica', name: 'Actividad física', icon: '🏃', color: '#8b5cf6' },
    { id: 'antojo',          name: 'Antojo',           icon: '🍦', color: '#f97316' },
    { id: 'otros',           name: 'Otros',            icon: '📦', color: '#64748b' }
  ];

  /* --- Subcategorías (hojas que se pueden asignar a un gasto) ----------- */
  var DEFAULT_CATEGORIES = [
    { id: 'comida-supermercado', name: 'Súper/Despensa', icon: '🛒', color: '#10b981', parentId: 'comida', custom: false },
    { id: 'comida-verduleria',   name: 'Verdulería',   icon: '🥬', color: '#22c55e', parentId: 'comida', custom: false },
    { id: 'comida-carniceria',   name: 'Carnicería',   icon: '🥩', color: '#ef4444', parentId: 'comida', custom: false },
    { id: 'comida-polleria',     name: 'Pollería',     icon: '🍗', color: '#f97316', parentId: 'comida', custom: false },
    { id: 'comida-panaderia',    name: 'Panadería',    icon: '🥖', color: '#eab308', parentId: 'comida', custom: false },
    { id: 'comida-agua',         name: 'Agua',         icon: '💧', color: '#0ea5e9', parentId: 'comida', custom: false },

    { id: 'social-juntada', name: 'Juntada', icon: '🧉', color: '#ec4899', parentId: 'social', custom: false },
    { id: 'social-bar',     name: 'Bar',              icon: '🍻', color: '#f43f5e', parentId: 'social', custom: false },
    { id: 'social-evento',  name: 'Evento',           icon: '🎟️', color: '#a855f7', parentId: 'social', custom: false },

    { id: 'fijos-alquiler', name: 'Alquiler', icon: '🏠', color: '#3b82f6', parentId: 'fijos', custom: false },
    { id: 'fijos-internet', name: 'Internet', icon: '🌐', color: '#6366f1', parentId: 'fijos', custom: false },
    { id: 'fijos-celular',  name: 'Celular',  icon: '📱', color: '#818cf8', parentId: 'fijos', custom: false },
    { id: 'fijos-otro',     name: 'Otro',     icon: '🧾', color: '#64748b', parentId: 'fijos', custom: false },

    { id: 'transporte-sube',   name: 'SUBE',       icon: '🚇', color: '#f59e0b', parentId: 'transporte', custom: false },
    { id: 'transporte-viaje',  name: 'Viaje',      icon: '🚗', color: '#f97316', parentId: 'transporte', custom: false },
    { id: 'transporte-bici',   name: 'Gasto bici', icon: '🚲', color: '#14b8a6', parentId: 'transporte', custom: false },
    { id: 'transporte-otro',   name: 'Otro',       icon: '🛣️', color: '#64748b', parentId: 'transporte', custom: false },

    { id: 'actividad-futbol',    name: 'Fútbol',    icon: '⚽', color: '#22c55e', parentId: 'actividad-fisica', custom: false },
    { id: 'actividad-voley',     name: 'Voley',     icon: '🏐', color: '#8b5cf6', parentId: 'actividad-fisica', custom: false },
    { id: 'actividad-tenis',     name: 'Tenis',     icon: '🎾', color: '#84cc16', parentId: 'actividad-fisica', custom: false },
    { id: 'actividad-gimnasio',  name: 'Gimnasio',  icon: '🏋️', color: '#6366f1', parentId: 'actividad-fisica', custom: false },

    { id: 'antojo-helado', name: 'Helado',  icon: '🍦', color: '#f97316', parentId: 'antojo', custom: false },
    { id: 'antojo-comida', name: 'Comida',  icon: '🍔', color: '#ef4444', parentId: 'antojo', custom: false },
    { id: 'antojo-dulce',  name: 'Dulce',   icon: '🍰', color: '#ec4899', parentId: 'antojo', custom: false },
    { id: 'antojo-online', name: 'Online',  icon: '📦', color: '#a855f7', parentId: 'antojo', custom: false },

    { id: FALLBACK_CATEGORY_ID, name: 'Otros',   icon: '📦', color: '#64748b', parentId: 'otros', custom: false },
    { id: 'otros-regalo',  name: 'Regalos', icon: '🎁', color: '#f43f5e', parentId: 'otros', custom: false },
    { id: 'otros-salud',   name: 'Salud',   icon: '💊', color: '#ef4444', parentId: 'otros', custom: false },
    { id: 'otros-libro',   name: 'Libro',   icon: '📚', color: '#3b82f6', parentId: 'otros', custom: false },
    { id: 'otros-ropa',    name: 'Ropa',    icon: '👕', color: '#8b5cf6', parentId: 'otros', custom: false }
  ];

  /* Categorías de la versión anterior: se migran para no perder gastos. */
  var LEGACY_CATEGORY_MAP = {
    alimentacion: 'comida-supermercado',
    facturas: 'fijos-otro',
    transporte: 'transporte-otro',
    universidad: 'otros-libro',
    ocio: 'social-bar',
    salud: 'otros-salud',
    otros: FALLBACK_CATEGORY_ID
  };

  /* --- Estado ------------------------------------------------------------ */
  var state = createInitialState();
  var listeners = [];

  function emptyTombstones() {
    var result = {};
    TOMBSTONE_COLLECTIONS.forEach(function (name) { result[name] = {}; });
    return result;
  }

  function createInitialState() {
    return {
      version: 2,
      updatedAt: 0, // se usa para resolver conflictos en la sincronización
      categories: DEFAULT_CATEGORIES.map(function (c) { return Object.assign({}, c); }),
      incomes: [],
      expenses: [],
      bills: [],
      budgets: [],
      recurring: [],
      tombstones: emptyTombstones()
    };
  }

  /* --- Normalización (defensa ante datos corruptos o backups viejos) ----- */
  function normalizeCategory(c) {
    if (!c || !c.id) return null;
    return {
      id: String(c.id),
      name: String(c.name || 'Sin nombre'),
      icon: String(c.icon || '🏷️'),
      color: /^#[0-9a-f]{6}$/i.test(c.color) ? c.color : '#64748b',
      parentId: c.parentId ? String(c.parentId) : null,
      custom: !!c.custom,
      updatedAt: Number(c.updatedAt) || 0
    };
  }

  function normalizeIncome(i) {
    if (!i) return null;
    return {
      id: i.id || Utils.uid('inc'),
      date: i.date || Utils.todayISO(),
      amount: Utils.round2(i.amount),
      concept: String(i.concept || 'Ingreso'),
      note: String(i.note || ''),
      updatedAt: Number(i.updatedAt) || 0
    };
  }

  function normalizeExpense(e) {
    if (!e) return null;
    var rawId = String(e.categoryId || FALLBACK_CATEGORY_ID);
    return {
      id: e.id || Utils.uid('exp'),
      date: e.date || Utils.todayISO(),
      amount: Utils.round2(e.amount),
      description: String(e.description || 'Gasto'),
      categoryId: LEGACY_CATEGORY_MAP[rawId] || rawId,
      // Pagos con "Mercado Pago / Billetera" pasan al único método digital.
      method: PAYMENT_METHODS.indexOf(e.method) >= 0 ? e.method : DEFAULT_PAYMENT_METHOD,
      billId: e.billId || null,
      updatedAt: Number(e.updatedAt) || 0
    };
  }

  function normalizeBill(b) {
    if (!b) return null;
    var rawCategory = String(b.categoryId || BILLS_CATEGORY_ID);
    return {
      id: b.id || Utils.uid('bill'),
      name: String(b.name || 'Servicio'),
      amount: Utils.round2(b.amount),
      dueDate: b.dueDate || Utils.todayISO(),
      status: b.status === 'pagado' ? 'pagado' : 'pendiente',
      paidAt: b.paidAt || null,
      expenseId: b.expenseId || null,
      categoryId: LEGACY_CATEGORY_MAP[rawCategory] || rawCategory,
      method: PAYMENT_METHODS.indexOf(b.method) >= 0 ? b.method : DEFAULT_PAYMENT_METHOD,
      templateId: b.templateId || null,
      updatedAt: Number(b.updatedAt) || 0
    };
  }

  function normalizeBudget(b) {
    if (!b || !b.month || !b.groupId) return null;
    var amount = Utils.round2(b.amount);
    if (!(amount > 0)) return null;
    return {
      id: String(b.id || ('budget_' + b.month + '_' + b.groupId)),
      month: String(b.month).slice(0, 7),
      groupId: String(b.groupId),
      amount: amount,
      updatedAt: Number(b.updatedAt) || 0
    };
  }

  function normalizeRecurring(r) {
    if (!r || !r.name) return null;
    var day = Math.round(Number(r.day));
    if (!(day >= 1 && day <= 31)) day = 1;
    var rawCategory = String(r.categoryId || BILLS_CATEGORY_ID);
    return {
      id: r.id || Utils.uid('rec'),
      name: String(r.name),
      amount: Utils.round2(r.amount),
      categoryId: LEGACY_CATEGORY_MAP[rawCategory] || rawCategory,
      method: PAYMENT_METHODS.indexOf(r.method) >= 0 ? r.method : DEFAULT_PAYMENT_METHOD,
      day: day,
      active: r.active !== false,
      generatedMonths: Array.isArray(r.generatedMonths)
        ? r.generatedMonths.filter(function (m) { return /^\d{4}-\d{2}$/.test(String(m)); }).slice(-24)
        : [],
      updatedAt: Number(r.updatedAt) || 0
    };
  }

  /** Fecha de vencimiento de una plantilla en un mes (ajusta el día al último del mes). */
  function recurringDueDate(recurring, monthKey) {
    var parts = String(monthKey).split('-');
    var year = Number(parts[0]);
    var month = Number(parts[1]);
    var daysInMonth = new Date(year, month, 0).getDate();
    var day = Math.min(Math.max(1, Number(recurring.day) || 1), daysInMonth);
    return monthKey + '-' + (day < 10 ? '0' : '') + day;
  }

  function normalizeTombstones(raw) {
    var result = emptyTombstones();
    if (!raw || typeof raw !== 'object') return result;

    TOMBSTONE_COLLECTIONS.forEach(function (name) {
      var source = raw[name];
      if (!source || typeof source !== 'object') return;
      Object.keys(source).forEach(function (id) {
        var at = Number(source[id]);
        if (at > 0) result[name][String(id)] = at;
      });
    });
    return result;
  }

  /** Convierte datos crudos en un estado válido y completo. */
  function normalize(raw) {
    var base = createInitialState();
    if (!raw || typeof raw !== 'object') return base;

    var defaultsById = {};
    DEFAULT_CATEGORIES.forEach(function (d) { defaultsById[d.id] = d; });

    var categories = (Array.isArray(raw.categories) ? raw.categories : [])
      .map(normalizeCategory)
      .filter(Boolean)
      // Las categorías viejas se reemplazan por sus equivalentes; las propias se mantienen.
      .filter(function (c) { return !LEGACY_CATEGORY_MAP[c.id]; })
      // Repara las categorías por defecto que vinieron sin `parentId` (por ejemplo,
      // datos que hizo circular un dispositivo con una versión vieja de la app).
      .map(function (c) {
        var def = defaultsById[c.id];
        return def ? Object.assign({}, def) : c;
      });

    if (!categories.some(function (c) { return c.id === FALLBACK_CATEGORY_ID; })) {
      categories.push({
        id: FALLBACK_CATEGORY_ID, name: 'Otros', icon: '📦',
        color: '#64748b', parentId: 'otros', custom: false
      });
    }
    DEFAULT_CATEGORIES.forEach(function (def) {
      if (!categories.some(function (c) { return c.id === def.id; })) categories.push(Object.assign({}, def));
    });

    var ids = categories.map(function (c) { return c.id; });
    var groupIds = DEFAULT_GROUPS.map(function (g) { return g.id; });

    return {
      version: 2,
      updatedAt: Number(raw.updatedAt) || 0,
      categories: categories,
      incomes: (Array.isArray(raw.incomes) ? raw.incomes : []).map(normalizeIncome).filter(Boolean),
      expenses: (Array.isArray(raw.expenses) ? raw.expenses : []).map(normalizeExpense).filter(Boolean)
        .map(function (e) {
          if (ids.indexOf(e.categoryId) < 0) e.categoryId = FALLBACK_CATEGORY_ID;
          return e;
        }),
      bills: (Array.isArray(raw.bills) ? raw.bills : []).map(normalizeBill).filter(Boolean)
        .map(function (b) {
          if (ids.indexOf(b.categoryId) < 0) b.categoryId = BILLS_CATEGORY_ID;
          return b;
        }),
      budgets: (Array.isArray(raw.budgets) ? raw.budgets : []).map(normalizeBudget).filter(Boolean)
        .filter(function (b) { return groupIds.indexOf(b.groupId) >= 0; }),
      recurring: (Array.isArray(raw.recurring) ? raw.recurring : []).map(normalizeRecurring).filter(Boolean)
        .map(function (r) {
          if (ids.indexOf(r.categoryId) < 0) r.categoryId = BILLS_CATEGORY_ID;
          return r;
        }),
      tombstones: normalizeTombstones(raw.tombstones)
    };
  }

  /* --- Tombstones (borrados seguros para la sincronización) ------------- */
  function pruneTombstones(tombstones) {
    var cutoff = Date.now() - TOMBSTONE_TTL;
    TOMBSTONE_COLLECTIONS.forEach(function (name) {
      var entries = Object.keys(tombstones[name] || {}).map(function (id) {
        return { id: id, at: tombstones[name][id] };
      }).filter(function (entry) {
        return entry.at >= cutoff;
      }).sort(function (a, b) { return b.at - a.at; }).slice(0, TOMBSTONE_LIMIT);

      tombstones[name] = {};
      entries.forEach(function (entry) { tombstones[name][entry.id] = entry.at; });
    });
    return tombstones;
  }

  function markDeleted(collection, id) {
    if (!state.tombstones[collection]) state.tombstones[collection] = {};
    state.tombstones[collection][String(id)] = Date.now();
    pruneTombstones(state.tombstones);
  }

  function clearTombstone(collection, id) {
    if (state.tombstones[collection]) delete state.tombstones[collection][String(id)];
  }

  function touch(item, at) {
    if (item) item.updatedAt = at || Date.now();
    return item;
  }

  /* --- Copias locales de seguridad --------------------------------------- */
  function readSnapshots() {
    try {
      var raw = JSON.parse(localStorage.getItem(SNAPSHOTS_KEY));
      return Array.isArray(raw) ? raw.filter(function (s) {
        return s && s.at && s.state && typeof s.state === 'object';
      }) : [];
    } catch (e) { return []; }
  }

  function writeSnapshots(list) {
    try {
      localStorage.setItem(SNAPSHOTS_KEY, JSON.stringify(list.slice(-SNAPSHOT_LIMIT)));
    } catch (e) {
      // Si no entra en localStorage, descartamos las copias más viejas.
      try { localStorage.setItem(SNAPSHOTS_KEY, JSON.stringify(list.slice(-3))); } catch (e2) { /* ignorar */ }
    }
  }

  function createSnapshot(reason) {
    var snapshots = readSnapshots();
    snapshots.push({
      at: Date.now(),
      reason: reason || 'automática',
      state: JSON.parse(JSON.stringify(state))
    });
    writeSnapshots(snapshots);
    return snapshots[snapshots.length - 1];
  }

  function maybeSnapshot() {
    var snapshots = readSnapshots();
    var last = snapshots[snapshots.length - 1];
    if (last && Date.now() - last.at < SNAPSHOT_MIN_GAP) return;
    createSnapshot('automática');
  }

  /* --- Persistencia ------------------------------------------------------ */
  function persist() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (err) {
      console.error('[Store] No se pudo guardar en localStorage:', err);
      if (App.UI) App.UI.toast('No se pudieron guardar los datos en el navegador.', 'error');
    }
  }

  function notify() {
    listeners.forEach(function (fn) {
      try { fn(state); } catch (err) { console.error('[Store] listener error:', err); }
    });
  }

  /**
   * Guarda y avisa a la UI. Punto único de entrada tras cada cambio.
   * `options.fromRemote` evita re-sellar la fecha y re-subir a la nube
   * cuando el cambio vino justamente de la sincronización.
   */
  function commit(options) {
    if (!options || !options.fromRemote) state.updatedAt = Date.now();
    state.tombstones = pruneTombstones(state.tombstones || emptyTombstones());
    persist();
    maybeSnapshot();
    notify();
    if (App.Sync) App.Sync.onLocalChange(!!(options && options.fromRemote));
  }

  /* --- Merge de estados para una sincronización sin pérdidas ------------- */

  function itemTime(item, fallback) {
    return Number(item && item.updatedAt) || Number(fallback) || 0;
  }

  function pickNewest(a, b) {
    var ta = itemTime(a.item, a.at);
    var tb = itemTime(b.item, b.at);
    if (ta !== tb) return ta > tb ? a : b;

    // Desempate estable: el mismo resultado sin importar el orden de los lados.
    var sa = JSON.stringify(a.item);
    var sb = JSON.stringify(b.item);
    return sa >= sb ? a : b;
  }

  function unionMonths(a, b) {
    var all = (a || []).concat(b || []);
    var seen = {};
    return all.filter(function (month) {
      var key = String(month);
      if (seen[key]) return false;
      seen[key] = true;
      return true;
    }).sort().slice(-24);
  }

  function mergeCollection(aItems, bItems, aAt, bAt, tombstones, name) {
    var entries = {};

    function add(list, fallback) {
      (list || []).forEach(function (item) {
        if (!item || !item.id) return;
        var key = String(item.id);
        var candidate = { item: Object.assign({}, item), at: fallback };

        if (!entries[key]) {
          entries[key] = candidate;
          return;
        }

        var current = entries[key];
        var winner = pickNewest(current, candidate);
        if (name === 'recurring') {
          winner.item.generatedMonths = unionMonths(
            current.item.generatedMonths,
            candidate.item.generatedMonths
          );
        }
        entries[key] = winner;
      });
    }

    add(aItems, aAt);
    add(bItems, bAt);

    return Object.keys(entries).map(function (id) { return entries[id]; })
      .filter(function (entry) {
        var deletedAt = Number((tombstones[name] || {})[entry.item.id]) || 0;
        return !(deletedAt > itemTime(entry.item, entry.at));
      })
      .map(function (entry) { return entry.item; })
      .sort(function (a, b) { return String(a.id) < String(b.id) ? -1 : 1; });
  }

  function mergeTombstones(a, b) {
    var result = emptyTombstones();
    TOMBSTONE_COLLECTIONS.forEach(function (name) {
      [a, b].forEach(function (source) {
        var list = (source && source[name]) || {};
        Object.keys(list).forEach(function (id) {
          var at = Number(list[id]) || 0;
          if (at > (result[name][id] || 0)) result[name][id] = at;
        });
      });
    });
    return pruneTombstones(result);
  }

  function canonicalState(raw) {
    var normalized = normalize(raw);
    function sorted(list) {
      return (list || []).slice().sort(function (a, b) {
        return String(a.id) < String(b.id) ? -1 : (String(a.id) > String(b.id) ? 1 : 0);
      });
    }
    var tombstones = {};
    TOMBSTONE_COLLECTIONS.forEach(function (name) {
      var source = normalized.tombstones[name] || {};
      tombstones[name] = Object.keys(source).sort().reduce(function (acc, id) {
        acc[id] = source[id];
        return acc;
      }, {});
    });

    return JSON.stringify({
      version: normalized.version,
      categories: sorted(normalized.categories),
      incomes: sorted(normalized.incomes),
      expenses: sorted(normalized.expenses),
      bills: sorted(normalized.bills),
      budgets: sorted(normalized.budgets),
      recurring: sorted(normalized.recurring),
      tombstones: tombstones
    });
  }

  function refreshTimestamps(raw) {
    var normalized = normalize(raw);
    var now = Date.now();
    ['categories', 'incomes', 'expenses', 'bills', 'budgets', 'recurring'].forEach(function (name) {
      (normalized[name] || []).forEach(function (item) { item.updatedAt = now; });
    });
    normalized.updatedAt = now;
    return normalized;
  }

  /* --- API pública ------------------------------------------------------- */
  var Store = {
    /** Carga los datos desde localStorage. */
    init: function () {
      var raw = null;
      try { raw = JSON.parse(localStorage.getItem(STORAGE_KEY)); } catch (e) { raw = null; }
      state = normalize(raw);
      persist();
      maybeSnapshot();
      return state;
    },

    subscribe: function (fn) { listeners.push(fn); },
    getState: function () { return state; },

    /* --- Catálogos --- */
    categories: function () { return state.categories.slice(); },
    paymentMethods: function () { return PAYMENT_METHODS.slice(); },
    defaultPaymentMethod: function () { return DEFAULT_PAYMENT_METHOD; },
    defaultCategoryId: function () { return DEFAULT_CATEGORY_ID; },
    billsCategoryId: function () { return BILLS_CATEGORY_ID; },
    fallbackCategoryId: function () { return FALLBACK_CATEGORY_ID; },

    groups: function () {
      return DEFAULT_GROUPS.map(function (g) { return Object.assign({}, g); });
    },
    groupById: function (id) {
      return DEFAULT_GROUPS.filter(function (g) { return g.id === id; })[0] || null;
    },
    categoriesInGroup: function (groupId) {
      return state.categories.filter(function (c) { return c.parentId === groupId; });
    },
    customCategories: function () {
      return state.categories.filter(function (c) { return !c.parentId; });
    },
    groupOfCategory: function (id) {
      var cat = Store.categoryById(id);
      return cat.parentId ? Store.groupById(cat.parentId) : null;
    },
    /** Etiqueta completa, por ejemplo "Comida · Supermercado". */
    categoryLabel: function (id) {
      var cat = Store.categoryById(id);
      var group = Store.groupOfCategory(id);
      return group ? group.name + ' · ' + cat.name : cat.name;
    },
    categoryById: function (id) {
      return state.categories.filter(function (c) { return c.id === id; })[0] || {
        id: FALLBACK_CATEGORY_ID, name: 'Otros', icon: '📦', color: '#64748b',
        parentId: 'otros', custom: false
      };
    },

    /** Crea una categoría propia y la devuelve. */
    addCategory: function (data) {
      var category = normalizeCategory({
        id: Utils.uid('cat'),
        name: data.name,
        icon: data.icon || '🏷️',
        color: data.color || '#64748b',
        custom: true
      });
      touch(category);
      clearTombstone('categories', category.id);
      state.categories.push(category);
      commit();
      return category;
    },

    /** Elimina una categoría propia reasignando sus gastos a "Otros". */
    removeCategory: function (id) {
      var cat = Store.categoryById(id);
      if (!cat.custom) return false;
      markDeleted('categories', id);
      state.categories = state.categories.filter(function (c) { return c.id !== id; });
      state.expenses.forEach(function (e) {
        if (e.categoryId === id) {
          e.categoryId = FALLBACK_CATEGORY_ID;
          touch(e);
        }
      });
      commit();
      return true;
    },

    /* --- Ingresos --- */
    incomes: function () { return state.incomes.slice(); },

    addIncome: function (data) {
      var income = touch(normalizeIncome(Object.assign({ id: Utils.uid('inc') }, data)));
      clearTombstone('incomes', income.id);
      state.incomes.push(income);
      commit();
      return income;
    },

    updateIncome: function (id, data) {
      state.incomes = state.incomes.map(function (i) {
        return i.id === id ? touch(normalizeIncome(Object.assign({}, i, data, { id: id }))) : i;
      });
      clearTombstone('incomes', id);
      commit();
    },

    removeIncome: function (id) {
      markDeleted('incomes', id);
      state.incomes = state.incomes.filter(function (i) { return i.id !== id; });
      commit();
    },

    /* --- Gastos --- */
    expenses: function () { return state.expenses.slice(); },

    addExpense: function (data) {
      var expense = touch(normalizeExpense(Object.assign({ id: Utils.uid('exp') }, data)));
      clearTombstone('expenses', expense.id);
      state.expenses.push(expense);
      commit();
      return expense;
    },

    updateExpense: function (id, data) {
      state.expenses = state.expenses.map(function (e) {
        return e.id === id ? touch(normalizeExpense(Object.assign({}, e, data, { id: id }))) : e;
      });
      clearTombstone('expenses', id);
      commit();
    },

    removeExpense: function (id) {
      markDeleted('expenses', id);
      state.expenses = state.expenses.filter(function (e) { return e.id !== id; });
      commit();
    },

    /* --- Vencimientos --- */
    bills: function () { return state.bills.slice(); },

    addBill: function (data) {
      var bill = touch(normalizeBill(Object.assign({ id: Utils.uid('bill') }, data)));
      clearTombstone('bills', bill.id);
      state.bills.push(bill);
      commit();
      return bill;
    },

    updateBill: function (id, data) {
      state.bills = state.bills.map(function (b) {
        return b.id === id ? touch(normalizeBill(Object.assign({}, b, data, { id: id }))) : b;
      });
      clearTombstone('bills', id);
      commit();
    },

    removeBill: function (id) {
      markDeleted('bills', id);
      state.bills = state.bills.filter(function (b) { return b.id !== id; });
      commit();
    },

    /**
     * Marca un vencimiento como pagado. Si `asExpense` es true, además
     * registra el gasto en "Fijos / Otro" con el método por defecto.
     */
    payBill: function (id, asExpense) {
      var bill = state.bills.filter(function (b) { return b.id === id; })[0];
      if (!bill) return null;

      bill.status = 'pagado';
      bill.paidAt = Utils.todayISO();
      touch(bill);

      if (asExpense) {
        var expense = touch(normalizeExpense({
          id: Utils.uid('exp'),
          date: Utils.todayISO(),
          amount: bill.amount,
          description: bill.name,
          categoryId: bill.categoryId || BILLS_CATEGORY_ID,
          method: bill.method || DEFAULT_PAYMENT_METHOD,
          billId: bill.id
        }));
        state.expenses.push(expense);
        bill.expenseId = expense.id;
      }
      commit();
      return bill;
    },

    /** Deshace el pago y elimina el gasto asociado si existía. */
    unpayBill: function (id) {
      var bill = state.bills.filter(function (b) { return b.id === id; })[0];
      if (!bill) return;
      if (bill.expenseId) {
        markDeleted('expenses', bill.expenseId);
        state.expenses = state.expenses.filter(function (e) { return e.id !== bill.expenseId; });
        bill.expenseId = null;
      }
      bill.status = 'pendiente';
      bill.paidAt = null;
      touch(bill);
      commit();
    },

    /* --- Presupuesto por categoría ---------------------------------------- */
    budgets: function (monthKey) {
      return state.budgets.filter(function (b) {
        return !monthKey || b.month === monthKey;
      }).slice();
    },

    budgetFor: function (monthKey, groupId) {
      var found = state.budgets.filter(function (b) {
        return b.month === monthKey && b.groupId === groupId;
      })[0];
      return found ? found.amount : 0;
    },

    setBudget: function (monthKey, groupId, amount) {
      var value = Utils.round2(amount);
      var existing = state.budgets.filter(function (b) {
        return b.month === monthKey && b.groupId === groupId;
      })[0];

      if (!(value > 0)) {
        if (existing) {
          markDeleted('budgets', existing.id);
          state.budgets = state.budgets.filter(function (b) { return b.id !== existing.id; });
          commit();
        }
        return 0;
      }

      if (existing) {
        existing.amount = value;
        touch(existing);
        clearTombstone('budgets', existing.id);
      } else {
        var budget = touch(normalizeBudget({
          id: 'budget_' + monthKey + '_' + groupId,
          month: monthKey,
          groupId: groupId,
          amount: value
        }));
        clearTombstone('budgets', budget.id);
        state.budgets.push(budget);
      }
      commit();
      return value;
    },

    /** Guarda varios límites del mes en un solo commit. */
    setBudgets: function (monthKey, values) {
      var changed = false;
      DEFAULT_GROUPS.forEach(function (group) {
        var value = Utils.round2(values[group.id]);
        var existing = state.budgets.filter(function (b) {
          return b.month === monthKey && b.groupId === group.id;
        })[0];

        if (!(value > 0)) {
          if (existing) {
            markDeleted('budgets', existing.id);
            state.budgets = state.budgets.filter(function (b) { return b.id !== existing.id; });
            changed = true;
          }
          return;
        }

        if (existing) {
          if (existing.amount !== value) {
            existing.amount = value;
            touch(existing);
            changed = true;
          }
          clearTombstone('budgets', existing.id);
        } else {
          var budget = touch(normalizeBudget({
            id: 'budget_' + monthKey + '_' + group.id,
            month: monthKey,
            groupId: group.id,
            amount: value
          }));
          clearTombstone('budgets', budget.id);
          state.budgets.push(budget);
          changed = true;
        }
      });

      if (changed) commit();
      return changed;
    },

    /** Copia los límites de un mes al siguiente. Devuelve cuántos copió. */
    copyBudgets: function (fromMonth, toMonth) {
      var source = Store.budgets(fromMonth);
      if (!source.length) return 0;

      var values = {};
      DEFAULT_GROUPS.forEach(function (group) { values[group.id] = 0; });
      source.forEach(function (b) { values[b.groupId] = b.amount; });
      Store.setBudgets(toMonth, values);
      return source.length;
    },

    /* --- Gastos fijos recurrentes ----------------------------------------- */
    recurring: function () { return state.recurring.slice(); },

    addRecurring: function (data) {
      var recurring = touch(normalizeRecurring(Object.assign({ id: Utils.uid('rec') }, data)));
      clearTombstone('recurring', recurring.id);
      state.recurring.push(recurring);
      commit();
      return recurring;
    },

    updateRecurring: function (id, data) {
      var current = state.recurring.filter(function (r) { return r.id === id; })[0];
      if (!current) return;

      var updated = touch(normalizeRecurring(Object.assign({}, current, data, { id: id })));
      // Conservamos los meses ya generados si la edición no los trae.
      if (!data.generatedMonths) updated.generatedMonths = current.generatedMonths.slice();
      state.recurring = state.recurring.map(function (r) { return r.id === id ? updated : r; });
      clearTombstone('recurring', id);

      // Si el mes ya está generado y el vencimiento sigue pendiente, lo actualizamos.
      var month = App.ui ? App.ui.month : Utils.currentMonthKey();
      var pending = state.bills.filter(function (b) {
        return b.templateId === id && Utils.monthKeyOf(b.dueDate) === month && b.status !== 'pagado';
      })[0];
      if (pending) {
        pending.name = updated.name;
        pending.amount = updated.amount;
        pending.categoryId = updated.categoryId;
        pending.method = updated.method;
        pending.dueDate = recurringDueDate(updated, month);
        touch(pending);
      }
      commit();
    },

    removeRecurring: function (id) {
      markDeleted('recurring', id);
      state.recurring = state.recurring.filter(function (r) { return r.id !== id; });
      commit();
    },

    toggleRecurring: function (id) {
      var recurring = state.recurring.filter(function (r) { return r.id === id; })[0];
      if (!recurring) return;
      recurring.active = !recurring.active;
      touch(recurring);
      commit();
    },

    /**
     * Crea los vencimientos del mes para las plantillas activas que todavía
     * no se generaron. No duplica: `generatedMonths` recuerda los meses ya
     * procesados, incluso si después se borra el vencimiento.
     */
    ensureRecurringBills: function (monthKey) {
      if (!monthKey) return 0;
      if (monthKey < Utils.currentMonthKey()) return 0; // no inventamos meses pasados

      var created = 0;
      var changed = false;

      state.recurring.forEach(function (recurring) {
        if (!recurring.active) return;

        var already = state.bills.some(function (b) {
          return b.templateId === recurring.id && Utils.monthKeyOf(b.dueDate) === monthKey;
        });
        if (already) {
          if (recurring.generatedMonths.indexOf(monthKey) < 0) {
            recurring.generatedMonths.push(monthKey);
            recurring.generatedMonths = recurring.generatedMonths.slice(-24);
            touch(recurring);
            changed = true;
          }
          return;
        }

        if (recurring.generatedMonths.indexOf(monthKey) >= 0) return;

        var bill = touch(normalizeBill({
          id: Utils.uid('bill'),
          name: recurring.name,
          amount: recurring.amount,
          dueDate: recurringDueDate(recurring, monthKey),
          status: 'pendiente',
          categoryId: recurring.categoryId,
          method: recurring.method,
          templateId: recurring.id
        }));
        clearTombstone('bills', bill.id);
        state.bills.push(bill);
        recurring.generatedMonths.push(monthKey);
        recurring.generatedMonths = recurring.generatedMonths.slice(-24);
        touch(recurring);
        created += 1;
        changed = true;
      });

      if (changed) commit();
      return created;
    },

    /* --- Consultas / totales --- */
    incomesInMonth: function (monthKey) {
      return state.incomes.filter(function (i) { return Utils.monthKeyOf(i.date) === monthKey; });
    },

    expensesInMonth: function (monthKey) {
      return state.expenses.filter(function (e) { return Utils.monthKeyOf(e.date) === monthKey; });
    },

    /** Presupuesto del mes = suma de ingresos de ese mes. */
    budgetInMonth: function (monthKey) {
      return Utils.round2(Utils.sum(Store.incomesInMonth(monthKey), function (i) { return i.amount; }));
    },

    /** Total gastado en el mes. */
    spentInMonth: function (monthKey) {
      return Utils.round2(Utils.sum(Store.expensesInMonth(monthKey), function (e) { return e.amount; }));
    },

    /** Dinero disponible real: todos los ingresos menos todos los gastos. */
    availableTotal: function () {
      return Utils.round2(Utils.sum(state.incomes, function (i) { return i.amount; })
        - Utils.sum(state.expenses, function (e) { return e.amount; }));
    },

    /** Sobrante (o deuda) acumulado hasta el mes anterior al indicado. */
    carryInToMonth: function (monthKey) {
      var before = function (item) { return Utils.monthKeyOf(item.date) < monthKey; };
      return Utils.round2(
        Utils.sum(state.incomes.filter(before), function (i) { return i.amount; }) -
        Utils.sum(state.expenses.filter(before), function (e) { return e.amount; })
      );
    },

    /**
     * Saldo disponible hasta el mes indicado: lo que quedó de meses anteriores
     * más los ingresos del mes menos los gastos del mes. Es el saldo "real" a
     * esa fecha, así que no cae en negativo solo por no cargar un ingreso nuevo.
     */
    availableInMonth: function (monthKey) {
      return Utils.round2(
        Store.carryInToMonth(monthKey) +
        Store.budgetInMonth(monthKey) -
        Store.spentInMonth(monthKey)
      );
    },

    /**
     * Totales en un mes, ordenados de mayor a menor.
     * mode 'group' (por defecto) agrupa por categoría de primer nivel;
     * mode 'sub' agrupa por subcategoría (gastos con etiqueta "Grupo · Sub").
     */
    categoryTotalsInMonth: function (monthKey, mode) {
      var bySub = mode === 'sub';
      var expenses = Store.expensesInMonth(monthKey);
      var grouped = Utils.groupBy(expenses, function (e) {
        if (bySub) return e.categoryId;
        var cat = Store.categoryById(e.categoryId);
        return cat.parentId || e.categoryId;
      });

      return Object.keys(grouped).map(function (key) {
        var items = grouped[key];
        var total = Utils.sum(items, function (e) { return e.amount; });
        var cat = Store.categoryById(key);
        var bucket = bySub
          ? {
              id: key,
              name: Store.categoryLabel(key),
              icon: cat.icon,
              color: cat.color
            }
          : (Store.groupById(key) || {
              name: cat.name,
              icon: cat.icon,
              color: cat.color
            });
        return {
          category: bucket,
          total: Utils.round2(total),
          count: items.length,
          average: Utils.round2(total / items.length)
        };
      }).sort(function (a, b) { return b.total - a.total; });
    },

    /* --- Backup / copias locales --- */
    exportJSON: function () {
      return JSON.stringify(state, null, 2);
    },

    importJSON: function (text) {
      var parsed;
      try { parsed = JSON.parse(text); } catch (e) { return false; }
      if (!parsed || typeof parsed !== 'object') return false;
      if (!parsed.incomes && !parsed.expenses && !parsed.bills &&
          !parsed.budgets && !parsed.recurring) return false;

      createSnapshot('antes de importar');
      state = refreshTimestamps(parsed);
      state.tombstones = emptyTombstones();
      commit();
      return true;
    },

    snapshots: function () {
      return readSnapshots().sort(function (a, b) { return b.at - a.at; });
    },

    createSnapshot: function (reason) { return createSnapshot(reason); },

    restoreSnapshot: function (at) {
      var snapshot = readSnapshots().filter(function (s) { return s.at === Number(at); })[0];
      if (!snapshot) return false;

      createSnapshot('antes de restaurar');
      state = refreshTimestamps(snapshot.state);
      state.tombstones = emptyTombstones();
      commit();
      return true;
    },

    lastExportAt: function () {
      try { return Number(localStorage.getItem(LAST_EXPORT_KEY)) || 0; } catch (e) { return 0; }
    },

    markExported: function () {
      try { localStorage.setItem(LAST_EXPORT_KEY, String(Date.now())); } catch (e) { /* ignorar */ }
    },

    /** Reemplaza el estado por uno que llega de la nube (sin re-subirlo). */
    applySnapshot: function (raw, options) {
      state = normalize(raw);
      commit({ fromRemote: true, silent: !!(options && options.silent) });
    },

    /** Combina dos estados sin perder altas ni resucitar borrados. */
    mergeStates: function (a, b) {
      var left = normalize(a || {});
      var right = normalize(b || {});
      var leftAt = Number(left.updatedAt) || 0;
      var rightAt = Number(right.updatedAt) || 0;
      var tombstones = mergeTombstones(left.tombstones, right.tombstones);

      var merged = {
        version: 2,
        updatedAt: Math.max(leftAt, rightAt),
        categories: mergeCollection(left.categories, right.categories, leftAt, rightAt, tombstones, 'categories'),
        incomes: mergeCollection(left.incomes, right.incomes, leftAt, rightAt, tombstones, 'incomes'),
        expenses: mergeCollection(left.expenses, right.expenses, leftAt, rightAt, tombstones, 'expenses'),
        bills: mergeCollection(left.bills, right.bills, leftAt, rightAt, tombstones, 'bills'),
        budgets: mergeCollection(left.budgets, right.budgets, leftAt, rightAt, tombstones, 'budgets'),
        recurring: mergeCollection(left.recurring, right.recurring, leftAt, rightAt, tombstones, 'recurring'),
        tombstones: tombstones
      };

      // Si dos versiones viejas traen el mismo límite con distinto id, nos
      // quedamos con el más reciente de cada mes + grupo.
      var seenBudgets = {};
      merged.budgets = merged.budgets.sort(function (a, b) {
        return (b.updatedAt || 0) - (a.updatedAt || 0);
      }).filter(function (budget) {
        var key = budget.month + '|' + budget.groupId;
        if (seenBudgets[key]) return false;
        seenBudgets[key] = true;
        return true;
      }).sort(function (a, b) { return String(a.id) < String(b.id) ? -1 : 1; });

      return normalize(merged);
    },

    stateEquals: function (a, b) {
      return canonicalState(a) === canonicalState(b);
    },

    /** Borra todo y vuelve al estado inicial. */
    reset: function () {
      createSnapshot('antes de borrar todo');
      state = createInitialState();
      commit();
    },

    DEFAULT_GROUPS: DEFAULT_GROUPS,
    DEFAULT_CATEGORIES: DEFAULT_CATEGORIES
  };

  App.Store = Store;
})(window.App);
