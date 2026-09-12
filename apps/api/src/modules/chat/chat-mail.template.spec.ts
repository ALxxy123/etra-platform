import { describe, expect, it } from 'vitest';
import { chatMessageEmail } from './chat-mail.template';

describe('chatMessageEmail', () => {
  it('escapes names and links to the recipient dashboard', () => {
    const email = chatMessageEmail({
      to: 'student@example.test', fullName: '<script>x</script>',
      senderName: '<b>mentor</b>', role: 'student', conversationId: 'c-1',
    });
    expect(email.html).toContain('&lt;script&gt;');
    expect(email.html).not.toContain('<script>x</script>');
    expect(email.html).toContain('&lt;b&gt;mentor&lt;/b&gt;');
    expect(email.text).toContain('/student/chat/c-1');
  });
});
