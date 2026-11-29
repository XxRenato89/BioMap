import { act, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import '../../i18n/index.js';
import { useAvatarStore } from '../../store/avatarStore.js';
import DiscoveryToast, { DISCOVERY_MS } from './DiscoveryToast.jsx';

describe('DiscoveryToast', () => {
  afterEach(() => vi.useRealTimers());

  it('announces the secret place without stopping Quibar and goes away by itself', () => {
    vi.useFakeTimers();
    useAvatarStore.setState({ mode: 'patrol', muted: true, discovery: null });
    render(<DiscoveryToast />);
    act(() => useAvatarStore.getState().announceDiscovery('Sector Lo Nieve'));
    expect(screen.getByRole('status').textContent).toContain('Sector Lo Nieve');
    /* Quibar sigue paseando. */
    expect(useAvatarStore.getState().mode).toBe('patrol');
    act(() => vi.advanceTimersByTime(DISCOVERY_MS + 10));
    expect(useAvatarStore.getState().discovery).toBeNull();
  });
});
