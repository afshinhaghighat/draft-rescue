// @vitest-environment jsdom
import { act, renderHook, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { createMemoryStorage } from '../src';
import { useDraftRescue } from '../src/react';

interface Form {
  title: string;
}

describe('useDraftRescue', () => {
  it('saves, offers recovery on remount and clears on submit', async () => {
    const storage = createMemoryStorage();
    const options = { formId: 'post', storage, debounceMs: 5, channel: false as const };

    const first = renderHook(() => useDraftRescue<Form>(options));
    await waitFor(() => expect(first.result.current.status.type).toBe('ready'));
    act(() => first.result.current.save({ title: 'Hello' }));
    await waitFor(() => expect(first.result.current.revision).toBe(1));
    first.unmount();

    const second = renderHook(() => useDraftRescue<Form>(options));
    await waitFor(() => expect(second.result.current.status.type).toBe('recoverable'));
    let restored: Form | undefined;
    act(() => {
      restored = second.result.current.restore();
    });
    expect(restored).toEqual({ title: 'Hello' });
    expect(second.result.current.status.type).toBe('ready');

    await act(async () => {
      expect(await second.result.current.clear()).toBe(true);
    });
    second.unmount();

    const third = renderHook(() => useDraftRescue<Form>(options));
    await waitFor(() => expect(third.result.current.status.type).toBe('ready'));
  });
});
