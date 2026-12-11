# Zakro Tuya Bluetooth Lock

## Estado actual

Esta integración externa para Gladys consulta el estado de una cerradura Tuya Bluetooth Cabinet Lock conectada a un hub Tuya. La primera versión utiliza la API de estado de Tuya Cloud y muestra la batería, el ajuste de bloqueo automático y el aviso de batería baja cuando Tuya devuelve esos códigos.

## Requisitos

- Gladys Assistant 5.1.0 o posterior.
- Un proyecto Tuya IoT de tipo Smart Home.
- La cuenta Smart Life vinculada al proyecto y el servicio IoT Core habilitado.
- Access ID y Access Secret del proyecto.
- El ID del dispositivo mostrado en Tuya IoT. El product ID `gumrixyt` no es el ID del dispositivo.

## Configuración

1. En Gladys, abre la pestaña Configuración de la integración.
2. Introduce el Access ID y Access Secret de Tuya.
3. Selecciona el centro de datos exacto que muestra tu proyecto Tuya IoT.
4. Introduce el ID del dispositivo de la cerradura.
5. Deja el intervalo de actualización en 300 segundos durante las primeras pruebas y guarda.
6. Pulsa **Test Tuya connection**. Debería indicar cuántos códigos de estado devuelve el dispositivo.
7. Abre Descubrimiento y añade la cerradura.

La integración consulta `GET /v1.0/iot-03/devices/{device_id}/status`. De momento interpreta `residual_electricity`, `automatic_lock` y `alarm_lock`. Ignora los demás códigos.

## Limitación de seguridad

Esta versión no abre ni cierra la cerradura, no crea ni elimina credenciales y no cambia ajustes. El diagnóstico no documenta el formato de los comandos de desbloqueo BLE. No se deben enviar valores arbitrarios a una cerradura real.

## Solución de problemas

Si falla la autenticación, revisa Access ID, Access Secret, la hora del host Proxmox y el centro de datos. Si el dispositivo no aparece, confirma el device ID real en Tuya IoT y no uses `gumrixyt`, que es el product ID. Si no se reciben códigos compatibles, consulta el estado del dispositivo dentro de Tuya IoT. Revisa los logs de la integración en Gladys sin compartir claves ni secretos.
