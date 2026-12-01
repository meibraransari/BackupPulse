import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  Cloud,
  Plus,
  RefreshCw,
  Search,
  Filter,
  SlidersHorizontal,
  Trash2,
  Edit2,
  Eye,
  EyeOff,
  CheckCircle2,
  AlertCircle,
  ShieldCheck,
  Key,
  Sparkles,
  Loader2,
  Copy,
  Check,
  FolderGit2,
  Link2,
  Link2Off,
  Database,
  RotateCcw,
  CheckSquare,
  Square,
  Power,
  ChevronLeft,
  ChevronRight,
  ArrowUpDown,
  HardDrive,
} from 'lucide-react';
import { api } from '../../services/api';
import { S3BucketItem, S3BucketStats, S3BucketFilters, User } from '../../types';
import { useTimezone } from '../../context/TimezoneContext';
import { BucketFormModal } from './BucketFormModal';
import { BucketDetailModal } from './BucketDetailModal';
import { BucketDeleteModal } from './BucketDeleteModal';

interface BucketManagementViewProps {
  currentUser: User | null;
}

function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB', 'PB'];
  const i = Math.floor(Math.log(bytes) / Math.log(1024));
  return `${(bytes / Math.pow(1024, i)).toFixed(i === 0 ? 0 : 2)} ${units[i]}`;
}

const DEFAULT_FILTERS: S3BucketFilters = {
  search: '',
  region: 'ALL',
  authMode: 'ALL',
  mappedStatus: 'ALL',
  enabledStatus: 'ALL',
  testStatus: 'ALL',
  storageClass: 'ALL',
  projectName: 'ALL',
  sortBy: 'createdAt',
  sortOrder: 'desc',
};

export const BucketManagementView: React.FC<BucketManagementViewProps> = ({ currentUser }) => {
  const { formatTimestamp } = useTimezone();
  const isAdmin = currentUser?.role === 'admin';

  // Data state
  const [buckets, setBuckets] = useState<S3BucketItem[]>([]);
  const [stats, setStats] = useState<S3BucketStats | null>(null);
  const [knownProjects, setKnownProjects] = useState<string[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [refreshing, setRefreshing] = useState<boolean>(false);

  // Filters & Advanced Filters Panel
  const [filters, setFilters] = useState<S3BucketFilters>(DEFAULT_FILTERS);
  const [showAdvancedFilters, setShowAdvancedFilters] = useState<boolean>(false);

  // Pagination
  const [pageSize, setPageSize] = useState<number>(10);
  const [currentPage, setCurrentPage] = useState<number>(1);

  // Selection state
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  // Per-row visual states
  const [revealedKeyRows, setRevealedKeyRows] = useState<Record<string, boolean>>({});
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [testingId, setTestingId] = useState<string | null>(null);
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [bulkToggling, setBulkToggling] = useState<boolean>(false);

  // Modals
  const [formModalOpen, setFormModalOpen] = useState<boolean>(false);
  const [editingBucket, setEditingBucket] = useState<S3BucketItem | null>(null);
  const [detailBucketId, setDetailBucketId] = useState<string | null>(null);
  const [bucketsToDelete, setBucketsToDelete] = useState<S3BucketItem[]>([]);

  // Toast feedback
  const [toast, setToast] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const showToast = (type: 'success' | 'error', text: string) => {
    setToast({ type, text });
    setTimeout(() => setToast(null), 4500);
  };

  const fetchBuckets = useCallback(
    async (isRefresh = false) => {
      if (isRefresh) setRefreshing(true);
      else setLoading(true);
      try {
        const [bucketRes, projectsRes] = await Promise.all([
          api.getS3Buckets(filters),
          api.getProjects().catch(() => []),
        ]);
        setBuckets(bucketRes.data || []);
        setStats(bucketRes.stats || null);

        // Merge projects from telemetry & mapped bucket configs
        const mappedProjectSet = new Set<string>(projectsRes || []);
        (bucketRes.data || []).forEach((b) =>
          b.mappedProjects?.forEach((mp) => mappedProjectSet.add(mp.projectName))
        );
        setKnownProjects(Array.from(mappedProjectSet).sort());

        // Retain only still-existing selected IDs
        const validIds = new Set((bucketRes.data || []).map((b) => b.id));
        setSelectedIds((prev) => prev.filter((id) => validIds.has(id)));
      } catch (err: any) {
        showToast('error', err.message || 'Failed to load S3 buckets.');
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [filters]
  );

  useEffect(() => {
    const timer = setTimeout(() => {
      fetchBuckets();
    }, 150);
    return () => clearTimeout(timer);
  }, [fetchBuckets]);

  // Reset pagination when filters change
  useEffect(() => {
    setCurrentPage(1);
  }, [filters, pageSize]);

  const totalPages = Math.max(1, Math.ceil(buckets.length / pageSize));
  const paginatedBuckets = useMemo(() => {
    const start = (currentPage - 1) * pageSize;
    return buckets.slice(start, start + pageSize);
  }, [buckets, currentPage, pageSize]);

  const allFilteredSelected = buckets.length > 0 && selectedIds.length === buckets.length;
  const allPageSelected =
    paginatedBuckets.length > 0 && paginatedBuckets.every((b) => selectedIds.includes(b.id));

  const activeAdvancedFilterCount = useMemo(() => {
    let count = 0;
    if (filters.region && filters.region !== 'ALL') count++;
    if (filters.authMode && filters.authMode !== 'ALL') count++;
    if (filters.mappedStatus && filters.mappedStatus !== 'ALL') count++;
    if (filters.enabledStatus && filters.enabledStatus !== 'ALL') count++;
    if (filters.testStatus && filters.testStatus !== 'ALL') count++;
    if (filters.storageClass && filters.storageClass !== 'ALL') count++;
    if (filters.projectName && filters.projectName !== 'ALL') count++;
    return count;
  }, [filters]);

  const handleToggleSelectPage = (checked: boolean) => {
    if (checked) {
      const pageIds = paginatedBuckets.map((b) => b.id);
      setSelectedIds((prev) => Array.from(new Set([...prev, ...pageIds])));
    } else {
      const pageSet = new Set(paginatedBuckets.map((b) => b.id));
      setSelectedIds((prev) => prev.filter((id) => !pageSet.has(id)));
    }
  };

  const handleSelectAllFiltered = () => {
    if (allFilteredSelected) {
      setSelectedIds([]);
    } else {
      setSelectedIds(buckets.map((b) => b.id));
    }
  };

  const handleToggleRow = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const handleCopy = (key: string, text: string) => {
    navigator.clipboard.writeText(text);
    setCopiedId(key);
    setTimeout(() => setCopiedId(null), 2000);
  };

  const handleToggleEnabled = async (bucket: S3BucketItem) => {
    if (!isAdmin) return;
    setTogglingId(bucket.id);
    try {
      const res = await api.toggleS3Bucket(bucket.id, !bucket.isEnabled);
      showToast('success', res.message);
      await fetchBuckets(true);
    } catch (err: any) {
      showToast('error', err.message || 'Failed to toggle bucket state.');
    } finally {
      setTogglingId(null);
    }
  };

  const handleTestBucket = async (bucket: S3BucketItem) => {
    if (!isAdmin) return;
    setTestingId(bucket.id);
    try {
      const res = await api.testS3BucketById(bucket.id);
      showToast(res.success ? 'success' : 'error', res.message);
      await fetchBuckets(true);
    } catch (err: any) {
      showToast('error', err.message || 'Bucket connectivity test failed.');
    } finally {
      setTestingId(null);
    }
  };

  const handleBulkToggle = async (isEnabled: boolean) => {
    if (!isAdmin || selectedIds.length === 0) return;
    setBulkToggling(true);
    try {
      const res = await api.bulkToggleS3Buckets(selectedIds, isEnabled);
      showToast('success', res.message);
      await fetchBuckets(true);
    } catch (err: any) {
      showToast('error', err.message || 'Bulk update failed.');
    } finally {
      setBulkToggling(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (bucketsToDelete.length === 0) return;
    if (bucketsToDelete.length === 1) {
      const res = await api.deleteS3Bucket(bucketsToDelete[0].id);
      showToast('success', res.message);
    } else {
      const res = await api.bulkDeleteS3Buckets(bucketsToDelete.map((b) => b.id));
      showToast('success', res.message);
    }
    setSelectedIds([]);
    await fetchBuckets(true);
  };

  const handleResetFilters = () => {
    setFilters(DEFAULT_FILTERS);
  };

  return (
    <div className="space-y-6 animate-in fade-in duration-300">
      {/* Page Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 bg-slate-900/70 border border-slate-800 rounded-2xl p-5 shadow-xl">
        <div className="flex items-start space-x-3.5">
          <div className="p-3 rounded-2xl bg-gradient-to-br from-amber-500/20 to-orange-500/10 border border-amber-500/30 text-amber-400 shadow-lg shadow-amber-950/30 shrink-0">
            <Cloud className="h-6 w-6" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-xl font-bold text-white tracking-tight">
                Amazon S3 Bucket Management
              </h1>
              <span className="text-[10px] font-mono font-semibold px-2.5 py-0.5 rounded-full bg-amber-500/10 text-amber-300 border border-amber-500/30">
                Multi-Bucket &bull; Multi-Region &bull; IAM Governance
              </span>
            </div>
            <p className="text-xs text-slate-400 mt-1 max-w-2xl leading-relaxed">
              Manage S3 storage vaults, configure IAM Roles Mode vs. explicit AWS credentials, toggle vault availability, inspect live storage utilization, and control Project &amp; API Token mappings.
            </p>
          </div>
        </div>

        {/* Header Primary Action Buttons */}
        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => fetchBuckets(true)}
            disabled={refreshing}
            className="inline-flex items-center space-x-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold text-slate-300 hover:text-white bg-slate-800/90 hover:bg-slate-800 border border-slate-700 transition-colors disabled:opacity-50"
            title="Refresh bucket registry & telemetry"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin text-amber-400' : ''}`} />
            <span>Refresh</span>
          </button>

          {isAdmin && buckets.length > 0 && (
            <button
              type="button"
              onClick={handleSelectAllFiltered}
              className={`inline-flex items-center space-x-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold border transition-colors ${
                allFilteredSelected
                  ? 'bg-indigo-600/20 text-indigo-300 border-indigo-500/50 hover:bg-indigo-600/30'
                  : 'bg-slate-800/90 text-slate-300 hover:text-white border-slate-700 hover:bg-slate-800'
              }`}
              title={allFilteredSelected ? 'Deselect all buckets' : 'Select all matching buckets'}
            >
              {allFilteredSelected ? (
                <CheckSquare className="h-3.5 w-3.5 text-indigo-400" />
              ) : (
                <Square className="h-3.5 w-3.5 text-slate-400" />
              )}
              <span>{allFilteredSelected ? 'Deselect All' : `Select All (${buckets.length})`}</span>
            </button>
          )}

          {isAdmin && selectedIds.length > 0 && (
            <button
              type="button"
              onClick={() => setBucketsToDelete(buckets.filter((b) => selectedIds.includes(b.id)))}
              className="inline-flex items-center space-x-1.5 px-3.5 py-2 rounded-xl text-xs font-bold text-white bg-rose-600 hover:bg-rose-500 border border-rose-500/40 shadow-lg shadow-rose-950/40 transition-all"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>Delete Selected ({selectedIds.length})</span>
            </button>
          )}

          {isAdmin && (
            <button
              type="button"
              onClick={() => {
                setEditingBucket(null);
                setFormModalOpen(true);
              }}
              className="inline-flex items-center space-x-1.5 px-4 py-2 rounded-xl text-xs font-bold bg-amber-500 hover:bg-amber-400 text-slate-950 shadow-lg shadow-amber-950/40 transition-all"
            >
              <Plus className="h-4 w-4" />
              <span>Add New Bucket</span>
            </button>
          )}
        </div>
      </div>

      {/* KPI Summary Cards (Clickable Quick Filters) */}
      {stats && (
        <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-6 gap-3.5">
          <button
            type="button"
            onClick={() => setFilters(DEFAULT_FILTERS)}
            className="text-left p-4 rounded-2xl bg-slate-900/70 border border-slate-800 hover:border-amber-500/40 transition-all group"
          >
            <div className="flex items-center justify-between text-[11px] font-semibold text-slate-400">
              <span>Total Buckets</span>
              <Cloud className="h-4 w-4 text-amber-400 group-hover:scale-110 transition-transform" />
            </div>
            <div className="text-2xl font-bold text-white font-mono mt-1.5">{stats.totalBuckets}</div>
            <div className="text-[10px] text-slate-500 mt-0.5">{stats.regions.length} AWS region(s)</div>
          </button>

          <button
            type="button"
            onClick={() =>
              setFilters((p) => ({
                ...p,
                enabledStatus: p.enabledStatus === 'ENABLED' ? 'ALL' : 'ENABLED',
              }))
            }
            className={`text-left p-4 rounded-2xl border transition-all ${
              filters.enabledStatus === 'ENABLED'
                ? 'bg-emerald-950/40 border-emerald-500/60'
                : 'bg-slate-900/70 border-slate-800 hover:border-emerald-500/40'
            }`}
          >
            <div className="flex items-center justify-between text-[11px] font-semibold text-slate-400">
              <span>Enabled / Disabled</span>
              <Power className="h-4 w-4 text-emerald-400" />
            </div>
            <div className="text-2xl font-bold text-emerald-400 font-mono mt-1.5">
              {stats.enabledBuckets}
              <span className="text-sm text-rose-400 font-normal ml-1.5">/ {stats.disabledBuckets} off</span>
            </div>
            <div className="text-[10px] text-slate-500 mt-0.5">Click to filter active vaults</div>
          </button>

          <button
            type="button"
            onClick={() =>
              setFilters((p) => ({
                ...p,
                mappedStatus: p.mappedStatus === 'MAPPED' ? 'ALL' : 'MAPPED',
              }))
            }
            className={`text-left p-4 rounded-2xl border transition-all ${
              filters.mappedStatus === 'MAPPED'
                ? 'bg-cyan-950/40 border-cyan-500/60'
                : 'bg-slate-900/70 border-slate-800 hover:border-cyan-500/40'
            }`}
          >
            <div className="flex items-center justify-between text-[11px] font-semibold text-slate-400">
              <span>Mapped / Unmapped</span>
              <Link2 className="h-4 w-4 text-cyan-400" />
            </div>
            <div className="text-2xl font-bold text-cyan-400 font-mono mt-1.5">
              {stats.mappedBuckets}
              <span className="text-sm text-slate-400 font-normal ml-1.5">/ {stats.unmappedBuckets} free</span>
            </div>
            <div className="text-[10px] text-slate-500 mt-0.5">Project or token bindings</div>
          </button>

          <button
            type="button"
            onClick={() =>
              setFilters((p) => ({
                ...p,
                authMode: p.authMode === 'IAM_ROLE' ? 'ALL' : 'IAM_ROLE',
              }))
            }
            className={`text-left p-4 rounded-2xl border transition-all ${
              filters.authMode === 'IAM_ROLE'
                ? 'bg-indigo-950/40 border-indigo-500/60'
                : 'bg-slate-900/70 border-slate-800 hover:border-indigo-500/40'
            }`}
          >
            <div className="flex items-center justify-between text-[11px] font-semibold text-slate-400">
              <span>IAM Roles / Keys</span>
              <ShieldCheck className="h-4 w-4 text-indigo-400" />
            </div>
            <div className="text-2xl font-bold text-indigo-400 font-mono mt-1.5">
              {stats.iamRoleBuckets}
              <span className="text-sm text-amber-400 font-normal ml-1.5">/ {stats.accessKeyBuckets} key</span>
            </div>
            <div className="text-[10px] text-slate-500 mt-0.5">IAM Role vs explicit keys</div>
          </button>

          <button
            type="button"
            onClick={() =>
              setFilters((p) => ({
                ...p,
                testStatus: p.testStatus === 'VERIFIED' ? 'ALL' : 'VERIFIED',
              }))
            }
            className={`text-left p-4 rounded-2xl border transition-all ${
              filters.testStatus === 'VERIFIED'
                ? 'bg-emerald-950/40 border-emerald-500/60'
                : 'bg-slate-900/70 border-slate-800 hover:border-emerald-500/40'
            }`}
          >
            <div className="flex items-center justify-between text-[11px] font-semibold text-slate-400">
              <span>Verified S3 Health</span>
              <CheckCircle2 className="h-4 w-4 text-emerald-400" />
            </div>
            <div className="text-2xl font-bold text-white font-mono mt-1.5">
              {stats.verifiedBuckets}
              <span className="text-sm text-rose-400 font-normal ml-1.5">
                {stats.failedBuckets > 0 ? `/ ${stats.failedBuckets} err` : ''}
              </span>
            </div>
            <div className="text-[10px] text-slate-500 mt-0.5">Live HeadBucket probe</div>
          </button>

          <div className="p-4 rounded-2xl bg-slate-900/70 border border-slate-800">
            <div className="flex items-center justify-between text-[11px] font-semibold text-slate-400">
              <span>Vault Storage Footprint</span>
              <HardDrive className="h-4 w-4 text-purple-400" />
            </div>
            <div className="text-2xl font-bold text-purple-300 font-mono mt-1.5">
              {formatBytes(stats.totalBytesStored)}
            </div>
            <div className="text-[10px] text-slate-500 mt-0.5">
              Across {stats.totalBackupsStored} recorded archives
            </div>
          </div>
        </div>
      )}

      {/* Advanced Filter Bar */}
      <div className="bg-slate-900/80 border border-slate-800 rounded-2xl p-4 space-y-3 shadow-lg">
        <div className="flex flex-col lg:flex-row lg:items-center gap-3">
          {/* Search Input */}
          <div className="relative flex-1 min-w-[240px]">
            <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
            <input
              type="text"
              placeholder="Search bucket name, alias, AWS Access Key ID, region, or mapped project..."
              value={filters.search || ''}
              onChange={(e) => setFilters((p) => ({ ...p, search: e.target.value }))}
              className="w-full pl-10 pr-8 py-2 bg-slate-950 border border-slate-800 rounded-xl text-xs text-slate-200 placeholder-slate-500 focus:outline-none focus:border-amber-500"
            />
            {filters.search && (
              <button
                type="button"
                onClick={() => setFilters((p) => ({ ...p, search: '' }))}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-500 hover:text-white text-xs"
              >
                ✕
              </button>
            )}
          </div>

          {/* Primary Quick Filter Dropdowns */}
          <div className="flex flex-wrap items-center gap-2.5 text-xs">
            <select
              value={filters.region || 'ALL'}
              onChange={(e) => setFilters((p) => ({ ...p, region: e.target.value }))}
              className="px-3 py-2 bg-slate-950 border border-slate-800 rounded-xl text-slate-200 focus:outline-none focus:border-amber-500"
            >
              <option value="ALL">All Regions</option>
              {(stats?.regions || []).map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
            </select>

            <select
              value={filters.authMode || 'ALL'}
              onChange={(e) => setFilters((p) => ({ ...p, authMode: e.target.value as any }))}
              className="px-3 py-2 bg-slate-950 border border-slate-800 rounded-xl text-slate-200 focus:outline-none focus:border-amber-500"
            >
              <option value="ALL">All Auth Modes</option>
              <option value="IAM_ROLE">🛡️ IAM Roles Mode</option>
              <option value="ACCESS_KEYS">🔑 Explicit Access Keys</option>
            </select>

            <select
              value={filters.mappedStatus || 'ALL'}
              onChange={(e) => setFilters((p) => ({ ...p, mappedStatus: e.target.value as any }))}
              className="px-3 py-2 bg-slate-950 border border-slate-800 rounded-xl text-slate-200 focus:outline-none focus:border-amber-500"
            >
              <option value="ALL">All Mapping Status</option>
              <option value="MAPPED">🔗 Mapped Only</option>
              <option value="UNMAPPED">⚪ Unmapped Only</option>
            </select>

            <select
              value={filters.enabledStatus || 'ALL'}
              onChange={(e) => setFilters((p) => ({ ...p, enabledStatus: e.target.value as any }))}
              className="px-3 py-2 bg-slate-950 border border-slate-800 rounded-xl text-slate-200 focus:outline-none focus:border-amber-500"
            >
              <option value="ALL">Enabled &amp; Disabled</option>
              <option value="ENABLED">🟢 Enabled Only</option>
              <option value="DISABLED">🔴 Disabled Only</option>
            </select>

            {/* Toggle Advanced Filter Drawer */}
            <button
              type="button"
              onClick={() => setShowAdvancedFilters((prev) => !prev)}
              className={`inline-flex items-center space-x-1.5 px-3 py-2 rounded-xl border font-semibold transition-colors ${
                showAdvancedFilters || activeAdvancedFilterCount > 0
                  ? 'bg-amber-500/15 text-amber-300 border-amber-500/40'
                  : 'bg-slate-950 text-slate-300 border-slate-800 hover:border-slate-700'
              }`}
            >
              <SlidersHorizontal className="h-3.5 w-3.5" />
              <span>Advanced</span>
              {activeAdvancedFilterCount > 0 && (
                <span className="px-1.5 py-0.2 rounded-full bg-amber-500 text-slate-950 text-[10px] font-bold">
                  {activeAdvancedFilterCount}
                </span>
              )}
            </button>

            {(activeAdvancedFilterCount > 0 || filters.search) && (
              <button
                type="button"
                onClick={handleResetFilters}
                className="inline-flex items-center space-x-1 px-3 py-2 rounded-xl text-slate-400 hover:text-white bg-slate-800/80 hover:bg-slate-800 border border-slate-700 transition-colors"
                title="Reset all active filters"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>Reset</span>
              </button>
            )}
          </div>
        </div>

        {/* Collapsible Advanced Filters Row */}
        {showAdvancedFilters && (
          <div className="pt-3 border-t border-slate-800/80 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 text-xs animate-in fade-in duration-150">
            <div>
              <label className="block text-[10px] uppercase tracking-wider text-slate-500 font-semibold mb-1">
                Connectivity Test Health
              </label>
              <select
                value={filters.testStatus || 'ALL'}
                onChange={(e) => setFilters((p) => ({ ...p, testStatus: e.target.value as any }))}
                className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-xl text-slate-200 focus:outline-none focus:border-amber-500"
              >
                <option value="ALL">All Health States</option>
                <option value="VERIFIED">✅ Verified (Live Pass)</option>
                <option value="FAILED">❌ Failed Check</option>
                <option value="UNTESTED">⏳ Untested</option>
              </select>
            </div>

            <div>
              <label className="block text-[10px] uppercase tracking-wider text-slate-500 font-semibold mb-1">
                S3 Storage Class
              </label>
              <select
                value={filters.storageClass || 'ALL'}
                onChange={(e) => setFilters((p) => ({ ...p, storageClass: e.target.value }))}
                className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-xl text-slate-200 focus:outline-none focus:border-amber-500"
              >
                <option value="ALL">All Storage Classes</option>
                <option value="STANDARD">STANDARD</option>
                <option value="STANDARD_IA">STANDARD_IA</option>
                <option value="ONEZONE_IA">ONEZONE_IA</option>
                <option value="INTELLIGENT_TIERING">INTELLIGENT_TIERING</option>
                <option value="GLACIER">GLACIER</option>
                <option value="DEEP_ARCHIVE">DEEP_ARCHIVE</option>
              </select>
            </div>

            <div>
              <label className="block text-[10px] uppercase tracking-wider text-slate-500 font-semibold mb-1">
                Filter by Mapped Project
              </label>
              <select
                value={filters.projectName || 'ALL'}
                onChange={(e) => setFilters((p) => ({ ...p, projectName: e.target.value }))}
                className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-xl text-slate-200 focus:outline-none focus:border-amber-500"
              >
                <option value="ALL">All Projects</option>
                {knownProjects.map((proj) => (
                  <option key={proj} value={proj}>
                    {proj}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[10px] uppercase tracking-wider text-slate-500 font-semibold mb-1">
                Sort Field
              </label>
              <div className="relative">
                <select
                  value={filters.sortBy || 'createdAt'}
                  onChange={(e) => setFilters((p) => ({ ...p, sortBy: e.target.value }))}
                  className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-xl text-slate-200 focus:outline-none focus:border-amber-500"
                >
                  <option value="createdAt">Created Timestamp</option>
                  <option value="bucketName">Bucket Name (A-Z)</option>
                  <option value="region">AWS Region</option>
                  <option value="mappingCount">Mapped Projects Count</option>
                  <option value="backupCount">Backups Stored Count</option>
                  <option value="totalSizeBytes">Total Storage Bytes</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block text-[10px] uppercase tracking-wider text-slate-500 font-semibold mb-1">
                Sort Order
              </label>
              <button
                type="button"
                onClick={() =>
                  setFilters((p) => ({
                    ...p,
                    sortOrder: p.sortOrder === 'asc' ? 'desc' : 'asc',
                  }))
                }
                className="w-full px-3 py-2 bg-slate-950 border border-slate-800 hover:border-slate-700 rounded-xl text-slate-200 flex items-center justify-between transition-colors"
              >
                <span>{filters.sortOrder === 'asc' ? 'Ascending (Low → High)' : 'Descending (High → Low)'}</span>
                <ArrowUpDown className="h-3.5 w-3.5 text-amber-400" />
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Contextual Bulk Action Bar when items are selected */}
      {isAdmin && selectedIds.length > 0 && (
        <div className="bg-indigo-950/40 border border-indigo-500/40 rounded-2xl px-5 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 animate-in fade-in duration-150">
          <div className="flex items-center space-x-3 text-xs">
            <CheckSquare className="h-4 w-4 text-indigo-400 shrink-0" />
            <span className="font-semibold text-white">
              {selectedIds.length} bucket{selectedIds.length === 1 ? '' : 's'} selected
            </span>
            {!allFilteredSelected && buckets.length > selectedIds.length && (
              <button
                type="button"
                onClick={handleSelectAllFiltered}
                className="text-indigo-300 hover:text-indigo-200 underline font-medium"
              >
                Select all {buckets.length} matching buckets
              </button>
            )}
            <button
              type="button"
              onClick={() => setSelectedIds([])}
              className="text-slate-400 hover:text-white font-medium"
            >
              Clear selection
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <button
              type="button"
              disabled={bulkToggling}
              onClick={() => handleBulkToggle(true)}
              className="inline-flex items-center space-x-1.5 px-3 py-1.5 rounded-xl bg-emerald-600/20 hover:bg-emerald-600/30 text-emerald-300 border border-emerald-500/40 font-semibold transition-colors disabled:opacity-50"
            >
              <CheckCircle2 className="h-3.5 w-3.5" />
              <span>Enable Selected</span>
            </button>

            <button
              type="button"
              disabled={bulkToggling}
              onClick={() => handleBulkToggle(false)}
              className="inline-flex items-center space-x-1.5 px-3 py-1.5 rounded-xl bg-amber-600/20 hover:bg-amber-600/30 text-amber-300 border border-amber-500/40 font-semibold transition-colors disabled:opacity-50"
            >
              <Power className="h-3.5 w-3.5" />
              <span>Disable Selected</span>
            </button>

            <button
              type="button"
              onClick={() => setBucketsToDelete(buckets.filter((b) => selectedIds.includes(b.id)))}
              className="inline-flex items-center space-x-1.5 px-3.5 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white font-bold shadow-md transition-colors"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>Delete Selected ({selectedIds.length})</span>
            </button>
          </div>
        </div>
      )}

      {/* Main Buckets Table */}
      <div className="bg-slate-900/80 border border-slate-800 rounded-2xl overflow-hidden shadow-xl">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead className="bg-slate-950/80 text-slate-400 font-semibold border-b border-slate-800">
              <tr>
                {isAdmin && (
                  <th className="p-3.5 w-11 text-center">
                    <input
                      type="checkbox"
                      checked={allPageSelected}
                      onChange={(e) => handleToggleSelectPage(e.target.checked)}
                      className="rounded border-slate-700 bg-slate-900 text-amber-500 focus:ring-0 cursor-pointer"
                      title="Select all rows on current page"
                    />
                  </th>
                )}
                <th className="p-3.5 min-w-[230px]">Bucket Name &amp; Identity</th>
                <th className="p-3.5 min-w-[140px]">Region &amp; Class</th>
                <th className="p-3.5 min-w-[260px]">Auth Mode &amp; AWS Credentials</th>
                <th className="p-3.5 min-w-[200px]">Mapped Status</th>
                <th className="p-3.5 min-w-[155px]">Enabled &amp; Health</th>
                <th className="p-3.5 min-w-[130px]">Telemetry Usage</th>
                <th className="p-3.5 text-right min-w-[205px]">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60">
              {loading ? (
                <tr>
                  <td colSpan={isAdmin ? 8 : 7} className="py-16 text-center text-slate-400">
                    <div className="flex flex-col items-center space-y-2.5">
                      <Loader2 className="h-7 w-7 animate-spin text-amber-400" />
                      <span>Loading S3 bucket configurations...</span>
                    </div>
                  </td>
                </tr>
              ) : paginatedBuckets.length === 0 ? (
                <tr>
                  <td colSpan={isAdmin ? 8 : 7} className="py-16 text-center text-slate-500">
                    <div className="flex flex-col items-center space-y-2">
                      <Cloud className="h-8 w-8 text-slate-600" />
                      <div className="text-sm font-semibold text-slate-300">No S3 Buckets Found</div>
                      <p className="text-xs max-w-md">
                        {filters.search || activeAdvancedFilterCount > 0
                          ? 'No buckets match your current search or filter criteria. Try resetting filters.'
                          : 'Click "Add New Bucket" to register your first Amazon S3 vault.'}
                      </p>
                    </div>
                  </td>
                </tr>
              ) : (
                paginatedBuckets.map((b) => {
                  const isChecked = selectedIds.includes(b.id);
                  const isKeyRevealed = Boolean(revealedKeyRows[b.id]);

                  return (
                    <tr
                      key={b.id}
                      className={`transition-colors ${
                        isChecked ? 'bg-indigo-950/20' : 'hover:bg-slate-950/40'
                      }`}
                    >
                      {isAdmin && (
                        <td className="p-3.5 text-center">
                          <input
                            type="checkbox"
                            checked={isChecked}
                            onChange={() => handleToggleRow(b.id)}
                            className="rounded border-slate-700 bg-slate-900 text-amber-500 focus:ring-0 cursor-pointer"
                          />
                        </td>
                      )}

                      {/* Bucket Name & Identity */}
                      <td className="p-3.5">
                        <div className="flex items-center space-x-2">
                          <span
                            className={`h-2 w-2 rounded-full shrink-0 ${
                              b.isEnabled ? 'bg-emerald-400' : 'bg-rose-500'
                            }`}
                          />
                          <button
                            type="button"
                            onClick={() => setDetailBucketId(b.id)}
                            className="font-mono font-bold text-white hover:text-amber-300 transition-colors text-left truncate max-w-[190px]"
                            title={`Inspect ${b.bucketName}`}
                          >
                            {b.bucketName}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleCopy(`name-${b.id}`, b.bucketName)}
                            className="p-1 rounded text-slate-500 hover:text-white hover:bg-slate-800 transition-colors"
                            title="Copy bucket name"
                          >
                            {copiedId === `name-${b.id}` ? (
                              <Check className="h-3 w-3 text-emerald-400" />
                            ) : (
                              <Copy className="h-3 w-3" />
                            )}
                          </button>
                          {b.isDefault && (
                            <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 border border-amber-500/40 shrink-0">
                              DEFAULT
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-slate-400 mt-0.5 truncate max-w-[230px]">
                          {b.displayName || b.description || `Prefix: /${b.defaultPrefix}`}
                        </div>
                      </td>

                      {/* Region & Storage Class */}
                      <td className="p-3.5">
                        <span className="inline-flex items-center px-2 py-0.5 rounded-lg bg-slate-950 border border-slate-800 text-slate-200 font-mono text-[11px]">
                          {b.region}
                        </span>
                        <div className="text-[10px] text-slate-500 font-mono mt-1">
                          {b.storageClass || 'STANDARD'}
                          {b.retentionDays ? ` • ${b.retentionDays}d` : ''}
                        </div>
                      </td>

                      {/* Auth Mode & AWS Credentials */}
                      <td className="p-3.5">
                        {b.useIamRole ? (
                          <div className="space-y-1">
                            <span className="inline-flex items-center space-x-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-semibold bg-indigo-500/15 text-indigo-300 border border-indigo-500/30">
                              <ShieldCheck className="h-3 w-3" />
                              <span>IAM Roles Mode (No Keys)</span>
                            </span>
                            <div className="text-[10px] text-slate-500">
                              Uses attached EC2 / ECS / EKS IAM Role
                            </div>
                          </div>
                        ) : (
                          <div className="space-y-1 font-mono text-[10px]">
                            <div className="flex items-center space-x-1.5">
                              <span className="inline-flex items-center space-x-1 px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-300 border border-amber-500/30 font-sans font-semibold">
                                <Key className="h-2.5 w-2.5" />
                                <span>Access Keys</span>
                              </span>
                              {b.hasAccessKeyId && isAdmin && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setRevealedKeyRows((prev) => ({
                                      ...prev,
                                      [b.id]: !prev[b.id],
                                    }))
                                  }
                                  className="text-slate-500 hover:text-white p-0.5"
                                  title={isKeyRevealed ? 'Hide Access Key ID' : 'Reveal Access Key ID'}
                                >
                                  {isKeyRevealed ? (
                                    <EyeOff className="h-3 w-3" />
                                  ) : (
                                    <Eye className="h-3 w-3" />
                                  )}
                                </button>
                              )}
                            </div>

                            <div className="text-slate-300 flex items-center space-x-1">
                              <span className="text-slate-500 font-sans">Key ID:</span>
                              {b.hasAccessKeyId ? (
                                <span className="text-slate-200">
                                  {isKeyRevealed ? b.awsAccessKeyId : b.awsAccessKeyIdMasked}
                                </span>
                              ) : (
                                <span className="text-slate-500 italic font-sans">Global Fallback</span>
                              )}
                            </div>

                            <div className="text-slate-400 flex items-center space-x-1">
                              <span className="text-slate-500 font-sans">Secret:</span>
                              {b.hasSecretKey ? (
                                <span className="text-emerald-400/90">{b.awsSecretAccessKeyMasked}</span>
                              ) : (
                                <span className="text-slate-500 italic font-sans">Global Fallback</span>
                              )}
                            </div>
                          </div>
                        )}
                      </td>

                      {/* Mapped Status */}
                      <td className="p-3.5">
                        {b.isMapped ? (
                          <div className="space-y-1.5">
                            <span className="inline-flex items-center space-x-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-cyan-500/15 text-cyan-300 border border-cyan-500/30">
                              <Link2 className="h-3 w-3" />
                              <span>
                                Mapped ({b.mappedProjects.length}P &bull; {b.directTokens.length + b.inheritedTokens.length}T)
                              </span>
                            </span>
                            <div className="flex flex-wrap gap-1">
                              {b.mappedProjects.slice(0, 2).map((mp) => (
                                <span
                                  key={mp.id}
                                  className="inline-flex items-center space-x-1 px-1.5 py-0.5 rounded bg-slate-950 border border-slate-800 text-[10px] text-slate-300"
                                >
                                  <FolderGit2 className="h-2.5 w-2.5 text-cyan-400" />
                                  <span>{mp.projectName}</span>
                                </span>
                              ))}
                              {b.mappedProjects.length > 2 && (
                                <span className="text-[10px] text-slate-400 px-1">
                                  +{b.mappedProjects.length - 2} more
                                </span>
                              )}
                            </div>
                          </div>
                        ) : (
                          <div className="space-y-1">
                            <span className="inline-flex items-center space-x-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-slate-800 text-slate-400 border border-slate-700">
                              <Link2Off className="h-3 w-3" />
                              <span>Unmapped</span>
                            </span>
                            <div className="text-[10px] text-slate-500">
                              {b.isDefault ? 'Used as fallback vault' : 'No projects/tokens bound'}
                            </div>
                          </div>
                        )}
                      </td>

                      {/* Enabled / Disabled & Health Status */}
                      <td className="p-3.5">
                        <div className="flex items-center space-x-2.5">
                          {isAdmin ? (
                            <button
                              type="button"
                              disabled={togglingId === b.id}
                              onClick={() => handleToggleEnabled(b)}
                              className={`relative inline-flex h-5 w-9 items-center rounded-full transition-colors focus:outline-none ${
                                b.isEnabled ? 'bg-emerald-600' : 'bg-slate-700'
                              } disabled:opacity-50`}
                              title={b.isEnabled ? 'Click to Disable bucket' : 'Click to Enable bucket'}
                            >
                              <span
                                className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white transition-transform ${
                                  b.isEnabled ? 'translate-x-4.5' : 'translate-x-1'
                                }`}
                                style={{
                                  transform: b.isEnabled ? 'translateX(18px)' : 'translateX(3px)',
                                }}
                              />
                            </button>
                          ) : null}
                          <span
                            className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${
                              b.isEnabled
                                ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                                : 'bg-rose-500/15 text-rose-300 border-rose-500/30'
                            }`}
                          >
                            {b.isEnabled ? 'Enabled' : 'Disabled'}
                          </span>
                        </div>

                        <div className="mt-1.5 flex items-center space-x-1.5 text-[10px]">
                          {b.lastTestStatus === 'VERIFIED' ? (
                            <span className="text-emerald-400 flex items-center space-x-1">
                              <CheckCircle2 className="h-3 w-3" />
                              <span>S3 Verified</span>
                            </span>
                          ) : b.lastTestStatus === 'FAILED' ? (
                            <span
                              className="text-rose-400 flex items-center space-x-1"
                              title={b.lastTestMessage || 'Last connectivity probe failed'}
                            >
                              <AlertCircle className="h-3 w-3" />
                              <span>Probe Failed</span>
                            </span>
                          ) : (
                            <span className="text-slate-500">Untested</span>
                          )}
                        </div>
                      </td>

                      {/* Telemetry Usage */}
                      <td className="p-3.5 font-mono text-[11px]">
                        <div className="text-white font-semibold">{b.backupCount} backups</div>
                        <div className="text-[10px] text-slate-400">{formatBytes(b.totalSizeBytes)}</div>
                        {b.lastBackupAt && (
                          <div className="text-[9px] text-slate-500 font-sans mt-0.5">
                            Last: {formatTimestamp(b.lastBackupAt)}
                          </div>
                        )}
                      </td>

                      {/* Actions */}
                      <td className="p-3.5 text-right">
                        <div className="inline-flex items-center justify-end space-x-1.5">
                          <button
                            type="button"
                            onClick={() => setDetailBucketId(b.id)}
                            className="p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white border border-slate-700 transition-colors"
                            title="View Full Bucket Details"
                          >
                            <Eye className="h-3.5 w-3.5" />
                          </button>

                          {isAdmin && (
                            <>
                              <button
                                type="button"
                                disabled={testingId === b.id}
                                onClick={() => handleTestBucket(b)}
                                className="p-2 rounded-xl bg-emerald-950/50 hover:bg-emerald-900/70 text-emerald-300 border border-emerald-800/60 transition-colors disabled:opacity-50"
                                title="Test Live AWS S3 Connectivity"
                              >
                                {testingId === b.id ? (
                                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                ) : (
                                  <Sparkles className="h-3.5 w-3.5" />
                                )}
                              </button>

                              <button
                                type="button"
                                onClick={() => {
                                  setEditingBucket(b);
                                  setFormModalOpen(true);
                                }}
                                className="p-2 rounded-xl bg-amber-950/40 hover:bg-amber-900/60 text-amber-300 border border-amber-800/50 transition-colors"
                                title="Edit / Update Bucket"
                              >
                                <Edit2 className="h-3.5 w-3.5" />
                              </button>

                              <button
                                type="button"
                                onClick={() => setBucketsToDelete([b])}
                                className="p-2 rounded-xl bg-rose-950/50 hover:bg-rose-900/70 text-rose-300 border border-rose-800/60 transition-colors"
                                title="Delete Bucket"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination Bar */}
        <div className="px-5 py-3.5 bg-slate-950/70 border-t border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-slate-400">
          <div className="flex items-center space-x-3">
            <span>
              Showing <b className="text-white">{paginatedBuckets.length}</b> of{' '}
              <b className="text-white">{buckets.length}</b> buckets
            </span>
            <select
              value={pageSize}
              onChange={(e) => setPageSize(Number(e.target.value))}
              className="px-2.5 py-1 rounded-lg bg-slate-900 border border-slate-800 text-slate-300 text-xs focus:outline-none"
            >
              <option value={10}>10 / page</option>
              <option value={25}>25 / page</option>
              <option value={50}>50 / page</option>
              <option value={100}>100 / page</option>
            </select>
          </div>

          <div className="flex items-center space-x-2">
            <button
              type="button"
              disabled={currentPage <= 1}
              onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
              className="p-1.5 rounded-lg bg-slate-900 border border-slate-800 hover:bg-slate-800 text-slate-300 disabled:opacity-40"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <span className="font-mono text-xs px-2">
              Page {currentPage} / {totalPages}
            </span>
            <button
              type="button"
              disabled={currentPage >= totalPages}
              onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
              className="p-1.5 rounded-lg bg-slate-900 border border-slate-800 hover:bg-slate-800 text-slate-300 disabled:opacity-40"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
        </div>
      </div>

      {/* Add / Edit Bucket Popup Modal */}
      <BucketFormModal
        isOpen={formModalOpen}
        bucket={editingBucket}
        knownProjects={knownProjects}
        onClose={() => {
          setFormModalOpen(false);
          setEditingBucket(null);
        }}
        onSaved={(msg) => {
          showToast('success', msg);
          fetchBuckets(true);
        }}
      />

      {/* View Bucket Details Popup Modal */}
      <BucketDetailModal
        isOpen={Boolean(detailBucketId)}
        bucketId={detailBucketId}
        isAdmin={isAdmin}
        onClose={() => setDetailBucketId(null)}
        onEdit={(b) => {
          setEditingBucket(b);
          setFormModalOpen(true);
        }}
        onDelete={(b) => setBucketsToDelete([b])}
        onTested={() => fetchBuckets(true)}
      />

      {/* Single & Bulk Delete Confirmation Popup Modal */}
      <BucketDeleteModal
        isOpen={bucketsToDelete.length > 0}
        buckets={bucketsToDelete}
        onClose={() => setBucketsToDelete([])}
        onConfirm={handleConfirmDelete}
      />

      {/* Toast Notification */}
      {toast && (
        <div className="fixed bottom-6 right-6 z-50 animate-in fade-in slide-in-from-bottom-4">
          <div
            className={`flex items-center space-x-2.5 px-4 py-3 rounded-xl shadow-2xl border text-xs font-medium max-w-md ${
              toast.type === 'success'
                ? 'bg-slate-900 border-emerald-500/50 text-emerald-300'
                : 'bg-slate-900 border-rose-500/50 text-rose-300'
            }`}
          >
            {toast.type === 'success' ? (
              <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0" />
            ) : (
              <AlertCircle className="h-4 w-4 text-rose-400 shrink-0" />
            )}
            <span>{toast.text}</span>
          </div>
        </div>
      )}
    </div>
  );
};
