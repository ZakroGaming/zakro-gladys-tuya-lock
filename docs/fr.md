# Zakro Tuya Bluetooth Lock

## Aperçu

Cette intégration externe Gladys surveille une serrure Bluetooth Cabinet Lock de Tuya reliée à une passerelle Tuya. La première version utilise l'API d'état Tuya Cloud et affiche la batterie, le réglage de verrouillage automatique et l'alerte de batterie faible lorsque le cloud fournit ces codes.

## Prérequis

- Gladys Assistant 5.1.0 ou version ultérieure.
- Un projet Tuya IoT Cloud de type Smart Home.
- Le compte Smart Life associé au projet et le service IoT Core activé.
- L'Access ID et l'Access Secret du projet.
- L'ID de l'appareil indiqué dans Tuya IoT. Le product ID `gumrixyt` n'est pas l'ID de l'appareil.

## Configuration

1. Ouvrez l'onglet Configuration de l'intégration.
2. Saisissez l'Access ID et l'Access Secret Tuya.
3. Sélectionnez exactement le centre de données indiqué par le projet Tuya IoT.
4. Saisissez l'ID de l'appareil de la serrure Bluetooth Cabinet Lock.
5. Conservez un intervalle de 300 secondes pour le premier test, puis enregistrez.
6. Cliquez sur **Tester la connexion Tuya**. Le résultat indique le nombre de codes d'état reçus.
7. Ouvrez Découverte et ajoutez la serrure.

L'intégration utilise `GET /v1.0/iot-03/devices/{device_id}/status`. Les codes pris en charge sont `residual_electricity`, `automatic_lock` et `alarm_lock`. Les autres codes sont ignorés.

## Fonctions prises en charge

- Niveau de batterie si `residual_electricity` renvoie un nombre de 0 à 100.
- Réglage de verrouillage automatique si `automatic_lock` renvoie un booléen ou 0/1.
- Indicateur de batterie faible si `alarm_lock` renvoie une valeur enum textuelle.

## Limitation de sécurité importante

Cette version ne verrouille ni ne déverrouille la porte, n'ajoute ni ne supprime de codes d'accès et ne modifie aucun réglage. Le diagnostic ne définit pas la charge utile de commande associée aux codes BLE. N'envoyez pas de valeurs devinées à une serrure réelle.

## Dépannage

- Erreur de permission : vérifiez que IoT Core et l'API de statut sont autorisés pour le projet.
- Erreur de jeton ou de signature : vérifiez les identifiants, l'heure système de l'hôte Gladys et le centre de données choisi.
- Appareil introuvable : vérifiez l'ID de l'appareil, et non le product ID `gumrixyt`.
- Aucun code pris en charge : examinez les codes d'état dans Tuya IoT ; l'intégration ne déduit pas l'état de la serrure à partir de `unlock_ble` ou `unlock_phone_remote`.
- Consultez les journaux de l'intégration dans Gladys. Les identifiants ne sont pas volontairement écrits dans les journaux.
