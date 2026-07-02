import { SubscribeButton } from '../../../components/SubscribeButton';
import { Icon } from '../../../prototype/components/Icon/Icon';

const PLANS = [
  { name: 'شهري', plan: 'MONTHLY' as const, price: 49, period: 'شهرياً', features: ['وصول كامل للدورات', 'شهادات إتمام', 'دعم فني'] },
  { name: 'سنوي', plan: 'YEARLY' as const, price: 499, period: 'سنوياً', features: ['كل مزايا الشهري', 'خصم شهرين', 'أولوية الدعم'], featured: true },
];

export default function PricingPage() {
  return (
    <main style={{ maxWidth: 'var(--container-max)', margin: '0 auto', padding: '4rem 1.5rem' }}>
      <h1 style={{ textAlign: 'center', fontSize: 'var(--fs-h1)', fontWeight: 'var(--fw-extrabold)' }}>
        خطط الاشتراك
      </h1>
      <p style={{ textAlign: 'center', color: 'var(--text-muted)' }}>
        اختر الخطة المناسبة لك
      </p>
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))',
          gap: 24,
          marginTop: 40,
          maxWidth: 720,
          marginInline: 'auto',
        }}
      >
        {PLANS.map((p) => (
          <div
            key={p.name}
            style={{
              background: 'var(--bg-card)',
              borderRadius: 'var(--radius-card-lg)',
              boxShadow: p.featured ? 'var(--shadow-card-hover)' : 'var(--shadow-card)',
              border: p.featured ? '2px solid var(--color-primary)' : '1px solid var(--border-default)',
              padding: '2rem',
            }}
          >
            <h3 style={{ margin: 0, fontSize: 'var(--fs-h3)' }}>{p.name}</h3>
            <div style={{ margin: '12px 0' }}>
              <span style={{ fontSize: 'var(--fs-display)', fontWeight: 'var(--fw-extrabold)', color: 'var(--color-primary)' }}>
                {p.price}
              </span>{' '}
              <span style={{ color: 'var(--text-muted)' }}>﷼ / {p.period}</span>
            </div>
            <ul style={{ listStyle: 'none', padding: 0, color: 'var(--text-secondary)' }}>
              {p.features.map((f) => (
                <li key={f} style={{ padding: '6px 0', display: 'flex', alignItems: 'center', gap: 6 }}>
                  <Icon name="check" size={16} style={{ color: 'var(--color-primary)', flexShrink: 0 }} />
                  {f}
                </li>
              ))}
            </ul>
            <SubscribeButton plan={p.plan} />
          </div>
        ))}
      </div>
    </main>
  );
}
