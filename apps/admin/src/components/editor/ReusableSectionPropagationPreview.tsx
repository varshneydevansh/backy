import type { ReusableSectionInstancesRefreshResult } from '../../lib/adminContentApi';

export function canApplyReusableSectionPropagation(
  preview: ReusableSectionInstancesRefreshResult | null,
  siteId: string | undefined,
  sectionId: string | undefined,
): boolean {
  return Boolean(
    preview?.dryRun &&
      preview.reviewedPreview.siteId === siteId &&
      preview.reviewedPreview.sectionId === sectionId,
  );
}

export function ReusableSectionPropagationPreview({
  preview,
  conflictMessage,
  onRerunPreview,
  isBusy,
}: {
  preview: ReusableSectionInstancesRefreshResult;
  conflictMessage?: string | null;
  onRerunPreview?: () => void;
  isBusy?: boolean;
}) {
  const publishedCount = preview.refreshedTargets.filter((target) => target.status === 'published').length;
  const detachedTotal =
    typeof preview.totals.detached === 'number'
      ? preview.totals.detached
      : preview.refreshedTargets.reduce((sum, target) => sum + (target.detached ?? 0), 0);

  return (
    <div
      className="mt-3 rounded-md border border-border bg-background p-3 text-xs"
      data-testid="reusable-section-propagation-preview"
    >
      <div className="font-semibold text-foreground">Reviewed refresh preview</div>
      <p className="mt-1 text-muted-foreground">
        {preview.totals.instances} linked {preview.totals.instances === 1 ? 'copy' : 'copies'} across{' '}
        {preview.totals.targets} target{preview.totals.targets === 1 ? '' : 's'}
        {detachedTotal > 0 ? ` (${detachedTotal} detached skipped)` : ''}. Apply checks the source and complete selected
        inventory again and commits every content change together. Changed content requires a new preview.
      </p>
      {publishedCount > 0 ? (
        <div
          className="mt-2 rounded-md border border-amber-500/40 bg-amber-500/10 px-2.5 py-2 text-amber-800 dark:text-amber-300"
          data-testid="reusable-section-propagation-live-warning"
        >
          <span className="font-semibold">Live site impact:</span> {publishedCount} published{' '}
          {publishedCount === 1 ? 'target' : 'targets'} will change the live site immediately when refreshed.
        </div>
      ) : null}
      {conflictMessage ? (
        <div
          className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-md border border-destructive/40 bg-destructive/10 px-2.5 py-2 text-destructive"
          data-testid="reusable-section-propagation-conflict"
          role="alert"
        >
          <span className="font-medium">{conflictMessage}</span>
          {onRerunPreview ? (
            <button
              type="button"
              onClick={onRerunPreview}
              disabled={isBusy}
              className="rounded border border-destructive/40 bg-background px-2 py-1 text-xs font-semibold text-foreground hover:bg-muted disabled:opacity-50"
              data-testid="reusable-section-propagation-rerun"
            >
              Run preview again
            </button>
          ) : null}
        </div>
      ) : null}
      <p className="mt-1.5 text-muted-foreground">
        {preview.concurrencyBoundary === 'demo-single-process'
          ? 'Demo protection applies within one process. Use PostgreSQL for durable concurrent authoring.'
          : 'PostgreSQL applies the complete selected scope in one serializable transaction.'}
      </p>
      <ul className="mt-2 space-y-1.5" data-testid="reusable-section-propagation-targets">
        {preview.refreshedTargets.map((target) => {
          const status = target.status || 'draft';
          const isPublished = status === 'published';
          const detachedCount = target.detached ?? 0;
          return (
            <li
              key={`${target.type}:${target.id}`}
              className="flex flex-wrap items-center gap-1.5 rounded border border-border/70 px-2 py-1.5"
              data-testid={`reusable-section-propagation-target-${target.type}-${target.id}`}
              data-target-status={status}
            >
              <span className="font-medium text-foreground">
                {target.type}: {target.title}
              </span>
              <span
                className={
                  isPublished
                    ? 'rounded bg-amber-500/15 px-1.5 py-0.5 text-[11px] font-semibold uppercase text-amber-800 dark:text-amber-300'
                    : 'rounded bg-muted px-1.5 py-0.5 text-[11px] font-medium uppercase text-muted-foreground'
                }
              >
                {status}
              </span>
              {isPublished ? (
                <span className="font-medium text-amber-700 dark:text-amber-300">
                  will change the live site
                </span>
              ) : null}
              <span className="text-muted-foreground">
                — {target.refreshed} refreshed, {detachedCount} detached skipped
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
