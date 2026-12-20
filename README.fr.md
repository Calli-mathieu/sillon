<h1 align="center">Sillon</h1>

<p align="center">
  <b>Un studio de musique à qui l'on peut parler.</b><br>
  Faites vos sons à la main, ou demandez à Claude : tout ce que vous pouvez régler, il peut le régler aussi.
</p>

<p align="center">
  <a href="README.md">English</a> ·
  <a href="#démarrage-rapide">Démarrage rapide</a> ·
  <a href="#brancher-son-claude">Brancher son Claude</a> ·
  <a href="SECURITY.md">Sécurité</a>
</p>

![Sillon : playlist, canaux et assistant](docs/studio.png)

Sillon est un studio gratuit et open source dans l'esprit de FL Studio : séquenceur à pas, piano roll, playlist, mixeur. Sa particularité : tout le studio se pilote par commandes, donc Claude peut faire tout ce que vous faites, et vous le voyez travailler en direct.

> « Fais-moi un beat trap à 150 BPM avec des hi-hats qui roulent »<br>
> « Ajoute une mélodie sombre avec la cloche »<br>
> « Construis un morceau complet : intro, couplet, refrain, outro »<br>
> « Fais-moi le mix : équilibre, nettoie et mets au bon volume »

Aucun compte d'IA n'est fourni : chacun branche **son propre** Claude.

## Démarrage rapide

**1. Installer et lancer**

Sur un Mac à puce Apple : **[téléchargez Sillon](https://github.com/Calli-mathieu/sillon/releases/latest)**, décompressez, puis glissez `Sillon.app` dans Applications.

L'app n'est pas notarisée par Apple : macOS bloque donc le premier lancement. Ouvrez-la une fois, puis allez dans **Réglages Système → Confidentialité et sécurité** et cliquez sur **Ouvrir quand même** (anciens macOS : clic droit sur l'app → Ouvrir). C'est à faire une seule fois.

Ou lancez depuis les sources, sur tout système (Node.js 22 ou plus récent) :

```bash
git clone https://github.com/Calli-mathieu/sillon.git
```

```bash
cd sillon && npm install && npm start
```

**2. Un rythme à la main, en 30 secondes**

- Cliquez sur un kit à gauche (par exemple **Minuit**, trap) : ses sons arrivent dans les canaux.
- Cliquez sur les cases de la grille pour placer les coups. **Espace** pour écouter.
- Onglet **Piano roll** pour écrire une mélodie, **Mixeur** pour les effets.

**3. Ou demandez à Claude**

Ouvrez **Assistant → Réglages**, branchez votre Claude (ci-dessous), puis dites simplement ce que vous voulez entendre. Tout ce que fait Claude s'annule d'un clic.

## Brancher son Claude

| | Connecteur (MCP) | Clé API |
|---|---|---|
| **On parle à Claude…** | dans sa propre app Claude (Claude Desktop, Claude Code, tout client MCP) | dans Sillon |
| **Utilise** | votre compte Claude | une clé API Anthropic, facturée à l'usage |
| **Mise en place** | un bloc à copier-coller | coller sa clé |

### Connecteur (MCP)

1. Dans Sillon : **Assistant → Réglages → Brancher mon Claude**.
2. Cliquez sur le bouton de copie qui correspond à votre app :
   - **Claude Desktop** : Réglages → Développeur → Modifier la configuration, collez, redémarrez Claude.
   - **Claude Code** : collez la commande copiée dans un terminal.
3. Laissez Sillon ouvert et demandez de la musique à Claude. Les changements apparaissent en direct, chacun avec son bouton d'annulation.

Claude reçoit quatre outils : `guide` (le mode d'emploi), `get_state` (lire le morceau), `run_commands` (le modifier) et `analyze_mix` (le mesurer).

### Clé API

Dans **Assistant → Réglages**, collez une clé créée sur [platform.claude.com](https://platform.claude.com). Elle est chiffrée par le trousseau du système et n'est envoyée qu'à l'API Claude.

## Ce qu'il y a dedans

| Piano roll | Mixeur et analyse du mix |
|---|---|
| ![Piano roll](docs/piano-roll.png) | ![Mixeur](docs/mixer.png) |

- **Composer** : séquenceur à pas, piano roll, patterns, arrangement dans la playlist
- **Sons** : synthé à presets, basse 808, percussions de synthèse, sampler, quatre kits de batterie originaux (house, techno, trap, boom-bap)
- **Enregistrer** : micro ou carte son, import WAV, MP3, AIFF, FLAC… Nommez bien vos samples : Claude les retrouve par leur nom
- **Mixer** : égaliseur, filtre, réverbe, delay, distorsion, compresseur, sidechain, largeur stéréo, limiteur
- **Mesurer** : niveau perçu (LUFS), crêtes, équilibre des fréquences, conflits entre sons. Claude n'entend pas : il mixe à partir de ces mesures réelles
- **Finir** : réglage du volume final, export WAV, annulation de tout

Non inclus : les plugins VST/AU. Instruments et effets sont intégrés.

## Raccourcis

| Touche | Action |
|---|---|
| Espace | Lecture / pause |
| R | Enregistrer depuis l'entrée audio |
| ⌘Z / ⇧⌘Z | Annuler / rétablir |
| ⌘S | Enregistrer le morceau |
| ⌘I | Importer des samples |
| ⌘E | Exporter en WAV |

## Conçu pour être sûr

Pas de compte, pas de télémétrie, aucune requête réseau hormis vers l'API Claude quand vous utilisez votre clé. Le connecteur n'écoute que sur votre machine, derrière un jeton aléatoire, et Claude ne peut lancer que des commandes musicales : il ne touche pas à vos fichiers. Détails dans [SECURITY.md](SECURITY.md).

## État du projet

Première version, construite et vérifiée sur macOS (Apple silicon). Windows et Linux devraient être à portée (Electron) mais ne sont pas testés. L'enregistrement avec du vrai matériel audio et l'assistant intégré face à la vraie API demandent encore des essais : [les retours sont bienvenus](../../issues).

Construire l'app macOS dans `dist/` :

```bash
npm run package
```

## Licence

[MIT](LICENSE). Les kits de `assets/kits/` sont originaux, fabriqués par `tools/make-kits.mjs`, et couverts par la même licence. Sillon est un projet indépendant, sans lien avec Anthropic ni Image-Line.
