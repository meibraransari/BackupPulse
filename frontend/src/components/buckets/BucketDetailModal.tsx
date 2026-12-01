import React, { useState, useEffect } from 'react';
import {
  X,
  Cloud,
  ShieldCheck,
  Key,
  Eye,
  EyeOff,
  Copy,
  Check,
  FolderGit2,
  Database,
  Clock,
  Activity,
  Edit2,
  Trash2,
  Loader2,
  CheckCircle2,
  AlertCircle,
  Sparkles,
  Server,
  HardDrive,
} from 'lucide-react';
import { api } from '../../services/api';
import { S3BucketDetail, S3BucketItem } from '../../types';
import { useTimezone } from '../../context/TimezoneContext';

interface BucketDetailModalProps {
  isOpen: boolean;
  bucketId: string | null;
  isAdmin: boolean;
  onClose: () => void;
  onEdit: (bucket: S3BucketItem) => void;
  onDelete: (bucket: S3BucketItem) => void;
  onTested: () => void;
}

function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB', 'PB'];
  const i = Math.floor(Math.log(bytes) / Math.log(1024));
  return `${(bytes / Math.pow(1024, i)).toFixed(i === 0 ? 0 : 2)} ${units[i]}`;
}

export const BucketDetailModal: React.FC<BucketDetailModalProps> = ({
  isOpen,
  bucketId,
  isAdmin,
  onClose,
  onEdit,
  onDelete,
  onTested,
}) => {
  const { formatTimestamp } = useTimezone();
  const [detail, setDetail] = useState<S3BucketDetail | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [revealAccessKey, setRevealAccessKey] = useState(false);
  const [copiedField, setCopiedField] = useState<string | null>(null);
  const [testing, setTesting] = useState(false);
  const [testFeedback, setTestFeedback] = useState<{ success: boolean; message: string } | null>(null);

  const loadDetail = async (id: string) => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.getS3BucketById(id);
      setDetail(res.data);
    } catch (err: any) {
      setError(err.message || 'Failed to load bucket details.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (isOpen && bucketId) {
      setRevealAccessKey(false);
      setTestFeedback(null);
      loadDetail(bucketId);
    }
  }, [isOpen, bucketId]);

  if (!isOpen || !bucketId) return null;

  const handleCopy = (field: string, value: string) => {
    navigator.clipboard.writeText(value);
    setCopiedField(field);
    setTimeout(() => setCopiedField(null), 2000);
  };

  const handleReTest = async () => {
    if (!detail) return;
    setTesting(true);
    setTestFeedback(null);
    try {
      const res = await api.testS3BucketById(detail.id);
      setTestFeedback({ success: res.success, message: res.message });
      await loadDetail(detail.id);
      onTested();
    } catch (err: any) {
      setTestFeedback({ success: false, message: err.message || 'Bucket connection test failed.' });
    } finally {
      setTesting(false);
    }
  };

  const allTokens = detail ? [...detail.directTokens, ...detail.inheritedTokens] : [];

  return (
    <div
      className="fixed inset-0 z-50 overflow-y-auto bg-black/80 backdrop-blur-sm flex items-center justify-center p-3 sm:p-5 animate-in fade-in duration-200"
      onClick={onClose}
    >
      <div
        className="bg-slate-900 border border-slate-800 rounded-2xl w-full max-w-4xl shadow-2xl overflow-hidden flex flex-col max-h-[92vh]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-6 py-4 bg-gradient-to-r from-slate-950 via-slate-900 to-slate-950 border-b border-slate-800 flex items-center justify-between">
          <div className="flex items-center space-x-3">
            <div className="p-2.5 rounded-xl bg-amber-500/15 border border-amber-500/30 text-amber-400">
              <Cloud className="h-5 w-5" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-base font-bold text-white font-mono">
                  {detail?.bucketName || 'Loading bucket...'}
                </h2>
                {detail?.isDefault && (
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-300 border border-amber-500/40">
                    SYSTEM DEFAULT
                  </span>
                )}
                {detail && (
                  <span
                    className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${
                      detail.isEnabled
                        ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40'
                        : 'bg-rose-500/15 text-rose-300 border-rose-500/40'
                    }`}
                  >
                    {detail.isEnabled ? 'ENABLED' : 'DISABLED'}
                  </span>
                )}
                {detail && (
                  <span
                    className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${
                      detail.isMapped
                        ? 'bg-cyan-500/15 text-cyan-300 border-cyan-500/40'
                        : 'bg-slate-800 text-slate-400 border-slate-700'
                    }`}
                  >
                    {detail.isMapped ? 'MAPPED' : 'UNMAPPED'}
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-400 mt-0.5">
                {detail?.displayName || detail?.description || 'Amazon S3 Storage Vault Inspector'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-5 text-xs">
          {loading ? (
            <div className="py-16 flex flex-col items-center justify-center space-y-3 text-slate-400">
              <Loader2 className="h-8 w-8 animate-spin text-amber-400" />
              <span>Loading full bucket telemetry & mappings...</span>
            </div>
          ) : error ? (
            <div className="p-4 rounded-xl bg-rose-950/50 border border-rose-500/40 text-rose-200 flex items-center space-x-2">
              <AlertCircle className="h-5 w-5 text-rose-400 shrink-0" />
              <span>{error}</span>
            </div>
          ) : detail ? (
            <>
              {/* Quick KPI Strip */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="bg-slate-950/70 border border-slate-800 rounded-xl p-3.5">
                  <div className="text-[10px] text-slate-500 uppercase font-semibold">AWS Region</div>
                  <div className="text-sm font-bold text-white font-mono mt-1">{detail.region}</div>
                  <div className="text-[10px] text-slate-400 mt-0.5">{detail.storageClass}</div>
                </div>
                <div className="bg-slate-950/70 border border-slate-800 rounded-xl p-3.5">
                  <div className="text-[10px] text-slate-500 uppercase font-semibold">Backups Stored</div>
                  <div className="text-sm font-bold text-emerald-400 font-mono mt-1">
                    {detail.backupCount} archive{detail.backupCount === 1 ? '' : 's'}
                  </div>
                  <div className="text-[10px] text-slate-400 mt-0.5">{formatBytes(detail.totalSizeBytes)}</div>
                </div>
                <div className="bg-slate-950/70 border border-slate-800 rounded-xl p-3.5">
                  <div className="text-[10px] text-slate-500 uppercase font-semibold">Mapped Entities</div>
                  <div className="text-sm font-bold text-cyan-400 font-mono mt-1">
                    {detail.mappedProjects.length} Project{detail.mappedProjects.length === 1 ? '' : 's'}
                  </div>
                  <div className="text-[10px] text-slate-400 mt-0.5">
                    {allTokens.length} Authorized Token{allTokens.length === 1 ? '' : 's'}
                  </div>
                </div>
                <div className="bg-slate-950/70 border border-slate-800 rounded-xl p-3.5">
                  <div className="text-[10px] text-slate-500 uppercase font-semibold">Default Prefix & Retention</div>
                  <div className="text-sm font-bold text-amber-300 font-mono mt-1 truncate">
                    /{detail.defaultPrefix}
                  </div>
                  <div className="text-[10px] text-slate-400 mt-0.5">
                    {detail.retentionDays ? `${detail.retentionDays} days policy` : 'No fixed retention'}
                  </div>
                </div>
              </div>

              {/* Auth Mode & AWS Credentials Card */}
              <div className="bg-slate-950/60 border border-slate-800 rounded-2xl p-4 space-y-3">
                <div className="flex items-center justify-between border-b border-slate-800/80 pb-2.5">
                  <div className="flex items-center space-x-2 font-bold text-white uppercase tracking-wider">
                    {detail.useIamRole ? (
                      <ShieldCheck className="h-4 w-4 text-indigo-400" />
                    ) : (
                      <Key className="h-4 w-4 text-amber-400" />
                    )}
                    <span>Authentication & AWS Credential Profile</span>
                  </div>
                  <span
                    className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold border ${
                      detail.useIamRole
                        ? 'bg-indigo-500/15 text-indigo-300 border-indigo-500/40'
                        : 'bg-amber-500/15 text-amber-300 border-amber-500/40'
                    }`}
                  >
                    {detail.useIamRole ? '🛡️ IAM Roles Mode: ON' : '🔑 IAM Roles Mode: OFF (Access Keys)'}
                  </span>
                </div>

                {detail.useIamRole ? (
                  <div className="p-3 rounded-xl bg-indigo-950/30 border border-indigo-800/40 text-indigo-200 text-[11px] leading-relaxed">
                    This bucket authenticates exclusively via attached <b>AWS IAM Roles</b> (EC2 Instance Profile, ECS Task Role, or EKS IRSA). No static Access Key ID or Secret Access Key is stored.
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 font-mono text-[11px]">
                    <div className="p-3 rounded-xl bg-slate-900 border border-slate-800 flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="font-sans text-[10px] text-slate-500 font-semibold uppercase">
                          AWS Access Key ID
                        </div>
                        <div className="text-slate-200 mt-1 truncate">
                          {detail.hasAccessKeyId
                            ? revealAccessKey
                              ? detail.awsAccessKeyId
                              : detail.awsAccessKeyIdMasked
                            : <span className="text-slate-500 italic font-sans">Inheriting Global System Key</span>}
                        </div>
                      </div>
                      {detail.hasAccessKeyId && isAdmin && (
                        <div className="flex items-center space-x-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => setRevealAccessKey((prev) => !prev)}
                            className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300"
                            title={revealAccessKey ? 'Hide Access Key ID' : 'Reveal Access Key ID'}
                          >
                            {revealAccessKey ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                          </button>
                          {detail.awsAccessKeyId && (
                            <button
                              type="button"
                              onClick={() => handleCopy('accessKeyId', detail.awsAccessKeyId!)}
                              className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300"
                              title="Copy Access Key ID"
                            >
                              {copiedField === 'accessKeyId' ? (
                                <Check className="h-3.5 w-3.5 text-emerald-400" />
                              ) : (
                                <Copy className="h-3.5 w-3.5" />
                              )}
                            </button>
                          )}
                        </div>
                      )}
                    </div>

                    <div className="p-3 rounded-xl bg-slate-900 border border-slate-800 flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="font-sans text-[10px] text-slate-500 font-semibold uppercase">
                          AWS Secret Access Key
                        </div>
                        <div className="text-slate-200 mt-1 truncate">
                          {detail.hasSecretKey
                            ? detail.awsSecretAccessKeyMasked
                            : <span className="text-slate-500 italic font-sans">Inheriting Global System Secret</span>}
                        </div>
                      </div>
                      <span className="font-sans text-[10px] px-2 py-0.5 rounded bg-slate-800 text-slate-400 border border-slate-700 shrink-0">
                        Encrypted
                      </span>
                    </div>
                  </div>
                )}

                {detail.endpointUrl && (
                  <div className="text-[11px] text-slate-400 font-mono">
                    Custom S3 Endpoint: <span className="text-cyan-300">{detail.endpointUrl}</span>
                  </div>
                )}
              </div>

              {/* Connectivity & Health Diagnostics */}
              <div className="bg-slate-950/60 border border-slate-800 rounded-2xl p-4 space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-800/80 pb-2.5">
                  <div className="flex items-center space-x-2 font-bold text-white uppercase tracking-wider">
                    <Activity className="h-4 w-4 text-emerald-400" />
                    <span>Live S3 Connectivity & Health</span>
                  </div>
                  {isAdmin && (
                    <button
                      type="button"
                      onClick={handleReTest}
                      disabled={testing}
                      className="inline-flex items-center space-x-1.5 px-3 py-1.5 rounded-xl bg-emerald-950/60 hover:bg-emerald-900/70 text-emerald-300 border border-emerald-700/60 text-xs font-semibold transition-colors disabled:opacity-50"
                    >
                      {testing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
                      <span>{testing ? 'Testing S3...' : 'Run Live S3 Check'}</span>
                    </button>
                  )}
                </div>

                {testFeedback && (
                  <div
                    className={`p-3 rounded-xl border flex items-start space-x-2 ${
                      testFeedback.success
                        ? 'bg-emerald-950/40 border-emerald-500/40 text-emerald-200'
                        : 'bg-rose-950/40 border-rose-500/40 text-rose-200'
                    }`}
                  >
                    {testFeedback.success ? (
                      <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0 mt-0.5" />
                    ) : (
                      <AlertCircle className="h-4 w-4 text-rose-400 shrink-0 mt-0.5" />
                    )}
                    <span>{testFeedback.message}</span>
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-[11px]">
                  <div>
                    <span className="text-slate-500">Test Status:</span>{' '}
                    <span
                      className={`font-bold ${
                        detail.lastTestStatus === 'VERIFIED'
                          ? 'text-emerald-400'
                          : detail.lastTestStatus === 'FAILED'
                          ? 'text-rose-400'
                          : 'text-slate-400'
                      }`}
                    >
                      {detail.lastTestStatus}
                    </span>
                  </div>
                  <div className="sm:col-span-2">
                    <span className="text-slate-500">Last Tested:</span>{' '}
                    <span className="text-slate-300 font-mono">
                      {detail.lastTestedAt ? formatTimestamp(detail.lastTestedAt) : 'Never tested'}
                    </span>
                  </div>
                </div>
                {detail.lastTestMessage && (
                  <div className="p-2.5 rounded-lg bg-slate-900 border border-slate-800 text-[11px] text-slate-300 font-mono">
                    {detail.lastTestMessage}
                  </div>
                )}
              </div>

              {/* Mapped Projects & API Tokens Grid */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {/* Mapped Projects */}
                <div className="bg-slate-950/60 border border-slate-800 rounded-2xl p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center space-x-2 font-bold text-white uppercase tracking-wider">
                      <FolderGit2 className="h-4 w-4 text-cyan-400" />
                      <span>Mapped Projects ({detail.mappedProjects.length})</span>
                    </div>
                  </div>
                  {detail.mappedProjects.length === 0 ? (
                    <div className="p-4 rounded-xl bg-slate-900/40 border border-slate-800 text-slate-500 italic text-center">
                      No projects are explicitly mapped to this bucket.
                    </div>
                  ) : (
                    <div className="space-y-2 max-h-48 overflow-y-auto pr-1">
                      {detail.mappedProjects.map((p) => (
                        <div
                          key={p.id}
                          className="p-2.5 rounded-xl bg-slate-900 border border-slate-800 flex items-center justify-between"
                        >
                          <div className="flex items-center space-x-2">
                            <span className="h-2 w-2 rounded-full bg-cyan-400" />
                            <span className="font-semibold text-white">{p.projectName}</span>
                          </div>
                          <span className="text-[10px] font-mono text-slate-400">
                            /{p.s3Prefix || 'backups'}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Mapped API Tokens */}
                <div className="bg-slate-950/60 border border-slate-800 rounded-2xl p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center space-x-2 font-bold text-white uppercase tracking-wider">
                      <Key className="h-4 w-4 text-amber-400" />
                      <span>Authorized API Tokens ({allTokens.length})</span>
                    </div>
                  </div>
                  {allTokens.length === 0 ? (
                    <div className="p-4 rounded-xl bg-slate-900/40 border border-slate-800 text-slate-500 italic text-center">
                      No API tokens bound to this bucket directly or via project inheritance.
                    </div>
                  ) : (
                    <div className="space-y-2 max-h-48 overflow-y-auto pr-1">
                      {allTokens.map((tk) => (
                        <div
                          key={tk.id}
                          className="p-2.5 rounded-xl bg-slate-900 border border-slate-800 flex items-center justify-between gap-2"
                        >
                          <div className="min-w-0">
                            <div className="font-semibold text-white truncate">{tk.name}</div>
                            <div className="text-[10px] font-mono text-slate-400">
                              {tk.keyPrefix} {tk.projectName ? `• ${tk.projectName}` : ''}
                            </div>
                          </div>
                          <span
                            className={`text-[9px] font-mono px-2 py-0.5 rounded-full border shrink-0 ${
                              tk.mappingType === 'DIRECT_OVERRIDE'
                                ? 'bg-amber-500/15 text-amber-300 border-amber-500/30'
                                : 'bg-cyan-500/15 text-cyan-300 border-cyan-500/30'
                            }`}
                          >
                            {tk.mappingType === 'DIRECT_OVERRIDE' ? 'Direct' : 'Inherited'}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              {/* Recent Backups Stored in Bucket */}
              <div className="bg-slate-950/60 border border-slate-800 rounded-2xl p-4 space-y-3">
                <div className="flex items-center space-x-2 font-bold text-white uppercase tracking-wider">
                  <HardDrive className="h-4 w-4 text-purple-400" />
                  <span>Recent Backup Archives Stored Here ({detail.recentBackups.length})</span>
                </div>
                {detail.recentBackups.length === 0 ? (
                  <div className="p-4 rounded-xl bg-slate-900/40 border border-slate-800 text-slate-500 italic text-center">
                    No backup telemetry records referencing "{detail.bucketName}" yet.
                  </div>
                ) : (
                  <div className="overflow-x-auto rounded-xl border border-slate-800">
                    <table className="w-full text-left text-[11px]">
                      <thead className="bg-slate-900 text-slate-400 border-b border-slate-800">
                        <tr>
                          <th className="py-2 px-3">Project / Host</th>
                          <th className="py-2 px-3">Archive File / S3 Key</th>
                          <th className="py-2 px-3">Size</th>
                          <th className="py-2 px-3">Status</th>
                          <th className="py-2 px-3 text-right">Timestamp</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-800/60 font-mono">
                        {detail.recentBackups.map((rb) => (
                          <tr key={rb.id} className="hover:bg-slate-900/40">
                            <td className="py-2 px-3 font-sans">
                              <div className="text-white font-semibold">{rb.projectName}</div>
                              <div className="text-[10px] text-slate-500 flex items-center space-x-1">
                                <Server className="h-2.5 w-2.5" />
                                <span>{rb.hostname || rb.serverId}</span>
                              </div>
                            </td>
                            <td className="py-2 px-3 text-slate-300 max-w-[260px] truncate" title={rb.s3Key || rb.zipFilename}>
                              {rb.s3Key || rb.zipFilename}
                            </td>
                            <td className="py-2 px-3 text-slate-300">
                              {rb.backupSizeHuman || formatBytes(rb.backupSizeBytes)}
                            </td>
                            <td className="py-2 px-3">
                              <span
                                className={`px-2 py-0.5 rounded-full text-[9px] font-bold ${
                                  rb.status === 'SUCCESS'
                                    ? 'bg-emerald-500/20 text-emerald-300'
                                    : 'bg-rose-500/20 text-rose-300'
                                }`}
                              >
                                {rb.status}
                              </span>
                            </td>
                            <td className="py-2 px-3 text-right text-slate-400">
                              {formatTimestamp(rb.createdAt)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              {/* Metadata Footer Strip */}
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 px-1">
                <span className="flex items-center space-x-1.5">
                  <Clock className="h-3.5 w-3.5" />
                  <span>Created by {detail.createdBy || 'system'} on {formatTimestamp(detail.createdAt)}</span>
                </span>
                <span>Last updated: {formatTimestamp(detail.updatedAt)}</span>
              </div>
            </>
          ) : null}
        </div>

        {/* Footer Actions */}
        <div className="px-6 py-4 bg-slate-950/90 border-t border-slate-800 flex items-center justify-between">
          <div>
            {isAdmin && detail && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onDelete(detail);
                }}
                className="inline-flex items-center space-x-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold text-rose-300 bg-rose-950/60 hover:bg-rose-900 border border-rose-800/60 transition-colors"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>Delete Bucket</span>
              </button>
            )}
          </div>

          <div className="flex items-center space-x-2.5">
            {isAdmin && detail && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onEdit(detail);
                }}
                className="inline-flex items-center space-x-1.5 px-4 py-2 rounded-xl text-xs font-bold bg-amber-500 hover:bg-amber-400 text-slate-950 transition-colors shadow-md"
              >
                <Edit2 className="h-3.5 w-3.5" />
                <span>Edit Bucket</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-300 bg-slate-800 hover:bg-slate-700 transition-colors"
            >
              Close
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
