import { icon, type IconName } from './icons.js';
import { navigate, state, type ScreenId } from './state.js';
import { esc, openModal } from './ui.js';

export interface GuideStep {
  screen: ScreenId;
  /** Optional entry mode when screen === 'collecte' */
  entryMode?: '3day' | '1day' | 'month';
  /** CSS selector to spotlight on the live page */
  selector?: string;
  title: string;
  body: string;
}

export interface GuideDefinition {
  id: string;
  ico: IconName;
  title: string;
  summary: string;
  steps: GuideStep[];
}

export const GUIDES: GuideDefinition[] = [
  {
    id: 'collecte-3j',
    ico: 'clipboard',
    title: 'Saisir la collecte Matin & Soir (Par 3 jours)',
    summary: 'Saisir les quantités de lait exactement comme sur vos feuilles Excel (J1–3 à J28–31) et imprimer le Bilan.',
    steps: [
      {
        screen: 'collecte',
        entryMode: '3day',
        selector: '.collecte-toolbar .pill-bar',
        title: '1. Choisir le Collecteur',
        body: 'Cliquez sur le nom du collecteur (Walid, Kaled, Mehrez...) pour afficher uniquement ses producteurs rattachés.',
      },
      {
        screen: 'collecte',
        entryMode: '3day',
        selector: '.block-chips',
        title: '2. Sélectionner la tranche de 3 jours',
        body: 'Choisissez la période (J1–3, J4–6, ..., J28–31). Les tranches contenant déjà du lait affichent le volume total.',
      },
      {
        screen: 'collecte',
        entryMode: '3day',
        selector: '#grid3DayTable',
        title: '3. Saisir Matin & Soir (enregistrement automatique)',
        body: 'Tapez les litres dans Matin et Soir puis utilisez Tab ou Entrée pour passer rapidement à la case suivante. Chaque case s’enregistre automatiquement.',
      },
      {
        screen: 'collecte',
        entryMode: 'month',
        selector: '#btnPdfCollecte',
        title: '4. Consulter le Bilan du Mois & imprimer PDF / Excel',
        body: 'Basculez sur « Bilan Mois » pour voir les 11 colonnes (5N, 7N, Aliment, Avance, Dette, Reste, Crédit) et exporter en PDF Arabe/Français ou Excel.',
      },
    ],
  },
  {
    id: 'add-producer',
    ico: 'users',
    title: 'Ajouter un Producteur & ouvrir son profil',
    summary: 'Créer un producteur, le rattacher à un collecteur et consulter son historique financier complet.',
    steps: [
      {
        screen: 'producers',
        selector: '#btnNewProducerDir',
        title: '1. Cliquer sur « Nouveau Producteur »',
        body: 'Renseignez son Code, son Nom & Prénom, le Collecteur qui apporte son lait, son téléphone et son éventuelle dette initiale.',
      },
      {
        screen: 'producers',
        selector: '.filter-bar',
        title: '2. Rechercher et filtrer rapidement',
        body: 'Filtrez par nom, code, collecteur ou statut (Avec Dette/Crédit, Actifs, Inactifs Débiteurs).',
      },
      {
        screen: 'producers',
        selector: '#producersDirTable',
        title: '3. Ouvrir le Profil Complet (Historique Complet)',
        body: 'Cliquez sur le nom d’un producteur ou sur « Profil » pour voir tout son historique conservé sans suppression, ses achats 5N/7N, ses avances et le report automatique de son Crédit.',
      },
    ],
  },
  {
    id: 'pay-debt',
    ico: 'wallet',
    title: 'Encaisser une Dette & vérifier le report M+1',
    summary: 'Enregistrer un paiement espèces sur la dette d’un producteur et vérifier la baisse immédiate au mois suivant.',
    steps: [
      {
        screen: 'producers',
        selector: '[data-st-filter="debtors"]',
        title: '1. Afficher les producteurs avec Dette ou Crédit',
        body: 'Cliquez sur « Avec Dette/Crédit » pour lister uniquement les producteurs ayant un solde à régulariser.',
      },
      {
        screen: 'producers',
        selector: '#producersDirTable',
        title: '2. Cliquer sur le bouton vert « Payer »',
        body: 'Saisissez le montant encaissé en espèces (ou cliquez sur un bouton rapide comme « Solder Dette »). La dette effective diminue immédiatement.',
      },
      {
        screen: 'producers',
        selector: '#btnNextMonth',
        title: '3. Vérifier le transfert au mois suivant',
        body: 'Cliquez sur ▶ en haut pour avancer au mois suivant : tout Crédit impayé en fin de mois devient automatiquement la Dette du mois suivant.',
      },
    ],
  },
  {
    id: 'quai-meter',
    ico: 'gauge',
    title: 'Enregistrer le Débitmètre & contrôler l’Écart',
    summary: 'Comparer le lait mesuré au quai (débitmètre) face au volume déclaré par le collecteur.',
    steps: [
      {
        screen: 'quai',
        selector: '.meter-console',
        title: '1. Lire le Débitmètre (USB ou Simulation)',
        body: 'Connectez votre débitmètre USB (ou testez avec « Simuler Pompe ») puis cliquez sur « Copier » pour remplir automatiquement les litres mesurés.',
      },
      {
        screen: 'quai',
        selector: '#dockFlowLiters',
        title: '2. Comparer Débitmètre vs Déclaré Collecteur',
        body: 'Saisissez le volume déclaré sur papier par le collecteur : l’écart en litres et en % s’affiche instantanément avant l’enregistrement.',
      },
      {
        screen: 'quai',
        selector: '#btnSaveDock',
        title: '3. Valider la réception Quai',
        body: 'Une fois enregistrée, la réception alimente automatiquement le Tableau Analytique et déclenche une alerte si l’écart dépasse 2%.',
      },
    ],
  },
  {
    id: 'client-bon',
    ico: 'factory',
    title: 'Créer un Client Usine & un Bon de Réception',
    summary: 'Gérer vos sociétés clientes (CLN, Vitalait, Délice), saisir DS / MG / H2O, imprimer le Bon PDF et suivre les paiements.',
    steps: [
      {
        screen: 'clients',
        selector: '#btnNewClient',
        title: '1. Créer le Client (Laiterie)',
        body: 'Ajoutez la société cliente avec son sigle (ex: CLN), votre Code Fournisseur (ex: 5005774) et le prix de vente négocié par litre.',
      },
      {
        screen: 'clients',
        selector: '#btnNewBonReception',
        title: '2. Saisir le Bon de Réception Lait Frais',
        body: 'Sélectionnez le client (Code Frn et prix/L se remplissent seuls), saisissez N° Bon, N° OL, Début/Fin dépotage, Qté Acceptée/Rejetée et résultats labo DS / MG / H2O (P ou F).',
      },
      {
        screen: 'clients',
        selector: '#bonsReceptionTable',
        title: '3. Imprimer le Bon PDF & encaisser le client',
        body: 'Cliquez sur l’icône imprimante d’une ligne pour éditer le Bon officiel (FR/AR), et cliquez sur « Encaisser » sur la carte client à chaque virement ou chèque reçu.',
      },
    ],
  },
  {
    id: 'excel-import',
    ico: 'upload',
    title: 'Importer votre fichier Excel (Novembre 2026...)',
    summary: 'Importer en 1 clic tous vos onglets collecteurs, producteurs, saisies et dettes depuis Excel.',
    steps: [
      {
        screen: 'analytics',
        selector: '#sideImportBtn',
        title: '1. Ouvrir l’importateur Excel',
        body: 'Cliquez sur « Importer Excel » en bas du menu latéral et choisissez votre fichier .xlsx, .xls ou .csv.',
      },
      {
        screen: 'analytics',
        selector: '#monthLabelDisplay',
        title: '2. Vérifier le mois détecté et confirmer',
        body: 'Horizon Lait détecte automatiquement le mois, le tarif/L et chaque onglet collecteur. Après import, les Crédits impayés sont prêts pour le mois suivant.',
      },
    ],
  },
  {
    id: 'rapport-bilan',
    ico: 'fileText',
    title: 'Générer le Rapport Mensuel (Style Excel) & Historique',
    summary: 'Consulter le Bilan mensuel fidèle à votre fichier Excel (codes bleus, Dette jaune, Crédit rouge) et filtrer tout l’Historique.',
    steps: [
      {
        screen: 'rapport',
        selector: '#excelBilanTable',
        title: '1. Bilan Mensuel fidèle à votre classeur Excel',
        body: 'Chaque onglet collecteur affiche les 11 colonnes exactes (الاسم، الرّمز bleu، الكمية، المبلغ، 5N، 7N، العلف، السلفة، الدين jaune، الباقي، الكريدي rouge).',
      },
      {
        screen: 'rapport',
        selector: '#btnRapportExcelAll',
        title: '2. Exporter PDF ou Classeur Excel complet (multi-onglets)',
        body: 'Imprimez en PDF (AR/FR) ou téléchargez le Classeur Complet (.xls) contenant un onglet séparé par collecteur.',
      },
      {
        screen: 'history',
        selector: '.history-filter-grid',
        title: '3. Filtrer & exporter tout l’Historique',
        body: 'Dans Historique, filtrez par Aujourd’hui / Ce Matin / Ce Soir, par type d’opération ou collecteur, puis exportez en PDF, Excel ou CSV.',
      },
    ],
  },
  {
    id: 'backup-restore',
    ico: 'hardDrive',
    title: 'Sauvegarder (1-Clic / Quotidien) & Restaurer',
    summary: 'Protéger vos données chaque jour automatiquement ou en un clic, et restaurer une sauvegarde.',
    steps: [
      {
        screen: 'settings',
        selector: '#btnHeaderBackup',
        title: '1. Sauvegarde instantanée en 1 clic',
        body: 'À tout moment, cliquez sur « Sauvegarder » en haut de l’écran pour créer un instantané sécurisé dans le coffre local et exporter le fichier JSON.',
      },
      {
        screen: 'settings',
        selector: '#backupScheduleCard',
        title: '2. Programmer la sauvegarde automatique quotidienne',
        body: 'Activez la sauvegarde quotidienne et choisissez l’heure souhaitée (ex: 18:00). L’application sauvegarde automatiquement une fois par jour sans interrompre votre travail.',
      },
      {
        screen: 'settings',
        selector: '#backupHistoryTable',
        title: '3. Télécharger ou Restaurer une sauvegarde',
        body: 'L’historique conserve vos derniers instantanés : cliquez sur Télécharger pour archiver sur clé USB, ou Restaurer pour revenir à une date précise.',
      },
    ],
  },
];

let activeGuide: GuideDefinition | null = null;
let activeStepIdx = 0;
let activeHighlightEl: HTMLElement | null = null;
let keyHandler: ((e: KeyboardEvent) => void) | null = null;

function clearSpotlight(): void {
  if (activeHighlightEl) {
    activeHighlightEl.classList.remove('guide-spotlight');
    activeHighlightEl = null;
  }
  const box = document.getElementById('guideFloatingCard');
  if (box) box.remove();
}

export function stopGuide(): void {
  activeGuide = null;
  activeStepIdx = 0;
  clearSpotlight();
  if (keyHandler) {
    window.removeEventListener('keydown', keyHandler);
    keyHandler = null;
  }
}

function renderActiveStep(): void {
  clearSpotlight();
  if (!activeGuide) return;
  const step = activeGuide.steps[activeStepIdx];
  if (!step) {
    stopGuide();
    return;
  }

  // Navigate to the target screen if needed
  let navigated = false;
  if (step.screen === 'producers') state.profileProducerId = null;
  if (step.screen === 'collectors') state.profileCollectorId = null;
  if (step.screen === 'clients') state.profileClientId = null;
  if (step.screen === 'collecte' && step.entryMode && state.entryMode !== step.entryMode) {
    state.entryMode = step.entryMode;
    navigated = true;
  }
  if (state.screen !== step.screen || navigated) {
    navigate(step.screen);
  }

  // Wait one frame for DOM mount before spotlighting
  requestAnimationFrame(() => {
    if (!activeGuide) return;
    const target = step.selector ? (document.querySelector(step.selector) as HTMLElement | null) : null;
    if (target) {
      target.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'nearest' });
      target.classList.add('guide-spotlight');
      activeHighlightEl = target;
    }

    const total = activeGuide.steps.length;
    const isLast = activeStepIdx === total - 1;
    const card = document.createElement('div');
    card.id = 'guideFloatingCard';
    card.className = 'guide-floating-card';
    card.setAttribute('role', 'dialog');
    card.setAttribute('aria-label', activeGuide.title);
    card.innerHTML = `
      <div class="guide-fc-head">
        <span class="badge badge-teal">${icon('bookOpen', 12)} Étape ${activeStepIdx + 1} / ${total}</span>
        <button type="button" class="btn btn-ghost btn-xs" id="guideCloseBtn" aria-label="Fermer le guide">${icon('x', 14)}</button>
      </div>
      <div class="guide-fc-title">${esc(step.title)}</div>
      <p class="guide-fc-body">${esc(step.body)}</p>
      <div class="guide-fc-foot">
        <button type="button" class="btn btn-ghost btn-sm" id="guidePrevBtn" ${activeStepIdx === 0 ? 'disabled' : ''}>
          ${icon('chevronLeft', 14)} Précédent
        </button>
        <button type="button" class="btn btn-primary btn-sm" id="guideNextBtn">
          ${isLast ? `${icon('check', 14)} Terminer` : `Suivant ${icon('chevronRight', 14)}`}
        </button>
      </div>
    `;
    document.body.appendChild(card);

    (card.querySelector('#guideCloseBtn') as HTMLElement).onclick = stopGuide;
    (card.querySelector('#guidePrevBtn') as HTMLElement).onclick = () => {
      if (activeStepIdx > 0) {
        activeStepIdx--;
        renderActiveStep();
      }
    };
    (card.querySelector('#guideNextBtn') as HTMLElement).onclick = () => {
      if (isLast) stopGuide();
      else {
        activeStepIdx++;
        renderActiveStep();
      }
    };
  });
}

export function startGuide(guideId: string): void {
  const found = GUIDES.find(g => g.id === guideId);
  if (!found) return;
  stopGuide();
  activeGuide = found;
  activeStepIdx = 0;

  keyHandler = (e: KeyboardEvent) => {
    if (e.key === 'Escape') stopGuide();
  };
  window.addEventListener('keydown', keyHandler);
  renderActiveStep();
}

export function openGuidesMenuModal(): void {
  const { overlay, close } = openModal(`
    <div class="modal-header">
      <span>${icon('bookOpen', 16)} Guides Étape par Étape</span>
      <button type="button" class="btn btn-ghost btn-sm" data-close-modal aria-label="Fermer">${icon('x', 15)}</button>
    </div>
    <div class="modal-body">
      <p style="margin:0 0 14px;color:var(--text-muted);font-size:13px">
        Choisissez une tâche courante : le guide vous accompagne directement sur l’écran concerné, étape par étape.
      </p>
      <div class="guides-list" id="guidesMenuList">
        ${GUIDES.map(g => `
          <div class="guide-menu-item">
            <div class="guide-menu-ico">${icon(g.ico, 18)}</div>
            <div class="guide-menu-info">
              <div class="guide-menu-title">${esc(g.title)}</div>
              <div class="guide-menu-sub">${esc(g.summary)}</div>
            </div>
            <button type="button" class="btn btn-secondary btn-sm" data-start-guide="${g.id}">
              Démarrer (${g.steps.length}) ${icon('arrowRight', 13)}
            </button>
          </div>
        `).join('')}
      </div>
    </div>
    <div class="modal-footer">
      <button type="button" class="btn btn-ghost" data-close-modal>Fermer</button>
    </div>
  `, 'lg');

  overlay.querySelectorAll('[data-start-guide]').forEach(btn => {
    (btn as HTMLElement).onclick = () => {
      const id = (btn as HTMLElement).dataset.startGuide || '';
      close();
      startGuide(id);
    };
  });
}
