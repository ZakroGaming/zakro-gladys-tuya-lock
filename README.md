# Zakro Gladys Tuya Bluetooth Lock

Integración externa de Gladys Assistant para una cerradura Tuya Bluetooth Cabinet Lock (`product_id: gumrixyt`) enlazada a través de un hub Tuya.

## Funciones

- Lectura de batería (`residual_electricity`).
- Lectura del bloqueo automático (`automatic_lock`).
- Aviso de batería baja (`alarm_lock`).
- Botón de acción **Desbloquear** mediante la API oficial de cerraduras Tuya: primero solicita un ticket temporal y después llama a `password-free/door-operate` con `open: true`.

## Limitaciones importantes

- El botón de desbloqueo solo se debe pulsar intencionadamente por el usuario. Al probarlo en Gladys se envía una orden real a la cerradura.
- No se ofrece bloqueo remoto: Tuya documenta `open: false` solo para cerraduras Wi-Fi integradas; este modelo es Bluetooth.
- No se administran códigos, tarjetas, huellas ni usuarios.
- El éxito de la API significa que Tuya aceptó la orden; no garantiza por sí solo que el pestillo se haya movido físicamente.
- Los códigos de acceso, `Access Secret`, tokens y tickets temporales no deben subirse al repositorio ni incluirse en logs.

## Requisitos

- Gladys Assistant 5.1.0 o posterior.
- Node.js 22 o posterior para desarrollo.
- Proyecto Tuya IoT de tipo Smart Home, cuenta Smart Life vinculada y servicios API necesarios habilitados.
- Tuya Access ID, Access Secret, centro de datos correcto y el ID real de la cerradura en Tuya IoT. `gumrixyt` es el product ID, no el ID del dispositivo.

## Desarrollo

```bash
npm ci
npm run format:check
npm run lint
npm test
npm audit --omit=dev
```

La integración se publica como imagen multi-arquitectura en GitHub Container Registry mediante GitHub Actions. Utiliza primero una etiqueta de prueba (`test`) y comprueba la conexión de tu propio dispositivo antes de publicar una versión estable.
