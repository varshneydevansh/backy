import { loadInteractiveRegistryPages } from './interactiveRegistryLoading';
import { loadReusableSectionLibrary } from './reusableSectionLibraryLoading';
import { adminAuthPolicyPatch } from './adminAuthPolicyPatch';
import type { BlogPost, Page, Site, User } from '@/stores/mockStore';
import type { CanvasElement, CanvasSize } from '@/types/editor';
import { getLocalBackendOrigin, isLocalAdminDevHost, normalizeLocalBackendBase } from '@/lib/localBackendOrigin';
import { getActiveAdminSessionToken } from '@/lib/adminSessionToken';
import type {
  Comment,
  CommentStatus,
  CommentTargetType,
  Contact,
  SiteContactSavedList,
  SiteContactSavedListFilters,
  SiteNavigationConfig,
  SiteNavigationLayoutConfig,
  SiteRedirectRule,
  SiteSettings,
  ThemeConfig,
} from '@backy-cms/core';

type AdminSiteStatus = 'draft' | 'published' | 'scheduled' | 'archived';

export interface ApiSite {
  id: string;
  name: string;
  slug: string;
  description?: string | null;
  customDomain?: string | null;
  status?: AdminSiteStatus;
  isPublished?: boolean;
  theme?: ThemeConfig;
  settings?: SiteSettings;
  updatedAt?: string;
  createdAt?: string;
}

interface ApiListSitesResponse {
  success: boolean;
  data?: {
    sites: ApiSite[];
  };
  error?: {
    message?: string;
  };
}

interface ApiSiteResponse {
  success: boolean;
  data?: {
    site: ApiSite;
    pagesCopied?: number;
  };
  error?: {
    message?: string;
    details?: unknown;
    code?: string;
  };
}

export interface AdminSiteSettingsScope {
  schemaVersion: 'backy.site-settings-scope.v1';
  scope: {
    level: 'site';
    siteId: string;
    siteSlug: string;
    teamId: string | null;
    workspaceSettingsScope: 'global';
    siteSettingsScope: 'site';
  };
  siteSettings: SiteSettings;
  workspaceSettings: {
    deliveryMode?: 'managed-hosting' | 'custom-frontend';
    integrations?: Record<string, unknown>;
    authPolicy?: Record<string, unknown>;
  };
  effectiveSettings: {
    workspace?: Record<string, unknown>;
    site: SiteSettings;
  };
  frontendDatabaseCertification?: FrontendDatabaseCertificationHandoff;
  mediaStorageHandoff?: SettingsMediaStorageHandoff;
  endpoints: {
    workspaceSettings: string;
    siteSettings: string;
    siteDetail: string;
  };
}

interface ApiSiteSettingsScopeResponse {
  success: boolean;
  data?: {
    settings: AdminSiteSettingsScope;
  };
  error?: {
    message?: string;
  };
}

export interface AdminNavigationResolvedItem {
  id: string;
  type: 'page' | 'route' | 'url';
  label: string;
  title?: string;
  pageId?: string;
  slug?: string;
  path?: string;
  href?: string;
  target?: '_self' | '_blank';
  status?: string;
  isHomepage?: boolean;
  children: AdminNavigationResolvedItem[];
}

export interface AdminSiteNavigation {
  settings: SiteNavigationConfig;
  resolved: {
    primary: AdminNavigationResolvedItem[];
    footer: AdminNavigationResolvedItem[];
    layout: SiteNavigationLayoutConfig;
  };
}

interface ApiSiteNavigationResponse {
  success: boolean;
  data?: {
    site: Pick<ApiSite, 'id' | 'slug' | 'name'>;
    navigation: AdminSiteNavigation;
  };
  error?: {
    message?: string;
  };
}

export interface AdminSiteRedirects {
  rules: SiteRedirectRule[];
  conflicts?: AdminSiteRedirectConflict[];
  persisted?: boolean;
}

export interface AdminSiteRedirectConflict {
  index: number;
  ruleId?: string;
  from: string;
  to?: string;
  kind: 'source-route-conflict' | 'target-route-missing';
  severity: 'warning';
  message: string;
  route?: {
    type: 'page' | 'post' | 'dynamicList' | 'dynamicItem';
    id: string;
    path: string;
    title: string;
  };
}

interface ApiSiteRedirectsResponse {
  success: boolean;
  data?: {
    site: Pick<ApiSite, 'id' | 'slug' | 'name'>;
    redirects: AdminSiteRedirects;
  };
  error?: {
    message?: string;
  };
}

export type AdminSiteSeoSettings = SiteSettings['seo'];

export interface AdminSiteSeoPreviewRoute {
  type: 'dynamicList' | 'dynamicItem';
  title: string;
  description: string;
  canonical: string;
  sourceTitle: string;
  sourceDescription: string;
  variables: Record<string, string>;
}

export interface AdminSiteSeoPreview {
  supportedVariables: string[];
  routes: AdminSiteSeoPreviewRoute[];
}

export interface AdminSiteSeoCacheInvalidation {
  scope: string;
  reason: string;
  revision: string;
  createdAt: string;
}

interface ApiSiteSeoResponse {
  success: boolean;
  data?: {
    site: Pick<ApiSite, 'id' | 'slug' | 'name'>;
    seo: AdminSiteSeoSettings;
    preview?: AdminSiteSeoPreview;
    cacheInvalidation?: AdminSiteSeoCacheInvalidation;
  };
  error?: {
    message?: string;
  };
}

export interface AdminFrontendDesignResponse {
  site: Pick<ApiSite, 'id' | 'slug' | 'name' | 'customDomain'>;
  frontendDesign: NonNullable<SiteSettings['frontendDesign']>;
  endpoints: {
    admin: string;
    templates?: string;
    publicManifest: string;
  };
  templateRegistry?: {
    schemaVersion: string;
    status: NonNullable<SiteSettings['frontendDesign']>['status'];
    templateCount: number;
    supportedTypes: Array<NonNullable<SiteSettings['frontendDesign']>['templates'][number]['type']>;
    cloneField: string;
    cloneTargets: Record<string, string>;
    versionSummary?: {
      schemaVersion: string;
      ready: boolean;
      readyCount: number;
      templateCount: number;
      missingVersionCount: number;
      missingUpdatedAtCount: number;
      inactiveCount: number;
      latestUpdatedAt: string | null;
    };
    actionPlan?: {
      schemaVersion: string;
      status: string;
      recommendedNextAction: string;
      steps: string[];
    };
  };
  nextSteps: string[];
}

interface ApiSiteFrontendDesignResponse {
  success: boolean;
  data?: AdminFrontendDesignResponse;
  error?: {
    message?: string;
  };
}

export interface AdminCustomFrontendConnectionCheck {
  id: string;
  label: string;
  status: 'pass' | 'warning' | 'fail';
  detail: string;
}

export interface AdminCustomFrontendConnectionVerification {
  schemaVersion: 'backy.admin-custom-frontend-connection-check.v1';
  checkedAt: string;
  frontendUrl: string;
  probeUrl: string;
  status: 'ready' | 'warning' | 'failed';
  summary: {
    passed: number;
    warnings: number;
    failed: number;
    total: number;
  };
  expected: {
    apiBaseUrl: string;
    siteIdentifiers: string[];
    publicHosts: string[];
    requiredDomAttributes: string[];
    forbiddenPrivateEnv: string[];
  };
  checks: AdminCustomFrontendConnectionCheck[];
  probe: {
    schemaVersion: string | null;
    runtime: string | null;
    configured: {
      apiBaseUrl: string | null;
      siteId: string | null;
      sitePublicHost: string | null;
    };
    backy: {
      manifestReachable: boolean;
      manifestSchema: string | null;
      hasCustomFrontendHandoff: boolean;
      hasComponentApiContract: boolean;
      hasBlogChildStarterTemplates?: boolean;
      blogChildStarterTemplateCount?: number;
    };
    boundaries: {
      includesSecretValues: false | null;
      forbiddenEnvPresent: string[];
    };
    domContract: {
      requiredAttributes: string[];
    };
    controlPlane?: {
      schemaVersion: string | null;
      readOrder: string[];
    };
  } | null;
  smokeCommand: string;
}

interface ApiCustomFrontendConnectionResponse {
  success: boolean;
  data?: AdminCustomFrontendConnectionVerification;
  error?: {
    message?: string;
    details?: unknown;
    code?: string;
  };
}

export interface AdminCustomFrontendStarterExport {
  schemaVersion: 'backy.custom-frontend-starter-export.v1';
  generatedAt: string;
  site: {
    id: string;
    slug: string;
    name: string;
    primaryPublicHost: string;
    publicHosts: string[];
  };
  project: {
    recommendedName: string;
    sourceStarterPath: string;
    sourceStarterDescription: string;
    targetRuntime: string;
    domainOwner: string;
    starterExportFormat?: string;
    sourceStarterFileCount?: number;
    rootDirectory?: string;
    installCommand?: string;
    buildCommand?: string;
    devCommand?: string;
  };
  starterProject?: {
    schemaVersion: 'backy.custom-frontend-starter-project.v1';
    sourceRoot: string;
    exportFormat: string;
    rootDirectory: string;
    fileCount: number;
    generatedFiles: string[];
    copiedFiles: string[];
    materializerCommand?: string;
    installCommand: string;
    buildCommand: string;
    devCommand: string;
    deploymentTarget: string;
    domainOwner: string;
  };
  environment: {
    browserSafe: Record<string, string>;
    serverSide: Record<string, string>;
    forbiddenPrivateEnv: string[];
  };
  files: Array<{
    path: string;
    role: string;
    content: string;
    source?: string;
  }>;
  fileCount?: number;
  materializer?: {
    command: string;
    targetDirectoryPolicy: string;
    pathSafety: string;
  };
  preserveFiles: string[];
  readOrder: string[];
  verification: {
    adminVerifierEndpoint: string;
    adminVerifierSchema: string;
    frontendProbePath: string;
    frontendProbeSchema: string;
    requiredDomAttributes: string[];
    cliCommand: string;
  };
}

interface ApiCustomFrontendStarterResponse {
  success: boolean;
  data?: AdminCustomFrontendStarterExport;
  error?: {
    message?: string;
    details?: unknown;
    code?: string;
  };
}

export interface CollectionBindingPreset {
  [key: string]: unknown;
  id: string;
  name: string;
  collectionId: string;
  fieldKey: string;
  targetPath: string;
  sourcePath?: string;
  search?: string;
  filterField?: string;
  filterValue?: string;
  sortBy?: string;
  sortDirection?: 'asc' | 'desc';
  limit?: string;
  offset?: string;
  createdAt?: string;
  updatedAt: string;
  createdBy?: string | null;
  updatedBy?: string | null;
}

export interface CollectionBindingPresetState {
  site: { id: string; slug: string; name: string };
  presets: CollectionBindingPreset[];
}

interface ApiCollectionBindingPresetsResponse {
  success: boolean;
  data?: CollectionBindingPresetState;
  error?: {
    message?: string;
  };
}

export interface ReadinessCheck {
  id: string;
  category: 'site' | 'page' | 'seo' | 'navigation' | 'content' | 'media' | 'layout';
  label: string;
  status: 'pass' | 'fail' | 'notice';
  severity: 'error' | 'warning' | 'info';
  message: string;
  target?: {
    type: 'site' | 'page' | 'post' | 'collection' | 'media' | 'section';
    id: string;
    label?: string;
  };
  details?: Record<string, unknown>;
}

export interface SiteReadiness {
  site: {
    id: string;
    slug: string;
    name: string;
    status: AdminSiteStatus;
    isPublished: boolean;
  };
  score: number;
  statusLabel: 'ready' | 'needs-attention' | 'blocked';
  summary: {
    errors: number;
    warnings: number;
    notices: number;
    totalChecks: number;
    passedChecks: number;
    pages: number;
    publishedPages: number;
    posts: number;
    collections: number;
    media: number;
    reusableSections: number;
  };
  checks: ReadinessCheck[];
  pages: Array<{
    id: string;
    title: string;
    slug: string;
    path: string;
    status: AdminSiteStatus;
    isHomepage: boolean;
    canvasSize: CanvasSize;
    elementCount: number;
    score: number;
    statusLabel: 'ready' | 'needs-attention' | 'blocked';
    checks: ReadinessCheck[];
  }>;
  posts: Array<{
    id: string;
    title: string;
    slug: string;
    path: string;
    status: AdminSiteStatus;
    canvasSize: CanvasSize | null;
    elementCount: number;
    hasLegacyContent: boolean;
    score: number;
    statusLabel: 'ready' | 'needs-attention' | 'blocked';
    checks: ReadinessCheck[];
  }>;
}

export type PageReadiness = SiteReadiness['pages'][number];
export type BlogPostReadiness = SiteReadiness['posts'][number];

interface ApiSiteReadinessResponse {
  success: boolean;
  data?: {
    readiness: SiteReadiness;
  };
  error?: {
    message?: string;
  };
}

interface ApiPageReadinessResponse {
  success: boolean;
  data?: {
    readiness: PageReadiness;
  };
  error?: {
    message?: string;
  };
}

interface ApiBlogPostReadinessResponse {
  success: boolean;
  data?: {
    readiness: BlogPostReadiness;
  };
  error?: {
    message?: string;
  };
}

interface ApiPage {
  id: string;
  siteId: string;
  title: string;
  slug: string;
  description?: string | null;
  isHomepage?: boolean;
  parentId?: string | null;
  status?: AdminSiteStatus;
  scheduledAt?: string | null;
  content?: unknown;
  meta?: Record<string, unknown>;
  updatedAt?: string;
  createdAt?: string;
}

interface ApiListPagesResponse {
  success: boolean;
  data?: {
    pages: ApiPage[];
    pagination?: ApiPagination;
  };
  error?: {
    message?: string;
  };
}

interface ApiPageResponse {
  success: boolean;
  data?: {
    page: ApiPage;
    completionWarnings?: unknown;
  };
  error?: {
    code?: string;
    message?: string;
    details?: unknown;
  };
}

export interface ContentRevisionBranchMetadata {
  schemaVersion: 'backy.content-revision-branch-metadata.v1';
  source: 'admin-page-revisions-api' | 'admin-blog-revisions-api' | string;
  targetType: 'page' | 'post';
  position: number;
  total: number;
  order: 'newest-first' | string;
  branchId: string;
  branchLabel: string;
  branchLane: number;
  branchRole: 'trunk' | 'restore-checkpoint' | 'restore-branch' | string;
  chronologicalParentId: string | null;
  chronologicalChildId: string | null;
  restoreTargetRevisionId: string | null;
  restoreTargetPosition: number | null;
  restoreTargetInWindow?: boolean;
  restoreEdgeId: string | null;
  branchPointRevisionId?: string | null;
  inference?: {
    source?: string;
    lineageSource?: string;
    rollbackNotePattern?: string;
    confidence?: string;
    persistedFields?: string[];
    limitation?: string;
  };
}

interface ApiRevision {
  id: string;
  siteId: string;
  targetType: 'page' | 'post';
  targetId: string;
  snapshot: ApiPage | ApiBlogPost;
  note: string | null;
  parentRevisionId?: string | null;
  operation?: string | null;
  restoreTargetRevisionId?: string | null;
  metadata?: Record<string, unknown>;
  createdBy: string | null;
  createdAt: string;
  branchMetadata?: ContentRevisionBranchMetadata | null;
}

interface ApiRevisionListResponse {
  success: boolean;
  data?: {
    revisions: ApiRevision[];
    pagination?: ApiPagination;
  };
  error?: {
    message?: string;
  };
}

interface ApiPreviewResponse {
  success: boolean;
  data?: {
    previewToken: string;
    expiresAt: string;
    targetType: 'page' | 'post';
    targetId: string;
    hostedUrl?: string;
    renderUrl?: string;
    pageApiUrl?: string;
    postApiUrl?: string;
  };
  error?: {
    message?: string;
  };
}

interface ApiDeleteResponse {
  success: boolean;
  data?: {
    deleted: boolean;
    siteId: string;
    userId?: string;
  };
  error?: {
    message?: string;
  };
}

interface ApiUser {
  id: string;
  fullName: string;
  email: string;
  role: User['role'];
  status: User['status'];
  createdAt?: string;
  updatedAt?: string;
  lastActiveAt?: string | null;
  invitedAt?: string | null;
}

interface ApiListUsersResponse {
  success: boolean;
  data?: {
    users: ApiUser[];
    pagination?: ApiPagination;
  };
  error?: {
    message?: string;
  };
}

interface ApiUserResponse {
  success: boolean;
  data?: {
    user: ApiUser;
    invite?: AdminInviteToken | null;
    inviteDelivery?: AdminUserDeliveryResult | null;
  };
  invite?: AdminInviteToken | null;
  error?: {
    message?: string;
  };
}

interface ApiUserOwnershipTransferResponse {
  success: boolean;
  data?: {
    transfer: {
      previousOwner: ApiUser;
      newOwner: ApiUser;
    };
    users?: ApiUser[];
  };
  error?: {
    message?: string;
  };
}

export type AdminTeamRole = 'owner' | 'admin' | 'editor' | 'viewer';

export interface AdminTeamMember {
  id: string;
  teamId: string;
  userId: string;
  email: string;
  name: string;
  avatarUrl?: string | null;
  role: AdminTeamRole;
  joinedAt: string;
}

export interface AdminTeam {
  id: string;
  name: string;
  slug: string;
  ownerId?: string | null;
  avatarUrl?: string | null;
  createdAt: string;
  members: AdminTeamMember[];
  plan?: 'free' | 'pro' | 'enterprise';
  settings?: Record<string, unknown>;
  workspace?: {
    siteCount: number;
    publishedSiteCount: number;
    draftSiteCount: number;
    archivedSiteCount: number;
    sites: Array<{
      id: string;
      name: string;
      slug: string;
      customDomain?: string | null;
      status: string;
      updatedAt?: string | null;
    }>;
  };
}

interface ApiTeamResponse {
  success: boolean;
  data?: {
    team: AdminTeam;
  };
  error?: {
    code?: string;
    message?: string;
    details?: unknown;
  };
}

interface ApiListTeamsResponse {
  success: boolean;
  data?: {
    teams: AdminTeam[];
  };
  error?: {
    code?: string;
    message?: string;
    details?: unknown;
  };
}

interface ApiTeamMemberResponse {
  success: boolean;
  data?: {
    member: AdminTeamMember;
    invite?: AdminInviteToken | null;
    inviteDelivery?: AdminUserDeliveryResult | null;
  };
  error?: {
    code?: string;
    message?: string;
    details?: unknown;
  };
}

interface ApiTeamMemberDeleteResponse {
  success: boolean;
  data?: {
    removed: boolean;
  };
  error?: {
    code?: string;
    message?: string;
    details?: unknown;
  };
}

interface ApiBulkUsersResponse {
  success: boolean;
  data?: {
    action: 'delete' | 'updateStatus';
    updated: number;
    deleted: number;
    userIds: string[];
    users: ApiUser[];
    outcome: 'complete' | 'partial';
    completionWarnings: string[];
    failedTargets: { userId: string; code: string }[];
    reloadRequired: boolean;
  };
  error?: {
    message?: string;
  };
}

interface ApiImportUsersResponse {
  success: boolean;
  data?: {
    users: ApiUser[];
    import: UserImportResult;
  };
  error?: {
    message?: string;
    details?: unknown;
  };
}

interface ApiUserImportRollbackResponse {
  success: boolean;
  data?: {
    rollback: UserImportRollbackResult;
  };
  error?: {
    message?: string;
    details?: unknown;
  };
}

export type AdminPermissionCapability =
  | 'view'
  | 'create'
  | 'edit'
  | 'publish'
  | 'delete'
  | 'manage'
  | 'export'
  | 'configure';

export interface AdminPermissionRule {
  key: string;
  label: string;
  capability: AdminPermissionCapability;
  allowed: boolean;
  source: 'role' | 'status' | 'override';
  override: AdminPermissionOverrideValue | null;
  reason: string;
}

export type AdminPermissionOverrideValue = 'allow' | 'deny';

export interface AdminPermissionGroup {
  key: string;
  label: string;
  description: string;
  permissions: AdminPermissionRule[];
}

export interface AdminUserPermissionMatrix {
  siteAccess?: { scope: AdminOperatorSiteScope | null; status: AdminOperatorSiteAccess['status'] };
  userId: string;
  role: User['role'];
  status: User['status'];
  canSignIn: boolean;
  summary: {
    allowed: number;
    total: number;
    blockedByStatus: boolean;
  };
  groups: AdminPermissionGroup[];
}

interface ApiUserPermissionsResponse {
  success: boolean;
  data?: {
    permissions: AdminUserPermissionMatrix;
    siteAccess?: AdminUserPermissionMatrix['siteAccess'];
  };
  error?: {
    message?: string;
  };
}

const userPermissionMatrixCache = new Map<string, AdminUserPermissionMatrix>();
const userPermissionMatrixRequests = new Map<string, Promise<AdminUserPermissionMatrix>>();
let userPermissionMatrixCacheRevision = 0;
const USER_PERMISSION_MATRIX_STORAGE_KEY = 'backy-user-permission-matrix-cache-v1';
const USER_PERMISSION_MATRIX_CACHE_MAX_AGE_MS = 10 * 60 * 1000;

interface StoredUserPermissionMatrixCacheEntry {
  userId: string;
  cachedAt: string;
  matrix: AdminUserPermissionMatrix;
}

interface StoredUserPermissionMatrixCache {
  version: 1;
  entries: Record<string, StoredUserPermissionMatrixCacheEntry>;
}

const getUserPermissionCacheKey = (userId: string): string => {
  const sessionScope = getActiveAdminSessionToken() || 'cookie-session';
  return `${sessionScope}::${userId}`;
};

const userPermissionCacheKeyMatchesUser = (cacheKey: string, userId: string): boolean => (
  cacheKey.endsWith(`::${userId}`)
);

const emptyStoredUserPermissionMatrixCache = (): StoredUserPermissionMatrixCache => ({
  version: 1,
  entries: {},
});

const canUsePermissionMatrixStorage = (): boolean => (
  typeof window !== 'undefined' && typeof window.localStorage !== 'undefined'
);

const readStoredUserPermissionMatrixCache = (): StoredUserPermissionMatrixCache => {
  if (!canUsePermissionMatrixStorage()) return emptyStoredUserPermissionMatrixCache();

  try {
    const raw = window.localStorage.getItem(USER_PERMISSION_MATRIX_STORAGE_KEY);
    if (!raw) return emptyStoredUserPermissionMatrixCache();

    const parsed = JSON.parse(raw) as Partial<StoredUserPermissionMatrixCache> | null;
    if (!parsed || parsed.version !== 1 || !parsed.entries || typeof parsed.entries !== 'object') {
      return emptyStoredUserPermissionMatrixCache();
    }

    return {
      version: 1,
      entries: parsed.entries,
    };
  } catch {
    return emptyStoredUserPermissionMatrixCache();
  }
};

const writeStoredUserPermissionMatrixCache = (cache: StoredUserPermissionMatrixCache): void => {
  if (!canUsePermissionMatrixStorage()) return;

  try {
    window.localStorage.setItem(USER_PERMISSION_MATRIX_STORAGE_KEY, JSON.stringify(cache));
  } catch {
    // Permission matrix caching is only a reload UX optimization.
  }
};

const isStoredUserPermissionMatrixEntryFresh = (entry: StoredUserPermissionMatrixCacheEntry): boolean => {
  const cachedAt = Date.parse(entry.cachedAt);
  return Number.isFinite(cachedAt) && Date.now() - cachedAt <= USER_PERMISSION_MATRIX_CACHE_MAX_AGE_MS;
};

const isStoredUserPermissionMatrixEntryValid = (
  entry: StoredUserPermissionMatrixCacheEntry | undefined,
  userId: string,
): entry is StoredUserPermissionMatrixCacheEntry => (
  Boolean(entry) &&
  entry?.userId === userId &&
  entry.matrix?.userId === userId &&
  Array.isArray(entry.matrix.groups) &&
  Boolean(entry.matrix.summary) &&
  isStoredUserPermissionMatrixEntryFresh(entry)
);

const readPersistedUserPermissions = (userId: string): AdminUserPermissionMatrix | null => {
  const stored = readStoredUserPermissionMatrixCache();
  const entry = stored.entries[userId];

  if (!isStoredUserPermissionMatrixEntryValid(entry, userId)) {
    if (entry) {
      delete stored.entries[userId];
      writeStoredUserPermissionMatrixCache(stored);
    }
    return null;
  }

  const matrix = entry.matrix;
  userPermissionMatrixCache.set(getUserPermissionCacheKey(userId), matrix);
  return matrix;
};

const persistUserPermissions = (userId: string, matrix: AdminUserPermissionMatrix): void => {
  if (matrix.userId !== userId) return;

  const stored = readStoredUserPermissionMatrixCache();
  stored.entries[userId] = {
    userId,
    cachedAt: new Date().toISOString(),
    matrix,
  };
  writeStoredUserPermissionMatrixCache(stored);
};

const clearPersistedUserPermissionsCache = (userId?: string): void => {
  if (!canUsePermissionMatrixStorage()) return;

  if (!userId) {
    try {
      window.localStorage.removeItem(USER_PERMISSION_MATRIX_STORAGE_KEY);
    } catch {
      // Permission matrix caching is only a reload UX optimization.
    }
    return;
  }

  const stored = readStoredUserPermissionMatrixCache();
  if (!stored.entries[userId]) return;
  delete stored.entries[userId];
  writeStoredUserPermissionMatrixCache(stored);
};

export const clearUserPermissionsCache = (userId?: string): void => {
  userPermissionMatrixCacheRevision += 1;
  clearPersistedUserPermissionsCache(userId);

  if (!userId) {
    userPermissionMatrixCache.clear();
    userPermissionMatrixRequests.clear();
    return;
  }

  Array.from(userPermissionMatrixCache.keys()).forEach((cacheKey) => {
    if (userPermissionCacheKeyMatchesUser(cacheKey, userId)) {
      userPermissionMatrixCache.delete(cacheKey);
    }
  });

  Array.from(userPermissionMatrixRequests.keys()).forEach((cacheKey) => {
    if (userPermissionCacheKeyMatchesUser(cacheKey, userId)) {
      userPermissionMatrixRequests.delete(cacheKey);
    }
  });
};

export const getCachedUserPermissions = (userId: string): AdminUserPermissionMatrix | null => (
  userPermissionMatrixCache.get(getUserPermissionCacheKey(userId)) ?? readPersistedUserPermissions(userId)
);

interface ApiBlogPost {
  id: string;
  siteId: string;
  title: string;
  slug: string;
  excerpt?: string | null;
  content?: unknown;
  status?: AdminSiteStatus;
  featuredImageId?: string | null;
  authorId?: string | null;
  meta?: Record<string, unknown>;
  categoryIds?: string[];
  tagIds?: string[];
  publishedAt?: string | null;
  scheduledAt?: string | null;
  updatedAt?: string;
  createdAt?: string;
}

interface ApiBlogCategory {
  id: string;
  siteId: string;
  name: string;
  slug: string;
  description?: string | null;
  color?: string | null;
  postCount?: number;
  updatedAt?: string;
  createdAt?: string;
}

interface ApiBlogTag {
  id: string;
  siteId: string;
  name: string;
  slug: string;
  description?: string | null;
  postCount?: number;
  updatedAt?: string;
  createdAt?: string;
}

interface ApiBlogAuthor {
  id: string;
  siteId: string;
  name: string;
  slug: string;
  role: User['role'] | 'contributor';
  status: User['status'] | 'external';
  postCount: number;
}

interface ApiListBlogResponse {
  success: boolean;
  data?: {
    posts: ApiBlogPost[];
    pagination?: ApiPagination;
  };
  error?: {
    message?: string;
  };
}

interface ApiListBlogCategoriesResponse {
  success: boolean;
  data?: {
    categories: ApiBlogCategory[];
  };
  error?: {
    message?: string;
  };
}

interface ApiBlogCategoryResponse {
  success: boolean;
  data?: {
    category: ApiBlogCategory;
  };
  error?: {
    message?: string;
  };
}

interface ApiListBlogTagsResponse {
  success: boolean;
  data?: {
    tags: ApiBlogTag[];
  };
  error?: {
    message?: string;
  };
}

interface ApiListBlogAuthorsResponse {
  success: boolean;
  data?: {
    authors: ApiBlogAuthor[];
  };
  error?: {
    message?: string;
  };
}

interface ApiBlogTagResponse {
  success: boolean;
  data?: {
    tag: ApiBlogTag;
  };
  error?: {
    message?: string;
  };
}

interface ApiBlogPostResponse {
  success: boolean;
  data?: {
    post: ApiBlogPost;
    completionWarnings?: unknown;
  };
  error?: {
    code?: string;
    message?: string;
    details?: unknown;
  };
}

export interface FormsPersistenceCertification {
  schemaVersion: 'backy.forms-persistence-certification.v1';
  status: 'external-database-gate';
  selectedSiteId: string;
  requiredDatabaseEnv: string[];
  requiredConfirmationEnv: string;
  localEvidence: string[];
  operatorGate?: string;
  preflightGates?: string[];
  databaseGate: string;
  ciGate: string;
  workflow: string;
  targetGuards: string[];
  requires: string[];
  evidenceExpectations?: string[];
  coverage?: string[];
  operatorCommandTemplate?: {
    command: string;
    envTemplate?: string;
    envTemplateSchemaVersion?: string;
    databaseUrlAliases: string[];
    requiredInputs: string[];
    targetGuards: string[];
    secretHandling?: string;
  };
  operatorEnvTemplate?: {
    schemaVersion: string;
    format: string;
    fileName: string;
    body: string;
    secretHandling: string;
  };
  runtime?: {
    dataMode?: string;
    databaseType?: string;
    databaseUrlConfigured?: boolean;
    databaseUrlAlias?: string | null;
    disposableConfirmed?: boolean;
    expectedHostConfigured?: boolean;
    expectedDatabaseConfigured?: boolean;
    readyForCertification?: boolean;
    missing?: string[];
    secretHandling?: string;
  };
  scenarioEvidence?: {
    schemaVersion: 'backy.forms-persistence-scenario-evidence.v1';
    status: 'ready' | 'attention';
    requiredGate: string;
    coverage: {
      covered: number;
      total: number;
      missing: string[];
    };
    scenarios: Array<{
      key: string;
      label: string;
      expectedEvidence: readonly string[];
      nextAction: string;
      evidenceCount: number;
      status: 'covered' | 'missing';
    }>;
    secretHandling: string;
  };
  secretHandling: string;
  checks?: Array<Record<string, unknown>>;
}

interface ApiListFormsResponse {
  success: boolean;
  data?: {
    forms: FormDefinition[];
    total?: number;
    pagination?: FormSubmissionList['pagination'];
    persistenceCertification?: FormsPersistenceCertification;
  };
  forms?: FormDefinition[];
  persistenceCertification?: FormsPersistenceCertification;
  error?: {
    message?: string;
  };
}

interface ApiFormDetailResponse {
  success: boolean;
  data?: {
    form: FormDefinition;
    submissions?: FormSubmissionList;
  };
  form?: FormDefinition;
  submissions?: FormSubmissionList;
  error?: {
    message?: string;
  };
}

interface ApiFormSubmissionResponse {
  success: boolean;
  requestId?: string;
  data?: {
    submission: FormSubmission;
    delivery?: FormWebhookRetryDelivery;
  };
  submission?: FormSubmission;
  delivery?: FormWebhookRetryDelivery;
  error?: {
    message?: string;
  };
}

interface ApiFormConsentRetentionResponse {
  success: boolean;
  data?: FormConsentRetentionResult;
  error?: {
    message?: string;
  };
}

interface ApiFormEmbedBlockResponse {
  success: boolean;
  data?: {
    section: ApiReusableSection;
    embed?: {
      definitionUrl: string;
      submitUrl: string;
    };
  };
  error?: {
    message?: string;
  };
}

interface ApiFormsAnalyticsResponse {
  success: boolean;
  data?: {
    analytics: FormsAnalytics;
    generatedAt: string;
  };
  error?: {
    message?: string;
  };
}

interface ApiOrderAnalyticsResponse {
  success: boolean;
  data?: {
    analytics: OrderAnalytics;
    providerCertification?: OrderProviderCertificationHandoff;
  };
  error?: {
    message?: string;
  };
}

interface ApiListFormDeliveryEventsResponse {
  success: boolean;
  data?: {
    events: FormDeliveryEvent[];
    count?: number;
    pagination?: ApiPagination;
  };
  events?: FormDeliveryEvent[];
  count?: number;
  pagination?: ApiPagination;
  error?: {
    message?: string;
  };
}

interface ApiListCommentDeliveryEventsResponse {
  success: boolean;
  data?: {
    events: CommentDeliveryEvent[];
    count?: number;
    pagination?: ApiPagination;
  };
  events?: CommentDeliveryEvent[];
  count?: number;
  pagination?: ApiPagination;
  error?: {
    message?: string;
  };
}

interface ApiListOrderDeliveryEventsResponse {
  success: boolean;
  data?: {
    events: OrderDeliveryEvent[];
    count?: number;
    pagination?: ApiPagination;
  };
  events?: OrderDeliveryEvent[];
  count?: number;
  pagination?: ApiPagination;
  error?: {
    message?: string;
  };
}

interface ApiCommentDeliveryRetryResponse {
  success: boolean;
  requestId?: string;
  data?: {
    delivery: CommentDeliveryRetryDelivery;
    retryOf: string;
    comment: Comment;
    completionWarnings?: string[];
  };
  delivery?: CommentDeliveryRetryDelivery;
  retryOf?: string;
  comment?: Comment;
  error?: {
    message?: string;
  };
}

interface ApiListContactsResponse {
  success: boolean;
  data?: {
    formId: string;
    contacts: Contact[];
    count: number;
    pagination?: ApiPagination;
  };
  contacts?: Contact[];
  count?: number;
  pagination?: ApiPagination;
  error?: {
    message?: string;
  };
}

interface ApiContactSegmentsResponse {
  success: boolean;
  data?: {
    analytics: ContactSegmentAnalytics;
  };
  segments?: ContactSegment[];
  summary?: ContactSegmentSummary;
  error?: {
    message?: string;
  };
}

interface ApiContactSavedListsResponse {
  success: boolean;
  data?: {
    lists: ContactSavedList[];
    count?: number;
    list?: SiteContactSavedList;
    created?: boolean;
    updated?: boolean;
    deleted?: boolean;
    listId?: string;
  };
  lists?: ContactSavedList[];
  list?: SiteContactSavedList;
  error?: {
    message?: string;
    details?: unknown;
  };
}

interface ApiContactSyncResponse {
  success: boolean;
  data?: {
    formId: string;
    delivery: ContactSyncDelivery;
  };
  error?: {
    message?: string;
    details?: unknown;
  };
}

interface ApiContactConsentRetentionResponse {
  success: boolean;
  data?: ContactConsentRetentionResult;
  error?: {
    message?: string;
    details?: unknown;
  };
}

interface ApiContactResponse {
  success: boolean;
  data?: {
    contact: Contact;
    created?: boolean;
    updated?: boolean;
  };
  contact?: Contact;
  error?: {
    message?: string;
    details?: unknown;
  };
}

interface ApiNewsletterSubscriberResponse {
  success: boolean;
  data?: {
    subscriber: NewsletterSubscriberRecord;
    existing?: boolean;
  };
  subscriber?: NewsletterSubscriberRecord;
  existing?: boolean;
  error?: {
    message?: string;
    details?: unknown;
  };
}

interface ApiNewsletterIssueDraftResponse {
  success: boolean;
  data?: NewsletterIssueDraftHandoff;
  issueDraft?: NewsletterIssueDraft;
  error?: {
    message?: string;
    details?: unknown;
  };
}

interface ApiContactPromotionResponse {
  success: boolean;
  data?: {
    contact: Contact;
    user: ApiUser;
    existingUser: boolean;
    invite?: {
      id: string;
      token: string;
      inviteUrl: string;
      expiresAt: string;
    } | null;
  };
  contact?: Contact;
  user?: ApiUser;
  invite?: {
    id: string;
    token: string;
    inviteUrl: string;
    expiresAt: string;
  } | null;
  error?: {
    message?: string;
    details?: unknown;
  };
}

interface ApiContactCustomerPromotionResponse {
  success: boolean;
  data?: {
    contact: Contact;
    collection: ApiCollection;
    record: ApiCollectionRecord;
    existingRecord: boolean;
    createdCollection?: boolean;
  };
  contact?: Contact;
  collection?: ApiCollection;
  record?: ApiCollectionRecord;
  error?: {
    message?: string;
    details?: unknown;
  };
}

interface ApiImportContactsResponse {
  success: boolean;
  data?: {
    formId: string;
    contacts: Contact[];
    import: ContactImportResult;
  };
  error?: {
    message?: string;
    details?: unknown;
  };
}

interface ApiPagination {
  total: number;
  limit: number;
  offset: number;
  hasMore: boolean;
}

interface ApiListCommentsResponse {
  success: boolean;
  data?: {
    siteId: string;
    comments: Comment[];
    count: number;
    pagination?: ApiPagination;
  };
  comments?: Comment[];
  count?: number;
  pagination?: ApiPagination;
  error?: {
    message?: string;
  };
}

interface ApiCreateCommentResponse {
  success: boolean;
  data?: {
    comment: Comment;
    completionWarnings?: string[];
    message?: string;
  };
  comment?: Comment;
  message?: string;
  error?: {
    message?: string;
    details?: unknown;
  };
}

interface ApiCommentAnalyticsResponse {
  success: boolean;
  data?: {
    analytics: CommentAnalytics;
  };
  analytics?: CommentAnalytics;
  error?: {
    message?: string;
  };
}

interface ApiUpdateCommentsResponse {
  success: boolean;
  data?: {
    siteId: string;
    updated: Comment[];
    updatedCount: number;
    missingIds: string[];
    completionWarnings?: string[];
    concurrencyBoundary?: 'database-site-row-lock' | 'demo-single-process';
  };
  updated?: Comment[];
  updatedCount?: number;
  missingIds?: string[];
  error?: {
    message?: string;
  };
}

interface ApiUpdateCommentResponse {
  success: boolean;
  data?: {
    comment: Comment;
    completionWarnings?: string[];
  };
  comment?: Comment;
  error?: {
    message?: string;
    details?: unknown;
  };
}

interface ApiDeleteCommentResponse {
  success: boolean;
  data?: {
    deleted: Comment[];
    deletedCount: number;
    completionWarnings?: string[];
    concurrencyBoundary?: 'database-site-row-lock' | 'demo-single-process';
  };
  deleted?: Comment[];
  deletedCount?: number;
  error?: {
    message?: string;
    details?: unknown;
  };
}

interface ApiListCommentBlocklistResponse {
  success: boolean;
  data?: {
    siteId: string;
    blocklist: AdminCommentBlocklistEntry[];
    count: number;
    pagination?: ApiPagination;
  };
  blocklist?: AdminCommentBlocklistEntry[];
  count?: number;
  pagination?: ApiPagination;
  error?: {
    message?: string;
  };
}

interface ApiDeleteCommentBlocklistResponse {
  success: boolean;
  data?: {
    siteId: string;
    deleted: AdminCommentBlocklistEntry[];
    deletedCount: number;
    missingIds: string[];
    completionWarnings?: string[];
    concurrencyBoundary?: 'database-site-row-lock' | 'demo-single-process';
  };
  deleted?: AdminCommentBlocklistEntry[];
  deletedCount?: number;
  missingIds?: string[];
  error?: {
    message?: string;
  };
}

export interface FrontendDatabaseCertificationHandoff {
  schemaVersion: 'backy.frontend-database-certification.v1';
  status: 'external-database-gate';
  requiredFor: 'production-custom-frontends';
  source?: string;
  gate: {
    command: string;
    workflow: string;
    localPreflight: string;
    disposableGuard?: string;
    typeContract?: string;
  };
  environment: {
    dataMode: 'database';
    secretAliases: string[];
    requiredConfirmationEnv: string;
    targetGuards: string[];
  };
  requires: string[];
  coverage?: readonly string[];
  runtime?: {
    dataMode?: string;
    databaseProvider?: string;
    databaseHostConfigured?: boolean;
    databaseNameConfigured?: boolean;
    databaseUrlConfigured?: boolean;
    databaseUrlAlias?: string | null;
    disposableConfirmed?: boolean;
    expectedHostConfigured?: boolean;
    expectedDatabaseConfigured?: boolean;
    publicApiReady?: boolean;
    readyForCertification?: boolean;
    missing?: string[];
    secretHandling?: string;
  };
  scenarioEvidence?: {
    schemaVersion: 'backy.frontend-database-certification-evidence.v1';
    status: 'ready' | 'attention';
    requiredGate: string;
    coverage: {
      covered: number;
      total: number;
      missing: string[];
    };
    scenarios: Array<{
      key: string;
      label: string;
      expectedEvidence: readonly string[];
      nextAction: string;
      evidenceCount: number;
      status: 'covered' | 'missing';
    }>;
    secretHandling: string;
  };
  operatorCommandTemplate?: {
    command: string;
    envTemplate?: string;
    envTemplateSchemaVersion?: string;
    databaseUrlAliases: string[];
    requiredInputs: string[];
    targetGuards: string[];
    secretHandling?: string;
  };
  operatorEnvTemplate?: {
    schemaVersion: string;
    format: string;
    fileName: string;
    body: string;
    secretHandling: string;
  };
  secretHandling: string;
}

export interface SettingsProviderCertificationHandoff {
  schemaVersion: 'backy.settings-provider-certification-handoff.v1';
  status: 'external-live-provider-gate' | string;
  settingsGate?: string;
  commerceGate?: string;
  localPreflight?: string;
  releasePreflight?: string;
  secretHandling?: string;
  runtimeEvidence?: {
    missingInputAliases?: string[];
    localRuntimeInputsConfigured?: boolean;
    liveProviderGateRequired?: boolean;
    [key: string]: unknown;
  };
  scenarioEvidence?: {
    schemaVersion: 'backy.settings-provider-certification-evidence.v1' | string;
    status?: 'ready' | 'attention' | string;
    requiredGate?: string;
    coverage?: {
      covered?: number;
      total?: number;
      missing?: string[];
      [key: string]: unknown;
    };
    scenarios?: Array<Record<string, unknown>>;
    [key: string]: unknown;
  };
  operatorEvidencePacket?: ProviderCertificationEvidencePacket;
  operatorCommandTemplate?: {
    command?: string;
    envTemplate?: string;
    envTemplateSchemaVersion?: string;
    requiredInputAliases?: string[];
    [key: string]: unknown;
  };
  operatorEnvTemplate?: {
    schemaVersion?: string;
    format?: string;
    fileName?: string;
    body?: string;
    secretHandling?: string;
    [key: string]: unknown;
  };
  groups?: Array<{
    family: string;
    providers: string[];
    gate: string;
    requiredInputs: string[];
    evidence: string;
    [key: string]: unknown;
  }>;
  [key: string]: unknown;
}

export interface SettingsMediaStorageHandoff {
  schemaVersion: 'backy.media-storage-handoff.v1';
  status: 'ready' | 'needs-runtime-env' | string;
  provider?: {
    selected?: string;
    bucket?: string;
    publicBaseUrl?: string;
    pathPrefix?: string;
    runtime?: Record<string, unknown> | null;
    supabase?: Record<string, unknown> | null;
    [key: string]: unknown;
  };
  policies?: {
    privateFilesEnabled?: boolean;
    imageTransformsEnabled?: boolean;
    maxFileSizeMb?: number | null;
    workspaceStorageLimitMb?: number | null;
    workspaceStorageLimitGb?: number | null;
    warningThresholdPercent?: number | null;
    allowedFileTypes?: string;
    [key: string]: unknown;
  };
  endpointTemplates?: Record<string, string>;
  contracts?: {
    organization?: 'backy.media.organization.v1' | string;
    references?: 'backy.media.references.v1' | string;
    editableMetadata?: 'backy.media.editable-metadata.v1' | string;
    deliveryPolicy?: 'MediaDeliveryPolicy' | string;
    fileCategories?: 'backy.media-file-categories.v1' | string;
    [key: string]: unknown;
  };
  designStateUsage?: {
    preservedFields?: string[];
    editableSurfaces?: string[];
    customFrontendUses?: string[];
    [key: string]: unknown;
  };
  runtimeGate?: Record<string, unknown>;
  privacy?: {
    includesSecretValues?: boolean;
    exposesSecretReferencesOnly?: boolean;
    excludes?: string[];
    [key: string]: unknown;
  };
  [key: string]: unknown;
}

export interface SettingsThemeDesignImpact {
  schemaVersion: 'backy.settings-theme-design-impact.v1';
  status: 'ready' | 'attention' | string;
  themeContract?: Record<string, unknown>;
  designStatePersistence?: {
    tokenRefPaths?: string[];
    editableSurfaces?: string[];
    preservedDesignFields?: string[];
    [key: string]: unknown;
  };
  motion?: {
    preset?: string;
    bindingPaths?: string[];
    animationStateFields?: string[];
    [key: string]: unknown;
  };
  privacy?: {
    includesSecretValues?: boolean;
    includesAdminApiKeys?: boolean;
    includesProviderCredentials?: boolean;
    includesPrivateContent?: boolean;
    [key: string]: unknown;
  };
  [key: string]: unknown;
}

export interface BackyCompletionStatusHandoff {
  schemaVersion: 'backy.completion-status.v1';
  status: 'certification-ready' | 'external-gates-required' | string;
  audit?: {
    ready?: number;
    partial?: number;
    prototype?: number;
    missing?: number;
    total?: number;
    readyPercent?: number;
    [key: string]: unknown;
  };
  surfaces?: Array<Record<string, unknown>>;
  surfaceRunbooks?: Array<{
    key?: string;
    evidencePacketSchema?: string;
    evidenceApi?: string;
    sourceOnlyGuard?: string;
    secretBoundary?: {
      includesSecretValues?: boolean;
      [key: string]: unknown;
    };
    [key: string]: unknown;
  }>;
  gates?: Array<Record<string, unknown>>;
  certifiedGates?: Array<Record<string, unknown>>;
  recommendedCommands?: string[];
  localPreflight?: string;
  privacy?: {
    includesSecretValues?: boolean;
    exposesOnlyAliasPresence?: boolean;
    [key: string]: unknown;
  };
  [key: string]: unknown;
}

interface ApiSettings {
  deliveryMode: SiteSettingsInput['deliveryMode'];
  apiKeys: {
    publicApiKey: string;
    adminApiKey: string;
  };
  auth?: SiteSettingsInput['auth'];
  runtimeStorage?: SiteSettingsInput['runtimeStorage'];
  integrations?: SiteSettingsInput['integrations'];
  runtimeDatabase?: SiteSettingsInput['runtimeDatabase'];
  runtimeSupabase?: SiteSettingsInput['runtimeSupabase'];
  runtimeMediaScanner?: SiteSettingsInput['runtimeMediaScanner'];
  runtimeVercel?: SiteSettingsInput['runtimeVercel'];
  runtimeNotifications?: SiteSettingsInput['runtimeNotifications'];
  runtimeCommerce?: SiteSettingsInput['runtimeCommerce'];
  runtimeInteractiveComponents?: SiteSettingsInput['runtimeInteractiveComponents'];
  runtimePublicApi?: SiteSettingsInput['runtimePublicApi'];
  completionStatus?: BackyCompletionStatusHandoff;
  mediaStorageHandoff?: SettingsMediaStorageHandoff;
  themeDesignImpact?: SettingsThemeDesignImpact;
  providerCertification?: SettingsProviderCertificationHandoff;
  frontendDatabaseCertification?: FrontendDatabaseCertificationHandoff;
  updatedAt?: string;
}

export interface ApiKeyRotationHistoryEntry {
  id: string;
  scope: 'all' | 'public' | 'admin';
  rotatedAt: string;
  actorId?: string | null;
  requestId?: string | null;
  publicKeyChanged?: boolean;
  adminKeyChanged?: boolean;
  previousPublicKeyFingerprint?: string | null;
  newPublicKeyFingerprint?: string | null;
  previousAdminKeyFingerprint?: string | null;
  newAdminKeyFingerprint?: string | null;
}

export interface ApiKeyRevocationHistoryEntry {
  id: string;
  scope: 'all' | 'public' | 'admin';
  keyType: 'public' | 'admin';
  revokedAt: string;
  actorId?: string | null;
  requestId?: string | null;
  reason?: 'rotated' | 'replaced' | 'manual';
  revokedKeyFingerprint?: string | null;
  replacementKeyFingerprint?: string | null;
}

export interface AdminServiceKeyScope {
  version: 1;
  mode: 'workspace' | 'selected-sites';
  siteIds: string[];
  permissions: string[];
  expiresAt: string | null;
  revision: number;
  legacy?: boolean;
}

export const ADMIN_SITE_SERVICE_PERMISSIONS = [
  'sites.view', 'sites.configure', 'pages.view', 'pages.edit', 'pages.publish', 'pages.delete',
  'collections.view', 'collections.edit', 'collections.export', 'collections.delete',
  'forms.view', 'forms.create', 'forms.edit', 'forms.manage', 'forms.export', 'forms.delete',
  'media.view', 'media.create', 'media.edit', 'media.configure', 'media.delete',
  'commerce.view', 'commerce.edit', 'commerce.configure', 'commerce.delete',
  'comments.view', 'comments.manage', 'comments.configure',
];

export interface ApiKeyServiceKeyEntry {
  scope?: AdminServiceKeyScope | null;
  scopeStatus?: 'invalid' | 'expired' | 'legacy-workspace' | 'workspace' | 'selected-sites';
  id: string;
  label: string;
  keyPrefix?: string | null;
  keyFingerprint?: string | null;
  permissionScope?: string | null;
  createdAt: string;
  createdBy?: string | null;
  requestId?: string | null;
  lastUsedAt?: string | null;
  revokedAt?: string | null;
  revokedBy?: string | null;
  revokedRequestId?: string | null;
  status?: 'active' | 'revoked';
}

export interface IssuedAdminApiKey {
  scope?: AdminServiceKeyScope;
  id: string;
  label: string;
  adminApiKey: string;
  keyFingerprint?: string | null;
  keyPrefix?: string | null;
}

export interface SettingsNotificationWebhookDeliveryResult {
  attempted: boolean;
  target: string;
  targetSummary?: string;
  status: 'succeeded' | 'failed';
  statusCode?: number;
  error?: string;
  requestId: string;
  retry: boolean;
  retryOf?: string | null;
  generatedAt: string;
}

interface ApiSettingsResponse {
  success: boolean;
  data?: {
    settings: ApiSettings;
    issuedKey?: IssuedAdminApiKey;
    delivery?: SettingsNotificationWebhookDeliveryResult;
  };
  error?: {
    message?: string;
  };
}

export interface AdminAuditLog {
  id: string;
  siteId?: string | null;
  teamId?: string | null;
  actorId?: string | null;
  entity: string;
  entityId: string;
  action: string;
  before?: Record<string, unknown>;
  after?: Record<string, unknown>;
  metadata?: Record<string, unknown>;
  requestId?: string;
  createdAt: string;
}

export interface AdminAuditLogListFilters {
  siteId?: string;
  teamId?: string;
  actorId?: string;
  entity?: string;
  entityId?: string;
  action?: string;
  requestId?: string;
  limit?: number;
  offset?: number;
}

export interface AdminAuditLogListResult {
  logs: AdminAuditLog[];
  pagination: ApiPagination;
}

interface ApiAdminAuditLogsResponse {
  success: boolean;
  data?: AdminAuditLogListResult;
  error?: {
    message?: string;
  };
}

type ApiCollectionFieldType =
  | 'text'
  | 'richText'
  | 'number'
  | 'boolean'
  | 'date'
  | 'datetime'
  | 'image'
  | 'video'
  | 'file'
  | 'reference'
  | 'multiReference'
  | 'select'
  | 'tags'
  | 'url'
  | 'email'
  | 'phone'
  | 'slug'
  | 'json';

interface ApiCollectionField {
  id?: string;
  key: string;
  label: string;
  type: ApiCollectionFieldType;
  required?: boolean;
  unique?: boolean;
  sortOrder?: number;
  helpText?: string | null;
  options?: string[];
  referenceCollectionId?: string | null;
  defaultValue?: unknown;
  validation?: Record<string, unknown>;
}

interface ApiCollection {
  version?: string;
  id: string;
  siteId: string;
  name: string;
  slug: string;
  routePattern?: string | null;
  listRoutePattern?: string | null;
  description?: string | null;
  status: 'draft' | 'published' | 'archived';
  fields: ApiCollectionField[];
  permissions: {
    publicRead: boolean;
    publicCreate: boolean;
    publicUpdate: boolean;
    publicDelete: boolean;
  };
  metadata?: Record<string, unknown>;
  createdAt?: string;
  updatedAt?: string;
}

interface ApiCollectionRecord {
  version?: string;
  id: string;
  siteId: string;
  collectionId: string;
  slug: string;
  status: AdminSiteStatus;
  values: Record<string, unknown>;
  createdAt?: string;
  updatedAt?: string;
  publishedAt?: string | null;
  scheduledAt?: string | null;
}

interface ApiPagination {
  total: number;
  limit: number;
  offset: number;
  hasMore: boolean;
}

interface ApiListCollectionsResponse {
  success: boolean;
  data?: {
    collections: ApiCollection[];
    pagination?: ApiPagination;
  };
  error?: {
    message?: string;
  };
}

interface ApiCollectionResponse {
  success: boolean;
  data?: {
    collection: ApiCollection;
  };
  error?: {
    code?: string;
    message?: string;
    details?: unknown;
  };
}

interface ApiListCollectionRecordsResponse {
  success: boolean;
  data?: {
    collection: ApiCollection;
    records: ApiCollectionRecord[];
    pagination: ApiPagination;
  };
  error?: {
    message?: string;
  };
}

interface ApiCollectionRecordResponse {
  success: boolean;
  data?: {
    record: ApiCollectionRecord;
  };
  error?: {
    code?: string;
    message?: string;
    details?: unknown;
  };
}

export interface CommerceProductProviderSyncResult {
  provider: string;
  status: 'handoff' | 'synced' | 'failed';
  executionMode: 'handoff' | 'stripe-api' | 'paypal-api' | 'paddle-api' | 'square-api' | 'shopify-api' | 'bigcommerce-api' | 'woocommerce-api' | 'etsy-api' | 'magento-api' | 'http-api';
  syncedAt: string;
  requestId: string;
  reason?: string;
  product?: {
    id: string | null;
    name?: string;
    active?: boolean | null;
    object?: string;
    livemode?: boolean | null;
    url?: string;
  };
  price?: {
    id: string | null;
    currency?: string;
    unitAmount?: number;
    recurring?: {
      interval: string;
      trialDays: number;
    } | null;
    object?: string;
    active?: boolean | null;
    livemode?: boolean | null;
    url?: string;
  } | null;
  error?: {
    type?: string;
    code?: string;
    message?: string;
  };
  providerResponse?: {
    id?: string;
    reference?: string;
    status?: string;
    url?: string;
    requestId?: string;
  };
}

export interface ProductProviderCertificationHandoff {
  schemaVersion: 'backy.commerce-provider-certification-handoff.v1';
  status: 'external-live-provider-gate';
  localMockGate: 'ci:commerce-provider-smoke';
  liveCertificationGate: 'ci:commerce-provider-certification';
  requiredFor: 'live-commerce-provider-launch';
  selectedSiteId?: string;
  selectedProductId?: string;
  source?: string;
  operatorGate?: string;
  syncSchemaVersion?: 'backy.commerce-product-sync.v1';
  operatorCommandTemplate?: {
    command: string;
    envTemplate?: string;
    envTemplateSchemaVersion?: string;
    providerChoices?: Record<string, string[]>;
    requiredInputs: string[];
    targetInputs?: string[];
    secretHandling?: string;
  };
  operatorEnvTemplate?: {
    schemaVersion: string;
    format: string;
    fileName: string;
    body: string;
    secretHandling: string;
  };
  runtime?: {
    paymentConfigured: boolean;
    taxConfigured: boolean;
    shippingConfigured: boolean;
    discountConfigured: boolean;
    catalogSyncConfigured: boolean;
    subscriptionConfigured: boolean;
    webhookSecretConfigured: boolean;
    configuredFamilies: string[];
    missingFamilies: string[];
    secretHandling: string;
  };
  catalogEvidence?: Record<string, unknown>;
  endpointEvidence?: Record<string, string>;
  providerSync?: Record<string, unknown> | null;
  certificationEvidence?: {
    schemaVersion: 'backy.product-provider-certification-evidence.v1';
    status: 'ready' | 'attention';
    requiredGate: string;
    coverage: {
      covered: number;
      total: number;
      missing: string[];
    };
    scenarios: Array<{
      key: string;
      label: string;
      expectedEvidence: readonly string[];
      nextAction: string;
      evidenceCount: number;
      status: 'covered' | 'missing';
    }>;
    secretHandling: string;
  };
  operatorEvidencePacket?: ProviderCertificationEvidencePacket;
  groups?: Array<{
    family: string;
    providers: string[];
    gate: 'ci:commerce-provider-certification' | 'ci:commerce-provider-smoke';
    requiredInputs: string[];
    evidence: string;
  }>;
  secretHandling: string;
}

export interface ProviderCertificationEvidencePacket {
  schemaVersion:
    | 'backy.commerce-provider-certification-evidence-packet.v1'
    | 'backy.order-provider-certification-evidence-packet.v1'
    | 'backy.settings-provider-certification-evidence-packet.v1'
    | string;
  generatedAt: string;
  selectedSiteId?: string;
  selectedProductId?: string;
  status: 'no-family-selected' | 'needs-credentials' | 'needs-runtime-inputs' | 'needs-scenario-evidence' | 'evidence-complete' | string;
  operatorNextAction?: {
    status?: string;
    label?: string;
    detail?: string;
    command?: string;
    missingFamilies?: string[];
    missingScenarios?: string[];
    artifactEnv?: string;
    artifactPath?: string;
    [key: string]: unknown;
  };
  selectedFamilies: string[];
  selectedProviderAliases?: Record<string, string>;
  runtimeReadiness?: {
    loaded?: boolean;
    configuredFamilies?: string[];
    missingSelectedFamilies?: string[];
    missingInputAliases?: string[];
    localRuntimeInputsConfigured?: boolean;
    [key: string]: unknown;
  };
  operatorArtifacts: Array<{
    key: string;
    family: string;
    providerAlias: string;
    status: 'ready-to-run' | 'needs-credentials' | 'needs-runtime-inputs' | string;
    requiredInputs: string[];
    expectedArtifacts: string[];
    captureSource: string;
    redaction: string;
  }>;
  scenarioAttachments: Array<{
    key: string;
    label: string;
    status: 'covered' | 'missing' | string;
    evidenceCount: number;
    expectedEvidence: string[];
    nextAction?: string;
  }>;
  commandPreview?: {
    command?: string;
    envTemplate?: string;
    requiredInputs?: string[];
    requiredAliases?: string[];
    targetInputs?: string[];
    [key: string]: unknown;
  };
  target?: {
    siteId?: string;
    productId?: string;
    siteSelectorEnv?: string;
    settingsSiteSelectorEnv?: string;
    commerceSiteSelectorEnv?: string;
    [key: string]: unknown;
  };
  redactionPolicy?: Record<string, unknown>;
  secretHandling: string;
}

interface ApiCommerceProductProviderSyncResponse {
  success: boolean;
  data?: {
    sync?: CommerceProductProviderSyncResult | null;
    product: ApiCollectionRecord;
    providerCertification?: ProductProviderCertificationHandoff;
  };
  sync?: CommerceProductProviderSyncResult | null;
  product?: ApiCollectionRecord;
  providerCertification?: ProductProviderCertificationHandoff;
  error?: {
    code?: string;
    message?: string;
    details?: unknown;
  };
}

export interface ProductSubscriptionLifecycle {
  schemaVersion: 'backy.product-subscription-lifecycle.v1';
  generatedAt: string;
  product: {
    id: string;
    slug: string;
    title: string;
    sku: string;
    subscription: {
      enabled: boolean;
      interval: string;
      trialDays: number;
    };
  };
  summary: {
    total: number;
    active: number;
    renewals: number;
    dunning: number;
    paused: number;
    trialEnding: number;
    cancelled: number;
    pending: number;
    revenue: number;
    units: number;
  };
  actionPlan?: {
    schemaVersion: 'backy.product-subscription-action-plan-summary.v1';
    attentionRequired: number;
    executableNow: number;
    handoffRequired: number;
    retryRecommended: number;
  };
  subscriptions: Array<{
    id: string;
    slug: string;
    orderNumber: string;
    customerName: string;
    customerEmail: string;
    paymentProvider: string;
    paymentStatus: string;
    fulfillmentStatus: string;
    lifecycleStatus: 'active' | 'renewal' | 'dunning' | 'paused' | 'trial_will_end' | 'cancelled' | 'pending';
    subscriptionReference: string;
    actionExecutionMode: 'stripe-api' | 'paypal-api' | 'paddle-api' | 'square-api' | 'adyen-api' | 'mollie-api' | 'razorpay-api' | 'http-api' | 'handoff';
    actionExecutionModes?: Record<'pause' | 'resume' | 'cancel', 'stripe-api' | 'paypal-api' | 'paddle-api' | 'square-api' | 'adyen-api' | 'mollie-api' | 'razorpay-api' | 'http-api' | 'handoff'>;
    actionPlan?: {
      schemaVersion: 'backy.product-subscription-action-plan.v1';
      status: 'active' | 'renewal' | 'dunning' | 'paused' | 'trial_will_end' | 'cancelled' | 'pending';
      attention: boolean;
      recommendedAction: 'pause' | 'resume' | 'cancel' | 'none';
      recommendation: string;
      retryRecommended: boolean;
      handoffRequired: boolean;
      availableActions: Array<{
        action: 'pause' | 'resume' | 'cancel';
        enabled: boolean;
        executionMode: 'stripe-api' | 'paypal-api' | 'paddle-api' | 'square-api' | 'adyen-api' | 'mollie-api' | 'razorpay-api' | 'http-api' | 'handoff';
        requiresHandoff: boolean;
        reason: string;
      }>;
      nextExpectedEvents: string[];
    };
    actionHistory: Array<{
      id: string;
      schemaVersion: string;
      action: string;
      status: string;
      provider: string;
      executionMode: string;
      subscriptionReference: string;
      reason: string;
      requestedAt: string;
      completedAt: string | null;
    }>;
    lastAction: {
      id: string;
      schemaVersion: string;
      action: string;
      status: string;
      provider: string;
      executionMode: string;
      subscriptionReference: string;
      reason: string;
      requestedAt: string;
      completedAt: string | null;
    } | null;
    checkoutSessionId: string;
    total: number;
    currency: string;
    productUnits: number;
    productRevenue: number;
    updatedAt: string | null;
    matchedItems: Array<{
      productId: string;
      slug: string;
      title: string;
      sku: string;
      quantity: number;
      lineTotal: number;
    }>;
  }>;
  execution?: {
    schemaVersion: 'backy.product-subscription-execution-readiness.v1';
    actionEndpoint: string;
    supportedActions: Array<'pause' | 'resume' | 'cancel'>;
    providers: Array<{
      provider: 'stripe' | 'paypal' | 'http' | 'manual' | string;
      executionMode: 'stripe-api' | 'paypal-api' | 'paddle-api' | 'square-api' | 'adyen-api' | 'mollie-api' | 'razorpay-api' | 'http-api' | 'handoff';
      configured: boolean;
      nativeConfigured?: boolean;
      httpFallbackConfigured?: boolean;
      nativeDirectActions?: Array<'pause' | 'resume' | 'cancel'>;
      httpFallbackActions?: Array<'pause' | 'resume' | 'cancel'>;
      supportedActions?: Array<'pause' | 'resume' | 'cancel'>;
      referencePattern: string;
      executableSubscriptions: number;
      blocker: string;
    }>;
    summary: {
      executableSubscriptions: number;
      handoffSubscriptions: number;
    };
  };
  certification?: {
    schemaVersion: 'backy.product-subscription-certification.v1';
    status: 'ready' | 'attention';
    requiredGate: string;
    coverage: {
      covered: number;
      total: number;
      missing: string[];
    };
    scenarios: Array<{
      key: string;
      label: string;
      status: 'covered' | 'missing';
      evidenceCount: number;
      expectedEvidence: string[];
      nextAction: string;
    }>;
    providerFamilies: string[];
    secretHandling: string;
  };
  contract: {
    ordersApi: string;
    webhookApi: string;
    reconciliationApi: string;
    supportedLifecycleEvents: string[];
  };
}

export interface ProductSubscriptionLifecycleAction {
  id: string;
  schemaVersion: 'backy.product-subscription-action.v1';
  action: 'pause' | 'resume' | 'cancel';
  status: 'requested' | 'succeeded' | 'failed' | 'requires_action';
  provider: string;
  executionMode: 'stripe-api' | 'paypal-api' | 'paddle-api' | 'square-api' | 'adyen-api' | 'mollie-api' | 'razorpay-api' | 'http-api' | 'handoff';
  productId: string;
  productSlug: string;
  orderId: string;
  orderSlug: string;
  subscriptionReference: string;
  reason: string;
  requestedAt: string;
  completedAt: string | null;
  providerPayload: Record<string, unknown>;
}

interface ApiProductSubscriptionLifecycleResponse {
  success: boolean;
  data?: {
    lifecycle: ProductSubscriptionLifecycle;
  };
  lifecycle?: ProductSubscriptionLifecycle;
  error?: {
    code?: string;
    message?: string;
    details?: unknown;
  };
}

interface ApiProductSubscriptionActionResponse {
  success: boolean;
  data?: {
    action: ProductSubscriptionLifecycleAction;
    record?: ApiCollectionRecord;
    order?: ApiCollectionRecord;
  };
  action?: ProductSubscriptionLifecycleAction;
  error?: {
    code?: string;
    message?: string;
    details?: unknown;
  };
}

export interface AdminOrderShippingLabel {
  id: string;
  status: 'draft' | 'purchased' | 'voided';
  provider: string;
  serviceLevel: string;
  url: string;
  cost: number;
  createdAt: string;
  providerPayload?: Record<string, unknown>;
}

interface ApiOrderShippingLabelResponse {
  success: boolean;
  data?: {
    record: ApiCollectionRecord;
    order?: ApiCollectionRecord;
    label: AdminOrderShippingLabel;
  };
  error?: {
    code?: string;
    message?: string;
    details?: unknown;
  };
}

export interface AdminOrderTrackingStatus {
  status: string;
  provider: string;
  trackingNumber: string;
  trackingUrl: string;
  checkedAt: string;
  providerPayload?: Record<string, unknown>;
}

export interface AdminOrderCompletionWarning {
  code: 'CACHE_INVALIDATION_PENDING' | 'AUDIT_PENDING' | 'WEBHOOK_DELIVERY_PENDING';
  message: string;
}

interface ApiOrderTrackingResponse {
  success: boolean;
  data?: {
    record: ApiCollectionRecord;
    order?: ApiCollectionRecord;
    tracking: AdminOrderTrackingStatus;
    completionWarnings?: AdminOrderCompletionWarning[];
  };
  error?: {
    code?: string;
    message?: string;
    details?: unknown;
  };
}

export interface AdminOrderFulfillmentDispatch {
  id: string;
  status: 'requested' | 'succeeded' | 'failed' | 'requires_action';
  provider: string;
  orderNumber: string;
  requestedAt: string;
  completedAt: string | null;
  providerPayload: Record<string, unknown>;
}

interface ApiOrderFulfillmentResponse {
  success: boolean;
  data?: {
    record: ApiCollectionRecord;
    order?: ApiCollectionRecord;
    fulfillment: AdminOrderFulfillmentDispatch;
  };
  error?: {
    code?: string;
    message?: string;
    details?: unknown;
  };
}

export interface AdminOrderQuote {
  schemaVersion: 'backy.order-quote.v1';
  subtotal: number;
  discountAmount: number;
  taxAmount: number;
  shippingAmount: number;
  total: number;
  currency: string;
  discountCode: string;
  discountRate: number;
  providerAdjustments?: Array<{
    kind: 'tax' | 'shipping' | 'discount';
    provider: 'http' | 'stripe' | 'taxjar' | 'avalara' | 'easypost' | 'shippo';
    status: 'succeeded' | 'failed' | 'skipped';
    url?: string;
    amount?: number;
    lines?: Array<Record<string, unknown>>;
    error?: string;
    statusCode?: number;
    reference?: string;
  }>;
  calculatedAt: string;
}

interface ApiOrderQuoteResponse {
  success: boolean;
  data?: {
    record: ApiCollectionRecord;
    order?: ApiCollectionRecord;
    quote: AdminOrderQuote;
  };
  error?: {
    code?: string;
    message?: string;
    details?: unknown;
  };
}

export interface AdminOrderProviderRefund {
  id: string;
  status: 'requested' | 'succeeded' | 'failed' | 'requires_action';
  provider: string;
  reference: string;
  amount: number;
  currency: string;
  reason: string;
  requestedAt: string;
  completedAt: string | null;
  providerPayload: Record<string, unknown>;
}

interface ApiOrderProviderRefundResponse {
  success: boolean;
  data?: {
    record: ApiCollectionRecord;
    order?: ApiCollectionRecord;
    refund: AdminOrderProviderRefund;
  };
  error?: {
    code?: string;
    message?: string;
    details?: unknown;
  };
}

interface ApiBulkCollectionRecordsResponse {
  success: boolean;
  data?: {
    action: 'delete' | 'updateStatus';
    deleted: number;
    updated: number;
    skipped: number;
    records: ApiCollectionRecord[];
    outcome?: 'complete' | 'partial';
    appliedRecordIds?: string[];
    skippedRecordIds?: string[];
    failedTargets?: Array<{ recordId: string; code: string }>;
    notAttemptedRecordIds?: string[];
    completionWarnings?: string[];
    reloadRequired?: boolean;
    concurrencyBoundary?: 'database-per-record-transaction';

  };
  error?: {
    code?: string;
    message?: string;
    details?: unknown;
  };
}

interface ApiImportCollectionRecordsResponse {
  success: boolean;
  data?: {
    collection: ApiCollection;
    records: ApiCollectionRecord[];
    import: CollectionRecordImportResult;
  };
  error?: {
    code?: string;
    message?: string;
    details?: unknown;
  };
}

interface ApiExportCollectionsBackupResponse {
  success: boolean;
  data?: CollectionBackupExport;
  error?: {
    code?: string;
    message?: string;
    details?: unknown;
  };
}

interface ApiImportCollectionsBackupResponse {
  success: boolean;
  data?: {
    import: CollectionBackupImportSummary;
    collections: ApiCollection[];
    records: ApiCollectionRecord[];
  };
  error?: {
    code?: string;
    message?: string;
    details?: unknown;
  };
}

interface ApiReusableSectionContent {
  elements: CanvasElement[];
  canvasSize?: CanvasSize;
  customCSS?: string;
  customJS?: string;
  contentDocument?: Record<string, unknown>;
  themeTokenRefs?: Record<string, string>;
  assets?: unknown[] | Record<string, unknown>;
  animations?: unknown[] | Record<string, unknown>;
  interactions?: unknown[] | Record<string, unknown>;
  dataBindings?: Record<string, unknown>;
  editableMap?: Record<string, unknown>;
  seo?: Record<string, unknown>;
  metadata?: Record<string, unknown>;
}

interface ApiReusableSection {
  id: string;
  siteId: string;
  name: string;
  slug: string;
  description?: string | null;
  category: string;
  status: 'active' | 'archived';
  tags: string[];
  content: ApiReusableSectionContent;
  metadata?: Record<string, unknown>;
  sourceElementId?: string | null;
  createdBy?: string | null;
  updatedBy?: string | null;
  createdAt?: string;
  updatedAt?: string;
}

interface ApiReusableSectionResponse {
  success: boolean;
  data?: {
    section: ApiReusableSection;
  };
  error?: {
    message?: string;
    details?: unknown;
    code?: string;
  };
}

interface ApiExportReusableSectionsResponse {
  success: boolean;
  data?: {
    export: ReusableSectionsExportSummary;
    sections: ReusableSectionExportEntry[];
  };
  error?: {
    message?: string;
    details?: unknown;
    code?: string;
  };
}

interface ApiImportReusableSectionsResponse {
  success: boolean;
  data?: {
    import: ReusableSectionsImportSummary;
    sections: ApiReusableSection[];
    cacheInvalidation?: unknown;
  };
  error?: {
    message?: string;
    details?: unknown;
    code?: string;
  };
}

interface ApiReusableSectionVersionsResponse {
  success: boolean;
  data?: {
    sectionId: string;
    currentVersion: number;
    versions: ReusableSectionVersion[];
  };
  error?: {
    message?: string;
    details?: unknown;
    code?: string;
  };
}

interface ApiReusableSectionRestoreResponse {
  success: boolean;
  data?: {
    restored: boolean;
    restoredFromVersion: number;
    version: number;
    section: ApiReusableSection;
    cacheInvalidation?: unknown;
  };
  error?: {
    message?: string;
    details?: unknown;
    code?: string;
  };
}

interface ApiReusableSectionInstancesResponse {
  success: boolean;
  data?: ReusableSectionInstancesReport;
  error?: {
    message?: string;
    details?: unknown;
    code?: string;
  };
}

interface ApiReusableSectionInstancesRefreshResponse {
  success: boolean;
  data?: ReusableSectionInstancesRefreshResult;
  error?: {
    message?: string;
    details?: unknown;
    code?: string;
  };
}

interface ApiReusableSectionMetadataResponse {
  success: boolean;
  data?: {
    sectionId: string;
    metadata: Record<string, unknown>;
    library: ReusableSectionLibraryMetadata;
    version: number;
  };
  error?: {
    message?: string;
    details?: unknown;
    code?: string;
  };
}

interface ApiReusableSectionMetadataUpdateResponse {
  success: boolean;
  data?: {
    section: ApiReusableSection;
    metadata: Record<string, unknown>;
    library: ReusableSectionLibraryMetadata;
    version: number;
    cacheInvalidation?: unknown;
  };
  error?: {
    message?: string;
    details?: unknown;
    code?: string;
  };
}

export interface SiteCreateInput {
  name: string;
  slug: string;
  teamId?: string;
  description?: string;
  customDomain?: string | null;
  status?: Site['status'];
  theme?: Partial<ThemeConfig>;
  settings?: Partial<SiteSettings>;
}

export interface UserInput {
  fullName: string;
  email: string;
  role: User['role'];
  status?: User['status'];
  createInvite?: boolean;
}

export interface AdminInviteToken {
  id: string;
  token: string;
  userId?: string;
  email?: string;
  createdAt?: string;
  expiresAt: string;
  requestedById?: string | null;
  deliveryConfigured?: boolean;
  inviteUrl: string;
  delivery?: AdminUserDeliveryResult | null;
}

export interface AdminUserDeliveryResult {
  attempted: boolean;
  provider: 'local-outbox' | 'http-endpoint' | 'resend' | 'smtp';
  status: 'queued' | 'failed';
  deliveryConfigured: boolean;
  statusCode?: number;
  error?: string;
  metadata?: Record<string, unknown>;
}

export interface UserCreateResult {
  user: User;
  invite?: AdminInviteToken | null;
}

export interface UserOwnershipTransferResult {
  previousOwner: User;
  newOwner: User;
  users: User[];
}

export interface UserUpdateInput {
  fullName?: string;
  email?: string;
  role?: User['role'];
  status?: User['status'];
}

export type UserBulkInput =
  | {
      action: 'updateStatus';
      userIds: string[];
      status: User['status'];
    }
  | {
      action: 'delete';
      userIds: string[];
    };

export interface UserBulkResult {
  action: 'delete' | 'updateStatus';
  updated: number;
  deleted: number;
  userIds: string[];
  users: User[];
  outcome: 'complete' | 'partial';
  completionWarnings: string[];
  failedTargets: { userId: string; code: string }[];
  reloadRequired: boolean;
}

export interface UserImportError {
  row: number;
  email?: string;
  message: string;
}

export interface UserImportResult {
  mode?: 'create' | 'upsert';
  dryRun?: boolean;
  created: number;
  updated: number;
  skipped: number;
  errors: UserImportError[];
  rollbackAvailable?: boolean;
  rollbackRequestId?: string | null;
}

export interface UserImportRollbackResult {
  importRequestId?: string | null;
  importAction?: string;
  deleted: number;
  restored: number;
  skipped: Array<{
    userId: string;
    email: string;
    reason: string;
  }>;
  deletedUserIds: string[];
  restoredUserIds: string[];
}

export interface SiteSettingsInput {
  deliveryMode: 'managed-hosting' | 'custom-frontend';
  apiKeys: {
    publicApiKey: string;
    adminApiKey: string;
  };
  auth?: {
    requireTwoFactor?: boolean;
    inviteOnly?: boolean;
    minPasswordLength?: number;
    sessionTimeoutMinutes?: number;
    allowedEmailDomains?: string;
    apiKeyServiceKeys?: ApiKeyServiceKeyEntry[];
    apiKeyRotationHistory?: ApiKeyRotationHistoryEntry[];
    apiKeyRevocationHistory?: ApiKeyRevocationHistoryEntry[];
  };
  integrations?: {
    general?: {
      siteName?: string;
      siteDescription?: string;
      timezone?: string;
    };
    appearance?: {
      primaryColor?: string;
      secondaryColor?: string;
      backgroundColor?: string;
      surfaceColor?: string;
      textColor?: string;
      mutedTextColor?: string;
      fontFamily?: string;
      headingFontFamily?: string;
      bodyFontFamily?: string;
      monoFontFamily?: string;
      baseFontSize?: number;
      radius?: number;
      spacingUnit?: number;
      motionPreset?: string;
    };
    seo?: {
      titleTemplate?: string;
      metaDescription?: string;
      keywords?: string;
      ogImageUrl?: string;
      analyticsId?: string;
    };
    supabase?: {
      projectUrl?: string;
      projectRef?: string;
      databaseEnabled?: boolean;
      storageEnabled?: boolean;
      authEnabled?: boolean;
    };
    storage?: {
      provider?: string;
      bucket?: string;
      publicBaseUrl?: string;
      pathPrefix?: string;
      accessKeyIdSecretRef?: string;
      secretAccessKeySecretRef?: string;
      supabaseKeySecretRef?: string;
      privateFilesEnabled?: boolean;
      imageTransformsEnabled?: boolean;
      lifecyclePolicyEnabled?: boolean;
      lifecycleTempRetentionDays?: number;
      lifecycleNoncurrentVersionDays?: number;
      maxFileSizeMb?: number;
      workspaceStorageLimitMb?: number | null;
      workspaceStorageLimitGb?: number;
      warningThresholdPercent?: number;
      allowedFileTypes?: string;
    };
    vercel?: {
      projectId?: string;
      teamSlug?: string;
      productionDomain?: string;
      autoDeploy?: boolean;
      previewDeployments?: boolean;
      deploymentHistory?: SettingsDeploymentHistoryEntry[];
    };
    commerce?: {
      mode?: 'catalog-only' | 'manual-orders' | 'checkout-provider';
      currency?: string;
      paymentProvider?: 'none' | 'stripe' | 'paypal' | 'paddle' | 'square' | 'adyen' | 'mollie' | 'razorpay' | 'manual';
      providerMode?: 'test' | 'live';
      providerAccountId?: string;
      providerWebhookUrl?: string;
      providerWebhookSecretId?: string;
      providerWebhookEvents?: string;
      reconciliationMode?: 'manual' | 'webhook' | 'scheduled';
      reconciliationWindowHours?: number;
      checkoutSuccessPath?: string;
      checkoutCancelPath?: string;
      guestCheckout?: boolean;
      taxEnabled?: boolean;
      shippingEnabled?: boolean;
      discountsEnabled?: boolean;
      taxRatePercent?: number;
      digitalTaxRatePercent?: number;
      shippingBaseAmount?: number;
      shippingWeightRate?: number;
      discountPercent?: number;
      taxProvider?: 'manual' | 'http' | 'stripe' | 'taxjar' | 'avalara';
      taxProviderUrl?: string;
      shippingProvider?: 'manual' | 'http' | 'easypost' | 'shippo';
      shippingProviderUrl?: string;
      discountProvider?: 'manual' | 'http' | 'stripe';
      discountProviderUrl?: string;
      catalogSyncProvider?: 'manual' | 'http' | 'generic-http' | 'custom-http';
      catalogSyncProviderUrl?: string;
      subscriptionActionProvider?: 'manual' | 'http' | 'generic-http' | 'custom-http';
      subscriptionActionProviderUrl?: string;
      shippingLabelProvider?: 'manual' | 'easypost' | 'shippo';
      shippingOriginAddress?: string;
      shippingDefaultParcel?: string;
      shippingDefaultCarrier?: string;
      shippingDefaultServiceLevel?: string;
      shippingDefaultRateId?: string;
      fulfillmentProvider?: 'manual' | 'http';
      fulfillmentProviderUrl?: string;
      inventoryReservations?: boolean;
      reservationMinutes?: number;
      webhookEventsEnabled?: boolean;
      billingPlan?: 'free' | 'starter' | 'pro' | 'enterprise';
      monthlyOrderLimit?: number;
      productLimit?: number;
      siteLimit?: number;
      teamLimit?: number;
      seatLimit?: number;
      overageMode?: 'block' | 'warn' | 'manual-review';
      billingContactEmail?: string;
    };
    notifications?: {
      email?: {
        newUser?: boolean;
        pagePublished?: boolean;
        formSubmission?: boolean;
        orderCreated?: boolean;
        productLowStock?: boolean;
        comments?: boolean;
        systemUpdates?: boolean;
        recipient?: string;
      };
      inApp?: {
        comments?: boolean;
        mentions?: boolean;
        activity?: boolean;
      };
      digestFrequency?: 'instant' | 'daily' | 'weekly' | 'off';
      webhookUrl?: string;
    };
  };
  runtimeStorage?: {
    provider: 'local' | 's3' | 'supabase';
    configured: boolean;
    publicUrl?: string;
    basePath?: string;
    bucket?: string;
    region?: string;
    endpoint?: string;
    forcePathStyle?: boolean;
    missing: string[];
    error?: string;
  };
  runtimeDatabase?: {
    mode: string;
    provider: string;
    configured: boolean;
    host?: string;
    database?: string;
    path?: string;
    logging?: boolean;
    missing: string[];
    note?: string;
    error?: string;
  };
  runtimeSupabase?: {
    configured: boolean;
    projectUrl?: string;
    projectRef?: string;
    anonKeyConfigured?: boolean;
    serviceRoleConfigured?: boolean;
    databaseUrlConfigured?: boolean;
    storageBucket?: string;
    missing: string[];
  };
  runtimeMediaScanner?: {
    provider: string;
    enabled: boolean;
    configured: boolean;
    endpointConfigured?: boolean;
    host?: string;
    port?: number;
    apiKeyConfigured?: boolean;
    timeoutMs?: number;
    failOpen?: boolean;
    missing: string[];
    error?: string;
  };
  runtimeNotifications?: {
    emailProvider: string;
    configured: boolean;
    productionReady?: boolean;
    from?: string;
    endpointConfigured?: boolean;
    apiKeyConfigured?: boolean;
    smtpHostConfigured?: boolean;
    smtpAuthConfigured?: boolean;
    hostingerApiTokenConfigured?: boolean;
    authenticationVerified?: boolean;
    outboundDeliveryVerified?: boolean;
    missing: string[];
    error?: string;
  };
  runtimeCommerce?: {
    webhookSecretReference?: string;
    webhookSecretConfigured?: boolean;
    webhookSecretSource?: 'none' | 'env' | 'development-direct' | 'unresolved';
    webhookSecretEnvKeys?: string[];
    stripeSecretConfigured?: boolean;
    stripeApiBaseUrl?: string;
    stripeApiVersion?: string;
    stripeTaxApiBaseUrl?: string;
    stripeDiscountApiBaseUrl?: string;
    stripeRefundApiBaseUrl?: string;
    paypalAccessTokenConfigured?: boolean;
    paypalApiBaseUrl?: string;
    paddleApiKeyConfigured?: boolean;
    paddleApiBaseUrl?: string;
    squareAccessTokenConfigured?: boolean;
    squareApiBaseUrl?: string;
    squareVersion?: string;
    adyenApiKeyConfigured?: boolean;
    adyenMerchantAccountConfigured?: boolean;
    adyenApiBaseUrl?: string;
    adyenRecurringApiBaseUrl?: string;
    mollieApiKeyConfigured?: boolean;
    mollieApiBaseUrl?: string;
    razorpayKeyIdConfigured?: boolean;
    razorpayKeySecretConfigured?: boolean;
    razorpayApiBaseUrl?: string;
    paymentProvider?: 'none' | 'stripe' | 'paypal' | 'paddle' | 'square' | 'adyen' | 'mollie' | 'razorpay' | 'manual';
    taxProvider?: 'manual' | 'http' | 'stripe' | 'taxjar' | 'avalara';
    shippingProvider?: 'manual' | 'http' | 'easypost' | 'shippo';
    discountProvider?: 'manual' | 'http' | 'stripe';
    taxJarApiKeyConfigured?: boolean;
    taxJarApiBaseUrl?: string;
    avalaraAccountConfigured?: boolean;
    avalaraLicenseKeyConfigured?: boolean;
    avalaraCompanyCodeConfigured?: boolean;
    avalaraApiBaseUrl?: string;
    easyPostApiKeyConfigured?: boolean;
    easyPostApiBaseUrl?: string;
    shippoApiKeyConfigured?: boolean;
    shippoApiBaseUrl?: string;
    shippingLabelProvider?: 'manual' | 'easypost' | 'shippo';
    shopifyAdminAccessTokenConfigured?: boolean;
    shopifyStoreConfigured?: boolean;
    shopifyStoreDomain?: string;
    shopifyAdminApiBaseUrl?: string;
    bigCommerceAccessTokenConfigured?: boolean;
    bigCommerceStoreConfigured?: boolean;
    bigCommerceStoreHash?: string;
    bigCommerceApiBaseUrl?: string;
    wooCommerceConsumerKeyConfigured?: boolean;
    wooCommerceConsumerSecretConfigured?: boolean;
    wooCommerceStoreConfigured?: boolean;
    wooCommerceStoreUrl?: string;
    wooCommerceApiBaseUrl?: string;
    etsyAccessTokenConfigured?: boolean;
    etsyApiKeyConfigured?: boolean;
    etsyShopConfigured?: boolean;
    etsyShopId?: string;
    etsyApiBaseUrl?: string;
    magentoAccessTokenConfigured?: boolean;
    magentoStoreConfigured?: boolean;
    magentoStoreUrl?: string;
    magentoApiBaseUrl?: string;
    missing: string[];
  };
  runtimeInteractiveComponents?: {
    registryProvider: string;
    registryConfigured: boolean;
    registryUrl?: string;
    bundleBaseUrl?: string;
    signingKeyConfigured?: boolean;
    reviewRequired?: boolean;
    customCodeEnabled?: boolean;
    sandboxOrigin?: string;
    cspConfigured?: boolean;
    iframeSandbox?: string;
    allowedConnectSrc?: string;
    configured: boolean;
    missing: string[];
  };
  runtimePublicApi?: {
    corsAllowedOriginsConfigured: boolean;
    corsAllowedOriginCount: number;
    allowedOrigins: string[];
    exactOriginPolicy: boolean;
    wildcardAllowed: boolean;
    exposedContractHeaders: string[];
    missing: string[];
  };
  completionStatus?: BackyCompletionStatusHandoff;
  mediaStorageHandoff?: SettingsMediaStorageHandoff;
  themeDesignImpact?: SettingsThemeDesignImpact;
  providerCertification?: SettingsProviderCertificationHandoff;
  frontendDatabaseCertification?: FrontendDatabaseCertificationHandoff;
  runtimeVercel?: {
    configured: boolean;
    onVercel?: boolean;
    projectId?: string;
    teamId?: string;
    url?: string;
    environment?: string;
    tokenConfigured?: boolean;
    missing: string[];
  };
}

export interface SettingsInfrastructureDiagnosticCheck {
  label: string;
  ready: boolean;
  required: boolean;
  detail: string;
}

export interface SettingsInfrastructureDiagnostic {
  area: 'database' | 'storage' | 'supabase' | 'mediaScanner' | 'vercel' | 'notifications' | 'commerce' | 'interactiveComponents';
  label: string;
  status: 'ready' | 'warning' | 'blocked';
  summary: string;
  missing: string[];
  checks: SettingsInfrastructureDiagnosticCheck[];
}

export interface SettingsDeploymentHistoryEntry {
  id: string;
  checkedAt: string;
  requestId?: string;
  status: 'ready' | 'warning' | 'blocked';
  projectId?: string;
  productionDomain?: string;
  autoDeploy?: boolean;
  previewDeployments?: boolean;
  readyCount: number;
  warningCount: number;
  blockedCount: number;
  diagnostics: Array<Pick<SettingsInfrastructureDiagnostic, 'area' | 'label' | 'status' | 'summary'>>;
}

export interface SettingsInfrastructureCheckResult {
  diagnostics: SettingsInfrastructureDiagnostic[];
  generatedAt: string;
  requestId?: string;
  historyEntry?: SettingsDeploymentHistoryEntry;
}

export interface SettingsStorageProvisioningCheck {
  label: string;
  ready: boolean;
  detail: string;
}

export interface SettingsStorageProvisioningField {
  name: string;
  secret: boolean;
  required: boolean;
  detected: boolean;
}

export interface SettingsStorageProvisioningResult {
  provider: string;
  status: 'ready' | 'blocked';
  summary: string;
  probePath: string;
  automation?: {
    provider: string;
    action: 'create-or-verify-container';
    status: 'ready' | 'blocked';
    created: boolean;
    checked: boolean;
    target: string;
    detail: string;
  };
  lifecyclePolicy?: {
    provider: string;
    action: 'apply-lifecycle-policy';
    status: 'ready' | 'blocked';
    applied: boolean;
    checked: boolean;
    target: string;
    detail: string;
    policy?: {
      tempRetentionDays: number;
      noncurrentVersionDays: number;
    };
  };
  lifecycleCleanup?: {
    provider: string;
    action: 'cleanup-expired-storage';
    status: 'ready' | 'blocked';
    dryRun: boolean;
    siteId?: string;
    cutoff: {
      probeObjectsBefore: string;
      retainedVersionsBefore?: string;
    };
    deleted: {
      probeObjects: number;
      retainedVersions: number;
      storageObjects: number;
    };
    candidates: {
      probeObjects: number;
      retainedVersions: number;
    };
    errors: string[];
    detail: string;
  };
  secretReferences?: {
    provider: string;
    status: 'ready' | 'blocked';
    summary: string;
    checks: SettingsStorageProvisioningCheck[];
  };
  checks: SettingsStorageProvisioningCheck[];
  credentialRotation?: {
    status: 'ready' | 'blocked';
    summary: string;
    probePath: string;
    fields: SettingsStorageProvisioningField[];
    checks: SettingsStorageProvisioningCheck[];
    nextSteps: string[];
  };
  rotation: {
    fields: SettingsStorageProvisioningField[];
    nextSteps: string[];
  };
  generatedAt: string;
}

export interface SettingsStorageCredentialRotationProbeResult {
  provider: string;
  status: 'ready' | 'blocked';
  summary: string;
  probePath: string;
  fields: SettingsStorageProvisioningField[];
  checks: SettingsStorageProvisioningCheck[];
  nextSteps: string[];
  generatedAt: string;
}

export interface SettingsStorageSecretManagerResult {
  provider: string;
  secretManager: 'vercel-env';
  mode: 'plan' | 'promote' | 'revoke-replacement';
  dryRun: boolean;
  status: 'ready' | 'blocked';
  executed: boolean;
  projectId?: string;
  teamId?: string;
  targetEnvironments: string[];
  summary: string;
  checks: SettingsStorageProvisioningCheck[];
  operations: Array<{
    action: 'upsert' | 'delete';
    name: string;
    source?: string;
    secret: boolean;
    required: boolean;
    ready: boolean;
    executed: boolean;
    detail: string;
  }>;
  nextSteps: string[];
  generatedAt: string;
}

interface ApiSettingsInfrastructureCheckResponse {
  success: boolean;
  requestId?: string;
  data?: SettingsInfrastructureCheckResult;
  error?: {
    message?: string;
  };
}

interface ApiSettingsStorageProvisioningResponse {
  success: boolean;
  data?: SettingsStorageProvisioningResult;
  error?: {
    message?: string;
  };
}

interface ApiSettingsStorageCredentialRotationResponse {
  success: boolean;
  data?: SettingsStorageCredentialRotationProbeResult;
  error?: {
    message?: string;
  };
}

interface ApiSettingsStorageSecretManagerResponse {
  success: boolean;
  data?: SettingsStorageSecretManagerResult;
  error?: {
    message?: string;
  };
}

export interface PageCreateInput {
  title: string;
  slug: string;
  status?: Page['status'];
  scheduledAt?: string | null;
  description?: string;
  template?: string;
  isHomepage?: boolean;
  parentId?: string | null;
  meta?: Record<string, unknown>;
  content?: unknown;
}

export interface PageUpdateInput {
  title?: string;
  slug?: string;
  status?: Page['status'];
  scheduledAt?: string | null;
  description?: string;
  parentId?: string | null;
  meta?: Record<string, unknown>;
  content?: unknown;
  revisionNote?: string;
  updatedBy?: string;
  expectedUpdatedAt?: string;
}

export interface PageStatusMutationInput {
  expectedUpdatedAt?: string;
}

export interface BlogPostInput {
  title: string;
  slug: string;
  excerpt?: string;
  status?: BlogPost['status'];
  scheduledAt?: string | null;
  featuredImageId?: string | null;
  content?: unknown;
  meta?: Record<string, unknown>;
  authorId?: string | null;
  categoryIds?: string[];
  tagIds?: string[];
}

export interface BlogPostUpdateInput {
  title?: string;
  slug?: string;
  excerpt?: string;
  status?: BlogPost['status'];
  scheduledAt?: string | null;
  featuredImageId?: string | null;
  content?: unknown;
  meta?: Record<string, unknown>;
  authorId?: string | null;
  categoryIds?: string[];
  tagIds?: string[];
  revisionNote?: string;
  updatedBy?: string;
  expectedUpdatedAt?: string;
}

export interface BlogPostStatusMutationInput {
  expectedUpdatedAt?: string;
}

export interface BlogCategoryInput {
  name: string;
  slug: string;
  description?: string | null;
  color?: string | null;
}

export interface BlogCategoryUpdateInput {
  name?: string;
  slug?: string;
  description?: string | null;
  color?: string | null;
}

export interface BlogTagInput {
  name: string;
  slug: string;
  description?: string | null;
}

export interface BlogTagUpdateInput {
  name?: string;
  slug?: string;
  description?: string | null;
}

export type FormSubmissionStatus = 'pending' | 'approved' | 'rejected' | 'spam';

export interface FormFieldDefinition {
  key: string;
  label: string;
  type: string;
  placeholder?: string;
  helpText?: string;
  defaultValue?: string;
  options?: string[];
  required?: boolean;
  validation?: Array<{
    type: string;
    value?: string | number;
    message: string;
  }>;
}

export interface FormDefinition {
  version?: string;
  id: string;
  siteId: string;
  pageId?: string | null;
  postId?: string | null;
  name: string;
  title?: string | null;
  description?: string | null;
  audience: 'public' | 'authenticated' | 'adminOnly';
  isActive: boolean;
  fields: FormFieldDefinition[];
  notificationEmail?: string | null;
  successRedirectUrl?: string | null;
  successMessage?: string | null;
  enableHoneypot?: boolean;
  enableCaptcha?: boolean;
  spamSettings?: {
    minFillMs?: number;
    rateLimitWindowMs?: number;
    rateLimitMax?: number;
    duplicateWindowMs?: number;
    blockedTerms?: string[];
  };
  consentSettings?: {
    policyLabel?: string;
    retentionDays?: number;
    deleteAfterDays?: number;
    requestEmail?: string | null;
    exportIncludesIp?: boolean;
  };
  notificationWebhook?: string | null;
  moderationMode?: 'manual' | 'auto-approve';
  contactShare?: {
    enabled: boolean;
    nameField?: string;
    emailField?: string;
    phoneField?: string;
    notesField?: string;
    dedupeByEmail?: boolean;
  };
  collectionTarget?: {
    enabled: boolean;
    collectionId: string;
    fieldMap?: Record<string, string>;
    slugField?: string;
  };
  settings?: Record<string, unknown>;
  createdBy?: string | null;
  updatedBy?: string | null;
  createdAt: string;
  updatedAt: string;
}

export type FormDefinitionInput = Omit<FormDefinition, 'id' | 'siteId' | 'createdAt' | 'updatedAt'> & {
  frontendDesignTemplateId?: string;
  id?: string;
  siteId?: string;
};

export interface FormSubmission {
  id: string;
  formId: string;
  siteId: string;
  pageId?: string | null;
  postId?: string | null;
  values: Record<string, unknown>;
  ipHash?: string | null;
  userAgent?: string | null;
  requestId?: string | null;
  status: FormSubmissionStatus;
  reviewedBy?: string | null;
  reviewedAt?: string | null;
  adminNotes?: string | null;
  updatedAt?: string;
  collectionRecord?: {
    siteId: string;
    collectionId: string;
    collectionSlug: string;
    recordId: string;
    recordSlug: string;
    status: string;
    createdAt: string;
  } | null;
  collectionRecordErrors?: Array<{ field: string; message: string }>;
  submittedAt: string;
}

export interface FormSubmissionList {
  data: FormSubmission[];
  pagination?: {
    total: number;
    limit: number;
    offset: number;
    hasMore: boolean;
  };
}

export type DeliveryReviewEvidence = 'provider-console-reviewed' | 'recipient-report-reviewed' | 'outcome-unavailable';
export interface DeliveryReconciliation {
  id: string;
  version: number;
  actorId: string;
  requestId: string;
  createdAt: string;
  observedUpdatedAt: string;
  observedState: 'pending' | 'uncertain';
  evidence: DeliveryReviewEvidence;
  disposition: 'retain-without-resend';
}
export interface DeliveryProviderEvidence {
  provider: 'webhook' | 'local-outbox' | 'http-endpoint' | 'resend' | 'smtp' | 'hostinger';
  observedAt: string;
  statusCode?: number;
  providerMessageId?: string;
  outboxOnly?: boolean;
}
export interface DeliveryReviewFields {
  updatedAt?: string;
  providerEvidence?: DeliveryProviderEvidence | null;
  reconciliationVersion?: number;
  reconciliations?: DeliveryReconciliation[];
}
export interface DeliveryReviewRequest {
  expectedUpdatedAt: string;
  expectedState: 'pending' | 'uncertain';
  expectedReviewVersion: number;
  evidence: DeliveryReviewEvidence;
  disposition: 'retain-without-resend';
}
export interface DeliveryReviewOutcome<T> {
  attempt: T;
  reconciliation: DeliveryReconciliation;
  completionWarnings: Array<{ code: 'DELIVERY_RECONCILIATION_AUDIT_PENDING'; message: string }>;
}

export interface FormDeliveryEvent extends DeliveryReviewFields {
  id: string;
  siteId: string;
  kind: string;
  formId?: string | null;
  commentId?: string | null;
  submissionId?: string | null;
  target: string;
  status: 'queued' | 'succeeded' | 'failed' | 'received' | string;
  statusCode?: number;
  requestId?: string | null;
  reason?: string | null;
  actor?: string | null;
  metadata?: Record<string, unknown>;
  error?: string;
  createdAt: string;
}

export interface CommentDeliveryEvent extends DeliveryReviewFields {
  id: string;
  siteId: string;
  kind: 'comment-submitted' | 'comment-status' | 'comment-reported' | string;
  commentId?: string | null;
  target: string;
  status: 'queued' | 'succeeded' | 'failed' | 'received' | string;
  statusCode?: number;
  requestId?: string | null;
  reason?: string | null;
  actor?: string | null;
  metadata?: Record<string, unknown>;
  error?: string;
  createdAt: string;
}

export interface OrderDeliveryEvent {
  id: string;
  siteId: string;
  kind: 'commerce-order' | 'commerce-product' | string;
  target: string;
  status: 'queued' | 'succeeded' | 'failed' | 'received' | string;
  statusCode?: number;
  requestId?: string | null;
  reason?: string | null;
  actor?: string | null;
  metadata?: Record<string, unknown>;
  error?: string;
  createdAt: string;
}

export interface CommentDeliveryEventList {
  events: CommentDeliveryEvent[];
  count: number;
  pagination?: ApiPagination;
}

export interface OrderDeliveryEventList {
  events: OrderDeliveryEvent[];
  count: number;
  pagination?: ApiPagination;
}

export interface CommentDeliveryRetryDelivery {
  attemptId?: string;
  durableState?: 'pending' | 'succeeded' | 'failed' | 'uncertain';
  completionWarnings?: string[];
  attempted: boolean;
  channel?: 'webhook' | 'email' | string;
  target?: string;
  status: 'queued' | 'succeeded' | 'failed' | string;
  statusCode?: number;
  provider?: string;
  error?: string;
  metadata?: Record<string, unknown>;
}

export interface FormDeliveryEventList {
  events: FormDeliveryEvent[];
  count: number;
  pagination?: ApiPagination;
}

export interface FormWebhookRetryDelivery {
  attemptId?:string;
  durableState?:'pending'|'succeeded'|'failed'|'uncertain';
  completionWarnings?:string[];
  attempted: boolean;
  target?: string;
  status: 'queued' | 'succeeded' | 'failed' | string;
  statusCode?: number;
  error?: string;
}

export interface FormConsentRetentionResult {
  formId: string;
  dryRun: boolean;
  policy: {
    deleteAfterDays: number;
    now: string;
  };
  consentFieldKeys: string[];
  scanned: number;
  due: number;
  anonymized: number;
  submissions: FormSubmission[];
}

export interface FormsAnalytics {
  summary: {
    forms: number;
    activeForms: number;
    inactiveForms: number;
    submissions: number;
    pending: number;
    approved: number;
    rejected: number;
    spam: number;
    routedToCollections: number;
    conversionRate: number;
    spamRate: number;
  };
  trend: Array<{
    date: string;
    total: number;
    pending: number;
    approved: number;
    rejected: number;
    spam: number;
  }>;
  forms: Array<{
    formId: string;
    name: string;
    title: string | null;
    isActive: boolean;
    submissions: number;
    pending: number;
    approved: number;
    rejected: number;
    spam: number;
    routedToCollections: number;
    lastSubmittedAt: string | null;
  }>;
  leads?: {
    summary: {
      contacts: number;
      captureRate: number;
      lifecycle: Record<ContactStatus, number>;
      quality: {
        missingEmail: number;
        missingPhone: number;
        needsNotes: number;
        hasSourceValues: number;
        readyToPromote: number;
        duplicateEmail: number;
        duplicateEmailGroups: number;
      };
      savedLists: number;
    };
    segments: ContactSegment[];
    savedLists: ContactSavedList[];
    forms: Array<{
      formId: string;
      name: string;
      title: string | null;
      contactShareEnabled: boolean;
      contacts: number;
      qualified: number;
      readyToPromote: number;
    }>;
  };
}

export type ContactStatus = Contact['status'];
export type AdminContact = Contact;

export interface NewsletterSubscriberRecord {
  id: string;
  email?: string | null;
  name?: string | null;
  formId: string;
  formTitle?: string | null;
  contactStatus: ContactStatus;
  newsletterStatus?: NonNullable<Contact['newsletterSubscriptionStatus']>;
  subscriptionStatus: 'subscribed' | 'unsubscribed';
  topics?: string | null;
  source?: string | null;
  consent?: boolean | null;
  consentText?: string | null;
  sendReady?: boolean;
  subscribedAt?: string | null;
  unsubscribedAt?: string | null;
  createdAt: string;
  updatedAt: string;
  sourceValues?: Record<string, unknown>;
}

export interface NewsletterSubscriberInput {
  email: string;
  name?: string | null;
  topics?: string | null;
  source?: string | null;
  consent?: boolean;
  consentText?: string | null;
  status?: 'subscribed' | 'unsubscribed';
  contactStatus?: ContactStatus;
  formId?: string;
}

export type NewsletterIssueAudience = 'all' | 'sendable' | 'held';

export interface NewsletterIssueDraftInput {
  postId: string;
  audience?: NewsletterIssueAudience;
  recipientLimit?: number;
  subjectOverride?: string | null;
  preheaderOverride?: string | null;
  templateId?: string | null;
}

export interface NewsletterIssueDraft {
  id: string;
  status: 'ready-for-provider-draft' | 'needs-published-post' | 'needs-send-ready-subscribers';
  templateId?: string | null;
  site: {
    id: string;
    slug?: string | null;
    name?: string | null;
  };
  sourcePost: {
    schemaVersion: string;
    id: string;
    title: string;
    slug: string;
    excerpt: string;
    path: string;
    status: BlogPost['status'];
    authorId?: string | null;
    categoryIds: string[];
    tagIds: string[];
    featuredImageId?: string | null;
    publishedAt?: string | null;
    scheduledAt?: string | null;
    updatedAt: string;
    contentSummary: Record<string, unknown>;
  };
  copy: {
    subject: string;
    preheader: string;
    suggestedSections: string[];
  };
  urls: Record<string, string>;
  audience: {
    requested: NewsletterIssueAudience;
    recipientLimit: number;
    selectedRecipientCount: number;
    selectedRecipientIds: string[];
    totalMatchedRecipients: number;
    totalSubscribers: number;
    sendReadySubscribers: number;
    heldOrSuppressed: number;
    unsubscribedOrArchived: number;
  };
  syncContract: Record<string, unknown>;
  providerBoundary: Record<string, unknown>;
}

export interface NewsletterIssueDraftHandoff {
  schemaVersion: 'backy.newsletter-issue-draft.v1';
  generatedAt: string;
  issueDraft: NewsletterIssueDraft;
  handoff: Record<string, string>;
}

export interface ContactListFilters {
  /** Complete management reads must not invent pagination for legacy responses. */
  requirePagination?: boolean;
  status?: ContactStatus | 'all';
  requestId?: string;
  limit?: number;
  offset?: number;
}

export interface ContactListResult {
  contacts: AdminContact[];
  count: number;
  pagination: ApiPagination;
}

export interface ContactSegment {
  id: ContactStatus | 'all' | 'missing-email' | 'missing-phone' | 'needs-notes' | 'has-source-values' | 'ready-to-promote' | 'duplicate-email';
  label: string;
  kind: 'system' | 'lifecycle' | 'quality';
  count: number;
  contactIds: string[];
  formIds: string[];
  description: string;
}

export interface ContactSegmentSummary {
  forms: number;
  contacts: number;
  lifecycle: Record<ContactStatus, number>;
  quality: {
    missingEmail: number;
    missingPhone: number;
    needsNotes: number;
    hasSourceValues: number;
    readyToPromote: number;
    duplicateEmail: number;
    duplicateEmailGroups: number;
  };
}

export interface ContactSegmentAnalytics {
  summary: ContactSegmentSummary;
  segments: ContactSegment[];
  forms: Array<{
    id: string;
    name: string;
    title: string | null;
    isActive: boolean;
    contactShare: {
      enabled: boolean;
      dedupeByEmail: boolean;
    };
  }>;
}

export interface ContactSavedList extends SiteContactSavedList {
  matchedCount: number;
  contactIds: string[];
  formIds: string[];
}

export interface ContactInput {
  name?: string | null;
  email?: string | null;
  phone?: string | null;
  notes?: string | null;
  status?: ContactStatus;
  pageId?: string | null;
  postId?: string | null;
  requestId?: string | null;
  sourceValues?: Record<string, unknown>;
  newsletterSubscriptionStatus?: AdminContact['newsletterSubscriptionStatus'];
  newsletterSubscribedAt?: string | null;
  newsletterUnsubscribedAt?: string | null;
  newsletterTopics?: string | null;
  newsletterSource?: string | null;
  newsletterConsent?: boolean | null;
  newsletterConsentText?: string | null;
  upsertByEmail?: boolean;
}

export interface ContactPromotionResult {
  contact: AdminContact;
  user: User;
  existingUser: boolean;
  invite?: {
    id: string;
    token: string;
    inviteUrl: string;
    expiresAt: string;
  } | null;
}

export interface ContactSyncDelivery {
  target: string;
  status: 'queued' | 'succeeded' | 'failed';
  statusCode?: number | null;
  error?: string | null;
  count: number;
  contactIds: string[];
}

export interface ContactSyncResult {
  formId: string;
  delivery: ContactSyncDelivery;
}

export interface ContactConsentEvidence {
  id: string;
  formId: string;
  pageId?: string | null;
  postId?: string | null;
  status: ContactStatus;
  name?: string | null;
  email?: string | null;
  phone?: string | null;
  requestId?: string | null;
  sourceSubmissionId?: string | null;
  sourceIpHash?: string | null;
  consentValues: Record<string, unknown>;
  dueAt?: string | null;
  due: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface ContactConsentRetentionResult {
  formId: string;
  dryRun: boolean;
  policy: {
    deleteAfterDays: number;
    now: string;
  };
  consentFieldKeys: string[];
  scanned: number;
  due: number;
  anonymized: number;
  contacts: ContactConsentEvidence[];
}

export interface ContactCustomerPromotionResult {
  contact: AdminContact;
  collection: Collection;
  record: CollectionRecord;
  existingRecord: boolean;
  createdCollection: boolean;
}

export interface ContactImportResult {
  created: number;
  updated: number;
  skipped: number;
  errors: Array<{
    row: number;
    email?: string;
    message: string;
    details?: unknown;
  }>;
}

export type CommentModerationStatus = CommentStatus;
export type CommentModerationTarget = CommentTargetType | 'all';
export type CommentModerationSort = 'newest' | 'oldest';

export type AdminComment = Comment;

export interface AdminCommentBlocklistEntry {
  id: string;
  siteId: string;
  type: 'email' | 'ip';
  value: string;
  reason: string;
  actor?: string | null;
  requestId?: string | null;
  createdAt: string;
}

export interface CommentListFilters {
  status?: CommentStatus | 'all';
  targetType?: CommentModerationTarget;
  targetId?: string;
  requestId?: string;
  q?: string;
  parentOnly?: boolean;
  parentId?: string | null;
  commentThreadId?: string;
  sort?: CommentModerationSort;
  limit?: number;
  offset?: number;
}

export interface CommentListResult {
  comments: AdminComment[];
  count: number;
  pagination: ApiPagination;
}

export interface CommentBlocklistFilters {
  type?: 'email' | 'ip' | 'all';
  q?: string;
  limit?: number;
  offset?: number;
}

export interface CommentBlocklistResult {
  blocklist: AdminCommentBlocklistEntry[];
  count: number;
  pagination: ApiPagination;
}

export interface CreateCommentInput {
  targetType: CommentTargetType;
  targetId: string;
  content: string;
  authorName?: string;
  authorEmail?: string;
  authorWebsite?: string;
  parentId?: string | null;
  commentThreadId?: string;
  moderationMode?: 'manual' | 'auto-approve';
  requestId?: string;
}

export interface CommentAnalytics {
  siteId: string;
  generatedAt: string;
  windowDays: number;
  totals: {
    comments: number;
    allTimeComments: number;
    pending: number;
    approved: number;
    rejected: number;
    spam: number;
    blocked: number;
    reported: number;
    reviewed: number;
    unreviewed: number;
    replies: number;
  };
  byStatus: Record<CommentModerationStatus, number>;
  reports: {
    comments: number;
    reasons: Array<{ reason: string; count: number }>;
  };
  threads: {
    total: number;
    withReplies: number;
    reported: number;
    pendingReplies: number;
    top: Array<{
      id: string;
      targetType: CommentTargetType;
      targetId: string;
      total: number;
      replies: number;
      pending: number;
      reported: number;
      latestAt: string;
    }>;
  };
  targets: Array<{
    targetType: CommentTargetType;
    targetId: string;
    total: number;
    pending: number;
    reported: number;
    replies: number;
  }>;
  daily: Array<{
    date: string;
    submitted: number;
    reviewed: number;
    reported: number;
  }>;
}

export interface UpdateCommentsInput {
  commentIds: string[];
  status?: CommentStatus;
  action?: 'clearReports';
  clearReports?: boolean;
  reviewedBy?: string | null;
  actor?: string | null;
  rejectionReason?: string | null;
  blockReason?: string | null;
}

export interface UpdateCommentThreadInput {
  parentId: string | null;
  commentThreadId?: string | null;
  actor?: string | null;
  requestId?: string;
}

export interface UpdateCommentsResult {
  completionWarnings?: string[];
  concurrencyBoundary?: 'database-site-row-lock' | 'demo-single-process';
  updated: AdminComment[];
  updatedCount: number;
  missingIds: string[];
}

export interface BlogCategory {
  id: string;
  siteId: string;
  name: string;
  slug: string;
  description: string | null;
  color: string | null;
  postCount: number;
  updatedAt?: string;
  createdAt?: string;
}

export interface BlogTag {
  id: string;
  siteId: string;
  name: string;
  slug: string;
  description: string | null;
  postCount: number;
  updatedAt?: string;
  createdAt?: string;
}

export interface BlogAuthor {
  id: string;
  siteId: string;
  name: string;
  slug: string;
  role: User['role'] | 'contributor';
  status: User['status'] | 'external';
  postCount: number;
}

export interface ContentRevision {
  id: string;
  targetType: 'page' | 'post';
  note: string | null;
  parentRevisionId: string | null;
  operation: string | null;
  restoreTargetRevisionId: string | null;
  metadata: Record<string, unknown>;
  createdBy: string | null;
  createdAt: string;
  branchMetadata?: ContentRevisionBranchMetadata | null;
  snapshotTitle: string;
  snapshotSlug: string;
  snapshotStatus: Page['status'] | BlogPost['status'];
  snapshotUpdatedAt: string | null;
  snapshotExcerpt: string | null;
  snapshotAuthorId: string | null;
  snapshotFeaturedImageId: string | null;
  snapshotCategoryIds: string[];
  snapshotTagIds: string[];
  snapshotMetaTitle: string | null;
  snapshotMetaDescription: string | null;
  snapshotCanvas: ContentRevisionCanvasSummary;
  snapshotElements: CanvasElement[];
}

export interface ContentRevisionCanvasSummary {
  rootLayerCount: number;
  totalLayerCount: number;
  containerLayerCount: number;
  maxDepth: number;
  canvasWidth: number | null;
  canvasHeight: number | null;
  serializedBytes: number;
}

export interface ContentRevisionSummary {
  count: number;
  latest: ContentRevision | null;
}

export interface PreviewLink {
  previewToken: string;
  expiresAt: string;
  url: string;
}

export type CollectionFieldType = ApiCollectionFieldType;

export interface CollectionField {
  id?: string;
  key: string;
  label: string;
  type: CollectionFieldType;
  required: boolean;
  unique: boolean;
  sortOrder: number;
  helpText?: string | null;
  options?: string[];
  referenceCollectionId?: string | null;
  defaultValue?: unknown;
  validation?: Record<string, unknown>;
}

export interface CollectionPermissions {
  publicRead: boolean;
  publicCreate: boolean;
  publicUpdate: boolean;
  publicDelete: boolean;
}

export interface Collection {
  version?: string;
  id: string;
  siteId: string;
  name: string;
  slug: string;
  routePattern?: string | null;
  listRoutePattern?: string | null;
  description: string | null;
  status: 'draft' | 'published' | 'archived';
  fields: CollectionField[];
  permissions: CollectionPermissions;
  metadata?: Record<string, unknown>;
  createdAt?: string;
  updatedAt?: string;
}

export interface CollectionRecord {
  version?: string;
  id: string;
  siteId: string;
  collectionId: string;
  slug: string;
  status: Page['status'];
  values: Record<string, unknown>;
  createdAt?: string;
  updatedAt?: string;
  publishedAt?: string | null;
  scheduledAt?: string | null;
}

export interface CollectionInput {
  expectedVersion?: string;
  frontendDesignTemplateId?: string;
  name: string;
  slug: string;
  routePattern?: string | null;
  listRoutePattern?: string | null;
  description?: string | null;
  status?: Collection['status'];
  fields?: CollectionField[];
  permissions?: CollectionPermissions;
  metadata?: Record<string, unknown>;
}

export interface CollectionRecordInput {
  slug: string;
  status?: Page['status'];
  scheduledAt?: string | null;
  frontendDesignTemplateId?: string;
  values: Record<string, unknown>;
}

export interface CollectionRecordListFilters {
  status?: Page['status'] | '';
  search?: string;
  fieldKey?: string;
  fieldValue?: string;
  sortBy?: string;
  sortDirection?: 'asc' | 'desc';
  limit?: number;
  offset?: number;
}

export interface CollectionRecordPagination {
  total: number;
  limit: number;
  offset: number;
  hasMore: boolean;
}

export interface CollectionRecordListResult {
  records: CollectionRecord[];
  pagination: CollectionRecordPagination;
}

export interface BulkCollectionRecordResult {
  action: 'delete' | 'updateStatus';
  deleted: number;
  updated: number;
  skipped: number;
  records: CollectionRecord[];
  outcome?: 'complete' | 'partial';
  appliedRecordIds?: string[];
  skippedRecordIds?: string[];
  failedTargets?: Array<{ recordId: string; code: string }>;
  notAttemptedRecordIds?: string[];
  completionWarnings?: string[];
  reloadRequired?: boolean;
  concurrencyBoundary?: 'database-per-record-transaction';
}

export interface CollectionRecordImportError {
  row: number;
  slug?: string;
  message: string;
  details?: unknown;
}

export interface CollectionRecordImportResult {
  created: number;
  updated: number;
  skipped: number;
  errors: CollectionRecordImportError[];
}

export interface CollectionBackupRecord {
  sourceRecordId?: string;
  slug: string;
  status: Page['status'];
  values: Record<string, unknown>;
  publishedAt?: string | null;
  scheduledAt?: string | null;
}

export interface CollectionBackupCollection {
  sourceCollectionId?: string;
  name: string;
  slug: string;
  description?: string | null;
  status: Collection['status'];
  routePattern?: string | null;
  listRoutePattern?: string | null;
  fields: CollectionField[];
  permissions?: Partial<CollectionPermissions>;
  metadata?: Record<string, unknown>;
  records: CollectionBackupRecord[];
}

export interface CollectionBackupExport {
  backup: {
    schemaVersion: 'backy.collections.backup.v1';
    exportedAt: string;
    siteId: string;
    siteSlug?: string;
    collectionCount: number;
    recordCount: number;
  };
  collections: CollectionBackupCollection[];
}

export interface CollectionBackupImportSummary {
  createdCollections: number;
  updatedCollections: number;
  createdRecords: number;
  updatedRecords: number;
  totalCollections: number;
  totalRecords: number;
}

export interface CollectionBackupImportResult {
  import: CollectionBackupImportSummary;
  collections: Collection[];
  records: CollectionRecord[];
}

export interface ReusableSectionContent {
  elements: CanvasElement[];
  canvasSize?: CanvasSize;
  customCSS?: string;
  customJS?: string;
  contentDocument?: Record<string, unknown>;
  themeTokenRefs?: Record<string, string>;
  assets?: unknown[] | Record<string, unknown>;
  animations?: unknown[] | Record<string, unknown>;
  interactions?: unknown[] | Record<string, unknown>;
  dataBindings?: Record<string, unknown>;
  editableMap?: Record<string, unknown>;
  seo?: Record<string, unknown>;
  metadata?: Record<string, unknown>;
}

export interface ReusableSection {
  id: string;
  siteId: string;
  name: string;
  slug: string;
  description: string | null;
  category: string;
  status: 'active' | 'archived';
  tags: string[];
  content: ReusableSectionContent;
  metadata?: Record<string, unknown>;
  sourceElementId: string | null;
  createdBy: string | null;
  updatedBy: string | null;
  createdAt?: string;
  updatedAt?: string;
}

export interface ReusableSectionInput {
  frontendDesignTemplateId?: string;
  name: string;
  slug?: string;
  description?: string | null;
  category?: string;
  status?: 'active' | 'archived';
  tags?: string[];
  content: ReusableSectionContent;
  metadata?: Record<string, unknown>;
  sourceElementId?: string | null;
  createdBy?: string | null;
  updatedBy?: string | null;
}

export interface ReusableSectionListFilters {
  status?: 'active' | 'archived' | 'all';
  category?: string;
  tag?: string;
  search?: string;
}

export interface InteractiveComponentRegistryEntry {
  componentKey: string;
  displayName: string;
  type: 'interactiveFigure' | 'codeComponent' | string;
  status: 'active' | 'disabled' | string;
  version: string;
  renderMode: 'trusted-component' | 'sandbox-iframe' | 'static-fallback' | string;
  source: 'built-in' | 'registry' | 'custom' | string;
  description?: string;
  allowedDataScopes?: string[];
  controls?: Array<Record<string, unknown>>;
  fallback?: {
    required?: boolean;
    supported?: string[];
    [key: string]: unknown;
  };
  security?: Record<string, unknown>;
  integrity?: Record<string, unknown>;
  runtime?: {
    sandboxUrl?: string | null;
    bundleUrl?: string | null;
    iframeSandbox?: string;
    allowedPermissions?: string[];
    postMessageProtocol?: string;
    [key: string]: unknown;
  };
  dependencyPolicy?: Record<string, unknown>;
  compatibility?: Record<string, unknown>;
  dataBindingPresets?: Array<Record<string, unknown>>;
  [key: string]: unknown;
}

export interface InteractiveComponentRegistry {
  schemaVersion: 'backy.interactive-component-registry.v1' | string;
  siteId: string;
  contract?: Record<string, unknown>;
  components: InteractiveComponentRegistryEntry[];
  pagination?: {
    total?: number;
    limit?: number;
    offset?: number;
    hasMore?: boolean;
  };
}

export interface ReusableSectionsExportFilters extends ReusableSectionListFilters {
  sectionIds?: string[];
}

export interface ReusableSectionsExportSummary {
  schemaVersion: 'backy.reusable-sections.export.v1' | string;
  exportedAt: string;
  siteId: string;
  siteSlug?: string;
  sectionCount: number;
}

export interface ReusableSectionExportEntry {
  sourceSectionId?: string;
  name: string;
  slug: string;
  description?: string | null;
  category?: string;
  status?: ReusableSection['status'];
  tags?: string[];
  content: ReusableSectionContent;
  metadata?: Record<string, unknown>;
  sourceElementId?: string | null;
}

export interface ReusableSectionsExport {
  export: ReusableSectionsExportSummary;
  sections: ReusableSectionExportEntry[];
}

export interface ReusableSectionsImportSummary {
  created: number;
  updated: number;
  total: number;
}

export interface ReusableSectionsImportInput {
  sections: ReusableSectionExportEntry[];
  upsert?: boolean;
  importedBy?: string;
}

export interface ReusableSectionsImportResult {
  import: ReusableSectionsImportSummary;
  sections: ReusableSection[];
  cacheInvalidation?: unknown;
}

export interface ReusableSectionVersion {
  version: number;
  current?: boolean;
  capturedAt?: string;
  requestId?: string;
  name: string;
  slug: string;
  description?: string | null;
  category: string;
  status: string;
  tags: string[];
  content: unknown;
  sourceElementId?: string | null;
  updatedBy?: string | null;
  updatedAt: string;
}

export interface ReusableSectionVersions {
  sectionId: string;
  currentVersion: number;
  versions: ReusableSectionVersion[];
}

export interface ReusableSectionVersionRestoreInput {
  expectedVersion?: number;
  expectedUpdatedAt?: string;
  restoredBy?: string;
  updatedBy?: string;
}

export interface ReusableSectionVersionRestoreResult {
  restored: boolean;
  restoredFromVersion: number;
  version: number;
  section: ReusableSection;
  cacheInvalidation?: unknown;
}

export interface ReusableSectionInstance {
  elementId: string;
  elementType: string;
  path: string;
  mode: string;
  sourceUpdatedAt?: string;
  stale: boolean;
}

export interface ReusableSectionInstanceTargetReport {
  type: 'page' | 'post' | 'product';
  id: string;
  title: string;
  slug: string;
  status?: string;
  updatedAt?: string;
  instances: ReusableSectionInstance[];
}

export interface ReusableSectionInstancesReport {
  sectionId: string;
  sourceUpdatedAt?: string;
  targets: ReusableSectionInstanceTargetReport[];
  totals: {
    targets: number;
    instances: number;
    stale: number;
  };
}

export interface ReusableSectionInstancesFilters {
  targetType?: 'page' | 'post' | 'product' | 'all';
  targetId?: string;
}

export interface ReusableSectionInstancesRefreshInput extends ReusableSectionInstancesFilters {
  dryRun?: boolean;
  updatedBy?: string;
  reviewedPreview?: ReusableSectionReviewedPreview;
}

export interface ReusableSectionReviewedPreview {
  schemaVersion: 'backy.reusable-section-propagation-preview.v1'; siteId: string; sectionId: string;
  sourceFingerprint: string; inventoryFingerprint: string;
  scope: { targetType: 'page' | 'post' | 'product' | 'all'; targetId: string | null; includeProducts: boolean };
  targets: Array<{ type: 'page' | 'post' | 'product'; id: string; collectionId?: string; updatedAt: string; contentFingerprint: string }>;
}

export interface ReusableSectionInstancesRefreshResult {
  dryRun: boolean;
  sectionId: string;
  sourceUpdatedAt?: string;
  reviewedPreview: ReusableSectionReviewedPreview;
  outcome: 'complete' | 'partial';
  completionWarnings: string[];
  concurrencyBoundary: 'database-serializable-transaction' | 'demo-single-process';
  refreshedTargets: Array<{
    type: 'page' | 'post' | 'product';
    id: string;
    title: string;
    slug: string;
    status?: string;
    refreshed: number;
    detached?: number;
  }>;
  totals: {
    targets: number;
    instances: number;
    detached?: number;
    publishedTargets?: number;
  };
  cacheInvalidation?: unknown;
}

export interface ReusableSectionLibraryMetadata {
  displayName?: string;
  summary?: string;
  usageNotes?: string;
  thumbnailMediaId?: string;
  frontendDesignTemplateId?: string;
  previewPath?: string;
  labels?: string[];
  owner?: Record<string, unknown>;
  designSystem?: Record<string, unknown>;
  [key: string]: unknown;
}

export interface ReusableSectionMetadata {
  sectionId: string;
  metadata: Record<string, unknown>;
  library: ReusableSectionLibraryMetadata;
  version: number;
}

export interface ReusableSectionMetadataPatchInput {
  expectedVersion?: number;
  expectedUpdatedAt?: string;
  updatedBy?: string;
  metadata?: Record<string, unknown>;
  displayName?: string | null;
  summary?: string | null;
  usageNotes?: string | null;
  thumbnailMediaId?: string | null;
  frontendDesignTemplateId?: string | null;
  previewPath?: string | null;
  labels?: string[] | string | null;
  owner?: Record<string, unknown> | null;
  designSystem?: Record<string, unknown> | null;
}

export interface ReusableSectionMetadataUpdateResult extends ReusableSectionMetadata {
  section: ReusableSection;
  cacheInvalidation?: unknown;
}

const getEnvValue = (key: string): string => {
  const env = (import.meta as unknown as { env?: Record<string, string | undefined> }).env ?? {};
  return env[key]?.trim() ?? '';
};

export const getAdminApiBase = (): string => {
  const envBase = (
    getEnvValue('VITE_BACKY_ADMIN_API_BASE_URL') ||
    getEnvValue('VITE_ADMIN_API_URL') ||
    getEnvValue('VITE_BACKY_PUBLIC_API_BASE_URL') ||
    getEnvValue('VITE_PUBLIC_API_URL') ||
    getEnvValue('VITE_API_BASE_URL') ||
    ''
  ).trim();

  if (!envBase && isLocalAdminDevHost()) {
    return `${getLocalBackendOrigin()}/api/admin`;
  }

  const base = normalizeLocalBackendBase(envBase || (typeof window !== 'undefined' ? window.location.origin : getLocalBackendOrigin()));
  return `${base.replace(/\/api\/admin$/, '').replace(/\/api$/, '').replace(/\/$/, '')}/api/admin`;
};

const getPublicApiBase = (): string => (
  getAdminApiBase().replace(/\/api\/admin$/, '/api')
);

const getAdminApiKey = (): string => {
  if (typeof window !== 'undefined') return '';

  return (
    getEnvValue('VITE_BACKY_ADMIN_API_KEY') ||
    getEnvValue('VITE_ADMIN_API_KEY') ||
    ''
  );
};

export const adminFetch: typeof globalThis.fetch = (input, init = {}) => {
  const apiKey = getAdminApiKey();
  const sessionToken = getActiveAdminSessionToken();
  const headers = new Headers(init.headers);

  if (sessionToken && !headers.has('authorization') && !headers.has('x-backy-admin-session')) {
    headers.set('authorization', `Bearer ${sessionToken}`);
  } else if (apiKey && !headers.has('x-backy-admin-key') && !headers.has('authorization')) {
    headers.set('x-backy-admin-key', apiKey);
  }

  return globalThis.fetch(input, {
    ...init,
    credentials: init.credentials || 'include',
    headers,
  });
};

const toAdminSiteStatus = (status?: AdminSiteStatus, isPublished?: boolean): Site['status'] => {
  if (status === 'archived') return 'archived';
  if (status === 'published' || isPublished) return 'published';
  return 'draft';
};

const toContentStatus = (status?: AdminSiteStatus, isPublished?: boolean): Page['status'] => {
  if (status === 'archived') return 'archived';
  if (status === 'scheduled') return 'scheduled';
  if (status === 'published' || isPublished) return 'published';
  return 'draft';
};

const toStoreSite = (site: ApiSite): Site => ({
  id: site.id,
  name: site.name,
  slug: site.slug,
  description: site.description || '',
  customDomain: site.customDomain || null,
  status: toAdminSiteStatus(site.status, site.isPublished),
  theme: site.theme,
  settings: site.settings,
  publicSiteId: site.id,
  pageCount: 0,
  lastUpdated: site.updatedAt || site.createdAt || new Date().toISOString(),
});

const toStorePage = (page: ApiPage): Page => ({
  id: page.id,
  siteId: page.siteId,
  title: page.title,
  slug: page.slug,
  isHomepage: page.isHomepage === true,
  parentId: page.parentId || null,
  status: toContentStatus(page.status, page.status === 'published'),
  scheduledAt: page.scheduledAt || null,
  template: typeof page.meta?.template === 'string' ? page.meta.template : null,
  content: page.content ? JSON.stringify(page.content) : undefined,
  meta: page.meta || {
    title: page.title,
    description: page.description || '',
  },
  lastUpdated: page.updatedAt || page.createdAt || new Date().toISOString(),
});

const stringifyContent = (content: unknown): string => {
  if (typeof content === 'string') {
    return content;
  }

  if (content && typeof content === 'object') {
    return JSON.stringify(content);
  }

  return '';
};

const toStorePost = (post: ApiBlogPost): BlogPost => ({
  id: post.id,
  siteId: post.siteId,
  title: post.title,
  slug: post.slug,
  excerpt: post.excerpt || '',
  content: stringifyContent(post.content),
  status: toContentStatus(post.status, post.status === 'published'),
  scheduledAt: post.scheduledAt || null,
  featuredImageId: post.featuredImageId || null,
  author: post.authorId || 'admin',
  meta: post.meta || {},
  categoryIds: post.categoryIds || [],
  tagIds: post.tagIds || [],
  publishedAt: post.publishedAt || post.updatedAt || post.createdAt || new Date().toISOString(),
  updatedAt: post.updatedAt || post.createdAt || new Date().toISOString(),
});

const toBlogCategory = (category: ApiBlogCategory): BlogCategory => ({
  id: category.id,
  siteId: category.siteId,
  name: category.name,
  slug: category.slug,
  description: category.description || null,
  color: category.color || null,
  postCount: category.postCount || 0,
  updatedAt: category.updatedAt,
  createdAt: category.createdAt,
});

const toBlogTag = (tag: ApiBlogTag): BlogTag => ({
  id: tag.id,
  siteId: tag.siteId,
  name: tag.name,
  slug: tag.slug,
  description: tag.description || null,
  postCount: tag.postCount || 0,
  updatedAt: tag.updatedAt,
  createdAt: tag.createdAt,
});

const toBlogAuthor = (author: ApiBlogAuthor): BlogAuthor => ({
  id: author.id,
  siteId: author.siteId,
  name: author.name,
  slug: author.slug,
  role: author.role,
  status: author.status,
  postCount: author.postCount || 0,
});

const toLastActiveLabel = (user: ApiUser): string => {
  if (user.lastActiveAt) {
    return new Date(user.lastActiveAt).toLocaleString();
  }

  if (user.invitedAt || user.status === 'invited') {
    return 'Invited';
  }

  return 'Never';
};

const toStoreUser = (user: ApiUser): User => ({
  id: user.id,
  fullName: user.fullName,
  email: user.email,
  role: user.role,
  status: user.status,
  lastActive: toLastActiveLabel(user),
});

const isApiRecord = (value: unknown): value is Record<string, unknown> => (
  !!value && typeof value === 'object' && !Array.isArray(value)
);

const parseRevisionContentPayload = (content: unknown): unknown => {
  if (typeof content !== 'string') {
    return content;
  }

  try {
    return JSON.parse(content);
  } catch {
    return null;
  }
};

const getRevisionContentDocument = (payload: unknown): Record<string, unknown> | null => {
  if (!isApiRecord(payload)) {
    return null;
  }

  if (Array.isArray(payload.elements)) {
    return payload;
  }

  return isApiRecord(payload.contentDocument) ? payload.contentDocument : null;
};

const getRevisionContentElements = (payload: unknown): unknown[] => {
  if (Array.isArray(payload)) {
    return payload;
  }

  if (isApiRecord(payload) && Array.isArray(payload.elements)) {
    return payload.elements;
  }

  const contentDocument = getRevisionContentDocument(payload);
  return Array.isArray(contentDocument?.elements) ? contentDocument.elements : [];
};

const numericRecordValue = (record: Record<string, unknown> | null | undefined, key: string): number | null => {
  const value = record?.[key];
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
};

const numericRecordValueOrDefault = (record: Record<string, unknown>, key: string, fallback = 0): number => (
  numericRecordValue(record, key) ?? fallback
);

const optionalNumericRecordValue = (record: Record<string, unknown>, key: string): number | undefined => {
  const value = numericRecordValue(record, key);
  return value === null ? undefined : value;
};

const optionalBooleanRecordValue = (record: Record<string, unknown>, key: string): boolean | undefined => (
  typeof record[key] === 'boolean' ? record[key] : undefined
);

const normalizeRevisionCanvasElement = (value: unknown): CanvasElement | null => {
  if (!isApiRecord(value) || typeof value.id !== 'string' || typeof value.type !== 'string') {
    return null;
  }

  const children = Array.isArray(value.children)
    ? value.children
        .map(normalizeRevisionCanvasElement)
        .filter((child): child is CanvasElement => Boolean(child))
    : undefined;

  const element: CanvasElement = {
    id: value.id,
    type: value.type as CanvasElement['type'],
    name: typeof value.name === 'string' ? value.name : undefined,
    x: numericRecordValueOrDefault(value, 'x'),
    y: numericRecordValueOrDefault(value, 'y'),
    width: numericRecordValueOrDefault(value, 'width'),
    height: numericRecordValueOrDefault(value, 'height'),
    rotation: optionalNumericRecordValue(value, 'rotation'),
    zIndex: numericRecordValueOrDefault(value, 'zIndex'),
    visible: optionalBooleanRecordValue(value, 'visible'),
    locked: optionalBooleanRecordValue(value, 'locked'),
    parentId: typeof value.parentId === 'string' ? value.parentId : undefined,
    props: isApiRecord(value.props) ? value.props as CanvasElement['props'] : {},
    styles: isApiRecord(value.styles) ? value.styles as CanvasElement['styles'] : undefined,
    responsive: isApiRecord(value.responsive) ? value.responsive as CanvasElement['responsive'] : undefined,
    animation: isApiRecord(value.animation) ? value.animation as unknown as CanvasElement['animation'] : undefined,
    dataBindings: Array.isArray(value.dataBindings) ? value.dataBindings.filter(isApiRecord) : undefined,
    bindingSlots: Array.isArray(value.bindingSlots) ? value.bindingSlots as CanvasElement['bindingSlots'] : undefined,
    children,
  };

  return element;
};

const getRevisionCanvasElements = (content: unknown): CanvasElement[] => {
  const payload = parseRevisionContentPayload(content);
  return getRevisionContentElements(payload)
    .map(normalizeRevisionCanvasElement)
    .filter((element): element is CanvasElement => Boolean(element));
};

const getRevisionCanvasSize = (payload: unknown): { width: number | null; height: number | null } => {
  const contentDocument = getRevisionContentDocument(payload);
  const topLevelCanvasSize = isApiRecord(payload) && isApiRecord(payload.canvasSize) ? payload.canvasSize : null;
  const documentMetadata = isApiRecord(contentDocument?.metadata) ? contentDocument.metadata : null;
  const documentCanvasSize = isApiRecord(documentMetadata?.canvasSize) ? documentMetadata.canvasSize : null;
  const canvasSize = topLevelCanvasSize || documentCanvasSize;

  return {
    width: numericRecordValue(canvasSize, 'width'),
    height: numericRecordValue(canvasSize, 'height'),
  };
};

const countRevisionCanvasLayers = (
  nodes: unknown[],
  depth: number,
): Pick<ContentRevisionCanvasSummary, 'totalLayerCount' | 'containerLayerCount' | 'maxDepth'> => {
  let totalLayerCount = 0;
  let containerLayerCount = 0;
  let maxDepth = 0;

  const visit = (items: unknown[], currentDepth: number) => {
    items.forEach((item) => {
      if (!isApiRecord(item)) {
        return;
      }

      totalLayerCount += 1;
      maxDepth = Math.max(maxDepth, currentDepth);

      if (Array.isArray(item.children) && item.children.length > 0) {
        containerLayerCount += 1;
        visit(item.children, currentDepth + 1);
      }
    });
  };

  visit(nodes, depth);

  return {
    totalLayerCount,
    containerLayerCount,
    maxDepth,
  };
};

const getRevisionCanvasSummary = (content: unknown): ContentRevisionCanvasSummary => {
  const payload = parseRevisionContentPayload(content);
  const elements = getRevisionContentElements(payload);
  const canvasSize = getRevisionCanvasSize(payload);
  const counts = countRevisionCanvasLayers(elements, elements.length > 0 ? 1 : 0);
  const serialized = typeof content === 'string'
    ? content
    : content === undefined || content === null
      ? ''
      : JSON.stringify(content) || '';

  return {
    rootLayerCount: elements.filter(isApiRecord).length,
    totalLayerCount: counts.totalLayerCount,
    containerLayerCount: counts.containerLayerCount,
    maxDepth: counts.maxDepth,
    canvasWidth: canvasSize.width,
    canvasHeight: canvasSize.height,
    serializedBytes: serialized.length,
  };
};

const stringRecordValue = (record: Record<string, unknown>, key: string): string | null => {
  const value = record[key];
  return typeof value === 'string' && value.trim() ? value : null;
};

const stringArrayRecordValue = (record: Record<string, unknown>, key: string): string[] => {
  const value = record[key];
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];
};

const emptyContentRevisionCanvasSummary = (): ContentRevisionCanvasSummary => ({
  rootLayerCount: 0,
  totalLayerCount: 0,
  containerLayerCount: 0,
  maxDepth: 0,
  canvasWidth: null,
  canvasHeight: null,
  serializedBytes: 0,
});

const fallbackContentRevision = (revision: ApiRevision): ContentRevision => {
  const snapshot: Record<string, unknown> = isApiRecord(revision.snapshot) ? revision.snapshot : {};
  const snapshotMeta = isApiRecord(snapshot.meta) ? snapshot.meta : {};
  const snapshotStatus = typeof snapshot.status === 'string'
    && ['draft', 'published', 'scheduled', 'archived'].includes(snapshot.status)
    ? snapshot.status as AdminSiteStatus
    : undefined;

  return {
    id: revision.id,
    targetType: revision.targetType,
    note: revision.note,
    parentRevisionId: revision.parentRevisionId || null,
    operation: revision.operation || null,
    restoreTargetRevisionId: revision.restoreTargetRevisionId || null,
    metadata: revision.metadata || {},
    createdBy: revision.createdBy,
    createdAt: revision.createdAt,
    branchMetadata: revision.branchMetadata || null,
    snapshotTitle: stringRecordValue(snapshot, 'title') || 'Revision snapshot',
    snapshotSlug: stringRecordValue(snapshot, 'slug') || '',
    snapshotStatus: toContentStatus(snapshotStatus, snapshotStatus === 'published'),
    snapshotUpdatedAt: stringRecordValue(snapshot, 'updatedAt') || stringRecordValue(snapshot, 'createdAt'),
    snapshotExcerpt: stringRecordValue(snapshot, 'excerpt'),
    snapshotAuthorId: stringRecordValue(snapshot, 'authorId'),
    snapshotFeaturedImageId: stringRecordValue(snapshot, 'featuredImageId'),
    snapshotCategoryIds: stringArrayRecordValue(snapshot, 'categoryIds'),
    snapshotTagIds: stringArrayRecordValue(snapshot, 'tagIds'),
    snapshotMetaTitle: stringRecordValue(snapshotMeta, 'title'),
    snapshotMetaDescription: stringRecordValue(snapshotMeta, 'description'),
    snapshotCanvas: emptyContentRevisionCanvasSummary(),
    snapshotElements: [],
  };
};

const toContentRevision = (revision: ApiRevision): ContentRevision => {
  try {
    const snapshot = revision.snapshot;
    const snapshotRecord = snapshot as unknown as Record<string, unknown>;
    const snapshotMeta = isApiRecord(snapshot.meta) ? snapshot.meta : {};
    return {
      id: revision.id,
      targetType: revision.targetType,
      note: revision.note,
      parentRevisionId: revision.parentRevisionId || null,
      operation: revision.operation || null,
      restoreTargetRevisionId: revision.restoreTargetRevisionId || null,
      metadata: revision.metadata || {},
      createdBy: revision.createdBy,
      createdAt: revision.createdAt,
      branchMetadata: revision.branchMetadata || null,
      snapshotTitle: snapshot.title,
      snapshotSlug: typeof snapshot.slug === 'string' ? snapshot.slug : '',
      snapshotStatus: toContentStatus(snapshot.status, snapshot.status === 'published'),
      snapshotUpdatedAt: snapshot.updatedAt || snapshot.createdAt || null,
      snapshotExcerpt: stringRecordValue(snapshotRecord, 'excerpt'),
      snapshotAuthorId: stringRecordValue(snapshotRecord, 'authorId'),
      snapshotFeaturedImageId: stringRecordValue(snapshotRecord, 'featuredImageId'),
      snapshotCategoryIds: stringArrayRecordValue(snapshotRecord, 'categoryIds'),
      snapshotTagIds: stringArrayRecordValue(snapshotRecord, 'tagIds'),
      snapshotMetaTitle: stringRecordValue(snapshotMeta, 'title'),
      snapshotMetaDescription: stringRecordValue(snapshotMeta, 'description'),
      snapshotCanvas: getRevisionCanvasSummary(snapshot.content),
      snapshotElements: getRevisionCanvasElements(snapshot.content),
    };
  } catch {
    return fallbackContentRevision(revision);
  }
};

const toCollectionField = (field: ApiCollectionField, index: number): CollectionField => ({
  ...field,
  id: field.id,
  key: field.key,
  label: field.label || field.key,
  type: field.type || 'text',
  required: field.required === true,
  unique: field.unique === true,
  sortOrder: typeof field.sortOrder === 'number' ? field.sortOrder : (index + 1) * 10,
  helpText: field.helpText || null,
  options: field.options,
  referenceCollectionId: field.referenceCollectionId || null,
  defaultValue: field.defaultValue,
  validation: field.validation,
});

const toCollection = (collection: ApiCollection): Collection => ({
  ...collection,
  version: collection.version,
  id: collection.id,
  siteId: collection.siteId,
  name: collection.name,
  slug: collection.slug,
  routePattern: collection.routePattern || null,
  listRoutePattern: collection.listRoutePattern || null,
  description: collection.description || null,
  status: collection.status || 'draft',
  fields: (collection.fields || []).map(toCollectionField),
  permissions: {
    publicRead: collection.permissions?.publicRead === true,
    publicCreate: collection.permissions?.publicCreate === true,
    publicUpdate: collection.permissions?.publicUpdate === true,
    publicDelete: collection.permissions?.publicDelete === true,
  },
  metadata: collection.metadata || {},
  createdAt: collection.createdAt,
  updatedAt: collection.updatedAt,
});

const toCollectionRecord = (record: ApiCollectionRecord): CollectionRecord => ({
  version: record.version,
  id: record.id,
  siteId: record.siteId,
  collectionId: record.collectionId,
  slug: record.slug,
  status: toContentStatus(record.status, record.status === 'published'),
  values: record.values || {},
  createdAt: record.createdAt,
  updatedAt: record.updatedAt,
  publishedAt: record.publishedAt || null,
  scheduledAt: record.scheduledAt || null,
});

const toReusableSection = (section: ApiReusableSection): ReusableSection => ({
  id: section.id,
  siteId: section.siteId,
  name: section.name,
  slug: section.slug,
  description: section.description || null,
  category: section.category || 'general',
  status: section.status || 'active',
  tags: section.tags || [],
  content: {
    ...section.content,
    elements: Array.isArray(section.content?.elements) ? section.content.elements : [],
    canvasSize: section.content?.canvasSize,
    customCSS: section.content?.customCSS,
    customJS: section.content?.customJS,
    contentDocument: section.content?.contentDocument,
    themeTokenRefs: section.content?.themeTokenRefs,
    assets: section.content?.assets,
    animations: section.content?.animations,
    interactions: section.content?.interactions,
    dataBindings: section.content?.dataBindings,
    editableMap: section.content?.editableMap,
    seo: section.content?.seo,
    metadata: section.content?.metadata,
  },
  metadata: section.metadata || {},
  sourceElementId: section.sourceElementId || null,
  createdBy: section.createdBy || null,
  updatedBy: section.updatedBy || null,
  createdAt: section.createdAt,
  updatedAt: section.updatedAt,
});

export class AdminContentApiError extends Error {
  details?: unknown;
  code?: string;

  constructor(message: string, details?: unknown, code?: string) {
    super(message);
    this.name = 'AdminContentApiError';
    this.details = details;
    this.code = code;
  }
}

const adminContentApiError = (
  payload: { error?: { message?: string; details?: unknown; code?: string } },
  fallback: string,
) => new AdminContentApiError(
  payload.error?.message || fallback,
  payload.error?.details,
  payload.error?.code,
);

const readJson = async <T>(response: Response): Promise<T> => {
  try {
    return await response.json() as T;
  } catch {
    return {} as T;
  }
};

export async function listSites(): Promise<Site[]> {
  const response = await adminFetch(`${getAdminApiBase()}/sites?includeUnpublished=true`);
  const payload = await readJson<ApiListSitesResponse>(response);

  if (!response.ok || !payload.success || !payload.data) {
    throw new Error(payload.error?.message || 'Unable to load sites');
  }

  return payload.data.sites.map(toStoreSite);
}

export async function createSite(input: SiteCreateInput): Promise<Site> {
  const response = await adminFetch(`${getAdminApiBase()}/sites`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
    },
    body: JSON.stringify({
      ...input,
      isPublished: input.status === 'published',
    }),
  });
  const payload = await readJson<ApiSiteResponse>(response);

  if (!response.ok || !payload.success || !payload.data) {
    throw new AdminContentApiError(
      payload.error?.message || 'Unable to create site',
      payload.error?.details,
      payload.error?.code,
    );
  }

  return toStoreSite(payload.data.site);
}

export interface SiteDuplicateOutcome {
  site: Site; pagesCopied: number;
  copiedResourceScope: { copied: string[]; notCopied: string[]; retainedReferences: string };
  concurrencyBoundary: string; completionWarnings: string[];
}
export async function duplicateSiteWithOutcome(siteId: string, input: Partial<SiteCreateInput> = {}): Promise<SiteDuplicateOutcome> {
  const response = await adminFetch(`${getAdminApiBase()}/sites/${encodeURIComponent(siteId)}/duplicate`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
    },
    body: JSON.stringify(input),
  });
  const payload = await readJson<ApiSiteResponse & {data?: {site: ApiSite; pagesCopied: number; copiedResourceScope: {copied: string[]; notCopied: string[]; retainedReferences: string}; concurrencyBoundary: string; completionWarnings: string[]}}>(response);

  if (!response.ok || !payload.success || !payload.data?.site) {
    throw new AdminContentApiError(
      payload.error?.message || 'Unable to duplicate site',
      payload.error?.details,
      payload.error?.code,
    );
  }

  const site = toStoreSite(payload.data.site);
  site.pageCount = payload.data.pagesCopied;
  return { site, pagesCopied: payload.data.pagesCopied, copiedResourceScope: payload.data.copiedResourceScope,
    concurrencyBoundary: payload.data.concurrencyBoundary, completionWarnings: payload.data.completionWarnings };
}

export async function duplicateSite(siteId: string, input: Partial<SiteCreateInput> = {}): Promise<Site> {
  return (await duplicateSiteWithOutcome(siteId, input)).site;
}

export async function getAdminSite(siteId: string): Promise<ApiSite> {
  const response = await adminFetch(`${getAdminApiBase()}/sites/${encodeURIComponent(siteId)}`);
  const payload = await readJson<ApiSiteResponse>(response);

  if (!response.ok || !payload.success || !payload.data?.site) {
    throw new Error(payload.error?.message || 'Unable to load site');
  }

  return payload.data.site;
}

export async function getAdminSiteSettingsScope(siteId: string): Promise<AdminSiteSettingsScope> {
  const response = await adminFetch(`${getAdminApiBase()}/sites/${encodeURIComponent(siteId)}/settings`);
  const payload = await readJson<ApiSiteSettingsScopeResponse>(response);

  if (!response.ok || !payload.success || !payload.data?.settings) {
    throw new Error(payload.error?.message || 'Unable to load site settings scope');
  }

  return payload.data.settings;
}

export async function updateAdminSiteSettingsScope(
  siteId: string,
  settings: Partial<SiteSettings>,
): Promise<AdminSiteSettingsScope> {
  const response = await adminFetch(`${getAdminApiBase()}/sites/${encodeURIComponent(siteId)}/settings`, {
    method: 'PATCH',
    headers: {
      'content-type': 'application/json',
    },
    body: JSON.stringify({ settings }),
  });
  const payload = await readJson<ApiSiteSettingsScopeResponse>(response);

  if (!response.ok || !payload.success || !payload.data?.settings) {
    throw new Error(payload.error?.message || 'Unable to save site settings scope');
  }

  return payload.data.settings;
}

export async function deleteSiteWithOutcome(siteId: string): Promise<{ deleted: true; siteId: string; completionWarnings: string[] }> {
  const response = await adminFetch(`${getAdminApiBase()}/sites/${encodeURIComponent(siteId)}`, { method: 'DELETE' });
  const payload = await readJson<{ success: boolean; data?: { deleted: true; siteId: string; completionWarnings: string[] }; error?: { message?: string } }>(response);
  if (!response.ok || !payload.success || !payload.data?.deleted) throw new Error(payload.error?.message || 'Unable to delete site');
  return payload.data;
}
export async function deleteSite(siteId: string): Promise<void> { await deleteSiteWithOutcome(siteId); }

export async function updateSite(siteId: string, input: Partial<SiteCreateInput>): Promise<Site> {
  const response = await adminFetch(`${getAdminApiBase()}/sites/${siteId}`, {
    method: 'PATCH',
    headers: {
      'content-type': 'application/json',
    },
    body: JSON.stringify({
      ...input,
      ...(input.status === undefined ? {} : { isPublished: input.status === 'published' }),
    }),
  });
  const payload = await readJson<ApiSiteResponse>(response);

  if (!response.ok || !payload.success || !payload.data) {
    throw new Error(payload.error?.message || 'Unable to save site');
  }

  return toStoreSite(payload.data.site);
}

export async function getSiteFrontendDesign(siteId: string): Promise<AdminFrontendDesignResponse> {
  const response = await adminFetch(`${getAdminApiBase()}/sites/${encodeURIComponent(siteId)}/frontend-design`);
  const payload = await readJson<ApiSiteFrontendDesignResponse>(response);

  if (!response.ok || !payload.success || !payload.data) {
    throw new Error(payload.error?.message || 'Unable to load frontend design contract');
  }

  return payload.data;
}

export async function updateSiteFrontendDesign(
  siteId: string,
  frontendDesign: Partial<NonNullable<SiteSettings['frontendDesign']>>,
): Promise<AdminFrontendDesignResponse> {
  const response = await adminFetch(`${getAdminApiBase()}/sites/${encodeURIComponent(siteId)}/frontend-design`, {
    method: 'PATCH',
    headers: {
      'content-type': 'application/json',
    },
    body: JSON.stringify({ frontendDesign }),
  });
  const payload = await readJson<ApiSiteFrontendDesignResponse>(response);

  if (!response.ok || !payload.success || !payload.data) {
    throw new Error(payload.error?.message || 'Unable to save frontend design contract');
  }

  return payload.data;
}

export async function captureSiteFrontendDesignDefaults(siteId: string): Promise<AdminFrontendDesignResponse> {
  const response = await adminFetch(`${getAdminApiBase()}/sites/${encodeURIComponent(siteId)}/frontend-design`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
    },
    body: JSON.stringify({ action: 'capture-site-defaults' }),
  });
  const payload = await readJson<ApiSiteFrontendDesignResponse>(response);

  if (!response.ok || !payload.success || !payload.data) {
    throw new Error(payload.error?.message || 'Unable to capture frontend design defaults');
  }

  return payload.data;
}

export async function verifySiteCustomFrontendConnection(
  siteId: string,
  input: {
    frontendUrl: string;
    expectedApiBaseUrl?: string;
    expectedSitePublicHost?: string;
  },
): Promise<AdminCustomFrontendConnectionVerification> {
  const response = await adminFetch(`${getAdminApiBase()}/sites/${encodeURIComponent(siteId)}/custom-frontend/connection`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
    },
    body: JSON.stringify(input),
  });
  const payload = await readJson<ApiCustomFrontendConnectionResponse>(response);

  if (!response.ok || !payload.success || !payload.data) {
    throw adminContentApiError(payload, 'Unable to verify custom frontend connection');
  }

  return payload.data;
}

export async function getSiteCustomFrontendStarterExport(
  siteId: string,
): Promise<AdminCustomFrontendStarterExport> {
  const response = await adminFetch(`${getAdminApiBase()}/sites/${encodeURIComponent(siteId)}/custom-frontend/starter`);
  const payload = await readJson<ApiCustomFrontendStarterResponse>(response);

  if (!response.ok || !payload.success || !payload.data) {
    throw adminContentApiError(payload, 'Unable to load custom frontend starter export');
  }

  return payload.data;
}

export async function listCollectionBindingPresetState(siteId: string): Promise<CollectionBindingPresetState> {
  const response = await adminFetch(`${getAdminApiBase()}/sites/${encodeURIComponent(siteId)}/editor/collection-binding-presets`);
  const payload = await readJson<ApiCollectionBindingPresetsResponse>(response);

  if (!response.ok || !payload.success || !payload.data?.site?.id) {
    throw new Error(payload.error?.message || 'Unable to load collection binding presets');
  }

  return payload.data;
}

export async function saveCollectionBindingPresetState(
  siteId: string,
  presets: CollectionBindingPreset[],
): Promise<CollectionBindingPresetState> {
  const response = await adminFetch(`${getAdminApiBase()}/sites/${encodeURIComponent(siteId)}/editor/collection-binding-presets`, {
    method: 'PATCH',
    headers: {
      'content-type': 'application/json',
    },
    body: JSON.stringify({ presets }),
  });
  const payload = await readJson<ApiCollectionBindingPresetsResponse>(response);

  if (!response.ok || !payload.success || !payload.data?.site?.id) {
    throw new Error(payload.error?.message || 'Unable to save collection binding presets');
  }

  return payload.data;
}

export async function listCollectionBindingPresets(siteId: string): Promise<CollectionBindingPreset[]> {
  return (await listCollectionBindingPresetState(siteId)).presets;
}

export async function saveCollectionBindingPresets(siteId: string, presets: CollectionBindingPreset[]): Promise<CollectionBindingPreset[]> {
  return (await saveCollectionBindingPresetState(siteId, presets)).presets;
}

export async function getSiteReadiness(siteId: string): Promise<SiteReadiness> {
  const response = await adminFetch(`${getAdminApiBase()}/sites/${siteId}/readiness`);
  const payload = await readJson<ApiSiteReadinessResponse>(response);

  if (!response.ok || !payload.success || !payload.data) {
    throw new Error(payload.error?.message || 'Unable to load site readiness');
  }

  return payload.data.readiness;
}

export async function getSiteNavigation(siteId: string): Promise<AdminSiteNavigation> {
  const response = await adminFetch(`${getAdminApiBase()}/sites/${siteId}/navigation`);
  const payload = await readJson<ApiSiteNavigationResponse>(response);

  if (!response.ok || !payload.success || !payload.data) {
    throw new Error(payload.error?.message || 'Unable to load site navigation');
  }

  return payload.data.navigation;
}

export async function updateSiteNavigation(
  siteId: string,
  navigation: SiteNavigationConfig,
): Promise<AdminSiteNavigation> {
  const response = await adminFetch(`${getAdminApiBase()}/sites/${siteId}/navigation`, {
    method: 'PATCH',
    headers: {
      'content-type': 'application/json',
    },
    body: JSON.stringify({ navigation }),
  });
  const payload = await readJson<ApiSiteNavigationResponse>(response);

  if (!response.ok || !payload.success || !payload.data) {
    throw new Error(payload.error?.message || 'Unable to save site navigation');
  }

  return payload.data.navigation;
}

export async function getSiteRedirects(siteId: string): Promise<AdminSiteRedirects> {
  const response = await adminFetch(`${getAdminApiBase()}/sites/${siteId}/redirects`);
  const payload = await readJson<ApiSiteRedirectsResponse>(response);

  if (!response.ok || !payload.success || !payload.data) {
    throw new Error(payload.error?.message || 'Unable to load site redirects');
  }

  return payload.data.redirects;
}

export async function updateSiteRedirects(
  siteId: string,
  redirectRules: SiteRedirectRule[],
): Promise<AdminSiteRedirects> {
  const response = await adminFetch(`${getAdminApiBase()}/sites/${siteId}/redirects`, {
    method: 'PATCH',
    headers: {
      'content-type': 'application/json',
    },
    body: JSON.stringify({ redirectRules }),
  });
  const payload = await readJson<ApiSiteRedirectsResponse>(response);

  if (!response.ok || !payload.success || !payload.data) {
    throw new Error(payload.error?.message || 'Unable to save site redirects');
  }

  return payload.data.redirects;
}

export async function previewSiteRedirects(
  siteId: string,
  redirectRules: SiteRedirectRule[],
): Promise<AdminSiteRedirects> {
  const response = await adminFetch(`${getAdminApiBase()}/sites/${siteId}/redirects`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
    },
    body: JSON.stringify({ redirectRules }),
  });
  const payload = await readJson<ApiSiteRedirectsResponse>(response);

  if (!response.ok || !payload.success || !payload.data) {
    throw new Error(payload.error?.message || 'Unable to preview site redirects');
  }

  return payload.data.redirects;
}

export async function getSiteSeoSettings(siteId: string): Promise<{
  seo: AdminSiteSeoSettings;
  preview: AdminSiteSeoPreview;
  cacheInvalidation?: AdminSiteSeoCacheInvalidation;
}> {
  const response = await adminFetch(`${getAdminApiBase()}/sites/${siteId}/seo`);
  const payload = await readJson<ApiSiteSeoResponse>(response);

  if (!response.ok || !payload.success || !payload.data) {
    throw new Error(payload.error?.message || 'Unable to load site SEO settings');
  }

  return {
    seo: payload.data.seo,
    preview: payload.data.preview || { supportedVariables: [], routes: [] },
    cacheInvalidation: payload.data.cacheInvalidation,
  };
}

export async function updateSiteSeoSettings(
  siteId: string,
  seo: AdminSiteSeoSettings,
): Promise<{
  seo: AdminSiteSeoSettings;
  preview: AdminSiteSeoPreview;
  cacheInvalidation?: AdminSiteSeoCacheInvalidation;
}> {
  const response = await adminFetch(`${getAdminApiBase()}/sites/${siteId}/seo`, {
    method: 'PATCH',
    headers: {
      'content-type': 'application/json',
    },
    body: JSON.stringify({ seo }),
  });
  const payload = await readJson<ApiSiteSeoResponse>(response);

  if (!response.ok || !payload.success || !payload.data) {
    throw new Error(payload.error?.message || 'Unable to save site SEO settings');
  }

  return {
    seo: payload.data.seo,
    preview: payload.data.preview || { supportedVariables: [], routes: [] },
    cacheInvalidation: payload.data.cacheInvalidation,
  };
}

export async function getPageReadiness(
  siteId: string,
  pageId: string,
  options: { signal?: AbortSignal } = {},
): Promise<PageReadiness> {
  const response = await adminFetch(`${getAdminApiBase()}/sites/${siteId}/pages/${pageId}/readiness`, {
    signal: options.signal,
  });
  const payload = await readJson<ApiPageReadinessResponse>(response);

  if (!response.ok || !payload.success || !payload.data) {
    throw new Error(payload.error?.message || 'Unable to load page readiness');
  }

  return payload.data.readiness;
}

export async function getBlogPostReadiness(siteId: string, postId: string): Promise<BlogPostReadiness> {
  const response = await adminFetch(`${getAdminApiBase()}/sites/${siteId}/blog/${postId}/readiness`);
  const payload = await readJson<ApiBlogPostReadinessResponse>(response);

  if (!response.ok || !payload.success || !payload.data) {
    throw new Error(payload.error?.message || 'Unable to load post readiness');
  }

  return payload.data.readiness;
}

const USER_LIST_PAGE_SIZE = 100;
const USER_LIST_MAX_PAGES = 100;

async function listUsersPage(offset: number): Promise<{
  users: User[];
  pagination?: ApiPagination;
}> {
  const query = new URLSearchParams({
    limit: String(USER_LIST_PAGE_SIZE),
    offset: String(offset),
  });
  const response = await adminFetch(`${getAdminApiBase()}/users?${query.toString()}`);
  const payload = await readJson<ApiListUsersResponse>(response);

  if (!response.ok || !payload.success || !payload.data) {
    throw new Error(payload.error?.message || 'Unable to load users');
  }

  return {
    users: payload.data.users.map(toStoreUser),
    pagination: payload.data.pagination,
  };
}

export async function listUsers(): Promise<User[]> {
  const users: User[] = [];
  let offset = 0;

  for (let pageIndex = 0; pageIndex < USER_LIST_MAX_PAGES; pageIndex += 1) {
    const result = await listUsersPage(offset);
    users.push(...result.users);

    if (!result.pagination?.hasMore) {
      return users;
    }

    const nextOffset = result.pagination.offset + result.pagination.limit;
    if (nextOffset <= offset) {
      break;
    }
    offset = nextOffset;
  }

  throw new Error('Unable to load all users because the user list exceeded the supported page limit.');
}

export async function getUser(userId: string): Promise<User> {
  const response = await adminFetch(`${getAdminApiBase()}/users/${userId}`);
  const payload = await readJson<ApiUserResponse>(response);

  if (!response.ok || !payload.success || !payload.data) {
    throw new Error(payload.error?.message || 'Unable to load user');
  }

  return toStoreUser(payload.data.user);
}

export async function getUserPermissions(userId: string): Promise<AdminUserPermissionMatrix> {
  const cacheKey = getUserPermissionCacheKey(userId);
  const cached = userPermissionMatrixCache.get(cacheKey);
  if (cached) return Promise.resolve(cached);

  const inFlight = userPermissionMatrixRequests.get(cacheKey);
  if (inFlight) return inFlight;

  const cacheRevision = userPermissionMatrixCacheRevision;
  const request = (async () => {
    const response = await adminFetch(`${getAdminApiBase()}/users/${userId}/permissions`);
    const payload = await readJson<ApiUserPermissionsResponse>(response);

    if (!response.ok || !payload.success || !payload.data) {
      throw adminContentApiError(payload, 'Unable to load user permissions');
    }

    const matrix = { ...payload.data.permissions, ...(payload.data.siteAccess ? { siteAccess: payload.data.siteAccess } : {}) };
    if (cacheRevision === userPermissionMatrixCacheRevision) {
      userPermissionMatrixCache.set(cacheKey, matrix);
      persistUserPermissions(userId, matrix);
    }
    return matrix;
  })().finally(() => {
    if (userPermissionMatrixRequests.get(cacheKey) === request) {
      userPermissionMatrixRequests.delete(cacheKey);
    }
  });

  userPermissionMatrixRequests.set(cacheKey, request);
  return request;
}

export interface AdminOperatorSiteScope {
  version: 1;
  revision: number;
  mode: 'workspace' | 'selected-sites';
  grants: Array<{ siteId: string; permissions: string[] }>;
  expiresAt: string | null;
  legacy?: boolean;
}
export interface AdminOperatorSiteAccess {
  userId: string;
  scope: AdminOperatorSiteScope | null;
  status: 'owner-workspace' | 'legacy-workspace' | 'workspace' | 'selected-sites' | 'revoked' | 'invalid' | 'expired';
  revision: number;
  ownerManaged: boolean;
  completionWarnings?: string[];
}
interface ApiOperatorSiteAccessResponse { success: boolean; data?: AdminOperatorSiteAccess; error?: { message?: string } }
export async function getUserSiteGrants(userId: string): Promise<AdminOperatorSiteAccess> {
  const response = await adminFetch(`${getAdminApiBase()}/users/${encodeURIComponent(userId)}/site-grants`);
  const payload = await readJson<ApiOperatorSiteAccessResponse>(response);
  if (!response.ok || !payload.success || !payload.data) throw new Error(payload.error?.message || 'Unable to load operator site grants');
  return payload.data;
}
export async function updateUserSiteGrants(userId: string, scope: AdminOperatorSiteScope, expectedRevision: number, confirmWorkspace: boolean): Promise<AdminOperatorSiteAccess> {
  const response = await adminFetch(`${getAdminApiBase()}/users/${encodeURIComponent(userId)}/site-grants`, {
    method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ scope, expectedRevision, confirmWorkspace }),
  });
  const payload = await readJson<ApiOperatorSiteAccessResponse>(response);
  if (!response.ok || !payload.success || !payload.data) throw new Error(payload.error?.message || 'Unable to save operator site grants');
  clearUserPermissionsCache(userId);
  return payload.data;
}

export async function updateUserPermissions(
  userId: string,
  overrides: Record<string, AdminPermissionOverrideValue | null>,
): Promise<AdminUserPermissionMatrix> {
  const response = await adminFetch(`${getAdminApiBase()}/users/${userId}/permissions`, {
    method: 'PATCH',
    headers: {
      'content-type': 'application/json',
    },
    body: JSON.stringify({ overrides }),
  });
  const payload = await readJson<ApiUserPermissionsResponse>(response);

  if (!response.ok || !payload.success || !payload.data) {
    throw new Error(payload.error?.message || 'Unable to update user permissions');
  }

  const matrix = { ...payload.data.permissions, ...(payload.data.siteAccess ? { siteAccess: payload.data.siteAccess } : {}) };
  clearUserPermissionsCache(userId);
  userPermissionMatrixCache.set(getUserPermissionCacheKey(userId), matrix);
  persistUserPermissions(userId, matrix);
  return matrix;
}

export async function createUser(input: UserInput): Promise<UserCreateResult> {
  const response = await adminFetch(`${getAdminApiBase()}/users`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
    },
    body: JSON.stringify(input),
  });
  const payload = await readJson<ApiUserResponse>(response);

  if (!response.ok || !payload.success || !payload.data) {
    throw new Error(payload.error?.message || 'Unable to create user');
  }

  return {
    user: toStoreUser(payload.data.user),
    invite: payload.data.invite ?? payload.invite ?? null,
  };
}

export async function updateUser(userId: string, input: UserUpdateInput): Promise<User> {
  const response = await adminFetch(`${getAdminApiBase()}/users/${userId}`, {
    method: 'PATCH',
    headers: {
      'content-type': 'application/json',
    },
    body: JSON.stringify(input),
  });
  const payload = await readJson<ApiUserResponse>(response);

  if (!response.ok || !payload.success || !payload.data) {
    throw new Error(payload.error?.message || 'Unable to save user');
  }

  return toStoreUser(payload.data.user);
}

export async function transferUserOwnership(userId: string): Promise<UserOwnershipTransferResult> {
  const response = await adminFetch(`${getAdminApiBase()}/users/${userId}/transfer-ownership`, {
    method: 'POST',
  });
  const payload = await readJson<ApiUserOwnershipTransferResponse>(response);

  if (!response.ok || !payload.success || !payload.data?.transfer) {
    throw new Error(payload.error?.message || 'Unable to transfer workspace ownership');
  }

  return {
    previousOwner: toStoreUser(payload.data.transfer.previousOwner),
    newOwner: toStoreUser(payload.data.transfer.newOwner),
    users: (payload.data.users || [
      payload.data.transfer.previousOwner,
      payload.data.transfer.newOwner,
    ]).map(toStoreUser),
  };
}

export async function deleteUser(userId: string): Promise<void> {
  const response = await adminFetch(`${getAdminApiBase()}/users/${userId}`, {
    method: 'DELETE',
  });
  const payload = await readJson<ApiDeleteResponse>(response);

  if (!response.ok || !payload.success || !payload.data?.deleted) {
    throw new Error(payload.error?.message || 'Unable to delete user');
  }
}

export async function listTeams(): Promise<AdminTeam[]> {
  const response = await adminFetch(`${getAdminApiBase()}/teams`);
  const payload = await readJson<ApiListTeamsResponse>(response);

  if (!response.ok || !payload.success || !payload.data) {
    throw adminContentApiError(payload, 'Unable to load teams');
  }

  return payload.data.teams;
}

export async function createTeam(input: {
  name: string;
  slug?: string;
  settings?: Record<string, unknown>;
}): Promise<AdminTeam> {
  const response = await adminFetch(`${getAdminApiBase()}/teams`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
    },
    body: JSON.stringify(input),
  });
  const payload = await readJson<ApiTeamResponse>(response);

  if (!response.ok || !payload.success || !payload.data) {
    throw adminContentApiError(payload, 'Unable to create team');
  }

  return payload.data.team;
}

export async function updateTeam(
  teamId: string,
  input: {
    name?: string;
    slug?: string;
    settings?: Record<string, unknown>;
  },
): Promise<AdminTeam> {
  const response = await adminFetch(`${getAdminApiBase()}/teams/${encodeURIComponent(teamId)}`, {
    method: 'PATCH',
    headers: {
      'content-type': 'application/json',
    },
    body: JSON.stringify(input),
  });
  const payload = await readJson<ApiTeamResponse>(response);

  if (!response.ok || !payload.success || !payload.data) {
    throw adminContentApiError(payload, 'Unable to save team');
  }

  return payload.data.team;
}

export async function deleteTeam(teamId: string): Promise<void> {
  const response = await adminFetch(`${getAdminApiBase()}/teams/${encodeURIComponent(teamId)}`, {
    method: 'DELETE',
  });
  const payload = await readJson<ApiDeleteResponse>(response);

  if (!response.ok || !payload.success || !payload.data?.deleted) {
    throw adminContentApiError(payload, 'Unable to delete team');
  }
}

export async function inviteTeamMember(
  teamId: string,
  input: {
    email: string;
    role: AdminTeamRole;
    fullName?: string;
  },
): Promise<{ member: AdminTeamMember; invite?: AdminInviteToken | null; inviteDelivery?: AdminUserDeliveryResult | null }> {
  const response = await adminFetch(`${getAdminApiBase()}/teams/${encodeURIComponent(teamId)}/members`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
    },
    body: JSON.stringify(input),
  });
  const payload = await readJson<ApiTeamMemberResponse>(response);

  if (!response.ok || !payload.success || !payload.data) {
    throw adminContentApiError(payload, 'Unable to invite team member');
  }

  return {
    member: payload.data.member,
    invite: payload.data.invite ?? null,
    inviteDelivery: payload.data.inviteDelivery ?? null,
  };
}

export async function updateTeamMemberRole(
  teamId: string,
  memberId: string,
  role: AdminTeamRole,
): Promise<AdminTeamMember> {
  const response = await adminFetch(
    `${getAdminApiBase()}/teams/${encodeURIComponent(teamId)}/members/${encodeURIComponent(memberId)}`,
    {
      method: 'PATCH',
      headers: {
        'content-type': 'application/json',
      },
      body: JSON.stringify({ role }),
    },
  );
  const payload = await readJson<ApiTeamMemberResponse>(response);

  if (!response.ok || !payload.success || !payload.data) {
    throw adminContentApiError(payload, 'Unable to update team member');
  }

  return payload.data.member;
}

export async function removeTeamMember(teamId: string, memberId: string): Promise<void> {
  const response = await adminFetch(
    `${getAdminApiBase()}/teams/${encodeURIComponent(teamId)}/members/${encodeURIComponent(memberId)}`,
    {
      method: 'DELETE',
    },
  );
  const payload = await readJson<ApiTeamMemberDeleteResponse>(response);

  if (!response.ok || !payload.success || !payload.data?.removed) {
    throw adminContentApiError(payload, 'Unable to remove team member');
  }
}

export async function bulkUpdateUsers(input: UserBulkInput): Promise<UserBulkResult> {
  const response = await adminFetch(`${getAdminApiBase()}/users/bulk`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
    },
    body: JSON.stringify(input),
  });
  const payload = await readJson<ApiBulkUsersResponse>(response);

  if (!response.ok || !payload.success || !payload.data) {
    throw new Error(payload.error?.message || 'Unable to update selected users');
  }

  return {
    ...payload.data,
    users: payload.data.users.map(toStoreUser),
  };
}

export async function importUsersCsv(
  csv: string,
  options: { mode?: 'create' | 'upsert'; dryRun?: boolean } = {},
): Promise<UserImportResult> {
  const query = new URLSearchParams();
  if (options.mode === 'upsert') query.set('mode', 'upsert');
  if (options.dryRun) query.set('dryRun', 'true');

  const response = await adminFetch(`${getAdminApiBase()}/users/import?${query.toString()}`, {
    method: 'POST',
    headers: {
      'content-type': 'text/csv; charset=utf-8',
    },
    body: csv,
  });
  const payload = await readJson<ApiImportUsersResponse>(response);

  if (!response.ok || !payload.success || !payload.data) {
    throw new AdminContentApiError(payload.error?.message || 'Unable to import users', payload.error?.details);
  }

  return payload.data.import;
}

export async function rollbackUsersImport(requestId?: string | null): Promise<UserImportRollbackResult> {
  const response = await adminFetch(`${getAdminApiBase()}/users/import/rollback`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
    },
    body: JSON.stringify(requestId ? { requestId } : {}),
  });
  const payload = await readJson<ApiUserImportRollbackResponse>(response);

  if (!response.ok || !payload.success || !payload.data?.rollback) {
    throw new AdminContentApiError(payload.error?.message || 'Unable to roll back users import', payload.error?.details);
  }

  return payload.data.rollback;
}

const toSiteSettingsInput = (settings: ApiSettings): SiteSettingsInput => ({
  deliveryMode: settings.deliveryMode,
  apiKeys: settings.apiKeys,
  auth: settings.auth,
  runtimeStorage: settings.runtimeStorage,
  integrations: settings.integrations,
  runtimeDatabase: settings.runtimeDatabase,
  runtimeSupabase: settings.runtimeSupabase,
  runtimeMediaScanner: settings.runtimeMediaScanner,
  runtimeVercel: settings.runtimeVercel,
  runtimeNotifications: settings.runtimeNotifications,
  runtimeCommerce: settings.runtimeCommerce,
  runtimeInteractiveComponents: settings.runtimeInteractiveComponents,
  runtimePublicApi: settings.runtimePublicApi,
  completionStatus: settings.completionStatus,
  mediaStorageHandoff: settings.mediaStorageHandoff,
  themeDesignImpact: settings.themeDesignImpact,
  providerCertification: settings.providerCertification,
  frontendDatabaseCertification: settings.frontendDatabaseCertification,
});

export async function getSettings(): Promise<SiteSettingsInput> {
  const response = await adminFetch(`${getAdminApiBase()}/settings`);
  const payload = await readJson<ApiSettingsResponse>(response);

  if (!response.ok || !payload.success || !payload.data) {
    throw new Error(payload.error?.message || 'Unable to load settings');
  }

  return toSiteSettingsInput(payload.data.settings);
}

export async function updateSettings(input: Partial<SiteSettingsInput>): Promise<SiteSettingsInput> {
  const response = await adminFetch(`${getAdminApiBase()}/settings`, {
    method: 'PATCH',
    headers: {
      'content-type': 'application/json',
    },
    body: JSON.stringify({ ...input, ...(input.auth !== undefined ? { auth: adminAuthPolicyPatch(input.auth) } : {}) }),
  });
  const payload = await readJson<ApiSettingsResponse>(response);

  if (!response.ok || !payload.success || !payload.data) {
    throw new Error(payload.error?.message || 'Unable to save settings');
  }

  return toSiteSettingsInput(payload.data.settings);
}

export async function regenerateSettingsApiKeys(scope: 'all' | 'public' | 'admin' = 'all'): Promise<SiteSettingsInput> {
  const response = await adminFetch(`${getAdminApiBase()}/settings`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
    },
    body: JSON.stringify({ action: 'regenerate-api-keys', scope }),
  });
  const payload = await readJson<ApiSettingsResponse>(response);

  if (!response.ok || !payload.success || !payload.data) {
    throw new Error(payload.error?.message || 'Unable to regenerate API keys');
  }

  return toSiteSettingsInput(payload.data.settings);
}

export async function issueSettingsAdminApiKey(label: string, scope: AdminServiceKeyScope, confirmWorkspace = false): Promise<{
  settings: SiteSettingsInput;
  issuedKey: IssuedAdminApiKey;
}> {
  const response = await adminFetch(`${getAdminApiBase()}/settings`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
    },
    body: JSON.stringify({ action: 'issue-admin-api-key', label, scope, confirmWorkspace }),
  });
  const payload = await readJson<ApiSettingsResponse>(response);

  if (!response.ok || !payload.success || !payload.data?.issuedKey) {
    throw new Error(payload.error?.message || 'Unable to issue admin API key');
  }

  return {
    settings: toSiteSettingsInput(payload.data.settings),
    issuedKey: payload.data.issuedKey,
  };
}

export async function revokeSettingsAdminApiKey(keyId: string): Promise<SiteSettingsInput> {
  const response = await adminFetch(`${getAdminApiBase()}/settings`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
    },
    body: JSON.stringify({ action: 'revoke-admin-api-key', keyId }),
  });
  const payload = await readJson<ApiSettingsResponse>(response);

  if (!response.ok || !payload.success || !payload.data) {
    throw new Error(payload.error?.message || 'Unable to revoke admin API key');
  }

  return toSiteSettingsInput(payload.data.settings);
}

export async function validateSettingsInfrastructure(input: Pick<SiteSettingsInput, 'deliveryMode' | 'integrations'> & { recordHistory?: boolean }): Promise<SettingsInfrastructureCheckResult> {
  const response = await adminFetch(`${getAdminApiBase()}/settings`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
    },
    body: JSON.stringify({ action: 'validate-infrastructure', ...input }),
  });
  const payload = await readJson<ApiSettingsInfrastructureCheckResponse>(response);

  if (!response.ok || !payload.success || !payload.data) {
    throw new Error(payload.error?.message || 'Unable to validate infrastructure settings');
  }

  return {
    ...payload.data,
    requestId: payload.requestId,
  };
}

export async function runSettingsStorageProvisioningProbe(siteId?: string): Promise<SettingsStorageProvisioningResult> {
  const response = await adminFetch(`${getAdminApiBase()}/settings`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
    },
    body: JSON.stringify({
      action: 'media-storage-provisioning-probe',
      ...(siteId ? { siteId } : {}),
    }),
  });
  const payload = await readJson<ApiSettingsStorageProvisioningResponse>(response);

  if (!response.ok || !payload.success || !payload.data) {
    throw new Error(payload.error?.message || 'Unable to run media storage provisioning probe');
  }

  return payload.data;
}

export async function runSettingsStorageCredentialRotationProbe(): Promise<SettingsStorageCredentialRotationProbeResult> {
  const response = await adminFetch(`${getAdminApiBase()}/settings`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
    },
    body: JSON.stringify({
      action: 'media-storage-credential-rotation-probe',
    }),
  });
  const payload = await readJson<ApiSettingsStorageCredentialRotationResponse>(response);

  if (!response.ok || !payload.success || !payload.data) {
    throw new Error(payload.error?.message || 'Unable to run media storage credential rotation probe');
  }

  return payload.data;
}

export async function runSettingsStorageSecretManager(input: {
  mode?: SettingsStorageSecretManagerResult['mode'];
  dryRun?: boolean;
  targetEnvironments?: string[];
} = {}): Promise<SettingsStorageSecretManagerResult> {
  const response = await adminFetch(`${getAdminApiBase()}/settings`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
    },
    body: JSON.stringify({
      action: 'media-storage-secret-manager',
      mode: input.mode || 'plan',
      dryRun: input.dryRun !== false,
      targetEnvironments: input.targetEnvironments,
    }),
  });
  const payload = await readJson<ApiSettingsStorageSecretManagerResponse>(response);

  if (!response.ok || !payload.success || !payload.data) {
    throw new Error(payload.error?.message || 'Unable to run media storage secret manager');
  }

  return payload.data;
}

export async function testSettingsNotificationWebhook(input: {
  webhookUrl?: string;
  retryOf?: string | null;
}): Promise<SettingsNotificationWebhookDeliveryResult> {
  const response = await adminFetch(`${getAdminApiBase()}/settings`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
    },
    body: JSON.stringify({
      action: 'test-notification-webhook',
      webhookUrl: input.webhookUrl,
      retryOf: input.retryOf || undefined,
    }),
  });
  const payload = await readJson<ApiSettingsResponse>(response);

  if (!response.ok || !payload.success || !payload.data?.delivery) {
    throw new Error(payload.error?.message || 'Unable to test notification webhook');
  }

  return payload.data.delivery;
}

export async function listAdminAuditLogs(filters: AdminAuditLogListFilters = {}): Promise<AdminAuditLogListResult> {
  const params = new URLSearchParams();

  Object.entries(filters).forEach(([key, value]) => {
    if (value !== undefined && value !== null && value !== '') {
      params.set(key, String(value));
    }
  });

  const query = params.toString();
  const response = await adminFetch(`${getAdminApiBase()}/audit-logs${query ? `?${query}` : ''}`);
  const payload = await readJson<ApiAdminAuditLogsResponse>(response);

  if (!response.ok || !payload.success || !payload.data) {
    throw new Error(payload.error?.message || 'Unable to load audit logs');
  }

  return payload.data;
}

const PAGE_LIST_PAGE_SIZE = 100;
const PAGE_LIST_MAX_PAGES = 100;

async function listPagesPage(siteId: string, offset: number): Promise<{
  pages: Page[];
  pagination?: ApiPagination;
}> {
  const query = new URLSearchParams({
    includeUnpublished: 'true',
    limit: String(PAGE_LIST_PAGE_SIZE),
    offset: String(offset),
  });
  const response = await adminFetch(`${getAdminApiBase()}/sites/${siteId}/pages?${query.toString()}`);
  const payload = await readJson<ApiListPagesResponse>(response);

  if (!response.ok || !payload.success || !payload.data) {
    throw new Error(payload.error?.message || 'Unable to load pages');
  }

  return {
    pages: payload.data.pages.map(toStorePage),
    pagination: payload.data.pagination,
  };
}

export async function listPages(siteId: string): Promise<Page[]> {
  const pages: Page[] = [];
  let offset = 0;

  for (let pageIndex = 0; pageIndex < PAGE_LIST_MAX_PAGES; pageIndex += 1) {
    const result = await listPagesPage(siteId, offset);
    pages.push(...result.pages);

    if (!result.pagination?.hasMore) {
      return pages;
    }

    const nextOffset = result.pagination.offset + result.pagination.limit;
    if (nextOffset <= offset) {
      break;
    }
    offset = nextOffset;
  }

  throw new Error('Unable to load all pages because the page list exceeded the supported page limit.');
}

export async function createPage(siteId: string, input: PageCreateInput): Promise<Page> {
  const response = await adminFetch(`${getAdminApiBase()}/sites/${siteId}/pages`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
    },
    body: JSON.stringify(input),
  });
  const payload = await readJson<ApiPageResponse>(response);

  if (!response.ok || !payload.success || !payload.data) {
    throw adminContentApiError(payload, 'Unable to create page');
  }

  return toStorePage(payload.data.page);
}

export async function getPage(siteId: string, pageId: string): Promise<Page> {
  const response = await adminFetch(`${getAdminApiBase()}/sites/${siteId}/pages/${pageId}`);
  const payload = await readJson<ApiPageResponse>(response);

  if (!response.ok || !payload.success || !payload.data) {
    throw new Error(payload.error?.message || 'Unable to load page');
  }

  return toStorePage(payload.data.page);
}

export type ContentSaveCompletionWarning = 'CONTENT_CACHE_INVALIDATION_PENDING' | 'CONTENT_AUDIT_PENDING' | 'CONTENT_WEBHOOK_DELIVERY_PENDING';
const contentSaveWarnings = (value: unknown): ContentSaveCompletionWarning[] => Array.isArray(value)
  ? [...new Set(value.filter((code): code is ContentSaveCompletionWarning => code === 'CONTENT_CACHE_INVALIDATION_PENDING' || code === 'CONTENT_AUDIT_PENDING' || code === 'CONTENT_WEBHOOK_DELIVERY_PENDING'))]
  : [];
export function formatContentSaveWarnings(warnings: readonly ContentSaveCompletionWarning[]): string | null {
  const labels = [
    warnings.includes('CONTENT_CACHE_INVALIDATION_PENDING') ? 'cache refresh' : '',
    warnings.includes('CONTENT_AUDIT_PENDING') ? 'audit history' : '',
    warnings.includes('CONTENT_WEBHOOK_DELIVERY_PENDING') ? 'webhook delivery' : '',
  ].filter(Boolean);
  return labels.length ? `Saved. Follow-up work needs attention: ${labels.join(', ')}.` : null;
}
export interface PageSaveOutcome { page: Page; completionWarnings: ContentSaveCompletionWarning[] }
export interface BlogPostSaveOutcome { post: BlogPost; completionWarnings: ContentSaveCompletionWarning[] }

export async function updatePageWithOutcome(siteId: string, pageId: string, input: PageUpdateInput): Promise<PageSaveOutcome> {
  const response = await adminFetch(`${getAdminApiBase()}/sites/${siteId}/pages/${pageId}`, {
    method: 'PATCH',
    headers: {
      'content-type': 'application/json',
    },
    body: JSON.stringify(input),
  });
  const payload = await readJson<ApiPageResponse>(response);

  if (!response.ok || !payload.success || !payload.data) {
    throw new AdminContentApiError(
      payload.error?.message || 'Unable to save page',
      payload.error?.details,
      payload.error?.code,
    );
  }

  return { page: toStorePage(payload.data.page), completionWarnings: contentSaveWarnings(payload.data.completionWarnings) };
}

/** Compatibility helper for callers that only need the saved page. */
export async function updatePage(siteId: string, pageId: string, input: PageUpdateInput): Promise<Page> {
  return (await updatePageWithOutcome(siteId, pageId, input)).page;
}

export async function listPageRevisions(siteId: string, pageId: string): Promise<ContentRevision[]> {
  const response = await adminFetch(`${getAdminApiBase()}/sites/${siteId}/pages/${pageId}/revisions?limit=8`);
  const payload = await readJson<ApiRevisionListResponse>(response);

  if (!response.ok || !payload.success || !payload.data) {
    throw new Error(payload.error?.message || 'Unable to load page revisions');
  }

  return payload.data.revisions.map(toContentRevision);
}

export async function getPageRevisionSummary(
  siteId: string,
  pageId: string,
  options: { signal?: AbortSignal } = {},
): Promise<ContentRevisionSummary> {
  const response = await adminFetch(`${getAdminApiBase()}/sites/${siteId}/pages/${pageId}/revisions?limit=1`, {
    signal: options.signal,
  });
  const payload = await readJson<ApiRevisionListResponse>(response);

  if (!response.ok || !payload.success || !payload.data) {
    throw new Error(payload.error?.message || 'Unable to load page revisions');
  }

  const revisions = payload.data.revisions.map(toContentRevision);
  return {
    count: payload.data.pagination?.total ?? revisions.length,
    latest: revisions[0] || null,
  };
}

export async function publishPage(siteId: string, pageId: string, input: PageStatusMutationInput = {}): Promise<Page> {
  const response = await adminFetch(`${getAdminApiBase()}/sites/${siteId}/pages/${pageId}/publish`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
    },
    body: JSON.stringify(input),
  });
  const payload = await readJson<ApiPageResponse>(response);

  if (!response.ok || !payload.success || !payload.data) {
    throw new AdminContentApiError(
      payload.error?.message || 'Unable to publish page',
      payload.error?.details,
      payload.error?.code,
    );
  }

  return toStorePage(payload.data.page);
}

export async function unpublishPage(siteId: string, pageId: string, input: PageStatusMutationInput = {}): Promise<Page> {
  return updatePage(siteId, pageId, {
    status: 'draft',
    scheduledAt: null,
    revisionNote: 'Before unpublish',
    expectedUpdatedAt: input.expectedUpdatedAt,
  });
}

export async function archivePage(siteId: string, pageId: string, input: PageStatusMutationInput = {}): Promise<Page> {
  const response = await adminFetch(`${getAdminApiBase()}/sites/${siteId}/pages/${pageId}/archive`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
    },
    body: JSON.stringify(input),
  });
  const payload = await readJson<ApiPageResponse>(response);

  if (!response.ok || !payload.success || !payload.data) {
    throw new AdminContentApiError(
      payload.error?.message || 'Unable to archive page',
      payload.error?.details,
      payload.error?.code,
    );
  }

  return toStorePage(payload.data.page);
}

export async function rollbackPage(siteId: string, pageId: string, revisionId: string): Promise<Page> {
  const response = await adminFetch(`${getAdminApiBase()}/sites/${siteId}/pages/${pageId}/rollback`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
    },
    body: JSON.stringify({ revisionId }),
  });
  const payload = await readJson<ApiPageResponse>(response);

  if (!response.ok || !payload.success || !payload.data) {
    throw new Error(payload.error?.message || 'Unable to restore page revision');
  }

  return toStorePage(payload.data.page);
}

export async function createPagePreview(siteId: string, pageId: string): Promise<PreviewLink> {
  const response = await adminFetch(`${getAdminApiBase()}/sites/${siteId}/pages/${pageId}/preview`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
    },
    body: JSON.stringify({ ttlSeconds: 3600 }),
  });
  const payload = await readJson<ApiPreviewResponse>(response);

  if (!response.ok || !payload.success || !payload.data || (!payload.data.hostedUrl && !payload.data.renderUrl)) {
    throw new Error(payload.error?.message || 'Unable to create page preview');
  }

  return {
    previewToken: payload.data.previewToken,
    expiresAt: payload.data.expiresAt,
    url: payload.data.hostedUrl || payload.data.renderUrl || '',
  };
}

export async function deletePage(siteId: string, pageId: string): Promise<void> {
  const response = await adminFetch(`${getAdminApiBase()}/sites/${siteId}/pages/${pageId}`, {
    method: 'DELETE',
  });
  const payload = await readJson<ApiDeleteResponse>(response);

  if (!response.ok || !payload.success || !payload.data?.deleted) {
    throw new Error(payload.error?.message || 'Unable to delete page');
  }
}

export async function listBlogPosts(
  siteId: string,
  filters: { status?: BlogPost['status']; categoryId?: string; tagId?: string; authorId?: string } = {},
): Promise<BlogPost[]> {
  const posts: BlogPost[] = [];
  const limit = 100;
  let offset = 0;

  for (let pageIndex = 0; pageIndex < 1000; pageIndex += 1) {
    const query = new URLSearchParams({ limit: String(limit), offset: String(offset) });
    if (filters.status) query.set('status', filters.status);
    if (filters.categoryId) query.set('categoryId', filters.categoryId);
    if (filters.tagId) query.set('tagId', filters.tagId);
    if (filters.authorId) query.set('authorId', filters.authorId);

    const response = await adminFetch(`${getAdminApiBase()}/sites/${siteId}/blog?${query.toString()}`);
    const payload = await readJson<ApiListBlogResponse>(response);

    if (!response.ok || !payload.success || !payload.data) {
      throw new Error(payload.error?.message || 'Unable to load blog posts');
    }

    posts.push(...payload.data.posts.map(toStorePost));

    const pagination = payload.data.pagination;
    const nextOffset = (pagination?.offset ?? offset) + (pagination?.limit ?? limit);
    if (!pagination?.hasMore || nextOffset <= offset) {
      break;
    }

    offset = nextOffset;
  }

  return posts;
}

export async function listBlogCategories(siteId: string): Promise<BlogCategory[]> {
  const response = await adminFetch(`${getAdminApiBase()}/sites/${siteId}/blog/categories`);
  const payload = await readJson<ApiListBlogCategoriesResponse>(response);

  if (!response.ok || !payload.success || !payload.data) {
    throw new Error(payload.error?.message || 'Unable to load blog categories');
  }

  return payload.data.categories.map(toBlogCategory);
}

export async function createBlogCategory(siteId: string, input: BlogCategoryInput): Promise<BlogCategory> {
  const response = await adminFetch(`${getAdminApiBase()}/sites/${siteId}/blog/categories`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
    },
    body: JSON.stringify(input),
  });
  const payload = await readJson<ApiBlogCategoryResponse>(response);

  if (!response.ok || !payload.success || !payload.data) {
    throw new Error(payload.error?.message || 'Unable to create blog category');
  }

  return toBlogCategory(payload.data.category);
}

export async function updateBlogCategory(
  siteId: string,
  categoryId: string,
  input: BlogCategoryUpdateInput,
): Promise<BlogCategory> {
  const response = await adminFetch(`${getAdminApiBase()}/sites/${siteId}/blog/categories/${categoryId}`, {
    method: 'PATCH',
    headers: {
      'content-type': 'application/json',
    },
    body: JSON.stringify(input),
  });
  const payload = await readJson<ApiBlogCategoryResponse>(response);

  if (!response.ok || !payload.success || !payload.data) {
    throw new Error(payload.error?.message || 'Unable to save blog category');
  }

  return toBlogCategory(payload.data.category);
}

export async function deleteBlogCategory(siteId: string, categoryId: string): Promise<void> {
  const response = await adminFetch(`${getAdminApiBase()}/sites/${siteId}/blog/categories/${categoryId}`, {
    method: 'DELETE',
  });
  const payload = await readJson<ApiDeleteResponse>(response);

  if (!response.ok || !payload.success || !payload.data?.deleted) {
    throw new Error(payload.error?.message || 'Unable to delete blog category');
  }
}

export async function listBlogTags(siteId: string): Promise<BlogTag[]> {
  const response = await adminFetch(`${getAdminApiBase()}/sites/${siteId}/blog/tags`);
  const payload = await readJson<ApiListBlogTagsResponse>(response);

  if (!response.ok || !payload.success || !payload.data) {
    throw new Error(payload.error?.message || 'Unable to load blog tags');
  }

  return payload.data.tags.map(toBlogTag);
}

export async function listBlogAuthors(siteId: string): Promise<BlogAuthor[]> {
  const response = await adminFetch(`${getAdminApiBase()}/sites/${siteId}/blog/authors`);
  const payload = await readJson<ApiListBlogAuthorsResponse>(response);

  if (!response.ok || !payload.success || !payload.data) {
    throw new Error(payload.error?.message || 'Unable to load blog authors');
  }

  return payload.data.authors.map(toBlogAuthor);
}

export async function createBlogTag(siteId: string, input: BlogTagInput): Promise<BlogTag> {
  const response = await adminFetch(`${getAdminApiBase()}/sites/${siteId}/blog/tags`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
    },
    body: JSON.stringify(input),
  });
  const payload = await readJson<ApiBlogTagResponse>(response);

  if (!response.ok || !payload.success || !payload.data) {
    throw new Error(payload.error?.message || 'Unable to create blog tag');
  }

  return toBlogTag(payload.data.tag);
}

export async function updateBlogTag(siteId: string, tagId: string, input: BlogTagUpdateInput): Promise<BlogTag> {
  const response = await adminFetch(`${getAdminApiBase()}/sites/${siteId}/blog/tags/${tagId}`, {
    method: 'PATCH',
    headers: {
      'content-type': 'application/json',
    },
    body: JSON.stringify(input),
  });
  const payload = await readJson<ApiBlogTagResponse>(response);

  if (!response.ok || !payload.success || !payload.data) {
    throw new Error(payload.error?.message || 'Unable to save blog tag');
  }

  return toBlogTag(payload.data.tag);
}

export async function deleteBlogTag(siteId: string, tagId: string): Promise<void> {
  const response = await adminFetch(`${getAdminApiBase()}/sites/${siteId}/blog/tags/${tagId}`, {
    method: 'DELETE',
  });
  const payload = await readJson<ApiDeleteResponse>(response);

  if (!response.ok || !payload.success || !payload.data?.deleted) {
    throw new Error(payload.error?.message || 'Unable to delete blog tag');
  }
}

export async function createBlogPost(siteId: string, input: BlogPostInput): Promise<BlogPost> {
  const response = await adminFetch(`${getAdminApiBase()}/sites/${siteId}/blog`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
    },
    body: JSON.stringify(input),
  });
  const payload = await readJson<ApiBlogPostResponse>(response);

  if (!response.ok || !payload.success || !payload.data) {
    throw new Error(payload.error?.message || 'Unable to create blog post');
  }

  return toStorePost(payload.data.post);
}

export async function getBlogPost(siteId: string, postId: string): Promise<BlogPost> {
  const response = await adminFetch(`${getAdminApiBase()}/sites/${siteId}/blog/${postId}`);
  const payload = await readJson<ApiBlogPostResponse>(response);

  if (!response.ok || !payload.success || !payload.data) {
    throw new Error(payload.error?.message || 'Unable to load blog post');
  }

  return toStorePost(payload.data.post);
}

export async function updateBlogPostWithOutcome(
  siteId: string,
  postId: string,
  input: BlogPostUpdateInput,
): Promise<BlogPostSaveOutcome> {
  const response = await adminFetch(`${getAdminApiBase()}/sites/${siteId}/blog/${postId}`, {
    method: 'PATCH',
    headers: {
      'content-type': 'application/json',
    },
    body: JSON.stringify(input),
  });
  const payload = await readJson<ApiBlogPostResponse>(response);

  if (!response.ok || !payload.success || !payload.data) {
    throw new AdminContentApiError(
      payload.error?.message || 'Unable to save blog post',
      payload.error?.details,
      payload.error?.code,
    );
  }

  return { post: toStorePost(payload.data.post), completionWarnings: contentSaveWarnings(payload.data.completionWarnings) };
}

/** Compatibility helper for callers that only need the saved post. */
export async function updateBlogPost(siteId: string, postId: string, input: BlogPostUpdateInput): Promise<BlogPost> {
  return (await updateBlogPostWithOutcome(siteId, postId, input)).post;
}

export async function listBlogPostRevisions(siteId: string, postId: string): Promise<ContentRevision[]> {
  const response = await adminFetch(`${getAdminApiBase()}/sites/${siteId}/blog/${postId}/revisions?limit=8`);
  const payload = await readJson<ApiRevisionListResponse>(response);

  if (!response.ok || !payload.success || !payload.data) {
    throw new Error(payload.error?.message || 'Unable to load post revisions');
  }

  return payload.data.revisions.map(toContentRevision);
}

export async function getBlogPostRevisionSummary(siteId: string, postId: string): Promise<ContentRevisionSummary> {
  const response = await adminFetch(`${getAdminApiBase()}/sites/${siteId}/blog/${postId}/revisions?limit=1`);
  const payload = await readJson<ApiRevisionListResponse>(response);

  if (!response.ok || !payload.success || !payload.data) {
    throw new Error(payload.error?.message || 'Unable to load post revisions');
  }

  const revisions = payload.data.revisions.map(toContentRevision);
  return {
    count: payload.data.pagination?.total ?? revisions.length,
    latest: revisions[0] || null,
  };
}

export async function publishBlogPost(siteId: string, postId: string, input: BlogPostStatusMutationInput = {}): Promise<BlogPost> {
  const response = await adminFetch(`${getAdminApiBase()}/sites/${siteId}/blog/${postId}/publish`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
    },
    body: JSON.stringify(input),
  });
  const payload = await readJson<ApiBlogPostResponse>(response);

  if (!response.ok || !payload.success || !payload.data) {
    throw new AdminContentApiError(
      payload.error?.message || 'Unable to publish blog post',
      payload.error?.details,
      payload.error?.code,
    );
  }

  return toStorePost(payload.data.post);
}

export async function archiveBlogPost(siteId: string, postId: string, input: BlogPostStatusMutationInput = {}): Promise<BlogPost> {
  const response = await adminFetch(`${getAdminApiBase()}/sites/${siteId}/blog/${postId}/archive`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
    },
    body: JSON.stringify(input),
  });
  const payload = await readJson<ApiBlogPostResponse>(response);

  if (!response.ok || !payload.success || !payload.data) {
    throw new AdminContentApiError(
      payload.error?.message || 'Unable to archive blog post',
      payload.error?.details,
      payload.error?.code,
    );
  }

  return toStorePost(payload.data.post);
}

export async function rollbackBlogPost(siteId: string, postId: string, revisionId: string): Promise<BlogPost> {
  const response = await adminFetch(`${getAdminApiBase()}/sites/${siteId}/blog/${postId}/rollback`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
    },
    body: JSON.stringify({ revisionId }),
  });
  const payload = await readJson<ApiBlogPostResponse>(response);

  if (!response.ok || !payload.success || !payload.data) {
    throw new Error(payload.error?.message || 'Unable to restore post revision');
  }

  return toStorePost(payload.data.post);
}

export async function createBlogPostPreview(siteId: string, postId: string): Promise<PreviewLink> {
  const response = await adminFetch(`${getAdminApiBase()}/sites/${siteId}/blog/${postId}/preview`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
    },
    body: JSON.stringify({ ttlSeconds: 3600 }),
  });
  const payload = await readJson<ApiPreviewResponse>(response);

  if (!response.ok || !payload.success || !payload.data || (!payload.data.hostedUrl && !payload.data.postApiUrl)) {
    throw new Error(payload.error?.message || 'Unable to create post preview');
  }

  return {
    previewToken: payload.data.previewToken,
    expiresAt: payload.data.expiresAt,
    url: payload.data.hostedUrl || payload.data.postApiUrl || '',
  };
}

export async function deleteBlogPost(siteId: string, postId: string): Promise<void> {
  const response = await adminFetch(`${getAdminApiBase()}/sites/${siteId}/blog/${postId}`, {
    method: 'DELETE',
  });
  const payload = await readJson<ApiDeleteResponse>(response);

  if (!response.ok || !payload.success || !payload.data?.deleted) {
    throw new Error(payload.error?.message || 'Unable to delete blog post');
  }
}

export async function listForms(
  siteId: string,
  filters: { pageId?: string; postId?: string } = {},
): Promise<FormDefinition[]> {
  const result = await listFormsWithMetadata(siteId, filters);
  return result.forms;
}

export async function listFormsWithMetadata(
  siteId: string,
  filters: { pageId?: string; postId?: string } = {},
): Promise<{ forms: FormDefinition[]; persistenceCertification?: FormsPersistenceCertification }> {
  const query = new URLSearchParams();
  if (filters.pageId) query.set('pageId', filters.pageId);
  if (filters.postId) query.set('postId', filters.postId);

  const response = await adminFetch(`${getAdminApiBase()}/sites/${siteId}/forms${query.toString() ? `?${query}` : ''}`);
  const payload = await readJson<ApiListFormsResponse>(response);
  const forms = payload.data?.forms || payload.forms;

  if (!response.ok || !payload.success || !forms) {
    throw new Error(payload.error?.message || 'Unable to load forms');
  }

  return {
    forms,
    persistenceCertification: payload.data?.persistenceCertification || payload.persistenceCertification,
  };
}

export async function createForm(
  siteId: string,
  input: FormDefinitionInput,
): Promise<FormDefinition> {
  const response = await adminFetch(`${getAdminApiBase()}/sites/${siteId}/forms`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
    },
    body: JSON.stringify(input),
  });
  const payload = await readJson<ApiFormDetailResponse>(response);
  const form = payload.data?.form || payload.form;

  if (!response.ok || !payload.success || !form) {
    throw new Error(payload.error?.message || 'Unable to create form');
  }

  return form;
}

export async function cloneForm(
  siteId: string,
  formId: string,
  input: { name?: string; title?: string; isActive?: boolean } = {},
): Promise<FormDefinition> {
  const response = await adminFetch(`${getAdminApiBase()}/sites/${siteId}/forms/${formId}/clone`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
    },
    body: JSON.stringify(input),
  });
  const payload = await readJson<ApiFormDetailResponse>(response);
  const form = payload.data?.form || payload.form;

  if (!response.ok || !payload.success || !form) {
    throw new Error(payload.error?.message || 'Unable to clone form');
  }

  return form;
}

export async function updateForm(
  siteId: string,
  formId: string,
  input: Partial<FormDefinitionInput> & { expectedVersion?: string },
): Promise<FormDefinition> {
  const response = await adminFetch(`${getAdminApiBase()}/sites/${siteId}/forms/${formId}`, {
    method: 'PATCH',
    headers: {
      'content-type': 'application/json',
    },
    body: JSON.stringify(input),
  });
  const payload = await readJson<ApiFormDetailResponse>(response);
  const form = payload.data?.form || payload.form;

  if (!response.ok || !payload.success || !form) {
    throw new Error(payload.error?.message || 'Unable to update form');
  }

  if (form.id !== formId || form.siteId !== siteId || (form.version !== undefined && !/^form-v1:[a-f0-9]{64}$/.test(form.version))) {
    throw new Error('Form update returned an incompatible workspace or version. Reload before continuing.');
  }

  return form;
}

export async function deleteForm(siteId: string, formId: string): Promise<{ deleted: true; cleanupPending: boolean }> {
  const response = await adminFetch(`${getAdminApiBase()}/sites/${siteId}/forms/${formId}`, {
    method: 'DELETE',
  });
  const payload = await readJson<ApiDeleteResponse & { data?: { deleted: boolean; siteId: string; cleanupPending?: boolean } }>(response);

  if (!response.ok || !payload.success || !payload.data?.deleted) {
    throw new Error(payload.error?.message || 'Unable to delete form');
  }
  return { deleted: true, cleanupPending: payload.data.cleanupPending === true };
}

export async function listFormAttachmentCleanup(siteId: string): Promise<Array<{ formId: string; attachmentCount: number }>> {
  const response = await adminFetch(`${getAdminApiBase()}/sites/${encodeURIComponent(siteId)}/forms/attachment-cleanup`);
  const payload = await readJson<{ success: boolean; data?: { jobs: Array<{ formId: string; attachmentCount: number }> }; error?: { message?: string } }>(response);
  if (!response.ok || !payload.success || !Array.isArray(payload.data?.jobs)) throw new Error(payload.error?.message || 'Unable to load private file cleanup status');
  return payload.data.jobs;
}

export async function getFormWithSubmissions(
  siteId: string,
  formId: string,
  filters: { status?: FormSubmissionStatus | 'all'; requestId?: string; limit?: number; offset?: number; requirePagination?: boolean } = {},
): Promise<{ form: FormDefinition; submissions: FormSubmissionList }> {
  const query = new URLSearchParams();
  if (filters.status && filters.status !== 'all') query.set('status', filters.status);
  if (filters.requestId) query.set('requestId', filters.requestId);
  if (filters.limit) query.set('limit', String(filters.limit));
  if (filters.offset) query.set('offset', String(filters.offset));

  const response = await adminFetch(`${getAdminApiBase()}/sites/${siteId}/forms/${formId}/submissions${query.toString() ? `?${query}` : ''}`);
  const payload = await readJson<ApiFormDetailResponse>(response);
  const form = payload.data?.form || payload.form;
  const submissions = payload.data?.submissions || payload.submissions;

  if (!response.ok || !payload.success || !form) {
    throw new Error(payload.error?.message || 'Unable to load form');
  }
  if (filters.requirePagination && (!Array.isArray(submissions?.data) || !submissions?.pagination)) {
    throw new Error('The form submission response is incomplete. Refresh and retry; partial results cannot be searched or exported.');
  }

  return {
    form,
    submissions: submissions || { data: [], pagination: { total: 0, limit: filters.limit || 20, offset: filters.offset || 0, hasMore: false } },
  };
}

export async function updateFormSubmission(
  siteId: string,
  formId: string,
  submissionId: string,
  input: { status: FormSubmissionStatus; reviewedBy?: string | null; adminNotes?: string | null },
): Promise<FormSubmission> {
  const response = await adminFetch(`${getAdminApiBase()}/sites/${siteId}/forms/${formId}/submissions/${submissionId}`, {
    method: 'PATCH',
    headers: {
      'content-type': 'application/json',
    },
    body: JSON.stringify(input),
  });
  const payload = await readJson<ApiFormSubmissionResponse>(response);
  const submission = payload.data?.submission || payload.submission;

  if (!response.ok || !payload.success || !submission) {
    throw new Error(payload.error?.message || 'Unable to update submission');
  }

  return submission;
}

export async function applyFormConsentRetention(
  siteId: string,
  formId: string,
  input: { dryRun?: boolean; now?: string; actor?: string } = {},
): Promise<FormConsentRetentionResult> {
  const response = await adminFetch(`${getAdminApiBase()}/sites/${siteId}/forms/${formId}/consent-retention`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
    },
    body: JSON.stringify(input),
  });
  const payload = await readJson<ApiFormConsentRetentionResponse>(response);
  const result = payload.data;

  if (!response.ok || !payload.success || !result) {
    throw new Error(payload.error?.message || 'Unable to apply consent retention policy');
  }

  return result as FormConsentRetentionResult;
}

export async function createFormEmbedBlock(
  siteId: string,
  formId: string,
  input: { name?: string; slug?: string; actor?: string; publicBaseUrl?: string } = {},
): Promise<ReusableSection> {
  const response = await adminFetch(`${getAdminApiBase()}/sites/${siteId}/forms/${formId}/embed-block`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
    },
    body: JSON.stringify(input),
  });
  const payload = await readJson<ApiFormEmbedBlockResponse>(response);
  const section = payload.data?.section;

  if (!response.ok || !payload.success || !section) {
    throw new Error(payload.error?.message || 'Unable to create form embed block');
  }

  return toReusableSection(section);
}

export async function getFormsAnalytics(
  siteId: string,
  filters: { days?: number } = {},
): Promise<FormsAnalytics> {
  const query = new URLSearchParams();
  if (filters.days) query.set('days', String(filters.days));

  const response = await adminFetch(`${getAdminApiBase()}/sites/${siteId}/forms/analytics${query.toString() ? `?${query}` : ''}`);
  const payload = await readJson<ApiFormsAnalyticsResponse>(response);
  const analytics = payload.data?.analytics;

  if (!response.ok || !payload.success || !analytics) {
    throw new Error(payload.error?.message || 'Unable to load forms analytics');
  }

  return analytics;
}

export async function listFormDeliveryEvents(
  siteId: string,
  formId: string,
  filters: { limit?: number; offset?: number } = {},
): Promise<FormDeliveryEventList> {
  const query = new URLSearchParams();
  query.set('limit', String(filters.limit || 50));
  query.set('offset', String(filters.offset || 0));

  const response = await adminFetch(`${getAdminApiBase()}/sites/${encodeURIComponent(siteId)}/forms/${encodeURIComponent(formId)}/delivery-attempts?${query.toString()}`);
  const payload = await readJson<ApiListFormDeliveryEventsResponse>(response);
  const events = payload.data?.events || payload.events;
  const count = payload.data?.count ?? payload.count ?? events?.length ?? 0;
  const pagination = payload.data?.pagination || payload.pagination;

  if (!response.ok || !payload.success || !events) {
    throw new Error(payload.error?.message || 'Unable to load form delivery events');
  }

  return {
    events,
    count,
    pagination,
  };
}

export async function listCommentDeliveryEvents(
  siteId: string,
  filters: { limit?: number; offset?: number; commentId?: string } = {},
): Promise<CommentDeliveryEventList> {
  const query = new URLSearchParams();
  query.set('limit', String(filters.limit || 100));
  query.set('offset', String(filters.offset || 0));
  if (filters.commentId) query.set('commentId', filters.commentId);

  const response = await adminFetch(`${getPublicApiBase()}/sites/${siteId}/comments/delivery-attempts?${query.toString()}`);
  const payload = await readJson<ApiListCommentDeliveryEventsResponse>(response);
  const rawEvents = payload.data?.events || payload.events;
  const events = rawEvents?.filter((event) => event.kind.startsWith('comment-'));
  const count = payload.data?.count ?? payload.count ?? events?.length ?? 0;
  const pagination = payload.data?.pagination || payload.pagination;

  if (!response.ok || !payload.success || !events) {
    throw new Error(payload.error?.message || 'Unable to load comment delivery events');
  }

  return {
    events,
    count,
    pagination,
  };
}

export async function listOrderDeliveryEvents(
  siteId: string,
  filters: { limit?: number; offset?: number } = {},
): Promise<OrderDeliveryEventList> {
  const query = new URLSearchParams();
  query.set('kind', 'commerce-order');
  query.set('limit', String(filters.limit || 50));
  query.set('offset', String(filters.offset || 0));

  const response = await adminFetch(`${getPublicApiBase()}/sites/${siteId}/events?${query.toString()}`);
  const payload = await readJson<ApiListOrderDeliveryEventsResponse>(response);
  const events = payload.data?.events || payload.events;
  const count = payload.data?.count ?? payload.count ?? events?.length ?? 0;
  const pagination = payload.data?.pagination || payload.pagination;

  if (!response.ok || !payload.success || !events) {
    throw new Error(payload.error?.message || 'Unable to load order delivery events');
  }

  return {
    events,
    count,
    pagination,
  };
}

export async function listProductNotificationEvents(
  siteId: string,
  filters: { limit?: number; offset?: number } = {},
): Promise<OrderDeliveryEventList> {
  const query = new URLSearchParams();
  query.set('kind', 'commerce-product');
  query.set('limit', String(filters.limit || 50));
  query.set('offset', String(filters.offset || 0));

  const response = await adminFetch(`${getPublicApiBase()}/sites/${siteId}/events?${query.toString()}`);
  const payload = await readJson<ApiListOrderDeliveryEventsResponse>(response);
  const events = payload.data?.events || payload.events;
  const count = payload.data?.count ?? payload.count ?? events?.length ?? 0;
  const pagination = payload.data?.pagination || payload.pagination;

  if (!response.ok || !payload.success || !events) {
    throw new Error(payload.error?.message || 'Unable to load product notification events');
  }

  return {
    events,
    count,
    pagination,
  };
}

export async function retryFormWebhookDelivery(
  siteId: string,
  formId: string,
  submissionId: string,
  eventId?: string,
): Promise<{ requestId: string; delivery: FormWebhookRetryDelivery; submission: FormSubmission }> {
  const requestId = `forms-ui-retry-${Date.now().toString(36)}`;
  const response = await adminFetch(`${getAdminApiBase()}/sites/${siteId}/forms/${formId}/submissions/${submissionId}/webhook-retry`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-request-id': requestId,
    },
    body: JSON.stringify({ requestId, ...(eventId?{eventId}:{}) }),
  });
  const payload = await readJson<ApiFormSubmissionResponse>(response);
  const delivery = payload.data?.delivery || payload.delivery;
  const submission = payload.data?.submission || payload.submission;

  if (!response.ok || !payload.success || !delivery || !submission) {
    throw new Error(payload.error?.message || 'Unable to retry webhook delivery');
  }

  return {
    requestId: payload.requestId || requestId,
    delivery,
    submission,
  };
}

export async function retryFormEmailDelivery(
  siteId: string,
  formId: string,
  submissionId: string,
  eventId?: string,
): Promise<{ requestId: string; delivery: FormWebhookRetryDelivery; submission: FormSubmission }> {
  const requestId = `forms-ui-email-retry-${Date.now().toString(36)}`;
  const response = await adminFetch(`${getAdminApiBase()}/sites/${siteId}/forms/${formId}/submissions/${submissionId}/email-retry`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-request-id': requestId,
    },
    body: JSON.stringify({ requestId, ...(eventId?{eventId}:{}) }),
  });
  const payload = await readJson<ApiFormSubmissionResponse>(response);
  const delivery = payload.data?.delivery || payload.delivery;
  const submission = payload.data?.submission || payload.submission;

  if (!response.ok || !payload.success || !delivery || !submission) {
    throw new Error(payload.error?.message || 'Unable to retry email delivery');
  }

  return {
    requestId: payload.requestId || requestId,
    delivery,
    submission,
  };
}

export async function retryCommentDelivery(
  siteId: string,
  commentId: string,
  eventId: string,
): Promise<{ requestId: string; delivery: CommentDeliveryRetryDelivery; retryOf: string; comment: AdminComment; completionWarnings: string[] }> {
  const requestId = `comments-ui-delivery-retry-${Date.now().toString(36)}`;
  const response = await adminFetch(`${getPublicApiBase()}/sites/${siteId}/comments/${commentId}/delivery-retry`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-request-id': requestId,
    },
    body: JSON.stringify({ eventId, requestId }),
  });
  const payload = await readJson<ApiCommentDeliveryRetryResponse>(response);
  const delivery = payload.data?.delivery || payload.delivery;
  const retryOf = payload.data?.retryOf || payload.retryOf;
  const comment = payload.data?.comment || payload.comment;

  if (!response.ok || !payload.success || !delivery || !retryOf || !comment) {
    throw new Error(payload.error?.message || 'Unable to retry comment delivery');
  }

  return {
    requestId: payload.requestId || requestId,
    delivery,
    retryOf,
    comment,
    completionWarnings: [...(payload.data?.completionWarnings || []), ...(delivery.completionWarnings || [])],
  };
}

async function recordDeliveryReview<T extends CommentDeliveryEvent | FormDeliveryEvent>(
  url: string,
  original: T,
  body: DeliveryReviewRequest,
): Promise<DeliveryReviewOutcome<T>> {
  if (!original.updatedAt || body.expectedUpdatedAt !== original.updatedAt
    || !['pending', 'uncertain'].includes(original.status)
    || body.expectedState !== original.status
    || !Number.isSafeInteger(body.expectedReviewVersion) || body.expectedReviewVersion < 0
    || body.expectedReviewVersion !== (original.reconciliationVersion ?? 0)
    || !['provider-console-reviewed', 'recipient-report-reviewed', 'outcome-unavailable'].includes(body.evidence)
    || body.disposition !== 'retain-without-resend') {
    throw new AdminContentApiError('Reload delivery history before recording this review.', undefined, 'DELIVERY_REVIEW_SNAPSHOT_INVALID');
  }
  const response = await adminFetch(url, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
  });
  const payload = await readJson<{ success?: boolean; error?: { message?: string; code?: string; details?: unknown }; data?: DeliveryReviewOutcome<T> }>(response);
  if (!response.ok || !payload.success || !payload.data) {
    throw adminContentApiError(payload, 'Unable to record delivery review. Reload history before retrying.');
  }
  const { attempt, reconciliation, completionWarnings } = payload.data;
  if (!attempt || attempt.id !== original.id || attempt.siteId !== original.siteId
    || attempt.kind !== original.kind || attempt.target !== original.target || attempt.createdAt !== original.createdAt
    || attempt.statusCode !== original.statusCode || attempt.error !== original.error
    || JSON.stringify(attempt.providerEvidence ?? null) !== JSON.stringify(original.providerEvidence ?? null)
    || attempt.commentId !== original.commentId || ('formId' in original && (!('formId' in attempt) || attempt.formId !== original.formId))
    || ('submissionId' in original && (!('submissionId' in attempt) || attempt.submissionId !== original.submissionId))
    || attempt.status !== original.status || attempt.updatedAt !== original.updatedAt
    || attempt.reconciliationVersion !== body.expectedReviewVersion + 1
    || !reconciliation || typeof reconciliation.id !== 'string' || !reconciliation.id
    || reconciliation.version !== attempt.reconciliationVersion
    || reconciliation.observedState !== body.expectedState || reconciliation.observedUpdatedAt !== body.expectedUpdatedAt
    || reconciliation.evidence !== body.evidence || reconciliation.disposition !== 'retain-without-resend'
    || typeof reconciliation.actorId !== 'string' || !reconciliation.actorId
    || typeof reconciliation.createdAt !== 'string' || !Number.isFinite(Date.parse(reconciliation.createdAt))
    || !Array.isArray(attempt.reconciliations) || !attempt.reconciliations.some(row => row.id === reconciliation.id && row.version === reconciliation.version)
    || attempt.reconciliations.length !== (original.reconciliations?.length ?? 0) + 1
    || (original.reconciliations ?? []).some((row, index) => JSON.stringify(row) !== JSON.stringify(attempt.reconciliations?.[index]))
    || !Array.isArray(completionWarnings) || completionWarnings.some(value => !value || value.code !== 'DELIVERY_RECONCILIATION_AUDIT_PENDING' || typeof value.message !== 'string')) {
    throw new AdminContentApiError('The review response could not be verified. The write may have completed; reload history and do not replay automatically.', undefined, 'DELIVERY_REVIEW_OUTCOME_UNVERIFIED');
  }
  return { attempt, reconciliation, completionWarnings };
}

export async function recordCommentDeliveryReview(
  siteId: string, event: CommentDeliveryEvent, body: DeliveryReviewRequest,
): Promise<DeliveryReviewOutcome<CommentDeliveryEvent>> {
  if (event.siteId !== siteId || !event.commentId) throw new AdminContentApiError('Reload the selected site delivery history.');
  return recordDeliveryReview(`${getPublicApiBase()}/sites/${encodeURIComponent(siteId)}/comments/${encodeURIComponent(event.commentId)}/delivery-attempts/${encodeURIComponent(event.id)}/reconciliation`, event, body);
}

export async function recordFormDeliveryReview(
  siteId: string, formId: string, event: FormDeliveryEvent, body: DeliveryReviewRequest,
): Promise<DeliveryReviewOutcome<FormDeliveryEvent>> {
  if (event.siteId !== siteId || event.formId !== formId || !event.submissionId) throw new AdminContentApiError('Reload the selected form delivery history.');
  return recordDeliveryReview(`${getAdminApiBase()}/sites/${encodeURIComponent(siteId)}/forms/${encodeURIComponent(formId)}/submissions/${encodeURIComponent(event.submissionId)}/delivery-attempts/${encodeURIComponent(event.id)}/reconciliation`, event, body);
}

export async function listFormContacts(
  siteId: string,
  formId: string,
  filters: ContactListFilters = {},
): Promise<ContactListResult> {
  const query = new URLSearchParams();
  query.set('limit', String(filters.limit || 100));
  query.set('offset', String(filters.offset || 0));
  if (filters.status && filters.status !== 'all') query.set('status', filters.status);
  if (filters.requestId) query.set('requestId', filters.requestId);

  const response = await adminFetch(`${getAdminApiBase()}/sites/${siteId}/forms/${formId}/contacts?${query.toString()}`);
  const payload = await readJson<ApiListContactsResponse>(response);
  const contacts = payload.data?.contacts || payload.contacts;
  const count = payload.data?.count ?? payload.count ?? contacts?.length ?? 0;
  const wirePagination = payload.data?.pagination || payload.pagination;
  const wireCount = payload.data?.count ?? payload.count;
  if (response.ok && payload.success && filters.requirePagination && (!Array.isArray(contacts) || !wirePagination || !Number.isSafeInteger(wireCount) || wireCount !== wirePagination.total)) {
    throw new Error('The contact response is incomplete. Refresh and retry; partial results cannot be searched or exported.');
  }
  const pagination = payload.data?.pagination || payload.pagination || {
    total: count,
    limit: filters.limit || contacts?.length || 100,
    offset: filters.offset || 0,
    hasMore: false,
  };

  if (!response.ok || !payload.success || !contacts) {
    throw new Error(payload.error?.message || 'Unable to load contacts');
  }

  return {
    contacts,
    count,
    pagination,
  };
}

export async function listContactSegments(
  siteId: string,
  filters: { formId?: string } = {},
): Promise<ContactSegmentAnalytics> {
  const query = new URLSearchParams();
  if (filters.formId) query.set('formId', filters.formId);
  const queryString = query.toString();

  const response = await adminFetch(`${getAdminApiBase()}/sites/${siteId}/forms/contact-segments${queryString ? `?${queryString}` : ''}`);
  const payload = await readJson<ApiContactSegmentsResponse>(response);
  const analytics = payload.data?.analytics || (payload.segments && payload.summary
    ? { segments: payload.segments, summary: payload.summary, forms: [] }
    : undefined);

  if (!response.ok || !payload.success || !analytics) {
    throw new Error(payload.error?.message || 'Unable to load contact segments');
  }

  return analytics;
}

export async function listContactSavedLists(siteId: string): Promise<ContactSavedList[]> {
  const response = await adminFetch(`${getAdminApiBase()}/sites/${siteId}/forms/contact-lists`);
  const payload = await readJson<ApiContactSavedListsResponse>(response);
  const lists = payload.data?.lists || payload.lists;

  if (!response.ok || !payload.success || !lists) {
    throw new Error(payload.error?.message || 'Unable to load saved contact lists');
  }

  return lists;
}

export async function saveContactSavedList(
  siteId: string,
  input: {
    id?: string;
    name: string;
    description?: string | null;
    filters: SiteContactSavedListFilters;
  },
): Promise<{ list: SiteContactSavedList; lists: ContactSavedList[] }> {
  const response = await adminFetch(`${getAdminApiBase()}/sites/${siteId}/forms/contact-lists`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
    },
    body: JSON.stringify(input),
  });
  const payload = await readJson<ApiContactSavedListsResponse>(response);
  const list = payload.data?.list || payload.list;
  const lists = payload.data?.lists || payload.lists || [];

  if (!response.ok || !payload.success || !list) {
    throw new AdminContentApiError(payload.error?.message || 'Unable to save contact list', payload.error?.details);
  }

  return { list, lists };
}

export async function deleteContactSavedList(siteId: string, listId: string): Promise<void> {
  const response = await adminFetch(`${getAdminApiBase()}/sites/${siteId}/forms/contact-lists`, {
    method: 'DELETE',
    headers: {
      'content-type': 'application/json',
    },
    body: JSON.stringify({ listId }),
  });
  const payload = await readJson<ApiContactSavedListsResponse>(response);

  if (!response.ok || !payload.success) {
    throw new AdminContentApiError(payload.error?.message || 'Unable to delete contact list', payload.error?.details);
  }
}

export async function updateContact(
  siteId: string,
  formId: string,
  contactId: string,
  input: Partial<ContactInput>,
): Promise<AdminContact> {
  const response = await adminFetch(`${getAdminApiBase()}/sites/${siteId}/forms/${formId}/contacts/${contactId}`, {
    method: 'PATCH',
    headers: {
      'content-type': 'application/json',
    },
    body: JSON.stringify(input),
  });
  const payload = await readJson<ApiContactResponse>(response);
  const contact = payload.data?.contact || payload.contact;

  if (!response.ok || !payload.success || !contact) {
    throw new Error(payload.error?.message || 'Unable to update contact');
  }

  return contact;
}

export async function deleteContact(siteId: string, formId: string, contactId: string): Promise<void> {
  const response = await adminFetch(`${getAdminApiBase()}/sites/${siteId}/forms/${formId}/contacts/${contactId}`, {
    method: 'DELETE',
  });
  const payload = await readJson<ApiContactResponse>(response);

  if (!response.ok || !payload.success) {
    throw new Error(payload.error?.message || 'Unable to delete contact');
  }
}

export async function saveNewsletterSubscriber(
  siteId: string,
  input: NewsletterSubscriberInput,
): Promise<{ subscriber: NewsletterSubscriberRecord; existing: boolean }> {
  const response = await adminFetch(`${getAdminApiBase()}/sites/${siteId}/newsletter/subscribers`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
    },
    body: JSON.stringify(input),
  });
  const payload = await readJson<ApiNewsletterSubscriberResponse>(response);
  const subscriber = payload.data?.subscriber || payload.subscriber;

  if (!response.ok || !payload.success || !subscriber) {
    throw new AdminContentApiError(payload.error?.message || 'Unable to save newsletter subscriber', payload.error?.details);
  }

  return {
    subscriber,
    existing: Boolean(payload.data?.existing ?? payload.existing),
  };
}

export async function buildNewsletterIssueDraft(
  siteId: string,
  input: NewsletterIssueDraftInput,
): Promise<NewsletterIssueDraftHandoff> {
  const response = await adminFetch(`${getAdminApiBase()}/sites/${siteId}/newsletter/issues/draft`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
    },
    body: JSON.stringify(input),
  });
  const payload = await readJson<ApiNewsletterIssueDraftResponse>(response);
  const handoff = payload.data;

  if (!response.ok || !payload.success || !handoff?.issueDraft) {
    throw new AdminContentApiError(payload.error?.message || 'Unable to build newsletter issue draft', payload.error?.details);
  }

  return handoff;
}

export async function promoteContactToUser(
  siteId: string,
  formId: string,
  contactId: string,
  input: { role?: 'viewer' | 'editor'; status?: 'invited' | 'active'; createInvite?: boolean } = {},
): Promise<ContactPromotionResult> {
  const response = await adminFetch(`${getAdminApiBase()}/sites/${siteId}/forms/${formId}/contacts/${contactId}/promote`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
    },
    body: JSON.stringify(input),
  });
  const payload = await readJson<ApiContactPromotionResponse>(response);
  const contact = payload.data?.contact || payload.contact;
  const user = payload.data?.user || payload.user;

  if (!response.ok || !payload.success || !contact || !user) {
    throw new Error(payload.error?.message || 'Unable to promote contact');
  }

  return {
    contact,
    user: toStoreUser(user),
    existingUser: Boolean(payload.data?.existingUser),
    invite: payload.data?.invite ?? payload.invite ?? null,
  };
}

export async function promoteContactToCustomer(
  siteId: string,
  formId: string,
  contactId: string,
  input: { customerStatus?: 'lead' | 'customer' | 'vip' | 'inactive'; notes?: string } = {},
): Promise<ContactCustomerPromotionResult> {
  const response = await adminFetch(`${getAdminApiBase()}/sites/${siteId}/forms/${formId}/contacts/${contactId}/promote-customer`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
    },
    body: JSON.stringify(input),
  });
  const payload = await readJson<ApiContactCustomerPromotionResponse>(response);
  const contact = payload.data?.contact || payload.contact;
  const collection = payload.data?.collection || payload.collection;
  const record = payload.data?.record || payload.record;

  if (!response.ok || !payload.success || !contact || !collection || !record) {
    throw new Error(payload.error?.message || 'Unable to promote contact to customer');
  }

  return {
    contact,
    collection: toCollection(collection),
    record: toCollectionRecord(record),
    existingRecord: Boolean(payload.data?.existingRecord),
    createdCollection: Boolean(payload.data?.createdCollection),
  };
}

export async function syncFormContacts(
  siteId: string,
  formId: string,
  input: { contactIds: string[]; targetUrl: string; includeSourceValues?: boolean; reason?: string | null },
): Promise<ContactSyncResult> {
  const response = await adminFetch(`${getAdminApiBase()}/sites/${siteId}/forms/${formId}/contacts/sync`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
    },
    body: JSON.stringify(input),
  });
  const payload = await readJson<ApiContactSyncResponse>(response);
  const delivery = payload.data?.delivery;

  if (!response.ok || !payload.success || !payload.data?.formId || !delivery) {
    throw new Error(payload.error?.message || 'Unable to sync contacts');
  }

  return {
    formId: payload.data.formId,
    delivery,
  };
}

export async function applyContactConsentRetention(
  siteId: string,
  formId: string,
  input: { contactIds?: string[]; dryRun?: boolean; retentionDays?: number; actor?: string },
): Promise<ContactConsentRetentionResult> {
  const response = await adminFetch(`${getAdminApiBase()}/sites/${siteId}/forms/${formId}/contacts/consent-retention`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
  const payload = await readJson<ApiContactConsentRetentionResponse>(response);
  const result = payload.data;

  if (!response.ok || !payload.success || !result?.formId) {
    throw new Error(payload.error?.message || 'Unable to apply contact consent retention');
  }

  return result;
}

export async function createFormContact(
  siteId: string,
  formId: string,
  input: ContactInput,
): Promise<AdminContact> {
  const response = await adminFetch(`${getAdminApiBase()}/sites/${siteId}/forms/${formId}/contacts`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
    },
    body: JSON.stringify(input),
  });
  const payload = await readJson<ApiContactResponse>(response);
  const contact = payload.data?.contact || payload.contact;

  if (!response.ok || !payload.success || !contact) {
    throw new AdminContentApiError(payload.error?.message || 'Unable to create contact', payload.error?.details);
  }

  return contact;
}

export async function importFormContactsCsv(
  siteId: string,
  formId: string,
  csv: string,
  options: { upsertByEmail?: boolean } = {},
): Promise<ContactImportResult> {
  const query = new URLSearchParams();
  if (options.upsertByEmail) query.set('upsertByEmail', 'true');

  const response = await adminFetch(`${getAdminApiBase()}/sites/${siteId}/forms/${formId}/contacts/import?${query.toString()}`, {
    method: 'POST',
    headers: {
      'content-type': 'text/csv; charset=utf-8',
    },
    body: csv,
  });
  const payload = await readJson<ApiImportContactsResponse>(response);

  if (!response.ok || !payload.success || !payload.data) {
    throw new AdminContentApiError(payload.error?.message || 'Unable to import contacts', payload.error?.details);
  }

  return payload.data.import;
}

export async function listComments(
  siteId: string,
  filters: CommentListFilters = {},
): Promise<CommentListResult> {
  const query = new URLSearchParams();
  query.set('limit', String(filters.limit || 100));
  query.set('offset', String(filters.offset || 0));
  if (filters.status && filters.status !== 'all') query.set('status', filters.status);
  if (filters.targetType && filters.targetType !== 'all') query.set('targetType', filters.targetType);
  if (filters.targetId) query.set('targetId', filters.targetId);
  if (filters.requestId) query.set('requestId', filters.requestId);
  if (filters.q) query.set('q', filters.q);
  if (filters.parentOnly !== undefined) query.set('parentOnly', String(filters.parentOnly));
  if (filters.parentId !== undefined && filters.parentId !== null) query.set('parentId', filters.parentId);
  if (filters.commentThreadId) query.set('commentThreadId', filters.commentThreadId);
  if (filters.sort) query.set('sort', filters.sort);

  const response = await adminFetch(`${getPublicApiBase()}/sites/${siteId}/comments?${query.toString()}`);
  const payload = await readJson<ApiListCommentsResponse>(response);
  const comments = payload.data?.comments || payload.comments;
  const count = payload.data?.count ?? payload.count ?? comments?.length ?? 0;
  const pagination = payload.data?.pagination || payload.pagination || {
    total: count,
    limit: filters.limit || comments?.length || 100,
    offset: filters.offset || 0,
    hasMore: false,
  };

  if (!response.ok || !payload.success || !comments) {
    throw new Error(payload.error?.message || 'Unable to load comments');
  }

  return {
    comments,
    count,
    pagination,
  };
}

export async function listAllComments(
  siteId: string,
  filters: CommentListFilters = {},
): Promise<CommentListResult> {
  const limit = Math.max(1, Math.min(1000, filters.limit || 100));
  const firstOffset = Math.max(0, filters.offset || 0);
  const comments: AdminComment[] = [];
  let count = 0;
  let pagination: ApiPagination = {
    total: 0,
    limit,
    offset: firstOffset,
    hasMore: false,
  };
  let offset = firstOffset;

  for (let pageIndex = 0; pageIndex < 1000; pageIndex += 1) {
    const page = await listComments(siteId, {
      ...filters,
      limit,
      offset,
    });

    comments.push(...page.comments);
    count = page.count;
    pagination = page.pagination;

    const nextOffset = page.pagination.offset + page.pagination.limit;
    if (!page.pagination.hasMore || nextOffset <= offset) {
      break;
    }

    offset = nextOffset;
  }

  return {
    comments,
    count: count || comments.length,
    pagination: {
      total: pagination.total || count || comments.length,
      limit: comments.length || limit,
      offset: firstOffset,
      hasMore: pagination.hasMore,
    },
  };
}

export async function getCommentAnalytics(
  siteId: string,
  filters: { days?: number; targetType?: CommentModerationTarget; targetId?: string } = {},
): Promise<CommentAnalytics> {
  const query = new URLSearchParams();
  query.set('days', String(filters.days || 30));
  if (filters.targetType && filters.targetType !== 'all') query.set('targetType', filters.targetType);
  if (filters.targetId) query.set('targetId', filters.targetId);

  const response = await adminFetch(`${getPublicApiBase()}/sites/${siteId}/comments/analytics?${query.toString()}`);
  const payload = await readJson<ApiCommentAnalyticsResponse>(response);
  const analytics = payload.data?.analytics || payload.analytics;

  if (!response.ok || !payload.success || !analytics) {
    throw new Error(payload.error?.message || 'Unable to load comment analytics');
  }

  return analytics;
}

export async function createCommentWithOutcome(
  siteId: string,
  input: CreateCommentInput,
): Promise<{ comment: AdminComment; completionWarnings: string[] }> {
  const targetSegment = input.targetType === 'post' ? 'blog' : 'pages';
  const moderatorReply = Boolean(input.parentId);
  const endpoint = moderatorReply
    ? `${getAdminApiBase()}/sites/${encodeURIComponent(siteId)}/comments/${encodeURIComponent(input.parentId!)}/replies`
    : `${getPublicApiBase()}/sites/${encodeURIComponent(siteId)}/${targetSegment}/${encodeURIComponent(input.targetId)}/comments`;
  const response = await adminFetch(endpoint, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
    },
    body: JSON.stringify({
      content: input.content,
      authorName: input.authorName,
      authorEmail: input.authorEmail,
      authorWebsite: input.authorWebsite,
      ...(moderatorReply ? { targetType: input.targetType, targetId: input.targetId } : { parentId: input.parentId }),
      commentThreadId: input.commentThreadId,
      moderationMode: input.moderationMode,
      requestId: input.requestId,
      ...(!moderatorReply ? { honeypot: '', startedAt: Date.now() - 3000 } : {}),
    }),
  });
  const payload = await readJson<ApiCreateCommentResponse>(response);
  const comment = payload.data?.comment || payload.comment;

  if (!response.ok || !payload.success || !comment) {
    throw new AdminContentApiError(payload.error?.message || 'Unable to create comment reply', payload.error?.details);
  }

  return { comment, completionWarnings: payload.data?.completionWarnings || [] };
}

/** Compatibility helper for callers that consume only the created comment. */
export async function createComment(siteId: string, input: CreateCommentInput): Promise<AdminComment> {
  return (await createCommentWithOutcome(siteId, input)).comment;
}

export async function updateComments(
  siteId: string,
  input: UpdateCommentsInput,
): Promise<UpdateCommentsResult> {
  const response = await adminFetch(`${getPublicApiBase()}/sites/${siteId}/comments`, {
    method: 'PATCH',
    headers: {
      'content-type': 'application/json',
    },
    body: JSON.stringify(input),
  });
  const payload = await readJson<ApiUpdateCommentsResponse>(response);
  const updated = payload.data?.updated || payload.updated;

  if (!response.ok || !payload.success || !updated) {
    throw new Error(payload.error?.message || 'Unable to update comments');
  }

  return {
    updated,
    updatedCount: payload.data?.updatedCount ?? payload.updatedCount ?? updated.length,
    missingIds: payload.data?.missingIds || payload.missingIds || [],
    completionWarnings: payload.data?.completionWarnings || [],
    concurrencyBoundary: payload.data?.concurrencyBoundary,
  };
}

export async function updateCommentThreadWithOutcome(
  siteId: string,
  commentId: string,
  input: UpdateCommentThreadInput,
): Promise<{ comment: AdminComment; completionWarnings: string[] }> {
  const response = await adminFetch(`${getPublicApiBase()}/sites/${siteId}/comments/${commentId}`, {
    method: 'PATCH',
    headers: {
      'content-type': 'application/json',
    },
    body: JSON.stringify(input),
  });
  const payload = await readJson<ApiUpdateCommentResponse>(response);
  const comment = payload.data?.comment || payload.comment;

  if (!response.ok || !payload.success || !comment) {
    throw new AdminContentApiError(payload.error?.message || 'Unable to move comment reply', payload.error?.details);
  }

  return { comment, completionWarnings: payload.data?.completionWarnings || [] };
}

/** Compatibility helper for callers that consume only the saved comment. */
export async function updateCommentThread(
  siteId: string, commentId: string, input: UpdateCommentThreadInput,
): Promise<AdminComment> {
  return (await updateCommentThreadWithOutcome(siteId, commentId, input)).comment;
}

export async function deleteComment(
  siteId: string,
  commentId: string,
): Promise<{ deleted: AdminComment[]; deletedCount: number; completionWarnings: string[]; concurrencyBoundary?: 'database-site-row-lock' | 'demo-single-process' }> {
  const response = await adminFetch(`${getPublicApiBase()}/sites/${siteId}/comments/${commentId}`, {
    method: 'DELETE',
  });
  const payload = await readJson<ApiDeleteCommentResponse>(response);
  const deleted = payload.data?.deleted || payload.deleted;

  if (!response.ok || !payload.success || !deleted) {
    throw new AdminContentApiError(payload.error?.message || 'Unable to delete comment', payload.error?.details);
  }

  return {
    deleted,
    deletedCount: payload.data?.deletedCount ?? payload.deletedCount ?? deleted.length,
    completionWarnings: payload.data?.completionWarnings || [],
    concurrencyBoundary: payload.data?.concurrencyBoundary,
  };
}

export async function listCommentBlocklist(
  siteId: string,
  filters: CommentBlocklistFilters = {},
): Promise<CommentBlocklistResult> {
  const query = new URLSearchParams();
  query.set('limit', String(filters.limit || 100));
  query.set('offset', String(filters.offset || 0));
  if (filters.type && filters.type !== 'all') query.set('type', filters.type);
  if (filters.q) query.set('q', filters.q);

  const response = await adminFetch(`${getPublicApiBase()}/sites/${siteId}/comments/blocklist?${query.toString()}`);
  const payload = await readJson<ApiListCommentBlocklistResponse>(response);
  const blocklist = payload.data?.blocklist || payload.blocklist;
  const count = payload.data?.count ?? payload.count ?? blocklist?.length ?? 0;
  const pagination = payload.data?.pagination || payload.pagination || {
    total: count,
    limit: filters.limit || blocklist?.length || 100,
    offset: filters.offset || 0,
    hasMore: false,
  };

  if (!response.ok || !payload.success || !blocklist) {
    throw new Error(payload.error?.message || 'Unable to load comment blocklist');
  }

  return {
    blocklist,
    count,
    pagination,
  };
}

export async function deleteCommentBlocklistEntries(
  siteId: string,
  ids: string[],
): Promise<{ deleted: AdminCommentBlocklistEntry[]; deletedCount: number; missingIds: string[]; completionWarnings: string[]; concurrencyBoundary?: 'database-site-row-lock' | 'demo-single-process' }> {
  const response = await adminFetch(`${getPublicApiBase()}/sites/${siteId}/comments/blocklist`, {
    method: 'DELETE',
    headers: {
      'content-type': 'application/json',
    },
    body: JSON.stringify({ ids }),
  });
  const payload = await readJson<ApiDeleteCommentBlocklistResponse>(response);
  const deleted = payload.data?.deleted || payload.deleted;

  if (!response.ok || !payload.success || !deleted) {
    throw new Error(payload.error?.message || 'Unable to remove comment blocklist entries');
  }

  return {
    deleted,
    deletedCount: payload.data?.deletedCount ?? payload.deletedCount ?? deleted.length,
    missingIds: payload.data?.missingIds || payload.missingIds || [],
    completionWarnings: payload.data?.completionWarnings || [],
    concurrencyBoundary: payload.data?.concurrencyBoundary,
  };
}

const COLLECTION_LIST_PAGE_SIZE = 100;
const COLLECTION_LIST_MAX_PAGES = 100;

async function listCollectionsPage(siteId: string, offset: number): Promise<{
  collections: Collection[];
  pagination?: ApiPagination;
}> {
  const query = new URLSearchParams({
    limit: String(COLLECTION_LIST_PAGE_SIZE),
    offset: String(offset),
  });
  const response = await adminFetch(`${getAdminApiBase()}/sites/${siteId}/collections?${query.toString()}`);
  const payload = await readJson<ApiListCollectionsResponse>(response);

  if (!response.ok || !payload.success || !payload.data) {
    throw adminContentApiError(payload, 'Unable to load collections');
  }

  return {
    collections: payload.data.collections.map(toCollection),
    pagination: payload.data.pagination,
  };
}

export async function listCollections(siteId: string): Promise<Collection[]> {
  const collections: Collection[] = [];
  let offset = 0;
  let hasMore = false;

  for (let page = 0; page < COLLECTION_LIST_MAX_PAGES; page += 1) {
    const result = await listCollectionsPage(siteId, offset);
    collections.push(...result.collections);
    hasMore = result.pagination?.hasMore === true;

    if (!hasMore) {
      break;
    }

    offset = result.pagination
      ? result.pagination.offset + result.pagination.limit
      : offset + result.collections.length;
  }

  if (hasMore) {
    throw new Error('Unable to load all collections because the collection list exceeded the supported page limit.');
  }

  return collections;
}

export async function createCollection(siteId: string, input: CollectionInput): Promise<Collection> {
  const response = await adminFetch(`${getAdminApiBase()}/sites/${siteId}/collections`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
    },
    body: JSON.stringify(input),
  });
  const payload = await readJson<ApiCollectionResponse>(response);

  if (!response.ok || !payload.success || !payload.data) {
    throw adminContentApiError(payload, 'Unable to create collection');
  }

  return toCollection(payload.data.collection);
}

export async function updateCollection(
  siteId: string,
  collectionId: string,
  input: Partial<CollectionInput>,
): Promise<Collection> {
  const response = await adminFetch(`${getAdminApiBase()}/sites/${siteId}/collections/${collectionId}`, {
    method: 'PATCH',
    headers: {
      'content-type': 'application/json',
    },
    body: JSON.stringify(input),
  });
  const payload = await readJson<ApiCollectionResponse>(response);

  if (!response.ok || !payload.success || !payload.data) {
    throw adminContentApiError(payload, 'Unable to save collection');
  }

  const collection = payload.data.collection;
  if (collection.id !== collectionId || collection.siteId !== siteId || (collection.version !== undefined && !/^collection-v1:[a-f0-9]{64}$/.test(collection.version))) {
    throw new Error('Collection update returned an incompatible workspace or version. Reload before continuing.');
  }
  return toCollection(collection);
}

export async function deleteCollection(siteId: string, collectionId: string): Promise<void> {
  const response = await adminFetch(`${getAdminApiBase()}/sites/${siteId}/collections/${collectionId}`, {
    method: 'DELETE',
  });
  const payload = await readJson<ApiDeleteResponse>(response);

  if (!response.ok || !payload.success || !payload.data?.deleted) {
    throw new Error(payload.error?.message || 'Unable to delete collection');
  }
}

export async function listCollectionRecords(
  siteId: string,
  collectionId: string,
  filters: CollectionRecordListFilters = {},
): Promise<CollectionRecordListResult> {
  const query = new URLSearchParams();
  query.set('limit', String(filters.limit || 100));
  query.set('offset', String(filters.offset || 0));
  if (filters.status) query.set('status', filters.status);
  if (filters.search) query.set('q', filters.search);
  if (filters.fieldKey) query.set('fieldKey', filters.fieldKey);
  if (filters.fieldValue) query.set('fieldValue', filters.fieldValue);
  if (filters.sortBy) query.set('sortBy', filters.sortBy);
  if (filters.sortDirection) query.set('sortDirection', filters.sortDirection);

  const response = await adminFetch(`${getAdminApiBase()}/sites/${siteId}/collections/${collectionId}/records?${query.toString()}`);
  const payload = await readJson<ApiListCollectionRecordsResponse>(response);

  if (!response.ok || !payload.success || !payload.data) {
    throw adminContentApiError(payload, 'Unable to load collection records');
  }

  return {
    records: payload.data.records.map(toCollectionRecord),
    pagination: payload.data.pagination || {
      total: payload.data.records.length,
      limit: filters.limit || payload.data.records.length || 1,
      offset: filters.offset || 0,
      hasMore: false,
    },
  };
}

export async function listAllCollectionRecords(
  siteId: string,
  collectionId: string,
  filters: CollectionRecordListFilters = {},
): Promise<CollectionRecordListResult> {
  const pageSize = Math.max(1, Math.min(1000, filters.limit || 100));
  const firstOffset = Math.max(0, filters.offset || 0);
  const records: CollectionRecord[] = [];
  let pagination: CollectionRecordPagination = {
    total: 0,
    limit: pageSize,
    offset: firstOffset,
    hasMore: false,
  };
  let offset = firstOffset;

  for (let pageIndex = 0; pageIndex < 1000; pageIndex += 1) {
    const page = await listCollectionRecords(siteId, collectionId, {
      ...filters,
      limit: pageSize,
      offset,
    });

    records.push(...page.records);
    pagination = page.pagination;

    const nextOffset = page.pagination.offset + page.pagination.limit;
    if (!page.pagination.hasMore || nextOffset <= offset) {
      break;
    }

    offset = nextOffset;
  }

  return {
    records,
    pagination: {
      total: pagination.total || records.length,
      limit: records.length || pageSize,
      offset: firstOffset,
      hasMore: pagination.hasMore,
    },
  };
}

export async function exportCollectionRecordsCsv(
  siteId: string,
  collectionId: string,
  filters: CollectionRecordListFilters = {},
): Promise<Blob> {
  const query = new URLSearchParams();
  query.set('format', 'csv');
  query.set('limit', String(filters.limit || 1000));
  query.set('offset', String(filters.offset || 0));
  if (filters.status) query.set('status', filters.status);
  if (filters.search) query.set('q', filters.search);
  if (filters.fieldKey) query.set('fieldKey', filters.fieldKey);
  if (filters.fieldValue) query.set('fieldValue', filters.fieldValue);
  if (filters.sortBy) query.set('sortBy', filters.sortBy);
  if (filters.sortDirection) query.set('sortDirection', filters.sortDirection);

  const response = await adminFetch(`${getAdminApiBase()}/sites/${siteId}/collections/${collectionId}/records?${query.toString()}`);

  if (!response.ok) {
    const message = await response.text();
    throw new Error(message || 'Unable to export collection records');
  }

  return response.blob();
}

export async function importCollectionRecordsCsv(
  siteId: string,
  collectionId: string,
  csv: string,
  options: { upsert?: boolean } = {},
): Promise<CollectionRecordImportResult> {
  const query = new URLSearchParams();
  if (options.upsert) query.set('upsert', 'true');

  const response = await adminFetch(`${getAdminApiBase()}/sites/${siteId}/collections/${collectionId}/records/import?${query.toString()}`, {
    method: 'POST',
    headers: {
      'content-type': 'text/csv; charset=utf-8',
    },
    body: csv,
  });
  const payload = await readJson<ApiImportCollectionRecordsResponse>(response);

  if (!response.ok || !payload.success || !payload.data) {
    throw adminContentApiError(payload, 'Unable to import collection records');
  }

  return payload.data.import;
}

export async function exportCollectionsBackup(
  siteId: string,
  options: { collectionIds?: string[]; includeRecords?: boolean } = {},
): Promise<CollectionBackupExport> {
  const query = new URLSearchParams();
  if (options.collectionIds?.length) query.set('ids', options.collectionIds.join(','));
  if (options.includeRecords === false) query.set('records', 'false');

  const suffix = query.toString() ? `?${query.toString()}` : '';
  const response = await adminFetch(`${getAdminApiBase()}/sites/${siteId}/collections/export${suffix}`);
  const payload = await readJson<ApiExportCollectionsBackupResponse>(response);

  if (!response.ok || !payload.success || !payload.data) {
    throw adminContentApiError(payload, 'Unable to export collections backup');
  }

  return payload.data;
}

export async function importCollectionsBackup(
  siteId: string,
  backup: CollectionBackupExport | { collections?: unknown[] },
  options: { upsert?: boolean } = {},
): Promise<CollectionBackupImportResult> {
  const query = new URLSearchParams();
  if (options.upsert) query.set('upsert', 'true');

  const suffix = query.toString() ? `?${query.toString()}` : '';
  const response = await adminFetch(`${getAdminApiBase()}/sites/${siteId}/collections/import${suffix}`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
    },
    body: JSON.stringify(backup),
  });
  const payload = await readJson<ApiImportCollectionsBackupResponse>(response);

  if (!response.ok || !payload.success || !payload.data) {
    throw adminContentApiError(payload, 'Unable to import collections backup');
  }

  return {
    import: payload.data.import,
    collections: payload.data.collections.map(toCollection),
    records: payload.data.records.map(toCollectionRecord),
  };
}

export async function createCollectionRecord(
  siteId: string,
  collectionId: string,
  input: CollectionRecordInput,
): Promise<CollectionRecord> {
  const response = await adminFetch(`${getAdminApiBase()}/sites/${siteId}/collections/${collectionId}/records`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
    },
    body: JSON.stringify(input),
  });
  const payload = await readJson<ApiCollectionRecordResponse>(response);

  if (!response.ok || !payload.success || !payload.data) {
    throw adminContentApiError(payload, 'Unable to create collection record');
  }

  return toCollectionRecord(payload.data.record);
}

export async function getCollectionRecord(
  siteId: string,
  collectionId: string,
  recordId: string,
): Promise<CollectionRecord> {
  const response = await adminFetch(`${getAdminApiBase()}/sites/${siteId}/collections/${collectionId}/records/${recordId}`);
  const payload = await readJson<ApiCollectionRecordResponse>(response);

  if (!response.ok || !payload.success || !payload.data) {
    throw adminContentApiError(payload, 'Unable to load collection record');
  }

  return toCollectionRecord(payload.data.record);
}

export async function updateCollectionRecord(
  siteId: string,
  collectionId: string,
  recordId: string,
  input: Partial<CollectionRecordInput> & { expectedUpdatedAt?: string; expectedVersion?: string },
): Promise<CollectionRecord> {
  const response = await adminFetch(`${getAdminApiBase()}/sites/${siteId}/collections/${collectionId}/records/${recordId}`, {
    method: 'PATCH',
    headers: {
      'content-type': 'application/json',
    },
    body: JSON.stringify(input),
  });
  const payload = await readJson<ApiCollectionRecordResponse>(response);

  if (!response.ok || !payload.success || !payload.data) {
    throw adminContentApiError(payload, 'Unable to save collection record');
  }

  return toCollectionRecord(payload.data.record);
}

export async function syncCommerceProductProvider(
  siteId: string,
  productId: string,
  input: { provider?: string } = {},
): Promise<{
  sync: CommerceProductProviderSyncResult;
  product: CollectionRecord;
  providerCertification?: ProductProviderCertificationHandoff;
}> {
  const response = await adminFetch(`${getAdminApiBase()}/sites/${siteId}/commerce/products/${productId}/provider-sync`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
    },
    body: JSON.stringify(input),
  });
  const payload = await readJson<ApiCommerceProductProviderSyncResponse>(response);
  const sync = payload.data?.sync || payload.sync;
  const product = payload.data?.product || payload.product;

  if (!response.ok || !payload.success || !sync || !product) {
    throw adminContentApiError(payload, 'Unable to sync product provider catalog');
  }

  return {
    sync,
    product: toCollectionRecord(product),
    providerCertification: payload.data?.providerCertification || payload.providerCertification,
  };
}

export async function getCommerceProductProviderSync(
  siteId: string,
  productId: string,
): Promise<{
  sync: CommerceProductProviderSyncResult | null;
  product: CollectionRecord;
  providerCertification?: ProductProviderCertificationHandoff;
}> {
  const response = await adminFetch(`${getAdminApiBase()}/sites/${siteId}/commerce/products/${productId}/provider-sync`);
  const payload = await readJson<ApiCommerceProductProviderSyncResponse>(response);
  const product = payload.data?.product || payload.product;

  if (!response.ok || !payload.success || !product) {
    throw adminContentApiError(payload, 'Unable to load product provider catalog sync');
  }

  return {
    sync: payload.data?.sync ?? payload.sync ?? null,
    product: toCollectionRecord(product),
    providerCertification: payload.data?.providerCertification || payload.providerCertification,
  };
}

export async function getProductSubscriptionLifecycle(
  siteId: string,
  productId: string,
): Promise<ProductSubscriptionLifecycle> {
  const response = await adminFetch(`${getAdminApiBase()}/sites/${siteId}/commerce/products/${productId}/subscriptions`);
  const payload = await readJson<ApiProductSubscriptionLifecycleResponse>(response);
  const lifecycle = payload.data?.lifecycle || payload.lifecycle;

  if (!response.ok || !payload.success || !lifecycle) {
    throw adminContentApiError(payload, 'Unable to load product subscription lifecycle');
  }

  return lifecycle;
}

export async function runProductSubscriptionLifecycleAction(
  siteId: string,
  productId: string,
  orderId: string,
  body: {
    action: ProductSubscriptionLifecycleAction['action'];
    reason?: string;
    provider?: string;
    subscriptionReference?: string;
  },
): Promise<ProductSubscriptionLifecycleAction> {
  const response = await adminFetch(`${getAdminApiBase()}/sites/${siteId}/commerce/products/${productId}/subscriptions/${orderId}/action`, {
    method: 'POST',
    body: JSON.stringify(body),
  });
  const payload = await readJson<ApiProductSubscriptionActionResponse>(response);
  const action = payload.data?.action || payload.action;

  if (!response.ok || !payload.success || !action) {
    throw adminContentApiError(payload, 'Unable to run subscription lifecycle action');
  }

  return action;
}

export async function createOrderShippingLabel(
  siteId: string,
  orderId: string,
  input: {
    provider?: string;
    serviceLevel?: string;
    cost?: number;
    executionProvider?: string;
    labelProvider?: string;
    carrier?: string;
    rateId?: string;
    easypostRateId?: string;
    shippoRateId?: string;
    fromAddress?: Record<string, unknown>;
    toAddress?: Record<string, unknown>;
    parcel?: Record<string, unknown>;
  } = {},
): Promise<{ record: CollectionRecord; label: AdminOrderShippingLabel }> {
  const response = await adminFetch(`${getAdminApiBase()}/sites/${siteId}/commerce/orders/${orderId}/shipping-label`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
    },
    body: JSON.stringify(input),
  });
  const payload = await readJson<ApiOrderShippingLabelResponse>(response);

  if (!response.ok || !payload.success || !payload.data) {
    throw adminContentApiError(payload, 'Unable to prepare shipping label');
  }

  return {
    record: toCollectionRecord(payload.data.record || payload.data.order),
    label: payload.data.label,
  };
}

export async function voidOrderShippingLabel(
  siteId: string,
  orderId: string,
  input: { provider?: string; executionProvider?: string; labelProvider?: string } = {},
): Promise<{ record: CollectionRecord; label: AdminOrderShippingLabel }> {
  const response = await adminFetch(`${getAdminApiBase()}/sites/${siteId}/commerce/orders/${orderId}/shipping-label`, {
    method: 'DELETE',
    headers: {
      'content-type': 'application/json',
    },
    body: JSON.stringify(input),
  });
  const payload = await readJson<ApiOrderShippingLabelResponse>(response);

  if (!response.ok || !payload.success || !payload.data) {
    throw adminContentApiError(payload, 'Unable to void shipping label');
  }

  return {
    record: toCollectionRecord(payload.data.record || payload.data.order),
    label: payload.data.label,
  };
}

export async function refreshOrderTracking(
  siteId: string,
  orderId: string,
  input: { provider?: string; executionProvider?: string; carrier?: string; shippingCarrier?: string; trackingNumber?: string; trackingUrl?: string } = {},
): Promise<{ record: CollectionRecord; tracking: AdminOrderTrackingStatus; completionWarnings: AdminOrderCompletionWarning[] }> {
  const response = await adminFetch(`${getAdminApiBase()}/sites/${siteId}/commerce/orders/${orderId}/tracking`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
    },
    body: JSON.stringify(input),
  });
  const payload = await readJson<ApiOrderTrackingResponse>(response);

  if (!response.ok || !payload.success || !payload.data) {
    throw adminContentApiError(payload, 'Unable to refresh tracking');
  }

  return {
    record: toCollectionRecord(payload.data.record || payload.data.order),
    tracking: payload.data.tracking,
    completionWarnings: payload.data.completionWarnings || [],
  };
}

export async function dispatchOrderFulfillment(
  siteId: string,
  orderId: string,
  input: { provider?: string; instructions?: string; requestedBy?: string } = {},
): Promise<{ record: CollectionRecord; fulfillment: AdminOrderFulfillmentDispatch }> {
  const response = await adminFetch(`${getAdminApiBase()}/sites/${siteId}/commerce/orders/${orderId}/fulfillment`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
    },
    body: JSON.stringify(input),
  });
  const payload = await readJson<ApiOrderFulfillmentResponse>(response);

  if (!response.ok || !payload.success || !payload.data) {
    throw adminContentApiError(payload, 'Unable to dispatch order fulfillment');
  }

  return {
    record: toCollectionRecord(payload.data.record || payload.data.order),
    fulfillment: payload.data.fulfillment,
  };
}

export async function refreshOrderQuote(
  siteId: string,
  orderId: string,
  input: { discountCode?: string } = {},
): Promise<{ record: CollectionRecord; quote: AdminOrderQuote }> {
  const response = await adminFetch(`${getAdminApiBase()}/sites/${siteId}/commerce/orders/${orderId}/quote`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
    },
    body: JSON.stringify(input),
  });
  const payload = await readJson<ApiOrderQuoteResponse>(response);

  if (!response.ok || !payload.success || !payload.data) {
    throw adminContentApiError(payload, 'Unable to refresh order quote');
  }

  return {
    record: toCollectionRecord(payload.data.record || payload.data.order),
    quote: payload.data.quote,
  };
}

export async function createOrderProviderRefund(
  siteId: string,
  orderId: string,
  input: { amount?: number; reason?: string; provider?: string } = {},
): Promise<{ record: CollectionRecord; refund: AdminOrderProviderRefund }> {
  const response = await adminFetch(`${getAdminApiBase()}/sites/${siteId}/commerce/orders/${orderId}/provider-refund`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
    },
    body: JSON.stringify(input),
  });
  const payload = await readJson<ApiOrderProviderRefundResponse>(response);

  if (!response.ok || !payload.success || !payload.data) {
    throw adminContentApiError(payload, 'Unable to request provider refund');
  }

  return {
    record: toCollectionRecord(payload.data.record || payload.data.order),
    refund: payload.data.refund,
  };
}

export async function refreshOrderProviderRefund(
  siteId: string,
  orderId: string,
): Promise<{ record: CollectionRecord; refund: AdminOrderProviderRefund }> {
  const response = await adminFetch(`${getAdminApiBase()}/sites/${siteId}/commerce/orders/${orderId}/provider-refund`, {
    method: 'PATCH',
  });
  const payload = await readJson<ApiOrderProviderRefundResponse>(response);

  if (!response.ok || !payload.success || !payload.data) {
    throw adminContentApiError(payload, 'Unable to refresh provider refund');
  }

  return {
    record: toCollectionRecord(payload.data.record || payload.data.order),
    refund: payload.data.refund,
  };
}

export interface CommerceReconciliationResult {
  schemaVersion: 'backy.commerce-reconciliation.v1';
  runMode?: 'manual' | 'scheduled';
  dryRun?: boolean;
  processedAt?: string;
  limit?: number;
  eventCount: number;
  eligibleUpdateCount?: number;
  updatedCount: number;
  unmatchedCount: number;
  updates: Array<{
    orderId: string;
    orderNumber?: string;
    paymentStatus?: string;
    eventId: string;
  }>;
  unmatchedEvents: Array<Record<string, unknown>>;
}

export interface CommerceCronReadiness {
  schemaVersion: 'backy.commerce-cron-readiness.v1';
  ready: boolean;
  entrypoint: string;
  schedule: string;
  authorizationMode: 'vercel-cron-bearer-admin-key';
  vercelCronConfigured: boolean;
  cronSecretConfigured: boolean;
  environmentAdminKeyConfigured: boolean;
  cronSecretMatchesAdminKey: boolean;
  missing: string[];
  checkedAt: string;
}

interface ApiCommerceReconciliationReadinessResponse {
  success: boolean;
  data?: {
    cronReadiness: CommerceCronReadiness;
  };
  error?: {
    message?: string;
  };
}

export interface OrderAnalytics {
  schemaVersion: 'backy.order-analytics.v1';
  generatedAt: string;
  recordLimit: number;
  orderCount: number;
  revenue: {
    grossTotal: number;
    paidTotal: number;
    pendingTotal: number;
    failedTotal: number;
    refundedTotal: number;
    refundAmountTotal: number;
    taxTotal: number;
    shippingTotal: number;
    discountTotal: number;
    averageOrderValue: number;
    paidAverageOrderValue: number;
  };
  payment: Record<string, { count: number; total: number }>;
  fulfillment: Record<string, { count: number; total: number }>;
  operations: {
    fulfillmentBacklogCount: number;
    paymentAttentionCount: number;
    refundCount: number;
    manualOrderCount: number;
    checkoutOrderCount: number;
    subscriptionOrderCount?: number;
    subscriptionActivePaidCount?: number;
    subscriptionRenewalCount?: number;
    subscriptionDunningCount?: number;
    subscriptionCancelledCount?: number;
    subscriptionPausedCount?: number;
    subscriptionResumedCount?: number;
    subscriptionTrialEndingCount?: number;
    providerRefundPendingCount?: number;
    providerRefundFailureCount?: number;
    providerRefundRequiresActionCount?: number;
    fulfillmentDispatchPendingCount?: number;
    fulfillmentDispatchFailureCount?: number;
    shippingLabelIssueCount?: number;
  };
  providerOperations?: {
    paymentProviders: Array<{
      provider: string;
      count: number;
      total: number;
      statuses: Record<string, number>;
    }>;
    refundProviders: Array<{
      provider: string;
      count: number;
      total: number;
      statuses: Record<string, number>;
    }>;
    fulfillmentProviders: Array<{
      provider: string;
      count: number;
      total: number;
      statuses: Record<string, number>;
    }>;
    shippingLabelProviders: Array<{
      provider: string;
      count: number;
      total: number;
      statuses: Record<string, number>;
    }>;
    attention: {
      providerRefundPendingCount: number;
      providerRefundFailureCount: number;
      providerRefundRequiresActionCount: number;
      fulfillmentDispatchPendingCount: number;
      fulfillmentDispatchFailureCount: number;
      shippingLabelIssueCount: number;
    };
  };
  sources: Array<{ source: string; count: number; total: number }>;
  currencies: Array<{ currency: string; count: number; total: number }>;
  trend: Array<{
    date: string;
    orders: number;
    paid: number;
    grossTotal: number;
    paidTotal: number;
  }>;
  recentOrders: Array<{
    id: string;
    slug: string;
    status: string;
    orderNumber: string;
    customerName: string;
    total: number;
    currency: string;
    paymentStatus: string;
    fulfillmentStatus: string;
    orderSource: string;
    subscriptionReference?: string;
    updatedAt: string | null;
  }>;
}

export interface OrderProviderCertificationHandoff {
  schemaVersion: 'backy.commerce-provider-certification-handoff.v1';
  status: 'external-live-provider-gate';
  localMockGate: 'ci:commerce-provider-smoke';
  liveCertificationGate: 'ci:commerce-provider-certification';
  requiredFor: 'live-commerce-provider-launch';
  selectedSiteId?: string;
  source?: string;
  operatorGate?: string;
  analyticsSchemaVersion?: 'backy.order-analytics.v1';
  operatorCommandTemplate?: {
    command: string;
    envTemplate?: string;
    envTemplateSchemaVersion?: string;
    providerChoices?: Record<string, string[]>;
    requiredInputs: string[];
    targetInputs?: string[];
    secretHandling?: string;
  };
  operatorEnvTemplate?: {
    schemaVersion: string;
    format: string;
    fileName: string;
    body: string;
    secretHandling: string;
  };
  runtime?: {
    paymentConfigured: boolean;
    taxConfigured: boolean;
    shippingConfigured: boolean;
    discountConfigured: boolean;
    catalogSyncConfigured: boolean;
    subscriptionConfigured: boolean;
    webhookSecretConfigured: boolean;
    configuredFamilies: string[];
    missingFamilies: string[];
    secretHandling: string;
  };
  endpointEvidence?: Record<string, string>;
  providerAnalytics?: OrderAnalytics['providerOperations'];
  certificationEvidence?: {
    schemaVersion: 'backy.order-provider-certification-evidence.v1';
    status: 'ready' | 'attention';
    requiredGate: string;
    coverage: {
      covered: number;
      total: number;
      missing: string[];
    };
    scenarios: Array<{
      key: string;
      label: string;
      expectedEvidence: readonly string[];
      nextAction: string;
      evidenceCount: number;
      status: 'covered' | 'missing';
    }>;
    secretHandling: string;
  };
  operatorEvidencePacket?: ProviderCertificationEvidencePacket;
  groups?: Array<{
    family: string;
    providers: string[];
    gate: 'ci:commerce-provider-certification' | 'ci:commerce-provider-smoke';
    requiredInputs: string[];
    evidence: string;
  }>;
  secretHandling: string;
}

export async function getOrderAnalytics(siteId: string): Promise<OrderAnalytics> {
  const response = await adminFetch(`${getAdminApiBase()}/sites/${siteId}/commerce/orders/analytics`);
  const payload = await readJson<ApiOrderAnalyticsResponse>(response);
  const analytics = payload.data?.analytics;

  if (!response.ok || !payload.success || !analytics) {
    throw new Error(payload.error?.message || 'Unable to load order analytics');
  }

  return analytics;
}

export async function reconcileCommerceOrders(
  siteId: string,
  limit = 100,
  options: { dryRun?: boolean; runMode?: 'manual' | 'scheduled' } = {},
): Promise<CommerceReconciliationResult> {
  const query = new URLSearchParams();
  query.set('limit', String(limit));
  const response = await adminFetch(`${getAdminApiBase()}/sites/${siteId}/commerce/reconcile?${query.toString()}`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
    },
    body: JSON.stringify({
      ...(options.dryRun !== undefined ? { dryRun: options.dryRun } : {}),
      ...(options.runMode ? { runMode: options.runMode } : {}),
    }),
  });
  const payload = await response.json();
  if (!response.ok || payload.success === false) {
    throw new Error(payload.error?.message || 'Unable to reconcile commerce orders');
  }

  return payload.data as CommerceReconciliationResult;
}

export async function getCommerceReconciliationReadiness(): Promise<CommerceCronReadiness> {
  const response = await adminFetch(`${getAdminApiBase()}/commerce/reconcile/readiness`);
  const payload = await readJson<ApiCommerceReconciliationReadinessResponse>(response);
  const cronReadiness = payload.data?.cronReadiness;

  if (!response.ok || !payload.success || !cronReadiness) {
    throw new Error(payload.error?.message || 'Unable to load commerce reconciliation readiness');
  }

  return cronReadiness;
}

export async function bulkUpdateCollectionRecords(
  siteId: string,
  collectionId: string,
  input: {
    action: 'delete' | 'updateStatus';
    recordIds: string[];
    status?: CollectionRecord['status'];
  },
): Promise<BulkCollectionRecordResult> {
  const response = await adminFetch(`${getAdminApiBase()}/sites/${siteId}/collections/${collectionId}/records/bulk`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
    },
    body: JSON.stringify(input),
  });
  const payload = await readJson<ApiBulkCollectionRecordsResponse>(response);

  if (!response.ok || !payload.success || !payload.data) {
    throw adminContentApiError(payload, 'Unable to update collection records');
  }

  return {
    action: payload.data.action,
    deleted: payload.data.deleted,
    updated: payload.data.updated,
    skipped: payload.data.skipped,
    records: payload.data.records.map(toCollectionRecord),
    outcome: payload.data.outcome,
    appliedRecordIds: payload.data.appliedRecordIds,
    skippedRecordIds: payload.data.skippedRecordIds,
    failedTargets: payload.data.failedTargets,
    notAttemptedRecordIds: payload.data.notAttemptedRecordIds,
    completionWarnings: payload.data.completionWarnings,
    reloadRequired: payload.data.reloadRequired,
    concurrencyBoundary: payload.data.concurrencyBoundary,
  };
}

export async function deleteCollectionRecord(
  siteId: string,
  collectionId: string,
  recordId: string,
): Promise<void> {
  const response = await adminFetch(`${getAdminApiBase()}/sites/${siteId}/collections/${collectionId}/records/${recordId}`, {
    method: 'DELETE',
  });
  const payload = await readJson<ApiDeleteResponse>(response);

  if (!response.ok || !payload.success || !payload.data?.deleted) {
    throw new Error(payload.error?.message || 'Unable to delete collection record');
  }
}

export async function listReusableSections(
  siteId: string,
  filters: ReusableSectionListFilters = {},
): Promise<ReusableSection[]> {
  const query = new URLSearchParams();
  query.set('status', filters.status || 'active');
  if (filters.category) query.set('category', filters.category);
  if (filters.tag) query.set('tag', filters.tag);
  if (filters.search) query.set('search', filters.search);

  const sections = await loadReusableSectionLibrary<ApiReusableSection>(`${getAdminApiBase()}/sites/${encodeURIComponent(siteId)}/reusable-sections`, siteId, query, adminFetch);
  return sections.map(toReusableSection);
}

export async function getInteractiveComponentRegistry(
  siteId: string,
  signal: AbortSignal = new AbortController().signal,
): Promise<InteractiveComponentRegistry> {
  return await loadInteractiveRegistryPages(`${getAdminApiBase()}/sites/${encodeURIComponent(siteId)}/interactive-components/discovery`,
    siteId, signal, adminFetch, 'include') as unknown as InteractiveComponentRegistry;
}

export async function createReusableSection(
  siteId: string,
  input: ReusableSectionInput,
): Promise<ReusableSection> {
  const response = await adminFetch(`${getAdminApiBase()}/sites/${siteId}/reusable-sections`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
    },
    body: JSON.stringify(input),
  });
  const payload = await readJson<ApiReusableSectionResponse>(response);

  if (!response.ok || !payload.success || !payload.data) {
    throw new Error(payload.error?.message || 'Unable to save reusable section');
  }

  return toReusableSection(payload.data.section);
}

export async function updateReusableSection(
  siteId: string,
  sectionId: string,
  input: Partial<ReusableSectionInput>,
): Promise<ReusableSection> {
  const response = await adminFetch(`${getAdminApiBase()}/sites/${siteId}/reusable-sections/${sectionId}`, {
    method: 'PATCH',
    headers: {
      'content-type': 'application/json',
    },
    body: JSON.stringify(input),
  });
  const payload = await readJson<ApiReusableSectionResponse>(response);

  if (!response.ok || !payload.success || !payload.data) {
    throw new Error(payload.error?.message || 'Unable to update reusable section');
  }

  return toReusableSection(payload.data.section);
}

export async function deleteReusableSection(siteId: string, sectionId: string): Promise<void> {
  const response = await adminFetch(`${getAdminApiBase()}/sites/${siteId}/reusable-sections/${sectionId}`, {
    method: 'DELETE',
  });
  const payload = await readJson<ApiDeleteResponse>(response);

  if (!response.ok || !payload.success || !payload.data?.deleted) {
    throw new Error(payload.error?.message || 'Unable to delete reusable section');
  }
}

export async function exportReusableSections(
  siteId: string,
  filters: ReusableSectionsExportFilters = {},
): Promise<ReusableSectionsExport> {
  const query = new URLSearchParams();
  query.set('status', filters.status || 'all');
  if (filters.category) query.set('category', filters.category);
  if (filters.tag) query.set('tag', filters.tag);
  if (filters.search) query.set('search', filters.search);
  if (filters.sectionIds?.length) query.set('sectionIds', filters.sectionIds.join(','));

  const response = await adminFetch(`${getAdminApiBase()}/sites/${siteId}/reusable-sections/export?${query.toString()}`);
  const payload = await readJson<ApiExportReusableSectionsResponse>(response);

  if (!response.ok || !payload.success || !payload.data) {
    throw new AdminContentApiError(
      payload.error?.message || 'Unable to export reusable sections',
      payload.error?.details,
      payload.error?.code,
    );
  }

  return {
    export: payload.data.export,
    sections: payload.data.sections,
  };
}

export async function importReusableSections(
  siteId: string,
  input: ReusableSectionsImportInput,
): Promise<ReusableSectionsImportResult> {
  const query = new URLSearchParams();
  if (input.upsert) query.set('upsert', 'true');

  const response = await adminFetch(`${getAdminApiBase()}/sites/${siteId}/reusable-sections/import?${query.toString()}`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
    },
    body: JSON.stringify({
      sections: input.sections,
      importedBy: input.importedBy,
    }),
  });
  const payload = await readJson<ApiImportReusableSectionsResponse>(response);

  if (!response.ok || !payload.success || !payload.data) {
    throw new AdminContentApiError(
      payload.error?.message || 'Unable to import reusable sections',
      payload.error?.details,
      payload.error?.code,
    );
  }

  return {
    import: payload.data.import,
    sections: payload.data.sections.map(toReusableSection),
    cacheInvalidation: payload.data.cacheInvalidation,
  };
}

export async function listReusableSectionVersions(
  siteId: string,
  sectionId: string,
): Promise<ReusableSectionVersions> {
  const response = await adminFetch(`${getAdminApiBase()}/sites/${siteId}/reusable-sections/${sectionId}/versions`);
  const payload = await readJson<ApiReusableSectionVersionsResponse>(response);

  if (!response.ok || !payload.success || !payload.data) {
    throw new AdminContentApiError(
      payload.error?.message || 'Unable to load reusable section versions',
      payload.error?.details,
      payload.error?.code,
    );
  }

  return payload.data;
}

export async function restoreReusableSectionVersion(
  siteId: string,
  sectionId: string,
  version: number,
  input: ReusableSectionVersionRestoreInput = {},
): Promise<ReusableSectionVersionRestoreResult> {
  const response = await adminFetch(`${getAdminApiBase()}/sites/${siteId}/reusable-sections/${sectionId}/versions/${version}/restore`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
    },
    body: JSON.stringify(input),
  });
  const payload = await readJson<ApiReusableSectionRestoreResponse>(response);

  if (!response.ok || !payload.success || !payload.data) {
    throw new AdminContentApiError(
      payload.error?.message || 'Unable to restore reusable section version',
      payload.error?.details,
      payload.error?.code,
    );
  }

  return {
    restored: payload.data.restored,
    restoredFromVersion: payload.data.restoredFromVersion,
    version: payload.data.version,
    section: toReusableSection(payload.data.section),
    cacheInvalidation: payload.data.cacheInvalidation,
  };
}

export async function getReusableSectionInstances(
  siteId: string,
  sectionId: string,
  filters: ReusableSectionInstancesFilters = {},
): Promise<ReusableSectionInstancesReport> {
  const query = new URLSearchParams();
  if (filters.targetType && filters.targetType !== 'all') query.set('targetType', filters.targetType);
  if (filters.targetId) query.set('targetId', filters.targetId);

  const response = await adminFetch(`${getAdminApiBase()}/sites/${siteId}/reusable-sections/${sectionId}/instances?${query.toString()}`);
  const payload = await readJson<ApiReusableSectionInstancesResponse>(response);

  if (!response.ok || !payload.success || !payload.data) {
    throw new AdminContentApiError(
      payload.error?.message || 'Unable to load reusable section instances',
      payload.error?.details,
      payload.error?.code,
    );
  }

  return payload.data;
}

export async function refreshReusableSectionInstances(
  siteId: string,
  sectionId: string,
  input: ReusableSectionInstancesRefreshInput = {},
): Promise<ReusableSectionInstancesRefreshResult> {
  const response = await adminFetch(`${getAdminApiBase()}/sites/${siteId}/reusable-sections/${sectionId}/instances`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
    },
    body: JSON.stringify(input),
  });
  const payload = await readJson<ApiReusableSectionInstancesRefreshResponse>(response);

  if (!response.ok || !payload.success || !payload.data) {
    throw new AdminContentApiError(
      payload.error?.message || 'Unable to refresh reusable section instances',
      payload.error?.details,
      payload.error?.code,
    );
  }

  return payload.data;
}

export async function getReusableSectionMetadata(
  siteId: string,
  sectionId: string,
): Promise<ReusableSectionMetadata> {
  const response = await adminFetch(`${getAdminApiBase()}/sites/${siteId}/reusable-sections/${sectionId}/metadata`);
  const payload = await readJson<ApiReusableSectionMetadataResponse>(response);

  if (!response.ok || !payload.success || !payload.data) {
    throw new AdminContentApiError(
      payload.error?.message || 'Unable to load reusable section metadata',
      payload.error?.details,
      payload.error?.code,
    );
  }

  return payload.data;
}

export async function updateReusableSectionMetadata(
  siteId: string,
  sectionId: string,
  input: ReusableSectionMetadataPatchInput,
): Promise<ReusableSectionMetadataUpdateResult> {
  const response = await adminFetch(`${getAdminApiBase()}/sites/${siteId}/reusable-sections/${sectionId}/metadata`, {
    method: 'PATCH',
    headers: {
      'content-type': 'application/json',
    },
    body: JSON.stringify(input),
  });
  const payload = await readJson<ApiReusableSectionMetadataUpdateResponse>(response);

  if (!response.ok || !payload.success || !payload.data) {
    throw new AdminContentApiError(
      payload.error?.message || 'Unable to update reusable section metadata',
      payload.error?.details,
      payload.error?.code,
    );
  }

  return {
    sectionId: payload.data.section.id,
    section: toReusableSection(payload.data.section),
    metadata: payload.data.metadata,
    library: payload.data.library,
    version: payload.data.version,
    cacheInvalidation: payload.data.cacheInvalidation,
  };
}
