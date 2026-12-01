import React, { useState } from 'react';
import { Trash2, ShieldAlert, X, Loader2, AlertTriangle, Info, Cloud } from 'lucide-react';
import { S3BucketItem } from '../../types';

interface BucketDeleteModalProps {
  isOpen: boolean;
  buckets: S3BucketItem[];
  onClose: () => void;
  onConfirm: () => Promise<void>;
}

export const BucketDeleteModal: React.FC<BucketDeleteModalProps> = ({
  isOpen,
  buckets,
  onClose,
  onConfirm,
}) => {
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!isOpen || buckets.length === 0) return null;

  const isBulk = buckets.length > 1;
  const totalMappedProjects = buckets.reduce((acc, b) => acc + (b.mappedProjects?.length || 0), 0);
  const totalDirectTokens = buckets.reduce((acc, b) => acc + (b.directTokens?.length || 0), 0);

  const handleConfirm = async () => {
    setDeleting(true);
    setError(null);
    try {
      await onConfirm();
      onClose();
    } catch (err: any) {
      setError(err?.message || 'Failed to delete S3 bucket(s).');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 overflow-y-auto bg-black/80 backdrop-blur-sm flex items-center justify-center p-4 animate-in fade-in duration-200"
      onClick={onClose}
    >
      <div
        className="bg-slate-900 border border-slate-800 w-full max-w-lg rounded-2xl shadow-2xl overflow-hidden flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-6 py-4 bg-gradient-to-r from-rose-950/70 via-slate-950 to-slate-950 border-b border-rose-900/40 flex items-center justify-between">
          <div className="flex items-center space-x-3">
            <div className="p-2 rounded-xl border bg-rose-500/20 text-rose-400 border-rose-500/30">
              <Trash2 className="h-5 w-5" />
            </div>
            <div>
              <div className="flex items-center space-x-2">
                <h3 className="text-base font-bold text-white tracking-tight">
                  {isBulk ? `Delete ${buckets.length} Selected Buckets` : 'Delete S3 Bucket'}
                </h3>
                <span className="text-[10px] font-mono px-2 py-0.5 rounded-full border bg-rose-500/20 text-rose-300 border-rose-500/30">
                  Admin Action
                </span>
              </div>
              <p className="text-xs text-slate-400 mt-0.5">
                {isBulk ? 'Permanent bulk registry removal' : 'Permanent registry removal'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={deleting}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors disabled:opacity-50"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Content */}
        <div className="p-6 space-y-4 text-xs">
          <div className="p-3.5 rounded-xl border bg-rose-950/40 border-rose-800/60 text-rose-200 flex items-start space-x-3">
            <ShieldAlert className="h-5 w-5 shrink-0 mt-0.5 text-rose-400" />
            <div className="space-y-1">
              <p className="font-semibold text-slate-200">Confirmation Required</p>
              <p className="text-slate-300 text-[11px] leading-relaxed">
                {isBulk
                  ? `You are about to permanently remove ${buckets.length} S3 bucket configuration(s) from BackupPulse. Any project mappings or token overrides pointing to these buckets will also be detached (existing files in AWS S3 itself are NOT deleted).`
                  : `You are about to permanently remove "${buckets[0].bucketName}" from BackupPulse. Associated project mappings and token overrides will revert to the system default bucket (existing files in AWS S3 itself are NOT deleted).`}
              </p>
            </div>
          </div>

          {/* Summary Details Card */}
          <div className="bg-slate-950/80 rounded-xl border border-slate-800/90 p-4 space-y-2.5 text-[11px]">
            <div className="text-slate-400 font-semibold uppercase text-[10px] tracking-wider">
              Target Bucket{isBulk ? 's' : ''} ({buckets.length})
            </div>
            <div className="max-h-36 overflow-y-auto space-y-1.5 pr-1">
              {buckets.map((b) => (
                <div
                  key={b.id}
                  className="flex items-center justify-between p-2 rounded-lg bg-slate-900 border border-slate-800 font-mono"
                >
                  <div className="flex items-center space-x-2 min-w-0">
                    <Cloud className="h-3.5 w-3.5 text-amber-400 shrink-0" />
                    <span className="text-white truncate">{b.bucketName}</span>
                  </div>
                  <span className="text-slate-400 text-[10px] shrink-0">{b.region}</span>
                </div>
              ))}
            </div>

            {(totalMappedProjects > 0 || totalDirectTokens > 0) && (
              <div className="pt-2 border-t border-slate-800/80 flex items-center justify-between text-amber-300">
                <span>Impacted Mappings to Detach:</span>
                <span className="font-mono font-bold">
                  {totalMappedProjects} project(s), {totalDirectTokens} token override(s)
                </span>
              </div>
            )}
          </div>

          <div className="text-[11px] text-slate-400 flex items-center space-x-1.5 px-1">
            <Info className="h-3.5 w-3.5 text-indigo-400 shrink-0" />
            <span>This action will be recorded in the immutable system audit log.</span>
          </div>

          {error && (
            <div className="p-3 rounded-lg bg-red-950/80 border border-red-800/60 text-red-300 text-xs flex items-center space-x-2">
              <AlertTriangle className="h-4 w-4 shrink-0 text-red-400" />
              <span>{error}</span>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-4 bg-slate-950/80 border-t border-slate-800 flex items-center justify-end space-x-3">
          <button
            type="button"
            onClick={onClose}
            disabled={deleting}
            className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-300 hover:text-white bg-slate-800 hover:bg-slate-700 transition-colors disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleConfirm}
            disabled={deleting}
            className="px-4 py-2 rounded-xl text-xs font-bold text-white bg-rose-600 hover:bg-rose-500 transition-colors flex items-center space-x-1.5 shadow-lg shadow-rose-950/40 disabled:opacity-50"
          >
            {deleting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Trash2 className="h-3.5 w-3.5" />}
            <span>{deleting ? 'Deleting...' : isBulk ? `Delete ${buckets.length} Buckets` : 'Delete Bucket'}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
