import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LoginPage, RegisterPage } from './pages';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const renderAt = (el: React.ReactNode, path = '/login') =>
  render(<MemoryRouter initialEntries={[path]}><Routes><Route path="*" element={el} /><Route path="/app" element={<p>dashboard</p>} /></Routes></MemoryRouter>);

describe('LoginPage', () => {
  it('validates before calling the API', async () => {
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    renderAt(<LoginPage />);
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByText('Enter a valid email address.')).toBeTruthy();
    expect(fetch).not.toHaveBeenCalled();
  });

  it('shows the server message on bad credentials', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({ error: { code: 'invalid_credentials', message: 'Email or password is incorrect.' } }), { status: 401, headers: { 'content-type': 'application/json' } })));
    renderAt(<LoginPage />);
    await userEvent.type(screen.getByLabelText('Email'), 'a@b.co');
    await userEvent.type(screen.getByLabelText('Password'), 'wrong-password');
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByRole('alert')).toHaveProperty('textContent', 'Email or password is incorrect.');
  });
});

describe('RegisterPage', () => {
  it('requires a 10 character password', async () => {
    vi.stubGlobal('fetch', vi.fn());
    renderAt(<RegisterPage />, '/register');
    await userEvent.type(screen.getByLabelText(/^Password/), 'short');
    await userEvent.click(screen.getByRole('button', { name: 'Create workspace' }));
    await waitFor(() => expect(screen.getByText('Use at least 10 characters.')).toBeTruthy());
  });
});
