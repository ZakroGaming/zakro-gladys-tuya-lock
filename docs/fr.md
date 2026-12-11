# Zakro Tuya Bluetooth Lock

## État et fonctions

Cette intégration externe Gladys lit l'état d'une serrure Tuya Bluetooth Cabinet Lock reliée à une passerelle Tuya et fournit un bouton **Déverrouiller**.

Les fonctions en lecture seule sont la batterie (`residual_electricity`), le verrouillage automatique (`automatic_lock`) et l'alerte de batterie faible (`alarm_lock`), lorsque Tuya renvoie des valeurs valides.

## Prérequis et configuration

- Gladys Assistant 5.1.0 ou version ultérieure.
- Un projet Tuya IoT Smart Home, avec le compte Smart Life associé et les services API nécessaires activés.
- L'Access ID, l'Access Secret, le centre de données correspondant et l'ID réel de la serrure dans Tuya IoT. `gumrixyt` est le product ID, pas l'ID de l'appareil.

Saisissez ces valeurs dans l'onglet Configuration, conservez l'intervalle de 300 secondes, enregistrez puis cliquez sur **Tester la connexion Tuya**.

## Bouton Déverrouiller

Lorsqu'il est pressé, l'intégration demande un ticket temporaire à Tuya et appelle `POST /v1.0/smart-lock/devices/{device_id}/password-free/door-operate` avec `open: true`. Tuya documente cette API pour les serrures Bluetooth qui exposent `remote_no_dp_key` ou `remote_no_dp_setkey` ; le diagnostic de cette serrure indique ces deux codes.

Le bouton envoie une véritable commande de déverrouillage. Appuyez uniquement lorsque vous souhaitez déverrouiller la serrure. Une réponse API positive indique que Tuya a accepté la commande, pas nécessairement que le pêne a physiquement bougé.

Cette version **ne verrouille pas à distance** l'appareil : Tuya documente le verrouillage distant avec `open: false` uniquement pour les serrures Wi-Fi tout-en-un. Elle ne gère pas non plus les codes, cartes, empreintes ou utilisateurs.

## Dépannage

- En cas d'échec d'authentification, vérifiez l'Access ID, l'Access Secret, l'heure de l'hôte Gladys et le centre de données.
- En cas d'erreur d'autorisation API, vérifiez que les services d'API de serrure sont autorisés pour le projet Tuya IoT.
- Si Tuya indique que le déverrouillage distant est désactivé, vérifiez l'option dans Smart Life et la compatibilité de l'appareil.
- Ne partagez jamais l'Access Secret, les jetons, les tickets temporaires ou les mots de passe dans les journaux ou sur GitHub.

## Carte du tableau de bord

Ajoutez le widget **Tuya Lock** à un tableau de bord Gladys. Il affiche la dernière valeur de batterie et les derniers états Tuya interrogés, avec un bouton **Déverrouiller** protégé par une confirmation. Pour ce modèle, la réponse actuelle de l'API d'état Tuya ne fournit pas l'état confirmé verrouillé/déverrouillé, l'état en ligne de la passerelle ni l'historique du dernier accès. Ces champs sont donc indiqués comme indisponibles.
