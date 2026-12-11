const SUPPORTED_LANGUAGES = new Set(['es', 'en', 'fr']);

const TRANSLATIONS = {
  'CERRADURA TUYA': ['TUYA LOCK', 'SERRURE TUYA'],
  'DISPOSITIVOS TUYA': ['TUYA DEVICES', 'APPAREILS TUYA'],
  'Cámaras y mandos Tuya': ['Tuya cameras and remotes', 'Cameras et telecommandes Tuya'],
  Cámaras: ['Cameras', 'Cameras'],
  'Mandos IR/RF': ['IR/RF remotes', 'Telecommandes IR/RF'],
  'Controles Tuya': ['Tuya controls', 'Commandes Tuya'],
  'Ambiente y seguridad': ['Environment and security', 'Environnement et securite'],
  'No hay luces, enchufes, interruptores ni ventiladores detectados. Ejecuta Descubrir y revisa la clasificacion del dispositivo.':
    [
      'No lights, plugs, switches or fans detected. Run discovery and check device classification.',
      'Aucune lumiere, prise, interrupteur ou ventilateur detecte. Lancez la decouverte et verifiez le type de l appareil.',
    ],
  Enchufe: ['Plug', 'Prise'],
  Interruptor: ['Switch', 'Interrupteur'],
  'Sin datos recientes': ['No recent data', 'Aucune donnee recente'],
  'No hay mandos IR asociados. Si solo usa RF, la API IR puede no controlarlo.': [
    'No IR remotes are associated. If it only uses RF, the IR API may not control it.',
    'Aucune telecommande IR associee. Si seul le RF est utilise, l API IR peut ne pas fonctionner.',
  ],
  'Luces Tuya': ['Tuya lights', 'Lumieres Tuya'],
  'Enchufes Tuya': ['Tuya plugs', 'Prises Tuya'],
  'Ventiladores Tuya': ['Tuya fans', 'Ventilateurs Tuya'],
  'Calidad del aire': ['Air quality', 'Qualite de l air'],
  'Seguridad Tuya': ['Tuya security', 'Securite Tuya'],
  'CÁMARAS TUYA': ['TUYA CAMERAS', 'CAMERAS TUYA'],
  'MANDOS IR/RF': ['IR/RF REMOTES', 'TELECOMMANDES IR/RF'],
  'Sensores Tuya': ['Tuya sensors', 'Capteurs Tuya'],
  'Pulsadores Tuya/Zigbee': ['Tuya/Zigbee buttons', 'Boutons Tuya/Zigbee'],
  'CÁMARAS Y MANDOS IR/RF': [
    'TUYA CAMERAS AND IR/RF REMOTES',
    'CAMERAS TUYA ET TELECOMMANDES IR/RF',
  ],
  Batería: ['Battery', 'Batterie'],
  'En línea': ['Online', 'En ligne'],
  'Sin conexión': ['Offline', 'Hors ligne'],
  Detectado: ['Detected', 'Detecte'],
  'Conexión Tuya Cloud': ['Tuya Cloud connection', 'Connexion Tuya Cloud'],
  'Bloqueo automático': ['Automatic lock', 'Verrouillage automatique'],
  'Aviso de batería baja': ['Low battery warning', 'Alerte de batterie faible'],
  'Cambia las pilas': ['Replace the batteries', 'Remplacez les piles'],
  Desbloquear: ['Unlock', 'Deverrouiller'],
  'Encender / apagar': ['Turn on / off', 'Allumer / eteindre'],
  'Encender / activar': ['Turn on / activate', 'Allumer / activer'],
  'Apagar / desactivar': ['Turn off / deactivate', 'Eteindre / desactiver'],
  'Dispositivo y control': ['Device and control', 'Appareil et commande'],
  'Ajustar brillo': ['Adjust brightness', 'Regler la luminosite'],
  Luz: ['Light', 'Lumiere'],
  'Brillo (%)': ['Brightness (%)', 'Luminosite (%)'],
  'Ajustar velocidad': ['Adjust speed', 'Regler la vitesse'],
  Ventilador: ['Fan', 'Ventilateur'],
  'Velocidad (0–100 o nivel)': ['Speed (0–100 or level)', 'Vitesse (0–100 ou niveau)'],
  'Elegir tecla IR': ['Choose IR key', 'Choisir une touche IR'],
  'Mando y botón': ['Remote and button', 'Telecommande et touche'],
  'Conexión Tuya correcta. La cerradura devolvió ': [
    'Tuya connection OK. The lock returned ',
    'Connexion Tuya reussie. La serrure a renvoye ',
  ],
  'No hay cámaras detectadas. Añade el UID de Smart Life y ejecuta Descubrir.': [
    'No cameras detected. Add the Smart Life UID and run discovery.',
    'Aucune camera detectee. Ajoutez l UID Smart Life et lancez la decouverte.',
  ],
  'No hay hubs IR/RF detectados. Ejecuta Descubrir y revisa la clasificación del dispositivo.': [
    'No IR/RF hubs detected. Run discovery and check device classification.',
    'Aucun hub IR/RF detecte. Lancez la decouverte et verifiez le type de l appareil.',
  ],
  'No hay luces, enchufes ni ventiladores detectados. Ejecuta Descubrir o clasifica un enchufe como luz en Device type overrides.':
    [
      'No lights, plugs or fans detected. Run discovery or classify a plug as a light in Device type overrides.',
      'Aucune lumiere, prise ou ventilateur detecte. Lancez la decouverte ou classez une prise comme lumiere dans les types personnalises.',
    ],
  'No hay enchufes detectados. Ejecuta Descubrir y revisa la clasificación del dispositivo.': [
    'No plugs detected. Run discovery and check device classification.',
    'Aucune prise detectee. Lancez la decouverte et verifiez le type de l appareil.',
  ],
  'No hay ventiladores detectados. Puedes clasificar un dispositivo como fan en Device type overrides.':
    [
      'No fans detected. You can classify a device as fan in Device type overrides.',
      'Aucun ventilateur detecte. Vous pouvez classer un appareil comme ventilateur dans les types personnalises.',
    ],
  'No hay medidores de calidad del aire detectados. Se mostrarán CO₂, PM2.5, VOC y AQI si el modelo los expone.':
    [
      'No air quality meters detected. CO₂, PM2.5, VOC and AQI appear when exposed by the model.',
      'Aucun capteur de qualite de l air detecte. CO₂, PM2.5, VOC et AQI apparaissent si le modele les expose.',
    ],
  'No hay detectores o alarmas detectados. Se mostrarán humo, fugas, movimiento, contactos y alarmas compatibles.':
    [
      'No detectors or alarms detected. Compatible smoke, leak, motion, contact and alarm sensors will appear.',
      'Aucun detecteur ou alarme detecte. Les capteurs de fumee, fuite, mouvement, contact et alarme compatibles apparaitront.',
    ],
  'No hay sensores generales detectados. Los valores aparecen si Tuya publica sus códigos de estado.':
    [
      'No general sensors detected. Readings appear when Tuya reports their status codes.',
      'Aucun capteur general detecte. Les mesures apparaissent lorsque Tuya publie leurs codes d etat.',
    ],
  'No hay pulsadores detectados. Clasifica el dispositivo como button si la detección automática no lo reconoce.':
    [
      'No buttons detected. Classify the device as button if automatic detection does not recognize it.',
      'Aucun bouton detecte. Classez l appareil comme bouton si la detection automatique ne le reconnait pas.',
    ],
  'No hay sensores ambientales o de seguridad detectados. Se mostraran las funciones que Tuya exponga.':
    [
      'No environment or security sensors detected. Features exposed by Tuya will appear here.',
      'Aucun capteur environnemental ou de securite detecte. Les fonctions exposees par Tuya apparaitront ici.',
    ],
  'Configura Tuya y el ID de la cerradura en la integración.': [
    'Configure Tuya and the lock ID in the integration.',
    'Configurez Tuya et l ID de la serrure dans l integration.',
  ],
  'Configura primero la conexión con Tuya.': [
    'Configure the Tuya connection first.',
    'Configurez d abord la connexion Tuya.',
  ],
  'No hay cámaras ni mandos IR/RF disponibles. Añade el UID de Smart Life y ejecuta Descubrir.': [
    'No cameras or IR/RF remotes are available. Add the Smart Life UID and run discovery.',
    'Aucune camera ni telecommande IR/RF disponible. Ajoutez l UID Smart Life et lancez la decouverte.',
  ],
  'No hay cámaras detectadas.': ['No cameras detected.', 'Aucune camera detectee.'],
  'El directo HLS requiere permisos de Tuya IoT Video Live Stream y una cámara compatible.': [
    'HLS live video requires Tuya IoT Video Live Stream permissions and a compatible camera.',
    'Le direct HLS necessite les autorisations Tuya IoT Video Live Stream et une camera compatible.',
  ],
  'Directo HLS disponible. El enlace se abre en un navegador o reproductor compatible.': [
    'HLS live stream available. The link opens in a compatible browser or player.',
    'Flux HLS disponible. Le lien s ouvre dans un navigateur ou lecteur compatible.',
  ],
  'Directo no disponible: revisa permisos de vídeo, modelo y UID Tuya.': [
    'Live stream unavailable: check video permissions, camera model and Tuya UID.',
    'Flux indisponible : verifiez les autorisations video, le modele et l UID Tuya.',
  ],
  'Introduce el UID de Smart Life para solicitar el enlace de directo.': [
    'Enter the Smart Life UID to request the live stream link.',
    'Saisissez l UID Smart Life pour demander le lien du direct.',
  ],
  'El directo HLS se abre fuera de la tarjeta; no hay reproductor integrado.': [
    'The HLS stream opens outside the card; there is no embedded player.',
    'Le flux HLS s ouvre en dehors de la carte ; aucun lecteur integre.',
  ],
  'Sin claves IR disponibles; RF depende de la API de tu hub.': [
    'No IR keys available; RF depends on your hub API.',
    'Aucune touche IR disponible ; le RF depend de l API du hub.',
  ],
  'Tuya ha aceptado la orden.': ['Tuya accepted the command.', 'Tuya a accepte la commande.'],
  'Orden de brillo enviada.': ['Brightness command sent.', 'Commande de luminosite envoyee.'],
  'Orden de velocidad enviada.': ['Fan speed command sent.', 'Commande de vitesse envoyee.'],
  'Tuya ha aceptado la orden IR.': [
    'Tuya accepted the IR command.',
    'Tuya a accepte la commande IR.',
  ],
  'Tuya ha confirmado la solicitud de desbloqueo.': [
    'Tuya confirmed the unlock request.',
    'Tuya a confirme la demande de deverrouillage.',
  ],
  'Elige un control válido en la tarjeta y vuelve a intentarlo.': [
    'Choose a valid control on the card and try again.',
    'Choisissez une commande valide dans la carte et reessayez.',
  ],
  'Selecciona un mando y una tecla válidos.': [
    'Select a valid remote and key.',
    'Selectionnez une telecommande et une touche valides.',
  ],
  Temperatura: ['Temperature', 'Temperature'],
  Humedad: ['Humidity', 'Humidite'],
  Consumo: ['Power consumption', 'Consommation electrique'],
  'Detector de humo': ['Smoke detector', 'Detecteur de fumee'],
  Alarma: ['Alarm', 'Alarme'],
  'Detector de agua': ['Water leak detector', 'Detecteur de fuite d eau'],
  Movimiento: ['Motion', 'Mouvement'],
  'Puerta o ventana': ['Door or window', 'Porte ou fenetre'],
  Sensor: ['Sensor', 'Capteur'],
  Cámara: ['Camera', 'Camera'],
  'Hub de mandos IR/RF': ['IR/RF remote hub', 'Hub de telecommandes IR/RF'],
  Pulsador: ['Button', 'Bouton'],
  'Dispositivo Tuya': ['Tuya device', 'Appareil Tuya'],
};

const UI_TEXT_KEYS = new Set([
  'title',
  'subtitle',
  'text',
  'label',
  'description',
  'quickLabel',
  'message',
  'placeholder',
  'caption',
  'value',
]);

export function normalizeLanguage(value) {
  const language = String(value || 'es')
    .trim()
    .toLowerCase();
  return SUPPORTED_LANGUAGES.has(language) ? language : 'es';
}

export function translateText(value, requestedLanguage = 'es') {
  const language = normalizeLanguage(requestedLanguage);
  const text = String(value ?? '');
  if (language === 'es' || !text) return text;
  const translation = TRANSLATIONS[text];
  if (translation) return translation[language === 'en' ? 0 : 1];

  let match = text.match(/^Mostrando (\d+) de (\d+) dispositivos\.$/);
  if (match) {
    return language === 'en'
      ? 'Showing ' + match[1] + ' of ' + match[2] + ' devices.'
      : 'Affichage de ' + match[1] + ' appareils sur ' + match[2] + '.';
  }
  match = text.match(/^Batería: (.+)$/);
  if (match) return (language === 'en' ? 'Battery' : 'Batterie') + ': ' + match[1];
  match = text.match(/^(\d+) mandos$/);
  if (match) return language === 'en' ? match[1] + ' remotes' : match[1] + ' telecommandes';
  match = text.match(/^(.+) · (.+)$/);
  if (match) {
    const second = TRANSLATIONS[match[2]];
    return match[1] + ' · ' + (second ? second[language === 'en' ? 0 : 1] : match[2]);
  }
  match = text.match(/^([^:]{2,30}): (.+)$/);
  if (match && TRANSLATIONS[match[1]]) {
    return TRANSLATIONS[match[1]][language === 'en' ? 0 : 1] + ': ' + match[2];
  }
  return text;
}

function isLocaleObject(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const keys = Object.keys(value);
  return (
    keys.length > 0 &&
    keys.every((key) => ['en', 'es', 'fr'].includes(key)) &&
    keys.some((key) => typeof value[key] === 'string')
  );
}

export function localizeWidgetContent(content, requestedLanguage = 'es') {
  const language = normalizeLanguage(requestedLanguage);

  function visit(value, key = '', root = false) {
    if (Array.isArray(value)) return value.map((item) => visit(item));
    if (typeof value === 'string') {
      return UI_TEXT_KEYS.has(key) ? translateText(value, language) : value;
    }
    if (!value || typeof value !== 'object') return value;

    if (isLocaleObject(value)) {
      const chosen = root
        ? value[language] || value.es || value.en || value.fr || ''
        : value.es || value.en || value.fr || '';
      const translated =
        root && value[language] ? value[language] : translateText(chosen, language);
      return { en: translated, es: translated, fr: translated };
    }

    const result = {};
    for (const [childKey, childValue] of Object.entries(value)) {
      result[childKey] = visit(childValue, childKey, false);
    }
    return result;
  }

  return visit(content, '', true);
}
