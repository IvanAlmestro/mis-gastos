/* =========================================================================
   app.js · Arranque, navegación entre vistas y acciones globales
   ========================================================================= */
window.App = window.App || {};

(function (App) {
  'use strict';

  var Utils = App.Utils;
  var Store = App.Store;
  var UI = App.UI;
  var $ = Utils.$;

  var VIEWS = ['resumen', 'gastos', 'estadisticas', 'vencimientos'];

  /** Estado de interfaz (no se persiste: es solo de sesión). */
  var ui = {
    view: 'resumen',
    month: Utils.currentMonthKey(),
    search: '',
    category: 'all',
    rangeFrom: '',
    rangeTo: '',
    chartType: 'doughnut',
    grouping: 'group', // 'group' = por categoría · 'sub' = por subcategoría
    evolutionRange: 6, // meses que muestra el gráfico de evolución
    showPaidBills: true,
    theme: 'light' // lo actualiza App.Theme al arrancar
  };
  App.ui = ui;

  /* --- Cabecera: mes activo + alertas de vencimientos -------------------- */
  function renderHeader() {
    var label = Utils.monthLabel(ui.month);

    // Actualiza todas las etiquetas de mes repartidas por la interfaz.
    document.querySelectorAll('[data-month-label]').forEach(function (el) {
      el.textContent = label;
    });
    $('header-month-chip').textContent = label;

    // Badge de vencimientos que requieren atención (vencidos o por vencer).
    var attention = Store.bills().filter(function (bill) {
      if (bill.status === 'pagado') return false;
      return Utils.daysUntil(bill.dueDate) <= 5;
    }).length;

    var badge = $('bills-badge');
    if (attention > 0) {
      badge.textContent = attention;
      badge.classList.remove('hidden');
    } else {
      badge.classList.add('hidden');
    }
  }

  /* --- Navegación -------------------------------------------------------- */
  function renderView() {
    VIEWS.forEach(function (view) {
      $('view-' + view).classList.toggle('hidden', view !== ui.view);
    });

    // En la vista de Gastos el formulario ya está a la vista: no hace falta el FAB.
    var quickAdd = $('btn-quick-add');
    if (quickAdd) quickAdd.hidden = ui.view === 'gastos';

    if (ui.view === 'resumen') App.Budget.render();
    else if (ui.view === 'gastos') App.Expenses.render();
    else if (ui.view === 'estadisticas') App.Stats.render();
    else if (ui.view === 'vencimientos') App.Bills.render();
  }

  function setView(view) {
    if (VIEWS.indexOf(view) < 0) return;
    ui.view = view;

    document.querySelectorAll('#tabs .tab').forEach(function (btn) {
      btn.setAttribute('aria-selected', String(btn.getAttribute('data-view') === view));
    });
    renderView();
  }

  function setMonth(monthKey) {
    ui.month = monthKey || Utils.currentMonthKey();
    $('month-picker').value = ui.month;
    // Genera los vencimientos de los recurrentes para meses actuales/futuros.
    Store.ensureRecurringBills(ui.month);
    renderHeader();
    renderView();
  }

  App.setView = setView;
  App.setMonth = setMonth;
  App.renderView = renderView;
  App.renderHeader = renderHeader;

  /* --- Exportaciones y copias locales ------------------------------------ */

  function exportBackup() {
    Utils.downloadFile('backup-gastos-' + Utils.todayISO() + '.json', Store.exportJSON());
    Store.markExported();
    UI.toast('Backup descargado. Guardalo fuera del navegador (Drive, mail, etc.).', 'success');
  }

  function csvCell(value) {
    return '"' + String(value == null ? '' : value).replace(/"/g, '""') + '"';
  }

  function exportCsv() {
    var expenses = Store.expenses().slice().sort(function (a, b) {
      return a.date < b.date ? -1 : (a.date > b.date ? 1 : 0);
    });

    if (!expenses.length) {
      UI.toast('Todavía no hay gastos para exportar.', 'info');
      return;
    }

    var rows = [['Fecha', 'Descripción', 'Categoría', 'Medio de pago', 'Monto']];
    expenses.forEach(function (expense) {
      rows.push([
        expense.date,
        expense.description,
        Store.categoryLabel(expense.categoryId),
        expense.method,
        String(expense.amount).replace('.', ',')
      ]);
    });

    // BOM + punto y coma: Excel en español abre bien los acentos y las columnas.
    var csv = '\ufeff' + rows.map(function (row) {
      return row.map(csvCell).join(';');
    }).join('\r\n');

    Utils.downloadFile('gastos-' + Utils.todayISO() + '.csv', csv, 'text/csv;charset=utf-8');
    Store.markExported();
    UI.toast('Exporté ' + expenses.length + ' gastos a CSV.', 'success');
  }

  function openSnapshots() {
    var snapshots = Store.snapshots();
    var lastExport = Store.lastExportAt();
    var message = 'Se guardan copias automáticas en este navegador (hasta 8, una cada 10 minutos como máximo). ';

    if (lastExport) {
      message += 'Última exportación: ' + new Date(lastExport).toLocaleString('es-AR') + '. ';
    } else {
      message += 'Todavía no exportaste un backup JSON. ';
    }

    message += 'Un backup JSON te protege si cambiás de dispositivo, limpiás el navegador o ' +
      'necesitás volver atrás después de un error.';

    if (!snapshots.length) message += ' Todavía no hay copias locales.';

    var options = [{ label: '⬇︎ Exportar backup ahora', value: 'export' }];
    snapshots.forEach(function (snapshot) {
      options.push({
        label: '↩ ' + new Date(snapshot.at).toLocaleString('es-AR') + ' · ' + snapshot.reason,
        value: String(snapshot.at),
        variant: 'ghost'
      });
    });

    UI.choose({
      title: 'Copias locales',
      message: message,
      options: options,
      cancelLabel: 'Cerrar'
    }).then(function (choice) {
      if (!choice) return;
      if (choice === 'export') { exportBackup(); return; }

      UI.confirm({
        title: '¿Restaurar esta copia?',
        message: 'Se reemplazan los datos actuales por los de la copia elegida. Antes guardamos una copia del estado actual por las dudas.',
        confirmLabel: 'Restaurar',
        danger: true
      }).then(function (ok) {
        if (!ok) return;
        var done = Store.restoreSnapshot(choice);
        UI.toast(done ? 'Copia restaurada.' : 'No se pudo restaurar la copia.', done ? 'success' : 'error');
      });
    });
  }

  /* --- Eventos globales -------------------------------------------------- */
  function bind() {
    // Pestañas
    $('tabs').addEventListener('click', function (ev) {
      var tab = ev.target.closest('.tab');
      if (tab) setView(tab.getAttribute('data-view'));
    });

    // Botón flotante: abre el formulario de gasto desde cualquier vista.
    $('btn-quick-add').addEventListener('click', function () {
      App.Expenses.openQuickAdd();
    });

    // Navegación de meses
    $('month-prev').addEventListener('click', function () {
      setMonth(Utils.shiftMonthKey(ui.month, -1));
    });
    $('month-next').addEventListener('click', function () {
      setMonth(Utils.shiftMonthKey(ui.month, 1));
    });
    $('btn-today').addEventListener('click', function () {
      setMonth(Utils.currentMonthKey());
    });
    $('month-picker').addEventListener('change', function (ev) {
      setMonth(ev.target.value || Utils.currentMonthKey());
    });

    // Exportar backup
    $('btn-export').addEventListener('click', exportBackup);

    // Exportar gastos a CSV (para abrir en Excel / Google Sheets)
    $('btn-export-csv').addEventListener('click', exportCsv);

    // Copias locales automáticas
    $('btn-snapshots').addEventListener('click', openSnapshots);

    // Importar backup
    $('btn-import').addEventListener('click', function () {
      $('file-import').click();
    });
    $('file-import').addEventListener('change', function (ev) {
      var file = ev.target.files && ev.target.files[0];
      if (!file) return;

      var reader = new FileReader();
      reader.onload = function () {
        UI.confirm({
          title: '¿Restaurar este backup?',
          message: 'Se reemplazarán todos los datos actuales por los del archivo seleccionado.',
          confirmLabel: 'Restaurar',
          danger: true
        }).then(function (ok) {
          if (!ok) return;
          var success = Store.importJSON(reader.result);
          UI.toast(success ? 'Backup restaurado correctamente.' : 'El archivo no es un backup válido.',
            success ? 'success' : 'error');
        });
      };
      reader.readAsText(file);
      ev.target.value = ''; // permite volver a elegir el mismo archivo
    });

    // Menú de la tuerquita: se cierra al elegir una acción, tocar afuera o Escape.
    var actionsMenu = $('menu-actions');
    if (actionsMenu) {
      var actionsPanel = actionsMenu.querySelector('.menu-panel');

      // Mantiene el panel dentro de la pantalla (en el celular el ícono puede
      // quedar al inicio de la fila y el menú se saldría por la izquierda).
      var placeActionsPanel = function () {
        if (!actionsMenu.open || !actionsPanel) return;
        actionsPanel.style.left = '0px';
        actionsPanel.style.right = 'auto';
        var menuRect = actionsMenu.getBoundingClientRect();
        var width = actionsPanel.offsetWidth;
        var left = Math.min(menuRect.right - width, window.innerWidth - width - 8);
        left = Math.max(8, left);
        actionsPanel.style.left = (left - menuRect.left) + 'px';
      };

      actionsMenu.addEventListener('toggle', placeActionsPanel);
      window.addEventListener('resize', placeActionsPanel);
      actionsMenu.addEventListener('click', function (ev) {
        if (ev.target.closest('.menu-item')) actionsMenu.open = false;
      });
      document.addEventListener('click', function (ev) {
        if (actionsMenu.open && !actionsMenu.contains(ev.target)) actionsMenu.open = false;
      });
      document.addEventListener('keydown', function (ev) {
        if (ev.key === 'Escape' && actionsMenu.open) actionsMenu.open = false;
      });
    }

    // Atajos de teclado: 1-4 cambian de vista, "N" anota un gasto y "D" alterna el tema.
    document.addEventListener('keydown', function (ev) {
      if (ev.metaKey || ev.ctrlKey || ev.altKey) return;
      if (ev.target && ev.target.matches && ev.target.matches('input, select, textarea')) return;
      if ($('modal-root').firstChild) return; // hay un modal abierto

      if (ev.key === 'd' || ev.key === 'D') { App.Theme.toggle(); return; }
      if (ev.key === 'n' || ev.key === 'N') { ev.preventDefault(); App.Expenses.openQuickAdd(); return; }

      var index = ['1', '2', '3', '4'].indexOf(ev.key);
      if (index >= 0) setView(VIEWS[index]);
    });

    // Cualquier cambio en el store re-renderiza la cabecera y la vista activa.
    Store.subscribe(function () {
      renderHeader();
      renderView();
    });
  }

  /* --- Arranque ---------------------------------------------------------- */
  function init() {
    Store.init();          // carga datos de localStorage
    App.Theme.init();      // aplica el tema claro/oscuro guardado
    App.Sync.init();       // sincronización opcional con Firebase (si está configurada)

    App.Budget.init();
    App.Expenses.init();
    App.Stats.init();
    App.Bills.init();

    bind();

    setMonth(Utils.currentMonthKey());
    setView('resumen');
  }

  document.addEventListener('DOMContentLoaded', init);
})(window.App);
