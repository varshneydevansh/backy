import { createHash } from 'node:crypto';
import {
  normalizeInteractiveComponentDependencyMetadata,
  validateInteractiveComponentPayload,
} from '@/lib/interactiveComponentValidation';
import type {
  BackyInteractiveComponentCreateInput,
  BackyInteractiveComponentRenderMode,
  BackyInteractiveComponentReviewStatus,
  BackyInteractiveComponentSource,
  BackyInteractiveComponentStatus,
  BackyInteractiveComponentType,
  BackyJsonObject,
} from '@backy-cms/core';

export interface FrontendComponentContractIssue {
  componentKey: string;
  propKey: string | null;
  reason: string;
}

export interface NormalizedFrontendContractComponent {
  componentKey: string;
  version: string;
  displayName: string;
  type: BackyInteractiveComponentType;
  status: BackyInteractiveComponentStatus;
  reviewStatus: BackyInteractiveComponentReviewStatus;
  renderMode: BackyInteractiveComponentRenderMode;
  source: BackyInteractiveComponentSource;
  description: string;
  allowedDataScopes?: string[];
  requiredFields?: string[];
  controls: BackyJsonObject[];
  fallback?: BackyInteractiveComponentCreateInput['fallback'];
  security?: BackyJsonObject;
  integrity?: BackyInteractiveComponentCreateInput['integrity'];
  runtime?: BackyInteractiveComponentCreateInput['runtime'];
  dependencyMetadata: BackyJsonObject;
  changelog?: string | null;
}

export const SUPPORTED_INTERACTIVE_CONTROL_TYPES = new Set([
  'text',
  'textarea',
  'select',
  'radio',
  'checkbox',
  'boolean',
  'toggle',
  'number',
  'range',
  'color',
  'image',
  'link',
  'list',
  'json',
  'code',
]);

const COMPONENT_KEY_PATTERN = /^[a-z0-9][a-z0-9._-]{1,120}$/;
const VERSION_PATTERN = /^[a-zA-Z0-9][a-zA-Z0-9._+-]{0,39}$/;

const isRecord = (value: unknown): value is Record<string, unknown> => (
  value !== null && typeof value === 'object' && !Array.isArray(value)
);

const cloneJson = <T,>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

const stringValue = (value: unknown): string => (
  typeof value === 'string' ? value.trim() : ''
);

const stringList = (value: unknown): string[] | undefined => (
  Array.isArray(value)
    ? Array.from(new Set(value.map((item) => stringValue(item)).filter(Boolean)))
    : undefined
);

const controlTypeCompatibleWithSchema = (controlType: string, schemaType: string): boolean => {
  if (!schemaType) return true;
  if (['text', 'textarea', 'color', 'image', 'link', 'code'].includes(controlType)) {
    return schemaType === 'string';
  }
  if (controlType === 'number' || controlType === 'range') {
    return schemaType === 'number' || schemaType === 'integer';
  }
  if (['checkbox', 'boolean', 'toggle'].includes(controlType)) {
    return schemaType === 'boolean';
  }
  if (controlType === 'list') {
    return schemaType === 'array';
  }
  if (controlType === 'select' || controlType === 'radio') {
    return ['string', 'number', 'integer', 'boolean'].includes(schemaType);
  }
  if (controlType === 'json') {
    return ['object', 'array', 'string'].includes(schemaType);
  }
  return false;
};

const valueMatchesSchemaType = (value: unknown, schemaType: string): boolean => {
  if (!schemaType) return true;
  if (schemaType === 'string') return typeof value === 'string';
  if (schemaType === 'boolean') return typeof value === 'boolean';
  if (schemaType === 'number') return typeof value === 'number' && Number.isFinite(value);
  if (schemaType === 'integer') return typeof value === 'number' && Number.isInteger(value);
  if (schemaType === 'array') return Array.isArray(value);
  if (schemaType === 'object') return isRecord(value);
  if (schemaType === 'null') return value === null;
  return false;
};

const optionValues = (options: unknown): unknown[] => {
  if (!Array.isArray(options)) return [];
  return options
    .map((option) => {
      if (typeof option === 'string' || typeof option === 'number' || typeof option === 'boolean') {
        return option;
      }
      if (isRecord(option)) {
        return option.value ?? option.id ?? option.key ?? option.label;
      }
      return undefined;
    })
    .filter((item) => item !== undefined);
};

export function extractFrontendContractComponents(
  body: Record<string, unknown>,
  importedInput?: Record<string, unknown>,
): unknown[] | null {
  if (Array.isArray(body.components)) return body.components;
  if (Array.isArray(body.interactiveComponents)) return body.interactiveComponents;
  if (importedInput && Array.isArray(importedInput.components)) return importedInput.components;
  if (importedInput && Array.isArray(importedInput.interactiveComponents)) return importedInput.interactiveComponents;
  return null;
}

export function validateFrontendComponentContractImport(
  rawComponents: unknown[],
  siteId: string,
): { ok: true; components: NormalizedFrontendContractComponent[] } | { ok: false; issues: FrontendComponentContractIssue[] } {
  const issues: FrontendComponentContractIssue[] = [];
  const normalized: NormalizedFrontendContractComponent[] = [];
  const seen = new Set<string>();

  rawComponents.forEach((entry, index) => {
    const fallbackKey = `components[${index}]`;
    if (!isRecord(entry)) {
      issues.push({
        componentKey: fallbackKey,
        propKey: null,
        reason: 'Component entry must be an object.',
      });
      return;
    }

    const componentKey = stringValue(entry.componentKey);
    const labelKey = componentKey || fallbackKey;
    const version = stringValue(entry.version) || '1.0.0';
    const displayName = stringValue(entry.displayName);

    if (!componentKey || !COMPONENT_KEY_PATTERN.test(componentKey)) {
      issues.push({
        componentKey: labelKey,
        propKey: 'componentKey',
        reason: 'componentKey must be a lowercase dot/hyphen identifier (e.g. devansh.site.navigation).',
      });
    }
    if (!VERSION_PATTERN.test(version)) {
      issues.push({
        componentKey: labelKey,
        propKey: 'version',
        reason: 'version must be a valid version string (e.g. 1.0.0).',
      });
    }
    if (!displayName) {
      issues.push({
        componentKey: labelKey,
        propKey: 'displayName',
        reason: 'displayName is required.',
      });
    }

    const identity = `${componentKey}@${version}`;
    if (componentKey && seen.has(identity)) {
      issues.push({
        componentKey: labelKey,
        propKey: 'componentKey',
        reason: `Duplicate component declaration for ${identity} in the same contract.`,
      });
    }
    if (componentKey) seen.add(identity);

    const rawType = entry.type ?? 'interactiveFigure';
    if (rawType !== 'interactiveFigure' && rawType !== 'codeComponent') {
      issues.push({
        componentKey: labelKey,
        propKey: 'type',
        reason: `Unsupported component type "${String(rawType)}". Expected "interactiveFigure" or "codeComponent".`,
      });
    }
    const type: BackyInteractiveComponentType = rawType === 'codeComponent' ? 'codeComponent' : 'interactiveFigure';

    // Never allow client-sent status or reviewStatus to self-approve imported components.
    // Newly imported components always land in Backy's DB-valid pending-review state
    // (`reviewStatus: 'in_review'`, `status: 'disabled'`); identical re-syncs preserve
    // the stored reviewStatus/status in the database.
    const status: BackyInteractiveComponentStatus = 'disabled';
    const reviewStatus: BackyInteractiveComponentReviewStatus = 'in_review';

    const rawRenderMode = entry.renderMode ?? (type === 'codeComponent' ? 'sandbox-iframe' : 'trusted-component');
    if (!['trusted-component', 'sandbox-iframe', 'static-fallback'].includes(String(rawRenderMode))) {
      issues.push({
        componentKey: labelKey,
        propKey: 'renderMode',
        reason: `Unsupported renderMode "${String(rawRenderMode)}".`,
      });
    }
    const renderMode: BackyInteractiveComponentRenderMode = (
      rawRenderMode === 'sandbox-iframe' || rawRenderMode === 'static-fallback'
        ? rawRenderMode
        : 'trusted-component'
    );

    const rawSource = entry.source ?? 'registry';
    if (rawSource !== 'registry' && rawSource !== 'custom') {
      issues.push({
        componentKey: labelKey,
        propKey: 'source',
        reason: `Unsupported source "${String(rawSource)}". Expected "registry" or "custom".`,
      });
    }
    const source: BackyInteractiveComponentSource = rawSource === 'custom' ? 'custom' : 'registry';

    let schemaProperties: Record<string, Record<string, unknown>> = {};
    let propsSchema: BackyJsonObject | undefined;
    if (entry.propsSchema !== undefined) {
      if (!isRecord(entry.propsSchema) || entry.propsSchema.type !== 'object' || !isRecord(entry.propsSchema.properties)) {
        issues.push({
          componentKey: labelKey,
          propKey: 'propsSchema',
          reason: 'propsSchema must be a JSON Schema object with type: "object" and a properties map.',
        });
      } else {
        propsSchema = cloneJson(entry.propsSchema) as BackyJsonObject;
        for (const [propKey, propDef] of Object.entries(entry.propsSchema.properties)) {
          if (!isRecord(propDef)) {
            issues.push({
              componentKey: labelKey,
              propKey,
              reason: 'propsSchema property definition must be an object.',
            });
            continue;
          }
          const propType = stringValue(propDef.type);
          if (propType && !['string', 'number', 'integer', 'boolean', 'array', 'object', 'null'].includes(propType)) {
            issues.push({
              componentKey: labelKey,
              propKey,
              reason: `Unsupported JSON Schema type "${propType}".`,
            });
          }
          schemaProperties[propKey] = propDef;
        }
      }
    }

    const controls: BackyJsonObject[] = [];
    const seenControlKeys = new Set<string>();
    if (entry.controls !== undefined) {
      if (!Array.isArray(entry.controls)) {
        issues.push({
          componentKey: labelKey,
          propKey: 'controls',
          reason: 'controls must be an array.',
        });
      } else {
        entry.controls.forEach((rawControl, controlIndex) => {
          if (!isRecord(rawControl)) {
            issues.push({
              componentKey: labelKey,
              propKey: `controls[${controlIndex}]`,
              reason: 'Control definition must be an object.',
            });
            return;
          }
          const propKey = stringValue(rawControl.key) || stringValue(rawControl.name);
          if (!propKey) {
            issues.push({
              componentKey: labelKey,
              propKey: `controls[${controlIndex}]`,
              reason: 'Control requires a non-empty key.',
            });
            return;
          }
          if (seenControlKeys.has(propKey)) {
            issues.push({
              componentKey: labelKey,
              propKey,
              reason: `Duplicate control key "${propKey}".`,
            });
            return;
          }
          seenControlKeys.add(propKey);

          const controlType = stringValue(rawControl.type || 'text').toLowerCase();
          if (!SUPPORTED_INTERACTIVE_CONTROL_TYPES.has(controlType)) {
            issues.push({
              componentKey: labelKey,
              propKey,
              reason: `Unsupported control type "${controlType}".`,
            });
            return;
          }

          if ((controlType === 'select' || controlType === 'radio') && optionValues(rawControl.options).length === 0) {
            issues.push({
              componentKey: labelKey,
              propKey,
              reason: `Control type "${controlType}" requires a non-empty options array.`,
            });
          }

          if (propsSchema) {
            const schemaProp = schemaProperties[propKey];
            if (!schemaProp) {
              issues.push({
                componentKey: labelKey,
                propKey,
                reason: `Control "${propKey}" is not declared in propsSchema.properties.`,
              });
            } else {
              const schemaType = stringValue(schemaProp.type);
              if (!controlTypeCompatibleWithSchema(controlType, schemaType)) {
                issues.push({
                  componentKey: labelKey,
                  propKey,
                  reason: `Control type "${controlType}" disagrees with propsSchema type "${schemaType}".`,
                });
              }
              if (Array.isArray(schemaProp.enum) && (controlType === 'select' || controlType === 'radio')) {
                const declaredOptions = optionValues(rawControl.options);
                const invalidOption = declaredOptions.find((opt) => !schemaProp.enum || !(schemaProp.enum as unknown[]).includes(opt));
                if (invalidOption !== undefined) {
                  issues.push({
                    componentKey: labelKey,
                    propKey,
                    reason: `Control option "${String(invalidOption)}" is not in propsSchema enum.`,
                  });
                }
              }
            }
          }

          controls.push(cloneJson({ ...rawControl, key: propKey, type: controlType }) as BackyJsonObject);
        });
      }
    }

    let defaultProps: BackyJsonObject | undefined;
    if (entry.defaultProps !== undefined) {
      if (!isRecord(entry.defaultProps)) {
        issues.push({
          componentKey: labelKey,
          propKey: 'defaultProps',
          reason: 'defaultProps must be an object.',
        });
      } else {
        defaultProps = cloneJson(entry.defaultProps) as BackyJsonObject;
        if (propsSchema) {
          for (const [propKey, propVal] of Object.entries(entry.defaultProps)) {
            if (propVal === undefined) continue;
            const schemaProp = schemaProperties[propKey];
            if (!schemaProp) {
              issues.push({
                componentKey: labelKey,
                propKey,
                reason: `defaultProps.${propKey} is not declared in propsSchema.properties.`,
              });
              continue;
            }
            const schemaType = stringValue(schemaProp.type);
            if (!valueMatchesSchemaType(propVal, schemaType)) {
              issues.push({
                componentKey: labelKey,
                propKey,
                reason: `defaultProps.${propKey} does not match propsSchema type "${schemaType}".`,
              });
            }
            if (Array.isArray(schemaProp.enum) && !schemaProp.enum.includes(propVal)) {
              issues.push({
                componentKey: labelKey,
                propKey,
                reason: `defaultProps.${propKey} value "${String(propVal)}" is not in propsSchema enum.`,
              });
            }
            if ((schemaType === 'number' || schemaType === 'integer') && typeof propVal === 'number') {
              if (typeof schemaProp.minimum === 'number' && propVal < schemaProp.minimum) {
                issues.push({
                  componentKey: labelKey,
                  propKey,
                  reason: `defaultProps.${propKey} (${propVal}) is less than minimum ${schemaProp.minimum}.`,
                });
              }
              if (typeof schemaProp.maximum === 'number' && propVal > schemaProp.maximum) {
                issues.push({
                  componentKey: labelKey,
                  propKey,
                  reason: `defaultProps.${propKey} (${propVal}) exceeds maximum ${schemaProp.maximum}.`,
                });
              }
            }
          }
        }
      }
    }

    const payloadValidation = validateInteractiveComponentPayload({
      ...entry,
      siteId,
      componentKey,
      version,
      type,
      status,
      reviewStatus,
      renderMode,
      source,
    });
    if (!payloadValidation.ok) {
      for (const reason of payloadValidation.issues) {
        issues.push({ componentKey: labelKey, propKey: null, reason });
      }
    }

    const baseMetadata = normalizeInteractiveComponentDependencyMetadata(entry);
    const dependencyMetadata: BackyJsonObject = cloneJson({
      ...baseMetadata,
      ...(propsSchema ? { propsSchema } : {}),
      ...(defaultProps ? { defaultProps } : {}),
    }) as BackyJsonObject;

    normalized.push({
      componentKey,
      version,
      displayName,
      type,
      status,
      reviewStatus,
      renderMode,
      source,
      description: stringValue(entry.description),
      allowedDataScopes: stringList(entry.allowedDataScopes),
      requiredFields: stringList(entry.requiredFields),
      controls,
      fallback: isRecord(entry.fallback) ? (cloneJson(entry.fallback) as unknown as BackyInteractiveComponentCreateInput['fallback']) : undefined,
      security: isRecord(entry.security) ? (cloneJson(entry.security) as BackyJsonObject) : undefined,
      integrity: isRecord(entry.integrity) ? (cloneJson(entry.integrity) as unknown as BackyInteractiveComponentCreateInput['integrity']) : undefined,
      runtime: isRecord(entry.runtime) ? (cloneJson(entry.runtime) as unknown as BackyInteractiveComponentCreateInput['runtime']) : undefined,
      dependencyMetadata,
      changelog: typeof entry.changelog === 'string' && entry.changelog.trim() ? entry.changelog.trim() : null,
    });
  });

  if (issues.length > 0) {
    return { ok: false, issues };
  }

  return { ok: true, components: normalized };
}

export function canonicalContractJson(value: unknown): string {
  if (value === null || value === undefined) return 'null';
  if (typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalContractJson(item)).join(',')}]`;
  }
  const record = value as Record<string, unknown>;
  const keys = Object.keys(record)
    .filter((key) => record[key] !== undefined)
    .sort();
  return `{${keys.map((key) => `${JSON.stringify(key)}:${canonicalContractJson(record[key])}`).join(',')}}`;
}

export interface ExistingInteractiveComponentContractLike {
  id?: string;
  componentKey: string;
  version: string;
  status?: string;
  reviewStatus?: string;
  reviewedBy?: string | null;
  reviewedAt?: string | null;
  controls?: unknown;
  dependencyMetadata?: unknown;
}

const contractPayloadForComponent = (component: ExistingInteractiveComponentContractLike) => {
  const meta = isRecord(component.dependencyMetadata) ? component.dependencyMetadata : {};
  return {
    propsSchema: meta.propsSchema ?? null,
    controls: Array.isArray(component.controls) ? component.controls : [],
    defaultProps: meta.defaultProps ?? null,
  };
};

const contractSignature = (component: ExistingInteractiveComponentContractLike): string => (
  canonicalContractJson(contractPayloadForComponent(component))
);

export function frontendComponentContractFingerprint(
  component: ExistingInteractiveComponentContractLike,
): string {
  return createHash('sha256').update(contractSignature(component)).digest('hex');
}

export function detectFrontendComponentVersionConflicts(
  existingByIdentity: Map<string, ExistingInteractiveComponentContractLike>,
  incomingComponents: NormalizedFrontendContractComponent[],
): FrontendComponentContractIssue[] {
  const issues: FrontendComponentContractIssue[] = [];
  for (const incoming of incomingComponents) {
    const existing = existingByIdentity.get(`${incoming.componentKey}@${incoming.version}`);
    if (!existing) continue;
    if (contractSignature(existing) !== contractSignature(incoming)) {
      issues.push({
        componentKey: incoming.componentKey,
        propKey: 'version',
        reason: 'changed without version bump',
      });
    }
  }
  return issues;
}

export type FrontendComponentDiffAction = 'create' | 'adopt' | 'unchanged';

export interface FrontendComponentContractDiffEntry {
  componentKey: string;
  version: string;
  action: FrontendComponentDiffAction;
  storedFingerprint: string | null;
  incomingFingerprint: string;
  changedFields: Array<'propsSchema' | 'controls' | 'defaultProps'>;
  stored?: {
    status: string | null;
    reviewStatus: string | null;
    propsSchema: unknown;
    controls: unknown;
    defaultProps: unknown;
  };
  incoming?: {
    propsSchema: unknown;
    controls: unknown;
    defaultProps: unknown;
  };
}

export interface FrontendComponentAdoptionItem {
  existing: ExistingInteractiveComponentContractLike;
  incoming: NormalizedFrontendContractComponent;
  storedFingerprint: string;
  incomingFingerprint: string;
  changedFields: Array<'propsSchema' | 'controls' | 'defaultProps'>;
}

export interface FrontendComponentAdoptionPlan {
  toCreate: NormalizedFrontendContractComponent[];
  toAdopt: FrontendComponentAdoptionItem[];
  unchanged: NormalizedFrontendContractComponent[];
  versionConflicts: FrontendComponentContractIssue[];
  fingerprintMismatches: FrontendComponentContractIssue[];
  diff: FrontendComponentContractDiffEntry[];
}

export function planFrontendComponentAdoption(
  existingByIdentity: Map<string, ExistingInteractiveComponentContractLike>,
  incomingComponents: NormalizedFrontendContractComponent[],
  options: {
    adopt?: boolean;
    adoptFingerprints?: Record<string, string>;
  } = {},
): FrontendComponentAdoptionPlan {
  const toCreate: NormalizedFrontendContractComponent[] = [];
  const toAdopt: FrontendComponentAdoptionItem[] = [];
  const unchanged: NormalizedFrontendContractComponent[] = [];
  const versionConflicts: FrontendComponentContractIssue[] = [];
  const fingerprintMismatches: FrontendComponentContractIssue[] = [];
  const diff: FrontendComponentContractDiffEntry[] = [];
  const adopt = options.adopt === true;
  const adoptFingerprints = options.adoptFingerprints || {};

  for (const incoming of incomingComponents) {
    const identity = `${incoming.componentKey}@${incoming.version}`;
    const existing = existingByIdentity.get(identity);
    const incomingPayload = contractPayloadForComponent(incoming);
    const incomingFingerprint = frontendComponentContractFingerprint(incoming);

    if (!existing) {
      toCreate.push(incoming);
      diff.push({
        componentKey: incoming.componentKey,
        version: incoming.version,
        action: 'create',
        storedFingerprint: null,
        incomingFingerprint,
        changedFields: [],
        incoming: incomingPayload,
      });
      continue;
    }

    const storedPayload = contractPayloadForComponent(existing);
    const storedFingerprint = frontendComponentContractFingerprint(existing);

    if (storedFingerprint === incomingFingerprint) {
      unchanged.push(incoming);
      diff.push({
        componentKey: incoming.componentKey,
        version: incoming.version,
        action: 'unchanged',
        storedFingerprint,
        incomingFingerprint,
        changedFields: [],
      });
      continue;
    }

    const changedFields: Array<'propsSchema' | 'controls' | 'defaultProps'> = [];
    if (canonicalContractJson(storedPayload.propsSchema) !== canonicalContractJson(incomingPayload.propsSchema)) {
      changedFields.push('propsSchema');
    }
    if (canonicalContractJson(storedPayload.controls) !== canonicalContractJson(incomingPayload.controls)) {
      changedFields.push('controls');
    }
    if (canonicalContractJson(storedPayload.defaultProps) !== canonicalContractJson(incomingPayload.defaultProps)) {
      changedFields.push('defaultProps');
    }

    diff.push({
      componentKey: incoming.componentKey,
      version: incoming.version,
      action: 'adopt',
      storedFingerprint,
      incomingFingerprint,
      changedFields,
      stored: {
        status: existing.status ?? null,
        reviewStatus: existing.reviewStatus ?? null,
        ...storedPayload,
      },
      incoming: incomingPayload,
    });

    if (!adopt) {
      versionConflicts.push({
        componentKey: incoming.componentKey,
        propKey: 'version',
        reason: 'changed without version bump',
      });
      continue;
    }

    const expectedFingerprint = (
      typeof adoptFingerprints[identity] === 'string' && adoptFingerprints[identity].trim()
        ? adoptFingerprints[identity].trim()
        : typeof adoptFingerprints[incoming.componentKey] === 'string' && adoptFingerprints[incoming.componentKey].trim()
          ? adoptFingerprints[incoming.componentKey].trim()
          : ''
    );

    if (!expectedFingerprint || expectedFingerprint !== storedFingerprint) {
      fingerprintMismatches.push({
        componentKey: incoming.componentKey,
        propKey: 'adoptFingerprints',
        reason: expectedFingerprint
          ? `stored component fingerprint mismatch (expected ${expectedFingerprint}, stored ${storedFingerprint})`
          : `missing expected stored fingerprint for adoption (stored ${storedFingerprint})`,
      });
      continue;
    }

    toAdopt.push({
      existing,
      incoming,
      storedFingerprint,
      incomingFingerprint,
      changedFields,
    });
  }

  return {
    toCreate,
    toAdopt,
    unchanged,
    versionConflicts,
    fingerprintMismatches,
    diff,
  };
}
