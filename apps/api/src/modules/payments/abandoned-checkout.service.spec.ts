import { describe, expect, it, vi } from 'vitest';
import { MessagingService, toInternational } from '../notifications/messaging.service';

describe('checkout reminder phone normalization', () => {
  it.each(['0512345678', '+966512345678', '512345678'])('normalizes %s', (phone) => {
    expect(toInternational(phone)).toBe('966512345678');
  });

  it.each(['12345', '0412345678'])('rejects %s', (phone) => {
    expect(toInternational(phone)).toBeNull();
  });
});

it('only sends checkout reminders to the phone number that was checked for consent', async () => {
  const user = { findFirst: vi.fn().mockResolvedValue({ phone: '0599999999' }) };
  const channel = { isConfigured: true, name: 'WHATSAPP', send: vi.fn().mockResolvedValue(true) };
  const messaging = new MessagingService({ user } as never, channel as never);
  const message = { text: '', templateKey: 'checkout_followup' };

  await expect(messaging.sendToUser('user-1', message, '966512345678')).resolves.toBe(false);
  expect(channel.send).not.toHaveBeenCalled();
  await expect(messaging.sendToUser('user-1', message, '966599999999')).resolves.toBe(true);
  expect(channel.send).toHaveBeenCalledWith({ ...message, to: '966599999999' });
});
