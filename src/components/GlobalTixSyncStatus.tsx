import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  Clock,
  Globe,
  PackagePlus,
  RefreshCw,
  Server,
  XCircle
} from 'lucide-react';
import {
  GlobalSettings,
  GlobalTixSyncRunLog,
  SupplierApiConfig,
  Ticket
} from '../types';
import {
  computeTicketSellingRates,
  getMergedSupplierConfig
} from '../lib/supplierPricing';
import { getAdminAuthHeadersAsync } from '../lib/adminSession';
import { apiFetch } from '../lib/csrf';
import { listSupplierSyncLogs, saveSupplierSyncLog } from '../lib/supplierFirestore';

interface GlobalTixEnvStatus {
  hasBaseUrl: boolean;
  hasAgentId: boolean;
  hasUsername: boolean;
  hasPassword: boolean;
  hasApiKey: boolean;
  hasWebhookSecret: boolean;
  liveReady: boolean;
  uatReady?: boolean;
  hasUatBaseUrl?: boolean;
  hasUatCreds?: boolean;
  uatBaseUrlHost?: string;
  hasCachedJwt: boolean;
  jwtExpiresAt: string | null;
  baseUrlHost: string;
}

interface SyncStatusApiResponse {
  ok: boolean;
  lastSuccessAt: string | null;
  lastRunAt: string | null;
  lastRunStatus: 'SUCCESS' | 'ERROR' | null;
  lastImportedCount: number;
  lastUpdatedCount: number;
  lastTotalReturned: number;
  lastCountries: string[];
  lastDurationMs: number | null;
  totalSyncRuns: number;
  successfulRuns: number;
  errorRuns: number;
  recentLogs: GlobalTixSyncRunLog[];
  recentErrors: GlobalTixSyncRunLog[];
  env?: GlobalTixEnvStatus;
}

interface GlobalTixSyncStatusProps {
  settings: any[];
  onUpdateSettings: (nextSettings: any[]) => Promise<void> | void;
  tickets: Ticket[];
  onUpdateTickets: (nextTickets: Ticket[]) => Promise<void> | void;
  showToast: (msg: string) => void;
  onOpenSupplierHub?: () => void;
}

function formatDateTime(iso?: string | null): string {
  if (!iso) return 'Never synced yet';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'Never synced yet';
  return d.toLocaleString('en-MY', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: true
  });
}

function formatRelativeAge(iso?: string | null): string {
  if (!iso) return 'Awaiting first catalog sync';
  const ts = new Date(iso).getTime();
  if (Number.isNaN(ts)) return '';
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return `${diffSec}s ago`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ${diffMin % 60}m ago`;
  const diffDays = Math.floor(diffHr / 24);
  return `${diffDays}d ago`;
}

export default function GlobalTixSyncStatus({
  settings,
  onUpdateSettings,
  tickets,
  onUpdateTickets,
  showToast,
  onOpenSupplierHub
}: GlobalTixSyncStatusProps) {
  const globalSetting: GlobalSettings | undefined = useMemo(
    () => (settings || []).find((s: any) => s?.id === 'global') || (settings || [])[0],
    [settings]
  );

  const config: SupplierApiConfig = useMemo(
    () => getMergedSupplierConfig(globalSetting),
    [globalSetting]
  );

  const selectedCountries = useMemo(
    () =>
      Array.isArray(config.selectedCountryCodes) && config.selectedCountryCodes.length > 0
        ? config.selectedCountryCodes
        : ['MY'],
    [config.selectedCountryCodes]
  );

  const [statusData, setStatusData] = useState<SyncStatusApiResponse | null>(null);
  const [persistedLogs, setPersistedLogs] = useState<GlobalTixSyncRunLog[]>([]);
  const [loadingStatus, setLoadingStatus] = useState<boolean>(false);
  const [syncingNow, setSyncingNow] = useState<boolean>(false);
  const [fetchError, setFetchError] = useState<string | null>(null);

  const fetchSyncStatus = useCallback(async (quiet = false) => {
    if (!quiet) setLoadingStatus(true);
    setFetchError(null);
    try {
      const [headers, storedLogs] = await Promise.all([
        getAdminAuthHeadersAsync(),
        listSupplierSyncLogs(25).catch(() => [] as GlobalTixSyncRunLog[])
      ]);
      if (storedLogs.length > 0) {
        setPersistedLogs(storedLogs);
      }
      const res = await fetch('/api/suppliers/sync-status', { headers });
      const data = await res.json();
      if (!res.ok || !data?.ok) {
        setFetchError(data?.error || 'Unable to load GlobalTix sync telemetry.');
        return;
      }
      setStatusData(data as SyncStatusApiResponse);
    } catch (err: any) {
      setFetchError(err?.message || 'Unable to reach /api/suppliers/sync-status.');
    } finally {
      if (!quiet) setLoadingStatus(false);
    }
  }, []);

  useEffect(() => {
    fetchSyncStatus(false);
  }, [fetchSyncStatus]);

  const persistSupplierConfig = async (nextCfg: SupplierApiConfig) => {
    const existing = settings && settings.length > 0 ? [...settings] : [{ id: 'global' }];
    const idx = existing.findIndex((s: any) => s?.id === 'global');
    const targetIdx = idx >= 0 ? idx : 0;
    existing[targetIdx] = {
      ...existing[targetIdx],
      id: existing[targetIdx]?.id || 'global',
      supplierApiConfig: nextCfg
    };
    await onUpdateSettings(existing);
  };

  const handleRunSyncNow = async () => {
    setSyncingNow(true);
    const syncStartedAt = Date.now();
    try {
      const authHeaders = await getAdminAuthHeadersAsync({ 'Content-Type': 'application/json' });
      const res = await apiFetch('/api/suppliers/sync', {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          provider: 'globaltix',
          mode: config.mode,
          b2cMarkupPercent: config.b2cMarkupPercent,
          roundingStepMyr: config.roundingStepMyr,
          countryCodes: selectedCountries
        })
      });
      const data = await res.json();

      if (!res.ok || !data?.ok || !Array.isArray(data.tickets)) {
        const errLog: GlobalTixSyncRunLog = {
          id: data?.syncLogId || `gt-sync-err-${Date.now()}`,
          timestamp: new Date().toISOString(),
          mode: config.mode,
          status: 'ERROR',
          endpoint: '/product/list',
          countryCodes: selectedCountries,
          importedCount: 0,
          updatedCount: 0,
          totalReturned: 0,
          durationMs: typeof data?.durationMs === 'number' ? data.durationMs : Date.now() - syncStartedAt,
          httpStatus: res.status,
          errorMessage: data?.warning || data?.error || 'GlobalTix catalog sync returned an error.'
        };
        await saveSupplierSyncLog(errLog);
        showToast(data?.warning || data?.error || 'GlobalTix catalog sync returned an error.');
        await fetchSyncStatus(true);
        return;
      }

      const existingMap = new Map<string, Ticket>();
      (tickets || []).forEach((t) => existingMap.set(t.id, t));

      const mergedList: Ticket[] = [...(tickets || [])];
      let addedCount = 0;
      let updatedCount = 0;

      for (const incoming of data.tickets as Ticket[]) {
        const prev = existingMap.get(incoming.id);
        if (prev) {
          const nextTicket: Ticket = {
            ...incoming,
            image: prev.image || incoming.image,
            mediaUrls:
              prev.mediaUrls && prev.mediaUrls.length > 0 ? prev.mediaUrls : incoming.mediaUrls,
            markupOverrideB2cPct: prev.markupOverrideB2cPct,
            markupOverrideB2bPct: prev.markupOverrideB2bPct,
            supplierPublished:
              prev.supplierPublished !== undefined ? prev.supplierPublished : true
          };
          const recomputed = computeTicketSellingRates(nextTicket, config);
          nextTicket.price = recomputed.b2cSellMyr;
          nextTicket.originalPrice = Math.round(recomputed.b2cSellMyr * 1.15);

          const idx = mergedList.findIndex((x) => x.id === incoming.id);
          if (idx >= 0) mergedList[idx] = nextTicket;
          updatedCount++;
        } else {
          mergedList.unshift(incoming);
          addedCount++;
        }
      }

      await onUpdateTickets(mergedList);

      const nextCfg: SupplierApiConfig = {
        ...config,
        lastSyncedAt: data.syncedAt || new Date().toISOString(),
        lastSyncedCount: data.tickets.length,
        lastSyncedAddedCount: addedCount,
        lastSyncedUpdatedCount: updatedCount,
        lastSyncedCountries: Array.isArray(data.syncedCountries)
          ? data.syncedCountries
          : selectedCountries,
        lastSyncDurationMs: typeof data.durationMs === 'number' ? data.durationMs : undefined
      };
      await persistSupplierConfig(nextCfg);

      const syncLogRecord: GlobalTixSyncRunLog = {
        id: data.syncLogId || `gt-sync-${Date.now()}`,
        timestamp: data.syncedAt || new Date().toISOString(),
        mode: (data.mode || config.mode) as GlobalTixSyncRunLog['mode'],
        status: 'SUCCESS',
        endpoint: '/product/list',
        countryCodes: Array.isArray(data.syncedCountries) ? data.syncedCountries : selectedCountries,
        importedCount: addedCount,
        updatedCount,
        totalReturned: data.tickets.length,
        durationMs: typeof data.durationMs === 'number' ? data.durationMs : Date.now() - syncStartedAt,
        httpStatus: 200
      };
      await saveSupplierSyncLog(syncLogRecord);

      if (data.syncLogId) {
        try {
          const countHeaders = await getAdminAuthHeadersAsync({ 'Content-Type': 'application/json' });
          await apiFetch('/api/suppliers/sync-status/counts', {
            method: 'POST',
            headers: countHeaders,
            body: JSON.stringify({
              syncLogId: data.syncLogId,
              importedCount: addedCount,
              updatedCount
            })
          });
        } catch (_e) {
          // Non-blocking telemetry update
        }
      }

      await fetchSyncStatus(true);
      showToast(
        `Synced ${data.tickets.length} GlobalTix products (${addedCount} imported, ${updatedCount} updated).`
      );
    } catch (err: any) {
      showToast(`Catalog sync failed: ${err?.message || 'Network error'}`);
      await fetchSyncStatus(true);
    } finally {
      setSyncingNow(false);
    }
  };

  const catalogSupplierTicketsCount = useMemo(
    () => (tickets || []).filter((t) => t.supplierProvider === 'globaltix').length,
    [tickets]
  );

  const mergedLogs = useMemo(() => {
    const byId = new Map<string, GlobalTixSyncRunLog>();
    for (const item of persistedLogs) {
      if (item?.id) byId.set(item.id, item);
    }
    for (const item of statusData?.recentLogs || []) {
      if (item?.id) byId.set(item.id, item);
    }
    return Array.from(byId.values())
      .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime())
      .slice(0, 25);
  }, [persistedLogs, statusData?.recentLogs]);

  const recentLogs = mergedLogs;
  const recentErrors = useMemo(
    () => mergedLogs.filter((l) => l.status === 'ERROR').slice(0, 15),
    [mergedLogs]
  );
  const lastSuccessLog = useMemo(
    () => mergedLogs.find((l) => l.status === 'SUCCESS') || null,
    [mergedLogs]
  );

  const effectiveLastSuccessAt =
    statusData?.lastSuccessAt || lastSuccessLog?.timestamp || config.lastSyncedAt || null;
  const effectiveImportedCount =
    statusData && statusData.lastSuccessAt
      ? statusData.lastImportedCount
      : lastSuccessLog?.importedCount ?? config.lastSyncedAddedCount ?? 0;
  const effectiveUpdatedCount =
    statusData && statusData.lastSuccessAt
      ? statusData.lastUpdatedCount
      : lastSuccessLog?.updatedCount ?? config.lastSyncedUpdatedCount ?? 0;
  const effectiveCountries =
    statusData && statusData.lastSuccessAt && statusData.lastCountries.length > 0
      ? statusData.lastCountries
      : lastSuccessLog?.countryCodes?.length
        ? lastSuccessLog.countryCodes
        : config.lastSyncedCountries && config.lastSyncedCountries.length > 0
          ? config.lastSyncedCountries
          : selectedCountries;
  const effectiveDurationMs =
    statusData && statusData.lastSuccessAt
      ? statusData.lastDurationMs
      : lastSuccessLog?.durationMs ?? config.lastSyncDurationMs ?? null;

  const errorCount = Math.max(statusData?.errorRuns ?? 0, recentErrors.length);
  const successCount = Math.max(
    statusData?.successfulRuns ?? 0,
    mergedLogs.filter((l) => l.status === 'SUCCESS').length
  );
  const modeLabel =
    config.mode === 'live_production'
      ? 'Live Production Mode'
      : config.mode === 'uat_staging'
        ? 'UAT / Staging Mode'
        : 'Sandbox Simulator Mode';
  const activeHostLabel =
    config.mode === 'uat_staging'
      ? statusData?.env?.uatBaseUrlHost || 'uat-api.globaltix.com'
      : statusData?.env?.baseUrlHost || 'api.globaltix.com';

  return (
    <div className="space-y-6">
      {/* Header Bar */}
      <div className="bg-white border border-zinc-200 rounded-xl p-6 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2.5 text-zinc-900">
            <Activity className="w-5 h-5 text-zinc-900" />
            <h2 className="text-xl font-black tracking-tight">GlobalTix Sync Status</h2>
          </div>
          <p className="text-sm text-zinc-500">
            Catalog endpoint monitor for{' '}
            <span className="font-mono text-xs text-zinc-700">
              {activeHostLabel}/product/list
            </span>{' '}
            &middot; {modeLabel} &middot; Countries: {selectedCountries.join(', ')}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {onOpenSupplierHub && (
            <button
              type="button"
              onClick={onOpenSupplierHub}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-zinc-200 bg-white text-zinc-700 text-xs font-bold hover:bg-zinc-50 transition-colors"
            >
              Supplier Hub
              <ArrowUpRight className="w-3.5 h-3.5" />
            </button>
          )}
          <button
            type="button"
            onClick={() => fetchSyncStatus(false)}
            disabled={loadingStatus}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-zinc-200 bg-white text-zinc-800 text-xs font-bold hover:bg-zinc-50 disabled:opacity-50 transition-colors"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loadingStatus ? 'animate-spin' : ''}`} />
            Refresh Logs
          </button>
          <button
            type="button"
            onClick={handleRunSyncNow}
            disabled={syncingNow}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-zinc-900 text-white text-xs font-bold hover:bg-zinc-800 disabled:opacity-50 transition-colors"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${syncingNow ? 'animate-spin' : ''}`} />
            {syncingNow ? 'Syncing Catalog...' : 'Run Catalog Sync Now'}
          </button>
        </div>
      </div>

      {fetchError && (
        <div className="bg-rose-50 border border-rose-200 rounded-xl px-4 py-3 flex items-center gap-2.5 text-sm text-rose-800">
          <AlertTriangle className="w-4 h-4 shrink-0 text-rose-600" />
          <span>{fetchError}</span>
        </div>
      )}

      {/* 4-Column KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="bg-white border border-zinc-200 rounded-xl p-5 flex flex-col justify-between gap-3">
          <div className="flex items-center justify-between text-xs font-bold uppercase tracking-wider text-zinc-500">
            <span>Last Successful Sync</span>
            <Clock className="w-4 h-4 text-zinc-400" />
          </div>
          <div>
            <div className="text-base font-black text-zinc-950 tabular-nums leading-snug">
              {formatDateTime(effectiveLastSuccessAt)}
            </div>
            <div className="text-xs text-zinc-500 mt-1 tabular-nums">
              {formatRelativeAge(effectiveLastSuccessAt)}
              {effectiveDurationMs !== null ? ` · ${effectiveDurationMs} ms` : ''}
            </div>
          </div>
        </div>

        <div className="bg-white border border-zinc-200 rounded-xl p-5 flex flex-col justify-between gap-3">
          <div className="flex items-center justify-between text-xs font-bold uppercase tracking-wider text-zinc-500">
            <span>Products Imported (New)</span>
            <PackagePlus className="w-4 h-4 text-zinc-400" />
          </div>
          <div>
            <div className="text-3xl font-black text-zinc-950 tabular-nums leading-none">
              {effectiveImportedCount}
            </div>
            <div className="text-xs text-zinc-500 mt-2 tabular-nums">
              {catalogSupplierTicketsCount} total GlobalTix items in catalog
            </div>
          </div>
        </div>

        <div className="bg-white border border-zinc-200 rounded-xl p-5 flex flex-col justify-between gap-3">
          <div className="flex items-center justify-between text-xs font-bold uppercase tracking-wider text-zinc-500">
            <span>Products Updated</span>
            <Globe className="w-4 h-4 text-zinc-400" />
          </div>
          <div>
            <div className="text-3xl font-black text-zinc-950 tabular-nums leading-none">
              {effectiveUpdatedCount}
            </div>
            <div className="text-xs text-zinc-500 mt-2">
              Countries: {effectiveCountries.join(', ')}
            </div>
          </div>
        </div>

        <div className="bg-white border border-zinc-200 rounded-xl p-5 flex flex-col justify-between gap-3">
          <div className="flex items-center justify-between text-xs font-bold uppercase tracking-wider text-zinc-500">
            <span>Catalog API Errors</span>
            {errorCount > 0 ? (
              <XCircle className="w-4 h-4 text-rose-600" />
            ) : (
              <CheckCircle2 className="w-4 h-4 text-emerald-600" />
            )}
          </div>
          <div>
            <div
              className={`text-3xl font-black tabular-nums leading-none ${
                errorCount > 0 ? 'text-rose-600' : 'text-zinc-950'
              }`}
            >
              {errorCount}
            </div>
            <div className="text-xs mt-2 flex items-center gap-1.5 font-semibold">
              {errorCount > 0 ? (
                <>
                  <AlertTriangle className="w-3.5 h-3.5 text-rose-600" />
                  <span className="text-rose-700">
                    {errorCount} catalog error{errorCount === 1 ? '' : 's'} logged this session
                  </span>
                </>
              ) : (
                <>
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                  <span className="text-emerald-700">No catalog endpoint errors</span>
                </>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Recent GlobalTix Catalog API Error Logs */}
      <div className="bg-white border border-zinc-200 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-zinc-200 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
          <div>
            <h3 className="text-sm font-black text-zinc-950 flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-rose-600" />
              Recent GlobalTix Catalog API Error Logs
            </h3>
            <p className="text-xs text-zinc-500 mt-0.5">
              HTTP failures, authentication errors, timeouts, and empty catalog responses from{' '}
              <span className="font-mono">/product/list</span>.
            </p>
          </div>
          <div className="text-xs font-semibold text-zinc-500 tabular-nums">
            Showing {recentErrors.length} recent error{recentErrors.length === 1 ? '' : 's'}
          </div>
        </div>

        {recentErrors.length === 0 ? (
          <div className="px-6 py-10 text-center">
            <CheckCircle2 className="w-7 h-7 text-emerald-600 mx-auto mb-2" />
            <div className="text-sm font-bold text-zinc-900">
              No recent GlobalTix catalog API errors
            </div>
            <p className="text-xs text-zinc-500 mt-1 max-w-md mx-auto">
              All catalog sync requests in this server session succeeded or no failed live calls have occurred yet.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-zinc-200 bg-zinc-50 text-[11px] font-bold uppercase tracking-wider text-zinc-500">
                  <th className="py-3 px-4">Timestamp</th>
                  <th className="py-3 px-4">Endpoint</th>
                  <th className="py-3 px-4">HTTP</th>
                  <th className="py-3 px-4">Mode</th>
                  <th className="py-3 px-4">Countries</th>
                  <th className="py-3 px-4">Error Detail</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100 text-xs">
                {recentErrors.map((errLog) => (
                  <tr key={errLog.id} className="hover:bg-zinc-50/70 align-top">
                    <td className="py-3 px-4 whitespace-nowrap font-medium text-zinc-700 tabular-nums">
                      {formatDateTime(errLog.timestamp)}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap font-mono text-zinc-800">
                      {errLog.endpoint}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap font-bold text-rose-700 tabular-nums">
                      {errLog.httpStatus ?? 'ERR'}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap text-zinc-700">
                      {errLog.mode === 'live_production'
                        ? 'Live'
                        : errLog.mode === 'uat_staging'
                          ? 'UAT'
                          : 'Sandbox'}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap text-zinc-700 font-medium">
                      {(errLog.countryCodes || []).join(', ') || 'MY'}
                    </td>
                    <td className="py-3 px-4 text-rose-800 max-w-md break-words">
                      {errLog.errorMessage || 'Catalog sync error'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Catalog Sync Run History */}
      <div className="bg-white border border-zinc-200 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-zinc-200 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
          <div>
            <h3 className="text-sm font-black text-zinc-950 flex items-center gap-2">
              <Server className="w-4 h-4 text-zinc-700" />
              Catalog Sync Run History
            </h3>
            <p className="text-xs text-zinc-500 mt-0.5">
              Most recent GlobalTix <span className="font-mono">/product/list</span> executions recorded on the backend server.
            </p>
          </div>
          <div className="text-xs font-semibold text-zinc-500 tabular-nums">
            {successCount} succeeded &middot; {errorCount} failed
          </div>
        </div>

        {recentLogs.length === 0 ? (
          <div className="px-6 py-10 text-center">
            <Clock className="w-7 h-7 text-zinc-400 mx-auto mb-2" />
            <div className="text-sm font-bold text-zinc-900">No catalog sync runs recorded yet</div>
            <p className="text-xs text-zinc-500 mt-1">
              Click <span className="font-semibold text-zinc-700">Run Catalog Sync Now</span> above to pull products and log the sync result.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-zinc-200 bg-zinc-50 text-[11px] font-bold uppercase tracking-wider text-zinc-500">
                  <th className="py-3 px-4">Timestamp</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4">Mode</th>
                  <th className="py-3 px-4">Countries</th>
                  <th className="py-3 px-4 text-right">Imported</th>
                  <th className="py-3 px-4 text-right">Updated</th>
                  <th className="py-3 px-4 text-right">Returned</th>
                  <th className="py-3 px-4 text-right">Latency</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100 text-xs">
                {recentLogs.map((run) => (
                  <tr key={run.id} className="hover:bg-zinc-50/70">
                    <td className="py-3 px-4 whitespace-nowrap font-medium text-zinc-700 tabular-nums">
                      {formatDateTime(run.timestamp)}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      {run.status === 'SUCCESS' ? (
                        <span className="inline-flex items-center gap-1.5 font-bold text-emerald-700">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          Success
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1.5 font-bold text-rose-700">
                          <XCircle className="w-3.5 h-3.5" />
                          Error{run.httpStatus ? ` (${run.httpStatus})` : ''}
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap text-zinc-700">
                      {run.mode === 'live_production'
                        ? 'Live'
                        : run.mode === 'uat_staging'
                          ? 'UAT'
                          : 'Sandbox'}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap text-zinc-700 font-medium">
                      {(run.countryCodes || []).join(', ') || 'MY'}
                    </td>
                    <td className="py-3 px-4 text-right font-bold text-zinc-900 tabular-nums">
                      {run.importedCount}
                    </td>
                    <td className="py-3 px-4 text-right font-bold text-zinc-900 tabular-nums">
                      {run.updatedCount}
                    </td>
                    <td className="py-3 px-4 text-right text-zinc-600 tabular-nums">
                      {run.totalReturned}
                    </td>
                    <td className="py-3 px-4 text-right text-zinc-600 tabular-nums">
                      {run.durationMs} ms
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
