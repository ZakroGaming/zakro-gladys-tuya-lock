# Zakro Tuya Home para Gladys

## Uso privado e idioma

El nombre de esta integración es Zakro Tuya Home. Puedes elegir Español, Inglés o Francés. La integración publica exactamente dos widgets independientes: Cerradura de escritorio y Alarma de casa.

## Qué hace esta versión

- Mantiene la tarjeta de la cerradura con batería, conexión reciente a Tuya Cloud, bloqueo automático si Tuya lo informa y aviso solo cuando la batería está baja.
- Permite descubrir otros dispositivos de la cuenta Smart Life vinculada a Tuya IoT.
- Mapea controles de encendido/apagado y brillo cuando las funciones del dispositivo lo permiten.
- Mapea estados conocidos de batería, humo, fuga de agua, movimiento, contacto de puerta/ventana, temperatura, humedad, CO₂, PM2.5, VOC, calidad del aire y consumo eléctrico cuando aparecen en la especificación del dispositivo.
- Permite sobrescribir el tipo detectado mediante un JSON por ID de dispositivo.
- Mantiene dos tarjetas independientes: cerradura de escritorio y alarma de casa protegida por PIN.

## Configuración

1. En Tuya IoT, crea un proyecto Smart Home, autoriza los servicios necesarios y vincula la cuenta de Smart Life.
2. En la configuración de la integración, conserva el ID de la cerradura en `Lock device ID`.
3. Copia el UID de la cuenta Smart Life vinculada en `Smart Life / Tuya user UID`.
4. Pulsa Guardar y después abre la pestaña Descubrir de la integración.
5. Revisa los nuevos dispositivos en Gladys y asígnalos a sus habitaciones.
6. Añade los widgets `Cerradura de escritorio` y `Alarma de casa` al Dashboard.

La integración usa `GET /v1.0/users/{uid}/devices` para enumerar los dispositivos, `GET /v1.0/iot-03/devices/{device_id}/specification` para consultar sus funciones y `GET /v1.0/iot-03/devices/{device_id}/status` para leer estados. Los controles que se exponen se limitan a funciones que Tuya declara en la especificación.

## Elegir si un dispositivo es luz o enchufe

En `Device type overrides (JSON)` se puede poner un objeto JSON usando el **ID real de cada dispositivo** como clave. Ejemplo:

```json
{
  "ID_TUYA_DE_LA_LUZ": { "type": "light", "name": "Luz escritorio" },
  "ID_TUYA_DEL_ENCHUFE": { "type": "plug", "name": "Enchufe TV" },
  "ID_TUYA_DEL_VENTILADOR": {
    "type": "fan",
    "name": "Ventilador techo",
    "controls": { "switch_led": "light", "switch": "fan" }
  }
}
```

Tipos permitidos: `auto`, `light`, `plug`, `switch`, `fan`, `smoke`, `alarm`, `air_quality`, `leak`, `motion`, `contact`, `sensor`, `camera`, `ir_rf`, `button` e `ignore`. Para un dispositivo con varios canales, `controls` permite mapear un código de función concreto a `light`, `plug`, `switch` o `fan`. Los códigos deben existir en la especificación de Tuya del equipo.

`ID_TUYA_DE_LA_LUZ` y los demás nombres del ejemplo son marcadores: reemplázalos por los IDs reales que aparecen en Tuya IoT; no pegues los marcadores tal cual.

## Límites importantes

- La disponibilidad de cada estado depende de los códigos que Tuya devuelva para ese modelo y de los permisos de la cuenta.
- Si un dispositivo no tiene una función reconocida, se mantiene visible como dispositivo con funciones pendientes de mapear; no se inventa un estado.
- Las cámaras Tuya compatibles se publican como dispositivos nativos de Gladys. Para capturar imágenes, la integración prueba HLS y, si no funciona, RTSP; también prueba las dos rutas documentadas de asignación de flujo de Tuya. La compatibilidad real depende del modelo y de la respuesta del servicio de vídeo.
- Los hubs IR muestran botones nativos de Gladys para las teclas reales devueltas por Tuya. Cada pulsación vuelve a validar el mando y la tecla. Los hubs que no expongan una API compatible, en especial ciertos dispositivos RF, no se pueden controlar mediante esta API.
- Los botones físicos Zigbee suelen ser eventos; el sondeo de estados no garantiza eventos inmediatos ni permite pulsarlos de forma remota.
- Detectores de humo, alarmas y sensores de agua solo se presentan con estados compatibles que realmente exponga Tuya. No uses la integración como único sistema de seguridad.
- Esta versión no bloquea la cerradura Bluetooth. La tarjeta conserva la acción de desbloqueo existente, pero la compatibilidad real del comando depende del modelo y de la API habilitada.

## Diagnóstico

Si no aparecen otros dispositivos, verifica que el UID corresponde a la cuenta Smart Life vinculada a ese proyecto Tuya IoT, que la región coincide y que el proyecto tiene permisos para listar dispositivos, consultar especificaciones, leer estados y enviar comandos. Ejecuta Descubrir después de guardar los cambios y consulta los registros de la integración si la llamada falla.

## Tarjetas de dashboard

La integración publica exactamente dos widgets personalizados e independientes:

- tuya_lock_card: cerradura de escritorio, con estado de conexión, batería, aviso de batería baja y acción Desbloquear.
- tuya_security: alarma de casa, con panel independiente para armar, desarmar y cambiar el modo que anuncie la central. Las acciones de alarma requieren un PIN de 4 a 12 dígitos validado en el servidor.

Los sensores, luces, aparatos, cámaras y hubs IR/RF siguen apareciendo como dispositivos nativos de Gladys; no se crean widgets personalizados adicionales. Los hubs IR muestran botones nativos por cada tecla que devuelve Tuya y la integración vuelve a validar el mando y la tecla antes de enviar una orden. Se limita la exposición a 80 botones IR por hub.

Las cámaras compatibles reciben capturas JPEG desde FFmpeg. La integración intenta el flujo HLS, prueba la ruta alternativa de Tuya por ID de dispositivo y, si HLS falla, intenta RTSP. Si las dos vías fallan, la cámara o la cuenta no están ofreciendo un flujo compatible y el registro mostrará los errores devueltos por Tuya. Un test local no puede certificar la compatibilidad de cada cámara real.
