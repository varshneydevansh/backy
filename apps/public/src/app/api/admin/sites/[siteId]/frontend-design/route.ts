import { persistFrontendDesignWithHistory, templateRevisionFingerprint } from '@/lib/templateHistory';
/**
 * Admin frontend design contract endpoint.
 *
 * GET   /api/admin/sites/[siteId]/frontend-design
 * PATCH /api/admin/sites/[siteId]/frontend-design
 * POST  /api/admin/sites/[siteId]/frontend-design with { action: "capture-site-defaults" }
 *       or { action: "capture-content-template", resourceType, resourceId }
 *       or { action: "import-frontend-contract", frontendDesign|contract|manifest, components? }
 */

import { NextRequest, NextResponse } from "next/server";
import { normalizeFrontendRuntimeDeclaration, type FormDefinition, type Site, type SiteSettings } from "@backy-cms/core";
import { requireAdminAccess } from "@/lib/adminAccess";
import { recordAdminAudit } from "@/lib/adminAudit";
import {
  createInteractiveComponent,
  getAdminBlogPostById,
  getAdminPageById,
  getCollectionByIdOrSlug,
  getCollectionRecordByIdOrSlug,
  getFormById,
  getInteractiveComponent,
  getPageSummary,
  getReusableSectionByIdOrSlug,
  getSiteByIdOrSlug,
  updateInteractiveComponent,
} from "@/lib/backyStore";
import {
  extractFrontendContractComponents,
  planFrontendComponentAdoption,
  validateFrontendComponentContractImport,
  type ExistingInteractiveComponentContractLike,
  type FrontendComponentAdoptionItem,
  type FrontendComponentContractIssue,
  type NormalizedFrontendContractComponent,
} from "@/lib/frontendComponentContractImport";
import {
  recordSiteCacheInvalidation,
  type PublicCacheInvalidation,
} from "@/lib/cacheInvalidation";
import { deliverSiteWebhooks } from "@/lib/siteWebhookDelivery";
import {
  buildFrontendDesignContractFromContentTemplate,
  buildSiteDefaultFrontendDesignContract,
  emptyFrontendDesignContract,
  normalizeFrontendDesignContract,
} from "@/lib/frontendDesignContract";
import {
  getRequiredDatabaseRepositories,
  shouldUseDemoStoreFallback,
} from "@/lib/repositoryRuntime";
import { buildTemplateRegistry } from "@/lib/templateRegistry";

export const runtime = "nodejs";

interface RouteParams {
  params: Promise<{
    siteId: string;
  }>;
}

const makeRequestId = () =>
  `req_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;

const errorResponse = (
  status: number,
  code: string,
  message: string,
  requestId: string,
) =>
  NextResponse.json(
    {
      success: false,
      requestId,
      error: { code, message },
    },
    { status },
  );

const parseJsonBody = async (
  request: NextRequest,
): Promise<Record<string, unknown>> => {
  try {
    const body = await request.json();
    return body && typeof body === "object" && !Array.isArray(body)
      ? (body as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
};

const toPageTemplates = (
  pages: Array<{ id: string; title: string; slug: string }>,
) =>
  pages.slice(0, 12).map((page) => ({
    id: page.id,
    title: page.title,
    slug: page.slug,
    type: "page" as const,
  }));

type TemplateCaptureResourceType =
  | "page"
  | "blogPost"
  | "form"
  | "product"
  | "collection"
  | "section";
type FrontendDesignPostAction =
  | "capture-site-defaults"
  | "capture-content-template"
  | "import-frontend-contract";
type FrontendDesignContract = NonNullable<SiteSettings["frontendDesign"]>;

type TemplateCaptureResource = {
  id: string;
  type: TemplateCaptureResourceType;
  title: string;
  slug: string;
  description?: string | null;
  content: unknown;
  meta?: Record<string, unknown>;
};

type CollectionFieldLike = {
  key: string;
  label: string;
  type: string;
  required?: boolean;
  options?: string[];
  validation?: unknown;
  referenceCollectionId?: string | null;
};

type CollectionLike = {
  id: string;
  name: string;
  slug: string;
  routePattern?: string | null;
  listRoutePattern?: string | null;
  description?: string | null;
  status: string;
  fields?: CollectionFieldLike[];
  permissions?: {
    publicRead?: boolean;
    publicCreate?: boolean;
    publicUpdate?: boolean;
    publicDelete?: boolean;
  };
  metadata?: Record<string, unknown>;
};

type CollectionRecordLike = {
  id: string;
  slug: string;
  status: string;
  values: Record<string, unknown>;
};

const templateResourceType = (
  value: unknown,
): TemplateCaptureResourceType | null => {
  if (value === "page" || value === "pages") return "page";
  if (value === "blogPost" || value === "post" || value === "blog")
    return "blogPost";
  if (value === "form" || value === "forms") return "form";
  if (value === "product" || value === "products") return "product";
  if (value === "collection" || value === "collections") return "collection";
  if (
    value === "section" ||
    value === "reusableSection" ||
    value === "reusable-section"
  )
    return "section";
  return null;
};

const recordArray = (
  value: unknown,
): Array<Record<string, unknown>> | undefined =>
  Array.isArray(value)
    ? value.filter(
        (item): item is Record<string, unknown> =>
          typeof item === "object" && item !== null && !Array.isArray(item),
      )
    : undefined;

const recordValue = (value: unknown): Record<string, unknown> | undefined =>
  typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;

const formTemplateContent = (
  form: FormDefinition,
): Record<string, unknown> => ({
  id: form.id,
  name: form.name,
  title: form.title || form.name,
  description: form.description || undefined,
  audience: form.audience,
  isActive: form.isActive,
  fields: form.fields || [],
  notificationEmail: form.notificationEmail || undefined,
  notificationWebhook: form.notificationWebhook || undefined,
  successRedirectUrl: form.successRedirectUrl || undefined,
  successMessage: form.successMessage || undefined,
  enableHoneypot: form.enableHoneypot,
  enableCaptcha: form.enableCaptcha,
  moderationMode: form.moderationMode || "manual",
  contactShare: form.contactShare,
  collectionTarget: form.collectionTarget,
  settings: form.settings || {},
});

const formBindingHints = (
  form: FormDefinition,
): Array<Record<string, unknown>> =>
  (form.fields || []).map((field) => ({
    role: "form.field",
    binding: `form.fields.${field.key}`,
    fields: ["key", "label", "type", "required", "validation"],
  }));

const formEditableMap = (
  form: FormDefinition,
): Array<Record<string, unknown>> => [
  {
    role: "form.title",
    binding: "form.title",
    fields: ["title", "description"],
  },
  ...(form.fields || []).map((field) => ({
    role: "form.field",
    binding: `form.fields.${field.key}`,
    fields: [
      "label",
      "placeholder",
      "helpText",
      "defaultValue",
      "options",
      "validation",
      "required",
    ],
  })),
];

const sectionEditableMap = (): Array<Record<string, unknown>> => [
  {
    role: "section.metadata",
    binding: "section.metadata",
    fields: ["name", "description", "category", "tags"],
  },
];

const collectionTemplateContent = (
  collection: CollectionLike,
): Record<string, unknown> => ({
  id: collection.id,
  name: collection.name,
  slug: collection.slug,
  description: collection.description || undefined,
  routePattern: collection.routePattern || undefined,
  listRoutePattern: collection.listRoutePattern || undefined,
  status: collection.status,
  fields: collection.fields || [],
  permissions: collection.permissions,
  metadata: collection.metadata || {},
});

const collectionBindingHints = (
  collection: CollectionLike,
): Array<Record<string, unknown>> =>
  (collection.fields || []).map((field) => ({
    role: "collection.field",
    binding: `collection.fields.${field.key}`,
    fields: ["key", "label", "type", "required", "options", "validation"],
  }));

const collectionEditableMap = (
  collection: CollectionLike,
): Array<Record<string, unknown>> => [
  {
    role: "collection.schema",
    binding: "collection.schema",
    fields: ["name", "description", "routePattern", "listRoutePattern"],
  },
  ...(collection.fields || []).map((field) => ({
    role: "collection.field",
    binding: `collection.fields.${field.key}`,
    fields: [
      "label",
      "type",
      "required",
      "options",
      "validation",
      "referenceCollectionId",
    ],
  })),
];

const recordTitle = (record: CollectionRecordLike): string => {
  const title =
    record.values.title || record.values.name || record.values.seoTitle;
  return typeof title === "string" && title.trim() ? title.trim() : record.slug;
};

const recordDescription = (record: CollectionRecordLike): string | null => {
  const description =
    record.values.description || record.values.summary || record.values.excerpt;
  return typeof description === "string" && description.trim()
    ? description.trim()
    : null;
};

const collectionRecordTemplateContent = (
  collection: CollectionLike,
  record: CollectionRecordLike,
): Record<string, unknown> => ({
  id: record.id,
  collectionId: collection.id,
  collectionSlug: collection.slug,
  slug: record.slug,
  status: record.status,
  values: record.values,
  fields: collection.fields || [],
});

const recordBindingHints = (
  collection: CollectionLike,
): Array<Record<string, unknown>> =>
  (collection.fields || []).map((field) => ({
    role:
      collection.slug === "products"
        ? "product.field"
        : "collection.record.field",
    binding: `${collection.slug === "products" ? "product" : "record"}.${field.key}`,
    fields: [field.key],
  }));

const recordEditableMap = (
  collection: CollectionLike,
): Array<Record<string, unknown>> =>
  (collection.fields || []).map((field) => ({
    role:
      collection.slug === "products"
        ? "product.field"
        : "collection.record.field",
    binding: `${collection.slug === "products" ? "product" : "record"}.${field.key}`,
    fields: [field.key],
  }));

const stringBodyValue = (
  body: Record<string, unknown>,
  key: string,
): string | undefined =>
  typeof body[key] === "string" && body[key].trim()
    ? body[key].trim()
    : undefined;

const frontendDesignAction = (
  value: unknown,
): FrontendDesignPostAction | null => {
  if (
    value === "capture-site-defaults" ||
    value === "capture-content-template" ||
    value === "import-frontend-contract"
  ) {
    return value;
  }
  if (
    value === "import" ||
    value === "connect-frontend" ||
    value === "connect-custom-frontend"
  ) {
    return "import-frontend-contract";
  }
  return null;
};

const frontendDesignImportPayload = (
  body: Record<string, unknown>,
): { input: Record<string, unknown>; source: string } | null => {
  const direct = recordValue(body.frontendDesign);
  if (direct) return { input: direct, source: "frontendDesign" };

  const contract = recordValue(body.contract);
  if (contract) return { input: contract, source: "contract" };

  const design = recordValue(body.design);
  if (design) return { input: design, source: "design" };

  const manifest = recordValue(body.manifest) || body;
  const manifestData = recordValue(manifest.data);
  const manifestSite =
    recordValue(manifestData?.site) || recordValue(manifest.site);
  const manifestFrontendDesign = recordValue(manifestSite?.frontendDesign);
  if (manifestFrontendDesign)
    return {
      input: manifestFrontendDesign,
      source: "manifest.site.frontendDesign",
    };

  return null;
};

const repositoryTemplateResource = async (
  repositories: Awaited<ReturnType<typeof getRequiredDatabaseRepositories>>,
  siteId: string,
  resourceType: TemplateCaptureResourceType,
  resourceId: string,
  options: { collectionId?: string } = {},
): Promise<{
  resource: TemplateCaptureResource;
  routePattern?: string;
  bindingHints?: Array<Record<string, unknown>>;
  editableMap?: Array<Record<string, unknown>>;
} | null> => {
  if (resourceType === "page") {
    const page = await repositories.pages.getById(siteId, resourceId);
    return page
      ? {
          resource: {
            id: page.id,
            type: "page",
            title: page.title,
            slug: page.slug,
            description: page.description,
            content: page.content,
            meta: page.meta as Record<string, unknown> | undefined,
          },
        }
      : null;
  }

  if (resourceType === "blogPost") {
    const post = await repositories.posts.getById(siteId, resourceId);
    return post
      ? {
          resource: {
            id: post.id,
            type: "blogPost",
            title: post.title,
            slug: post.slug,
            description: post.excerpt,
            content: post.content,
            meta: post.meta as Record<string, unknown> | undefined,
          },
        }
      : null;
  }

  if (resourceType === "form") {
    const form = await repositories.forms.getById(siteId, resourceId);
    return form
      ? {
          resource: {
            id: form.id,
            type: "form",
            title: form.title || form.name,
            slug: form.id,
            description: form.description,
            content: formTemplateContent(form),
            meta: form.settings,
          },
          bindingHints: formBindingHints(form),
          editableMap: formEditableMap(form),
        }
      : null;
  }

  if (resourceType === "collection") {
    const collection =
      (await repositories.collections.getById(siteId, resourceId)) ||
      (await repositories.collections.getBySlug(siteId, resourceId));
    return collection
      ? {
          resource: {
            id: collection.id,
            type: "collection",
            title: collection.name,
            slug: collection.slug,
            description: collection.description,
            content: collectionTemplateContent(collection),
            meta: collection.metadata,
          },
          routePattern:
            collection.routePattern || collection.listRoutePattern || undefined,
          bindingHints: collectionBindingHints(collection),
          editableMap: collectionEditableMap(collection),
        }
      : null;
  }

  if (resourceType === "product") {
    const collection = options.collectionId
      ? (await repositories.collections.getById(
          siteId,
          options.collectionId,
        )) ||
        (await repositories.collections.getBySlug(siteId, options.collectionId))
      : await repositories.collections.getBySlug(siteId, "products");
    if (!collection) return null;

    const record =
      (await repositories.collections.getRecordById(
        siteId,
        collection.id,
        resourceId,
      )) ||
      (await repositories.collections.getRecordBySlug(
        siteId,
        collection.id,
        resourceId,
      ));
    return record
      ? {
          resource: {
            id: record.id,
            type: collection.slug === "products" ? "product" : "collection",
            title: recordTitle(record),
            slug: record.slug,
            description: recordDescription(record),
            content: collectionRecordTemplateContent(collection, record),
            meta: record.values,
          },
          routePattern:
            collection.slug === "products"
              ? `/products/${record.slug}`
              : collection.routePattern?.replace(":recordSlug", record.slug),
          bindingHints: recordBindingHints(collection),
          editableMap: recordEditableMap(collection),
        }
      : null;
  }

  const section =
    (await repositories.reusableSections.getById(siteId, resourceId)) ||
    (await repositories.reusableSections.getBySlug(siteId, resourceId));
  return section
    ? {
        resource: {
          id: section.id,
          type: "section",
          title: section.name,
          slug: section.slug,
          description: section.description,
          content: section.content,
          meta: section.metadata,
        },
        editableMap: sectionEditableMap(),
      }
    : null;
};

const demoTemplateResource = (
  siteId: string,
  resourceType: TemplateCaptureResourceType,
  resourceId: string,
  options: { collectionId?: string } = {},
): {
  resource: TemplateCaptureResource;
  routePattern?: string;
  bindingHints?: Array<Record<string, unknown>>;
  editableMap?: Array<Record<string, unknown>>;
} | null => {
  if (resourceType === "page") {
    const page = getAdminPageById(siteId, resourceId);
    return page
      ? {
          resource: {
            id: page.id,
            type: "page",
            title: page.title,
            slug: page.slug,
            description: page.description,
            content: page.content,
            meta: page.meta as Record<string, unknown> | undefined,
          },
        }
      : null;
  }

  if (resourceType === "blogPost") {
    const post = getAdminBlogPostById(siteId, resourceId);
    return post
      ? {
          resource: {
            id: post.id,
            type: "blogPost",
            title: post.title,
            slug: post.slug,
            description: post.excerpt,
            content: post.content,
            meta: post.meta as Record<string, unknown> | undefined,
          },
        }
      : null;
  }

  if (resourceType === "form") {
    const form = getFormById(siteId, resourceId);
    return form
      ? {
          resource: {
            id: form.id,
            type: "form",
            title: form.title || form.name,
            slug: form.id,
            description: form.description,
            content: formTemplateContent(form),
            meta: form.settings,
          },
          bindingHints: formBindingHints(form),
          editableMap: formEditableMap(form),
        }
      : null;
  }

  if (resourceType === "collection") {
    const collection = getCollectionByIdOrSlug(siteId, resourceId, {
      includeUnpublished: true,
    });
    return collection
      ? {
          resource: {
            id: collection.id,
            type: "collection",
            title: collection.name,
            slug: collection.slug,
            description: collection.description,
            content: collectionTemplateContent(collection),
            meta: collection.metadata,
          },
          routePattern:
            collection.routePattern || collection.listRoutePattern || undefined,
          bindingHints: collectionBindingHints(collection),
          editableMap: collectionEditableMap(collection),
        }
      : null;
  }

  if (resourceType === "product") {
    const collection = getCollectionByIdOrSlug(
      siteId,
      options.collectionId || "products",
      { includeUnpublished: true },
    );
    if (!collection) return null;

    const record = getCollectionRecordByIdOrSlug(
      siteId,
      collection.id,
      resourceId,
      { includeUnpublished: true },
    );
    return record
      ? {
          resource: {
            id: record.id,
            type: collection.slug === "products" ? "product" : "collection",
            title: recordTitle(record),
            slug: record.slug,
            description: recordDescription(record),
            content: collectionRecordTemplateContent(collection, record),
            meta: record.values,
          },
          routePattern:
            collection.slug === "products"
              ? `/products/${record.slug}`
              : collection.routePattern?.replace(":recordSlug", record.slug),
          bindingHints: recordBindingHints(collection),
          editableMap: recordEditableMap(collection),
        }
      : null;
  }

  const section = getReusableSectionByIdOrSlug(siteId, resourceId);
  return section
    ? {
        resource: {
          id: section.id,
          type: "section",
          title: section.name,
          slug: section.slug,
          description: section.description,
          content: section.content,
          meta: section.metadata,
        },
        editableMap: sectionEditableMap(),
      }
    : null;
};

type ImportedComponentsSummary = {
  count: number;
  created: number;
  updated: number;
  unchanged: number;
  adopted: string[];
  componentKeys: string[];
};

const parseAdoptFingerprints = (value: unknown): Record<string, string> => {
  const record = recordValue(value);
  if (!record) return {};
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(record)) {
    if (typeof v === "string" && v.trim()) {
      out[k] = v.trim();
    }
  }
  return out;
};

const responseForSite = (
  requestId: string,
  site: Pick<
    Site,
    "id" | "slug" | "name" | "customDomain" | "theme" | "settings"
  >,
  options: {
    cacheInvalidation?: PublicCacheInvalidation | null;
    importedComponents?: ImportedComponentsSummary | null;
  } = {},
) => {
  const frontendDesign =
    site.settings?.frontendDesign || emptyFrontendDesignContract();
  const templateRegistry = buildTemplateRegistry(site.id, frontendDesign);

  return NextResponse.json({
    success: true,
    requestId,
    data: {
      site: {
        id: site.id,
        slug: site.slug,
        name: site.name,
        customDomain: site.customDomain,
      },
      frontendDesign,
      endpoints: {
        admin: `/api/admin/sites/${site.id}/frontend-design`,
        templates: `/api/admin/sites/${site.id}/templates`,
        publicManifest: `/api/sites/${site.id}/manifest`,
      },
      templateRegistry: {
        schemaVersion: templateRegistry.schemaVersion,
        status: templateRegistry.status,
        templateCount: templateRegistry.totalTemplateCount,
        supportedTypes: templateRegistry.supportedTypes,
        cloneField: templateRegistry.cloneField,
        cloneTargets: templateRegistry.cloneTargets,
        versionSummary: templateRegistry.versionSummary,
        actionPlan: templateRegistry.actionPlan,
      },
      nextSteps: [
        "PATCH a custom frontend design contract after scanning your frontend components.",
        "Use capture-site-defaults to snapshot current Backy navigation, theme tokens, and page templates.",
        "Use the templates endpoint to list clone-ready page, blog, form, product, collection, and section templates.",
        "New page, blog, form, product, and section generation can use this contract as its site design source.",
      ],
      ...(options.importedComponents
        ? { importedComponents: options.importedComponents }
        : {}),
      ...(options.cacheInvalidation
        ? { cacheInvalidation: options.cacheInvalidation }
        : {}),
    },
  });
};

const persistRepositoryFrontendDesign = async (
  site: Site,
  _settings: SiteSettings,
  frontendDesign: FrontendDesignContract,
  context: { source: string; actorId?: string | null; requestId?: string },
) => persistFrontendDesignWithHistory(site, frontendDesign, context);

const frontendDesignWebhookMetadata = (
  action: string,
  frontendDesign: FrontendDesignContract,
  metadata: Record<string, unknown> = {},
) => ({
  action,
  changedKeys: ["frontendDesign"],
  source: "admin-site-frontend-design-api",
  status: frontendDesign.status,
  sourceType: frontendDesign.source.type,
  sourceLabel: frontendDesign.source.label || null,
  templateCount: frontendDesign.templates.length,
  editableBindingCount: frontendDesign.editableMap.length,
  ...metadata,
});

const deliverFrontendDesignSiteWebhook = async (params: {
  repositories?: Awaited<
    ReturnType<typeof getRequiredDatabaseRepositories>
  > | null;
  site: Site;
  before: FrontendDesignContract;
  after: FrontendDesignContract;
  action: string;
  requestId: string;
  actor?: string | null;
  metadata?: Record<string, unknown>;
}) =>
  deliverSiteWebhooks({
    repositories: params.repositories,
    site: params.site,
    kind: "site-updated",
    requestId: params.requestId,
    actor: params.actor,
    reason: params.action,
    data: {
      before: params.before,
      after: params.after,
    },
    metadata: frontendDesignWebhookMetadata(
      params.action,
      params.after,
      params.metadata,
    ),
  });

export async function GET(request: NextRequest, { params }: RouteParams) {
  const requestId = request.headers.get("x-request-id") || makeRequestId();
  const access = await requireAdminAccess(request, requestId, {
    permission: "sites.view",
  });
  if (access instanceof NextResponse) return access;

  try {
    const { siteId } = await params;

    if (!shouldUseDemoStoreFallback()) {
      const repositories = await getRequiredDatabaseRepositories();
      const site =
        (await repositories.sites.getById(siteId)) ||
        (await repositories.sites.getBySlug(siteId));

      if (!site) {
        return errorResponse(
          404,
          "SITE_NOT_FOUND",
          "Site not found",
          requestId,
        );
      }

      return responseForSite(requestId, site);
    }

    const site = getSiteByIdOrSlug(siteId);

    if (!site) {
      return errorResponse(404, "SITE_NOT_FOUND", "Site not found", requestId);
    }

    return responseForSite(requestId, site as unknown as Site);
  } catch (error) {
    if (error && typeof error === "object" && "code" in error && error.code === "TEMPLATE_HISTORY_CONFLICT") return errorResponse(409, "TEMPLATE_HISTORY_CONFLICT", error instanceof Error ? error.message : "The site design changed. Reload before saving.", requestId);
    console.error("Admin frontend design API error:", error);
    return errorResponse(
      500,
      "INTERNAL_SERVER_ERROR",
      "Internal server error",
      requestId,
    );
  }
}

export async function PATCH(request: NextRequest, { params }: RouteParams) {
  const requestId = request.headers.get("x-request-id") || makeRequestId();
  const access = await requireAdminAccess(request, requestId, {
    permission: "sites.configure",
  });
  if (access instanceof NextResponse) return access;

  try {
    const { siteId } = await params;
    const body = await parseJsonBody(request);
    const input = body.frontendDesign || body;
    if (input && typeof input === 'object' && !Array.isArray(input) && Object.prototype.hasOwnProperty.call(input, 'runtime')) {
      try { normalizeFrontendRuntimeDeclaration((input as Record<string, unknown>).runtime); }
      catch (cause) { return errorResponse(400, 'INVALID_FRONTEND_RUNTIME', cause instanceof Error ? cause.message : 'Invalid runtime declaration.', requestId); }
    }
    const updatedAt = new Date().toISOString();

    if (!shouldUseDemoStoreFallback()) {
      const repositories = await getRequiredDatabaseRepositories();
      const site =
        (await repositories.sites.getById(siteId)) ||
        (await repositories.sites.getBySlug(siteId));

      if (!site) {
        return errorResponse(
          404,
          "SITE_NOT_FOUND",
          "Site not found",
          requestId,
        );
      }

      const frontendDesign = normalizeFrontendDesignContract(input, {
        fallback: site.settings.frontendDesign,
        updatedAt,
        mergeFallback: true,
      });
      const updated = await persistRepositoryFrontendDesign(
        site,
        site.settings,
        frontendDesign,
        { source: "frontendDesign.update", actorId: access.session?.user.id, requestId },
      );
      const cacheInvalidation = await recordSiteCacheInvalidation(
        repositories,
        {
          siteId: site.id,
          scope: "settings",
          entity: "site",
          entityId: site.id,
          reason: "site-frontend-design-updated",
          requestId,
        },
      );
      await recordAdminAudit({
        repositories,
        siteId: site.id,
        entity: "site",
        entityId: site.id,
        action: "frontendDesign.update",
        before: site.settings.frontendDesign || emptyFrontendDesignContract(),
        after: frontendDesign,
        metadata: {
          status: frontendDesign.status,
          sourceType: frontendDesign.source.type,
          sourceLabel: frontendDesign.source.label || null,
          templateCount: frontendDesign.templates.length,
          editableBindingCount: frontendDesign.editableMap.length,
        },
        requestId,
      });
      await deliverFrontendDesignSiteWebhook({
        repositories,
        site: updated,
        before: site.settings.frontendDesign || emptyFrontendDesignContract(),
        after: frontendDesign,
        action: "frontendDesign.update",
        requestId,
        actor: access.session?.user.id,
      });
      return responseForSite(requestId, updated, { cacheInvalidation });
    }

    const site = getSiteByIdOrSlug(siteId);

    if (!site) {
      return errorResponse(404, "SITE_NOT_FOUND", "Site not found", requestId);
    }

    const frontendDesign = normalizeFrontendDesignContract(input, {
      fallback: site.settings?.frontendDesign,
      updatedAt,
      mergeFallback: true,
    });
    const updated = await persistFrontendDesignWithHistory(site as unknown as Site, frontendDesign, { source: "frontendDesign.update", actorId: access.session?.user.id, requestId });

    if (!updated) {
      return errorResponse(404, "SITE_NOT_FOUND", "Site not found", requestId);
    }
    await recordAdminAudit({
      siteId: site.id,
      entity: "site",
      entityId: site.id,
      action: "frontendDesign.update",
      before: site.settings?.frontendDesign || emptyFrontendDesignContract(),
      after: frontendDesign,
      metadata: {
        status: frontendDesign.status,
        sourceType: frontendDesign.source.type,
        sourceLabel: frontendDesign.source.label || null,
        templateCount: frontendDesign.templates.length,
        editableBindingCount: frontendDesign.editableMap.length,
      },
      requestId,
    });
    await deliverFrontendDesignSiteWebhook({
      site: updated as unknown as Site,
      before: site.settings?.frontendDesign || emptyFrontendDesignContract(),
      after: frontendDesign,
      action: "frontendDesign.update",
      requestId,
      actor: access.session?.user.id,
    });

    return responseForSite(requestId, updated as unknown as Site);
  } catch (error) {
    if (error && typeof error === "object" && "code" in error && error.code === "TEMPLATE_HISTORY_CONFLICT") return errorResponse(409, "TEMPLATE_HISTORY_CONFLICT", error instanceof Error ? error.message : "The site design changed. Reload before saving.", requestId);
    console.error("Admin frontend design update API error:", error);
    return errorResponse(
      500,
      "INTERNAL_SERVER_ERROR",
      "Internal server error",
      requestId,
    );
  }
}

export async function POST(request: NextRequest, { params }: RouteParams) {
  const requestId = request.headers.get("x-request-id") || makeRequestId();
  const access = await requireAdminAccess(request, requestId, {
    permission: "sites.configure",
  });
  if (access instanceof NextResponse) return access;

  try {
    const { siteId } = await params;
    const body = await parseJsonBody(request);
    const action = frontendDesignAction(body.action);

    if (!action) {
      return errorResponse(
        400,
        "VALIDATION_ERROR",
        "Unsupported frontend design action",
        requestId,
      );
    }

    const updatedAt = new Date().toISOString();

    if (!shouldUseDemoStoreFallback()) {
      const repositories = await getRequiredDatabaseRepositories();
      const site =
        (await repositories.sites.getById(siteId)) ||
        (await repositories.sites.getBySlug(siteId));

      if (!site) {
        return errorResponse(
          404,
          "SITE_NOT_FOUND",
          "Site not found",
          requestId,
        );
      }

      if (action === "import-frontend-contract") {
        const imported = frontendDesignImportPayload(body);
        const rawComponents = extractFrontendContractComponents(body, imported?.input);
        if (!imported && !rawComponents) {
          return errorResponse(
            400,
            "VALIDATION_ERROR",
            "frontendDesign, contract, design, manifest.site.frontendDesign, or components is required for frontend contract import",
            requestId,
          );
        }

        const dryRun = body.dryRun === true;
        const adopt = body.adopt === true;
        const adoptFingerprints = parseAdoptFingerprints(body.adoptFingerprints);

        let validatedComponents: NormalizedFrontendContractComponent[] | null = null;
        if (rawComponents !== null) {
          const componentAccess = await requireAdminAccess(request, requestId, {
            permission: "pages.edit",
          });
          if (componentAccess instanceof NextResponse) return componentAccess;

          const validation = validateFrontendComponentContractImport(rawComponents, site.id);
          if (!validation.ok) {
            return NextResponse.json(
              {
                success: false,
                requestId,
                error: {
                  code: "FRONTEND_COMPONENT_CONTRACT_INVALID",
                  message: "Frontend component contract validation failed",
                  issues: validation.issues,
                },
              },
              { status: 422 },
            );
          }
          validatedComponents = validation.components;
        }

        if (imported && Object.prototype.hasOwnProperty.call(imported.input, 'runtime')) {
          try { normalizeFrontendRuntimeDeclaration(imported.input.runtime); }
          catch (cause) { return errorResponse(400, 'INVALID_FRONTEND_RUNTIME', cause instanceof Error ? cause.message : 'Invalid runtime declaration.', requestId); }
        }
        const frontendDesign = imported
          ? normalizeFrontendDesignContract(imported.input, {
              fallback: site.settings.frontendDesign,
              updatedAt,
            })
          : (site.settings.frontendDesign || emptyFrontendDesignContract());

        if (dryRun) {
          const existingByIdentity = new Map<string, ExistingInteractiveComponentContractLike>();
          if (validatedComponents !== null) {
            for (const comp of validatedComponents) {
              const existing = await repositories.interactiveComponents.getByKeyVersion(
                site.id,
                comp.componentKey,
                comp.version,
              );
              if (existing) {
                existingByIdentity.set(`${comp.componentKey}@${comp.version}`, existing);
              }
            }
          }
          const plan = validatedComponents !== null
            ? planFrontendComponentAdoption(existingByIdentity, validatedComponents, {
                adopt,
                adoptFingerprints,
              })
            : null;
          return NextResponse.json({
            success: true,
            requestId,
            data: {
              site: { id: site.id, slug: site.slug, name: site.name, customDomain: site.customDomain },
              dryRun: true,
              adopt,
              summary: plan
                ? {
                    count: validatedComponents!.length,
                    create: plan.toCreate.length,
                    adopt: plan.diff.filter((d) => d.action === "adopt").length,
                    unchanged: plan.unchanged.length,
                  }
                : { count: 0, create: 0, adopt: 0, unchanged: 0 },
              diff: plan?.diff || [],
            },
          });
        }

        let updated: Site = site;
        let importedComponents: ImportedComponentsSummary | null = null;
        const adoptedRecords: Array<{ item: FrontendComponentAdoptionItem; updatedId: string; after: unknown }> = [];

        if (validatedComponents !== null) {
          const actorId = access.session?.user.id ?? null;
          const withLock = repositories.templateRevisions.withCompositionImportLock;
          if (!withLock) {
            return errorResponse(
              500,
              "ATOMIC_IMPORT_UNAVAILABLE",
              "Transactional component import lock is unavailable on this database adapter.",
              requestId,
            );
          }
          const result = await withLock(
            site.id,
            async (txRepos): Promise<
              | { status: 422 | 409; code: string; message: string; conflictIssues: FrontendComponentContractIssue[] }
              | { site: Site; importedComponents: ImportedComponentsSummary }
            > => {
              const existingByIdentity = new Map<string, ExistingInteractiveComponentContractLike>();
              for (const comp of validatedComponents!) {
                const existing = await txRepos.interactiveComponents.getByKeyVersion(
                  site.id,
                  comp.componentKey,
                  comp.version,
                );
                if (existing) {
                  existingByIdentity.set(`${comp.componentKey}@${comp.version}`, existing);
                }
              }

              const plan = planFrontendComponentAdoption(
                existingByIdentity,
                validatedComponents!,
                { adopt, adoptFingerprints },
              );
              if (plan.versionConflicts.length > 0) {
                return {
                  status: 422,
                  code: "FRONTEND_COMPONENT_CONTRACT_INVALID",
                  message: "Frontend component contract validation failed",
                  conflictIssues: plan.versionConflicts,
                };
              }
              if (plan.fingerprintMismatches.length > 0) {
                return {
                  status: 409,
                  code: "FRONTEND_COMPONENT_ADOPT_CONFLICT",
                  message: "Stored component fingerprint mismatch; run --adopt --dry-run again to refresh fingerprints",
                  conflictIssues: plan.fingerprintMismatches,
                };
              }

              const committedSite = imported
                ? await txRepos.templateRevisions.commitDesign({
                    siteId: site.id,
                    expectedDesignFingerprint: templateRevisionFingerprint(
                      site.settings.frontendDesign ?? null,
                    ),
                    frontendDesign,
                    source: "frontendDesign.import",
                    actorId,
                    requestId,
                  })
                : site;

              let created = 0;
              for (const comp of plan.toCreate) {
                await txRepos.interactiveComponents.create({
                  siteId: site.id,
                  componentKey: comp.componentKey,
                  version: comp.version,
                  displayName: comp.displayName,
                  type: comp.type,
                  status: "disabled",
                  reviewStatus: "in_review",
                  renderMode: comp.renderMode,
                  source: comp.source,
                  description: comp.description,
                  allowedDataScopes: comp.allowedDataScopes,
                  requiredFields: comp.requiredFields,
                  controls: comp.controls,
                  fallback: comp.fallback,
                  security: comp.security,
                  integrity: comp.integrity,
                  runtime: comp.runtime,
                  dependencyMetadata: comp.dependencyMetadata,
                  changelog: comp.changelog,
                  createdBy: actorId || "frontend-contract-sync",
                  updatedBy: actorId || "frontend-contract-sync",
                  reviewedBy: null,
                  reviewedAt: null,
                });
                created += 1;
              }

              const adoptedKeys: string[] = [];
              for (const item of plan.toAdopt) {
                const { existing, incoming } = item;
                const updatedComponent = (await txRepos.interactiveComponents.update(
                  site.id,
                  incoming.componentKey,
                  incoming.version,
                  {
                    displayName: incoming.displayName,
                    type: incoming.type,
                    // Preserve stored approval/active status on adoption
                    status: (existing.status as "active" | "disabled" | "archived") || "disabled",
                    reviewStatus: (existing.reviewStatus as "draft" | "in_review" | "approved" | "rejected") || "in_review",
                    reviewedBy: existing.reviewedBy ?? null,
                    reviewedAt: existing.reviewedAt ?? null,
                    renderMode: incoming.renderMode,
                    source: incoming.source,
                    description: incoming.description,
                    allowedDataScopes: incoming.allowedDataScopes,
                    requiredFields: incoming.requiredFields,
                    controls: incoming.controls,
                    fallback: incoming.fallback,
                    security: incoming.security,
                    integrity: incoming.integrity,
                    runtime: incoming.runtime,
                    dependencyMetadata: incoming.dependencyMetadata,
                    changelog: incoming.changelog,
                    updatedBy: actorId || "frontend-contract-sync",
                  },
                )).item;
                adoptedKeys.push(incoming.componentKey);
                adoptedRecords.push({
                  item,
                  updatedId: updatedComponent.id,
                  after: updatedComponent,
                });
              }

              const componentKeys = validatedComponents!.map((c) => c.componentKey);
              return {
                site: committedSite,
                importedComponents: {
                  count: componentKeys.length,
                  created,
                  updated: adoptedKeys.length,
                  unchanged: plan.unchanged.length,
                  adopted: adoptedKeys,
                  componentKeys,
                },
              };
            },
          );
          if ("conflictIssues" in result) {
            return NextResponse.json(
              {
                success: false,
                requestId,
                error: {
                  code: result.code,
                  message: result.message,
                  issues: result.conflictIssues,
                },
              },
              { status: result.status },
            );
          }
          updated = result.site;
          importedComponents = result.importedComponents;

          for (const adoptedEntry of adoptedRecords) {
            await recordAdminAudit({
              repositories,
              siteId: site.id,
              teamId: site.teamId || null,
              actorId,
              entity: "interactiveComponent",
              entityId: adoptedEntry.updatedId,
              action: "interactiveComponent.adopt",
              before: JSON.parse(JSON.stringify(adoptedEntry.item.existing)),
              after: JSON.parse(JSON.stringify(adoptedEntry.after)),
              metadata: {
                componentKey: adoptedEntry.item.incoming.componentKey,
                version: adoptedEntry.item.incoming.version,
                storedFingerprint: adoptedEntry.item.storedFingerprint,
                incomingFingerprint: adoptedEntry.item.incomingFingerprint,
                changedFields: adoptedEntry.item.changedFields,
              },
              requestId,
            });
          }
        } else {
          updated = await persistRepositoryFrontendDesign(
            site,
            site.settings,
            frontendDesign,
            { source: "frontendDesign.import", actorId: access.session?.user.id, requestId },
          );
        }

        const cacheInvalidation = await recordSiteCacheInvalidation(
          repositories,
          {
            siteId: site.id,
            scope: "settings",
            entity: "site",
            entityId: site.id,
            reason: "site-frontend-design-imported",
            requestId,
          },
        );
        await recordAdminAudit({
          repositories,
          siteId: site.id,
          entity: "site",
          entityId: site.id,
          action: "frontendDesign.import",
          before: site.settings.frontendDesign || emptyFrontendDesignContract(),
          after: frontendDesign,
          metadata: {
            action,
            importSource: imported?.source || "components",
            status: frontendDesign.status,
            sourceType: frontendDesign.source.type,
            sourceLabel: frontendDesign.source.label || null,
            templateCount: frontendDesign.templates.length,
            editableBindingCount: frontendDesign.editableMap.length,
            ...(importedComponents ? { importedComponentCount: importedComponents.count } : {}),
          },
          requestId,
        });
        await deliverFrontendDesignSiteWebhook({
          repositories,
          site: updated,
          before: site.settings.frontendDesign || emptyFrontendDesignContract(),
          after: frontendDesign,
          action: "frontendDesign.import",
          requestId,
          actor: access.session?.user.id,
          metadata: {
            importSource: imported?.source || "components",
            ...(importedComponents ? { importedComponentCount: importedComponents.count } : {}),
          },
        });
        return responseForSite(requestId, updated, { cacheInvalidation, importedComponents });
      }

      if (action === "capture-content-template") {
        const resourceType = templateResourceType(
          body.resourceType || body.type,
        );
        const resourceId =
          typeof body.resourceId === "string" ? body.resourceId.trim() : "";
        if (!resourceType || !resourceId) {
          return errorResponse(
            400,
            "VALIDATION_ERROR",
            "resourceType and resourceId are required for content template capture",
            requestId,
          );
        }

        const captured = await repositoryTemplateResource(
          repositories,
          site.id,
          resourceType,
          resourceId,
          {
            collectionId:
              stringBodyValue(body, "collectionId") ||
              stringBodyValue(body, "collectionSlug"),
          },
        );
        if (!captured) {
          return errorResponse(
            404,
            "CONTENT_NOT_FOUND",
            "Content resource not found",
            requestId,
          );
        }

        const frontendDesign = buildFrontendDesignContractFromContentTemplate({
          frontendDesign: site.settings.frontendDesign,
          resource: captured.resource,
          templateId:
            typeof body.templateId === "string"
              ? body.templateId.trim()
              : undefined,
          templateName:
            typeof body.templateName === "string"
              ? body.templateName.trim()
              : undefined,
          routePattern:
            typeof body.routePattern === "string"
              ? body.routePattern.trim()
              : captured.routePattern,
          source:
            typeof body.source === "object" &&
            body.source !== null &&
            !Array.isArray(body.source)
              ? (body.source as Record<string, unknown>)
              : undefined,
          bindingHints: recordArray(body.bindingHints) || captured.bindingHints,
          editableMap: recordArray(body.editableMap) || captured.editableMap,
          updatedAt,
        });
        const updated = await persistRepositoryFrontendDesign(
          site,
          site.settings,
          frontendDesign,
        { source: "frontendDesign.captureTemplate", actorId: access.session?.user.id, requestId },
        );
        const cacheInvalidation = await recordSiteCacheInvalidation(
          repositories,
          {
            siteId: site.id,
            scope: "settings",
            entity: "site",
            entityId: site.id,
            reason: "site-frontend-design-template-captured",
            requestId,
          },
        );
        await recordAdminAudit({
          repositories,
          siteId: site.id,
          entity: "site",
          entityId: site.id,
          action: "frontendDesign.template.capture",
          before: site.settings.frontendDesign || emptyFrontendDesignContract(),
          after: frontendDesign,
          metadata: {
            action,
            resourceType,
            resourceId,
            templateId: frontendDesign.templates.at(-1)?.id || null,
            templateCount: frontendDesign.templates.length,
            editableBindingCount: frontendDesign.editableMap.length,
          },
          requestId,
        });
        await deliverFrontendDesignSiteWebhook({
          repositories,
          site: updated,
          before: site.settings.frontendDesign || emptyFrontendDesignContract(),
          after: frontendDesign,
          action: "frontendDesign.template.capture",
          requestId,
          actor: access.session?.user.id,
          metadata: {
            resourceType,
            resourceId,
            templateId: frontendDesign.templates.at(-1)?.id || null,
          },
        });
        return responseForSite(requestId, updated, { cacheInvalidation });
      }

      const pages = await repositories.pages.list({
        siteId: site.id,
        includeUnpublished: true,
      });
      const frontendDesign = buildSiteDefaultFrontendDesignContract({
        site,
        pageTemplates: toPageTemplates(pages.items),
        updatedAt,
      });
      const updated = await persistRepositoryFrontendDesign(
        site,
        site.settings,
        frontendDesign,
        { source: "frontendDesign.captureDefaults", actorId: access.session?.user.id, requestId },
      );
      const cacheInvalidation = await recordSiteCacheInvalidation(
        repositories,
        {
          siteId: site.id,
          scope: "settings",
          entity: "site",
          entityId: site.id,
          reason: "site-frontend-design-captured",
          requestId,
        },
      );
      await recordAdminAudit({
        repositories,
        siteId: site.id,
        entity: "site",
        entityId: site.id,
        action: "frontendDesign.capture",
        before: site.settings.frontendDesign || emptyFrontendDesignContract(),
        after: frontendDesign,
        metadata: {
          action,
          status: frontendDesign.status,
          sourceType: frontendDesign.source.type,
          templateCount: frontendDesign.templates.length,
          editableBindingCount: frontendDesign.editableMap.length,
        },
        requestId,
      });
      await deliverFrontendDesignSiteWebhook({
        repositories,
        site: updated,
        before: site.settings.frontendDesign || emptyFrontendDesignContract(),
        after: frontendDesign,
        action: "frontendDesign.capture",
        requestId,
        actor: access.session?.user.id,
      });
      return responseForSite(requestId, updated, { cacheInvalidation });
    }

    const site = getSiteByIdOrSlug(siteId);

    if (!site) {
      return errorResponse(404, "SITE_NOT_FOUND", "Site not found", requestId);
    }

    if (action === "import-frontend-contract") {
      const imported = frontendDesignImportPayload(body);
      const rawComponents = extractFrontendContractComponents(body, imported?.input);
      if (!imported && !rawComponents) {
        return errorResponse(
          400,
          "VALIDATION_ERROR",
          "frontendDesign, contract, design, manifest.site.frontendDesign, or components is required for frontend contract import",
          requestId,
        );
      }

      const dryRun = body.dryRun === true;
      const adopt = body.adopt === true;
      const adoptFingerprints = parseAdoptFingerprints(body.adoptFingerprints);

      let validatedComponents: NormalizedFrontendContractComponent[] | null = null;
      if (rawComponents !== null) {
        const componentAccess = await requireAdminAccess(request, requestId, {
          permission: "pages.edit",
        });
        if (componentAccess instanceof NextResponse) return componentAccess;

        const validation = validateFrontendComponentContractImport(rawComponents, site.id);
        if (!validation.ok) {
          return NextResponse.json(
            {
              success: false,
              requestId,
              error: {
                code: "FRONTEND_COMPONENT_CONTRACT_INVALID",
                message: "Frontend component contract validation failed",
                issues: validation.issues,
              },
            },
            { status: 422 },
          );
        }
        validatedComponents = validation.components;
      }

      if (imported && Object.prototype.hasOwnProperty.call(imported.input, 'runtime')) {
        try { normalizeFrontendRuntimeDeclaration(imported.input.runtime); }
        catch (cause) { return errorResponse(400, 'INVALID_FRONTEND_RUNTIME', cause instanceof Error ? cause.message : 'Invalid runtime declaration.', requestId); }
      }
      const frontendDesign = imported
        ? normalizeFrontendDesignContract(imported.input, {
            fallback: site.settings?.frontendDesign,
            updatedAt,
          })
        : (site.settings?.frontendDesign || emptyFrontendDesignContract());

      const existingByIdentity = new Map<string, ExistingInteractiveComponentContractLike>();
      if (validatedComponents !== null) {
        for (const comp of validatedComponents) {
          const existing = getInteractiveComponent(site.id, comp.componentKey, comp.version);
          if (existing) {
            existingByIdentity.set(`${comp.componentKey}@${comp.version}`, existing);
          }
        }
      }

      const plan = validatedComponents !== null
        ? planFrontendComponentAdoption(existingByIdentity, validatedComponents, {
            adopt,
            adoptFingerprints,
          })
        : null;

      if (dryRun) {
        return NextResponse.json({
          success: true,
          requestId,
          data: {
            site: { id: site.id, slug: site.slug, name: site.name, customDomain: site.customDomain },
            dryRun: true,
            adopt,
            summary: plan
              ? {
                  count: validatedComponents!.length,
                  create: plan.toCreate.length,
                  adopt: plan.diff.filter((d) => d.action === "adopt").length,
                  unchanged: plan.unchanged.length,
                }
              : { count: 0, create: 0, adopt: 0, unchanged: 0 },
            diff: plan?.diff || [],
          },
        });
      }

      if (plan && plan.versionConflicts.length > 0) {
        return NextResponse.json(
          {
            success: false,
            requestId,
            error: {
              code: "FRONTEND_COMPONENT_CONTRACT_INVALID",
              message: "Frontend component contract validation failed",
              issues: plan.versionConflicts,
            },
          },
          { status: 422 },
        );
      }
      if (plan && plan.fingerprintMismatches.length > 0) {
        return NextResponse.json(
          {
            success: false,
            requestId,
            error: {
              code: "FRONTEND_COMPONENT_ADOPT_CONFLICT",
              message: "Stored component fingerprint mismatch; run --adopt --dry-run again to refresh fingerprints",
              issues: plan.fingerprintMismatches,
            },
          },
          { status: 409 },
        );
      }

      const updated = imported
        ? await persistFrontendDesignWithHistory(site as unknown as Site, frontendDesign, { source: "frontendDesign.import", actorId: access.session?.user.id, requestId })
        : (site as unknown as Site);

      if (!updated) {
        return errorResponse(
          404,
          "SITE_NOT_FOUND",
          "Site not found",
          requestId,
        );
      }

      let importedComponents: ImportedComponentsSummary | null = null;
      if (validatedComponents !== null && plan) {
        let created = 0;
        const adoptedKeys: string[] = [];
        const actor = access.session?.user.id || "frontend-contract-sync";

        for (const comp of plan.toCreate) {
          createInteractiveComponent(site.id, {
            ...comp,
            status: "disabled",
            reviewStatus: "in_review",
            createdBy: actor,
            updatedBy: actor,
            reviewedBy: null,
            reviewedAt: null,
          });
          created += 1;
        }

        for (const item of plan.toAdopt) {
          const { existing, incoming } = item;
          const updatedComp = updateInteractiveComponent(site.id, incoming.componentKey, incoming.version, {
            displayName: incoming.displayName,
            type: incoming.type,
            status: (existing.status as "active" | "disabled" | "archived") || "disabled",
            reviewStatus: (existing.reviewStatus as "draft" | "in_review" | "approved" | "rejected") || "in_review",
            reviewedBy: existing.reviewedBy ?? null,
            reviewedAt: existing.reviewedAt ?? null,
            renderMode: incoming.renderMode,
            source: incoming.source,
            description: incoming.description,
            allowedDataScopes: incoming.allowedDataScopes,
            requiredFields: incoming.requiredFields,
            controls: incoming.controls,
            fallback: incoming.fallback,
            security: incoming.security,
            integrity: incoming.integrity,
            runtime: incoming.runtime,
            dependencyMetadata: incoming.dependencyMetadata,
            changelog: incoming.changelog,
            updatedBy: actor,
          });
          adoptedKeys.push(incoming.componentKey);
          if (updatedComp) {
            await recordAdminAudit({
              siteId: site.id,
              actorId: actor,
              entity: "interactiveComponent",
              entityId: updatedComp.id,
              action: "interactiveComponent.adopt",
              before: JSON.parse(JSON.stringify(existing)),
              after: JSON.parse(JSON.stringify(updatedComp)),
              metadata: {
                componentKey: incoming.componentKey,
                version: incoming.version,
                storedFingerprint: item.storedFingerprint,
                incomingFingerprint: item.incomingFingerprint,
                changedFields: item.changedFields,
              },
              requestId,
            });
          }
        }

        const componentKeys = validatedComponents.map((c) => c.componentKey);
        importedComponents = {
          count: componentKeys.length,
          created,
          updated: adoptedKeys.length,
          unchanged: plan.unchanged.length,
          adopted: adoptedKeys,
          componentKeys,
        };
      }

      await recordAdminAudit({
        siteId: site.id,
        entity: "site",
        entityId: site.id,
        action: "frontendDesign.import",
        before: site.settings?.frontendDesign || emptyFrontendDesignContract(),
        after: frontendDesign,
        metadata: {
          action,
          importSource: imported?.source || "components",
          status: frontendDesign.status,
          sourceType: frontendDesign.source.type,
          sourceLabel: frontendDesign.source.label || null,
          templateCount: frontendDesign.templates.length,
          editableBindingCount: frontendDesign.editableMap.length,
          ...(importedComponents ? { importedComponentCount: importedComponents.count } : {}),
        },
        requestId,
      });
      await deliverFrontendDesignSiteWebhook({
        site: updated as unknown as Site,
        before: site.settings?.frontendDesign || emptyFrontendDesignContract(),
        after: frontendDesign,
        action: "frontendDesign.import",
        requestId,
        actor: access.session?.user.id,
        metadata: {
          importSource: imported?.source || "components",
          ...(importedComponents ? { importedComponentCount: importedComponents.count } : {}),
        },
      });

      return responseForSite(requestId, updated as unknown as Site, { importedComponents });
    }

    if (action === "capture-content-template") {
      const resourceType = templateResourceType(body.resourceType || body.type);
      const resourceId =
        typeof body.resourceId === "string" ? body.resourceId.trim() : "";
      if (!resourceType || !resourceId) {
        return errorResponse(
          400,
          "VALIDATION_ERROR",
          "resourceType and resourceId are required for content template capture",
          requestId,
        );
      }

      const captured = demoTemplateResource(site.id, resourceType, resourceId, {
        collectionId:
          stringBodyValue(body, "collectionId") ||
          stringBodyValue(body, "collectionSlug"),
      });
      if (!captured) {
        return errorResponse(
          404,
          "CONTENT_NOT_FOUND",
          "Content resource not found",
          requestId,
        );
      }

      const frontendDesign = buildFrontendDesignContractFromContentTemplate({
        frontendDesign: site.settings?.frontendDesign,
        resource: captured.resource,
        templateId:
          typeof body.templateId === "string"
            ? body.templateId.trim()
            : undefined,
        templateName:
          typeof body.templateName === "string"
            ? body.templateName.trim()
            : undefined,
        routePattern:
          typeof body.routePattern === "string"
            ? body.routePattern.trim()
            : captured.routePattern,
        source:
          typeof body.source === "object" &&
          body.source !== null &&
          !Array.isArray(body.source)
            ? (body.source as Record<string, unknown>)
            : undefined,
        bindingHints: recordArray(body.bindingHints) || captured.bindingHints,
        editableMap: recordArray(body.editableMap) || captured.editableMap,
        updatedAt,
      });
      const updated = await persistFrontendDesignWithHistory(site as unknown as Site, frontendDesign, { source: "frontendDesign.captureTemplate", actorId: access.session?.user.id, requestId });

      if (!updated) {
        return errorResponse(
          404,
          "SITE_NOT_FOUND",
          "Site not found",
          requestId,
        );
      }
      await recordAdminAudit({
        siteId: site.id,
        entity: "site",
        entityId: site.id,
        action: "frontendDesign.template.capture",
        before: site.settings?.frontendDesign || emptyFrontendDesignContract(),
        after: frontendDesign,
        metadata: {
          action,
          resourceType,
          resourceId,
          templateId: frontendDesign.templates.at(-1)?.id || null,
          templateCount: frontendDesign.templates.length,
          editableBindingCount: frontendDesign.editableMap.length,
        },
        requestId,
      });
      await deliverFrontendDesignSiteWebhook({
        site: updated as unknown as Site,
        before: site.settings?.frontendDesign || emptyFrontendDesignContract(),
        after: frontendDesign,
        action: "frontendDesign.template.capture",
        requestId,
        actor: access.session?.user.id,
        metadata: {
          resourceType,
          resourceId,
          templateId: frontendDesign.templates.at(-1)?.id || null,
        },
      });

      return responseForSite(requestId, updated as unknown as Site);
    }

    const frontendDesign = buildSiteDefaultFrontendDesignContract({
      site: site as unknown as Site,
      pageTemplates: toPageTemplates(
        getPageSummary(site.id, { includeUnpublished: true }),
      ),
      updatedAt,
    });
    const updated = await persistFrontendDesignWithHistory(site as unknown as Site, frontendDesign, { source: "frontendDesign.captureDefaults", actorId: access.session?.user.id, requestId });

    if (!updated) {
      return errorResponse(404, "SITE_NOT_FOUND", "Site not found", requestId);
    }
    await recordAdminAudit({
      siteId: site.id,
      entity: "site",
      entityId: site.id,
      action: "frontendDesign.capture",
      before: site.settings?.frontendDesign || emptyFrontendDesignContract(),
      after: frontendDesign,
      metadata: {
        action,
        status: frontendDesign.status,
        sourceType: frontendDesign.source.type,
        templateCount: frontendDesign.templates.length,
        editableBindingCount: frontendDesign.editableMap.length,
      },
      requestId,
    });
    await deliverFrontendDesignSiteWebhook({
      site: updated as unknown as Site,
      before: site.settings?.frontendDesign || emptyFrontendDesignContract(),
      after: frontendDesign,
      action: "frontendDesign.capture",
      requestId,
      actor: access.session?.user.id,
    });

    return responseForSite(requestId, updated as unknown as Site);
  } catch (error) {
    if (error && typeof error === "object" && "code" in error && error.code === "TEMPLATE_HISTORY_CONFLICT") return errorResponse(409, "TEMPLATE_HISTORY_CONFLICT", error instanceof Error ? error.message : "The site design changed. Reload before saving.", requestId);
    console.error("Admin frontend design action API error:", error);
    return errorResponse(
      500,
      "INTERNAL_SERVER_ERROR",
      "Internal server error",
      requestId,
    );
  }
}
