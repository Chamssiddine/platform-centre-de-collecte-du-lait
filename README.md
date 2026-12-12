# Horizon Lait — Logiciel de gestion du lait

Application desktop (Electron) et web 100% hors-ligne dédiée à la gestion complète d'un centre de collecte de lait.

## Fonctionnalités Principales
- **Tableau Analytique** : volumes Matin/Soir, réconciliation Débitmètre vs Déclaré Collecteur vs Saisi Producteurs, ventes usines & marge brute, stock cuve, aliments 5N/7N, alertes métier.
- **Saisie Collecte (Par 3 Jours, Par Jour, Bilan Mois)** : grille rapide Matin/Soir fidèle aux feuilles Excel (`J1–3` à `J28–31`), sauvegarde automatique, exports PDF (Arabe RTL / Français LTR) et Excel.
- **Historique Unifié** : raccourcis Aujourd'hui / Ce Matin / Ce Soir, filtres avancés par créneau, type, collecteur et exports PDF / Excel / CSV.
- **Rapport Mensuel & Paie** : Bilan mensuel fidèle au style Excel (codes cyan, Dette jaune, Crédit rouge), export classeur multi-onglets, suivi **Paie & Émargement** (`À payer`, `Partiel`, `Payé ✓`) et **Feuille d'Émargement PDF** avec signatures.
- **Quai & Débitmètre** : lecture Web Serial + simulateur de pompe, contrôle Écart Débitmètre vs Déclaré.
- **Clients Usines & Bons de Réception Lait Frais** : gestion CLN / Vitalait / Délice, Code Frn, Qté Acceptée/Rejetée, contrôles labo (`DS`, `MG`, `H2O`, `P/F`), Bon PDF officiel et encaissements clients.
- **Profils Complets Producteurs & Collecteurs** : historique complet conservé sans suppression avec report automatique `Crédit → Dette` du mois suivant, paiement dette 1-clic, feuille de route 3 jours.
- **Sécurité & Fiabilité** : Mode Démo isolé (`LaitCollecteDB_DEMO`), sauvegardes automatiques quotidiennes & 1-clic, import Excel hors-ligne (`.xlsx`/`.xls`/`.csv`), guides interactifs étape par étape.

## Démarrage Rapide

```bash
npm install
npm run build

# Lancer dans le navigateur (http://localhost:4175)
npm start

# Ou lancer l'application Desktop Electron
npm run electron:dev
```

## Tests

```bash
npm test          # Tests unitaires (Vitest)
npm run test:e2e  # Tests End-to-End (Playwright)
npm run test:all  # Build + Unit + E2E
```

## Build Windows (.exe avec mot de passe)

Le workflow GitHub Actions (`.github/workflows/release.yml`) construit et publie automatiquement sur chaque push vers `main` :
- `Horizon Lait Setup <version> (with-password).exe` (mot de passe d'installation défini dans `build/installer.nsh` : `2025`)
- `Horizon Lait Setup <version> (no-password).exe`

Voir [next-feature-planned.md](./next-feature-planned.md) pour la feuille de route des prochaines fonctionnalités.
