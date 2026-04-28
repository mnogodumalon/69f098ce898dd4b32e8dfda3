import { useDashboardData } from '@/hooks/useDashboardData';
import { enrichSchichtplan } from '@/lib/enrich';
import type { EnrichedSchichtplan } from '@/types/enriched';
import type { Schichtplan } from '@/types/app';
import { APP_IDS } from '@/types/app';
import { LivingAppsService, createRecordUrl } from '@/services/livingAppsService';
import { formatDate } from '@/lib/formatters';
import { useState, useMemo } from 'react';
import { Skeleton } from '@/components/ui/skeleton';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { StatCard } from '@/components/StatCard';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { SchichtplanDialog } from '@/components/dialogs/SchichtplanDialog';
import { AI_PHOTO_SCAN, AI_PHOTO_LOCATION } from '@/config/ai-features';
import {
  IconAlertCircle,
  IconTool,
  IconRefresh,
  IconCheck,
  IconChevronLeft,
  IconChevronRight,
  IconPlus,
  IconPencil,
  IconTrash,
  IconUsers,
  IconCalendar,
  IconClock,
  IconLayoutGrid,
} from '@tabler/icons-react';
import {
  startOfWeek,
  endOfWeek,
  addWeeks,
  subWeeks,
  eachDayOfInterval,
  format,
  isSameDay,
  isToday,
  parseISO,
} from 'date-fns';
import { de } from 'date-fns/locale';

const APPGROUP_ID = '69f098ce898dd4b32e8dfda3';
const REPAIR_ENDPOINT = '/claude/build/repair';

// Palette of colors for shift types
const SHIFT_COLORS = [
  'bg-indigo-100 text-indigo-800 border-indigo-200',
  'bg-violet-100 text-violet-800 border-violet-200',
  'bg-sky-100 text-sky-800 border-sky-200',
  'bg-emerald-100 text-emerald-800 border-emerald-200',
  'bg-amber-100 text-amber-800 border-amber-200',
  'bg-rose-100 text-rose-800 border-rose-200',
  'bg-teal-100 text-teal-800 border-teal-200',
  'bg-orange-100 text-orange-800 border-orange-200',
];

export default function DashboardOverview() {
  const {
    mitarbeiter,
    schichttypen,
    schichtplan,
    mitarbeiterMap,
    schichttypenMap,
    loading,
    error,
    fetchAll,
  } = useDashboardData();

  const enrichedSchichtplan = enrichSchichtplan(schichtplan, { mitarbeiterMap, schichttypenMap });

  const [currentWeekStart, setCurrentWeekStart] = useState<Date>(() =>
    startOfWeek(new Date(), { weekStartsOn: 1 })
  );
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editRecord, setEditRecord] = useState<EnrichedSchichtplan | null>(null);
  const [prefillDate, setPrefillDate] = useState<string | undefined>(undefined);
  const [prefillMitarbeiter, setPrefillMitarbeiter] = useState<string | undefined>(undefined);
  const [deleteTarget, setDeleteTarget] = useState<EnrichedSchichtplan | null>(null);

  const weekDays = useMemo(() => {
    const weekEnd = endOfWeek(currentWeekStart, { weekStartsOn: 1 });
    return eachDayOfInterval({ start: currentWeekStart, end: weekEnd });
  }, [currentWeekStart]);

  const schichtColorMap = useMemo(() => {
    const m = new Map<string, string>();
    schichttypen.forEach((s, i) => {
      m.set(s.record_id, SHIFT_COLORS[i % SHIFT_COLORS.length]);
    });
    return m;
  }, [schichttypen]);

  const schichtenByDayAndMitarbeiter = useMemo(() => {
    const map = new Map<string, Map<string, EnrichedSchichtplan[]>>();
    for (const s of enrichedSchichtplan) {
      if (!s.fields.datum) continue;
      try {
        const day = format(parseISO(s.fields.datum), 'yyyy-MM-dd');
        const maId = s.fields.mitarbeiter ?? 'unassigned';
        if (!map.has(day)) map.set(day, new Map());
        const dayMap = map.get(day)!;
        if (!dayMap.has(maId)) dayMap.set(maId, []);
        dayMap.get(maId)!.push(s);
      } catch { /* skip invalid dates */ }
    }
    return map;
  }, [enrichedSchichtplan]);

  const weekStats = useMemo(() => {
    const weekEnd = endOfWeek(currentWeekStart, { weekStartsOn: 1 });
    const weekSchichten = enrichedSchichtplan.filter(s => {
      if (!s.fields.datum) return false;
      try {
        const d = parseISO(s.fields.datum);
        return d >= currentWeekStart && d <= weekEnd;
      } catch { return false; }
    });
    return {
      total: weekSchichten.length,
      uniqueMa: new Set(weekSchichten.map(s => s.fields.mitarbeiter).filter(Boolean)).size,
    };
  }, [enrichedSchichtplan, currentWeekStart]);

  const handleOpenCreate = (date?: string, mitarbeiterId?: string) => {
    setEditRecord(null);
    setPrefillDate(date);
    setPrefillMitarbeiter(mitarbeiterId ? createRecordUrl(APP_IDS.MITARBEITER, mitarbeiterId) : undefined);
    setDialogOpen(true);
  };

  const handleEdit = (record: EnrichedSchichtplan, e: React.MouseEvent) => {
    e.stopPropagation();
    setEditRecord(record);
    setPrefillDate(undefined);
    setPrefillMitarbeiter(undefined);
    setDialogOpen(true);
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    await LivingAppsService.deleteSchichtplanEntry(deleteTarget.record_id);
    setDeleteTarget(null);
    fetchAll();
  };

  const handleDialogSubmit = async (fields: Schichtplan['fields']) => {
    if (editRecord) {
      await LivingAppsService.updateSchichtplanEntry(editRecord.record_id, fields);
    } else {
      await LivingAppsService.createSchichtplanEntry(fields);
    }
    fetchAll();
  };

  if (loading) return <DashboardSkeleton />;
  if (error) return <DashboardError error={error} onRetry={fetchAll} />;

  const weekLabel = `${format(currentWeekStart, 'd. MMM', { locale: de })} – ${format(endOfWeek(currentWeekStart, { weekStartsOn: 1 }), 'd. MMM yyyy', { locale: de })}`;

  return (
    <div className="space-y-6">
      {/* KPI Stats */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <StatCard
          title="Mitarbeiter"
          value={String(mitarbeiter.length)}
          description="Gesamt aktiv"
          icon={<IconUsers size={18} className="text-muted-foreground" />}
        />
        <StatCard
          title="Schichttypen"
          value={String(schichttypen.length)}
          description="Definiert"
          icon={<IconLayoutGrid size={18} className="text-muted-foreground" />}
        />
        <StatCard
          title="Diese Woche"
          value={String(weekStats.total)}
          description="Schichten geplant"
          icon={<IconCalendar size={18} className="text-muted-foreground" />}
        />
        <StatCard
          title="Besetzt"
          value={String(weekStats.uniqueMa)}
          description="Mitarbeiter diese Woche"
          icon={<IconClock size={18} className="text-muted-foreground" />}
        />
      </div>

      {/* Weekly Planner */}
      <div className="bg-card border border-border rounded-2xl overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-4 py-3 border-b border-border">
          <div className="flex items-center gap-2">
            <Button
              variant="ghost"
              size="icon"
              className="h-8 w-8 shrink-0"
              onClick={() => setCurrentWeekStart(w => subWeeks(w, 1))}
            >
              <IconChevronLeft size={16} />
            </Button>
            <span className="text-sm font-semibold text-foreground">{weekLabel}</span>
            <Button
              variant="ghost"
              size="icon"
              className="h-8 w-8 shrink-0"
              onClick={() => setCurrentWeekStart(w => addWeeks(w, 1))}
            >
              <IconChevronRight size={16} />
            </Button>
            <Button
              variant="ghost"
              size="sm"
              className="text-xs text-muted-foreground ml-1 h-7 px-2"
              onClick={() => setCurrentWeekStart(startOfWeek(new Date(), { weekStartsOn: 1 }))}
            >
              Heute
            </Button>
          </div>
          <Button size="sm" onClick={() => handleOpenCreate()}>
            <IconPlus size={14} className="mr-1 shrink-0" />
            <span className="hidden sm:inline">Schicht planen</span>
          </Button>
        </div>

        {/* Calendar grid */}
        <div className="overflow-x-auto">
          {mitarbeiter.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-16 gap-3 text-muted-foreground">
              <IconUsers size={40} stroke={1.5} />
              <p className="text-sm">Keine Mitarbeiter vorhanden. Bitte zuerst Mitarbeiter anlegen.</p>
            </div>
          ) : (
            <table className="w-full min-w-[640px] border-collapse">
              <thead>
                <tr className="border-b border-border">
                  <th className="text-left px-3 py-2 text-xs font-medium text-muted-foreground w-36 min-w-[9rem] bg-muted/30">
                    Mitarbeiter
                  </th>
                  {weekDays.map(day => (
                    <th
                      key={day.toISOString()}
                      className={`text-center px-2 py-2 text-xs font-medium min-w-[80px] ${
                        isToday(day)
                          ? 'bg-primary/5 text-primary'
                          : 'text-muted-foreground'
                      }`}
                    >
                      <div className="font-semibold">
                        {format(day, 'EEE', { locale: de })}
                      </div>
                      <div
                        className={`w-6 h-6 mx-auto flex items-center justify-center rounded-full text-xs font-bold mt-0.5 ${
                          isToday(day)
                            ? 'bg-primary text-primary-foreground'
                            : ''
                        }`}
                      >
                        {format(day, 'd')}
                      </div>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {mitarbeiter.map((ma, maIdx) => (
                  <tr
                    key={ma.record_id}
                    className={maIdx % 2 === 0 ? 'bg-background' : 'bg-muted/20'}
                  >
                    <td className="px-3 py-2 border-r border-border">
                      <div className="flex items-center gap-2 min-w-0">
                        <div className="w-7 h-7 rounded-full bg-primary/10 text-primary flex items-center justify-center text-xs font-bold shrink-0">
                          {(ma.fields.vorname?.[0] ?? '?').toUpperCase()}
                          {(ma.fields.nachname?.[0] ?? '').toUpperCase()}
                        </div>
                        <div className="min-w-0">
                          <div className="text-xs font-medium truncate">
                            {ma.fields.vorname} {ma.fields.nachname}
                          </div>
                          {ma.fields.personalnummer && (
                            <div className="text-xs text-muted-foreground truncate">
                              #{ma.fields.personalnummer}
                            </div>
                          )}
                        </div>
                      </div>
                    </td>
                    {weekDays.map(day => {
                      const dayKey = format(day, 'yyyy-MM-dd');
                      const dayMap = schichtenByDayAndMitarbeiter.get(dayKey);
                      const schichten = dayMap?.get(
                        enrichedSchichtplan.find(s => {
                          if (!s.fields.datum) return false;
                          try {
                            return (
                              isSameDay(parseISO(s.fields.datum), day) &&
                              s.mitarbeiterName ===
                                `${ma.fields.vorname ?? ''} ${ma.fields.nachname ?? ''}`.trim()
                            );
                          } catch { return false; }
                        })?.fields.mitarbeiter ?? ma.record_id
                      ) ?? enrichedSchichtplan.filter(s => {
                        if (!s.fields.datum) return false;
                        try {
                          const maUrl = createRecordUrl(APP_IDS.MITARBEITER, ma.record_id);
                          return isSameDay(parseISO(s.fields.datum), day) && s.fields.mitarbeiter === maUrl;
                        } catch { return false; }
                      });

                      return (
                        <td
                          key={day.toISOString()}
                          className={`px-1 py-1.5 align-top border-r border-border/50 cursor-pointer transition-colors hover:bg-accent/30 ${
                            isToday(day) ? 'bg-primary/5' : ''
                          }`}
                          onClick={() => handleOpenCreate(dayKey, ma.record_id)}
                        >
                          <div className="space-y-1 min-h-[2rem]">
                            {schichten.map(s => {
                              const stId = s.fields.schichttyp
                                ? s.fields.schichttyp.split('/').pop() ?? ''
                                : '';
                              const colorClass = schichtColorMap.get(stId) ?? SHIFT_COLORS[0];
                              return (
                                <div
                                  key={s.record_id}
                                  className={`group relative rounded-md px-1.5 py-0.5 text-xs border ${colorClass} flex items-center gap-1 cursor-pointer`}
                                  onClick={e => e.stopPropagation()}
                                >
                                  <span className="truncate flex-1 font-medium">
                                    {s.schichttypName || 'Schicht'}
                                  </span>
                                  <div className="flex items-center gap-0.5 shrink-0">
                                    <button
                                      className="p-0.5 rounded hover:bg-black/10 transition-colors"
                                      onClick={e => handleEdit(s, e)}
                                      title="Bearbeiten"
                                    >
                                      <IconPencil size={10} className="shrink-0" />
                                    </button>
                                    <button
                                      className="p-0.5 rounded hover:bg-black/10 transition-colors"
                                      onClick={e => {
                                        e.stopPropagation();
                                        setDeleteTarget(s);
                                      }}
                                      title="Löschen"
                                    >
                                      <IconTrash size={10} className="shrink-0" />
                                    </button>
                                  </div>
                                </div>
                              );
                            })}
                            {schichten.length === 0 && (
                              <div className="h-6 flex items-center justify-center opacity-0 hover:opacity-100 transition-opacity">
                                <IconPlus size={12} className="text-muted-foreground" />
                              </div>
                            )}
                          </div>
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>

        {/* Legend */}
        {schichttypen.length > 0 && (
          <div className="px-4 py-3 border-t border-border">
            <div className="flex flex-wrap gap-2">
              {schichttypen.map((st, i) => {
                const colorClass = SHIFT_COLORS[i % SHIFT_COLORS.length];
                return (
                  <Badge
                    key={st.record_id}
                    variant="outline"
                    className={`text-xs ${colorClass} border`}
                  >
                    {st.fields.schichtname}
                    {st.fields.startzeit && st.fields.endzeit && (
                      <span className="ml-1 opacity-70">
                        {st.fields.startzeit}–{st.fields.endzeit}
                      </span>
                    )}
                  </Badge>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* Upcoming shifts list */}
      <div className="bg-card border border-border rounded-2xl overflow-hidden">
        <div className="px-4 py-3 border-b border-border">
          <h2 className="text-sm font-semibold text-foreground">Alle Schichten dieser Woche</h2>
        </div>
        {weekStats.total === 0 ? (
          <div className="flex flex-col items-center justify-center py-12 gap-3 text-muted-foreground">
            <IconCalendar size={36} stroke={1.5} />
            <p className="text-sm">Keine Schichten für diese Woche geplant.</p>
            <Button size="sm" variant="outline" onClick={() => handleOpenCreate()}>
              <IconPlus size={14} className="mr-1 shrink-0" />
              Erste Schicht planen
            </Button>
          </div>
        ) : (
          <div className="divide-y divide-border">
            {enrichedSchichtplan
              .filter(s => {
                if (!s.fields.datum) return false;
                try {
                  const d = parseISO(s.fields.datum);
                  const weekEnd = endOfWeek(currentWeekStart, { weekStartsOn: 1 });
                  return d >= currentWeekStart && d <= weekEnd;
                } catch { return false; }
              })
              .sort((a, b) => (a.fields.datum ?? '').localeCompare(b.fields.datum ?? ''))
              .map(s => {
                const stId = s.fields.schichttyp ? s.fields.schichttyp.split('/').pop() ?? '' : '';
                const colorClass = schichtColorMap.get(stId) ?? SHIFT_COLORS[0];
                return (
                  <div key={s.record_id} className="flex items-center gap-3 px-4 py-2.5">
                    <div className={`w-2 h-2 rounded-full shrink-0 ${colorClass.split(' ')[0].replace('bg-', 'bg-').replace('-100', '-400')}`} />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-sm font-medium text-foreground truncate">
                          {s.mitarbeiterName || '—'}
                        </span>
                        <Badge variant="outline" className={`text-xs ${colorClass} border`}>
                          {s.schichttypName || 'Unbekannt'}
                        </Badge>
                      </div>
                      <div className="text-xs text-muted-foreground mt-0.5">
                        {formatDate(s.fields.datum)}
                        {s.fields.notizen && (
                          <span className="ml-2 text-muted-foreground/70 truncate">{s.fields.notizen}</span>
                        )}
                      </div>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-7 w-7"
                        onClick={e => handleEdit(s, e)}
                      >
                        <IconPencil size={13} className="shrink-0" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-7 w-7 text-destructive hover:text-destructive"
                        onClick={() => setDeleteTarget(s)}
                      >
                        <IconTrash size={13} className="shrink-0" />
                      </Button>
                    </div>
                  </div>
                );
              })}
          </div>
        )}
      </div>

      {/* Dialogs */}
      <SchichtplanDialog
        open={dialogOpen}
        onClose={() => { setDialogOpen(false); setEditRecord(null); }}
        onSubmit={handleDialogSubmit}
        defaultValues={
          editRecord
            ? editRecord.fields
            : prefillDate || prefillMitarbeiter
            ? {
                datum: prefillDate,
                mitarbeiter: prefillMitarbeiter,
              }
            : undefined
        }
        mitarbeiterList={mitarbeiter}
        schichttypenList={schichttypen}
        enablePhotoScan={AI_PHOTO_SCAN['Schichtplan']}
        enablePhotoLocation={AI_PHOTO_LOCATION['Schichtplan']}
      />

      <ConfirmDialog
        open={!!deleteTarget}
        title="Schicht löschen"
        description={`Schicht von ${deleteTarget?.mitarbeiterName ?? '—'} am ${formatDate(deleteTarget?.fields.datum)} wirklich löschen?`}
        onConfirm={handleDelete}
        onClose={() => setDeleteTarget(null)}
      />
    </div>
  );
}

function DashboardSkeleton() {
  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {[...Array(4)].map((_, i) => <Skeleton key={i} className="h-24 rounded-2xl" />)}
      </div>
      <Skeleton className="h-64 rounded-2xl" />
    </div>
  );
}

function DashboardError({ error, onRetry }: { error: Error; onRetry: () => void }) {
  const [repairing, setRepairing] = useState(false);
  const [repairStatus, setRepairStatus] = useState('');
  const [repairDone, setRepairDone] = useState(false);
  const [repairFailed, setRepairFailed] = useState(false);

  const handleRepair = async () => {
    setRepairing(true);
    setRepairStatus('Reparatur wird gestartet...');
    setRepairFailed(false);

    const errorContext = JSON.stringify({
      type: 'data_loading',
      message: error.message,
      stack: (error.stack ?? '').split('\n').slice(0, 10).join('\n'),
      url: window.location.href,
    });

    try {
      const resp = await fetch(REPAIR_ENDPOINT, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ appgroup_id: APPGROUP_ID, error_context: errorContext }),
      });

      if (!resp.ok || !resp.body) {
        setRepairing(false);
        setRepairFailed(true);
        return;
      }

      const reader = resp.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';

      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop() || '';
        for (const raw of lines) {
          const line = raw.trim();
          if (!line.startsWith('data: ')) continue;
          const content = line.slice(6);
          if (content.startsWith('[STATUS]')) {
            setRepairStatus(content.replace(/^\[STATUS]\s*/, ''));
          }
          if (content.startsWith('[DONE]')) {
            setRepairDone(true);
            setRepairing(false);
          }
          if (content.startsWith('[ERROR]') && !content.includes('Dashboard-Links')) {
            setRepairFailed(true);
          }
        }
      }
    } catch {
      setRepairing(false);
      setRepairFailed(true);
    }
  };

  if (repairDone) {
    return (
      <div className="flex flex-col items-center justify-center py-24 gap-4">
        <div className="w-12 h-12 rounded-2xl bg-green-500/10 flex items-center justify-center">
          <IconCheck size={22} className="text-green-500" />
        </div>
        <div className="text-center">
          <h3 className="font-semibold text-foreground mb-1">Dashboard repariert</h3>
          <p className="text-sm text-muted-foreground max-w-xs">Das Problem wurde behoben. Bitte laden Sie die Seite neu.</p>
        </div>
        <Button size="sm" onClick={() => window.location.reload()}>
          <IconRefresh size={14} className="mr-1" />Neu laden
        </Button>
      </div>
    );
  }

  return (
    <div className="flex flex-col items-center justify-center py-24 gap-4">
      <div className="w-12 h-12 rounded-2xl bg-destructive/10 flex items-center justify-center">
        <IconAlertCircle size={22} className="text-destructive" />
      </div>
      <div className="text-center">
        <h3 className="font-semibold text-foreground mb-1">Fehler beim Laden</h3>
        <p className="text-sm text-muted-foreground max-w-xs">
          {repairing ? repairStatus : error.message}
        </p>
      </div>
      <div className="flex gap-2">
        <Button variant="outline" size="sm" onClick={onRetry} disabled={repairing}>Erneut versuchen</Button>
        <Button size="sm" onClick={handleRepair} disabled={repairing}>
          {repairing
            ? <span className="inline-block w-3.5 h-3.5 border-2 border-primary-foreground/30 border-t-primary-foreground rounded-full animate-spin mr-1" />
            : <IconTool size={14} className="mr-1" />}
          {repairing ? 'Reparatur läuft...' : 'Dashboard reparieren'}
        </Button>
      </div>
      {repairFailed && <p className="text-sm text-destructive">Automatische Reparatur fehlgeschlagen. Bitte kontaktieren Sie den Support.</p>}
    </div>
  );
}
