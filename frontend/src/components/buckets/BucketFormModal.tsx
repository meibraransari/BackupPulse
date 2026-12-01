import React, { useState, useEffect } from 'react';
import {
  X,
  Cloud,
  ShieldCheck,
  Key,
  Eye,
  EyeOff,
  Save,
  Loader2,
  FolderGit2,
  Plus,
  Sparkles,
  CheckCircle2,
  AlertCircle,
  Lock,
  Globe,
  Database,
  Trash2,
} from 'lucide-react';
import { api } from '../../services/api';
import { S3BucketItem } from '../../types';

interface BucketFormModalProps {
  isOpen: boolean;
  bucket: S3BucketItem | null; // null = Create mode, S3BucketItem = Edit mode
  knownProjects: string[];
  onClose: () => void;
  onSaved: (message: string) => void;
}

const COMMON_AWS_REGIONS = [
  'ap-south-1',
  'ap-southeast-1',
  'ap-southeast-2',
  'ap-northeast-1',
  'us-east-1',
  'us-east-2',
  'us-west-1',
  'us-west-2',
  'eu-west-1',
  'eu-west-2',
  'eu-central-1',
  'ca-central-1',
  'me-south-1',
];

const STORAGE_CLASSES = [
  { value: 'STANDARD', label: 'STANDARD (Frequent Access)' },
  { value: 'STANDARD_IA', label: 'STANDARD_IA (Infrequent Access)' },
  { value: 'ONEZONE_IA', label: 'ONEZONE_IA (Single AZ)' },
  { value: 'INTELLIGENT_TIERING', label: 'INTELLIGENT_TIERING (Auto-Tier)' },
  { value: 'GLACIER', label: 'GLACIER (Archive Retrieval)' },
  { value: 'DEEP_ARCHIVE', label: 'DEEP_ARCHIVE (Long-Term Compliance)' },
];

export const BucketFormModal: React.FC<BucketFormModalProps> = ({
  isOpen,
  bucket,
  knownProjects,
  onClose,
  onSaved,
}) => {
  const isEdit = Boolean(bucket);

  const [bucketName, setBucketName] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [region, setRegion] = useState('ap-south-1');
  const [customRegionMode, setCustomRegionMode] = useState(false);
  const [defaultPrefix, setDefaultPrefix] = useState('backups');
  const [useIamRole, setUseIamRole] = useState(false);
  const [awsAccessKeyId, setAwsAccessKeyId] = useState('');
  const [awsSecretAccessKey, setAwsSecretAccessKey] = useState('');
  const [showAccessKey, setShowAccessKey] = useState(false);
  const [showSecretKey, setShowSecretKey] = useState(false);
  const [clearCredentials, setClearCredentials] = useState(false);
  const [endpointUrl, setEndpointUrl] = useState('');
  const [isEnabled, setIsEnabled] = useState(true);
  const [isDefault, setIsDefault] = useState(false);
  const [storageClass, setStorageClass] = useState('STANDARD');
  const [retentionDays, setRetentionDays] = useState<string>('');
  const [description, setDescription] = useState('');

  // Project mapping list
  const [mappedProjects, setMappedProjects] = useState<string[]>([]);
  const [newProjectInput, setNewProjectInput] = useState('');

  // UI state
  const [submitting, setSubmitting] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{ success: boolean; message: string } | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setFormError(null);
    setTestResult(null);
    setClearCredentials(false);
    setShowAccessKey(false);
    setShowSecretKey(false);
    setNewProjectInput('');

    if (bucket) {
      setBucketName(bucket.bucketName);
      setDisplayName(bucket.displayName || '');
      const reg = bucket.region || 'ap-south-1';
      setRegion(reg);
      setCustomRegionMode(!COMMON_AWS_REGIONS.includes(reg));
      setDefaultPrefix(bucket.defaultPrefix || 'backups');
      setUseIamRole(Boolean(bucket.useIamRole));
      setAwsAccessKeyId(bucket.awsAccessKeyId || '');
      setAwsSecretAccessKey(bucket.hasSecretKey ? '••••••••••••' : '');
      setEndpointUrl(bucket.endpointUrl || '');
      setIsEnabled(bucket.isEnabled);
      setIsDefault(bucket.isDefault);
      setStorageClass(bucket.storageClass || 'STANDARD');
      setRetentionDays(bucket.retentionDays ? String(bucket.retentionDays) : '');
      setDescription(bucket.description || '');
      setMappedProjects(bucket.mappedProjects?.map((p) => p.projectName) || []);
    } else {
      setBucketName('');
      setDisplayName('');
      setRegion('ap-south-1');
      setCustomRegionMode(false);
      setDefaultPrefix('backups');
      setUseIamRole(false);
      setAwsAccessKeyId('');
      setAwsSecretAccessKey('');
      setEndpointUrl('');
      setIsEnabled(true);
      setIsDefault(false);
      setStorageClass('STANDARD');
      setRetentionDays('');
      setDescription('');
      setMappedProjects([]);
    }
  }, [isOpen, bucket]);

  if (!isOpen) return null;

  const availableProjectsToAdd = knownProjects.filter(
    (p) => !mappedProjects.some((mp) => mp.toLowerCase() === p.toLowerCase())
  );

  const handleToggleProject = (proj: string) => {
    setMappedProjects((prev) =>
      prev.includes(proj) ? prev.filter((p) => p !== proj) : [...prev, proj]
    );
  };

  const handleAddCustomProject = () => {
    const clean = newProjectInput.trim();
    if (!clean) return;
    if (!mappedProjects.some((p) => p.toLowerCase() === clean.toLowerCase())) {
      setMappedProjects((prev) => [...prev, clean]);
    }
    setNewProjectInput('');
  };

  const handleTestConnectivity = async () => {
    if (!bucketName.trim()) {
      setFormError('Enter a Bucket Name before testing connectivity.');
      return;
    }
    setTesting(true);
    setTestResult(null);
    setFormError(null);
    try {
      const res = await api.testS3Bucket(bucketName.trim().toLowerCase(), region.trim() || 'ap-south-1', {
        useIamRole,
        awsAccessKeyId: !useIamRole && !clearCredentials ? awsAccessKeyId.trim() : undefined,
        awsSecretAccessKey:
          !useIamRole && !clearCredentials && awsSecretAccessKey && !awsSecretAccessKey.startsWith('••••')
            ? awsSecretAccessKey.trim()
            : undefined,
        endpointUrl: endpointUrl.trim() || undefined,
        bucketId: bucket?.id,
      });
      setTestResult({ success: res.success, message: res.message });
    } catch (err: any) {
      setTestResult({ success: false, message: err.message || 'Bucket connection test failed.' });
    } finally {
      setTesting(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    const cleanName = bucketName.trim().toLowerCase();
    if (!cleanName || cleanName.length < 3) {
      setFormError('S3 Bucket Name must be at least 3 characters (lowercase DNS-compliant).');
      return;
    }

    setSubmitting(true);
    try {
      const payload: any = {
        bucketName: cleanName,
        displayName: displayName.trim() || undefined,
        region: region.trim() || 'ap-south-1',
        defaultPrefix: defaultPrefix.trim() || 'backups',
        useIamRole,
        endpointUrl: endpointUrl.trim() || undefined,
        isEnabled,
        isDefault,
        storageClass,
        retentionDays: retentionDays ? Number(retentionDays) : null,
        description: description.trim() || undefined,
        mappedProjects,
      };

      if (!useIamRole) {
        if (clearCredentials) {
          payload.clearCredentials = true;
        } else {
          if (awsAccessKeyId.trim()) payload.awsAccessKeyId = awsAccessKeyId.trim();
          if (awsSecretAccessKey.trim() && !awsSecretAccessKey.startsWith('••••')) {
            payload.awsSecretAccessKey = awsSecretAccessKey.trim();
          }
        }
      }

      if (isEdit && bucket) {
        const res = await api.updateS3Bucket(bucket.id, payload);
        onSaved(res.message);
      } else {
        const res = await api.createS3Bucket(payload);
        onSaved(res.message);
      }
      onClose();
    } catch (err: any) {
      setFormError(err.message || 'Failed to save S3 bucket.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 overflow-y-auto bg-black/80 backdrop-blur-sm flex items-center justify-center p-3 sm:p-5 animate-in fade-in duration-200"
      onClick={onClose}
    >
      <div
        className="bg-slate-900 border border-slate-800 rounded-2xl w-full max-w-3xl shadow-2xl overflow-hidden flex flex-col max-h-[92vh]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-6 py-4 bg-gradient-to-r from-amber-950/50 via-slate-950 to-slate-950 border-b border-slate-800 flex items-center justify-between">
          <div className="flex items-center space-x-3">
            <div className="p-2.5 rounded-xl bg-amber-500/15 border border-amber-500/30 text-amber-400">
              <Cloud className="h-5 w-5" />
            </div>
            <div>
              <div className="flex items-center space-x-2">
                <h2 className="text-base font-bold text-white tracking-tight">
                  {isEdit ? `Edit S3 Bucket: ${bucket?.bucketName}` : 'Add New Amazon S3 Bucket'}
                </h2>
                <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-amber-500/10 text-amber-300 border border-amber-500/30">
                  {isEdit ? 'Update Vault' : 'New Vault'}
                </span>
              </div>
              <p className="text-xs text-slate-400 mt-0.5">
                Configure AWS S3 bucket credentials, IAM Roles Mode, storage tier, and project mappings.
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

        {/* Form Body */}
        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-6 space-y-6 text-xs">
          {formError && (
            <div className="p-3.5 rounded-xl bg-rose-950/60 border border-rose-500/40 text-rose-200 flex items-center space-x-2.5">
              <AlertCircle className="h-4 w-4 text-rose-400 shrink-0" />
              <span>{formError}</span>
            </div>
          )}

          {testResult && (
            <div
              className={`p-3.5 rounded-xl border flex items-start space-x-2.5 ${
                testResult.success
                  ? 'bg-emerald-950/50 border-emerald-500/40 text-emerald-200'
                  : 'bg-rose-950/50 border-rose-500/40 text-rose-200'
              }`}
            >
              {testResult.success ? (
                <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0 mt-0.5" />
              ) : (
                <AlertCircle className="h-4 w-4 text-rose-400 shrink-0 mt-0.5" />
              )}
              <div className="leading-relaxed">{testResult.message}</div>
            </div>
          )}

          {/* Section 1: Bucket Identity & AWS Region */}
          <div className="bg-slate-950/50 border border-slate-800/80 rounded-2xl p-4 space-y-4">
            <div className="flex items-center space-x-2 text-xs font-bold text-white uppercase tracking-wider">
              <Database className="h-4 w-4 text-amber-400" />
              <span>1. Bucket Identity & Region</span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-slate-300 font-semibold mb-1.5">
                  AWS S3 Bucket Name *
                </label>
                <input
                  type="text"
                  required
                  placeholder="e.g. backuppulse-prod-ap-south"
                  value={bucketName}
                  onChange={(e) => setBucketName(e.target.value.toLowerCase().replace(/\s+/g, '-'))}
                  className="w-full px-3.5 py-2 rounded-xl bg-slate-900 border border-slate-700 text-white font-mono focus:outline-none focus:border-amber-500"
                />
                <p className="text-[10px] text-slate-500 mt-1">
                  Exact globally unique AWS S3 bucket identifier (lowercase).
                </p>
              </div>

              <div>
                <label className="block text-slate-300 font-semibold mb-1.5">
                  Friendly Display Name (Optional)
                </label>
                <input
                  type="text"
                  placeholder="e.g. Production Mumbai Primary Vault"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  className="w-full px-3.5 py-2 rounded-xl bg-slate-900 border border-slate-700 text-white focus:outline-none focus:border-amber-500"
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="text-slate-300 font-semibold">AWS Region *</label>
                  <button
                    type="button"
                    onClick={() => setCustomRegionMode((prev) => !prev)}
                    className="text-[10px] text-amber-400 hover:text-amber-300 font-medium"
                  >
                    {customRegionMode ? 'Select from presets' : 'Enter custom region'}
                  </button>
                </div>
                {customRegionMode ? (
                  <input
                    type="text"
                    required
                    placeholder="e.g. ap-south-2 or us-gov-west-1"
                    value={region}
                    onChange={(e) => setRegion(e.target.value)}
                    className="w-full px-3.5 py-2 rounded-xl bg-slate-900 border border-slate-700 text-white font-mono focus:outline-none focus:border-amber-500"
                  />
                ) : (
                  <select
                    value={region}
                    onChange={(e) => setRegion(e.target.value)}
                    className="w-full px-3.5 py-2 rounded-xl bg-slate-900 border border-slate-700 text-white font-mono focus:outline-none focus:border-amber-500"
                  >
                    {COMMON_AWS_REGIONS.map((r) => (
                      <option key={r} value={r}>
                        {r}
                      </option>
                    ))}
                  </select>
                )}
              </div>

              <div>
                <label className="block text-slate-300 font-semibold mb-1.5">
                  Default Object Folder Prefix
                </label>
                <input
                  type="text"
                  placeholder="backups"
                  value={defaultPrefix}
                  onChange={(e) => setDefaultPrefix(e.target.value)}
                  className="w-full px-3.5 py-2 rounded-xl bg-slate-900 border border-slate-700 text-white font-mono focus:outline-none focus:border-amber-500"
                />
              </div>

              <div>
                <label className="block text-slate-300 font-semibold mb-1.5">
                  S3 Storage Class
                </label>
                <select
                  value={storageClass}
                  onChange={(e) => setStorageClass(e.target.value)}
                  className="w-full px-3.5 py-2 rounded-xl bg-slate-900 border border-slate-700 text-white focus:outline-none focus:border-amber-500"
                >
                  {STORAGE_CLASSES.map((sc) => (
                    <option key={sc.value} value={sc.value}>
                      {sc.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-slate-300 font-semibold mb-1.5">
                  Lifecycle Retention Days (Optional)
                </label>
                <input
                  type="number"
                  min={1}
                  max={3650}
                  placeholder="e.g. 30, 90, 365"
                  value={retentionDays}
                  onChange={(e) => setRetentionDays(e.target.value)}
                  className="w-full px-3.5 py-2 rounded-xl bg-slate-900 border border-slate-700 text-white font-mono focus:outline-none focus:border-amber-500"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-slate-300 font-semibold mb-1.5">
                  Custom S3 Endpoint URL (Optional — MinIO / Wasabi / R2)
                </label>
                <input
                  type="url"
                  placeholder="https://s3.compatible-endpoint.com (blank for AWS S3)"
                  value={endpointUrl}
                  onChange={(e) => setEndpointUrl(e.target.value)}
                  className="w-full px-3.5 py-2 rounded-xl bg-slate-900 border border-slate-700 text-white font-mono focus:outline-none focus:border-amber-500"
                />
              </div>

              <div>
                <label className="block text-slate-300 font-semibold mb-1.5">
                  Description / Governance Notes
                </label>
                <input
                  type="text"
                  placeholder="e.g. Encrypted production database archives"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  className="w-full px-3.5 py-2 rounded-xl bg-slate-900 border border-slate-700 text-white focus:outline-none focus:border-amber-500"
                />
              </div>
            </div>

            {/* Status & Default Toggles */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
              <label className="flex items-center justify-between p-3 rounded-xl bg-slate-900 border border-slate-800 cursor-pointer hover:border-slate-700 transition-colors">
                <div>
                  <div className="font-semibold text-white">Bucket Status</div>
                  <div className="text-[10px] text-slate-400">
                    Disabled buckets reject new presigned upload URLs
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setIsEnabled((prev) => !prev)}
                  className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors ${
                    isEnabled ? 'bg-emerald-600' : 'bg-slate-700'
                  }`}
                >
                  <span
                    className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                      isEnabled ? 'translate-x-6' : 'translate-x-1'
                    }`}
                  />
                </button>
              </label>

              <label className="flex items-center justify-between p-3 rounded-xl bg-slate-900 border border-slate-800 cursor-pointer hover:border-slate-700 transition-colors">
                <div>
                  <div className="font-semibold text-white">System Default Vault</div>
                  <div className="text-[10px] text-slate-400">
                    Fallback bucket when token/project has no explicit mapping
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setIsDefault((prev) => !prev)}
                  className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors ${
                    isDefault ? 'bg-amber-500' : 'bg-slate-700'
                  }`}
                >
                  <span
                    className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                      isDefault ? 'translate-x-6' : 'translate-x-1'
                    }`}
                  />
                </button>
              </label>
            </div>
          </div>

          {/* Section 2: IAM Roles Mode & AWS Credentials */}
          <div className="bg-slate-950/50 border border-slate-800/80 rounded-2xl p-4 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center space-x-2 text-xs font-bold text-white uppercase tracking-wider">
                <ShieldCheck className="h-4 w-4 text-emerald-400" />
                <span>2. Authentication Mode & AWS Credentials</span>
              </div>
              <span
                className={`text-[10px] font-mono px-2 py-0.5 rounded-full border ${
                  useIamRole
                    ? 'bg-indigo-500/15 text-indigo-300 border-indigo-500/30'
                    : 'bg-amber-500/15 text-amber-300 border-amber-500/30'
                }`}
              >
                {useIamRole ? 'IAM Roles Mode (Prod)' : 'Explicit Access Keys'}
              </span>
            </div>

            {/* Mode Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => setUseIamRole(false)}
                className={`p-3.5 rounded-xl border text-left transition-all ${
                  !useIamRole
                    ? 'bg-amber-500/10 border-amber-500/60 ring-1 ring-amber-500/30'
                    : 'bg-slate-900/60 border-slate-800 hover:border-slate-700'
                }`}
              >
                <div className="flex items-center space-x-2 font-bold text-white">
                  <Key className={`h-4 w-4 ${!useIamRole ? 'text-amber-400' : 'text-slate-400'}`} />
                  <span>Explicit AWS Access Keys</span>
                </div>
                <p className="text-[11px] text-slate-400 mt-1">
                  Pass bucket-specific AWS Access Key ID & Secret Access Key (DEV / QA / UAT or cross-account).
                </p>
              </button>

              <button
                type="button"
                onClick={() => setUseIamRole(true)}
                className={`p-3.5 rounded-xl border text-left transition-all ${
                  useIamRole
                    ? 'bg-indigo-500/10 border-indigo-500/60 ring-1 ring-indigo-500/30'
                    : 'bg-slate-900/60 border-slate-800 hover:border-slate-700'
                }`}
              >
                <div className="flex items-center space-x-2 font-bold text-white">
                  <ShieldCheck className={`h-4 w-4 ${useIamRole ? 'text-indigo-400' : 'text-slate-400'}`} />
                  <span>IAM Roles Mode (No Static Keys)</span>
                </div>
                <p className="text-[11px] text-slate-400 mt-1">
                  Production-hardened: relies solely on attached EC2 Instance Profile, ECS Task Role, or EKS IRSA.
                </p>
              </button>
            </div>

            {!useIamRole ? (
              <div className="space-y-3 pt-1">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-slate-300 font-semibold mb-1.5">
                      AWS Access Key ID
                    </label>
                    <div className="relative">
                      <input
                        type={showAccessKey ? 'text' : 'password'}
                        placeholder="AKIAIOSFODNN7EXAMPLE (or leave blank for global key)"
                        value={clearCredentials ? '' : awsAccessKeyId}
                        disabled={clearCredentials}
                        onChange={(e) => setAwsAccessKeyId(e.target.value)}
                        className="w-full pl-3.5 pr-10 py-2 rounded-xl bg-slate-900 border border-slate-700 text-white font-mono focus:outline-none focus:border-amber-500 disabled:opacity-50"
                      />
                      <button
                        type="button"
                        onClick={() => setShowAccessKey((prev) => !prev)}
                        className="absolute right-3 top-2 text-slate-400 hover:text-white"
                        title="Toggle Access Key visibility"
                      >
                        {showAccessKey ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                      </button>
                    </div>
                  </div>

                  <div>
                    <label className="block text-slate-300 font-semibold mb-1.5">
                      AWS Secret Access Key
                    </label>
                    <div className="relative">
                      <input
                        type={showSecretKey ? 'text' : 'password'}
                        placeholder={isEdit && bucket?.hasSecretKey ? '•••••••••••• (leave unchanged to keep stored)' : 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY'}
                        value={clearCredentials ? '' : awsSecretAccessKey}
                        disabled={clearCredentials}
                        onChange={(e) => setAwsSecretAccessKey(e.target.value)}
                        className="w-full pl-3.5 pr-10 py-2 rounded-xl bg-slate-900 border border-slate-700 text-white font-mono focus:outline-none focus:border-amber-500 disabled:opacity-50"
                      />
                      <button
                        type="button"
                        onClick={() => setShowSecretKey((prev) => !prev)}
                        className="absolute right-3 top-2 text-slate-400 hover:text-white"
                        title="Toggle Secret Key visibility"
                      >
                        {showSecretKey ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                      </button>
                    </div>
                  </div>
                </div>

                {isEdit && (bucket?.hasAccessKeyId || bucket?.hasSecretKey) && (
                  <div className="flex items-center justify-between px-3 py-2 rounded-lg bg-slate-900 border border-slate-800">
                    <span className="text-[11px] text-slate-400 flex items-center space-x-1.5">
                      <Lock className="h-3.5 w-3.5 text-emerald-400" />
                      <span>Stored secret key is encrypted/masked on server. Leave masked to keep unchanged.</span>
                    </span>
                    <button
                      type="button"
                      onClick={() => setClearCredentials((prev) => !prev)}
                      className={`text-[11px] font-semibold px-2 py-1 rounded border transition-colors ${
                        clearCredentials
                          ? 'bg-rose-500/20 text-rose-300 border-rose-500/40'
                          : 'bg-slate-800 text-slate-300 border-slate-700 hover:text-rose-300'
                      }`}
                    >
                      {clearCredentials ? 'Undo Clear Keys' : 'Clear Saved Keys'}
                    </button>
                  </div>
                )}
              </div>
            ) : (
              <div className="p-3.5 rounded-xl bg-indigo-950/30 border border-indigo-800/50 text-indigo-200 flex items-start space-x-2.5">
                <Globe className="h-4 w-4 text-indigo-400 shrink-0 mt-0.5" />
                <div className="text-[11px] leading-relaxed">
                  <b>IAM Roles Mode Active:</b> Static AWS Access Key ID & Secret Access Key are bypassed for this bucket. AWS SDK v3 automatically resolves temporary STS credentials from the attached IAM role.
                </div>
              </div>
            )}
          </div>

          {/* Section 3: Project Mappings (Optional) */}
          <div className="bg-slate-950/50 border border-slate-800/80 rounded-2xl p-4 space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center space-x-2 text-xs font-bold text-white uppercase tracking-wider">
                <FolderGit2 className="h-4 w-4 text-cyan-400" />
                <span>3. Map Projects to This Bucket (Optional)</span>
              </div>
              <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-slate-800 text-slate-300 border border-slate-700">
                {mappedProjects.length > 0 ? `${mappedProjects.length} Mapped` : 'Unmapped'}
              </span>
            </div>

            <p className="text-[11px] text-slate-400">
              Map one or more projects so all API Tokens issued for those projects automatically upload to this bucket. Leave empty to keep this bucket <b>Unmapped</b> until assigned later.
            </p>

            {/* Quick Add / Select Project */}
            <div className="flex flex-col sm:flex-row gap-2">
              <div className="flex flex-1 space-x-2">
                <input
                  type="text"
                  placeholder="Type a project name (e.g. ecommerce-prod)..."
                  value={newProjectInput}
                  onChange={(e) => setNewProjectInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleAddCustomProject();
                    }
                  }}
                  className="flex-1 px-3 py-2 rounded-xl bg-slate-900 border border-slate-700 text-white focus:outline-none focus:border-cyan-500"
                />
                <button
                  type="button"
                  onClick={handleAddCustomProject}
                  className="px-3.5 py-2 rounded-xl bg-cyan-600/20 hover:bg-cyan-600/30 text-cyan-300 border border-cyan-500/40 font-semibold flex items-center space-x-1 transition-colors"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Add Project</span>
                </button>
              </div>
            </div>

            {/* Available Known Projects Pills */}
            {availableProjectsToAdd.length > 0 && (
              <div className="space-y-1.5">
                <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                  Quick Pick Discovered Projects:
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {availableProjectsToAdd.map((proj) => (
                    <button
                      key={proj}
                      type="button"
                      onClick={() => handleToggleProject(proj)}
                      className="inline-flex items-center space-x-1 px-2.5 py-1 rounded-lg bg-slate-900 hover:bg-cyan-950/50 border border-slate-800 hover:border-cyan-700/60 text-slate-300 hover:text-cyan-200 text-[11px] transition-colors"
                    >
                      <Plus className="h-3 w-3 text-cyan-400" />
                      <span>{proj}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Currently Selected Mapped Projects */}
            {mappedProjects.length > 0 && (
              <div className="pt-1 flex flex-wrap gap-2">
                {mappedProjects.map((proj) => (
                  <span
                    key={proj}
                    className="inline-flex items-center space-x-1.5 px-3 py-1 rounded-full bg-cyan-950/60 border border-cyan-600/40 text-cyan-200 text-xs font-medium"
                  >
                    <FolderGit2 className="h-3.5 w-3.5 text-cyan-400" />
                    <span>{proj}</span>
                    <button
                      type="button"
                      onClick={() => handleToggleProject(proj)}
                      className="text-cyan-400 hover:text-rose-400 ml-1"
                      title={`Unmap ${proj}`}
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </span>
                ))}
              </div>
            )}
          </div>
        </form>

        {/* Footer Actions */}
        <div className="px-6 py-4 bg-slate-950/90 border-t border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <button
            type="button"
            onClick={handleTestConnectivity}
            disabled={testing || submitting || !bucketName.trim()}
            className="inline-flex items-center justify-center space-x-1.5 px-4 py-2 rounded-xl text-xs font-semibold text-emerald-300 bg-emerald-950/50 hover:bg-emerald-900/60 border border-emerald-700/50 transition-colors disabled:opacity-40"
          >
            {testing ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Sparkles className="h-3.5 w-3.5" />
            )}
            <span>{testing ? 'Testing S3 Connection...' : 'Test Bucket Connection'}</span>
          </button>

          <div className="flex items-center justify-end space-x-2.5">
            <button
              type="button"
              onClick={onClose}
              disabled={submitting}
              className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-400 hover:text-white bg-slate-800/80 hover:bg-slate-800 transition-colors"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleSubmit}
              disabled={submitting}
              className="px-5 py-2 rounded-xl text-xs font-bold bg-amber-500 hover:bg-amber-400 text-slate-950 transition-colors flex items-center space-x-1.5 shadow-lg shadow-amber-950/40 disabled:opacity-50"
            >
              {submitting ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Save className="h-3.5 w-3.5" />
              )}
              <span>{submitting ? 'Saving...' : isEdit ? 'Update Bucket' : 'Create Bucket'}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
