import { describe, expect, it } from 'vitest'
import {
  discordReturnNotice,
  isDiscordAuthorizeUrl,
  isDiscordChannelUrl,
  isDiscordLink,
  withoutDiscordParam,
} from './discordIntegration'

describe('discordIntegration', () => {
  it('نتيجة العودة من قائمة مغلقة — لا نصّ حرّ من الرابط يُعرض', () => {
    expect(discordReturnNotice('?discord=connected')?.notice.text).toBe('تم ربط حساب Discord بنجاح.')
    expect(discordReturnNotice('?discord=already_linked')?.notice.tone).toBe('error')
    expect(discordReturnNotice('?discord=<script>')).toBeNull()
    expect(discordReturnNotice('?discord=toString')).toBeNull()
    expect(discordReturnNotice('')).toBeNull()
  })

  it('يزيل معامل discord وحده', () => {
    expect(withoutDiscordParam('?discord=connected')).toBe('')
    expect(withoutDiscordParam('?tab=x&discord=denied')).toBe('?tab=x')
  })

  it('رابط القناة بشكله الدقيق وحده — لا إعادة توجيه مفتوحة', () => {
    expect(isDiscordChannelUrl('https://discord.com/channels/1430471371871223904/1521161140611186758')).toBe(true)
    expect(isDiscordChannelUrl('https://discord.com.evil.example/channels/1/2')).toBe(false)
    expect(isDiscordChannelUrl('javascript:alert(1)')).toBe(false)
    expect(isDiscordChannelUrl('https://discord.com/channels/1430471371871223904/1521161140611186758?x=1')).toBe(false)
  })

  it('رابط التفويض من discord.com وحده', () => {
    expect(isDiscordAuthorizeUrl('https://discord.com/oauth2/authorize?client_id=1')).toBe(true)
    expect(isDiscordAuthorizeUrl('https://evil.example/oauth2/authorize')).toBe(false)
    expect(isDiscordAuthorizeUrl('http://discord.com/oauth2/authorize')).toBe(false)
  })

  it('يميّز روابط Discord في الجلسات عن غيرها', () => {
    expect(isDiscordLink('https://discord.gg/etra')).toBe(true)
    expect(isDiscordLink('https://discord.com/channels/1/2')).toBe(true)
    expect(isDiscordLink('https://zoom.us/j/123')).toBe(false)
    expect(isDiscordLink('https://notdiscord.com')).toBe(false)
    expect(isDiscordLink(null)).toBe(false)
  })
})
