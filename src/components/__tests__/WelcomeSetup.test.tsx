import '@testing-library/jest-dom/vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { DefaultFolders } from '../../types/sift';
import { WelcomeSetup } from '../WelcomeSetup';

const defaults: DefaultFolders = {
  downloads: 'D:\\Downloads',
  desktop: 'C:\\Users\\Test\\Desktop',
  documents: 'C:\\Users\\Test\\Documents',
};

describe('WelcomeSetup', () => {
  it('requires_accepting_privacy_and_terms_before_step_two', () => {
    render(
      <WelcomeSetup
        defaultFolders={defaults}
        isRevisit={false}
        onTestFolderAccess={vi.fn()}
        onPickFolder={vi.fn().mockResolvedValue(null)}
        onComplete={vi.fn()}
      />,
    );

    const continueBtn = screen.getByRole('button', { name: 'Continue' });
    expect(continueBtn).toBeDisabled();

    fireEvent.click(screen.getByRole('tab', { name: 'Terms' }));
    expect(screen.getByText(/provided as-is/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('checkbox'));
    expect(continueBtn).toBeEnabled();

    fireEvent.click(continueBtn);
    expect(screen.getByRole('heading', { name: 'Folder access check' })).toBeInTheDocument();
  });

  it('shows_exe_path_and_guidance_when_access_check_is_blocked', async () => {
    const onTest = vi.fn().mockResolvedValue({
      ok: false,
      exePath: 'C:\\Apps\\Sift\\sift.exe',
      blockedBySecurity: true,
      message: 'Access was blocked by Windows or antivirus Ransomware Shield.',
    });

    render(
      <WelcomeSetup
        defaultFolders={defaults}
        isRevisit={false}
        onTestFolderAccess={onTest}
        onPickFolder={vi.fn().mockResolvedValue(null)}
        onComplete={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByRole('checkbox'));
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    fireEvent.click(screen.getByRole('button', { name: 'Test access' }));

    await waitFor(() => expect(screen.getByText('Access blocked')).toBeInTheDocument());
    expect(onTest).toHaveBeenCalledWith('D:\\Downloads');
    expect(screen.getByText('C:\\Apps\\Sift\\sift.exe')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Copy path' })).toBeInTheDocument();
  });

  it('completes_onboarding_after_verified_access_check', async () => {
    const onTest = vi.fn().mockResolvedValue({
      ok: true,
      exePath: 'C:\\Apps\\Sift\\sift.exe',
      blockedBySecurity: false,
      message: 'Read, write, and Recycle Bin access verified.',
    });
    const onComplete = vi.fn();

    render(
      <WelcomeSetup
        defaultFolders={defaults}
        isRevisit={false}
        onTestFolderAccess={onTest}
        onPickFolder={vi.fn().mockResolvedValue(null)}
        onComplete={onComplete}
      />,
    );

    fireEvent.click(screen.getByRole('checkbox'));
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    fireEvent.click(screen.getByRole('button', { name: 'Test access' }));

    await waitFor(() => expect(screen.getByText('Access verified')).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: 'Continue to Sift' }));
    expect(onComplete).toHaveBeenCalledTimes(1);
  });
});
