import React, { useState } from 'react';
import {
  ArrowRight,
  BookOpen,
  CheckCircle2,
  Database,
  Download,
  KeyRound,
  Layers,
  Sparkles,
  TerminalSquare,
} from 'lucide-react';
import type { StudioModuleId } from '../types/studio';
import { Button, Surface } from './ui/primitives';

interface GuideTopic {
  id: string;
  step: string;
  title: string;
  shortTitle: string;
  icon: React.ComponentType<{ className?: string }>;
  summary: string;
  steps: Array<{ heading: string; detail: string }>;
  exampleLabel: string;
  exampleLines: Array<{ tag: string; text: string }>;
  tip: string;
  ctaLabel: string;
  targetModule: StudioModuleId;
}

const GUIDE_TOPICS: GuideTopic[] = [
  {
    id: 'quickstart',
    step: '01',
    title: 'Démarrer en 2 minutes',
    shortTitle: 'Démarrage',
    icon: Layers,
    summary:
      'DataForge Studio regroupe toute la chaîne de conception et de qualité de données dans un seul espace. Vous pouvez explorer librement en mode démo ou vous connecter pour obtenir votre base PostgreSQL isolée.',
    steps: [
      {
        heading: 'Choisissez ou créez un projet',
        detail:
          'Dans le menu latéral du studio, sélectionnez le projet de démonstration « Commerce Analytics » ou créez le vôtre avec le bouton « + Nouveau ».',
      },
      {
        heading: 'Partez d’un modèle 3NF propre',
        detail:
          'Dans le Concepteur ERD, ouvrez la liste « Modèles de départ » pour charger instantanément un schéma E-commerce, SaaS Multi-tenant ou Réservation & Facturation noté A.',
      },
      {
        heading: 'Vérifiez le score de santé en direct',
        detail:
          'Chaque modification met à jour la note sur 100. Cliquez sur « Corriger tout » pour ajouter automatiquement les index manquants, clés primaires ou horodatages.',
      },
    ],
    exampleLabel: 'Parcours recommandé',
    exampleLines: [
      { tag: '1. ERD', text: 'Concevoir les tables, colonnes, index et relations' },
      { tag: '2. AUDIT', text: 'Corriger les avertissements pour atteindre la note A' },
      { tag: '3. SQL', text: 'Déployer dans PostgreSQL réel et tester vos requêtes' },
      { tag: '4. QUALITÉ', text: 'Profiler et nettoyer vos jeux CSV / JSON avant export' },
    ],
    tip: 'Vous pouvez exporter et réimporter votre schéma à tout moment en JSON, Prisma, Drizzle ou SQL DDL sans perdre votre travail.',
    ctaLabel: 'Ouvrir le Concepteur ERD',
    targetModule: 'designer',
  },
  {
    id: 'erd',
    step: '02',
    title: 'Concevoir un schéma ERD propre et optimisé',
    shortTitle: 'Concevoir ERD',
    icon: CheckCircle2,
    summary:
      'Le canevas interactif vous permet de bâtir une base de données logique et maintenable à la main, avec des contrôles conçus pour éviter les erreurs classiques dès la conception.',
    steps: [
      {
        heading: 'Déplacez et organisez sans friction',
        detail:
          'Glissez librement n’importe quelle table pour organiser votre vue. Utilisez le bouton « Réorganiser » pour aligner automatiquement les tables parentes à gauche et les tables dépendantes à droite.',
      },
      {
        heading: 'Créez des relations en un geste',
        detail:
          'Tirez un trait entre deux points bleus situés sur les bords des tables (ou passez par l’onglet « Relations » à droite) : la colonne de clé étrangère est créée et typée automatiquement.',
      },
      {
        heading: 'Éditez chaque colonne en détail',
        detail:
          'Dans l’onglet « Colonnes », renommez une table, estimez son volume de lignes, modifiez les types et dépliez le chevron d’une colonne pour régler PK, FK, Nullable, Unique, Auto-Inc et valeur par défaut.',
      },
    ],
    exampleLabel: 'Règles d’or d’une bonne base relationnelle',
    exampleLines: [
      { tag: '1 table', text: '= 1 concept métier précis (ex : customers, orders, products)' },
      { tag: 'Montants', text: 'Toujours utiliser decimal plutôt que float (évite les erreurs d’arrondi)' },
      { tag: 'Nommage', text: 'Privilégier snake_case en minuscules (ex : created_at, customer_id)' },
      { tag: 'Annulation', text: 'Utilisez les flèches Annuler / Rétablir (Undo / Redo) sans crainte' },
    ],
    tip: 'Ouvrez l’onglet « Guide & Explications » sous le canevas pour lire une traduction en français simple de toutes vos tables, clés et règles de suppression.',
    ctaLabel: 'Tester l’éditeur ERD',
    targetModule: 'designer',
  },
  {
    id: 'keys',
    step: '03',
    title: 'Comprendre clés, cardinalités, ON DELETE et index',
    shortTitle: 'Clés & Index',
    icon: KeyRound,
    summary:
      'Une base bien modélisée repose sur des identifiants fiables, des liaisons cohérentes et des index adaptés à vos requêtes fréquentes.',
    steps: [
      {
        heading: 'Distinction entre PK, FK, UQ et IDX',
        detail:
          'PK (clé primaire) identifie chaque ligne de façon unique. FK (clé étrangère) relie une ligne à une autre table. UQ interdit les doublons (ex : email). IDX accélère fortement les recherches et jointures.',
      },
      {
        heading: 'Choisir la bonne cardinalité',
        detail:
          '1:1 pour un lien exclusif (organisation ↔ abonnement), 1:N pour un parent et plusieurs enfants (client → commandes), N:N via une table de liaison (commandes ↔ produits avec order_items).',
      },
      {
        heading: 'Régler le comportement ON DELETE',
        detail:
          'RESTRICT empêche de supprimer un parent encore utilisé (recommandé pour la facturation). CASCADE supprime automatiquement les enfants dépendants. SET NULL conserve l’historique en détachant la référence.',
      },
    ],
    exampleLabel: 'Quel index choisir dans l’onglet Index ?',
    exampleLines: [
      { tag: 'btree', text: 'Standard : parfait pour les clés étrangères, dates, tri et plages (>, <, =)' },
      { tag: 'hash', text: 'Égalité stricte uniquement (=), compact pour des identifiants très répétés' },
      { tag: 'gin', text: 'Idéal pour les colonnes JSON, tableaux ou recherches plein texte' },
      { tag: 'Composé', text: 'Sélectionnez plusieurs colonnes (ex : customer_id + created_at)' },
    ],
    tip: 'PostgreSQL n’indexe pas automatiquement les clés étrangères : c’est pourquoi l’audit vous le signale immédiatement afin d’éviter les balayages lents.',
    ctaLabel: 'Gérer mes index ERD',
    targetModule: 'designer',
  },
  {
    id: 'postgres',
    step: '04',
    title: 'Déployer et requêter PostgreSQL réel',
    shortTitle: 'PostgreSQL',
    icon: Database,
    summary:
      'Contrairement à une simple maquette, DataForge Studio se connecte à une vraie base PostgreSQL (Cloud SQL) pour exécuter vos schémas et analyser vos vraies requêtes SQL.',
    steps: [
      {
        heading: 'Votre espace isolé sécurisé',
        detail:
          'Après connexion Google, un schéma personnel df_ws_* vous est attribué. Vos tables et essais restent totalement séparés des autres utilisateurs.',
      },
      {
        heading: 'Lecture seule par défaut',
        detail:
          'Le Studio SQL démarre en mode lecture seule pour exécuter SELECT, JOIN, GROUP BY ou CTE sans risque. Activez explicitement l’interrupteur d’écriture / DDL pour lancer INSERT, UPDATE, DELETE ou CREATE TABLE.',
      },
      {
        heading: 'Analyser vos plans EXPLAIN (FORMAT JSON)',
        detail:
          'Dans l’onglet « Plan d’exécution », observez si PostgreSQL lit toute la table (Seq Scan) ou exploite directement un index (Index Scan) ainsi que le coût réel estimé.',
      },
    ],
    exampleLabel: 'Exemple de workflow SQL réel',
    exampleLines: [
      { tag: '1. Déployer', text: 'Cliquez « Déployer PostgreSQL » depuis le Concepteur ERD' },
      { tag: '2. Explorer', text: 'Inspectez colonnes, contraintes et lignes dans l’Explorateur DB' },
      { tag: '3. Charger', text: 'Utilisez les données d’exemple E-commerce en un clic si besoin' },
      { tag: '4. Mesurer', text: 'Comparez le plan EXPLAIN avant et après ajout d’un index' },
    ],
    tip: 'Les opérations destructrices (DROP, TRUNCATE ou DELETE sans WHERE) déclenchent systématiquement une confirmation explicite.',
    ctaLabel: 'Ouvrir le Studio SQL',
    targetModule: 'sql',
  },
  {
    id: 'quality',
    step: '05',
    title: 'Profiler, nettoyer et exporter vos données',
    shortTitle: 'Qualité & Export',
    icon: Sparkles,
    summary:
      'Une bonne architecture doit s’accompagner de données propres. Importez vos fichiers CSV ou JSON (ou une table PostgreSQL) pour détecter, corriger et documenter chaque anomalie.',
    steps: [
      {
        heading: 'Profilage statistique automatique',
        detail:
          'Le module calcule le taux de complétude, les valeurs nulles, les doublons exacts, les formats invalides (emails, dates), les valeurs aberrantes (méthode IQR) et les corrélations de Pearson.',
      },
      {
        heading: 'Nettoyage réversible avec diff avant / après',
        detail:
          'Avant d’appliquer une correction (déduplication, trim d’espaces, standardisation des dates, normalisation Min-Max / Z-score), visualisez exactement quelles cellules changent puis annulez si besoin.',
      },
      {
        heading: 'Export prêt pour la production',
        detail:
          'Téléchargez vos schémas Prisma, Drizzle ORM, SQL DDL (PostgreSQL, MySQL, MariaDB, SQLite, SQL Server) et documentation Markdown, ou poussez votre code vers votre dépôt GitHub.',
      },
    ],
    exampleLabel: 'Formats disponibles',
    exampleLines: [
      { tag: 'ORM', text: 'Prisma (schema.prisma avec @@id composées) et Drizzle ORM (schema.ts)' },
      { tag: 'SQL DDL', text: 'PostgreSQL, MySQL, MariaDB, SQLite et SQL Server' },
      { tag: 'Données', text: 'Import et export CSV / JSON propres et traçables' },
      { tag: 'Docs', text: 'Documentation Markdown DATA_MODEL.md prête pour GitHub' },
    ],
    tip: 'La normalisation (1NF → BCNF) repère automatiquement les listes JSON, dépendances partielles ou transitives et propose une décomposition propre.',
    ctaLabel: 'Ouvrir le profilage',
    targetModule: 'profiling',
  },
];

const QUICK_GLOSSARY = [
  {
    term: 'PK · Clé primaire',
    def: 'Colonne (ou couple de colonnes) qui identifie chaque ligne de manière unique et non nulle.',
  },
  {
    term: 'FK · Clé étrangère',
    def: 'Référence vers la clé primaire d’une autre table afin de garantir la cohérence des liens.',
  },
  {
    term: '3NF · 3e forme normale',
    def: 'Organisation qui élimine la redondance et les anomalies lors des insertions, mises à jour ou suppressions.',
  },
  {
    term: 'Index B-Tree',
    def: 'Structure triée permettant à PostgreSQL de retrouver une ligne instantanément sans lire toute la table.',
  },
  {
    term: 'EXPLAIN JSON',
    def: 'Plan d’exécution réel généré par PostgreSQL indiquant le coût estimé et la stratégie de lecture choisie.',
  },
  {
    term: 'Isolation df_ws_*',
    def: 'Schéma PostgreSQL privé attribué à chaque utilisateur connecté pour expérimenter sans risque.',
  },
];

export function HowItWorksGuide({
  onOpenModule,
  showGlossary = true,
}: {
  onOpenModule?: (module: StudioModuleId) => void;
  showGlossary?: boolean;
}) {
  const [activeId, setActiveId] = useState<string>(GUIDE_TOPICS[0].id);
  const current = GUIDE_TOPICS.find((t) => t.id === activeId) ?? GUIDE_TOPICS[0];
  const Icon = current.icon;

  return (
    <div className="space-y-8">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Left topic rail */}
        <Surface className="lg:col-span-4 p-2 flex lg:flex-col gap-1 overflow-x-auto lg:overflow-visible">
          {GUIDE_TOPICS.map((topic) => {
            const TopicIcon = topic.icon;
            const active = topic.id === activeId;
            return (
              <button
                key={topic.id}
                type="button"
                onClick={() => setActiveId(topic.id)}
                className={`flex items-center gap-3 text-left rounded-md px-3.5 py-3 transition-colors cursor-pointer whitespace-nowrap lg:whitespace-normal shrink-0 lg:shrink ${
                  active
                    ? 'bg-slate-900 text-white dark:bg-blue-600 dark:text-white'
                    : 'text-slate-700 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800/70'
                }`}
              >
                <span
                  className={`font-mono text-[11px] font-semibold shrink-0 ${
                    active ? 'text-blue-300 dark:text-blue-100' : 'text-blue-700 dark:text-blue-400'
                  }`}
                >
                  {topic.step}
                </span>
                <TopicIcon className={`h-4 w-4 shrink-0 ${active ? 'text-white' : 'text-slate-400'}`} />
                <span className="text-sm font-medium">{topic.shortTitle}</span>
              </button>
            );
          })}
        </Surface>

        {/* Right explanation panel */}
        <Surface className="lg:col-span-8 p-6 sm:p-8 space-y-6">
          <div className="space-y-2">
            <div className="inline-flex items-center gap-2 text-xs font-mono font-semibold text-blue-700 dark:text-blue-400">
              <Icon className="h-4 w-4" />
              Étape {current.step}
            </div>
            <h3 className="font-display text-xl sm:text-2xl font-bold text-slate-900 dark:text-white">
              {current.title}
            </h3>
            <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed max-w-[68ch]">
              {current.summary}
            </p>
          </div>

          {/* 3 concrete sub-steps */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-1">
            {current.steps.map((s, idx) => (
              <div
                key={s.heading}
                className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 p-4 space-y-1.5"
              >
                <p className="font-mono text-[11px] font-semibold text-slate-400 dark:text-slate-500">
                  {current.step}.{idx + 1}
                </p>
                <h4 className="text-sm font-semibold text-slate-900 dark:text-white leading-snug">
                  {s.heading}
                </h4>
                <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                  {s.detail}
                </p>
              </div>
            ))}
          </div>

          {/* Concrete quick reference box */}
          <div className="rounded-lg bg-slate-950 text-slate-100 p-4 sm:p-5 space-y-2.5">
            <p className="text-[11px] font-mono uppercase tracking-wider text-blue-400 flex items-center gap-2">
              <TerminalSquare className="h-3.5 w-3.5" />
              {current.exampleLabel}
            </p>
            <div className="divide-y divide-slate-800/80 text-xs font-mono">
              {current.exampleLines.map((line) => (
                <div key={line.tag} className="py-2 flex flex-col sm:flex-row sm:items-baseline gap-1 sm:gap-4">
                  <span className="text-blue-300 font-semibold w-28 shrink-0">{line.tag}</span>
                  <span className="text-slate-200 font-sans leading-relaxed">{line.text}</span>
                </div>
              ))}
            </div>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pt-2 border-t border-slate-100 dark:border-slate-800">
            <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed max-w-[58ch] flex items-start gap-2">
              <BookOpen className="h-4 w-4 text-blue-600 dark:text-blue-400 shrink-0 mt-0.5" />
              <span>
                <strong className="text-slate-900 dark:text-slate-200">Astuce :</strong> {current.tip}
              </span>
            </p>

            {onOpenModule && (
              <Button
                variant="primary"
                size="sm"
                onClick={() => onOpenModule(current.targetModule)}
                className="shrink-0"
              >
                {current.ctaLabel}
                <ArrowRight className="h-3.5 w-3.5" />
              </Button>
            )}
          </div>
        </Surface>
      </div>

      {/* Express glossary */}
      {showGlossary && (
        <div className="space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h3 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
              Glossaire express des notions clés
            </h3>
            <span className="text-xs text-slate-500 dark:text-slate-400 inline-flex items-center gap-1.5">
              <Download className="h-3.5 w-3.5" />
              Exports complets disponibles dans chaque module
            </span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-px border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden bg-slate-200 dark:bg-slate-800">
            {QUICK_GLOSSARY.map((item) => (
              <div
                key={item.term}
                className="p-5 space-y-1.5 bg-white dark:bg-slate-900"
              >
                <p className="font-mono text-xs font-semibold text-blue-700 dark:text-blue-400">
                  {item.term}
                </p>
                <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                  {item.def}
                </p>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
