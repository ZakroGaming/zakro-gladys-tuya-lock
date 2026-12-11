# Zakro Tuya pour Gladys

## Fonctions de cette version

- Carte de serrure simplifiée : batterie, connexion Tuya Cloud récente, verrouillage automatique si fourni et alerte uniquement lorsque la batterie est faible.
- Découverte des autres appareils du compte Smart Life associé à Tuya IoT.
- Contrôles marche/arrêt et luminosité lorsque la spécification de l'appareil les déclare.
- Lecture des états compatibles de batterie, fumée, fuite d'eau, mouvement, contact, température, humidité, CO₂, PM2.5, VOC, qualité de l'air et mesures électriques.
- Surcharges du type et du nom de chaque appareil dans un JSON.
- Widget de résumé des appareils Tuya pour le tableau de bord Gladys.

## Configuration

1. Créez un projet Smart Home sur Tuya IoT, activez les services requis et associez le compte Smart Life.
2. Conservez l'ID de la serrure dans `Lock device ID`.
3. Saisissez l'UID du compte associé dans `Smart Life / Tuya user UID`.
4. Enregistrez, puis ouvrez l'onglet Découverte de l'intégration.
5. Vérifiez les appareils découverts dans Gladys et attribuez-les aux pièces.
6. Ajoutez le widget `Tuya devices` au tableau de bord si souhaité.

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
- La vidéo en direct et les captures des caméras Tuya ne sont pas incluses dans cette version.
- Les hubs IR/RF sont détectés, mais la liste des télécommandes, les codes appris et les touches nécessitent une implémentation spécifique.
- Les boutons Zigbee sont des événements ; l'interrogation périodique ne garantit pas des événements instantanés.
- Les détecteurs de fumée, alarmes et fuites affichent seulement les états réellement fournis par Tuya. N'utilisez pas cette intégration comme unique système de sécurité.
- Le verrouillage à distance de la serrure Bluetooth n'est pas implémenté.

## Cartes du tableau de bord

Des widgets distincts couvrent la serrure, le résumé, les lumières, les prises, les ventilateurs, la qualité de l'air, les capteurs de sécurité, les caméras, les hubs IR/RF, les capteurs généraux et les boutons. Ajoutez ceux dont vous avez besoin dans le tableau de bord Gladys.

Les commandes n'apparaissent que pour les fonctions modifiables déclarées par Tuya. `device_overrides_json` permet de classer une prise comme lumière ou de séparer la lumière et le moteur d'un ventilateur de plafond.

Les cartes caméra demandent une URL HLS si le service Tuya IoT Video Live Stream est autorisé et pris en charge par la caméra. Le format standard des widgets Gladys ne peut pas intégrer un lecteur vidéo : le lien s'ouvre dans un lecteur/navigateur compatible. Les commandes IR sont vérifiées auprès de l'API Tuya ; le RF dépend des capacités du hub. Les événements courts des boutons Zigbee peuvent nécessiter un abonnement aux événements.
