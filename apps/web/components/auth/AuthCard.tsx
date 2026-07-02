'use client';

import type { ReactNode } from 'react';

export function AuthCard({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle?: string;
  children: ReactNode;
}) {
  return (
    <main
      style={{
        minHeight: '100vh',
        display: 'grid',
        placeItems: 'center',
        background: 'var(--bg-section-alt)',
        padding: '2rem 1rem',
      }}
    >
      <div
        style={{
          width: '100%',
          maxWidth: 420,
          background: 'var(--bg-card)',
          borderRadius: 'var(--radius-card-lg)',
          boxShadow: 'var(--shadow-card-hover)',
          padding: '2rem',
        }}
      >
        <h1
          style={{
            fontSize: 'var(--fs-h2)',
            fontWeight: 'var(--fw-extrabold)',
            margin: 0,
            color: 'var(--text-primary)',
          }}
        >
          {title}
        </h1>
        {subtitle && (
          <p style={{ color: 'var(--text-muted)', marginTop: 4 }}>{subtitle}</p>
        )}
        <div style={{ marginTop: 24 }}>{children}</div>
      </div>
    </main>
  );
}

export function Field({
  label,
  error,
  children,
}: {
  label: string;
  error?: string;
  children: ReactNode;
}) {
  return (
    <label style={{ display: 'block', marginBottom: 16 }}>
      <span
        style={{
          display: 'block',
          marginBottom: 6,
          fontSize: 'var(--fs-label)',
          fontWeight: 'var(--fw-medium)',
          color: 'var(--text-secondary)',
        }}
      >
        {label}
      </span>
      <div className="field-input">{children}</div>
      {error && (
        <span style={{ color: 'var(--color-error)', fontSize: 'var(--fs-xs)' }}>
          {error}
        </span>
      )}
    </label>
  );
}

export function SubmitButton({
  loading,
  children,
}: {
  loading?: boolean;
  children: ReactNode;
}) {
  return (
    <button
      type="submit"
      disabled={loading}
      style={{
        width: '100%',
        padding: '12px',
        marginTop: 8,
        border: 'none',
        borderRadius: 'var(--radius-button)',
        background: 'var(--color-gradient)',
        color: 'var(--text-on-primary)',
        fontWeight: 'var(--fw-bold)',
        fontSize: 'var(--fs-body)',
        cursor: loading ? 'not-allowed' : 'pointer',
        opacity: loading ? 0.7 : 1,
      }}
    >
      {loading ? '...' : children}
    </button>
  );
}
