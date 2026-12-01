import {
  BackupFilters,
  BackupReport,
  DashboardStats,
  FleetSummary,
  HousekeepingStatus,
  NotificationLogItem,
  ProjectBreakdown,
  ServerFleetItem,
  ServerConfigItem,
  TrendItem,
  User,
  UserLoginLog,
  ApiKeyItem,
  ProjectStorageConfig,
  S3BucketItem,
  S3BucketDetail,
  S3BucketStats,
  S3BucketFilters,
  SlaHeatmapResponse,
  SystemSettingsResponse,
  AdminAuditLogItem,
  AuditStats,
  AuditQueryFilters,
  AuditLogsResponse,
  HourlyDistributionResponse,
  RsyncServer,
  RsyncRepository,
  RsyncJob,
  RsyncRun,
  RsyncActivityLog,
  RsyncDashboardStats,
  SshTestResult,
} from '../types';

const TOKEN_KEY = 'backup_monitor_auth_token';

export const authStorage = {
  getToken: () => localStorage.getItem(TOKEN_KEY),
  setToken: (token: string) => localStorage.setItem(TOKEN_KEY, token),
  clearToken: () => localStorage.removeItem(TOKEN_KEY),
};

async function request<T>(endpoint: string, options: RequestInit = {}): Promise<T> {
  const token = authStorage.getToken();
  const headers: Record<string, string> = {
    ...(options.body ? { 'Content-Type': 'application/json' } : {}),
    ...(options.headers as Record<string, string>),
  };

  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  const response = await fetch(endpoint, {
    ...options,
    headers,
  });

  if (response.status === 401) {
    authStorage.clearToken();
    window.location.reload();
    throw new Error('Session expired. Please log in again.');
  }

  if (!response.ok) {
    let errorMsg = `Error ${response.status}: ${response.statusText}`;
    try {
      const errJson = await response.json();
      if (errJson.message) errorMsg = errJson.message;
      else if (errJson.error) errorMsg = errJson.error;
    } catch {}
    throw new Error(errorMsg);
  }

  return response.json();
}

export const api = {
  // Auth
  async login(username: string, password: string): Promise<{ token: string; user: User }> {
    const res = await request<{ token: string; user: User }>('/api/v1/auth/login', {
      method: 'POST',
      body: JSON.stringify({ username, password }),
    });
    authStorage.setToken(res.token);
    return res;
  },

  async getCurrentUser(): Promise<{ user: User }> {
    return request<{ user: User }>('/api/v1/auth/me');
  },

  async updateProfile(data: {
    fullName?: string;
    email?: string;
    avatar?: string;
    currentPassword?: string;
    newPassword?: string;
  }): Promise<{ success: boolean; message: string; user: User }> {
    return request('/api/v1/auth/profile', {
      method: 'PUT',
      body: JSON.stringify(data),
    });
  },

  async getLoginLogs(params: { page?: number; limit?: number; status?: string; username?: string } = {}): Promise<{
    data: UserLoginLog[];
    pagination: { page: number; limit: number; total: number; totalPages: number };
  }> {
    const query = new URLSearchParams();
    if (params.page) query.append('page', String(params.page));
    if (params.limit) query.append('limit', String(params.limit));
    if (params.status && params.status !== 'ALL') query.append('status', params.status);
    if (params.username) query.append('username', params.username);
    return request(`/api/v1/auth/logins?${query.toString()}`);
  },

  // User Management (Admin)
  async getUsers(): Promise<User[]> {
    return request<User[]>('/api/v1/users');
  },

  async createUser(data: {
    username: string;
    password: string;
    fullName?: string;
    email?: string;
    role?: string;
    avatar?: string;
    isActive?: boolean;
    assignedProjects?: string[];
  }): Promise<{ success: boolean; user: User }> {
    return request('/api/v1/users', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },

  async updateUser(
    id: string,
    data: {
      fullName?: string;
      email?: string;
      role?: string;
      avatar?: string;
      isActive?: boolean;
      newPassword?: string;
      assignedProjects?: string[];
    }
  ): Promise<{ success: boolean; user: User }> {
    return request(`/api/v1/users/${id}`, {
      method: 'PUT',
      body: JSON.stringify(data),
    });
  },

  async deleteUser(id: string): Promise<{ success: boolean; message: string }> {
    return request(`/api/v1/users/${id}`, {
      method: 'DELETE',
    });
  },

  // Server Monitoring Configs (Dead Man's Snitch Mute/Unmute)
  async getServerConfigs(): Promise<ServerConfigItem[]> {
    return request<ServerConfigItem[]>('/api/v1/servers/configs');
  },

  async updateServerMonitoring(
    serverId: string,
    isMonitored: boolean,
    muteReason?: string,
    hostname?: string
  ): Promise<{ success: boolean; message: string; config: ServerConfigItem }> {
    return request(`/api/v1/servers/${serverId}/monitor`, {
      method: 'PATCH',
      body: JSON.stringify({ isMonitored, muteReason, hostname }),
    });
  },

  logout() {
    authStorage.clearToken();
  },

  // Dashboard stats
  async getDashboardStats(): Promise<DashboardStats> {
    return request<DashboardStats>('/api/v1/dashboard/stats');
  },

  async getDashboardTrends(days = 7): Promise<TrendItem[]> {
    return request<TrendItem[]>(`/api/v1/dashboard/trends?days=${days}`);
  },

  async getHourlyDistribution(params: {
    period?: '24h' | '7d' | '30d';
    timezoneOffset?: number;
    projectName?: string;
    serverId?: string;
  } = {}): Promise<HourlyDistributionResponse> {
    const q = new URLSearchParams();
    if (params.period) q.append('period', params.period);
    if (typeof params.timezoneOffset === 'number') q.append('timezoneOffset', String(params.timezoneOffset));
    if (params.projectName && params.projectName !== 'ALL') q.append('projectName', params.projectName);
    if (params.serverId && params.serverId !== 'ALL') q.append('serverId', params.serverId);
    return request<HourlyDistributionResponse>(`/api/v1/dashboard/hourly-distribution?${q.toString()}`);
  },

  async getSlaHeatmap(days = 365, projectName?: string, serverId?: string): Promise<SlaHeatmapResponse> {
    const params = new URLSearchParams();
    params.append('days', days.toString());
    if (projectName && projectName !== 'ALL') params.append('projectName', projectName);
    if (serverId && serverId !== 'ALL') params.append('serverId', serverId);
    return request<SlaHeatmapResponse>(`/api/v1/dashboard/heatmap?${params.toString()}`);
  },

  async getProjectBreakdown(): Promise<ProjectBreakdown[]> {
    return request<ProjectBreakdown[]>('/api/v1/dashboard/projects');
  },

  async getFleetData(params: { search?: string; status?: string } = {}): Promise<{
    fleet: ServerFleetItem[];
    summary: FleetSummary;
  }> {
    const query = new URLSearchParams();
    if (params.search) query.append('search', params.search);
    if (params.status && params.status !== 'ALL') query.append('status', params.status);
    return request<{ fleet: ServerFleetItem[]; summary: FleetSummary }>(`/api/v1/dashboard/fleet?${query.toString()}`);
  },

  async getFleetSummary(): Promise<FleetSummary> {
    const data = await this.getFleetData();
    return data.summary;
  },

  // Backups
  async getBackups(filters: Partial<BackupFilters>): Promise<{
    data: BackupReport[];
    pagination: { page: number; limit: number; total: number; totalPages: number };
  }> {
    const params = new URLSearchParams();
    if (filters.page) params.append('page', filters.page.toString());
    if (filters.limit) params.append('limit', filters.limit.toString());
    if (filters.projectName) params.append('projectName', filters.projectName);
    if (filters.serverId) params.append('serverId', filters.serverId);
    if (filters.status) params.append('status', filters.status);
    if (filters.backupType) params.append('backupType', filters.backupType);
    if (filters.search) params.append('search', filters.search);
    if (filters.isAnomaly !== undefined) params.append('isAnomaly', String(filters.isAnomaly));
    if (filters.availability && filters.availability !== 'ALL') params.append('availability', filters.availability);
    if (filters.startDate) params.append('startDate', filters.startDate);
    if (filters.endDate) params.append('endDate', filters.endDate);
    if (filters.hour !== undefined && filters.hour !== null) params.append('hour', filters.hour.toString());
    if (filters.period) params.append('period', filters.period);
    if (typeof filters.timezoneOffset === 'number') params.append('timezoneOffset', filters.timezoneOffset.toString());

    return request(`/api/v1/backups?${params.toString()}`);
  },

  async getBackupById(id: string): Promise<BackupReport> {
    return request<BackupReport>(`/api/v1/backups/${id}`);
  },

  async updateBackupStatus(id: string, status: string, resolutionNote?: string): Promise<BackupReport> {
    return request<BackupReport>(`/api/v1/backups/${id}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ status, resolutionNote }),
    });
  },

  async deleteBackup(id: string): Promise<{ success: boolean; message: string; id: string }> {
    return request<{ success: boolean; message: string; id: string }>(`/api/v1/backups/${id}`, {
      method: 'DELETE',
    });
  },

  async getProjects(): Promise<string[]> {
    return request<string[]>('/api/v1/backups/projects');
  },

  async getServers(): Promise<{ serverId: string; hostname: string }[]> {
    return request<{ serverId: string; hostname: string }[]>('/api/v1/backups/servers');
  },

  // Notifications
  async testGoogleChat(): Promise<{ success: boolean; message: string }> {
    return request<{ success: boolean; message: string }>('/api/v1/notifications/test-gchat', {
      method: 'POST',
      body: JSON.stringify({}),
    });
  },

  async testSmtp(): Promise<{ success: boolean; message: string }> {
    return request<{ success: boolean; message: string }>('/api/v1/notifications/test-smtp', {
      method: 'POST',
      body: JSON.stringify({}),
    });
  },

  async testEmail(): Promise<{ success: boolean; message: string }> {
    return request<{ success: boolean; message: string }>('/api/v1/notifications/test-email', {
      method: 'POST',
      body: JSON.stringify({}),
    });
  },

  async testSlack(): Promise<{ success: boolean; message: string }> {
    return request<{ success: boolean; message: string }>('/api/v1/notifications/test-slack', {
      method: 'POST',
      body: JSON.stringify({}),
    });
  },

  async testDiscord(): Promise<{ success: boolean; message: string }> {
    return request<{ success: boolean; message: string }>('/api/v1/notifications/test-discord', {
      method: 'POST',
      body: JSON.stringify({}),
    });
  },

  async testTelegram(): Promise<{ success: boolean; message: string }> {
    return request<{ success: boolean; message: string }>('/api/v1/notifications/test-telegram', {
      method: 'POST',
      body: JSON.stringify({}),
    });
  },

  async getNotificationStatus(): Promise<{
    instantAlerts?: { enabled: boolean };
    googleChat: { enabled: boolean; configured: boolean };
    email?: { enabled: boolean; configured: boolean; provider?: string; from?: string; to?: string };
    smtp: { enabled: boolean; configured: boolean; host: string; port: number; from: string; to: string };
    slack?: { enabled: boolean; configured: boolean };
    discord?: { enabled: boolean; configured: boolean };
    telegram?: { enabled: boolean; configured: boolean };
    cron: { expression: string; active: boolean };
  }> {
    return request('/api/v1/notifications/status');
  },

  async triggerDailyReport(): Promise<{
    success: boolean;
    message: string;
    channels?: Record<string, { success?: boolean; message?: string; attempted?: boolean }>;
  }> {
    return request<{
      success: boolean;
      message: string;
      channels?: Record<string, { success?: boolean; message?: string; attempted?: boolean }>;
    }>('/api/v1/notifications/trigger-daily-report', {
      method: 'POST',
      body: JSON.stringify({}),
    });
  },

  // API Key Management (Per-Server / Per-Project Tokens)
  async getApiKeys(): Promise<{ data: ApiKeyItem[] }> {
    return request<{ data: ApiKeyItem[] }>('/api/v1/api-keys');
  },

  async createApiKey(data: {
    name: string;
    serverId?: string;
    projectName?: string;
    s3Bucket?: string;
    s3Region?: string;
    expiresInDays?: number;
  }): Promise<{ success: boolean; message: string; key: string; apiKey: ApiKeyItem }> {
    return request('/api/v1/api-keys', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },

  async revokeApiKey(id: string): Promise<{ success: boolean; message: string; apiKey: ApiKeyItem }> {
    return request(`/api/v1/api-keys/${id}`, {
      method: 'DELETE',
    });
  },

  async deleteApiKey(id: string): Promise<{ success: boolean; message: string; id: string }> {
    return request(`/api/v1/api-keys/${id}/permanent`, {
      method: 'DELETE',
    });
  },

  async getNotificationLogs(params: { page?: number; limit?: number; channel?: string; status?: string; eventType?: string } = {}): Promise<{
    data: NotificationLogItem[];
    pagination: { page: number; limit: number; total: number; totalPages: number };
  }> {
    const query = new URLSearchParams();
    if (params.page) query.append('page', String(params.page));
    if (params.limit) query.append('limit', String(params.limit));
    if (params.channel && params.channel !== 'ALL') query.append('channel', params.channel);
    if (params.status && params.status !== 'ALL') query.append('status', params.status);
    if (params.eventType && params.eventType !== 'ALL') query.append('eventType', params.eventType);
    return request(`/api/v1/notifications/logs?${query.toString()}`);
  },

  // Housekeeping & Retention
  async getHousekeepingStatus(): Promise<HousekeepingStatus> {
    return request<HousekeepingStatus>('/api/v1/system/housekeeping');
  },

  async triggerCleanup(days?: number): Promise<{
    success: boolean;
    message: string;
    retentionDays: number;
    cutoffDate?: string;
    deletedBackupReports: number;
    deletedNotificationLogs: number;
  }> {
    return request('/api/v1/system/cleanup', {
      method: 'POST',
      body: JSON.stringify(days ? { days } : {}),
    });
  },

  // Export CSV
  async downloadExport(filters: Partial<BackupFilters>, format: 'csv' | 'json' = 'csv') {
    const token = authStorage.getToken();
    const params = new URLSearchParams();
    params.append('format', format);
    if (filters.projectName) params.append('projectName', filters.projectName);
    if (filters.serverId) params.append('serverId', filters.serverId);
    if (filters.status) params.append('status', filters.status);
    if (filters.backupType) params.append('backupType', filters.backupType);
    if (filters.isAnomaly !== undefined) params.append('isAnomaly', String(filters.isAnomaly));
    if (filters.availability && filters.availability !== 'ALL') params.append('availability', filters.availability);
    if (filters.startDate) params.append('startDate', filters.startDate);
    if (filters.endDate) params.append('endDate', filters.endDate);
    if (filters.hour !== undefined && filters.hour !== null) params.append('hour', filters.hour.toString());
    if (filters.period) params.append('period', filters.period);
    if (typeof filters.timezoneOffset === 'number') params.append('timezoneOffset', filters.timezoneOffset.toString());

    const response = await fetch(`/api/v1/backups/export?${params.toString()}`, {
      headers: {
        Authorization: `Bearer ${token}`,
      },
    });

    if (!response.ok) {
      throw new Error('Failed to generate export file');
    }

    const blob = await response.blob();
    const url = window.URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `backups_export_${new Date().toISOString().slice(0, 10)}.${format}`;
    document.body.appendChild(a);
    a.click();
    window.URL.revokeObjectURL(url);
    document.body.removeChild(a);
  },

  async getHealth(): Promise<{ status: string; uptime: number; database: string; swagger?: boolean }> {
    return request('/health');
  },

  // Dynamic System Settings
  async getSettings(): Promise<SystemSettingsResponse> {
    return request<SystemSettingsResponse>('/api/v1/settings');
  },

  async updateSettings(settings: Record<string, string>): Promise<{
    success: boolean;
    updatedCount: number;
    message: string;
  }> {
    return request('/api/v1/settings', {
      method: 'PATCH',
      body: JSON.stringify({ settings }),
    });
  },

  async testChannel(channel: 'google_chat' | 'slack' | 'discord' | 'telegram' | 'email' | 'aws_s3' | 's3'): Promise<{
    success: boolean;
    message: string;
  }> {
    return request('/api/v1/settings/test-channel', {
      method: 'POST',
      body: JSON.stringify({ channel }),
    });
  },

  // S3 Presigned URL Generation
  async getS3PresignedUrl(params: {
    filename: string;
    projectName?: string;
    serverName?: string;
    bucket?: string;
    contentType?: string;
    expiresIn?: number;
    prefix?: string;
    token?: string;
  }): Promise<{
    success: boolean;
    presignedUrl: string;
    key: string;
    bucket: string;
    region: string;
    projectName?: string;
    serverName?: string;
    resolutionSource?: string;
    expiresIn: number;
    uploadMethod: string;
    curlExample: string;
  }> {
    return request('/api/v1/storage/s3/presigned-url', {
      method: 'POST',
      body: JSON.stringify(params),
    });
  },

  // Multi-Bucket Project Storage Mappings (Option C Hierarchical Hybrid)
  async getProjectStorageConfigs(): Promise<{ success: boolean; data: ProjectStorageConfig[] }> {
    return request<{ success: boolean; data: ProjectStorageConfig[] }>('/api/v1/storage/projects');
  },

  async saveProjectStorageConfig(data: {
    projectName: string;
    s3Bucket: string;
    s3Region?: string;
    s3Prefix?: string;
    description?: string;
  }): Promise<{ success: boolean; data: ProjectStorageConfig; message: string }> {
    return request('/api/v1/storage/projects', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },

  async deleteProjectStorageConfig(id: string): Promise<{ success: boolean; message: string }> {
    return request(`/api/v1/storage/projects/${id}`, {
      method: 'DELETE',
    });
  },

  async testS3Bucket(
    bucket: string,
    region?: string,
    overrides?: {
      useIamRole?: boolean;
      awsAccessKeyId?: string;
      awsSecretAccessKey?: string;
      endpointUrl?: string;
      bucketId?: string;
    }
  ): Promise<{ success: boolean; message: string; details?: any }> {
    return request('/api/v1/storage/test-bucket', {
      method: 'POST',
      body: JSON.stringify({ bucket, region, ...(overrides || {}) }),
    });
  },

  // S3 Bucket Management Registry API
  async getS3Buckets(filters: S3BucketFilters = {}): Promise<{
    success: boolean;
    data: S3BucketItem[];
    stats: S3BucketStats;
  }> {
    const params = new URLSearchParams();
    if (filters.search) params.append('search', filters.search);
    if (filters.region && filters.region !== 'ALL') params.append('region', filters.region);
    if (filters.authMode && filters.authMode !== 'ALL') params.append('authMode', filters.authMode);
    if (filters.mappedStatus && filters.mappedStatus !== 'ALL') params.append('mappedStatus', filters.mappedStatus);
    if (filters.enabledStatus && filters.enabledStatus !== 'ALL') params.append('enabledStatus', filters.enabledStatus);
    if (filters.testStatus && filters.testStatus !== 'ALL') params.append('testStatus', filters.testStatus);
    if (filters.storageClass && filters.storageClass !== 'ALL') params.append('storageClass', filters.storageClass);
    if (filters.projectName && filters.projectName !== 'ALL') params.append('projectName', filters.projectName);
    if (filters.sortBy) params.append('sortBy', filters.sortBy);
    if (filters.sortOrder) params.append('sortOrder', filters.sortOrder);

    return request<{ success: boolean; data: S3BucketItem[]; stats: S3BucketStats }>(
      `/api/v1/storage/buckets?${params.toString()}`
    );
  },

  async getS3BucketById(id: string): Promise<{ success: boolean; data: S3BucketDetail }> {
    return request<{ success: boolean; data: S3BucketDetail }>(`/api/v1/storage/buckets/${id}`);
  },

  async createS3Bucket(payload: {
    bucketName: string;
    displayName?: string;
    region?: string;
    defaultPrefix?: string;
    useIamRole?: boolean;
    awsAccessKeyId?: string;
    awsSecretAccessKey?: string;
    endpointUrl?: string;
    isEnabled?: boolean;
    isDefault?: boolean;
    storageClass?: string;
    retentionDays?: number;
    description?: string;
    mappedProjects?: string[];
  }): Promise<{ success: boolean; data: S3BucketItem; message: string }> {
    return request('/api/v1/storage/buckets', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  async updateS3Bucket(
    id: string,
    payload: {
      bucketName?: string;
      displayName?: string;
      region?: string;
      defaultPrefix?: string;
      useIamRole?: boolean;
      awsAccessKeyId?: string;
      awsSecretAccessKey?: string;
      clearCredentials?: boolean;
      endpointUrl?: string;
      isEnabled?: boolean;
      isDefault?: boolean;
      storageClass?: string;
      retentionDays?: number | null;
      description?: string;
      mappedProjects?: string[];
    }
  ): Promise<{ success: boolean; data: S3BucketItem; message: string }> {
    return request(`/api/v1/storage/buckets/${id}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
  },

  async toggleS3Bucket(id: string, isEnabled: boolean): Promise<{ success: boolean; data: any; message: string }> {
    return request(`/api/v1/storage/buckets/${id}/toggle`, {
      method: 'PATCH',
      body: JSON.stringify({ isEnabled }),
    });
  },

  async testS3BucketById(id: string): Promise<{
    success: boolean;
    message: string;
    details?: any;
    lastTestStatus?: string;
    lastTestedAt?: string;
  }> {
    return request(`/api/v1/storage/buckets/${id}/test`, {
      method: 'POST',
      body: JSON.stringify({}),
    });
  },

  async deleteS3Bucket(id: string): Promise<{ success: boolean; message: string }> {
    return request(`/api/v1/storage/buckets/${id}`, {
      method: 'DELETE',
    });
  },

  async bulkDeleteS3Buckets(ids: string[]): Promise<{ success: boolean; deletedCount: number; message: string }> {
    return request('/api/v1/storage/buckets/bulk-delete', {
      method: 'POST',
      body: JSON.stringify({ ids }),
    });
  },

  async bulkToggleS3Buckets(ids: string[], isEnabled: boolean): Promise<{ success: boolean; updatedCount: number; message: string }> {
    return request('/api/v1/storage/buckets/bulk-toggle', {
      method: 'POST',
      body: JSON.stringify({ ids, isEnabled }),
    });
  },

  // Administrative Governance & Audit Logs
  async getAuditLogs(filters: Partial<AuditQueryFilters> = {}): Promise<AuditLogsResponse> {
    const params = new URLSearchParams();
    if (filters.page) params.append('page', filters.page.toString());
    if (filters.limit) params.append('limit', filters.limit.toString());
    if (filters.category && filters.category !== 'ALL') params.append('category', filters.category);
    if (filters.action && filters.action !== 'ALL') params.append('action', filters.action);
    if (filters.username && filters.username !== 'ALL') params.append('username', filters.username);
    if (filters.search) params.append('search', filters.search);
    if (filters.startDate) params.append('startDate', filters.startDate);
    if (filters.endDate) params.append('endDate', filters.endDate);
    if (filters.sortBy) params.append('sortBy', filters.sortBy);
    if (filters.sortOrder) params.append('sortOrder', filters.sortOrder);
    return request<AuditLogsResponse>(`/api/v1/audit-logs?${params.toString()}`);
  },

  async getAuditStats(): Promise<AuditStats> {
    return request<AuditStats>('/api/v1/audit-logs/stats');
  },

  async exportAuditLogs(filters: Partial<AuditQueryFilters> = {}): Promise<void> {
    const token = authStorage.getToken();
    const params = new URLSearchParams();
    if (filters.category && filters.category !== 'ALL') params.append('category', filters.category);
    if (filters.action && filters.action !== 'ALL') params.append('action', filters.action);
    if (filters.username && filters.username !== 'ALL') params.append('username', filters.username);
    if (filters.search) params.append('search', filters.search);
    if (filters.startDate) params.append('startDate', filters.startDate);
    if (filters.endDate) params.append('endDate', filters.endDate);

    const response = await fetch(`/api/v1/audit-logs/export?${params.toString()}`, {
      headers: {
        Authorization: `Bearer ${token}`,
      },
    });

    if (!response.ok) {
      throw new Error('Failed to generate audit export file');
    }

    const blob = await response.blob();
    const url = window.URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `governance_audit_logs_${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    window.URL.revokeObjectURL(url);
    document.body.removeChild(a);
  },

  // ============================================================================
  // Rsync & Disk Mirror API
  // ============================================================================
  async getRsyncDashboard(): Promise<RsyncDashboardStats> {
    return request<RsyncDashboardStats>('/api/v1/rsync/dashboard');
  },

  async getRsyncServers(): Promise<RsyncServer[]> {
    return request<RsyncServer[]>('/api/v1/rsync/servers');
  },

  async createRsyncServer(data: Partial<RsyncServer>): Promise<RsyncServer> {
    return request<RsyncServer>('/api/v1/rsync/servers', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },

  async updateRsyncServer(id: string, data: Partial<RsyncServer>): Promise<RsyncServer> {
    return request<RsyncServer>(`/api/v1/rsync/servers/${id}`, {
      method: 'PUT',
      body: JSON.stringify(data),
    });
  },

  async deleteRsyncServer(id: string): Promise<void> {
    return request<void>(`/api/v1/rsync/servers/${id}`, { method: 'DELETE' });
  },

  async bulkDeleteRsyncServers(ids: string[]): Promise<void> {
    return request<void>('/api/v1/rsync/servers/bulk-delete', {
      method: 'POST',
      body: JSON.stringify({ ids }),
    });
  },

  async testRsyncServer(id: string, logLevel: 'info' | 'debug' = 'info'): Promise<SshTestResult> {
    return request<SshTestResult>(
      `/api/v1/rsync/servers/${id}/test`,
      {
        method: 'POST',
        body: JSON.stringify({ logLevel }),
      }
    );
  },

  async testRsyncConnection(data: {
    serverId?: string;
    host: string;
    port?: number;
    username?: string;
    authType?: string;
    password?: string;
    sshPrivateKey?: string;
    logLevel?: 'info' | 'debug';
  }): Promise<SshTestResult> {
    return request<SshTestResult>(
      '/api/v1/rsync/servers/test-connection',
      {
        method: 'POST',
        body: JSON.stringify(data),
      }
    );
  },

  async getRsyncRepositories(): Promise<RsyncRepository[]> {
    return request<RsyncRepository[]>('/api/v1/rsync/repositories');
  },

  async createRsyncRepository(data: Partial<RsyncRepository>): Promise<RsyncRepository> {
    return request<RsyncRepository>('/api/v1/rsync/repositories', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },

  async updateRsyncRepository(id: string, data: Partial<RsyncRepository>): Promise<RsyncRepository> {
    return request<RsyncRepository>(`/api/v1/rsync/repositories/${id}`, {
      method: 'PUT',
      body: JSON.stringify(data),
    });
  },

  async deleteRsyncRepository(id: string): Promise<void> {
    return request<void>(`/api/v1/rsync/repositories/${id}`, { method: 'DELETE' });
  },

  async bulkDeleteRsyncRepositories(ids: string[]): Promise<void> {
    return request<void>('/api/v1/rsync/repositories/bulk-delete', {
      method: 'POST',
      body: JSON.stringify({ ids }),
    });
  },

  async refreshRsyncRepoSpace(id: string): Promise<RsyncRepository> {
    return request<RsyncRepository>(`/api/v1/rsync/repositories/${id}/refresh-space`, { method: 'POST' });
  },

  async getRsyncJobs(params: {
    search?: string;
    status?: string;
    strategy?: string;
    commandMode?: string;
    page?: number;
    limit?: number;
  } = {}): Promise<{ data: RsyncJob[]; pagination: { page: number; limit: number; total: number; totalPages: number } }> {
    const q = new URLSearchParams();
    if (params.search) q.append('search', params.search);
    if (params.status && params.status !== 'ALL') q.append('status', params.status);
    if (params.strategy && params.strategy !== 'ALL') q.append('strategy', params.strategy);
    if (params.commandMode && params.commandMode !== 'ALL') q.append('commandMode', params.commandMode);
    if (params.page) q.append('page', String(params.page));
    if (params.limit) q.append('limit', String(params.limit));
    return request<{ data: RsyncJob[]; pagination: { page: number; limit: number; total: number; totalPages: number } }>(
      `/api/v1/rsync/jobs?${q.toString()}`
    );
  },

  async createRsyncJob(data: Partial<RsyncJob>): Promise<RsyncJob> {
    return request<RsyncJob>('/api/v1/rsync/jobs', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },

  async updateRsyncJob(id: string, data: Partial<RsyncJob>): Promise<RsyncJob> {
    return request<RsyncJob>(`/api/v1/rsync/jobs/${id}`, {
      method: 'PUT',
      body: JSON.stringify(data),
    });
  },

  async deleteRsyncJob(id: string): Promise<void> {
    return request<void>(`/api/v1/rsync/jobs/${id}`, { method: 'DELETE' });
  },

  async bulkDeleteRsyncJobs(ids: string[]): Promise<void> {
    return request<void>('/api/v1/rsync/jobs/bulk-delete', {
      method: 'POST',
      body: JSON.stringify({ ids }),
    });
  },

  async runRsyncJob(id: string): Promise<RsyncRun> {
    return request<RsyncRun>(`/api/v1/rsync/jobs/${id}/run`, { method: 'POST' });
  },

  async dryRunRsyncJob(id: string): Promise<RsyncRun> {
    return request<RsyncRun>(`/api/v1/rsync/jobs/${id}/dry-run`, { method: 'POST' });
  },

  async getRsyncRuns(params: {
    jobId?: string;
    status?: string;
    runType?: string;
    search?: string;
    page?: number;
    limit?: number;
  } = {}): Promise<{ data: RsyncRun[]; pagination: { page: number; limit: number; total: number; totalPages: number } }> {
    const q = new URLSearchParams();
    if (params.jobId) q.append('jobId', params.jobId);
    if (params.status && params.status !== 'ALL') q.append('status', params.status);
    if (params.runType && params.runType !== 'ALL') q.append('runType', params.runType);
    if (params.search) q.append('search', params.search);
    if (params.page) q.append('page', String(params.page));
    if (params.limit) q.append('limit', String(params.limit));
    return request<{ data: RsyncRun[]; pagination: { page: number; limit: number; total: number; totalPages: number } }>(
      `/api/v1/rsync/runs?${q.toString()}`
    );
  },

  async getRsyncRunDetail(id: string): Promise<RsyncRun> {
    return request<RsyncRun>(`/api/v1/rsync/runs/${id}`);
  },

  async deleteRsyncRun(id: string): Promise<void> {
    return request<void>(`/api/v1/rsync/runs/${id}`, { method: 'DELETE' });
  },

  async bulkDeleteRsyncRuns(ids: string[]): Promise<void> {
    return request<void>('/api/v1/rsync/runs/bulk-delete', {
      method: 'POST',
      body: JSON.stringify({ ids }),
    });
  },

  async getRsyncActivityLogs(params: {
    page?: number;
    limit?: number;
    search?: string;
    action?: string;
    entityType?: string;
  } = {}): Promise<{
    data: RsyncActivityLog[];
    pagination: { page: number; limit: number; total: number; totalPages: number };
  }> {
    const q = new URLSearchParams();
    if (params.page) q.append('page', String(params.page));
    if (params.limit) q.append('limit', String(params.limit));
    if (params.search) q.append('search', params.search);
    if (params.action && params.action !== 'ALL') q.append('action', params.action);
    if (params.entityType && params.entityType !== 'ALL') q.append('entityType', params.entityType);
    return request<{
      data: RsyncActivityLog[];
      pagination: { page: number; limit: number; total: number; totalPages: number };
    }>(`/api/v1/rsync/activity-logs?${q.toString()}`);
  },
};

