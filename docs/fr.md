# Zakro Tuya pour Gladys

## Fonctions de cette version

- Carte de serrure simplifiée : batterie, connexion Tuya Cloud récente, verrouillage automatique si fourni et alerte uniquement lorsque la batterie est faible.
- Découverte des autres appareils du compte Smart Life associé à Tuya IoT.
- Contrôles marche/arrêt et luminosité lorsque la spécification de l'appareil les déclare.
- Lecture des états compatibles de batterie, fumée, fuite d'eau, mouvement, contact, température, humidité, CO₂, PM2.5, VOC, qualité de l'air et mesures électriques.
- Surcharges du type et du nom de chaque appareil dans un JSON.
- Deux widgets indépendants : la serrure de bureau et l’alarme de la maison protégée par PIN.

## Configuration

1. Créez un projet Smart Home sur Tuya IoT, activez les services requis et associez le compte Smart Life.
2. Conservez l'ID de la serrure dans `Lock device ID`.
3. Saisissez l'UID du compte associé dans `Smart Life / Tuya user UID`.
4. Enregistrez, puis ouvrez l'onglet Découverte de l'intégration.
5. Vérifiez les appareils découverts dans Gladys et attribuez-les aux pièces.
6. Ajoutez les widgets `Serrure de bureau` et `Alarme de maison` au tableau de bord.

L'intégration utilise `GET /v1.0/users/{uid}/devices`, `GET /v1.0/iot-03/devices/{device_id}/specification` et `GET /v1.0/iot-03/devices/{device_id}/status`. Seules les commandes déclarées dans la spécification Tuya sont exposées.

## Classer un appareil comme lumière ou prise

Dans `Device type overrides (JSON)`, saisissez un objet JSON dont les clés sont les **vrais ID d'appareil Tuya**. Exemple :

```json
{
  "ID_TUYA_LUMIERE": { "type": "light", "name": "Lumière bureau" },
  "ID_TUYA_PRISE": { "type": "plug", "name": "Prise TV" }
}
```

Types autorisés : `auto`, `light`, `plug`, `switch`, `fan`, `smoke`, `alarm`, `air_quality`, `leak`, `motion`, `contact`, `sensor`, `camera`, `ir_rf`, `button` et `ignore`. Remplacez les exemples par les vrais ID de Tuya IoT.

## Limites

- La disponibilité des états dépend des codes fournis par chaque modèle et des autorisations cloud.
- Les appareils sans fonction reconnue restent visibles avec un indicateur neutre, sans état inventé.
- Les captures caméra utilisent FFmpeg : HLS est essayé en premier, puis la route Tuya par ID de l’appareil et RTSP si nécessaire. La compatibilité doit être vérifiée sur le modèle réel.
- Les hubs IR exposent des boutons natifs Gladys pour les touches réellement fournies par Tuya. Chaque appui revalide la télécommande et la touche ; le RF dépend de l’API du hub.
- Les boutons Zigbee sont des événements ; l'interrogation périodique ne garantit pas des événements instantanés.
- Les détecteurs de fumée, alarmes et fuites affichent seulement les états réellement fournis par Tuya. N'utilisez pas cette intégration comme unique système de sécurité.
- Le verrouillage à distance de la serrure Bluetooth n'est pas implémenté.

## Cartes du tableau de bord

La manifest publie exactement deux widgets personnalisés et indépendants : tuya_lock_card pour la serrure de bureau et tuya_security pour l’alarme de la maison. Les commandes d’armement, de désarmement et de mode exigent le PIN configuré, vérifié côté serveur.

Les autres appareils découverts restent des appareils natifs Gladys. Les hubs IR exposent des boutons poussoirs natifs pour les touches renvoyées par Tuya, avec une limite de 80 boutons par hub. Avant l’envoi, la télécommande et la touche sont vérifiées de nouveau. La compatibilité RF dépend de l’API du hub.

Les caméras compatibles reçoivent des captures JPEG via FFmpeg. L’intégration essaie HLS, la route Tuya alternative par ID d’appareil, puis RTSP. La compatibilité doit être confirmée sur chaque modèle réel.
