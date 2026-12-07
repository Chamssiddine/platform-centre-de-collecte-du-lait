# Horizon Lait (`collecte-lait`) — Roadmap & Planned Features

This file tracks planned high-value features tailored for Tunisian milk collection centers (`Centre de Collecte de Lait`).

---

## Completed / Implemented in Current Milestone

### 1. Clôture & Paie Mensuelle (Feuille d'Émargement + Statut Payé) — ✅ Implemented
- Printable **Feuille d'Émargement** per collector (`Nom & Prénom`, `Code`, `Litres`, `Déductions`, `الباقي / Reste`, `Mode / Date`, and a spacious **Signature / الإمضاء** column) in both **Arabic RTL** and **French LTR**.
- Track each producer's end-of-month `Reste (الباقي)` payout status: **À payer**, **Partiel**, or **Payé ✓** (Espèces / Chèque / Virement, date, check/receipt reference, notes), plus 1-click batch payout per collector.
- Live caisse tracking showing **Total `الباقي`**, **Déjà distribué**, and **Reste en caisse à payer**, while unpaid `Crédit` continues to transfer automatically into next month's `Dette`.

---

## Planned Next Features

### 2. Stock Aliments (`5N` / `7N`) & Alertes Rupture
- Track warehouse inventory for `5N` and `7N` feed bags:
  **Stock initial + Achats fournisseurs − Sacs distribués aux producteurs = Stock restant**.
- Trigger low-stock alerts (e.g., `< 20 sacs`) on the Analytics dashboard and flag discrepancies between bags purchased and bags billed to producers.

### 3. Rémunération & Commission Collecteurs
- Configure each collector's transport remuneration rate (e.g., `0.050 TND/L` or fixed monthly fee) directly on their Collector Profile.
- Automatically calculate each collector's monthly payout, with optional deduction rules when `Écart Débitmètre` exceeds a configurable threshold (e.g., `2%`).

### 4. Dépenses du Centre & Bénéfice Net Réel (`Caisse & Charges`)
- Record monthly center operating expenses (cooling tank electricity, fuel, cleaning chemicals, salaries, vehicle maintenance).
- Compute true **Net Profit** on the Analytics dashboard:
  `Ventes Usines + Marge Aliments 5N/7N − Achats Lait Producteurs − Commissions Collecteurs − Dépenses du Centre`.

### 5. Traçabilité Qualité (`DS` / `MG` / `H2O`) & Alerte Mouillage
- Track lactodensimeter red flags (`Eau suspectée`, `Acidité`) per collector and per delivery in `Quai` & `Saisie Collecte`.
- Add a **Qualité par Collecteur** trend chart correlating route milk density with factory `Bon de Réception` lab results (`DS`, `MG`, `H2O`) to quickly pinpoint routes causing low density or tanker rejections.

### 6. Rôles Simples & Verrouillage PIN (`Gérant` / `Opératrice`)
- Allow day-to-day operators to record milk deliveries, 5N/7N feed, and dock receipts seamlessly.
- Protect sensitive actions (**Tarifs**, editing closed past months, deletions, and database reset) behind a 4-digit manager PIN.

### 7. Reçu Thermique 80mm & Partage WhatsApp (AR / FR)
- Print compact 80mm thermal receipts when a producer takes `5N`/`7N` bags, receives an advance, or pays down a debt in cash.
- 1-click **Copier / Partager sur WhatsApp** monthly summary in Arabic or French for producers and collectors.

### 8. Installateur Windows `.exe` Autonome (`Horizon Lait Setup.exe`)
- Package `collecte-lait/` as a standalone Windows NSIS Electron installer with Desktop shortcut, offline storage, and automatic daily backups straight into `Documents\HorizonLait-Backups` (zero terminal commands required for end users).
