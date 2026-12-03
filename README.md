# 💸 Mis Gastos — Panel de presupuesto mensual

Aplicación web local (**SPA**) para controlar los gastos personales y el presupuesto
mensual.

Funciona directamente en el navegador, sin backend ni base de datos: **todos los datos
se guardan en `localStorage`** y se pueden respaldar/restaurar con un archivo JSON.
Incluye **presupuesto por categoría**, **ritmo diario y proyección**, **gastos fijos
recurrentes**, búsqueda por rango de fechas, exportación a CSV y copias locales automáticas.

---

## ▶️ Cómo ejecutarla

**Opción 1 (la más simple):** abrí `index.html` con doble clic en tu navegador.
Los scripts son clásicos (no módulos ES) justamente para que `file://` funcione sin servidor.

**Opción 2 (recomendada para desarrollo):** levantá un servidor estático.

```bash
# con Python
python3 -m http.server 8080

# o con Node
npx serve .
```

Luego abrí <http://localhost:8080>.

> Requiere conexión a internet la primera vez, porque Tailwind CSS, Chart.js y la tipografía
> Inter se cargan por CDN. Sin conexión, la app sigue funcionando pero sin estilos ni gráfico
> (las estadísticas muestran un aviso amable).

---

## 📁 Estructura de archivos

```
.
├── index.html              # Marcado de la SPA: cabecera, pestañas y las 4 vistas
├── css/
│   └── styles.css          # Componentes propios (cards, botones, chips, modales, toasts…)
└── js/
    ├── core/               # Motor de la app (no depende de las pantallas)
    │   ├── utils.js        # Funciones puras: fechas, moneda es-AR, ids, escape de HTML
    │   ├── store.js        # Estado central + persistencia, merge de sync, copias y backup
    │   ├── ui.js           # Toasts y modales reutilizables (confirm / choose / form)
    │   ├── charts.js       # Envoltorio de Chart.js (torta y barras horizontales)
    │   ├── theme.js        # Modo claro / oscuro (preferencia guardada + preferencia del SO)
    │   ├── firebase-config.js  # ⚙️ Tus credenciales de Firebase (lo completás vos)
    │   └── sync.js         # Sincronización opcional entre dispositivos (Firebase)
    ├── views/              # Una pantalla por archivo
    │   ├── budget.js       # Vista 1 · Resumen, ingresos, límites y ritmo del mes
    │   ├── expenses.js     # Vista 2 · Anotador rápido de gastos + historial
    │   ├── stats.js        # Vista 3 · Estadísticas y diagnósticos
    │   └── bills.js        # Vista 4 · Vencimientos + gastos fijos recurrentes
    └── app.js              # Arranque, navegación, selector de mes y backup
```

Cada archivo de `js/` es un **módulo** que se registra en el namespace global `App`
(patrón IIFE), por lo que no hay dependencias de build y el orden de carga es explícito
en `index.html`. `core/` es el motor y `views/` las pantallas.

---

## ✨ Funcionalidades

### 1. Resumen de balance (presupuesto mensual)
- Registro de **ingresos** con concepto, monto, fecha y nota.
- Tarjetas en tiempo real:
  - **Dinero disponible total** → histórico: todos los ingresos menos todos los gastos.
  - **Total gastado en el mes** → con la cantidad de movimientos.
  - **Saldo restante del mes** → con **barra de progreso que cambia de color**
    (verde → ámbar → naranja → rojo según cuánto presupuesto queda).
- **Filtro por mes/año** (selector + botones ‹ › + botón *Hoy*) para revisar meses anteriores.
- **El saldo no se reinicia cada mes**: el presupuesto disponible del mes es
  *sobrante de meses anteriores + ingresos del mes* y el saldo restante es ese
  presupuesto menos los gastos del mes. Así, si en diciembre no cargaste un ingreso
  nuevo, el saldo sigue mostrando lo que quedó de noviembre en vez de dar negativo.
- **Límites por categoría**: definí cuánto querés gastar como máximo en cada uno de los
  7 grupos (Comida, Social, Fijos, Transporte, Actividad física, Antojo, Otros). Cada
  grupo muestra su barra de consumo con el mismo código de colores y avisa cuánto queda
  o cuánto te pasaste. El botón **⧉ Copiar mes anterior** trae los límites del mes previo.
- **Ritmo diario y proyección** (solo para el mes en curso): promedio gastado por día,
  ritmo ideal para llegar a fin de mes, proyección según lo gastado hasta hoy y una
  sugerencia de cuánto podés gastar por día en los días que quedan.
- El orden de la pantalla prioriza **registrar ingresos primero**; después vienen los
  límites por categoría y el ritmo del mes.

### 2. Anotador rápido de gastos
- Formulario pensado para cargar un gasto en segundos: descripción, monto,
  fecha (por defecto hoy), categoría y medio de pago.
- **Categorías de dos niveles**: elegís un grupo y después una subcategoría.
  - **Comida**: Súper/Despensa, Verdulería, Carnicería, Pollería, Panadería, Agua.
  - **Social**: Juntada, Bar, Evento.
  - **Fijos**: Alquiler, Internet, Celular, Otro.
  - **Transporte**: SUBE, Viaje, Gasto bici, Otro.
  - **Actividad física**: Fútbol, Voley, Tenis, Gimnasio.
  - **Antojo**: Helado, Comida, Dulce, Online.
  - **Otros**: Otros, Regalos, Salud, Libro, Ropa.
- **Chips en dos niveles**: fila de grupos y, debajo, las subcategorías del grupo activo.
  También podés **crear categorías propias** (nombre, emoji y color), que aparecen en *Propias*;
  al eliminarlas sus gastos pasan a *Otros*.
- **Medios de pago**: solo **Efectivo** y **Débito / Transferencia** (por defecto).
  Los gastos viejos con *Mercado Pago / Billetera* se migran automáticamente a débito/transferencia.
- Historial con **buscador** (descripción, grupo/subcategoría o medio de pago), **filtro por
  subcategoría** agrupado y botones de **editar**, **duplicar** (⧉, copia el gasto al
  formulario con la fecha de hoy para volver a cargarlo) y **eliminar**.
- **Búsqueda por rango de fechas (Desde / Hasta)**: al elegir fechas, el buscador recorre
  **todo el historial** en vez de limitarse al mes seleccionado. El botón *Limpiar rango*
  vuelve a la vista normal del mes.
- **Deshacer al eliminar**: el gasto se borra al instante y queda un aviso con el botón
  **Deshacer** durante unos segundos. Lo mismo aplica a ingresos y vencimientos, así que
  ya no hace falta confirmar cada borrado con un modal.

### 3. Estadísticas para recortar gastos
- Gráfico **Chart.js** con el monto y el porcentaje, con dos modos: **🍩 torta** y
  **📊 barras horizontales**, y un selector para verlo **por categoría** (grupos) o
  **por subcategoría** (ej. *Comida · Súper/Despensa*).
- Desglose numérico con barras de proporción (sigue el selector anterior).
- **Evolución mensual**: gráfico de barras con el total gastado en los últimos **6 o 12
  meses** (selector), más una comparación del **mes seleccionado contra el anterior** con
  el monto de cada uno y la variación porcentual.
- Tres tarjetas de diagnóstico rápido:
  - **Top gastos más grandes** → los 3 gastos individuales más altos del mes.
  - **Categoría más frecuente** → la de mayor cantidad de transacciones (gastos hormiga),
    con el promedio por compra.
  - **Categoría de mayor impacto** → la que consume el mayor porcentaje del presupuesto.

### 4. Agenda de vencimientos y gastos fijos
- Alta de vencimientos con **servicio/concepto**, **monto estimado**, **fecha**,
  **categoría**, **medio de pago** y **estado** (Pendiente / Pagado).
- Botón **⧉ Duplicar** que copia el vencimiento al formulario para el **mes siguiente**
  (ajustando el día si el mes es más corto), ideal para cargar rápido el próximo período.
- **Alertas visuales automáticas**: etiqueta **amarilla** si vence dentro de los próximos
  5 días, **roja** si está vencido, y un contador en la pestaña con lo que requiere atención.
- Botón **“✓ Pagar”** que pregunta si querés **descontar automáticamente el monto como gasto**
  usando la **categoría y el medio de pago del vencimiento**. También se puede deshacer el
  pago (y elimina el gasto asociado).
- Resumen de total pendiente, vencidos y próximos a vencer.
- **Gastos fijos recurrentes**: creá una plantilla (nombre, monto, categoría, medio y día
  del mes). La app genera **un vencimiento por mes** de forma idempotente (no duplica si ya
  existe) y solo para meses actuales o futuros. Se pueden **pausar/activar**, editar o
  eliminar; al eliminar la plantilla no se borran los vencimientos ya generados.

### Extras
- **Modo oscuro** completo (ver más abajo).
- **Sincronización opcional** entre PC y celular con Firebase (botón **☁️**; ver más abajo),
  con **merge por ítem** y la **última sincronización visible** en la cabecera.
- **Exportar / Importar backup JSON** desde la tuerquita **⚙️** de la cabecera (con confirmación antes de reemplazar datos).
- **Exportar gastos a CSV** (⚙️ → *Exportar gastos*): planilla compatible con Excel / Google
  Sheets, con fecha, descripción, categoría, medio de pago y monto.
- **Copias locales automáticas** (⚙️ → *Copias locales*): se guarda un snapshot del estado
  como máximo cada 10 minutos (hasta 8) y se puede **restaurar** cualquiera desde el menú.
  Antes de restaurar o importar se guarda una copia del estado actual por las dudas.
- **Botón flotante “＋ Gasto”** visible en todas las vistas (se oculta en *Gastos*, donde el
  formulario ya está a la vista): lleva al anotador y deja el cursor en la descripción.
- Atajos de teclado **1–4** para cambiar de vista, **N** para anotar un gasto y **D** para
  alternar el tema.
- Diseño responsive, estados vacíos cuidados y notificaciones (toasts).
- **Diseño pensado para celular**: cabecera compacta, las 4 pestañas siempre visibles,
  formularios en dos columnas, listas con el monto arriba y las acciones debajo, botones
  táctiles, inputs de 16 px (evita el zoom de iOS) y modales con scroll.

---

## 💾 Backups y cuándo se pueden perder los datos

**¿Para qué sirve el backup?** Para tener una copia de tus datos **fuera del navegador**.
`localStorage` vive dentro de un navegador, en un dispositivo y en un origen concreto, así
que no sirve como archivo personal a largo plazo. El JSON exportado te permite:

- recuperar todo si cambiás de celular, de PC o de navegador;
- volver a cargar los datos si limpiás la caché o el almacenamiento del sitio;
- conservar un histórico aunque la app cambie de dominio (por ejemplo, pasar de abrir
  `index.html` con `file://` a usarla en GitHub Pages);
- volver atrás después de una importación equivocada o de un error propio.

**¿Cuándo se pueden borrar o perder los datos?**

- **Limpieza del navegador**: al borrar “datos de sitios”, caché o historial con la opción
  de almacenamiento incluida, `localStorage` se elimina.
- **Modo privado / incógnito**: lo cargado desaparece al cerrar la ventana.
- **Cambio de dispositivo, navegador o perfil**: cada uno tiene su propio `localStorage`;
  no se comparte solo. Tampoco se comparte entre `file://`, `localhost` y el dominio publicado.
- **Desinstalar el navegador o la app**: se pierden los datos guardados por ese navegador.
- **Importar un backup viejo o usar “Reset”**: reemplaza el estado actual. La app guarda
  una copia previa automáticamente, pero conviene exportar antes igual.
- **Sincronización**: si dos dispositivos editan **el mismo ítem** casi al mismo tiempo,
  gana el cambio con `updatedAt` más nuevo. El merge por ítem evita que se borren altas
  distintas, pero no puede conservar dos versiones del mismo registro.
- **Almacenamiento lleno o datos corruptos**: casos raros, pero posibles si el navegador
  queda sin espacio o el JSON guardado se daña.

**Diferencia entre los dos tipos de copia:**

| Copia | Dónde vive | Sirve para |
|---|---|---|
| **Snapshot local** (⚙️ → *Copias locales*) | En el mismo navegador | Deshacer errores, importaciones o resets recientes |
| **Backup JSON** (⚙️ → *Exportar backup*) | Archivo tuyo (Drive, mail, pendrive…) | Cambio de dispositivo, limpieza del navegador, respaldo a largo plazo |

El **CSV** es solo una exportación de gastos para analizar en una planilla: **no** sirve
para restaurar la app. Se recomienda exportar un **JSON** cada tanto (por ejemplo, una vez
por mes o después de cargar movimientos importantes) y guardarlo fuera del navegador.

---

## 🌙 Modo oscuro

- Botón **🌙 / ☀️** en la cabecera para alternar el tema; también con la tecla **D**.
- La preferencia se guarda en `localStorage` (clave `gastos-estudiante:theme`) y se
  aplica **antes de pintar** para evitar el destello blanco al cargar.
- Si nunca elegiste un tema, la app **sigue la preferencia del sistema operativo** y
  reacciona en vivo si el SO cambia de claro a oscuro.
- Los gráficos de Chart.js, los controles nativos (`date`, `month`, `checkbox`) y los
  `scrollbars` también se adaptan al tema.
- Implementado con la clase `dark` en `<html>`: utilidades `dark:` de Tailwind +
  variables CSS propias en `css/styles.css`.

---

## 🚀 Publicarlo gratis (y usarlo desde el celular y la PC)

La app es **100 % estática** (`index.html` + `css/` + `js/`), así que se puede hostear
gratis en cualquiera de estas dos opciones. En ambas, cada `git push` **vuelve a
desplegar automáticamente**, es decir, la app se mantiene actualizada sola.

### Opción A · Vercel (la más simple)
1. Subí el proyecto a un repositorio de GitHub.
2. Entrá a <https://vercel.com>, iniciá sesión con GitHub y elegí **Add New → Project**.
3. Seleccioná el repositorio. Vercel detecta que es un sitio estático: **no cambies**
   el *Framework Preset* (dejalo en *Other*) y dejá vacío el *Build Command*.
   El *Output Directory* es la raíz (`.`).
4. **Deploy**. Te queda una URL tipo `https://mis-gastos.vercel.app` accesible desde
   cualquier dispositivo.

### Opción B · GitHub Pages (recomendada)
El repo ya incluye el workflow `.github/workflows/deploy-pages.yml` y `.nojekyll`.

1. Creá un repositorio en GitHub (vacío, sin README/licencia inicial para evitar conflictos).
2. En tu máquina, dentro del proyecto:
   ```bash
   git remote add origin https://github.com/<tu-usuario>/<tu-repo>.git
   git push -u origin main
   ```
   (El proyecto ya está inicializado en la rama `main`.)
3. En GitHub: **Settings → Pages → Build and deployment → Source: GitHub Actions**.
4. Cada push a `main` publica automáticamente la app en:
   `https://<tu-usuario>.github.io/<tu-repo>/`.

> Si tu rama por defecto fuera `master`, cambiá `branches: [main]` en el workflow. El
> archivo `.nojekyll` evita que Jekyll interfiera con las carpetas `css/` y `js/`.

> **Caché:** GitHub Pages sirve los archivos con `cache-control: max-age=600` (10 min).
> Por eso `index.html` carga el CSS y los JS con `?v=11`. **Cada vez que modifiques
> código, subí ese número** (por ejemplo `?v=12`) en todas las etiquetas: así los
> dispositivos descargan la versión nueva sin esperar ni hacer "recarga forzada".

> **Deploy:** el workflow tiene dos pasos (`build` sube el artifact y `deploy` lo
> publica). Es a propósito: así `deploy-pages` no busca el artifact antes de que
> termine de subirse (el error típico es `No artifacts named "github-pages"`).

### ☁️ Sincronización entre PC y celular
Por defecto **no** hay sincronización: `localStorage` es **por navegador y por
dispositivo**, así que lo que cargás en el celular no aparece en la PC (y viceversa).
La app trae lista una sincronización **gratuita con Firebase** para resolverlo, explicada
en la sección siguiente. Si no la configurás, seguís moviendo datos con
**Exportar / Importar JSON** desde la tuerquita **⚙️** de la cabecera.

---

## ☁️ Sincronización entre PC y celular (Firebase)

La app puede mantener los datos iguales en todos tus dispositivos usando
**Firebase Realtime Database** (plan gratuito *Spark*), sin backend propio.

### Cómo se usa (una vez configurado)
1. La primera vez que abrís la app aparece una **bienvenida** que explica para qué sirve
   el código. Tocá **☁️ Activar sincronización** (o el botón **☁️** de la cabecera cuando
   quieras).
2. La app ya propone un código aleatorio largo tipo `gastos-luna-k7p2m9qz`. Podés tocar
   **🎲 Generar otro** si no te gusta, o **📋 Copiar código** para llevarlo a otro
   dispositivo. Usá el **mismo código** en todos tus dispositivos: es como tu usuario.
3. Listo. Los cambios se suben solos y bajan en el otro dispositivo. El ícono muestra el
   estado: ✅ sincronizado · 🔄 subiendo · ⏳ conectando · ⚠️ error · ☁️ desactivado, y al
   lado se ve **hace cuánto** fue la última sincronización. Con la sync activa, el botón ☁️
   también tiene **📋 Copiar código** y **✏️ Cambiar código**.

**Resolución de conflictos:** la sincronización ya **no sube el estado completo a ciegas**.
Cada cambio se combina con una **transacción de Firebase** y un **merge por ítem**: se
comparan los `updatedAt` de cada gasto, ingreso, vencimiento, presupuesto o recurrente, y
se respetan los **tombstones** (marcas de borrado). Así, si un dispositivo carga un gasto
y el otro carga otro distinto casi al mismo tiempo, **se conservan los dos**. Solo si se
edita **el mismo registro** en ambos lados gana la versión con `updatedAt` más nuevo.

### Para pasárselo a amigos (sin crear cuentas)
Mandales solo el link <https://ivanalmestro.github.io/mis-gastos/>, **sin tu código**.
Cada amigo abre la app, toca ☁️ y genera **su propio código**: así cada uno ve solamente
sus datos y no se pisan entre todos. No hace falta Firebase Auth ni registrarse.

Si en cambio varios usan **el mismo código**, verán y compartirán los datos de todos. El
merge por ítem reduce las pisadas, pero si dos personas editan el mismo registro a la vez
una de las dos versiones va a ganar. Para grupos de más de una persona conviene un código
por persona.

### Configurar Firebase (5 minutos, una sola vez)
1. Entrá a <https://console.firebase.google.com> y **creá un proyecto** (podés desactivar
   Google Analytics).
2. **Build → Realtime Database → Create Database**. Elegí una región y creala (podés empezar
   en modo bloqueado; vas a pegar las reglas abajo).
3. **Project settings (⚙️) → General → Your apps**: agregá una app **Web (`</>`)** y copiá
   el objeto `firebaseConfig`.
4. Pegá esos valores en **`js/core/firebase-config.js`** (imprescindible: `databaseURL`,
   con forma `https://<proyecto>-default-rtdb.firebaseio.com`).
5. En Realtime Database, pestaña **Rules**, usá unas reglas acotadas al nodo de la app y con
   validación mínima (no hay login, así que la protección real es tu **código secreto**):

   ```json
   {
     "rules": {
       ".read": false,
       ".write": false,
       "mis-gastos": {
         "$code": {
           ".read": "$code.matches(/^[a-z0-9-]{6,64}$/)",
           ".write": "$code.matches(/^[a-z0-9-]{6,64}$/)"
         }
       }
     }
   }
   ```

   > Esto limita acceso al espacio `mis-gastos/<código>` y exige la estructura esperada, pero
   > **no reemplaza autenticación**: cualquiera que conozca la URL de la base **y** tu código
   > podría leer/escribir ese nodo. Usá un código **largo y aleatorio** (no compartido).
   > Para seguridad fuerte, el siguiente paso es sumar **Firebase Auth** y reglas por usuario.

6. Hacé commit y `git push` para que GitHub Pages publique la config. Luego, en PC y celu,
   abrí la app, tocá **☁️** y cargá el **mismo código**.

### Privacidad
Con esto, los datos viajan a los servidores de Google (Firebase). Si preferís que **no
salgan de tu dispositivo**, no configures esta sección: la app sigue siendo 100 % local.

---

## 🗃️ Modelo de datos (`localStorage` → clave `gastos-estudiante:v1`)

```json
{
  "version": 2,
  "updatedAt": 1794861374900,
  "categories": [{ "id": "comida-supermercado", "name": "Súper/Despensa", "icon": "🛒", "color": "#10b981", "parentId": "comida", "custom": false, "updatedAt": 1794861374900 }],
  "incomes":  [{ "id": "inc_x", "date": "2026-11-01", "amount": 150000, "concept": "Transferencia mensual", "note": "", "updatedAt": 1794861374900 }],
  "expenses": [{ "id": "exp_y", "date": "2026-11-03", "amount": 18000, "description": "Súper", "categoryId": "comida-supermercado", "method": "Débito / Transferencia", "billId": null, "updatedAt": 1794861374900 }],
  "bills":    [{ "id": "bill_z", "name": "Internet", "amount": 12000, "dueDate": "2026-11-20", "status": "pendiente", "paidAt": null, "expenseId": null, "categoryId": "fijos-internet", "method": "Débito / Transferencia", "templateId": null, "updatedAt": 1794861374900 }],
  "budgets":  [{ "id": "budget_2026-11_comida", "month": "2026-11", "groupId": "comida", "amount": 80000, "updatedAt": 1794861374900 }],
  "recurring": [{ "id": "rec_x", "name": "Alquiler", "amount": 200000, "categoryId": "fijos-alquiler", "method": "Débito / Transferencia", "day": 5, "active": true, "generatedMonths": ["2026-11"], "updatedAt": 1794861374900 }],
  "tombstones": { "expenses": { "exp_viejo": 1794861374900 } }
}
```

Los grupos (Comida, Social, Fijos, Transporte, Actividad física, Antojo, Otros) son
definiciones fijas en `js/core/store.js`; cada gasto guarda la **subcategoría** en
`categoryId`. Al importar o cargar desde `localStorage`, el estado se **normaliza** y se
migra solo desde la versión 1: se garantizan todas las subcategorías por defecto, se
convierten las categorías viejas (*Alimentación / Súper* → *Comida · Súper/Despensa*,
*Facturas / Servicios* → *Fijos · Otro*, etc.), se pasa *Mercado Pago / Billetera* a
*Débito / Transferencia* y cualquier categoría inexistente se reasigna a *Otros*.

Cada entidad tiene su **`updatedAt`** (marca del último cambio). La sincronización lo usa
para combinar por ítem, y `tombstones` guarda la fecha de los borrados para que un
dispositivo atrasado no “resucite” datos eliminados. Los presupuestos se identifican por
`month` + `groupId`, y los recurrentes recuerdan en `generatedMonths` qué meses ya
generaron para no duplicar vencimientos.

---

## 🧱 Decisiones técnicas

- **Sin build step.** Tailwind por CDN + Chart.js por CDN + JS clásico modular.
  Así la app se abre con doble clic y no hay `npm install` ni bundler.
- **Un solo origen de verdad.** Todo cambio de datos pasa por `Store.commit()`, que
  persiste en `localStorage` y notifica a la UI. Ningún módulo escribe el estado directamente.
- **Sync sin pisadas.** El estado remoto se combina con una transacción de Firebase y un
  merge determinista por entidad (`Store.mergeStates`), no se reemplaza el árbol completo.
- **Copias en capas.** Snapshots automáticos dentro del navegador para errores recientes y
  backup JSON fuera del dispositivo para cambios de equipo u origen.
- **Re-render por vista.** Al cambiar de datos solo se vuelve a pintar la vista activa,
  lo que evita perder el foco mientras se escribe en el buscador.
- **Modales con Promesas.** `UI.confirm()`, `UI.choose()` y `UI.form()` devuelven promesas,
  lo que hace que los flujos (confirmar borrado, preguntar si descontar un pago, crear una
  categoría) se lean de forma lineal.
- **Escapado de HTML** en todo texto ingresado por el usuario (`Utils.escapeHtml`).
- **Montos con `Intl.NumberFormat('es-AR')`** y redondeo a 2 decimales para evitar errores
  de coma flotante.

---

## 🧪 Verificación

Se probó el **Store v2** con 36 pruebas sin navegador: presupuestos y copia entre meses,
generación idempotente de recurrentes, merge por ítem con `updatedAt`, tombstones,
snapshots, importación y reset.

También se corrió una batería **E2E con Chrome headless (Puppeteer)** sobre el
`index.html` real, cubriendo las 4 vistas: alta/edición/borrado de gastos e ingresos,
buscador y filtros, **rango de fechas global**, creación de categorías propias, gráfico y
diagnósticos, **límites por categoría** y **ritmo/proyección**, **gastos recurrentes**,
vencimientos con categoría/medio y **duplicar**, pago con descuento automático y deshacer,
navegación de meses, persistencia, **exportación CSV**, panel de **copias locales**,
backup/import, el **modo oscuro** (toggle, persistencia, recoloreo del gráfico, icono/ARIA
y atajo `D`) y la **sincronización** (botón, códigos largos, última sync visible,
degradación elegante sin configurar), verificando que no haya errores de consola.

Además hay **19 pruebas E2E de diseño celular** a 390 px y 320 px: orden de Resumen,
cabecera compacta, pestañas sin scroll, formularios en dos columnas, filas legibles,
botones táctiles, modales con scroll y ausencia de desborde horizontal.
