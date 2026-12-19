import React, { useMemo, useState } from 'react';
import {
  ArrowRight,
  Check,
  Copy,
  Database,
  ExternalLink,
  GitBranch,
  Layers,
  Moon,
  ShieldCheck,
  Sparkles,
  Sun,
  TerminalSquare,
  X,
} from 'lucide-react';
import type { StudioModuleId } from '../types/studio';
import { HowItWorksGuide } from './HowItWorksGuide';
import { Button, Input, Surface } from './ui/primitives';

const HERO_IMAGE_SRC = '/src/assets/images/hero_dataforge_hightech_1797691170432.jpg';
const CREATOR_PHOTO_SRC = '/assets/aistudio/Portrait_professionnel_en_tenue_noire_f0be4677.png';
const GITHUB_STORAGE_KEY = 'dataforge_github_repo_url';

function validateGithubUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return null;
    if (parsed.hostname !== 'github.com' && parsed.hostname !== 'www.github.com') return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

const WORKFLOW_STEPS: Array<{
  num: string;
  title: string;
  description: string;
  outcome: string;
  target: StudioModuleId;
}> = [
  {
    num: '01.',
    title: 'Concevez et auditez votre schéma ERD',
    description:
      'Créez vos tables, éditez chaque colonne en direct, configurez vos index composites et reliez vos tables par glisser-déposer. Le coach d’architecture note votre modèle sur 100 et corrige les oublis en un clic.',
    outcome: 'Score A, modèles 3NF et export Prisma, Drizzle, SQL DDL',
    target: 'designer',
  },
  {
    num: '02.',
    title: 'Déployez et requêtez PostgreSQL réel',
    description:
      'Poussez votre schéma ERD dans un espace PostgreSQL isolé (Cloud SQL) puis exécutez de vraies requêtes SQL avec plan EXPLAIN JSON et mode lecture seule par défaut.',
    outcome: 'Tester SELECT, JOIN, CTE, INSERT et DDL en direct',
    target: 'sql',
  },
  {
    num: '03.',
    title: 'Explorez et inspectez les données',
    description:
      'Parcourez les métadonnées réelles, clés primaires/étrangères, index et lignes de vos tables PostgreSQL, puis envoyez n’importe quelle table en profilage.',
    outcome: 'Aperçu réel et passage direct au Studio SQL',
    target: 'explorer',
  },
  {
    num: '04.',
    title: 'Profilez, nettoyez et normalisez',
    description:
      'Repérez doublons, valeurs nulles, formats hétérogènes et valeurs aberrantes (IQR). Corrigez avec aperçu avant/après, annulation et normalisation 1NF à BCNF.',
    outcome: 'Exports CSV, JSON et SQL prêts à l’emploi',
    target: 'profiling',
  },
];

const BEFORE_ITEMS = [
  'Diagrammes figés dans un outil, code SQL et ORM maintenus séparément à la main',
  'Oublis silencieux : clés étrangères non indexées, montants en float, PK manquantes',
  'Aucun moyen de tester le schéma sur une vraie base PostgreSQL avant la mise en prod',
  'Nettoyage de données brutes risqué sans historique, sans diff ni possibilité d’annuler',
];

const AFTER_ITEMS = [
  'Un schéma ERD vivant générant instantanément Prisma, Drizzle, SQL DDL et explications claires',
  'Audit d’architecture continu avec score sur 100, impact expliqué et corrections en 1 clic',
  'Déploiement immédiat dans PostgreSQL isolé (df_ws_*) avec requêtes live et EXPLAIN JSON',
  'Profilage statistique complet, aperçu avant/après, Undo/Redo et pipelines traçables',
];

export function ShowcaseLandingView({
  darkMode,
  onToggleDarkMode,
  onEnterStudio,
}: {
  darkMode: boolean;
  onToggleDarkMode: () => void;
  onEnterStudio: (module?: StudioModuleId) => void;
}) {
  const [heroImgFailed, setHeroImgFailed] = useState(false);
  const [creatorImgFailed, setCreatorImgFailed] = useState(false);
  const [githubInput, setGithubInput] = useState<string>(() => {
    try {
      return window.localStorage.getItem(GITHUB_STORAGE_KEY) ?? '';
    } catch {
      return '';
    }
  });
  const [savedGithubUrl, setSavedGithubUrl] = useState<string>(() => {
    try {
      const stored = window.localStorage.getItem(GITHUB_STORAGE_KEY) ?? '';
      return validateGithubUrl(stored) ?? '';
    } catch {
      return '';
    }
  });
  const [githubError, setGithubError] = useState<string | null>(null);
  const [githubSavedNotice, setGithubSavedNotice] = useState(false);
  const [copiedGit, setCopiedGit] = useState(false);

  const gitCommands = useMemo(() => {
    const remote = savedGithubUrl || 'https://github.com/<votre-compte>/dataforge-studio.git';
    const remoteUrl = remote.endsWith('.git') ? remote : `${remote.replace(/\/$/, '')}.git`;
    return `git init\ngit add .\ngit commit -m "Initial commit: DataForge Studio"\ngit branch -M main\ngit remote add origin ${remoteUrl}\ngit push -u origin main`;
  }, [savedGithubUrl]);

  const handleSaveGithub = (e: React.FormEvent) => {
    e.preventDefault();
    setGithubSavedNotice(false);
    const trimmed = githubInput.trim();
    if (!trimmed) {
      setSavedGithubUrl('');
      setGithubError(null);
      try {
        window.localStorage.removeItem(GITHUB_STORAGE_KEY);
      } catch {
        // Ignore storage restriction
      }
      setGithubSavedNotice(true);
      return;
    }
    const valid = validateGithubUrl(trimmed);
    if (!valid) {
      setGithubError('Veuillez saisir une URL HTTPS valide sur github.com (ex : https://github.com/djeffal-sami/dataforge-studio).');
      return;
    }
    setGithubError(null);
    setSavedGithubUrl(valid);
    try {
      window.localStorage.setItem(GITHUB_STORAGE_KEY, valid);
    } catch {
      // Ignore storage restriction
    }
    setGithubSavedNotice(true);
  };

  const handleCopyGit = async () => {
    await navigator.clipboard.writeText(gitCommands);
    setCopiedGit(true);
    window.setTimeout(() => setCopiedGit(false), 1800);
  };

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      {/* Strict 3-zone top bar harmonized with the dark obsidian high-tech hero */}
      <header className="sticky top-0 z-30 h-16 bg-slate-950/92 backdrop-blur border-b border-slate-800/80 text-white">
        <div className="max-w-[1280px] mx-auto h-full px-5 sm:px-8 flex items-center justify-between gap-8">
          <a
            href="#top"
            className="font-display text-lg font-bold tracking-tight text-white whitespace-nowrap shrink-0"
          >
            DataForge Studio
          </a>

          <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-slate-300">
            <a href="#evolution" className="hover:text-white transition-colors whitespace-nowrap shrink-0">
              Évolution
            </a>
            <a href="#guide" className="hover:text-white transition-colors whitespace-nowrap shrink-0">
              Guide
            </a>
            <a href="#github" className="hover:text-white transition-colors whitespace-nowrap shrink-0">
              GitHub
            </a>
            <a href="#creator" className="hover:text-white transition-colors whitespace-nowrap shrink-0">
              Créateur
            </a>
          </nav>

          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={onToggleDarkMode}
              aria-label={darkMode ? 'Passer en mode clair' : 'Passer en mode sombre'}
              className="p-2 rounded-md text-slate-300 hover:bg-slate-800 hover:text-white cursor-pointer"
            >
              {darkMode ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
            <Button
              variant="primary"
              size="sm"
              onClick={() => onEnterStudio('dashboard')}
              className="bg-blue-600 hover:bg-blue-500 border-blue-500/40"
            >
              Ouvrir le studio
            </Button>
          </div>
        </div>
      </header>

      {/* Full-bleed Obsidian High-Tech Hero Band */}
      <div
        id="top"
        className="relative overflow-hidden bg-slate-950 text-white border-b border-slate-800"
      >
        {/* Restrained precision architectural grid + subtle cobalt radiance */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 opacity-[0.14] bg-[linear-gradient(to_right,#334155_1px,transparent_1px),linear-gradient(to_bottom,#334155_1px,transparent_1px)] bg-[size:48px_48px]"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-24 right-1/4 h-[420px] w-[520px] rounded-full bg-blue-600/20 blur-[120px]"
        />

        <div className="relative max-w-[1280px] mx-auto px-5 sm:px-8 pt-12 pb-14 lg:pt-16 lg:pb-20">
          <section className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-center">
            <div className="lg:col-span-6 space-y-6">
              <p className="text-xs font-medium tracking-wide text-blue-400">
                Ingénierie de données &amp; architecture PostgreSQL
                <span aria-hidden="true" className="mx-2 text-slate-600">·</span>
                <span className="text-slate-300">Développé par Djeffal Sami</span>
              </p>

              <h1 className="font-display font-bold tracking-tight text-white leading-[1.06] text-[clamp(2.25rem,4.1vw,3.55rem)] [text-wrap:balance]">
                L’atelier de bases de données qui relie conception, SQL réel et qualité.
              </h1>

              <p className="text-base text-slate-300 leading-relaxed max-w-[56ch]">
                Passez des schémas statiques à une architecture vivante : modélisez vos tables et index avec audit automatique sur 100, déployez sur PostgreSQL Cloud SQL, inspectez vos plans <code className="font-mono text-sm text-blue-300">EXPLAIN</code> et générez Prisma, Drizzle ou SQL DDL sans friction.
              </p>

              <div className="flex flex-wrap items-center gap-4 pt-1">
                <Button
                  variant="primary"
                  onClick={() => onEnterStudio('designer')}
                  className="bg-blue-600 hover:bg-blue-500 text-white px-5 py-2.5 text-sm shadow-lg shadow-blue-950/50"
                >
                  Ouvrir le Concepteur ERD
                  <ArrowRight className="h-4 w-4" />
                </Button>
                <a
                  href="#evolution"
                  className="text-sm font-medium text-slate-300 hover:text-white transition-colors underline underline-offset-4 decoration-slate-600 hover:decoration-blue-400"
                >
                  Voir l’évolution avant / après
                </a>
              </div>
            </div>

            <div className="lg:col-span-6">
              <div className="relative aspect-[16/10] w-full rounded-xl overflow-hidden border border-slate-700/80 bg-slate-900 shadow-2xl shadow-blue-950/40 ring-1 ring-blue-500/20">
                {!heroImgFailed ? (
                  <img
                    src={HERO_IMAGE_SRC}
                    alt="Moteur d’architecture relationnelle DataForge Studio sur fond obsidienne avec liaisons optiques bleues"
                    loading="eager"
                    fetchPriority="high"
                    decoding="async"
                    referrerPolicy="no-referrer"
                    onError={() => setHeroImgFailed(true)}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="w-full h-full flex flex-col items-center justify-center p-10 bg-gradient-to-br from-slate-900 via-slate-950 to-blue-950 text-center space-y-3">
                    <Layers className="h-10 w-10 text-blue-400" />
                    <p className="font-display text-lg font-semibold text-white">
                      DataForge Studio
                    </p>
                    <p className="text-xs text-slate-400 max-w-xs">
                      Schéma ERD audité, PostgreSQL réel, profilage qualité et export multi-ORM.
                    </p>
                  </div>
                )}
              </div>
            </div>
          </section>

          {/* 4-column high-contrast proof strip directly below hero split */}
          <section className="mt-12 grid grid-cols-2 lg:grid-cols-4 border border-slate-800 divide-y lg:divide-y-0 lg:divide-x divide-slate-800 bg-slate-900/75 rounded-lg overflow-hidden">
            {[
              { value: '12 modules', label: 'De la modélisation ERD aux pipelines qualité' },
              { value: 'PostgreSQL réel', label: 'Requêtes live, DML/DDL & EXPLAIN JSON' },
              { value: 'Audit & auto-fix', label: 'Score sur 100, index FK et guide métier' },
              { value: 'Modèles 3NF prêts', label: 'E-commerce, SaaS multi-tenant et Facturation' },
            ].map((stat) => (
              <div key={stat.value} className="p-5 sm:p-6 space-y-1">
                <p className="font-display text-lg sm:text-xl font-bold text-white tabular-nums">
                  {stat.value}
                </p>
                <p className="text-xs text-slate-400 leading-relaxed">
                  {stat.label}
                </p>
              </div>
            ))}
          </section>
        </div>
      </div>

      <main className="max-w-[1280px] mx-auto px-5 sm:px-8">
        {/* Before / After Evolution section */}
        <section id="evolution" className="py-16 lg:py-20 space-y-10 scroll-mt-20">
          <div className="max-w-2xl space-y-3">
            <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-white [text-wrap:balance]">
              Une vraie évolution dans la façon de concevoir vos bases.
            </h2>
            <p className="text-sm sm:text-base text-slate-600 dark:text-slate-300 leading-relaxed">
              DataForge Studio remplace la dispersion entre diagrammes morts, scripts SQL isolés et fichiers non contrôlés par une chaîne technique cohérente et explicable.
            </p>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <Surface className="p-6 sm:p-7 space-y-4 bg-white dark:bg-slate-900">
              <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-100 dark:border-slate-800">
                <h3 className="font-display text-base font-semibold text-slate-700 dark:text-slate-300">
                  Approche classique fragmentée
                </h3>
                <span className="font-mono text-[11px] text-slate-500">Avant</span>
              </div>
              <ul className="space-y-3">
                {BEFORE_ITEMS.map((item) => (
                  <li key={item} className="flex items-start gap-2.5 text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                    <X className="h-4 w-4 text-slate-400 shrink-0 mt-0.5" />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </Surface>

            <div className="rounded-lg border border-blue-200 dark:border-blue-800/80 bg-white dark:bg-slate-900 p-6 sm:p-7 space-y-4 ring-1 ring-blue-500/10">
              <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-100 dark:border-slate-800">
                <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white inline-flex items-center gap-2">
                  <ShieldCheck className="h-4 w-4 text-blue-600 dark:text-blue-400" />
                  Avec DataForge Studio
                </h3>
                <span className="font-mono text-[11px] font-semibold text-blue-700 dark:text-blue-400">
                  Évolution
                </span>
              </div>
              <ul className="space-y-3">
                {AFTER_ITEMS.map((item) => (
                  <li key={item} className="flex items-start gap-2.5 text-sm text-slate-800 dark:text-slate-200 leading-relaxed">
                    <Check className="h-4 w-4 text-blue-600 dark:text-blue-400 shrink-0 mt-0.5" />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </section>

        {/* Interactive How It Works Guide */}
        <section id="guide" className="pb-16 lg:pb-20 space-y-8 scroll-mt-20">
          <div className="max-w-2xl space-y-3">
            <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-white [text-wrap:balance]">
              Comment ça fonctionne, étape par étape.
            </h2>
            <p className="text-sm sm:text-base text-slate-600 dark:text-slate-300 leading-relaxed">
              Un guide clair et concret pour maîtriser la conception ERD, les clés et index, PostgreSQL réel et la qualité de vos données dès la première utilisation.
            </p>
          </div>

          <HowItWorksGuide onOpenModule={(mod) => onEnterStudio(mod)} />
        </section>

        {/* Guided 4-step workflow */}
        <section id="workflow" className="pb-16 lg:pb-20 space-y-10 scroll-mt-20">
          <div className="max-w-2xl space-y-3">
            <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-white [text-wrap:balance]">
              Un parcours guidé pour passer de l’idée à une base fiable.
            </h2>
            <p className="text-sm sm:text-base text-slate-600 dark:text-slate-300 leading-relaxed">
              Chaque étape est directement testable dans l’application : cliquez sur un bloc pour ouvrir le module correspondant.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            {WORKFLOW_STEPS.map((step) => (
              <button
                key={step.num}
                type="button"
                onClick={() => onEnterStudio(step.target)}
                className="text-left group rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-3 hover:border-blue-500 dark:hover:border-blue-500 transition-colors cursor-pointer"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-xs font-semibold text-blue-700 dark:text-blue-400">
                    {step.num}
                  </span>
                  <ArrowRight className="h-4 w-4 text-slate-400 group-hover:text-blue-700 dark:group-hover:text-blue-400 transition-colors" />
                </div>
                <h3 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
                  {step.title}
                </h3>
                <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                  {step.description}
                </p>
                <p className="text-xs font-medium text-slate-500 dark:text-slate-400 pt-1">
                  Résultat : {step.outcome}
                </p>
              </button>
            ))}
          </div>
        </section>

        {/* Asymmetric bento capabilities */}
        <section id="capabilities" className="pb-16 lg:pb-20 space-y-8">
          <div className="max-w-2xl space-y-2">
            <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-white [text-wrap:balance]">
              Pensé comme un vrai poste d’ingénierie, pas une maquette.
            </h2>
            <p className="text-sm text-slate-600 dark:text-slate-300">
              Distinction transparente entre ce qui tourne nativement dans le studio et les modules prêts à être étendus.
            </p>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
            <Surface className="lg:col-span-2 p-6 sm:p-7 space-y-4 flex flex-col justify-between">
              <div className="space-y-3">
                <div className="inline-flex items-center gap-2 text-xs font-medium text-blue-700 dark:text-blue-400">
                  <Database className="h-4 w-4" />
                  Exécution PostgreSQL isolée
                </div>
                <h3 className="font-display text-xl font-semibold text-slate-900 dark:text-white">
                  Travaillez sur votre propre base PostgreSQL sans risque pour les autres données.
                </h3>
                <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                  Après connexion Google, chaque utilisateur obtient un schéma isolé (<code className="font-mono text-xs">df_ws_*</code>) protégé par des transactions en lecture seule par défaut, un délai d’exécution borné et la journalisation des écritures. Activez explicitement l’écriture / DDL pour créer vos tables et tester vos migrations.
                </p>
              </div>
              <div>
                <Button size="sm" variant="secondary" onClick={() => onEnterStudio('sql')}>
                  <TerminalSquare className="h-3.5 w-3.5" />
                  Ouvrir le Studio SQL
                </Button>
              </div>
            </Surface>

            <Surface className="p-6 sm:p-7 space-y-3 flex flex-col justify-between">
              <div className="space-y-3">
                <div className="inline-flex items-center gap-2 text-xs font-medium text-slate-600 dark:text-slate-300">
                  <GitBranch className="h-4 w-4" />
                  Modélisation &amp; Audit ERD
                </div>
                <h3 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
                  Édition complète, index &amp; score A–D
                </h3>
                <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                  Éditeur de colonnes en direct, gestion d’index composites, cardinalités <code className="font-mono text-xs">1:1 / 1:N / N:N</code>, politique <code className="font-mono text-xs">ON DELETE</code>, Undo/Redo, export JSON et génération Prisma / Drizzle / SQL DDL.
                </p>
              </div>
              <Button size="sm" variant="ghost" onClick={() => onEnterStudio('designer')} className="w-fit px-0">
                Tester l’éditeur ERD
                <ArrowRight className="h-3.5 w-3.5" />
              </Button>
            </Surface>

            <Surface className="p-6 sm:p-7 space-y-3 flex flex-col justify-between">
              <div className="space-y-3">
                <div className="inline-flex items-center gap-2 text-xs font-medium text-slate-600 dark:text-slate-300">
                  <Sparkles className="h-4 w-4" />
                  Qualité réversible
                </div>
                <h3 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
                  Aperçu avant / après &amp; annulation
                </h3>
                <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                  Détectez les doublons, espaces superflus, dates mixtes et valeurs aberrantes, prévisualisez chaque cellule modifiée, puis revenez en arrière en un clic.
                </p>
              </div>
              <Button size="sm" variant="ghost" onClick={() => onEnterStudio('cleaning')} className="w-fit px-0">
                Ouvrir le nettoyage
                <ArrowRight className="h-3.5 w-3.5" />
              </Button>
            </Surface>

            <Surface className="lg:col-span-2 p-6 sm:p-7 space-y-3">
              <h3 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
                Architecture extensible pour les équipes data
              </h3>
              <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                Le cœur web tourne nativement avec PostgreSQL, React Flow, CSV/JSON et une suite de tests automatisés. Le dépôt inclut également les fondations prêtes à brancher : connecteurs multi-moteurs (MySQL, MariaDB, SQLite, SQL Server, MongoDB), microservice Python FastAPI (<code className="font-mono text-xs">apps/analytics/</code> pour Pandas, Polars, DuckDB, XLSX et Parquet), configuration Docker Compose et intégration continue GitHub Actions.
              </p>
            </Surface>
          </div>
        </section>

        {/* GitHub Connection & Publish section */}
        <section id="github" className="pb-16 lg:pb-20 scroll-mt-20">
          <Surface className="p-6 sm:p-8 grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
            <div className="lg:col-span-6 space-y-4">
              <h2 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
                Connectez votre dépôt GitHub
              </h2>
              <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                Renseignez l’URL de votre dépôt GitHub pour l’associer à cette vitrine (lien direct dans le profil créateur et commandes Git pré-remplies). Le projet embarque déjà <code className="font-mono text-xs">.github/workflows/ci.yml</code> pour lancer automatiquement les vérifications TypeScript et les tests à chaque push.
              </p>

              <form onSubmit={handleSaveGithub} className="space-y-3 pt-1">
                <div>
                  <label htmlFor="github-repo-url" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    URL du dépôt GitHub
                  </label>
                  <div className="flex flex-col sm:flex-row gap-2">
                    <Input
                      id="github-repo-url"
                      value={githubInput}
                      onChange={(e) => setGithubInput(e.target.value)}
                      placeholder="https://github.com/djeffal-sami/dataforge-studio"
                      className="font-mono text-xs"
                    />
                    <Button type="submit" variant="primary" size="sm" className="shrink-0">
                      Enregistrer le lien
                    </Button>
                  </div>
                </div>

                {githubError && (
                  <p className="text-xs text-red-700 dark:text-red-400">{githubError}</p>
                )}

                {githubSavedNotice && !githubError && (
                  <p className="text-xs text-emerald-700 dark:text-emerald-400">
                    {savedGithubUrl
                      ? 'Dépôt GitHub enregistré localement pour cette vitrine.'
                      : 'Lien GitHub effacé.'}
                  </p>
                )}

                {savedGithubUrl && (
                  <a
                    href={savedGithubUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-700 hover:underline dark:text-blue-400"
                  >
                    Ouvrir {savedGithubUrl}
                    <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                )}
              </form>
            </div>

            <div className="lg:col-span-6 space-y-2.5">
              <div className="flex items-center justify-between">
                <p className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Commandes Git prêtes à copier
                </p>
                <Button size="sm" variant="secondary" onClick={() => void handleCopyGit()}>
                  {copiedGit ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                  {copiedGit ? 'Copié' : 'Copier'}
                </Button>
              </div>
              <pre className="rounded-lg bg-slate-950 text-slate-100 p-4 text-xs font-mono leading-relaxed overflow-x-auto">
                <code>{gitCommands}</code>
              </pre>
            </div>
          </Surface>
        </section>

        {/* Creator section: Djeffal Sami */}
        <section id="creator" className="pb-16 lg:pb-24 scroll-mt-20">
          <div className="border-t border-slate-200 dark:border-slate-800 pt-12 flex flex-col md:flex-row md:items-start gap-8 lg:gap-10">
            {!creatorImgFailed ? (
              <div className="w-36 h-44 sm:w-44 sm:h-52 rounded-2xl overflow-hidden border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 shadow-sm shrink-0">
                <img
                  src={CREATOR_PHOTO_SRC}
                  alt="Portrait professionnel de Djeffal Sami, ingénieur en génie logiciel"
                  loading="lazy"
                  decoding="async"
                  onError={() => setCreatorImgFailed(true)}
                  className="w-full h-full object-cover object-top"
                />
              </div>
            ) : (
              <div className="h-20 w-20 rounded-xl bg-slate-950 text-white dark:bg-blue-600 flex items-center justify-center font-display text-xl font-bold shrink-0">
                DS
              </div>
            )}

            <div className="space-y-4 max-w-2xl">
              <div className="space-y-1">
                <p className="text-xs font-medium text-blue-700 dark:text-blue-400">
                  Ingénieur en génie logiciel · 4 ans d’expérience
                </p>
                <h2 className="font-display text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white">
                  Djeffal Sami
                </h2>
              </div>

              <p className="text-sm sm:text-base text-slate-700 dark:text-slate-200 leading-relaxed">
                Je suis <strong>ingénieur en génie logiciel</strong> avec <strong>4 ans d’expérience</strong> dans le développement d’applications, de logiciels et d’applications web.
              </p>

              <p className="text-sm sm:text-base text-slate-600 dark:text-slate-300 leading-relaxed">
                J’ai conçu et développé <strong>DataForge Studio</strong> pour réunir dans un seul atelier tout ce dont un développeur, DBA ou ingénieur data a réellement besoin : modéliser des schémas propres et audités, tester sur PostgreSQL réel avec <code className="font-mono text-sm">EXPLAIN</code>, assainir des données brutes sans risque et accélérer la génération de code ORM.
              </p>

              <p className="text-xs text-slate-500 dark:text-slate-400">
                Stack principale : React 19 · TypeScript · Tailwind CSS · Express · PostgreSQL (Cloud SQL) · Drizzle ORM · React Flow · Recharts
              </p>

              <div className="flex flex-wrap items-center gap-3 pt-1">
                <Button variant="primary" size="sm" onClick={() => onEnterStudio('dashboard')}>
                  Explorer le studio
                  <ArrowRight className="h-3.5 w-3.5" />
                </Button>
                <Button variant="secondary" size="sm" onClick={() => onEnterStudio('docs')}>
                  Lire la documentation
                </Button>
                {savedGithubUrl && (
                  <a
                    href={savedGithubUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700 hover:text-blue-700 dark:text-slate-300 dark:hover:text-blue-400 px-2"
                  >
                    Voir sur GitHub
                    <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                )}
              </div>
            </div>
          </div>
        </section>
      </main>

      {/* Quiet footer */}
      <footer className="border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
        <div className="max-w-[1280px] mx-auto px-5 sm:px-8 py-6 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 text-xs text-slate-500 dark:text-slate-400">
          <p>
            <strong className="text-slate-900 dark:text-slate-200">DataForge Studio</strong>
            <span aria-hidden="true" className="mx-2">·</span>
            Développé par Djeffal Sami
          </p>
          <div className="flex flex-wrap items-center gap-5">
            <a href="#evolution" className="hover:text-slate-900 dark:hover:text-white transition-colors">
              Évolution
            </a>
            <a href="#guide" className="hover:text-slate-900 dark:hover:text-white transition-colors">
              Guide
            </a>
            <a href="#github" className="hover:text-slate-900 dark:hover:text-white transition-colors">
              GitHub
            </a>
            <button
              type="button"
              onClick={() => onEnterStudio('dashboard')}
              className="hover:text-slate-900 dark:hover:text-white transition-colors cursor-pointer"
            >
              Ouvrir le studio
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
}
