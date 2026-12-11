# Zakro Tuya Home para Gladys

## Uso privado e idioma

El nombre de esta integración es Zakro Tuya Home. En la configuración puedes elegir Español, Inglés o Francés. Español es el idioma predeterminado. Gladys admite un máximo de cinco widgets por integración; las funciones se agrupan en cinco tarjetas.

## Qué hace esta versión

- Mantiene la tarjeta de la cerradura con batería, conexión reciente a Tuya Cloud, bloqueo automático si Tuya lo informa y aviso solo cuando la batería está baja.
- Permite descubrir otros dispositivos de la cuenta Smart Life vinculada a Tuya IoT.
- Mapea controles de encendido/apagado y brillo cuando las funciones del dispositivo lo permiten.
- Mapea estados conocidos de batería, humo, fuga de agua, movimiento, contacto de puerta/ventana, temperatura, humedad, CO₂, PM2.5, VOC, calidad del aire y consumo eléctrico cuando aparecen en la especificación del dispositivo.
- Permite sobrescribir el tipo detectado mediante un JSON por ID de dispositivo.
- Añade una tarjeta de resumen de dispositivos Tuya para el Dashboard de Gladys.

## Configuración

1. En Tuya IoT, crea un proyecto Smart Home, autoriza los servicios necesarios y vincula la cuenta de Smart Life.
2. En la configuración de la integración, conserva el ID de la cerradura en `Lock device ID`.
3. Copia el UID de la cuenta Smart Life vinculada en `Smart Life / Tuya user UID`.
4. Pulsa Guardar y después abre la pestaña Descubrir de la integración.
5. Revisa los nuevos dispositivos en Gladys y asígnalos a sus habitaciones.
6. Añade el widget `Dispositivos Tuya` al Dashboard si quieres ver un resumen.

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
- Las cámaras Tuya de categoría `sp` se publican como dispositivos nativos de cámara de Gladys. La integración usa FFmpeg para extraer imágenes JPEG de la URL HLS temporal y publica una imagen nueva aproximadamente cada 30 segundos. El enlace HLS abre el directo fuera de la tarjeta personalizada; Gladys no permite incrustar un reproductor de vídeo dentro de un widget de integración. Se necesitan permisos de Tuya IoT Video Live Stream y una cámara compatible.
- Los hubs IR/RF se pueden detectar, pero los mandos, códigos aprendidos y teclas del control remoto necesitan una implementación específica del servicio IR/RF de Tuya.
- Los botones físicos Zigbee suelen ser eventos; el sondeo de estados no garantiza eventos inmediatos ni permite pulsarlos de forma remota.
- Detectores de humo, alarmas y sensores de agua solo se presentan con estados compatibles que realmente exponga Tuya. No uses la integración como único sistema de seguridad.
- Esta versión no bloquea la cerradura Bluetooth. La tarjeta conserva la acción de desbloqueo existente, pero la compatibilidad real del comando depende del modelo y de la API habilitada.

## Diagnóstico

Si no aparecen otros dispositivos, verifica que el UID corresponde a la cuenta Smart Life vinculada a ese proyecto Tuya IoT, que la región coincide y que el proyecto tiene permisos para listar dispositivos, consultar especificaciones, leer estados y enviar comandos. Ejecuta Descubrir después de guardar los cambios y consulta los registros de la integración si la llamada falla.

## Tarjetas de dashboard

La integracion incluye cinco widgets agrupados: cerradura, resumen de dispositivos, controles de luces/enchufes/interruptores/ventiladores, ambiente y seguridad, y camaras/mandos IR-RF. Añadelos desde el Dashboard de Gladys.

Los controles solo aparecen cuando la especificación Tuya declara una función de escritura. Puedes clasificar un enchufe como luz o asignar los canales de luz y ventilador mediante `device_overrides_json` usando los IDs reales de los dispositivos. Las lecturas de aire, humo, fugas y contactos dependen de los códigos que cada modelo reporte.

Las cámaras de categoría `sp` aparecen como cámaras nativas de Gladys y reciben imágenes actualizadas aproximadamente cada 30 segundos a partir del flujo HLS de Tuya. El widget combinado muestra hasta 12 elementos por los límites de Gladys. Para las cámaras, añade también el widget nativo Cámara del panel y selecciona cada dispositivo. El enlace HLS del widget personalizado abre el directo fuera de la tarjeta; no se puede incrustar vídeo continuo dentro de un widget de integración. Los mandos IR usan las teclas que entrega la API de Tuya; los mandos RF solo funcionarán si el hub expone una API compatible. Los pulsadores Zigbee pueden requerir una suscripción de eventos para no perder pulsaciones breves.
