import { Icon } from '../../prototype/components/Icon/Icon'

export function PageHeader({
  title,
  subtitle,
}: {
  title: string;
  subtitle?: string;
}) {
  return (
    <div style={{ marginBottom: 24 }}>
      <h1
        style={{
          fontSize: 'var(--fs-h2)',
          fontWeight: 'var(--fw-bold)',
          margin: 0,
          color: 'var(--text-primary)',
        }}
      >
        {title}
      </h1>
      {subtitle && (
        <p style={{ color: 'var(--text-muted)', marginTop: 4 }}>{subtitle}</p>
      )}
    </div>
  );
}

export function StatCard({
  label,
  value,
  icon,
}: {
  label: string;
  value: string | number;
  icon?: string;
}) {
  return (
    <div
      style={{
        background: 'var(--bg-card)',
        borderRadius: 'var(--radius-card)',
        boxShadow: 'var(--shadow-card)',
        padding: '1.25rem',
        flex: 1,
        minWidth: 160,
        display: 'flex',
        alignItems: 'center',
        gap: 12,
      }}
    >
      {icon && (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            width: 42,
            height: 42,
            borderRadius: 12,
            background: 'linear-gradient(135deg, rgba(82, 52, 183, 0.12) 0%, rgba(158, 89, 205, 0.08) 100%)',
            border: '1px solid rgba(82, 52, 183, 0.1)',
            color: 'var(--text-brand)',
            flexShrink: 0,
          }}
        >
          <Icon name={icon} size={20} />
        </div>
      )}
      <div>
        <div style={{ fontSize: 'var(--fs-small)', color: 'var(--text-muted)' }}>
          {label}
        </div>
        <div
          style={{
            fontSize: 'var(--fs-h2)',
            fontWeight: 'var(--fw-extrabold)',
            color: 'var(--text-brand)',
            marginTop: 2,
          }}
        >
          {value}
        </div>
      </div>
    </div>
  );
}
