/**
 * Offline unit smoke test for Phase 2 component-contract validation and
 * admin control derivation (image, link, list, json fallback).
 *
 * Runs without network or database access via Node + TypeScript transpilation.
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const publicRoot = path.resolve(__dirname, '..');
const backyRoot = path.resolve(publicRoot, '../..');
const require = createRequire(import.meta.url);
const ts = require('typescript');

function compile(filePath, deps = {}) {
  const source = fs.readFileSync(filePath, 'utf8');
  const { outputText, diagnostics } = ts.transpileModule(source, {
    fileName: filePath,
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    },
    reportDiagnostics: true,
  });
  assert(
    !(diagnostics || []).some((d) => d.category === ts.DiagnosticCategory.Error),
    `TS compile error in ${filePath}`,
  );
  const mod = { exports: {} };
  new Function('require', 'module', 'exports', outputText)(
    (specifier) => {
      if (specifier in deps) return deps[specifier];
      throw new Error(`Unexpected import "${specifier}" in ${filePath}`);
    },
    mod,
    mod.exports,
  );
  return mod.exports;
}

const interactiveValidation = compile(
  path.join(publicRoot, 'src/lib/interactiveComponentValidation.ts'),
);
const contractImport = compile(
  path.join(publicRoot, 'src/lib/frontendComponentContractImport.ts'),
  {
    'node:crypto': require('node:crypto'),
    '@/lib/interactiveComponentValidation': interactiveValidation,
  },
);
const registeredModel = compile(
  path.join(backyRoot, 'apps/admin/src/components/editor/registeredComponentModel.ts'),
);

// 1. Valid contract with image, link, list, and standard controls passes
const validResult = contractImport.validateFrontendComponentContractImport(
  [
    {
      componentKey: 'devansh.test.controls',
      version: '1.0.0',
      displayName: 'Control Test',
      type: 'interactiveFigure',
      status: 'active',
      reviewStatus: 'approved',
      renderMode: 'trusted-component',
      source: 'registry',
      propsSchema: {
        type: 'object',
        properties: {
          heroImage: { type: 'string', format: 'image', title: 'Hero image' },
          ctaLink: { type: 'string', format: 'uri-reference', title: 'CTA link' },
          tags: { type: 'array', items: { type: 'string', title: 'Tag' } },
          cards: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                title: { type: 'string', title: 'Title' },
                featured: { type: 'boolean', title: 'Featured' },
              },
            },
          },
          nestedComplex: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                nested: { type: 'object', properties: { a: { type: 'string' } } },
              },
            },
          },
        },
      },
      controls: [
        { key: 'heroImage', label: 'Hero image', type: 'image' },
        { key: 'ctaLink', label: 'CTA link', type: 'link' },
        { key: 'tags', label: 'Tags', type: 'list', items: { type: 'string' } },
        {
          key: 'cards',
          label: 'Cards',
          type: 'list',
          items: {
            type: 'object',
            properties: {
              title: { type: 'string' },
              featured: { type: 'boolean' },
            },
          },
        },
      ],
      defaultProps: {
        heroImage: '',
        ctaLink: '/',
        tags: ['a'],
        cards: [{ title: 'One', featured: true }],
      },
    },
  ],
  'site_test',
);
assert.equal(validResult.ok, true, `Expected valid contract to pass: ${JSON.stringify(validResult)}`);
assert.equal(validResult.components.length, 1);
assert.equal(
  validResult.components[0].reviewStatus,
  'in_review',
  'Client-sent reviewStatus="approved" must be ignored; new imports must land pending review (in_review)',
);
assert.equal(
  validResult.components[0].status,
  'disabled',
  'Client-sent status="active" must be ignored; new imports must land disabled until approved',
);

// 1b. Version conflict detection: identical re-sync = no conflict; changed schema/controls/defaultProps at same version = conflict
const existingMap = new Map([
  ['devansh.test.controls@1.0.0', validResult.components[0]],
]);
assert.deepEqual(
  contractImport.detectFrontendComponentVersionConflicts(existingMap, validResult.components),
  [],
  'Identical re-sync at same version must produce zero conflicts',
);
const driftedComponent = JSON.parse(JSON.stringify(validResult.components[0]));
driftedComponent.dependencyMetadata.defaultProps.ctaLink = '/changed';
const conflictIssues = contractImport.detectFrontendComponentVersionConflicts(existingMap, [driftedComponent]);
assert.deepEqual(conflictIssues, [
  {
    componentKey: 'devansh.test.controls',
    propKey: 'version',
    reason: 'changed without version bump',
  },
]);
const bumpedComponent = JSON.parse(JSON.stringify(driftedComponent));
bumpedComponent.version = '1.1.0';
assert.deepEqual(
  contractImport.detectFrontendComponentVersionConflicts(existingMap, [bumpedComponent]),
  [],
  'Bumped version with changed schema must not conflict',
);

// 1c. Explicit adoption plan: without adopt -> 422 conflict; stale fingerprint -> 409 mismatch; matching fingerprint -> toAdopt
const storedExisting = {
  ...JSON.parse(JSON.stringify(validResult.components[0])),
  status: 'active',
  reviewStatus: 'approved',
};
const storedFp = contractImport.frontendComponentContractFingerprint(storedExisting);
const adoptExistingMap = new Map([['devansh.test.controls@1.0.0', storedExisting]]);

const noAdoptPlan = contractImport.planFrontendComponentAdoption(adoptExistingMap, [driftedComponent], { adopt: false });
assert.equal(noAdoptPlan.versionConflicts.length, 1);
assert.equal(noAdoptPlan.toAdopt.length, 0);

const stalePlan = contractImport.planFrontendComponentAdoption(adoptExistingMap, [driftedComponent], {
  adopt: true,
  adoptFingerprints: { 'devansh.test.controls@1.0.0': '0'.repeat(64) },
});
assert.equal(stalePlan.versionConflicts.length, 0);
assert.equal(stalePlan.fingerprintMismatches.length, 1);
assert.equal(stalePlan.toAdopt.length, 0);

const validAdoptPlan = contractImport.planFrontendComponentAdoption(adoptExistingMap, [driftedComponent], {
  adopt: true,
  adoptFingerprints: { 'devansh.test.controls@1.0.0': storedFp },
});
assert.equal(validAdoptPlan.versionConflicts.length, 0);
assert.equal(validAdoptPlan.fingerprintMismatches.length, 0);
assert.equal(validAdoptPlan.toAdopt.length, 1);
assert.deepEqual(validAdoptPlan.toAdopt[0].changedFields, ['defaultProps']);
assert.equal(validAdoptPlan.toAdopt[0].existing.status, 'active');
assert.equal(validAdoptPlan.toAdopt[0].existing.reviewStatus, 'approved');

// 2. Verify registeredComponentControls maps image, link, list, and json fallback for complex nested arrays
const derivedControls = registeredModel.registeredComponentControls(
  [],
  validResult.components[0].dependencyMetadata.propsSchema,
);
const controlByKey = Object.fromEntries(derivedControls.map((c) => [c.key, c]));
assert.equal(controlByKey.heroImage.type, 'image');
assert.equal(controlByKey.ctaLink.type, 'link');
assert.equal(controlByKey.tags.type, 'list');
assert.equal(controlByKey.cards.type, 'list');
assert.equal(controlByKey.nestedComplex.type, 'json', 'Complex nested list schema must fall back to json');

// 3. Invalid contract (1 valid + 1 invalid) fails with structured { componentKey, propKey, reason }
const invalidResult = contractImport.validateFrontendComponentContractImport(
  [
    {
      componentKey: 'devansh.site.navigation',
      version: '1.0.0',
      displayName: 'Site Navigation',
      propsSchema: { type: 'object', properties: { brand: { type: 'string' } } },
      controls: [{ key: 'brand', label: 'Brand', type: 'text' }],
      defaultProps: { brand: '' },
    },
    {
      componentKey: 'devansh.broken.widget',
      version: '1.0.0',
      displayName: 'Broken Widget',
      propsSchema: {
        type: 'object',
        properties: {
          mode: { type: 'string', enum: ['a', 'b'] },
          count: { type: 'integer', minimum: 1 },
        },
      },
      controls: [{ key: 'mode', label: 'Mode', type: 'number' }],
      defaultProps: { mode: 'invalid-enum', count: 0 },
    },
  ],
  'site_test',
);
assert.equal(invalidResult.ok, false);
assert(invalidResult.issues.length >= 3, `Expected >= 3 issues, got ${JSON.stringify(invalidResult.issues)}`);
assert(
  invalidResult.issues.every(
    (issue) =>
      typeof issue.componentKey === 'string' &&
      'propKey' in issue &&
      typeof issue.reason === 'string',
  ),
);

// 4. Optional: validate the real 10-component frontend contract if present
const frontendContractPath = process.env.BACKY_FRONTEND_CONTRACT_JSON;
if (frontendContractPath && fs.existsSync(frontendContractPath)) {
  const payload = JSON.parse(fs.readFileSync(frontendContractPath, 'utf8'));
  const realResult = contractImport.validateFrontendComponentContractImport(
    payload.components,
    'site_devansh',
  );
  assert.equal(realResult.ok, true, `Real 10-component contract failed validation: ${JSON.stringify(realResult)}`);
  assert.equal(realResult.components.length, 10);
}

console.log(
  'Phase 2 contract unit smoke PASS: validator accepts image/link/list controls, rejects mismatched schemas/enums/bounds with structured issues, and registeredComponentControls falls back complex lists to json.',
);
