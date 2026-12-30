---
url: https://support.google.com/googleplay/android-developer/answer/6135870?hl=es-CO
retrieved: 2026-12-29
command: firecrawl scrape https://support.google.com/googleplay/android-developer/answer/6135870?hl=es-CO --only-main-content --max-age 0 --format markdown,rawHtml --json
statusCode: 200
transport: firecrawl-cli
completeness: full
title: Descarga y exporta informes mensuales - Ayuda de Play Console
---
# Descarga y exporta informes mensuales

A partir de octubre de 2026, actualizaremos la columna **Descripción del cargo** en los informes de ganancias y de facturación basados en facturas.

Para reflejar las [nuevas estructuras de cargos de servicio](https://support.google.com/googleplay/android-developer/answer/16954621), la columna **Descripción del cargo** ahora incluirá los siguientes valores cuando corresponda:

- APPS\_GAMES\_PROGRAM
- APPS\_GAMES\_PROGRAM\_NEW\_INSTALL

Si usas flujos de trabajo automatizados que dependen de coincidencias exactas para los valores, es posible que debas realizar actualizaciones. Revisa y actualiza tus flujos de trabajo según corresponda.

Puedes usar Play Console para descargar informes mensuales sobre apps individuales que te ayudarán a realizar un seguimiento de tu app y comprender su rendimiento.

## Tipos de informes

Informes detallados

Informes globales

## Cómo descargar informes

1. Abre [Play Console](https://play.google.com/apps/publish/).
2. Ve a la página **Informes de apps de Play** ( **Administrar cuenta > Informes de apps de Play**) y selecciona **Opiniones**, **Estadísticas** o **Finanzas**.
3. En "Selecciona una aplicación", ingresa y selecciona el nombre de tu app.
4. Selecciona el año y mes del informe que quieres descargar.

**Nota**: Los informes financieros incluyen todas las apps de tu cuenta.

## Descarga informes desde Google Cloud Storage

Los informes están disponibles en Google Cloud Storage. Los datos se registran a diario y se publican en archivos CSV mensuales en un plazo de entre 3 y 7 días. Los informes se almacenan en un bucket privado de Google Cloud Storage de tu cuenta de desarrollador de Google Play.

Puedes acceder a los informes desde [Google Cloud Storage](https://cloud.google.com/storage/docs/overview) en el navegador o de forma programática con [gsutil](https://cloud.google.com/storage/docs/gsutil). También puedes usar otras herramientas para acceder a tu bucket de Cloud Storage mediante programación. Te recomendamos que compiles sistemas que no dependan de que las exportaciones se actualicen en un momento específico.

**Sugerencia**: Si quieres importar los informes desde Google Cloud Storage a [BigQuery](https://cloud.google.com/bigquery/), debes convertir los archivos CSV de `UTF-16` a `UTF-8`.

### Busca tu URI de Google Cloud Storage

Para copiar tu [URI de Google Cloud Storage](https://cloud.google.com/bigquery-transfer/docs/cloud-storage-transfer-overview#google-cloud-storage-uri), haz clic en **Copiar el URI de Cloud Storage** junto al encabezado de la sección correspondiente en las páginas **Informes de apps de Play**.

El URI de Cloud Storage comienza con `pubsite_prod_rev` (por ejemplo, `pubsite_prod_rev_01234567890987654321`).

Cómo descargar informes con una herramienta de línea de comandos

1. Instala la [herramienta gsutil](https://developers.google.com/storage/docs/gsutil).


   - Asegúrate de autenticar tu cuenta con otra que tenga acceso a Play Console.
   - Durante el proceso de instalación, si utilizas la herramienta gsutil por primera vez y no tienes ningún otro proyecto configurado en Google Cloud Storage, puedes escribir el nombre de tu app cuando se te solicite un ID del proyecto.
2. Para encontrar el ID de bucket de informes, haz clic en **Copiar el URI de Cloud Storage** junto al encabezado de la sección correspondiente en las páginas **Informes de apps de Play**.

   - El URI de Cloud Storage comienza con `pubsite_prod_rev` (por ejemplo, `pubsite_prod_rev_01234567890987654321`).
3. Usa el comando `gsutil cp` para descargar los informes.

   - Para ver los comandos adicionales que pueden ayudarte a acceder a tus informes, consulta la [documentación de gsutil](https://cloud.google.com/storage/docs/gsutil).

Los informes se organizan en directorios que tienen los nombres de cada tipo de informe. Los nombres de los archivos CSV incluyen el tipo de informe, el nombre del paquete, el período y la dimensión (si corresponde).

Cómo descargar informes con una biblioteca cliente y una cuenta de servicio

### Paso 1: Crea una cuenta de servicio

1. Abre [consola de Google Cloud](https://console.developers.google.com/).
2. Si ya tienes un proyecto, usa el menú desplegable para seleccionarlo. Si no tienes ninguno o deseas crear uno nuevo, haz clic en **Crear proyecto**.
3. Selecciona el ícono de menú ![Ícono de menú](https://lh3.googleusercontent.com/JHkOmf1W06uPhdD8DgqC3P3H2gbRTSOFgxXxXnflj3SHagt6iIi7Oiky_9zvDk1yzmc=w18) \> **Permisos** \> **Cuentas de servicio** \> **Crear cuenta de servicio**.
4. Sigue las instrucciones en pantalla y selecciona **Crear**.
5. Copia la dirección de correo electrónico que aparece.
   - Por ejemplo: `accountName@project.iam.gserviceaccount.com`

### Paso 2: Agrega la cuenta de servicio a Play Console

1. Abre [Play Console](https://play.google.com/apps/publish/).
2. Selecciona **Usuarios y permisos** \> **Invitar a usuarios nuevos.**
3. Pega o escribe la dirección de correo electrónico asociada con tu cuenta de servicio.
4. Selecciona los permisos en función de los tipos de informes que necesitas.
   - **Sugerencia:** Lee el artículo [Cómo agregar usuarios a la cuenta de desarrollador y administrar permisos](https://support.google.com/googleplay/android-developer/answer/2528691) para comprender los diferentes niveles de acceso que tienen los usuarios y los derechos que les otorgan los diferentes permisos.
5. Haz clic en **Agregar usuario**. Se agregará la cuenta de servicio a tu cuenta.

### Paso 3: Recupera informes con una llamada a la API

1. Instala la [biblioteca cliente de API](https://developers.google.com/api-client-library/) para el código de idioma de tu preferencia.
2. Configura el código que realiza la llamada a la API para usar la autenticación de servidor a servidor `OAuth2` y solicitarle autorización al permiso de `OAuth2` ( [https://www.googleapis.com/auth/devstorage.read\_only](https://www.googleapis.com/auth/devstorage.read_only)).
3. Emite llamadas a la API autenticadas para obtener informes.

Ver un ejemplo (Python)

Si usaste Python para obtener informes, aquí verás un ejemplo de código:

`import json`

`from httplib2 import Http`

`from oauth2client.client import SignedJwtAssertionCredentials`

`from apiclient.discovery import build`

`# Change these variables to fit your case`

`client_email = 'your service account here'`

`json_file = 'path_to_json_file_obtained_when_creating_the_service_account'`

`cloud_storage_bucket = 'pubsite_prod_rev_…'`

`report_to_download = ‘earnings/earnings_….zip’`

`private_key = json.loads(open(json_file).read())['private_key']`

`credentials = SignedJwtAssertionCredentials(client_email, private_key,`

`   'https://www.googleapis.com/auth/devstorage.read_only')`

`storage = build('storage', 'v1', http=credentials.authorize(Http()))`

`print storage.objects().get(`

` bucket=cloud_storage_bucket,`

` object=report_to_download).execute()`

## Controla el acceso a Google Cloud Storage

Los informes disponibles en Google Cloud Storage usan las mismas restricciones que controlan el acceso a los datos en Play Console. Esto significa que los usuarios que tengan acceso a áreas de una cuenta de Play Console podrán acceder a los informes correspondientes en Google Cloud Storage.

Los propietarios de la cuenta pueden [actualizar los permisos para usuarios individuales](https://support.google.com/googleplay/android-developer/answer/2528691) en cualquier momento.

- Para acceder a los informes masivos, debes contar con el permiso "Ver información sobre la app" configurado como "Global".
- Para descargar informes financieros, el permiso "Ver los datos financieros" debe estar configurado como "Global".

## Comandos y formatos de archivo de informes detallados

### Fallas y ANR

A partir de mayo de 2018, ya no es posible descargar informes detallados de fallas y errores de ANR.

### Opiniones

Opiniones

### Comando

`gs://[developer_bucket_id]/reviews/reviews_[package_name]_YYYYMM.csv`

### Formato de archivo

| **Campo** | **Formato** | **Opcional** | **Ejemplos y notas** |
| --- | --- | --- | --- |
| Nombre del paquete | Cadena | NO | `com.empresa.app` |
| Código de versión de la app | Número entero | SÍ | Solo archivos APK en producción |
| Nombre de versión de la app | Cadena | SÍ |  |
| Idioma del revisor | String: abreviatura de dos letras ISO 639-1 | SÍ | `es` |
| Dispositivo | Cadena | SÍ | `hammerhead` |
| Fecha y hora de envío de la reseña | ISO\_8601 incluida la hora (zona horaria UTC) | NO | `2014-06-19T19:12:32Z` |
| Milisegundo del envío de la reseña desde el ciclo | Número entero, milisegundos desde el ciclo | NO |  |
| Fecha y hora de la última actualización de la reseña | ISO\_8601 incluida la hora (zona horaria UTC) | SÍ | `2014-06-19T19:12:32Z` |
| Milisegundo de la última actualización de la reseña desde el ciclo | Número entero, milisegundos desde el ciclo | SÍ |  |
| Calificación por estrellas | Número entero (entre uno y cinco) | NO |  |
| Título de la reseña | String en el idioma local del revisor (sin líneas nuevas) | SÍ |  |
| Texto de la reseña | String en el idioma local del revisor (sin líneas nuevas) | SÍ |  |
| Fecha y hora de respuesta del desarrollador | ISO\_8601 incluida la hora (zona horaria UTC) | SÍ | `2014-06-19T19:12:32Z` |
| Milisegundo de la respuesta del desarrollador desde el ciclo | Número entero, milisegundos desde el ciclo | SÍ |  |
| Texto de respuesta del desarrollador | String (sin líneas nuevas y se comprimen espacios en blanco) | SÍ |  |
| Vínculo de la reseña | Cadena | SÍ | `https://play.google.com/apps/publish/?dev_acc=<…>#ReviewPlace:id=<..>` |

### Ejemplo

Si quieres descargar todos los informes generados en 2014 del ID de depósito de informes `pubsite_prod_rev_0123456789` de tu app con el nombre de paquete "com.example.app", el comando es el siguiente:

`gsutil cp -r gs://pubsite_prod_rev_0123456789/reviews/reviews_com.example.app_2014* /your/local/directory`

### Informes financieros

Ventas estimadas

Te recomendamos que no te bases en la cantidad de columnas de los archivos CSV para tus informes automatizados.

### Acerca de

Puedes usar el informe de ventas estimadas para ver información de baja latencia sobre las ventas de apps, productos integrados en la aplicación y suscripciones. Este informe contiene el importe pagado por los compradores y no descuenta los impuestos ni las tarifas de Google de los totales.

Puedes usar este informe para estadísticas o análisis de tendencias, pero no se recomienda en el caso de tareas relacionadas con contabilidad. Para ese fin, consulta el [Informe de ganancias](https://support.google.com/googleplay/android-developer/answer/6135870#earnings).

Es posible que observes diferencias entre este informe y tus ganancias por varias razones. Por ejemplo, el informe de ventas estimadas no toma en cuenta la retención de impuestos ni las devoluciones de cargos. Este informe contiene los importes pagados por los compradores en su moneda local y no incluye las conversiones a tu moneda de pago.

Nota: También puedes acceder a la información del pedido con la [API de Orders](https://developers.google.com/android-publisher/api-ref/rest/v3/orders).

### Comando

`gs://[developer_bucket_id]/sales/salesreport_YYYYMM.zip`

### Ejemplo

Si quieres descargar todos los informes generados en 2014 del ID de depósito de informes `pubsite_prod_rev_0123456789` de tu app con el nombre de paquete "com.example.app", el comando es el siguiente:

`gsutil cp -r gs://pubsite_prod_rev_0123456789/sales/salesreport_2014* /your/local/directory`

### Formato de archivo

| **Campo** | **Formato** | **Opcional** | **Ejemplos y notas** |
| --- | --- | --- | --- |
| Número de pedido | Cadena | No | `GPA.1234-1234-1234-12345`<br>Los IDs de pedido de suscripción incluyen el número de ciclo de renovación al final (por ejemplo, la primera renovación es `GPA.1234-1234-1234-12345..0`, la segunda es `GPA.1234-1234-1234-12345..1` y así sucesivamente). |
| Fecha de cobro del pedido | Cadena | No | `2016-11-30`<br>Fecha de este pedido en función de la zona horaria UTC (en formato AAAA-MM-DD). |
| Marca de tiempo de cobro del pedido | Número entero | No | `1480507200`<br>[Marca de tiempo UNIX](https://wikipedia.org/wiki/Unix_time) que indica cuándo se le cobró el pedido al usuario. Se mide en segundos desde el ciclo. |
| Estado financiero | Cadena | No | `charged, refund, partial refund,`etcétera.<br>Si realizas el reembolso total de un pedido después de haber emitido uno parcial, ocurre lo siguiente:<br>- El reembolso parcial aparece en una línea separada.<br>- La línea de reembolso total muestra el saldo restante. |
| Modelo del dispositivo | Cadena | No | `mako,`etcétera.<br>Es el modelo de dispositivo Android que se usó para realizar la compra. Para los pedidos de suscripción, esto se refiere al dispositivo que se usó para la compra original. |
| Título del producto | Cadena | No | `coins, monthly subscription,`etcétera.<br>Nombre del producto especificado por el desarrollador. Se muestra en el idioma del comprador. |
| ID de paquete | Cadena | No | `com.example.app`<br>Es el nombre del paquete de la app donde se vendió el producto. |
| Tipo de producto | Cadena | No | `Subscription, One-time product, Paid app`<br>Se usa para identificar el tipo de producto vendido. |
| ID del SKU | Cadena | No | `treasure_chest_for_new_users`<br>Es un ID único del producto especificado por el desarrollador. |
| Moneda de venta | Cadena | No | `USD, EUR, THB,`etcétera. |
| Precio del artículo | Número entero | No | `12,345.67`<br>Se muestra en la moneda local del comprador. Se usa "," como separador de miles. |
| Impuestos recaudados | Número entero | Sí | `12,345.67`<br>Se muestra en la moneda local del comprador. Se usa "," como separador de miles. |
| Importe cobrado | Número entero | No | `12,345.67`<br>Se muestra en la moneda local del comprador. Es la suma del precio del artículo y los impuestos recaudados. Se usa "," como separador de miles. |
| Ciudad del comprador | Cadena | Sí | `Boston, Toronto,`etcétera.<br>Solo se completa para las ventas en las que tú eres el comerciante oficial. |
| Estado del comprador | Cadena | Sí | `MA, ON,`etcétera. |
| Código postal del comprador | Cadena | Sí | `02140, M5B 1L6,`etcétera.<br>Solo se completa para las ventas en las que tú eres el comerciante oficial. |
| País del comprador | Cadena | No | `US, CA,`etcétera. |
| ID del plan básico o de la opción de compra | Cadena | Sí | `weekly`<br>El ID del plan básico de la suscripción. [Más información](https://support.google.com/googleplay/android-developer/answer/12154973#overview_base_plan)<br>Es el ID de la opción de compra del producto único. [Más información](https://support.google.com/googleplay/android-developer/answer/16430488#product_purchase_options) |
| ID de la oferta | Cadena | Sí | `spring-offer`<br>Es el ID de la oferta de la suscripción. [Más información](https://support.google.com/googleplay/android-developer/answer/12154973#overview_offer)<br>Es el ID de la oferta del producto único. [Más información](https://support.google.com/googleplay/android-developer/answer/16430488#product_purchase_options) |
| ID de grupo | Entero | Sí | `1234567891234567890`<br>El ID único se muestra cuando se crea un grupo de cuentas de desarrollador. [Más información](https://support.google.com/googleplay/android-developer/answer/10627869) |
| Apto para el primer millón de dólares estadounidenses | Cadena | Sí | `Yes,``No`<br>Se propaga solo cuando se configura un grupo de cuentas de desarrollador. [Obtén más información](https://support.google.com/googleplay/android-developer/answer/10627869). |
| ID de promoción | Cadena | Sí | `PP.C2fy7Ns0/+e2w, PP.P2fy7Ns0/+e2w, Points used only`<br> Solo se propaga para las ventas relacionadas con Puntos de Play. Los prefijos “PP.C” y “PP.P” definen los pedidos relacionados con cupones y promociones de productos integrados en la aplicación, respectivamente. También se muestran los pedidos en los que se gastan Puntos de Play de forma directa. [Obtén más información](https://support.google.com/googleplay/android-developer/answer/10366692). |
| Valor del cupón | Número entero | Sí | `3.00`<br>Se muestra en la moneda local del comprador. Se usa "," como separador de miles. Solo se propaga para las ventas relacionadas con cupones de Puntos de Play. [Obtén más información](https://support.google.com/googleplay/android-developer/answer/10366692). |
| Porcentaje de descuento | Número entero | Sí | `45, 55, 70`<br>Es el porcentaje de descuento utilizado para especificar el ahorro que hizo el usuario al invertir Puntos de Play en comparación con la inversión en dinero. Solo se propaga para las ventas relacionadas con Puntos de Play. [Obtén más información](https://support.google.com/googleplay/android-developer/answer/10366692). |
| ID de productos destacados | Número entero | Sí | `1234567891234567890`<br>Se proporciona un ID único cuando un desarrollador crea un producto destacado. [Obtén más información](https://support.google.com/googleplay/android-developer/topic/12932623). |
| ID del experimento de precios | Cadena | Sí | `5697329857888256(Variant B)`<br>Es el ID del experimento de precios y el grupo experimental. |
| Canal de ventas | Cadena | Sí | `In-app`, `PC emulator`, `Native PC`, `Play store`, `Outside Play store`<br>Muestra de dónde proviene la transacción. Las suscripciones recurrentes se dejan en blanco. |

Ganancias

En la columna **ID de factura** de tus informes de facturación basados en facturas, se refleja claramente el ID de factura de los cargos de servicio para las transacciones de **cargos de Google** y el ID de factura impositiva para las transacciones de **impuestos**. La columna ID de factura para las transacciones de **cargos al usuario** permanecerá vacía. Esto garantiza que tus informes se alineen con precisión con las facturas en PDF reales que recibes para la conciliación financiera.

Te recomendamos que no te bases en la cantidad de columnas de los archivos CSV para tus informes automatizados.

### Acerca de

Puedes usar el informe de ganancias para comprender tu pago y las transacciones. Cada línea del informe representa un tipo de transacción, como cuando cobras dinero a un cliente o pagas una tarifa a Google, junto con los importes originales y los convertidos.

Los informes de ganancias contienen transacciones del mes anterior. [Recibirás el pago](https://support.google.com/paymentscenter/answer/7159355) varias semanas después de que esté disponible el informe de ganancias.

El informe de ganancias se genera una vez al mes y, por lo general, está disponible el quinto día del mes siguiente. En ocasiones, es posible que Google realice ajustes en las ganancias para corregir errores de cálculo. Si esto sucede, nos comunicaremos contigo para informarte sobre el problema y crearemos un archivo adicional sobre ganancias que incluirá solo las transacciones modificadas, para que puedas agregarlas a tus registros.

**Notas**:

- Las tarifas de Google ahora son visibles para todas las transacciones, independientemente de si Google es el comerciante oficial de los productos vendidos.
- Los importes de las devoluciones de cargos incluyen el precio de compra menos los cargos de servicio de Play. Se muestran a nivel del pedido y aparecen en el ciclo de facturación del informe de ganancias del mes siguiente.
- Las tarifas por reembolso incluyen los cargos asociados que cobran las instituciones financieras. Se muestran como un total mensual agregado para todos los pedidos después de que se resuelven las disputas por devolución de cargo.
- Se genera un solo archivo con el informe de ganancias de las transacciones de cada mes.
- El pago de la [retención de impuestos de Taiwán](https://support.google.com/googleplay/android-developer/answer/9384608#taiwan) se paga el mes anterior al momento de la declaración.

### Comando

`gs://[developer_bucket_id]/earnings/earnings_YYYYMM.zip`

### Ejemplo

Si quieres descargar todos los informes generados en 2014 del ID de bucket de informes `pubsite_prod_rev_0123456789` de tu app con el nombre de paquete "com.example.app", el comando es el siguiente:

`gsutil cp -r gs://pubsite_prod_rev_0123456789/earnings/earnings_2014* /your/local/directory`

### Formato de archivo

| **Campo** | **Formato** | **Opcional** | **Ejemplos y notas** |
| --- | --- | --- | --- |
| Descripción | Cadena | No | `GPA.1234-1234-1234-12345`<br>Los IDs de pedido de suscripción incluyen el número de ciclo de renovación al final (por ejemplo, la primera renovación es `GPA.1234-1234-1234-12345..0` y la segunda es `GPA.1234-1234-1234-12345..1`, y así sucesivamente). |
| Fecha de la transacción | Cadena | No | `Nov 30, 2016`<br>Es la fecha de este pedido en función de la zona horaria del Pacífico (en formato MMM DD, AAAA). Ten en cuenta que la marca de tiempo de la transacción puede tener registrado el mes siguiente, ya que los informes se generan en función de la marca de tiempo emitida. |
| Hora de la transacción | Cadena | No | `12:00:00 PM PDT` |
| Tipo de impuesto | Cadena | Sí | `Third-party tax`<br>Se muestra en blanco para las líneas que no son impuestos. |
| Tipo de transacción | Cadena | No | `Charge, Google fee, Tax, Charge refund, Google fee refund, Charge rebill, Tax rebill, Google fee rebill, Adjustment.` |
| Tipo de reembolso | Cadena | Sí | `Full, Partial`<br>Los reembolsos en los que el comprador recibió una devolución total del importe cobrado se marcarán como "Full". Los reembolsos que correspondan a una parte del importe de pago del usuario se marcarán como "Partial". |
| Título del producto | Cadena | No | `coins, monthly subscription,`etcétera.<br>Nombre del producto especificado por el desarrollador. Se muestra en el idioma del comprador. |
| ID de paquete | Cadena | No | `com.example.app`<br>Es el nombre del paquete de la app donde se vendió el producto. |
| Tipo de producto | Cadena | No | `Subscription, One-time product, Paid app`<br>Se usa para identificar el tipo de producto vendido. |
| ID del SKU | Cadena | No | `treasure_chest_for_new_users`<br>Es un ID único del producto especificado por el desarrollador. |
| Hardware | Cadena | No | `mako,`etcétera.<br>Modelo de dispositivo Android que se usó para realizar la compra. Para los pedidos de suscripción, esto se refiere al modelo que se usó para la compra original. |
| País del comprador | Cadena | No | `US, CA,`etcétera. |
| Estado del comprador | Cadena | Sí | `MA, ON,`etcétera. |
| Código postal del comprador | Cadena | Sí | `02140, M5B 1L6,`etcétera. |
| Moneda del comprador | Cadena | No | `USD, EUR, THB,`etcétera. |
| Importe (moneda del comprador) | Número entero | No | `12345.67`<br>Importe total de esta línea de factura antes de la conversión de moneda. |
| Tipo de cambio | Número entero | No | `0.56789`<br>La tasa de cambio que se usó para convertir los importes del comprador a los importes de pago en la moneda del comerciante. |
| Moneda del comerciante | Cadena | No | `USD, EUR, THB,`etcétera.<br>Moneda a la que se convirtió el pedido. Es la moneda local en la que se te paga. |
| Importe (moneda del comerciante) | Número entero | No | `12345.67`<br>Importe total de esta línea de factura después de la conversión de moneda. |
| ID del plan básico o de la opción de compra | Cadena | Sí | `weekly`<br>El ID del plan básico de la suscripción. [Más información](https://support.google.com/googleplay/android-developer/answer/12154973#overview_base_plan)<br>Es el ID de la opción de compra del producto único. [Más información](https://support.google.com/googleplay/android-developer/answer/16430488#product_purchase_options) |
| ID de la oferta | Cadena | Sí | `spring-offer`<br>Es el ID de la oferta de la suscripción. [Más información](https://support.google.com/googleplay/android-developer/answer/12154973#overview_offer)<br>Es el ID de la oferta del producto único. [Más información](https://support.google.com/googleplay/android-developer/answer/16430488#otp_offers) |
| ID de grupo | Número entero | Sí | `1234567891234567890`<br>El ID único se muestra cuando se crea un grupo de cuentas de desarrollador. [Más información](https://support.google.com/googleplay/android-developer/answer/10627869) |
| Apto para el primer millón de dólares estadounidenses | String | Sí | `Yes,``No`<br>Se propaga solo cuando se configura un grupo de cuentas de desarrollador. [Más información](https://support.google.com/googleplay/android-developer/answer/10627869) |
| % de cargos del servicio | Número entero | Sí | `15, 20, 25, 30` |
| Descripción de los cargos | Cadena | Sí | `SUBSCRIPTIONS, NEW_INSTALL, EXTERNAL_WEB_LINK`<br>Son los detalles especificados sobre el cálculo de los cargos de servicio de Google. <br>**Nota:** Los valores dependen de las nuevas estructuras de cargos de servicio que se lanzan gradualmente por región. |
| ID de promoción | Cadena | Sí | `PP.C_x0a08trvC1, PP.PdYfn342Ox10, pass-QbTfn350O810. Los usan Points y Pass`<br>Solo se completa para las ventas relacionadas con [Play Points](https://support.google.com/googleplay/android-developer/answer/10366692) y Play Pass.<br>Los prefijos "PP.C" y "PP.P" definen los pedidos relacionados con cupones de Play Points y promociones de productos integrados en la aplicación, respectivamente. También se muestran los pedidos en los que se gastan Puntos de Play de forma directa. El prefijo "pass" define los pedidos en los que los usuarios aplicaron cupones que se proporcionaron como parte de su suscripción a Play Pass. |
| Canal de ventas | Cadena | Sí | `In-app`, `PC emulator`, `Native PC`, `Play store`, `Outside Play store`<br>Muestra de dónde proviene la transacción. Las suscripciones recurrentes se dejan en blanco. |

Facturación

En la columna **ID de factura** de tus informes de facturación basados en facturas, se refleja claramente el ID de factura de los cargos de servicio para las transacciones de **cargos de Google** y el ID de factura impositiva para las transacciones de **impuestos**. La columna ID de factura para las transacciones de **cargos al usuario** permanecerá vacía. Esto garantiza que tus informes se alineen con precisión con las facturas en PDF reales que recibes para la conciliación financiera.

Te recomendamos que no te bases en la cantidad de columnas de los archivos CSV para tus informes automatizados.

### Información

Si te inscribiste en programas de [ofertas externas](https://support.google.com/googleplay/android-developer/answer/14372887) o [facturación alternativa](https://support.google.com/googleplay/android-developer/answer/14245100), y denunciaste transacciones ante Google Play, puedes usar el informe de facturación para comprender tus transacciones y los cargos del servicio de Google que se te facturan.

El informe de facturación contiene las transacciones del mes anterior en un solo archivo CSV. El informe proporciona un desglose por transacción del cargo del usuario, los cargos del servicio de Google y el importe de los impuestos, si corresponde. Se incluye información como el porcentaje de los cargos del servicio y el tipo de cambio para ayudar a comprender cómo se calcula el importe de la factura de los cargos del servicio.

**Nota**:

- El informe de facturación se genera una vez al mes y, por lo general, está disponible el día 5 del mes siguiente.
- Se excluyen del informe las líneas de impuestos o cargos de Google redondeadas a cero en la moneda de facturación.

### Comando

`gsutil cp -r gs://[developer_bucket_id]/invoice_billing_reports/invoice_billing_report_YYYYMM.zip /your/local/directory`

**Ejemplo**

Si quieres descargar todos los informes generados en 2024 del ID de bucket de informes `pubsite_prod_rev_0123456789`, el comando es el siguiente:

`gsutil cp -r gs://pubsite_prod_rev_0123456789/invoice_billing_reports/invoice_billing_report_2024* /your/local/directory`

### Formato de archivo

Es la fecha de la transacción según la zona horaria del Pacífico.

| **Campo** | **Formato** | **Opcional** | **Ejemplos y notas** |
| --- | --- | --- | --- |
| ID de la factura | Cadena | No | `1234567890`<br>Es el ID que coincide con el número que se muestra en tu factura. |
| Programa | Cadena | Sí | `User Choice Billing, Alternative Billing Only, External Offers`<br>Solo se establece para las líneas de cargos de Google. |
| ID de transacción externo | Cadena | No | `com.example.app:1a2b3c4e5f` |
| Fecha de la transacción | Cadena | No | `July 1, 2024`<br>Es la fecha de la transacción según la zona horaria del Pacífico. |
| Marca de tiempo de la transacción | Número entero | No | `1719849600`<br>Es la marca de tiempo UNIX de la transacción. Se mide en segundos desde la época. |
| Tipo de transacción | Cadena | No | `User charge, Google fee, Tax, User charge refund, Google fee refund, Tax refund, User charge partial refund, Google fee partial refund, Tax partial refund` |
| Tipo de impuesto | Cadena | Sí | `VAT / GST`<br>Solo se establece para las líneas de impuestos. |
| Tipo de SKU | Cadena | No | `In-app product, Subscription` |
| ID de paquete | Cadena | No | `com.example.app`<br>Es el nombre del paquete de la app donde se vendió el producto. |
| País de venta | Cadena | No | `US, KR, and so on.` |
| Precio del elemento sin impuestos (moneda de la venta) | Decimal | Sí | `12.34`<br>Es el precio del producto en la moneda de la venta, sin impuestos. Solo se establece para las líneas de cargos del usuario. |
| Moneda de la venta | Cadena | No | `USD, KRW, and so on.`<br>Es la moneda local del comprador. |
| Importe a pagar (moneda de la venta) | Decimal | Sí | `1.23 or -1.23`<br>Es el importe a pagar en la moneda de la venta. Solo se establece para las líneas de impuestos y cargos de Google. Es positivo para el importe cobrado y negativo para los importes de reembolsos o reembolsos parciales. |
| Tipo de cambio | Decimal | No | `1.076`<br>Es el tipo de cambio que se usa para convertir el importe a pagar de la moneda de la venta a la moneda de facturación. |
| Moneda de facturación | Cadena | No | `USD, EUR, and so on.` |
| Importe a pagar (moneda de facturación) | Decimal | Sí | `1.32`<br>Es el importe a pagar en la moneda de facturación. Solo se establece para las líneas de impuestos y cargos de Google. Es positivo para el importe cobrado y negativo para los importes de reembolsos o reembolsos parciales. |
| ID de grupo | Entero | Sí | `1234567891234567890`<br>El ID único se muestra cuando se crea un grupo de cuentas de desarrollador. [Más información](https://support.google.com/googleplay/android-developer/answer/10627869) |
| Apto para el primer millón de dólares estadounidenses | Cadena | Sí | `Yes, No`<br>Se propaga solo cuando se configura un grupo de cuentas de desarrollador. [Más información](https://support.google.com/googleplay/android-developer/answer/10627869) |
| % de cargos del servicio | Número entero | Sí | `10, 11, 15, 20, 25, 26, etcétera` |
| Descripción de los cargos | Cadena | Sí | `SUBSCRIPTIONS, MEDIA_PARTNERSHIPS, NEW_INSTALL, EXTERNAL_WEB_LINK`, y así sucesivamente<br>Son los detalles especificados sobre el cálculo de los cargos del servicio de Google.<br>**Nota**: Los valores dependen de las nuevas estructuras de cargos de servicio que se lanzan gradualmente por región. |

Pagos con saldo de Play en wones surcoreanos

### Información

Si tienes un comercio que debe emitir recibos de caja en Corea del Sur según las normas y reglamentaciones aplicables, o si te registraste de forma voluntaria para ello, debes emitirlos cuando se soliciten en compras de aplicaciones pagadas o productos integrados en la aplicación realizadas con tarjetas de regalo de Google Play en wones surcoreanos (KRW).

El informe de pagos con saldo de Play en wones surcoreanos contiene las ventas realizadas en wones surcoreanos que se pagaron total o parcialmente con saldo de Play. Puedes usar este informe para enviarle un recibo en efectivo al usuario.

**Nota**: Los usuarios pueden agregar saldo de Play de distintas fuentes, como el crédito promocional de Google o por medio de nuestros socios. Antes de emitir un recibo de caja, es importante asegurarse de que el usuario haya aumentado su saldo con un equivalente a efectivo (por ejemplo, una tarjeta de regalo).

### Comando

`gs://[developer_bucket_id]/play_balance_krw/play_balance_krw_YYYYMM.zip`

**Ejemplo**

Si quieres descargar todos los informes generados en 2018 del ID de bucket de informes `pubsite_prod_rev_0123456789` de la app con el nombre de paquete "com.example.app", el comando es el siguiente:

`gsutil cp -r gs://pubsite_prod_rev_0123456789/play_balance_krw/play_balance_krw_2018* /your/local/directory`

### Formato de archivo

| **Campo** | **Formato** | **Opcional** | **Ejemplos y notas** |
| --- | --- | --- | --- |
| Número de pedido | Número entero | No | `GPA.1234-1234-1234-12345`<br>Los IDs de pedido de suscripción incluyen el número de ciclo de renovación al final (por ejemplo, la primera renovación es `GPA.1234-1234-1234-12345..0`, la segunda es `GPA.1234-1234-1234-12345..1` y así sucesivamente). |
| Fecha de cobro del pedido | Cadena | No | `2016-11-30`<br>Fecha de este pedido en función de la zona horaria UTC (en formato AAAA-MM-DD). |
| Estado financiero | Cadena | No | `Charged, Refund, etcétera` |
| Importe de pago con saldo de Play | String | No | `12,345.67`<br>Importe de la transacción. |
| Moneda del saldo de Play | String | No | `KRW`<br> En los informes de pagos con saldo de Play en Corea, la moneda siempre es el won surcoreano (KRW). |
| Marca de tiempo de cobro del pedido | Número entero | No | `1480507200`<br>Marca de tiempo UNIX que indica cuándo se le cobró el pedido al usuario. Se mide en segundos desde la época. |

### Suscripciones

Respuestas de la encuesta de cancelación

### Comando

`gs://[developer_bucket_id]/subscriptions/cancellations/freeform_[package_name].csv`

### Formato de archivo

| **Campo** | **Formato** | **Opcional** | **Ejemplos y notas** |
| --- | --- | --- | --- |
| Fecha de cancelación | String | No | `2016-11-30` |
| ID del SKU | String | Sí | `treasure_chest_for_new_users`<br> Es un ID único del producto especificado por el desarrollador. |
| País | String | No | `US, CA, etcétera` |
| Respuesta | String | No |  |

## Comandos y formatos de archivo de informes colectivos

### Estadísticas

Instalaciones

### Comando

`gs://[developer_bucket_id]/stats/installs/installs_[package_name]_yyyyMM_[dimension].csv`

### Formato de archivo

| **Campo** | **Formato** | **Opcional** | **Ejemplo** |
| --- | --- | --- | --- |
| Fecha | AAAA-mm-dd | NO | `2014-06-19` |
| Nombre del paquete | Cadena | NO | `com.my.app` |
| Dispositivo (o cualquier otra dimensión que se admita) | String | SÍ | `hammerhead` |
| Instalaciones en dispositivos actuales | Número entero | NO |  |
| Instalaciones en dispositivos activos | Número entero | NO |  |
| Instalaciones en dispositivos diarias | Número entero | NO |  |
| Desinstalaciones diarias en dispositivos | Número entero | NO |  |
| Actualizaciones diarias en dispositivos | Número entero | NO |  |
| Instalaciones de usuarios actuales | Número entero | NO |  |
| Total de instalaciones de usuarios | Número entero | NO |  |
| Instalaciones diarias de usuarios | Número entero | NO |  |
| Desinstalaciones diarias de usuarios | Número entero | NO |  |

### Dimensiones compatibles

| **Dimensión** | **Nombre del archivo** |
| --- | --- |
| Código de versión de la app | `…_app_version.csv` |
| Proveedor | `…_carrier.csv` |
| País | `…_country.csv` |
| Dispositivo | `…_device.csv` |
| Idioma | `…_language.csv` |
| Versión de SO Android | `…_os_version.csv` |

### Ejemplo

Si quieres descargar todos los informes generados en 2014 del ID de bucket de informes `pubsite_prod_rev_0123456789` de tu app con el nombre de paquete "com.example.app", el comando es el siguiente:

`gsutil cp -r gs://pubsite_prod_rev_0123456789/stats/installs/installs_com.ex.app_2014* /your/local/directory`

Fallas

**Nota**: A partir de enero de 2018, los informes que se exportan incluyen los datos de la [nueva fuente de datos](https://support.google.com/googleplay/android-developer/answer/6083203#crashes_new) y coinciden con la información que se muestra en la página **Estadísticas** de tu app. Los informes que se generen para períodos anteriores a enero de 2018 solo contendrán datos recopilados de la [fuente de datos anterior](https://support.google.com/googleplay/android-developer/answer/6083203#crashes_previous).

### Comando

`gs://[developer_bucket_id]/stats/crashes/crashes_[package_name]_yyyyMM_[dimension].csv`

### Formato de archivo

| **Campo** | **Formato** | **Opcional** | **Ejemplo** |
| --- | --- | --- | --- |
| Fecha | AAAA-mm-dd | NO | `2014-06-19` |
| Nombre del paquete | Cadena | NO | `com.my.app` |
| Dispositivo (o cualquier otra dimensión que se admita) | String | SÍ | `hammerhead` |
| Fallas diarias | Número entero | NO |  |
| ANR diarios | Número entero | NO |  |

### Dimensiones compatibles

| **Dimensión** | **Nombre del archivo** |
| --- | --- |
| Código de versión de la app | `…_app_version.csv` |
| Dispositivo | `…_device.csv` |
| Versión de SO Android | `…_os_version.csv` |

### Ejemplo

Si quieres descargar todos los informes generados en 2014 del ID de bucket de informes `pubsite_prod_rev_0123456789` de tu app con el nombre de paquete "com.example.app", el comando es el siguiente:

`gsutil cp -r gs://pubsite_prod_rev_0123456789/stats/crashes/crashes_com.example.app_2014* /your/local/directory`

Calificaciones

### Comando

`gs://[developer_bucket_id]/stats/ratings/ratings_[package_name]_yyyyMM_[dimension].csv`

### Formato de archivo

| **Campo** | **Formato** | **Opcional** | **Ejemplo** |
| --- | --- | --- | --- |
| Fecha | AAAA-mm-dd | NO | `2014-06-19` |
| Nombre del paquete | Cadena | NO | `com.my.app` |
| Dispositivo (o cualquier otra dimensión que se admita) | String | SÍ | `hammerhead` |
| Calificación diaria promedio | %.2f | SÍ |  |
| Promedio de las calificaciones totales | %.2f | Sí | `4.16` |

### Dimensiones compatibles

| **Dimensión** | **Nombre del archivo** |
| --- | --- |
| Código de versión de la app | `…_app_version.csv` |
| Proveedor | `…_carrier.csv` |
| País | `…_country.csv` |
| Dispositivo | `…_device.csv` |
| Idioma | `…_language.csv` |
| Versión de SO Android | `…_os_version.csv` |

### Ejemplo

Si quieres descargar todos los informes generados en 2014 del ID de bucket de informes `pubsite_prod_rev_0123456789` de tu app con el nombre de paquete "com.example.app", el comando es el siguiente:

`gsutil cp -r gs://pubsite_prod_rev_0123456789/stats/ratings/ratings_com.example.app_2014* /your/local/directory`

Suscripciones

### Comando

`gs://[developer_bucket_id]/financial-stats/subscriptions/subscriptions_[package_name]_[product_id]_yyyyMM_[dimension].csv`

### Formato de archivo

| **Campo** | **Formato** | **Opcional** | **Ejemplos y notas** |
| --- | --- | --- | --- |
| Fecha | AAAA-MM-DD | NO | `2022-01-01`<br>Fecha de este pedido en función de la zona horaria UTC (en formato AAAA-MM-DD) |
| Nombre del paquete | Cadena | NO | `com.example.app` |
| ID del producto | String | NO | `Premium access` |
| País | String | NO | `US, CA, etcétera` |
| Nuevas suscripciones | Número | NO | `1234` |
| Suscripciones canceladas | Número | NO | `1234` |
| Suscripciones activas | Número | NO | `1234` |
| ID del plan base | Cadena | NO | `weekly` |
| ID de la oferta | Cadena | NO | `spring-offer` |

**Nota**: Para obtener más información sobre estadísticas de suscripciones nuevas, canceladas y activas, consulta el artículo donde se explica [cómo revisar los datos de ingresos y compradores de tu app](https://support.google.com/googleplay/android-developer/answer/6056620#revenue).

### Dimensiones compatibles

| **Dimensión** | **Nombre del archivo** |
| --- | --- |
| País | `…_country.csv` |

### Adquisición de usuarios

Los informes de instaladores retenidos y compradores proporcionan acceso programático a los datos del [informe de adquisición anterior](https://support.google.com/googleplay/android-developer/answer/6263332). Esta exportación se reemplazó por una [nueva exportación programática](https://support.google.com/googleplay/android-developer/answer/6135870#retained_installers_new_export), que incluye datos sobre las páginas **[Análisis de Play Store](https://play.google.com/console/developers/app/reporting/acquisition/overview)** y **[Análisis de conversiones](https://play.google.com/console/developers/app/reporting/acquisition/details)** de Play Console. Está disponible desde marzo de 2021.

Los informes anteriores se quitaron en octubre de 2021.

Para obtener más información, consulta la sección [¿Cómo descargo los datos de adquisición?](https://support.google.com/googleplay/android-developer/answer/9859173#acquisition_data)

**Nota:** Desde noviembre de 2019, ya no es compatible el informe de suscriptores. Para obtener más información, asegúrate de consultar material sobre las [fuentes y métricas de adquisición](https://support.google.com/googleplay/android-developer/answer/6263332).

Instaladores retenidos (exportación anterior; disponible hasta agosto de 2021)

### Comando

`gs://[developer_bucket_id]/acquisition/retained_installers/retained_installers_[package_name]_yyyyMM_[dimension].csv`

### Formato de archivo

| **Campo** | **Formato** | **Opcional** | **Ejemplos y notas** |
| --- | --- | --- | --- |
| Fecha | AAAA-mm-dd | NO | Fecha en la que el usuario visitó tu ficha de Play Store<br>**Nota:** Si agregas visitantes únicos en Google Play durante varios días, la cantidad registrada de estos visitantes será mayor que la que aparecerá en las vistas de cohortes semanales o mensuales. Las vistas de cohortes semanales y mensuales cuentan a cada visitante una sola vez, incluso si visitó la ficha varias veces en un mismo período. |
| Canal de adquisición | String | SÍ | `Organic, Google Ads, UTM-Tagged`<br>Presente en la dimensión "Canal de adquisición"<br>**Nota**: El canal "Play Store (orgánicos)" es la suma de "Búsqueda (orgánica) en Play Store" y "Exploración (orgánica) en Play Store". Para evitar que se duplique el conteo de visitantes en este informe, ignora la fila de totales "Play Store (orgánicos)" o las filas de búsqueda y exploración. |
| País | String | SÍ | Presente en las dimensiones "País" y "País (Play Store orgánico)" |
| Fuente/campaña de UTM | String | SÍ | Presente en la dimensión "Canales monitoreados (UTM)" |
| Palabra clave | String | SÍ | `Example: "games"`<br>Presente en la dimensión "Búsqueda (orgánica) en Play Store" |
| Visitantes en Google Play | Número entero | NO |  |
| Instaladores | Número entero | NO |  |
| Porcentaje de conversiones de visitantes a instaladores | Decimal | NO |  |
| Mediana comparativa del porcentaje de conversiones de visitantes a instaladores | Decimal | SÍ | No se propaga a partir de agosto de 2019. En la página Acquisition reports, hay un conjunto de comparativas actualizadas computadas con un nuevo cálculo.<br>Para obtener más información, consulta el artículo [Comparación del porcentaje de conversiones con respecto a apps similares para el tráfico de Play Store](https://support.google.com/googleplay/android-developer/answer/6263332#benchmarks). |
| Instaladores retenidos durante 1 día | Número entero | NO |  |
| Tasa de retención de instaladores a retenidos durante 1 día | Decimal | NO |  |
| Instaladores retenidos durante 7 días | Número entero | NO |  |
| Tasa de retención de instaladores a retenidos durante 7 días | Decimal | NO |  |
| Instaladores retenidos durante 15 días | Número entero | NO |  |
| Tasa de retención de instaladores a retenidos durante 15 días | Decimal | NO |  |
| Instaladores retenidos durante 30 días | Número entero | NO |  |
| Tasa de retención de instaladores a retenidos durante 30 días | Decimal | NO |  |

### Dimensiones compatibles

| Dimensión | Nombre del archivo |
| --- | --- |
| Canal de adquisición\* | `…_channel.csv` |
| País | `…_country.csv` |
| País (Play Store orgánico) | `..._play_country.csv` |
| Búsqueda (orgánica) en Play Store | `..._play_search.csv` |
| Canales monitoreados (UTM) | `…_utm_tagged.csv` |

**\\* Nota**: El canal "Play Store (orgánicos)" es la suma de "Búsqueda (orgánica) en Play Store" y "Exploración (orgánica) en Play Store". Para evitar que se duplique el conteo de visitantes en este informe, ignora la fila de totales "Play Store (orgánicos)" o las filas de búsqueda y exploración.

La dimensión Búsqueda de Google (orgánica) dejó de ser compatible a partir de junio de 2019.

Rendimiento en Play Store (nueva exportación; disponible en marzo de 2021)

### Nombres de CSV

Cada archivo CSV disponible contiene los datos de un mes y un desglose. Los CSV reciben nombres estructurados que reflejan el año, el mes y el desglose de los informes que cubren, según el siguiente patrón:

Formato de nombre de archivo: `store_performance_[package_name]_[yyyyMM]_[breakdown].csv`

**Notas:**

- El nombre del paquete se incluirá en el nombre del archivo tal como está, con los caracteres especiales que contenga  ("`.`" o "`_`").
- `yyyyMM` representa el año y mes (p. ej., `202101`).

### Comando

`gs://[developer_bucket_id]/stats/store_performance/store_performance_[package_name]_[yyyyMM]_[breakdown].csv`

### Formato de archivo

| Campo | **Formato** | **Opcional** | Ejemplo | **Descripción** |
| --- | --- | --- | --- | --- |
| Fecha | AAAA-mm-dd | NO | `2021-01-01` | Fecha en la que el usuario visitó tu ficha de Play Store |
| Nombre de paquete | String | NO | `com.example.app` | Nombre del paquete que contiene los datos del informe |
| País o región | String | NO | `UK` | País o región donde está registrada la Cuenta de Google del usuario |
| Fuente de tráfico | String | NO | `Google Play search` | Cómo llegó el usuario a la ficha de Play Store<br>- Google Play search<br>- Referencias de terceros<br>- Navegación en Google Play<br>**Nota:** Puede ser `Other` si el valor no alcanza ciertos umbrales mínimos. |
| Término de búsqueda | String | SÍ | `app store` | Es el término que buscó el usuario antes de navegar a la ficha de Play Store. Solo está disponible para la búsqueda en Google Play.<br>**Nota:** Puede ser `Other` si el valor no alcanza ciertos umbrales mínimos. |
| Fuente de UTM | String | SÍ | `google` | Es el valor del parámetro de URL utm\_source en vínculos directos a la ficha de Play Store. Solo está disponible para referencias de terceros.<br>**Nota:** Puede ser `Other` si el valor no alcanza ciertos umbrales mínimos. |
| Campaña de UTM | String | SÍ | `campaign` | Es el valor del parámetro de URL utm\_campaign en vínculos directos a la ficha de Play Store. Solo está disponible para referencias de terceros.<br> **Nota:** Puede ser `Other` si el valor no alcanza ciertos umbrales mínimos. |
| Adquisiciones derivadas de la ficha de Play Store | Número entero | NO | `10` | Cantidad de usuarios que visitaron la ficha de Play Store e instalaron tu app, y que no la tenían instalada en ningún otro dispositivo en ese momento |
| Visitantes en Google Play | Número entero | NO | `100` | Cantidad de usuarios que visitaron tu ficha de Play Store y no tenían la app instalada de antemano en ninguno de sus dispositivos |
| Porcentaje de conversiones derivadas de la ficha de Play Store | Decimal | NO | `0.1` | Porcentaje de visitantes en Google Play que instalaron tu app <br>**Nota:** No incluye las visitas ni instalaciones de usuarios que ya tienen la app instalada en otro dispositivo. |

### Estructura de desglose disponible

Están disponibles los siguientes desgloses:

| Nombre del desglose | Campos en cada CSV (en orden): |
| --- | --- |
| `country`<br>Ejemplo de nombre de archivo:<br>`store_performance_com.example.app_202012_country.csv` | Fecha, Nombre de paquete, País, Adquisiciones de la ficha de Play Store, Visitantes en Google Play, Porcentaje de conversiones de la ficha de Play Store |
| `traffic_source`<br>Ejemplo de nombre de archivo:<br>`store_performance_com.example.app_202012_traffic_source.csv` | Fecha, Nombre de paquete, Fuente de tráfico, Término de búsqueda, Fuente de UTM, Campaña de UTM, Adquisiciones de la ficha de Play Store, Visitantes en Google Play, Porcentaje de conversiones de la ficha de Play Store |

**Esquema de escape**

- Duplica las comillas dobles (`"` -\> `""`).
- Si una celda contiene pestañas, líneas nuevas, comillas dobles o comas, coloca comillas dobles alrededor de la celda (`…` -\> `"…"`).

**Ejemplo**

Si quieres descargar todos los informes que se generaron en 2020 del ID de bucket de informes `pubsite_prod_0123456789` para tu app con el nombre de paquete `com.example.app`, el comando es el siguiente:

gsutil cp -r gs:`//pubsite_prod_0123456789/stats/store_performance/store_performance_com.example.app_2020* /your/local/directory`

Compradores (7 días después de la instalación; disponible hasta agosto de 2021)

### Comando

`gs://[developer_bucket_id]/acquisition/buyers_7d/buyers_7d_[package_name]_yyyyMM_[dimension].csv`

### Formato de archivo

| **Campo** | **Formato** | **Opcional** | **Ejemplos y notas** |
| --- | --- | --- | --- |
| Fecha | AAAA-mm-dd | NO | Fecha en la que el usuario visitó tu ficha de Play Store<br>**Nota:** Si agregas visitantes únicos en Google Play durante varios días, la cantidad registrada de estos visitantes será mayor que la que aparecerá en las vistas de cohortes semanales o mensuales. Las vistas de cohortes semanales y mensuales cuentan a cada visitante una sola vez, incluso si visitó la ficha varias veces en un mismo período. |
| Canal de adquisición | String | SÍ | `Organic, Google Ads, UTM-Tagged`<br>Presente en la dimensión "Canal de adquisición"<br>**Nota**: El canal "Play Store (orgánicos)" es la suma de "Búsqueda (orgánica) en Play Store" y "Exploración (orgánica) en Play Store". Para evitar que se duplique el conteo de visitantes en este informe, ignora la fila de totales "Play Store (orgánicos)" o las filas de búsqueda y exploración. |
| País | String | SÍ | Presente en las dimensiones "País" y "País (Play Store orgánico)" |
| Fuente/campaña de UTM | String | SÍ | Presente en la dimensión "Canales monitoreados (UTM)" |
| Palabra clave | String | SÍ | `Example: "games"`<br>Presente en la dimensión "Búsqueda (orgánica) en Play Store" |
| Visitantes en Google Play | Número entero | NO |  |
| Instaladores | Número entero | NO |  |
| Tasa de conversión de visitantes a instaladores | Decimal | NO |  |
| Mediana comparativa del porcentaje de conversiones de visitantes a instaladores | Decimal | SÍ | No se propaga a partir de agosto de 2019. En la página Acquisition reports, hay un conjunto de comparativas actualizadas computadas con un nuevo cálculo.<br>Para obtener más información, consulta el artículo [Comparación del porcentaje de conversiones con respecto a apps similares para el tráfico de Play Store](https://support.google.com/googleplay/android-developer/answer/6263332#benchmarks). |
| Compradores | Número entero | NO |  |
| Tasa de conversión de instaladores a compradores | Decimal | NO |  |
| Compradores que se repiten | Número entero | NO |  |
| Tasa de conversión de instaladores a compradores que se repiten | Decimal | NO |  |
| Tasa de conversión de compradores a compradores que se repiten | Número entero | NO |  |

### Dimensiones compatibles

| Dimensión | Nombre del archivo |
| --- | --- |
| Canal de adquisición\* | `…_channel.csv` |
| País | `…_country.csv` |
| País (Play Store orgánico) | `..._play_country.csv` |
| Búsqueda (orgánica) en Play Store | `..._play_search.csv` |
| Canales monitoreados (UTM) | `…_utm_tagged.csv` |

**\\* Nota**: El canal "Play Store (orgánicos)" es la suma de "Búsqueda (orgánica) en Play Store" y "Exploración (orgánica) en Play Store". Para evitar que se duplique el conteo de visitantes en este informe, ignora la fila de totales "Play Store (orgánicos)" o las filas de búsqueda y exploración.

La dimensión Búsqueda de Google (orgánica) dejó de ser compatible a partir de junio de 2019.

Es posible que esta página incluya contenido traducido con tecnología de IA. Las traducciones realizadas con IA pueden contener errores.

## ¿Te resultó útil esto?

¿Cómo podemos mejorarla?
