/* =========================================================================
   budget.js · Vista "Resumen": balance del mes + gestión de ingresos
   ========================================================================= */
window.App = window.App || {};

(function (App) {
  'use strict';

  var Utils = App.Utils;
  var Store = App.Store;
  var UI = App.UI;
  var $ = Utils.$;

  var editingId = null; // id del ingreso en edición (null = modo "nuevo")

  /* --- Tarjetas de balance ----------------------------------------------- */

  /** Devuelve el color de la barra según cuánto presupuesto se consumió. */
  function progressColor(pct) {
    if (pct <= 60) return '#10b981';   // verde  · vas bien
    if (pct <= 85) return '#f59e0b';   // ámbar  · atención
    if (pct <= 100) return '#f97316';  // naranja · queda poco
    return '#e11d48';                  // rojo   · te pasaste
  }

  function renderBalance(month) {
    var available = Store.availableTotal();
    var spent = Store.spentInMonth(month);
    var income = Store.budgetInMonth(month);
    var carryIn = Store.carryInToMonth(month);
    // El "presupuesto" del mes incluye lo que quedó de los meses anteriores.
    var budget = Utils.round2(carryIn + income);
    var remaining = Store.availableInMonth(month);
    var count = Store.expensesInMonth(month).length;

    $('stat-available').textContent = Utils.money(available);
    $('stat-available').classList.toggle('value-negative', available < 0);

    $('stat-spent').textContent = Utils.money(spent);
    $('stat-spent-count').textContent = count === 1
      ? '1 movimiento registrado'
      : count + ' movimientos registrados';

    $('stat-remaining').textContent = Utils.money(remaining);
    $('stat-remaining').classList.toggle('value-negative', remaining < 0);

    var progress = $('stat-progress');
    var pctLabel = $('stat-progress-pct');
    var hint = $('stat-progress-hint');
    hint.classList.remove('hint-danger', 'hint-warn');

    if (budget <= 0) {
      progress.style.width = '0%';
      progress.style.backgroundColor = '';
      pctLabel.textContent = '—';
      hint.textContent = 'Sin presupuesto disponible. Cargá un ingreso o revisá los meses anteriores.';
      return;
    }

    var pct = (spent / budget) * 100;
    progress.style.width = Utils.clamp(pct, 0, 100) + '%';
    progress.style.backgroundColor = progressColor(pct);
    pctLabel.textContent = Math.round(pct) + '%';

    var carryHint = carryIn > 0
      ? ' (incluye ' + Utils.money(carryIn) + ' sobrantes del mes anterior)'
      : (carryIn < 0 ? ' (descontás ' + Utils.money(Math.abs(carryIn)) + ' de meses anteriores)' : '');

    if (remaining < 0) {
      hint.textContent = 'Te pasaste del presupuesto por ' + Utils.money(Math.abs(remaining)) + '.' + carryHint;
      hint.classList.add('hint-danger');
    } else if (pct <= 85) {
      hint.textContent = 'Te quedan ' + Utils.money(remaining) + ' de ' + Utils.money(budget) + carryHint + '.';
    } else {
      hint.textContent = 'Ojo: te quedan solo ' + Utils.money(remaining) + ' para lo que resta del mes.' + carryHint;
      hint.classList.add('hint-warn');
    }
  }

  /* --- Presupuesto por categoría ----------------------------------------- */

  /** Suma los gastos del mes por grupo de primer nivel. */
  function spentByGroup(month) {
    var result = {};
    Store.expensesInMonth(month).forEach(function (expense) {
      var group = Store.groupOfCategory(expense.categoryId);
      if (!group) return; // las categorías propias no pertenecen a un grupo
      result[group.id] = Utils.round2((result[group.id] || 0) + expense.amount);
    });
    return result;
  }

  function renderBudgets(month) {
    var list = $('budget-list');
    var summary = $('budget-summary');
    if (!list || !summary) return;

    var groups = Store.groups();
    var spent = spentByGroup(month);
    var totalLimit = 0;
    var totalSpent = 0;
    var budgeted = 0;

    var rows = groups.map(function (group) {
      var limit = Store.budgetFor(month, group.id);
      var used = spent[group.id] || 0;
      totalLimit += limit;
      if (limit > 0) budgeted += 1;
      // El gastado total solo cuenta los grupos (no las categorías propias).
      totalSpent += used;

      var pct = limit > 0 ? (used / limit) * 100 : 0;
      var color = limit > 0 ? progressColor(pct) : '#94a3b8';
      var width = limit > 0 ? Utils.clamp(pct, 0, 100) : 0;
      var amounts = limit > 0
        ? '<strong>' + Utils.money(used) + '</strong> / ' + Utils.money(limit)
        : '<strong>' + Utils.money(used) + '</strong> / sin límite';

      var hint;
      if (limit <= 0) {
        hint = 'Sin límite definido para este mes.';
      } else if (used > limit) {
        hint = 'Te pasaste por ' + Utils.money(used - limit) + '.';
      } else {
        hint = 'Te quedan ' + Utils.money(limit - used) + ' (' + Math.round(pct) + '% usado).';
      }

      var hintClass = limit > 0 && used > limit ? ' hint-danger' : (limit > 0 && pct >= 85 ? ' hint-warn' : '');

      return '' +
        '<li class="budget-row" data-group="' + Utils.escapeHtml(group.id) + '">' +
          '<div class="budget-row-head">' +
            '<span class="budget-name">' +
              '<span class="budget-dot" style="background:' + group.color + '"></span>' +
              Utils.escapeHtml(group.icon + ' ' + group.name) +
            '</span>' +
            '<span class="budget-amounts">' + amounts + '</span>' +
          '</div>' +
          '<div class="mini-progress" role="progressbar" aria-label="Consumo de ' + Utils.escapeHtml(group.name) + '">' +
            '<span style="width:' + width + '%;background:' + color + '"></span>' +
          '</div>' +
          '<p class="budget-hint' + hintClass + '">' + Utils.escapeHtml(hint) + '</p>' +
        '</li>';
    }).join('');

    summary.innerHTML = '' +
      '<span>Presupuestado: <strong>' + Utils.money(totalLimit) + '</strong></span>' +
      '<span>Gastado en grupos: <strong>' + Utils.money(totalSpent) + '</strong></span>' +
      '<span class="badge ' + (budgeted ? 'badge-violet' : 'badge-slate') + '">' +
        budgeted + ' de ' + groups.length + ' con límite</span>';

    list.innerHTML = rows;
  }

  function openBudgetEditor() {
    var month = App.ui.month;
    var groups = Store.groups();

    var values = {};
    UI.form({
      title: 'Límites de ' + Utils.monthLabel(month),
      message: 'Poné cuánto querés gastar como máximo en cada grupo. Dejá el campo vacío o en 0 para no poner límite.',
      submitLabel: 'Guardar límites',
      fields: groups.map(function (group) {
        var current = Store.budgetFor(month, group.id);
        return {
          name: 'budget_' + group.id,
          label: group.icon + '  ' + group.name,
          type: 'number',
          value: current > 0 ? current : '',
          placeholder: 'Sin límite'
        };
      })
    }).then(function (inputs) {
      if (!inputs) return;
      groups.forEach(function (group) {
        values[group.id] = parseFloat(inputs['budget_' + group.id]);
      });
      Store.setBudgets(month, values);
      UI.toast('Límites guardados.', 'success');
    });
  }

  function copyPreviousBudgets() {
    var month = App.ui.month;
    var previous = Utils.shiftMonthKey(month, -1);
    var count = Store.copyBudgets(previous, month);
    if (!count) {
      UI.toast('El mes anterior no tiene límites guardados.', 'info');
      return;
    }
    UI.toast('Copié ' + count + (count === 1 ? ' límite' : ' límites') + ' de ' + Utils.monthLabel(previous) + '.', 'success');
  }

  /* --- Ritmo diario y proyección ----------------------------------------- */

  function renderPace(month) {
    var content = $('pace-content');
    var dayBadge = $('pace-day');
    if (!content || !dayBadge) return;

    if (month !== Utils.currentMonthKey()) {
      dayBadge.textContent = '—';
      dayBadge.className = 'badge badge-slate';
      content.innerHTML = '<p class="empty-state">El ritmo diario se calcula solo para el mes en curso.</p>';
      return;
    }

    var parts = month.split('-');
    var year = parseInt(parts[0], 10);
    var monthNumber = parseInt(parts[1], 10);
    var daysInMonth = new Date(year, monthNumber, 0).getDate();
    var dayOfMonth = new Date().getDate();
    var daysLeft = Math.max(1, daysInMonth - dayOfMonth + 1);

    var spent = Store.spentInMonth(month);
    var budget = Utils.round2(Store.carryInToMonth(month) + Store.budgetInMonth(month));
    var remaining = Utils.round2(budget - spent);
    var dailyAverage = spent / dayOfMonth;
    var projection = dailyAverage * daysInMonth;
    var ideal = budget > 0 ? remaining / daysLeft : 0;

    dayBadge.textContent = 'Día ' + dayOfMonth + ' de ' + daysInMonth;
    dayBadge.className = 'badge badge-violet';

    var projectionRatio = budget > 0 ? (projection / budget) * 100 : 0;
    var projectionColor = budget > 0 ? progressColor(projectionRatio) : '#94a3b8';

    var hint;
    var hintClass = '';
    if (budget <= 0) {
      hint = 'Cargá un ingreso este mes para comparar tu ritmo contra el presupuesto.';
    } else if (remaining < 0) {
      hint = 'Ya usaste todo el presupuesto. A este ritmo vas a terminar gastando ' +
        Utils.money(projection) + ' en el mes.';
      hintClass = ' pace-danger';
    } else if (projection > budget) {
      hint = 'A este ritmo vas a gastar ' + Utils.money(projection - budget) +
        ' más de lo presupuestado. Para llegar bien, gastá hasta ' + Utils.money(Math.max(0, ideal)) +
        ' por día en los ' + daysLeft + ' días que quedan.';
      hintClass = ' pace-warn';
    } else {
      hint = 'A este ritmo vas a terminar ' + Utils.money(budget - projection) +
        ' por debajo del presupuesto. Podés gastar hasta ' + Utils.money(Math.max(0, ideal)) +
        ' por día en los ' + daysLeft + ' días que quedan.';
      hintClass = ' pace-good';
    }

    content.innerHTML = '' +
      '<div class="pace-grid">' +
        '<div class="pace-stat">' +
          '<p class="pace-stat-label">Promedio diario</p>' +
          '<p class="pace-stat-value">' + Utils.money(dailyAverage) + '</p>' +
        '</div>' +
        '<div class="pace-stat">' +
          '<p class="pace-stat-label">Ritmo ideal</p>' +
          '<p class="pace-stat-value">' + (budget > 0 ? Utils.money(ideal) : '—') + '</p>' +
        '</div>' +
        '<div class="pace-stat">' +
          '<p class="pace-stat-label">Proyección a fin de mes</p>' +
          '<p class="pace-stat-value"' + (budget > 0 ? ' style="color:' + projectionColor + '"' : '') + '>' +
            Utils.money(projection) +
          '</p>' +
        '</div>' +
      '</div>' +
      (budget > 0
        ? '<div class="mini-progress" role="progressbar" aria-label="Proyección contra presupuesto">' +
            '<span style="width:' + Utils.clamp(projectionRatio, 0, 100) + '%;background:' + projectionColor + '"></span>' +
          '</div>'
        : '') +
      '<p class="pace-hint' + hintClass + '">' + Utils.escapeHtml(hint) + '</p>';
  }

  /* --- Listado de ingresos ----------------------------------------------- */

  function emptyState(message) {
    return '<li class="empty-state">' + Utils.escapeHtml(message) + '</li>';
  }

  function renderIncomeList(month) {
    var list = $('income-list');
    var incomes = Store.incomesInMonth(month).slice().sort(function (a, b) {
      return a.date < b.date ? 1 : -1; // más recientes primero
    });

    $('incomes-total').textContent = Utils.money(Store.budgetInMonth(month));

    if (!incomes.length) {
      list.innerHTML = emptyState('Todavía no registraste ingresos en este mes.');
      return;
    }

    list.innerHTML = incomes.map(function (income) {
      return '' +
        '<li class="row" data-id="' + Utils.escapeHtml(income.id) + '">' +
          '<span class="row-icon bg-brand-50 text-brand-600 dark:bg-brand-500/15 dark:text-brand-300">💰</span>' +
          '<div class="min-w-0 flex-1">' +
            '<p class="truncate text-sm font-semibold text-slate-800 dark:text-slate-100">' + Utils.escapeHtml(income.concept) + '</p>' +
            '<p class="truncate text-xs text-slate-400 dark:text-slate-500">' + Utils.formatDate(income.date) +
              (income.note ? ' · ' + Utils.escapeHtml(income.note) : '') + '</p>' +
          '</div>' +
          '<span class="row-amount text-emerald-600 dark:text-emerald-400">+ ' + Utils.money(income.amount) + '</span>' +
          '<div class="flex gap-1">' +
            '<button type="button" class="icon-btn" data-action="edit" title="Editar" aria-label="Editar">✎</button>' +
            '<button type="button" class="icon-btn danger" data-action="delete" title="Eliminar" aria-label="Eliminar">🗑</button>' +
          '</div>' +
        '</li>';
    }).join('');
  }

  /* --- Formulario -------------------------------------------------------- */

  function resetForm() {
    editingId = null;
    $('income-form').reset();
    $('income-date').value = Utils.todayISO();
    $('income-form-title').textContent = 'Registrar ingreso';
    $('income-submit').textContent = '＋ Agregar ingreso';
    $('income-cancel-edit').classList.add('hidden');
  }

  function startEdit(id) {
    var income = Store.incomes().filter(function (i) { return i.id === id; })[0];
    if (!income) return;

    editingId = id;
    $('income-concept').value = income.concept;
    $('income-amount').value = income.amount;
    $('income-date').value = income.date;
    $('income-note').value = income.note || '';
    $('income-form-title').textContent = 'Editar ingreso';
    $('income-submit').textContent = '✓ Guardar cambios';
    $('income-cancel-edit').classList.remove('hidden');
    $('income-concept').focus();
  }

  function bind() {
    $('income-form').addEventListener('submit', function (ev) {
      ev.preventDefault();

      var amount = parseFloat($('income-amount').value);
      if (!(amount > 0)) { UI.toast('Ingresá un monto mayor a 0.', 'error'); return; }

      var data = {
        concept: $('income-concept').value.trim() || 'Ingreso',
        amount: amount,
        date: $('income-date').value || Utils.todayISO(),
        note: $('income-note').value.trim()
      };

      if (editingId) {
        Store.updateIncome(editingId, data);
        UI.toast('Ingreso actualizado.', 'success');
      } else {
        Store.addIncome(data);
        UI.toast('Ingreso registrado.', 'success');
      }
      resetForm();
    });

    $('income-cancel-edit').addEventListener('click', resetForm);

    $('btn-budget-edit').addEventListener('click', openBudgetEditor);
    $('btn-budget-copy').addEventListener('click', copyPreviousBudgets);

    // Delegación de eventos para editar/eliminar dentro de la lista.
    $('income-list').addEventListener('click', function (ev) {
      var btn = ev.target.closest('[data-action]');
      if (!btn) return;
      var id = btn.closest('[data-id]').getAttribute('data-id');

      if (btn.getAttribute('data-action') === 'edit') {
        startEdit(id);
      } else {
        var income = Store.incomes().filter(function (i) { return i.id === id; })[0];
        if (!income) return;
        if (editingId === id) resetForm();
        Store.removeIncome(id);
        UI.actionToast('Ingreso eliminado: ' + income.concept, 'Deshacer', function () {
          Store.addIncome(income);
          UI.toast('Ingreso restaurado.', 'success');
        }, { icon: '🗑️' });
      }
    });
  }

  function render() {
    var month = App.ui.month;
    renderBalance(month);
    renderBudgets(month);
    renderPace(month);
    renderIncomeList(month);
  }

  App.Budget = {
    init: function () {
      $('income-date').value = Utils.todayISO();
      bind();
    },
    render: render,
    resetForm: resetForm
  };
})(window.App);
