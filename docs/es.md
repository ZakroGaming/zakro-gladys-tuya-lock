# Zakro Tuya Bluetooth Lock

## Estado y funciones

Esta integración externa para Gladys consulta el estado de una cerradura Tuya Bluetooth Cabinet Lock conectada a un hub Tuya y ofrece un botón de acción **Desbloquear**.

Funciones de lectura: batería (`residual_electricity`), bloqueo automático (`automatic_lock`) y aviso de batería baja (`alarm_lock`), cuando Tuya devuelve esos códigos con valores válidos.

## Requisitos y configuración

- Gladys Assistant 5.1.0 o posterior.
- Un proyecto Tuya IoT de tipo Smart Home, con la cuenta Smart Life vinculada y los servicios API necesarios habilitados.
- Access ID, Access Secret, centro de datos correcto e ID real del dispositivo en Tuya IoT. `gumrixyt` es el product ID, no el ID de la cerradura.

En la pestaña Configuración de la integración, introduce los valores, deja el intervalo de actualización en 300 segundos, guarda y pulsa **Test Tuya connection**.

## Botón Desbloquear

Al pulsarlo, la integración solicita a Tuya un ticket temporal y llama a `POST /v1.0/smart-lock/devices/{device_id}/password-free/door-operate` con `open: true`. Tuya documenta esta API para cerraduras Bluetooth que exponen `remote_no_dp_key` o `remote_no_dp_setkey`; el diagnóstico de esta cerradura incluye ambos códigos.

El botón envía una orden real de apertura. Púlsalo solo cuando quieras desbloquear la cerradura. Una respuesta correcta confirma que Tuya aceptó la orden, no que el pestillo se haya movido físicamente.

Esta versión **no bloquea a distancia**: Tuya documenta el bloqueo remoto con `open: false` solamente para cerraduras Wi-Fi integradas. Tampoco administra códigos de acceso, tarjetas, huellas ni usuarios.

## Solución de problemas

- Si falla la autenticación, revisa Access ID, Access Secret, la hora del host Gladys y el centro de datos seleccionado.
- Si el botón devuelve un error de permisos, verifica los servicios API de cerraduras y la autorización del proyecto Tuya IoT.
- Si Tuya indica que el método no está habilitado, revisa la opción de desbloqueo remoto en Smart Life y la compatibilidad del dispositivo.
- No compartas Access Secret, tokens, tickets temporales ni contraseñas en logs o GitHub.

## Tarjeta del panel

Añade el widget **Tuya Lock** a un panel de Gladys. Muestra la batería, los últimos estados Tuya consultados y un botón **Desbloquear** con confirmación. La respuesta actual de la API de estados de Tuya no proporciona para este modelo un estado confirmado de puerta bloqueada/desbloqueada, el estado en línea del hub ni el registro del último acceso. La tarjeta marca esos datos como no disponibles en lugar de inventarlos.
