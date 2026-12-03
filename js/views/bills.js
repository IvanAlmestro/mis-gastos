/* =========================================================================
   bills.js · Vista "Vencimientos": agenda de facturas y pagos fijos
   ========================================================================= */
window.App = window.App || {};

(function (App) {
  'use strict';

  var Utils = App.Utils;
  var Store = App.Store;
  var UI = App.UI;
  var $ = Utils.$;

  var editingId = null;
  var SOON_DAYS = 5; // umbral de alerta amarilla

  /* --- Selects de categoría y medio de pago ------------------------------ */

  function categoryOptions(categories) {
    return categories.map(function (cat) {
      return '<option value="' + Utils.escapeHtml(cat.id) + '">' +
        Utils.escapeHtml(cat.icon + '  ' + cat.name) + '</option>';
    }).join('');
  }

  function fillCategorySelect(select, keepValue) {
    if (!select) return;
    var previous = keepValue || select.value || Store.billsCategoryId();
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
    var exists = Store.categories().some(function (c) { return c.id === previous; });
    select.value = exists ? previous : Store.billsCategoryId();
  }

  function fillMethodSelect(select, keepValue) {
    if (!select) return;
    var previous = keepValue || select.value || Store.defaultPaymentMethod();
    select.innerHTML = Store.paymentMethods().map(function (method) {
      return '<option value="' + Utils.escapeHtml(method) + '">' + Utils.escapeHtml(method) + '</option>';
    }).join('');
    select.value = Store.paymentMethods().indexOf(previous) >= 0
      ? previous
      : Store.defaultPaymentMethod();
  }

  /** Opciones de categoría con la etiqueta completa ("Comida · Súper"). */
  function categoryFormOptions() {
    var options = [];
    Store.categories().forEach(function (cat) {
      options.push({ value: cat.id, label: Store.categoryLabel(cat.id) });
    });
    return options;
  }

  /* --- Estado visual de cada vencimiento --------------------------------- */
  /**
   * Devuelve la etiqueta y el color de alerta según los días restantes.
   * rojo  = vencido · amarillo = vence pronto · gris = al día · verde = pagado
   */
  function statusInfo(bill) {
    if (bill.status === 'pagado') {
      return { badge: 'badge-emerald', text: 'Pagado', border: '#10b981' };
    }
    var days = Utils.daysUntil(bill.dueDate);

    if (days < 0) {
      var n = Math.abs(days);
      return { badge: 'badge-rose', text: 'Vencido hace ' + n + (n === 1 ? ' día' : ' días'), border: '#e11d48' };
    }
    if (days === 0) return { badge: 'badge-amber', text: 'Vence hoy', border: '#f59e0b' };
    if (days <= SOON_DAYS) {
      return { badge: 'badge-amber', text: 'Vence en ' + days + (days === 1 ? ' día' : ' días'), border: '#f59e0b' };
    }
    return { badge: 'badge-slate', text: 'Vence el ' + Utils.formatDate(bill.dueDate), border: '#e2e8f0' };
  }

  /* --- Resumen superior -------------------------------------------------- */
  function renderSummary() {
    var pending = Store.bills().filter(function (b) { return b.status !== 'pagado'; });
    var overdue = pending.filter(function (b) { return Utils.daysUntil(b.dueDate) < 0; });
    var soon = pending.filter(function (b) {
      var d = Utils.daysUntil(b.dueDate);
      return d >= 0 && d <= SOON_DAYS;
    });

    $('bill-total-pending').textContent = Utils.money(Utils.sum(pending, function (b) { return b.amount; }));
    $('bill-total-overdue').textContent = Utils.money(Utils.sum(overdue, function (b) { return b.amount; }));
    $('bill-total-soon').textContent = Utils.money(Utils.sum(soon, function (b) { return b.amount; }));

    $('bill-count-overdue').textContent = overdue.length
      ? overdue.length + (overdue.length === 1 ? ' pago atrasado' : ' pagos atrasados')
      : 'Sin vencimientos atrasados';
    $('bill-count-soon').textContent = soon.length
      ? soon.length + (soon.length === 1 ? ' pago por vencer' : ' pagos por vencer')
      : 'Nada urgente por ahora';
  }

  /* --- Listado ----------------------------------------------------------- */
  function renderList() {
    var list = $('bill-list');
    var showPaid = App.ui.showPaidBills !== false;

    var bills = Store.bills().filter(function (b) {
      return showPaid || b.status !== 'pagado';
    }).sort(function (a, b) {
      // Pendientes primero (por fecha de vencimiento), pagados al final.
      var aPaid = a.status === 'pagado';
      var bPaid = b.status === 'pagado';
      if (aPaid !== bPaid) return aPaid ? 1 : -1;
      return a.dueDate < b.dueDate ? -1 : (a.dueDate > b.dueDate ? 1 : 0);
    });

    if (!bills.length) {
      list.innerHTML = '<li class="empty-state">' +
        (Store.bills().length ? 'No hay vencimientos para mostrar.' : 'Sin vencimientos cargados. Agregá tus facturas fijas.') +
        '</li>';
      return;
    }

    list.innerHTML = bills.map(function (bill) {
      var info = statusInfo(bill);
      var paid = bill.status === 'pagado';

      return '' +
        '<li class="row rounded-xl border border-slate-100 dark:border-slate-800" data-id="' + Utils.escapeHtml(bill.id) + '" ' +
            'style="border-left:4px solid ' + info.border + '">' +
          '<div class="min-w-0 flex-1">' +
            '<div class="flex flex-wrap items-center gap-2">' +
              '<p class="truncate text-sm font-semibold ' + (paid ? 'text-slate-400 line-through dark:text-slate-500' : 'text-slate-800 dark:text-slate-100') + '">' +
                Utils.escapeHtml(bill.name) + '</p>' +
              '<span class="badge ' + info.badge + '">' + Utils.escapeHtml(info.text) + '</span>' +
            '</div>' +
            '<p class="mt-0.5 text-xs text-slate-400 dark:text-slate-500">Monto estimado: ' + Utils.money(bill.amount) +
              (paid && bill.paidAt ? ' · pagado el ' + Utils.formatDate(bill.paidAt) : '') + '</p>' +
            '<p class="mt-0.5 text-xs text-slate-400 dark:text-slate-500">' +
              Utils.escapeHtml(Store.categoryLabel(bill.categoryId)) + ' · ' + Utils.escapeHtml(bill.method) +
              (bill.templateId ? ' · 🔁 recurrente' : '') + '</p>' +
          '</div>' +
          '<div class="flex flex-wrap items-center justify-end gap-1">' +
            (paid
              ? '<button type="button" class="btn btn-ghost btn-sm" data-action="unpay">↺ Deshacer</button>'
              : '<button type="button" class="btn btn-primary btn-sm" data-action="pay">✓ Pagar</button>') +
            '<button type="button" class="icon-btn" data-action="duplicate" title="Duplicar" aria-label="Duplicar vencimiento">⧉</button>' +
            '<button type="button" class="icon-btn" data-action="edit" title="Editar" aria-label="Editar">✎</button>' +
            '<button type="button" class="icon-btn danger" data-action="delete" title="Eliminar" aria-label="Eliminar">🗑</button>' +
          '</div>' +
        '</li>';
    }).join('');
  }

  /* --- Formulario -------------------------------------------------------- */
  function resetForm() {
    editingId = null;
    $('bill-form').reset();
    $('bill-date').value = Utils.todayISO();
    $('bill-status').value = 'pendiente';
    fillCategorySelect($('bill-category'), Store.billsCategoryId());
    fillMethodSelect($('bill-method'), Store.defaultPaymentMethod());
    $('bill-form-title').textContent = 'Nuevo vencimiento';
    $('bill-submit').textContent = '＋ Guardar vencimiento';
    $('bill-cancel-edit').classList.add('hidden');
  }

  function startEdit(id) {
    var bill = Store.bills().filter(function (b) { return b.id === id; })[0];
    if (!bill) return;

    editingId = id;
    $('bill-name').value = bill.name;
    $('bill-amount').value = bill.amount;
    $('bill-date').value = bill.dueDate;
    $('bill-status').value = bill.status;
    fillCategorySelect($('bill-category'), bill.categoryId);
    fillMethodSelect($('bill-method'), bill.method);
    $('bill-form-title').textContent = 'Editar vencimiento';
    $('bill-submit').textContent = '✓ Guardar cambios';
    $('bill-cancel-edit').classList.remove('hidden');
    $('bill-name').focus();
  }

  /** Copia un vencimiento al formulario para el mes siguiente. */
  function startDuplicate(id) {
    var bill = Store.bills().filter(function (b) { return b.id === id; })[0];
    if (!bill) return;

    var day = parseInt(String(bill.dueDate).slice(8, 10), 10) || 1;
    var nextMonth = Utils.shiftMonthKey(Utils.monthKeyOf(bill.dueDate), 1);
    var parts = nextMonth.split('-');
    var daysInMonth = new Date(parseInt(parts[0], 10), parseInt(parts[1], 10), 0).getDate();
    var nextDay = Math.min(day, daysInMonth);

    resetForm();
    $('bill-name').value = bill.name;
    $('bill-amount').value = bill.amount;
    $('bill-date').value = nextMonth + '-' + (nextDay < 10 ? '0' : '') + nextDay;
    $('bill-status').value = 'pendiente';
    fillCategorySelect($('bill-category'), bill.categoryId);
    fillMethodSelect($('bill-method'), bill.method);
    $('bill-form-title').textContent = 'Duplicar vencimiento';
    $('bill-submit').textContent = '＋ Guardar vencimiento';
    $('bill-name').focus();
    UI.toast('Vencimiento copiado al formulario para ' + Utils.monthLabel(nextMonth) + '.', 'info');
  }

  /* --- Marcar como pagado ------------------------------------------------ */
  function payBillFlow(id) {
    var bill = Store.bills().filter(function (b) { return b.id === id; })[0];
    if (!bill) return;

    UI.choose({
      title: 'Marcar "' + bill.name + '" como pagado',
      message: '¿Querés descontar ' + Utils.money(bill.amount) +
        ' como un gasto en "' + Store.categoryLabel(bill.categoryId || Store.billsCategoryId()) + '"?',
      options: [
        { label: 'Sí, registrar el gasto', value: 'expense' },
        { label: 'Solo marcar como pagado', value: 'status', variant: 'ghost' }
      ],
      cancelLabel: 'Cancelar'
    }).then(function (choice) {
      if (!choice) return;
      Store.payBill(id, choice === 'expense');
      UI.toast(choice === 'expense'
        ? 'Pago registrado y gasto descontado.'
        : 'Vencimiento marcado como pagado.', 'success');
    });
  }

  /* --- Gastos fijos recurrentes ------------------------------------------ */

  function renderRecurring() {
    var list = $('recurring-list');
    if (!list) return;

    var items = Store.recurring().sort(function (a, b) { return a.day - b.day; });
    if (!items.length) {
      list.innerHTML = '<li class="empty-state">Todavía no cargaste gastos fijos recurrentes. ' +
        'Ideal para alquiler, internet, celular o la cuota del gimnasio.</li>';
      return;
    }

    list.innerHTML = items.map(function (recurring) {
      var cat = Store.categoryById(recurring.categoryId);
      return '' +
        '<li class="row rounded-xl border border-slate-100 dark:border-slate-800" data-id="' +
            Utils.escapeHtml(recurring.id) + '">' +
          '<span class="row-icon" style="background:' + cat.color + '1f;color:' + cat.color + '">' +
            Utils.escapeHtml(cat.icon) + '</span>' +
          '<div class="min-w-0 flex-1">' +
            '<div class="flex flex-wrap items-center gap-2">' +
              '<p class="truncate text-sm font-semibold text-slate-800 dark:text-slate-100">' +
                Utils.escapeHtml(recurring.name) + '</p>' +
              '<span class="badge ' + (recurring.active ? 'badge-emerald' : 'badge-slate') + '">' +
                (recurring.active ? 'Activo' : 'Pausado') + '</span>' +
              '<span class="badge badge-violet">Día ' + recurring.day + '</span>' +
            '</div>' +
            '<p class="mt-0.5 text-xs text-slate-400 dark:text-slate-500">' +
              Utils.money(recurring.amount) + ' · ' +
              Utils.escapeHtml(Store.categoryLabel(recurring.categoryId)) + ' · ' +
              Utils.escapeHtml(recurring.method) + '</p>' +
          '</div>' +
          '<div class="flex flex-wrap items-center justify-end gap-1">' +
            '<button type="button" class="btn btn-ghost btn-sm" data-action="toggle">' +
              (recurring.active ? '⏸ Pausar' : '▶ Activar') + '</button>' +
            '<button type="button" class="icon-btn" data-action="edit" title="Editar" aria-label="Editar recurrente">✎</button>' +
            '<button type="button" class="icon-btn danger" data-action="delete" title="Eliminar" aria-label="Eliminar recurrente">🗑</button>' +
          '</div>' +
        '</li>';
    }).join('');
  }

  function openRecurringEditor(id) {
    var current = id
      ? Store.recurring().filter(function (r) { return r.id === id; })[0]
      : null;
    if (id && !current) return;

    UI.form({
      title: current ? 'Editar gasto recurrente' : 'Nuevo gasto recurrente',
      message: 'Se va a crear un vencimiento por mes en el día indicado. Si el mes es más corto, se usa el último día.',
      submitLabel: current ? 'Guardar cambios' : 'Crear recurrente',
      fields: [
        {
          name: 'recName',
          label: 'Servicio / Concepto',
          value: current ? current.name : '',
          placeholder: 'Ej: Alquiler, Internet, Gimnasio…',
          required: true
        },
        {
          name: 'recAmount',
          label: 'Monto estimado',
          type: 'number',
          value: current ? current.amount : '',
          placeholder: '0,00',
          required: true
        },
        {
          name: 'recDay',
          label: 'Día de vencimiento',
          type: 'number',
          value: current ? current.day : new Date().getDate(),
          placeholder: '1',
          required: true,
          help: 'Del 1 al 31. Si el mes no tiene ese día, se usa el último.'
        },
        {
          name: 'recCategory',
          label: 'Categoría',
          type: 'select',
          value: current ? current.categoryId : Store.billsCategoryId(),
          options: categoryFormOptions()
        },
        {
          name: 'recMethod',
          label: 'Medio de pago',
          type: 'select',
          value: current ? current.method : Store.defaultPaymentMethod(),
          options: Store.paymentMethods().map(function (method) {
            return { value: method, label: method };
          })
        }
      ]
    }).then(function (values) {
      if (!values) return;

      var amount = parseFloat(values.recAmount);
      var day = Math.round(Number(values.recDay));
      if (!(amount > 0)) { UI.toast('Ingresá un monto mayor a 0.', 'error'); return; }
      if (!(day >= 1 && day <= 31)) { UI.toast('El día tiene que estar entre 1 y 31.', 'error'); return; }

      var data = {
        name: values.recName.trim() || 'Servicio',
        amount: amount,
        day: day,
        categoryId: values.recCategory,
        method: values.recMethod
      };

      if (current) {
        Store.updateRecurring(current.id, data);
        UI.toast('Recurrente actualizado.', 'success');
      } else {
        Store.addRecurring(data);
        Store.ensureRecurringBills(Utils.currentMonthKey());
        UI.toast('Recurrente creado. Ya generamos el vencimiento de este mes.', 'success');
      }
    });
  }

  /* --- Eventos ----------------------------------------------------------- */
  function bind() {
    $('bill-form').addEventListener('submit', function (ev) {
      ev.preventDefault();

      var amount = parseFloat($('bill-amount').value);
      if (!(amount > 0)) { UI.toast('Ingresá un monto estimado mayor a 0.', 'error'); return; }

      var data = {
        name: $('bill-name').value.trim() || 'Servicio',
        amount: amount,
        dueDate: $('bill-date').value || Utils.todayISO(),
        status: $('bill-status').value,
        categoryId: $('bill-category').value || Store.billsCategoryId(),
        method: $('bill-method').value || Store.defaultPaymentMethod()
      };

      if (editingId) {
        Store.updateBill(editingId, data);
        UI.toast('Vencimiento actualizado.', 'success');
      } else {
        Store.addBill(data);
        UI.toast('Vencimiento agregado.', 'success');
      }
      resetForm();
    });

    $('bill-cancel-edit').addEventListener('click', resetForm);

    $('bill-show-paid').addEventListener('change', function (ev) {
      App.ui.showPaidBills = ev.target.checked;
      renderList();
    });

    $('bill-list').addEventListener('click', function (ev) {
      var btn = ev.target.closest('[data-action]');
      if (!btn) return;
      var id = btn.closest('[data-id]').getAttribute('data-id');
      var action = btn.getAttribute('data-action');

      if (action === 'edit') {
        startEdit(id);
      } else if (action === 'duplicate') {
        startDuplicate(id);
      } else if (action === 'pay') {
        payBillFlow(id);
      } else if (action === 'unpay') {
        UI.confirm({
          title: '¿Deshacer el pago?',
          message: 'El vencimiento volverá a "Pendiente". Si se había registrado el gasto, también se eliminará.',
          confirmLabel: 'Deshacer',
          danger: true
        }).then(function (ok) {
          if (!ok) return;
          Store.unpayBill(id);
          UI.toast('Pago deshecho.', 'info');
        });
      } else if (action === 'delete') {
        var bill = Store.bills().filter(function (b) { return b.id === id; })[0];
        if (!bill) return;
        if (editingId === id) resetForm();
        Store.removeBill(id);
        UI.actionToast('Vencimiento eliminado: ' + bill.name, 'Deshacer', function () {
          Store.addBill(bill);
          UI.toast('Vencimiento restaurado.', 'success');
        }, { icon: '🗑️' });
      }
    });

    // Recurrentes: alta, edición, pausa y borrado.
    $('btn-recurring-add').addEventListener('click', function () { openRecurringEditor(null); });

    $('recurring-list').addEventListener('click', function (ev) {
      var btn = ev.target.closest('[data-action]');
      if (!btn) return;
      var id = btn.closest('[data-id]').getAttribute('data-id');
      var action = btn.getAttribute('data-action');
      var recurring = Store.recurring().filter(function (r) { return r.id === id; })[0];
      if (!recurring) return;

      if (action === 'edit') {
        openRecurringEditor(id);
      } else if (action === 'toggle') {
        var wasActive = recurring.active;
        Store.toggleRecurring(id);
        UI.toast(wasActive ? 'Recurrente pausado.' : 'Recurrente activado.', 'info');
      } else if (action === 'delete') {
        UI.confirm({
          title: '¿Eliminar el recurrente "' + recurring.name + '"?',
          message: 'Se dejan de generar vencimientos nuevos. Los vencimientos que ya se generaron no se borran.',
          confirmLabel: 'Eliminar',
          danger: true
        }).then(function (ok) {
          if (!ok) return;
          Store.removeRecurring(id);
          UI.toast('Recurrente eliminado.', 'info');
        });
      }
    });
  }

  function render() {
    $('bill-show-paid').checked = App.ui.showPaidBills !== false;
    fillCategorySelect($('bill-category'));
    fillMethodSelect($('bill-method'));
    renderSummary();
    renderList();
    renderRecurring();
  }

  App.Bills = {
    init: function () {
      $('bill-date').value = Utils.todayISO();
      fillCategorySelect($('bill-category'), Store.billsCategoryId());
      fillMethodSelect($('bill-method'), Store.defaultPaymentMethod());
      bind();
    },
    render: render,
    resetForm: resetForm
  };
})(window.App);
