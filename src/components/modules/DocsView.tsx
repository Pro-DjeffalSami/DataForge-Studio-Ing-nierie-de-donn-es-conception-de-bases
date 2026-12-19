import React, { useEffect, useState } from 'react';
import { BookOpen, Download, FileText } from 'lucide-react';
import { triggerFileDownload } from '../../lib/utils';
import type { DocumentationEntry } from '../../types/studio';
import { HowItWorksGuide } from '../HowItWorksGuide';
import { Button, SectionTitle, Surface } from '../ui/primitives';

export function DocsView() {
  const [viewMode, setViewMode] = useState<'guide' | 'files'>('guide');
  const [entries, setEntries] = useState<DocumentationEntry[]>([]);
  const [selectedId, setSelectedId] = useState('README.md');
  const [content, setContent] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetch('/api/docs')
      .then((r) => r.json())
      .then((data: { docs?: DocumentationEntry[] }) => {
        if (data.docs) setEntries(data.docs);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    setLoading(true);
    fetch(`/api/docs/${encodeURIComponent(selectedId)}`)
      .then((r) => r.json())
      .then((data: { content?: string; error?: string }) => {
        setContent(data.content ?? data.error ?? 'Document indisponible.');
      })
      .catch(() => setContent('Impossible de charger ce document.'))
      .finally(() => setLoading(false));
  }, [selectedId]);

  return (
    <div className="space-y-6">
      <SectionTitle
        title="Guide & Documentation"
        description="Comprenez rapidement comment utiliser chaque outil de DataForge Studio ou consultez les documents techniques complets du dépôt."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
              <button
                type="button"
                onClick={() => setViewMode('guide')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                  viewMode === 'guide'
                    ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-white'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
                }`}
              >
                <BookOpen className="h-3.5 w-3.5" />
                Comment ça fonctionne
              </button>
              <button
                type="button"
                onClick={() => setViewMode('files')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                  viewMode === 'files'
                    ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-white'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
                }`}
              >
                <FileText className="h-3.5 w-3.5" />
                Fichiers GitHub
              </button>
            </div>

            {viewMode === 'files' && (
              <Button
                variant="secondary"
                size="sm"
                onClick={() => triggerFileDownload(content, selectedId, 'text/markdown;charset=utf-8')}
                disabled={!content || loading}
              >
                <Download className="h-4 w-4" />
                Télécharger {selectedId}
              </Button>
            )}
          </div>
        }
      />

      {viewMode === 'guide' ? (
        <HowItWorksGuide />
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          <Surface className="lg:col-span-4 divide-y divide-slate-100 dark:divide-slate-800">
            {entries.map((entry) => {
              const active = entry.id === selectedId;
              return (
                <button
                  key={entry.id}
                  type="button"
                  onClick={() => setSelectedId(entry.id)}
                  className={`w-full text-left px-4 py-3 transition-colors cursor-pointer ${
                    active ? 'bg-blue-50/70 dark:bg-blue-950/30' : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                  }`}
                >
                  <p className="inline-flex items-center gap-2 font-mono text-xs font-semibold text-slate-900 dark:text-slate-100">
                    <FileText className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                    {entry.filename}
                  </p>
                  <p className="mt-1 pl-5 text-xs text-slate-500 dark:text-slate-400">{entry.summary}</p>
                </button>
              );
            })}
          </Surface>

          <Surface className="lg:col-span-8 p-6">
            {loading ? (
              <p className="text-sm text-slate-500">Chargement de la documentation…</p>
            ) : (
              <pre className="whitespace-pre-wrap font-mono text-xs leading-relaxed text-slate-800 dark:text-slate-200 max-h-[640px] overflow-y-auto">
                {content}
              </pre>
            )}
          </Surface>
        </div>
      )}
    </div>
  );
}
