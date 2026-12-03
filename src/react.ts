import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { createDraft, type DraftController } from './controller';
import type { DraftOptions, DraftSnapshot, ResolveChoice, ResolveResult } from './types';

export * from './index';

export interface UseDraftRescueResult<T> extends DraftSnapshot<T> {
  /** The underlying controller, `null` until mounted. */
  controller: DraftController<T> | null;
  /** Record the latest form values (debounced write). */
  save(values: T): void;
  flush(): Promise<number | null>;
  restore(): T;
  discard(): Promise<void>;
  resolve(choice: ResolveChoice): Promise<ResolveResult<T>>;
  clear(revision?: number): Promise<boolean>;
  dismissNotice(): void;
}

const LOADING: DraftSnapshot<never> = {
  status: { type: 'loading' },
  revision: 0,
  dirty: false,
  saving: false,
  lastSavedAt: null,
  notice: null,
  persistent: true,
};

const noopSubscribe = () => () => {};

/**
 * React binding for {@link createDraft}. The form keeps owning its state;
 * call `save(values)` whenever it changes and react to `status`.
 *
 * A new controller is created when `formId`, `profile`, `dbName`,
 * `schemaVersion` or `storage` change. Other options are read on creation.
 */
export function useDraftRescue<T>(options: DraftOptions): UseDraftRescueResult<T> {
  const optionsRef = useRef(options);
  optionsRef.current = options;
  const [controller, setController] = useState<DraftController<T> | null>(null);

  const { formId, profile, dbName, schemaVersion, storage } = options;
  useEffect(() => {
    const created = createDraft<T>(optionsRef.current);
    setController(created);
    return () => {
      created.destroy();
      setController((existing) => (existing === created ? null : existing));
    };
  }, [formId, profile, dbName, schemaVersion, storage]);

  const snapshot = useSyncExternalStore(
    controller ? controller.subscribe : noopSubscribe,
    controller ? controller.getSnapshot : () => LOADING as DraftSnapshot<T>,
    () => LOADING as DraftSnapshot<T>,
  );

  const require = useCallback(() => {
    if (!controller) throw new Error('draft-rescue: the draft is not ready yet');
    return controller;
  }, [controller]);

  return useMemo(
    () => ({
      ...snapshot,
      controller,
      save: (values: T) => controller?.update(values),
      flush: () => (controller ? controller.flush() : Promise.resolve(null)),
      restore: () => require().restore(),
      discard: () => require().discard(),
      resolve: (choice: ResolveChoice) => require().resolve(choice),
      clear: (revision?: number) => (controller ? controller.clear(revision) : Promise.resolve(false)),
      dismissNotice: () => controller?.dismissNotice(),
    }),
    [snapshot, controller, require],
  );
}
