/* =========================================================================
   expenses.js · Vista "Gastos": anotador rápido + historial
   ========================================================================= */
window.App = window.App || {};

(function (App) {
  'use strict';

  var Utils = App.Utils;
  var Store = App.Store;
  var UI = App.UI;
  var $ = Utils.$;

  var editingId = null; // id del gasto en edición

  /* --- Selects y chips de categorías ------------------------------------- */

  /** Genera las <option> de una lista de categorías (hojas). */
  function categoryOptions(categories) {
    return categories.map(function (cat) {
      return '<option value="' + Utils.escapeHtml(cat.id) + '">' +
        Utils.escapeHtml(cat.icon + '  ' + cat.name) + '</option>';
    }).join('');
  }

  /** Rellena el <select> de categorías agrupado, conservando la selección previa. */
  function fillCategorySelect(select, keepValue) {
    var previous = keepValue || select.value || Store.defaultCategoryId();
    var html = Store.groups().map(function (group) {
      var children = Store.categoriesInGroup(group.id);
      if (!children.length) return '';
      return '<optgroup label="' + Utils.escapeHtml(group.icon + '  ' + group.name) + '">' +
        categoryOptions(children) + '</optgroup>';
    }).join('');

    var custom = Store.customCategories();
    if (custom.length) {
      html += '<optgroup label="⭐  Propias">' + categoryOptions(custom) + '</optgroup>';
    }

    select.innerHTML = html;
    // Restaura la selección si la categoría todavía existe.
    var exists = Store.categories().some(function (c) { return c.id === previous; });
    select.value = exists ? previous : Store.defaultCategoryId();
  }

  function fillMethodSelect(select, keepValue) {
    var previous = keepValue || select.value || Store.defaultPaymentMethod();
    select.innerHTML = Store.paymentMethods().map(function (method) {
      return '<option value="' + Utils.escapeHtml(method) + '">' + Utils.escapeHtml(method) + '</option>';
    }).join('');
    select.value = Store.paymentMethods().indexOf(previous) >= 0
      ? previous
      : Store.defaultPaymentMethod();
  }

  /** Dibuja el selector en dos niveles: grupo → subcategorías del grupo activo. */
  function renderCategoryChips() {
    var container = $('category-chips');
    var current = $('expense-category').value;
    var activeGroup = Store.groupOfCategory(current);
    var activeKey = activeGroup ? activeGroup.id : 'custom';
    var selected = Store.categoryById(current);
    var custom = Store.customCategories();

    /** Color del grupo aplicado con un tinte suave cuando está activo. */
    function toneStyle(color, active) {
      return '--cat-color:' + color + ';' +
        (active ? 'background:' + color + '24;color:' + color + ';' : '');
    }

    var groupsHtml = Store.groups().map(function (group) {
      var active = group.id === activeKey;
      return '<button type="button" class="cat-group" data-group="' + Utils.escapeHtml(group.id) + '"' +
        ' aria-pressed="' + active + '" style="' + toneStyle(group.color, active) + '">' +
        '<span aria-hidden="true">' + Utils.escapeHtml(group.icon) + '</span>' +
        Utils.escapeHtml(group.name) + '</button>';
    }).join('');

    if (custom.length) {
      groupsHtml += '<button type="button" class="cat-group" data-group="custom"' +
        ' aria-pressed="' + (activeKey === 'custom') + '"' +
        ' style="' + toneStyle('#6366f1', activeKey === 'custom') + '">⭐ Propias</button>';
    }

    groupsHtml += '<button type="button" class="cat-group cat-group-add" data-new-category>' +
      '＋ Nueva categoría</button>';

    var subCategories = activeKey === 'custom' ? custom : Store.categoriesInGroup(activeKey);
    var activeName = activeKey === 'custom'
      ? 'Propias'
      : (Store.groupById(activeKey) ? Store.groupById(activeKey).name : 'Otros');

    var subHtml = subCategories.length
      ? subCategories.map(function (cat) {
          var active = cat.id === current;
          var remove = cat.custom
            ? '<span class="cat-remove" data-remove="' + Utils.escapeHtml(cat.id) +
              '" title="Eliminar categoría">✕</span>'
            : '';
          return '<button type="button" class="cat-tile" data-cat="' + Utils.escapeHtml(cat.id) + '"' +
            ' aria-pressed="' + active + '" style="' + toneStyle(cat.color, active) + '">' +
              remove +
              '<span class="cat-tile-check" aria-hidden="true">✓</span>' +
              '<span class="cat-tile-icon" aria-hidden="true">' + Utils.escapeHtml(cat.icon) + '</span>' +
              '<span class="cat-tile-name">' + Utils.escapeHtml(cat.name) + '</span>' +
            '</button>';
        }).join('')
      : '<p class="cat-picker-hint" style="grid-column:1/-1">Todavía no hay subcategorías en este grupo.</p>';

    container.innerHTML =
      '<div class="cat-picker">' +
        '<div class="cat-picker-head">' +
          '<div>' +
            '<p class="cat-picker-title">Categoría</p>' +
            '<p class="cat-picker-hint">Elegí un grupo y después la subcategoría</p>' +
          '</div>' +
          '<span class="cat-picker-current">' +
            Utils.escapeHtml(selected.icon + '  ' + Store.categoryLabel(current)) +
          '</span>' +
        '</div>' +
        '<div class="cat-groups">' + groupsHtml + '</div>' +
        '<div class="cat-subs-head">' +
          '<span>Subcategorías de <strong>' + Utils.escapeHtml(activeName) + '</strong></span>' +
          '<span>' + subCategories.length + ' opciones</span>' +
        '</div>' +
        '<div class="cat-subs">' + subHtml + '</div>' +
      '</div>';
  }

  /* --- Historial --------------------------------------------------------- */

  function hasDateRange() {
    return !!(App.ui.rangeFrom || App.ui.rangeTo);
  }

  /**
   * Aplica buscador + categoría sobre los gastos del mes. Si hay un rango de
   * fechas (Desde/Hasta), busca en TODO el historial en vez de solo el mes.
   */
  function filteredExpenses(month) {
    var search = (App.ui.search || '').toLowerCase().trim();
    var categoryFilter = App.ui.category || 'all';
    var from = App.ui.rangeFrom || '';
    var to = App.ui.rangeTo || '';
    var globalRange = hasDateRange();
    var source = globalRange ? Store.expenses() : Store.expensesInMonth(month);

    return source.filter(function (e) {
      if (globalRange) {
        if (from && e.date < from) return false;
        if (to && e.date > to) return false;
      }
      if (categoryFilter !== 'all' && e.categoryId !== categoryFilter) return false;
      if (!search) return true;
      var haystack = (e.description + ' ' + Store.categoryLabel(e.categoryId) + ' ' +
        e.method + ' ' + e.date).toLowerCase();
      return haystack.indexOf(search) >= 0;
    }).sort(function (a, b) {
      if (a.date === b.date) return 0;
      return a.date < b.date ? 1 : -1; // más recientes primero
    });
  }

  function renderList() {
    var month = App.ui.month;
    var list = $('expense-list');
    var items = filteredExpenses(month);
    var rangeActive = hasDateRange();
    var total = Utils.money(Utils.sum(items, function (e) { return e.amount; }));

    $('expense-count').textContent = items.length === 1
      ? '1 movimiento · ' + total
      : items.length + ' movimientos · ' + total;
    $('filter-range-clear').classList.toggle('hidden', !rangeActive);

    if (!items.length) {
      list.innerHTML = '<li class="empty-state">' +
        (rangeActive
          ? 'Ningún gasto coincide con ese rango de fechas y filtros.'
          : (Store.expensesInMonth(month).length
              ? 'Ningún gasto coincide con el filtro.'
              : 'Sin gastos en este mes. ¡Anotá el primero arriba!')) +
        '</li>';
      return;
    }

    list.innerHTML = items.map(function (expense) {
      var cat = Store.categoryById(expense.categoryId);
      return '' +
        '<li class="row" data-id="' + Utils.escapeHtml(expense.id) + '">' +
          '<span class="row-icon" style="background:' + cat.color + '1f;color:' + cat.color + '">' +
            Utils.escapeHtml(cat.icon) + '</span>' +
          '<div class="min-w-0 flex-1">' +
            '<p class="truncate text-sm font-semibold text-slate-800 dark:text-slate-100">' +
              Utils.escapeHtml(expense.description) + '</p>' +
            '<p class="truncate text-xs text-slate-400 dark:text-slate-500">' + Utils.formatDate(expense.date) + ' · ' +
              Utils.escapeHtml(Store.categoryLabel(expense.categoryId)) + ' · ' + Utils.escapeHtml(expense.method) + '</p>' +
          '</div>' +
          '<span class="row-amount text-rose-600 dark:text-rose-400">− ' + Utils.money(expense.amount) + '</span>' +
          '<div class="flex gap-1">' +
            '<button type="button" class="icon-btn" data-action="duplicate" title="Duplicar" aria-label="Duplicar gasto">⧉</button>' +
            '<button type="button" class="icon-btn" data-action="edit" title="Editar" aria-label="Editar">✎</button>' +
            '<button type="button" class="icon-btn danger" data-action="delete" title="Eliminar" aria-label="Eliminar">🗑</button>' +
          '</div>' +
        '</li>';
    }).join('');
  }

  function renderFilters() {
    var select = $('filter-category');
    var previous = App.ui.category || 'all';
    var html = '<option value="all">Todas las categorías</option>';

    Store.groups().forEach(function (group) {
      var children = Store.categoriesInGroup(group.id);
      if (!children.length) return;
      html += '<optgroup label="' + Utils.escapeHtml(group.icon + '  ' + group.name) + '">' +
        categoryOptions(children) + '</optgroup>';
    });

    var custom = Store.customCategories();
    if (custom.length) {
      html += '<optgroup label="⭐  Propias">' + categoryOptions(custom) + '</optgroup>';
    }

    select.innerHTML = html;
    select.value = previous;
  }

  /* --- Formulario -------------------------------------------------------- */

  function resetForm() {
    editingId = null;
    $('expense-form').reset();
    $('expense-date').value = Utils.todayISO();
    $('expense-category').value = Store.defaultCategoryId();
    $('expense-method').value = Store.defaultPaymentMethod();
    $('expense-form-title').textContent = 'Anotar gasto rápido';
    $('expense-submit').textContent = '＋ Agregar gasto';
    $('expense-cancel-edit').classList.add('hidden');
    renderCategoryChips();
  }

  function startEdit(id) {
    var expense = Store.expenses().filter(function (e) { return e.id === id; })[0];
    if (!expense) return;

    editingId = id;
    $('expense-description').value = expense.description;
    $('expense-amount').value = expense.amount;
    $('expense-date').value = expense.date;
    $('expense-category').value = expense.categoryId;
    $('expense-method').value = expense.method;
    $('expense-form-title').textContent = 'Editar gasto';
    $('expense-submit').textContent = '✓ Guardar cambios';
    $('expense-cancel-edit').classList.remove('hidden');
    renderCategoryChips();
    $('expense-description').focus();
  }

  /* --- Acciones rápidas -------------------------------------------------- */

  function scrollToForm() {
    var form = $('expense-form');
    var card = form && form.closest ? form.closest('.card') : null;
    if (card && card.scrollIntoView) card.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  function focusFormField(id) {
    setTimeout(function () {
      var field = $(id);
      if (!field) return;
      field.focus();
      if (field.select) field.select();
    }, 120);
  }

  /** Abre la vista de Gastos con el formulario limpio (botón flotante / tecla N). */
  function openQuickAdd() {
    App.setView('gastos');
    resetForm();
    scrollToForm();
    focusFormField('expense-description');
  }

  /** Copia un gasto existente al formulario para cargarlo de nuevo con la fecha de hoy. */
  function startDuplicate(id) {
    var expense = Store.expenses().filter(function (e) { return e.id === id; })[0];
    if (!expense) return;

    App.setView('gastos');
    resetForm();
    $('expense-description').value = expense.description;
    $('expense-amount').value = expense.amount;
    $('expense-date').value = Utils.todayISO();
    $('expense-category').value = Store.categoryById(expense.categoryId).id;
    $('expense-method').value = expense.method;
    $('expense-form-title').textContent = 'Duplicar gasto';
    renderCategoryChips();
    scrollToForm();
    focusFormField('expense-amount');
    UI.toast('Gasto copiado al formulario. Ajustá lo que necesites y guardá.', 'info');
  }

  /* --- Creación de categorías propias ------------------------------------ */

  var CATEGORY_PRESET_COLORS = [
    '#0ea5e9', '#14b8a6', '#22c55e', '#84cc16', '#eab308', '#f97316',
    '#ef4444', '#ec4899', '#a855f7', '#6366f1', '#64748b', '#78350f'
  ];

  function createCategory() {
    UI.form({
      title: 'Nueva categoría',
      message: 'Creá una categoría propia con su ícono y color.',
      submitLabel: 'Crear categoría',
      fields: [
        { name: 'name', label: 'Nombre', placeholder: 'Ej: Mascotas', required: true },
        { name: 'icon', label: 'Ícono (emoji)', value: '🏷️', placeholder: '🏷️' },
        { name: 'color', label: 'Color', type: 'color', value: CATEGORY_PRESET_COLORS[0] }
      ]
    }).then(function (values) {
      if (!values) return;
      if (!values.name.trim()) { UI.toast('La categoría necesita un nombre.', 'error'); return; }

      var cat = Store.addCategory({
        name: values.name.trim(),
        icon: values.icon.trim() || '🏷️',
        color: values.color
      });
      // Deja la nueva categoría seleccionada en el formulario de gastos.
      fillCategorySelect($('expense-category'), cat.id);
      renderCategoryChips();
      UI.toast('Categoría "' + cat.name + '" creada.', 'success');
    });
  }

  /* --- Eventos ----------------------------------------------------------- */

  function bind() {
    // Alta / edición de gastos
    $('expense-form').addEventListener('submit', function (ev) {
      ev.preventDefault();

      var amount = parseFloat($('expense-amount').value);
      if (!(amount > 0)) { UI.toast('Ingresá un monto mayor a 0.', 'error'); return; }

      var data = {
        description: $('expense-description').value.trim() || 'Gasto',
        amount: amount,
        date: $('expense-date').value || Utils.todayISO(),
        categoryId: $('expense-category').value,
        method: $('expense-method').value
      };

      if (editingId) {
        Store.updateExpense(editingId, data);
        UI.toast('Gasto actualizado.', 'success');
      } else {
        Store.addExpense(data);
        UI.toast('Gasto registrado.', 'success');
      }
      resetForm();
      $('expense-description').focus();
    });

    $('expense-cancel-edit').addEventListener('click', resetForm);

    // Cambiar categoría desde el <select> refresca el resaltado de los chips.
    $('expense-category').addEventListener('change', renderCategoryChips);

    // Chips: seleccionar categoría / eliminar categoría propia / crear nueva.
    $('category-chips').addEventListener('click', function (ev) {
      var remove = ev.target.closest('[data-remove]');
      if (remove) {
        ev.stopPropagation();
        var catId = remove.getAttribute('data-remove');
        var cat = Store.categoryById(catId);
        UI.confirm({
          title: '¿Eliminar la categoría "' + cat.name + '"?',
          message: 'Los gastos de esta categoría se moverán a "Otros".',
          confirmLabel: 'Eliminar',
          danger: true
        }).then(function (ok) {
          if (!ok) return;
          Store.removeCategory(catId);
          UI.toast('Categoría eliminada.', 'info');
        });
        return;
      }

      if (ev.target.closest('[data-new-category]')) { createCategory(); return; }

      // Elegir un grupo muestra sus subcategorías y selecciona la primera.
      var group = ev.target.closest('[data-group]');
      if (group) {
        var groupId = group.getAttribute('data-group');
        var groupCats = groupId === 'custom'
          ? Store.customCategories()
          : Store.categoriesInGroup(groupId);
        if (groupCats.length) $('expense-category').value = groupCats[0].id;
        renderCategoryChips();
        return;
      }

      var chip = ev.target.closest('[data-cat]');
      if (!chip) return;
      $('expense-category').value = chip.getAttribute('data-cat');
      renderCategoryChips();
    });

    // Buscador (con debounce para no re-renderizar en cada tecla)
    $('search-input').addEventListener('input', Utils.debounce(function (ev) {
      App.ui.search = ev.target.value;
      renderList();
    }, 150));

    // Filtro por categoría
    $('filter-category').addEventListener('change', function (ev) {
      App.ui.category = ev.target.value;
      renderList();
    });

    // Rango de fechas: busca en todo el historial (no solo en el mes elegido).
    $('filter-from').addEventListener('change', function (ev) {
      App.ui.rangeFrom = ev.target.value || '';
      renderList();
    });
    $('filter-to').addEventListener('change', function (ev) {
      App.ui.rangeTo = ev.target.value || '';
      renderList();
    });
    $('filter-range-clear').addEventListener('click', function () {
      App.ui.rangeFrom = '';
      App.ui.rangeTo = '';
      $('filter-from').value = '';
      $('filter-to').value = '';
      renderList();
    });

    // Editar / duplicar / eliminar desde el historial
    $('expense-list').addEventListener('click', function (ev) {
      var btn = ev.target.closest('[data-action]');
      if (!btn) return;
      var id = btn.closest('[data-id]').getAttribute('data-id');
      var action = btn.getAttribute('data-action');

      if (action === 'edit') {
        startEdit(id);
      } else if (action === 'duplicate') {
        startDuplicate(id);
      } else if (action === 'delete') {
        var expense = Store.expenses().filter(function (e) { return e.id === id; })[0];
        if (!expense) return;
        if (editingId === id) resetForm();
        Store.removeExpense(id);
        UI.actionToast('Gasto eliminado: ' + expense.description, 'Deshacer', function () {
          Store.addExpense(expense);
          UI.toast('Gasto restaurado.', 'success');
        }, { icon: '🗑️' });
      }
    });
  }

  function render() {
    fillCategorySelect($('expense-category'));
    fillMethodSelect($('expense-method'));
    renderCategoryChips();
    renderFilters();
    $('filter-from').value = App.ui.rangeFrom || '';
    $('filter-to').value = App.ui.rangeTo || '';
    renderList();
  }

  App.Expenses = {
    init: function () {
      $('expense-date').value = Utils.todayISO();
      bind();
    },
    render: render,
    resetForm: resetForm,
    openQuickAdd: openQuickAdd
  };
})(window.App);
