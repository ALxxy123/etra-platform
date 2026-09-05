import { describe, expect, it } from 'vitest'
import { PERMISSIONS, ROLES, ROLE_PERMISSIONS } from '../index'

describe('دور المالية', () => {
  it('الدور موجود', () => {
    expect(ROLES.FINANCE).toBe('FINANCE')
  })

  it('يملك القراءة المالية والتسجيل والاسترداد', () => {
    const granted = ROLE_PERMISSIONS[ROLES.FINANCE]
    expect(granted).toContain(PERMISSIONS.FINANCE_READ)
    expect(granted).toContain(PERMISSIONS.FINANCE_RECORD)
    expect(granted).toContain(PERMISSIONS.FINANCE_REFUND)
  })

  it('⛔ لا يملك التجاوز ولا المنح ولا إدارة المنصة', () => {
    const granted = ROLE_PERMISSIONS[ROLES.FINANCE]
    expect(granted).not.toContain(PERMISSIONS.FINANCE_REFUND_OVERRIDE)
    expect(granted).not.toContain(PERMISSIONS.ACCESS_GRANT)
    expect(granted).not.toContain(PERMISSIONS.PLATFORM_MANAGE)
    expect(granted).not.toContain(PERMISSIONS.USERS_MANAGE)
    expect(granted).not.toContain(PERMISSIONS.COURSES_MANAGE)
    expect(granted).not.toContain(PERMISSIONS.CONTENT_MANAGE)
  })

  it('الأدمن يملك كل شيء بما فيه الصلاحيات الجديدة', () => {
    const granted = ROLE_PERMISSIONS[ROLES.ADMIN]
    for (const permission of Object.values(PERMISSIONS)) {
      expect(granted).toContain(permission)
    }
  })

  it('⛔ لا دور آخر يمسّ المال', () => {
    for (const role of [ROLES.STUDENT, ROLES.MENTOR, ROLES.AMBASSADOR]) {
      expect(ROLE_PERMISSIONS[role]).not.toContain(PERMISSIONS.FINANCE_READ)
      expect(ROLE_PERMISSIONS[role]).not.toContain(PERMISSIONS.FINANCE_RECORD)
      expect(ROLE_PERMISSIONS[role]).not.toContain(PERMISSIONS.FINANCE_REFUND)
      expect(ROLE_PERMISSIONS[role]).not.toContain(PERMISSIONS.ACCESS_GRANT)
    }
  })

  it('كل دور في ROLES له مدخل في ROLE_PERMISSIONS', () => {
    // دورٌ بلا مدخل يعني `granted = []` في الحارس، فيُمنع من كل شيء بصمت.
    for (const role of Object.values(ROLES)) {
      expect(Array.isArray(ROLE_PERMISSIONS[role])).toBe(true)
    }
  })
})
